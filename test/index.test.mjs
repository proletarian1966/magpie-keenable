import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mod from '../index.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DUMMY_KEY = 'keen_test_dummy_123456';

function startStubServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
      handler(req, body, res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('package.json satisfies Magpie plugin catalog metadata rules and has zero dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.main, './index.mjs');
  assert.equal(pkg.exports?.['.'], './index.mjs');

  assert.equal(pkg.name, 'magpie-keenable');
  assert.ok(pkg.magpie && typeof pkg.magpie === 'object');
  assert.equal(pkg.magpie.name, 'Keenable');
  assert.equal(pkg.magpie.name.includes('\n'), false);
  assert.ok(Buffer.byteLength(pkg.magpie.name, 'utf8') <= 80);

  for (const lang of ['en', 'zh']) {
    const text = pkg.magpie.summary?.[lang];
    assert.equal(typeof text, 'string');
    assert.ok(text.length > 0);
    assert.equal(text.includes('\n'), false);
    assert.ok(Buffer.byteLength(text, 'utf8') <= 300);
  }

  assert.ok(pkg.magpie.icon.startsWith('data:image/svg+xml;base64,'));
  assert.ok(pkg.magpie.icon.length < 16384);
  const svg = Buffer.from(pkg.magpie.icon.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
  assert.ok(svg.includes('<svg') && svg.includes('</svg>'));
});

test('entry module exports only default plugin descriptor and non-function _internal helpers', async () => {
  assert.deepEqual(Object.keys(mod).sort(), ['_internal', 'default']);
  assert.equal(typeof mod._internal, 'object');
  assert.equal(mod.default.id, 'keenable');
  assert.equal(typeof mod.default.server, 'function');

  const hooks = await mod.default.server();
  const def = hooks.search.keenable;
  assert.equal(def.name, 'Keenable');
  assert.equal(def.keysURL, 'https://app.keenable.ai');
  assert.equal(def.keyOptional, true);
  assert.equal(typeof def.execute, 'function');
  assert.equal(typeof def.read, 'function');
});

test('normalizeBaseUrl strips trailing slashes and API endpoint suffixes', () => {
  const { normalizeBaseUrl } = mod._internal;
  assert.equal(normalizeBaseUrl(''), 'https://api.keenable.ai');
  assert.equal(normalizeBaseUrl('https://api.keenable.ai/'), 'https://api.keenable.ai');
  assert.equal(normalizeBaseUrl('https://api.keenable.ai/v1/'), 'https://api.keenable.ai');
  assert.equal(normalizeBaseUrl('https://api.keenable.ai/v1/search'), 'https://api.keenable.ai');
  assert.equal(normalizeBaseUrl('https://api.keenable.ai/v1/search/public/'), 'https://api.keenable.ai');
  assert.equal(normalizeBaseUrl('https://api.keenable.ai/v1/fetch'), 'https://api.keenable.ai');
  assert.equal(normalizeBaseUrl('https://api.keenable.ai/v1/fetch/public/'), 'https://api.keenable.ai');
});

test('execute and read support keyed, keyless, options, clamping, HTTP errors, and key redaction', async () => {
  const requests = [];
  let errorMode = null;

  const { server, baseUrl } = await startStubServer((req, body, res) => {
    requests.push({ url: req.url, headers: req.headers, body });

    if (errorMode) {
      const headers = { 'Content-Type': 'application/json' };
      if (errorMode.retryAfter) headers['Retry-After'] = errorMode.retryAfter;
      res.writeHead(errorMode.status, headers);
      res.end(JSON.stringify({ message: `${errorMode.message} ${DUMMY_KEY}` }));
      return;
    }

    if (req.url === '/v1/search' || req.url === '/v1/search/public') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            {
              title: 'Alpha',
              url: 'https://example.com/a',
              snippet: 'Alpha snippet',
              published_at: '2026-10-01T00:00:00Z',
              acquired_at: '2026-10-02T00:00:00Z',
            },
            {
              title: 'Beta',
              url: 'https://example.com/b',
              content: 'Beta content',
              acquired_at: '2026-10-03T00:00:00Z',
            },
          ],
        })
      );
      return;
    }

    if (req.url === '/v1/fetch' || req.url === '/v1/fetch/public') {
      if (body.urls[0].endsWith('/fail')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'failed',
            results: [
              {
                url: body.urls[0],
                status: 'failed',
                error: { code: 'target_timeout', message: `timeout ${DUMMY_KEY}` },
              },
            ],
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          results: [
            {
              status: 'ok',
              url: 'https://example.com/final',
              title: 'Final Page',
              content: '# Heading',
            },
          ],
        })
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  try {
    // Keyed mode with default options
    const defaultHooks = await mod.default.server({}, undefined);
    const kDefault = defaultHooks.search.keenable;

    const searchRows = await kDefault.execute({
      query: 'magpie plugin',
      count: 99,
      key: DUMMY_KEY,
      url: `${baseUrl}/v1/search/`,
    });
    assert.deepEqual(searchRows, [
      { title: 'Alpha', url: 'https://example.com/a', text: 'Alpha snippet', age: '2026-10-01T00:00:00Z' },
      { title: 'Beta', url: 'https://example.com/b', text: 'Beta content', age: '2026-10-03T00:00:00Z' },
    ]);
    assert.equal(requests[0].url, '/v1/search');
    assert.equal(requests[0].headers['x-api-key'], DUMMY_KEY);
    assert.deepEqual(requests[0].body, { query: 'magpie plugin', max_results: 50, mode: 'pro' });

    await kDefault.execute({ query: 'zero', count: 0, key: DUMMY_KEY, url: baseUrl });
    assert.equal(requests[1].body.max_results, 6);

    await kDefault.execute({ query: 'neg', count: -3, key: DUMMY_KEY, url: baseUrl });
    assert.equal(requests[2].body.max_results, 1);

    // Keyless mode + custom options (realtime, maxChars clamped, maxAgeHours, custom title)
    const customHooks = await mod.default.server({}, {
      mode: 'realtime',
      maxChars: 50,
      maxAgeHours: 24,
      title: 'CustomMagpie',
    });
    const kCustom = customHooks.search.keenable;

    await kCustom.execute({ query: 'public search', count: 3, key: '', url: baseUrl });
    assert.equal(requests[3].url, '/v1/search/public');
    assert.equal(requests[3].headers['x-api-key'], undefined);
    assert.equal(requests[3].headers['x-keenable-title'], 'CustomMagpie');
    assert.deepEqual(requests[3].body, { query: 'public search', max_results: 3, mode: 'realtime' });

    const page = await kCustom.read({
      url: 'https://example.com/orig',
      key: '',
      base: `${baseUrl}/v1/fetch/public/`,
    });
    assert.deepEqual(page, { title: 'Final Page', url: 'https://example.com/final', text: '# Heading' });
    assert.equal(requests[4].url, '/v1/fetch/public');
    assert.equal(requests[4].headers['x-keenable-title'], 'CustomMagpie');
    assert.deepEqual(requests[4].body, {
      urls: ['https://example.com/orig'],
      content: { max_chars: 100 },
      retrieval: { max_age_hours: 24 },
    });

    // Keyed read omits retrieval when maxAgeHours unset
    await kDefault.read({ url: 'https://example.com/a', key: DUMMY_KEY, base: baseUrl });
    assert.equal(requests[5].url, '/v1/fetch');
    assert.equal(requests[5].headers['x-api-key'], DUMMY_KEY);
    assert.deepEqual(requests[5].body, { urls: ['https://example.com/a'], content: { max_chars: 50000 } });

    // Per-URL fetch error throws redacted Error so Magpie falls back cleanly
    await assert.rejects(
      () => kDefault.read({ url: 'https://example.com/fail', key: DUMMY_KEY, base: baseUrl }),
      (err) => err instanceof Error && err.message.includes('timeout') && !err.message.includes(DUMMY_KEY)
    );

    // HTTP 401, 402, 429 (+ Retry-After), 500 error propagation without key leaks
    for (const spec of [
      { status: 401, message: 'unauthorized', retryAfter: '' },
      { status: 402, message: 'insufficient_credits', retryAfter: '' },
      { status: 429, message: 'rate_limit', retryAfter: '18' },
      { status: 500, message: 'upstream_error', retryAfter: '' },
    ]) {
      errorMode = spec;
      await assert.rejects(
        () => kDefault.execute({ query: 'err', key: DUMMY_KEY, url: baseUrl }),
        (err) =>
          err.status === spec.status &&
          err.retryAfter === spec.retryAfter &&
          !err.message.includes(DUMMY_KEY)
      );
    }
  } finally {
    await new Promise((res) => server.close(res));
  }
});
