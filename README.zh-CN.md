[English](README.md) | 简体中文

# magpie-keenable-search

为 [Magpie](https://usemagpie.ai) 提供 [Keenable](https://keenable.ai) 联网搜索（`POST /v1/search`）与 Markdown 网页正文抓取（`POST /v1/fetch`）能力的社区插件。

## 功能特性

- **搜索 + 网页正文读取双能力**：同时实现 Magpie 搜索 `execute` 钩子（`web_search`）与网页 `read` 钩子（`web_fetch` / **Read pages with**）。
- **零密钥 / 多密钥双模式**：未配置密钥时自动走 Keenable 公开免费接口（`/v1/search/public`、`/v1/fetch/public`）；也可前往 [app.keenable.ai](https://app.keenable.ai) 创建单个或多个 `keen_` 密钥，配合 Magpie 原生多密钥轮询与故障转移（`turns` / `order`）。
- **可配置选项**：支持通过插件选项设置 `mode`（`pro` / `realtime`）、`maxChars`、`maxAgeHours` 和 `title`（公开模式请求头 `X-Keenable-Title`）。
- **零第三方依赖**：纯 ESM 模块，仅使用原生 `fetch`，无需构建步骤。

## 安装

- **一键安装**：[在 Magpie 中安装](https://usemagpie.ai/p/github/proletarian1966/magpie-keenable-search)
- **命令行安装**：

```bash
magpie plugin add github:proletarian1966/magpie-keenable-search
```

## 快速开始

### 零密钥公开模式

```bash
magpie search add keenable
magpie search move keenable 1
magpie settings set searchFirst api
```

### 单密钥 / 多密钥模式

```bash
# 单密钥
magpie search add keenable "<your_key>"

# 多密钥轮询（turns 轮询均摊 / order 顺序优先）
magpie search add keenable "keen_a,keen_b" pick=turns
magpie search move keenable 1
magpie settings set searchFirst api
```

### 启用 Keenable 网页正文读取（Page Reader）

在 Magpie 设置页打开 **Settings → Search → Read pages with**，选择 **Keenable**（需先在 `magpie search` 中添加并启用 Keenable）。

## 插件选项

可在 Magpie 界面（**Plugins → Keenable Search → Options**）或通过命令行配置：

```bash
magpie plugin options magpie-keenable-search '{"mode":"pro","maxChars":50000,"title":"Magpie"}'
```

| 选项 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `mode` | `"pro" \| "realtime"` | `"pro"` | 传给 Keenable `/v1/search` 的搜索模式 |
| `maxChars` | `integer`（`100..200000`） | `50000` | 单页抓取返回的 Markdown 最大字符数 |
| `maxAgeHours` | `number`（`>= 0`，可选） | 未设置 | 抓取时传入 `retrieval.max_age_hours`（`0` 表示强制实时抓取） |
| `title` | `string` | `"Magpie"` | 零密钥公开模式下发送的 `X-Keenable-Title` 请求头 |

## Keenable 托管 MCP 说明

如需同时在 Magpie Library MCP Hub 中使用 Keenable 官方托管 MCP 工具（`search_web_pages`、`fetch_page_content`、`get_billing`），可直接添加远程 MCP：

```bash
# 使用 API Key
magpie library mcp add keenable "https://api.keenable.ai/mcp" "header=X-API-Key=<your_key>"

# 或零密钥公开模式
magpie library mcp add keenable "https://api.keenable.ai/mcp-public"
```

## 开源协议

[MIT](LICENSE)
