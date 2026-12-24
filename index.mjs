const DEFAULT_BASE = 'https://api.keenable.ai';

function normalizeBaseUrl(rawUrl) {
  const raw = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : DEFAULT_BASE;
  return raw
    .replace(/\/+$/, '')
    .replace(/\/v1\/(?:search|fetch)(?:\/public)?$/i, '')
    .replace(/\/v1$/i, '')
    .replace(/\/+$/, '');
}

function normalizeOptions(options) {
  const mode = options?.mode === 'realtime' ? 'realtime' : 'pro';
  const rawChars = Number(options?.maxChars);
  const maxChars = Number.isFinite(rawChars)
    ? Math.min(200000, Math.max(100, Math.trunc(rawChars)))
    : 50000;

  let maxAgeHours;
  if (options?.maxAgeHours !== undefined && options?.maxAgeHours !== null && options?.maxAgeHours !== '') {
    const rawAge = Number(options.maxAgeHours);
    if (Number.isFinite(rawAge) && rawAge >= 0) {
      maxAgeHours = rawAge;
    }
  }

  const title =
    typeof options?.title === 'string' && options.title.trim()
      ? options.title.trim().slice(0, 256)
      : 'Magpie';

  return { mode, maxChars, maxAgeHours, title };
}

function clampResults(count) {
  const n = count ? Math.trunc(Number(count)) : 6;
  return Math.min(50, Math.max(1, Number.isFinite(n) ? n : 6));
}

function sanitizeError(text, apiKey) {
  const str = String(text ?? '');
  return apiKey ? str.split(apiKey).join('[REDACTED]') : str;
}

async function postJson(apiBase, endpoint, apiKey, title, payload, signal) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  } else {
    headers['X-Keenable-Title'] = title;
  }

  const res = await fetch(`${apiBase}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const rawText = await res.text().catch(() => '');
    let detail = rawText;
    try {
      const errJson = JSON.parse(rawText);
      detail = errJson?.message || errJson?.error?.message || errJson?.error || rawText;
    } catch {}
    const msg = sanitizeError(detail || `HTTP ${res.status}`, apiKey);
    throw Object.assign(new Error(`Keenable ${endpoint} failed (${res.status}): ${msg}`), {
      status: res.status,
      retryAfter: res.headers.get('retry-after') ?? '',
    });
  }

  return res.json();
}

export const _internal = {
  normalizeBaseUrl,
  normalizeOptions,
  clampResults,
  sanitizeError,
};

export default {
  id: 'keenable',
  server: async (_input, options) => {
    const cfg = normalizeOptions(options);

    return {
      search: {
        keenable: {
          name: 'Keenable',
          keysURL: 'https://app.keenable.ai',
          keyOptional: true,

          execute: async ({ query, count, key, url }, ctx) => {
            const apiKey = typeof key === 'string' ? key.trim() : '';
            const endpoint = apiKey ? '/v1/search' : '/v1/search/public';
            const data = await postJson(
              normalizeBaseUrl(url),
              endpoint,
              apiKey,
              cfg.title,
              {
                query,
                max_results: clampResults(count),
                mode: cfg.mode,
              },
              ctx?.abort
            );

            const results = Array.isArray(data?.results) ? data.results : [];
            return results.map((r) => ({
              title: r?.title ?? '',
              url: r?.url ?? '',
              text: r?.snippet ?? r?.content ?? '',
              age: r?.published_at ?? r?.acquired_at ?? '',
            }));
          },

          read: async ({ url, key, base }, ctx) => {
            const apiKey = typeof key === 'string' ? key.trim() : '';
            const endpoint = apiKey ? '/v1/fetch' : '/v1/fetch/public';
            const payload = {
              urls: [url],
              content: { max_chars: cfg.maxChars },
              ...(cfg.maxAgeHours !== undefined ? { retrieval: { max_age_hours: cfg.maxAgeHours } } : {}),
            };
            const data = await postJson(
              normalizeBaseUrl(base),
              endpoint,
              apiKey,
              cfg.title,
              payload,
              ctx?.abort
            );

            const r = data?.results?.[0];
            if (!r || r.error || (r.status && r.status !== 'ok') || !r.content) {
              const reason =
                typeof r?.error === 'string'
                  ? r.error
                  : r?.error?.message || r?.error?.code || r?.status || 'empty content';
              throw new Error(sanitizeError(`Keenable fetch failed: ${reason}`, apiKey));
            }

            return {
              title: r.title ?? '',
              url: r.url || url,
              text: r.content,
            };
          },
        },
      },
    };
  },
};
