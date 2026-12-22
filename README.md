<p align="center">
  <img src="docs/banner.svg" alt="Dialectly — One backend API. Every format." width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/OpenAI-compatible-412991?style=flat-square" alt="OpenAI compatible">
  <img src="https://img.shields.io/badge/Anthropic-compatible-D97757?style=flat-square" alt="Anthropic compatible">
  <img src="https://img.shields.io/badge/Custom_JSON-supported-0ea5e9?style=flat-square" alt="Custom JSON supported">
  <img src="https://img.shields.io/badge/Streaming-SSE-22c55e?style=flat-square" alt="Streaming SSE">
  <img src="https://img.shields.io/badge/Tools-function_calling-f59e0b?style=flat-square" alt="Function calling">
  <img src="https://img.shields.io/badge/Next.js-16-black?style=flat-square" alt="Next.js 16">
  <img src="https://img.shields.io/badge/UI-shadcn%2Fui-black?style=flat-square" alt="shadcn/ui">
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License">
</p>

# Dialectly

**One backend API. Every format.**

Dialectly is a backend-only API router. Your real (upstream) API stays
exactly as it is — Dialectly sits in front of it and gives you a proper
base URL in **both** major formats:

- Backend is **OpenAI-compatible** → use it as **Anthropic-compatible**
- Backend is **Anthropic-compatible** → use it as **OpenAI-compatible**
- Backend is a **custom JSON API** → use it as **OpenAI or Anthropic**

Point any agent, SDK, or app at Dialectly's base URL. No code change.

## ✨ Model Aliases — call it any name you want

The backend model name never changes. But in your agent, you can call it
**any custom name**:

| Your agent calls | Backend actually receives |
|---|---|
| `anthropic/claude-5` | `deepseek/deepseek-v4.1-flash-1214-free` |
| `gpt-5-turbo` | `meta-llama/llama-3.3-70b-instruct:free` |
| `my-best-model` | `qwen/qwen3-coder:free` |

The reply also comes back labelled with **your** name — your agent never
sees the backend name. Set aliases per request or once on the server:

```bash
# per request (header)
-H 'x-router-model-map: {"anthropic/claude-5":"deepseek/deepseek-v4.1-flash-1214-free"}'

# or server-side (env) — clients then just call the alias
ROUTER_MODEL_MAP={"anthropic/claude-5":"deepseek/deepseek-v4.1-flash-1214-free","claude-*":"deepseek/deepseek-v4.1-flash-1214-free"}
ROUTER_FALLBACK_MODELS=qwen/qwen3-coder:free,meta-llama/llama-3.3-70b-instruct:free
ROUTER_UPSTREAM_KEYS=key-one,key-two,key-three
ROUTER_CLIENT_KEYS=my-secret-client-key
```

`GET /api/v1/models` lists your aliases, so agents that auto-discover
models see exactly the names you chose.

## Features

- 🔀 **Full format translation** — messages, system prompts, temperature,
  max tokens, stop sequences, usage tokens
- 🌊 **Streaming** — SSE translated live between OpenAI and Anthropic shapes
- 🛠️ **Tools** — function calling / tool use converted both ways,
  including tool results
- 🏷️ **Model aliases** — rename any backend model to any client name
- 🎛️ **Advanced settings** — force model, timeout, retries on 5xx
- 🖥️ **Dashboard** — shadcn/ui playground: pick upstream, pick client
  format, set alias, test live, copy a ready curl command
- 🔑 **Keys stay yours** — upstream key via header or server env, never saved
- 🃏 **Wildcard aliases** — one rule covers a family: `"claude-*"` or `"anthropic/*"`
- 🛟 **Fallback models** — backend model down? Dialectly silently tries the
  next model; your agent still sees only its alias
- 🔄 **Multi-key rotation** — several upstream keys, round-robin, so one
  key's rate limit doesn't stop you
- 🚪 **Client key gate** — lock your deployment: only your keys may call it
- 📊 **Live stats** — `GET /api/stats`: totals, per-alias and per-upstream
  counts, fallbacks used

## Endpoints

| Method | Path | Client format |
|---|---|---|
| POST | `/api/v1/chat/completions` | OpenAI |
| POST | `/api/v1/messages` | Anthropic |
| GET | `/api/v1/models` | OpenAI (lists your aliases) |
| GET | `/api/health` | — |
| GET | `/api/stats` | usage counters (per instance) |

**Base URLs for SDKs:** OpenAI SDK → `https://your-deployment/api/v1` ·
Anthropic SDK → `https://your-deployment/api`

## Quick start

```bash
npm install
npm run dev              # dashboard + API on http://localhost:3000
npm run build && npm run start
```

Deploy anywhere Next.js runs (Vercel, Railway, your VPS).

## Configure the upstream

Per request, with headers:

```bash
curl https://your-deployment/api/v1/chat/completions \
  -H "content-type: application/json" \
  -H "x-router-upstream-type: anthropic" \
  -H "x-router-upstream-url: https://api.anthropic.com" \
  -H "x-router-upstream-key: YOUR_KEY" \
  -H 'x-router-model-map: {"anthropic/claude-5":"deepseek/deepseek-v4.1-flash-1214-free"}' \
  -d '{"model":"anthropic/claude-5","messages":[{"role":"user","content":"Hello"}]}'
```

| Header | Values |
|---|---|
| `x-router-upstream-type` | `openai` \| `anthropic` \| `custom` |
| `x-router-upstream-url` | base URL (custom = full endpoint URL) |
| `x-router-upstream-key` | upstream key (else your client's own key is forwarded) |
| `x-router-model-map` | JSON: `{"client-alias":"real-backend-model"}` |
| `x-router-model` | force one upstream model for every request (optional) |
| `x-router-timeout-ms` | upstream timeout (default 120000) |
| `x-router-retries` | retries on 5xx (default 1) |
| `x-router-fallback-models` | comma list, tried in order if the backend model fails |
| `x-router-upstream-keys` | comma list of upstream keys, round-robin |

Or once, server-side via env — clients then need **no router headers at
all**, they just use the base URL like the real OpenAI/Anthropic API:

```bash
ROUTER_UPSTREAM_TYPE=openai
ROUTER_UPSTREAM_URL=https://openrouter.ai/api/v1
ROUTER_UPSTREAM_KEY=your-key
ROUTER_MODEL_MAP={"anthropic/claude-5":"deepseek/deepseek-v4.1-flash-1214-free","claude-*":"deepseek/deepseek-v4.1-flash-1214-free"}
ROUTER_FALLBACK_MODELS=qwen/qwen3-coder:free,meta-llama/llama-3.3-70b-instruct:free
ROUTER_UPSTREAM_KEYS=key-one,key-two,key-three
ROUTER_CLIENT_KEYS=my-secret-client-key
```

## Use with agents / SDKs

```python
# OpenAI SDK/agent -> any backend, model called by YOUR name
from openai import OpenAI
client = OpenAI(base_url="https://your-deployment/api/v1", api_key="anything")
client.chat.completions.create(
    model="anthropic/claude-5",   # alias -> deepseek/deepseek-v4.1-flash-1214-free
    messages=[{"role": "user", "content": "Hello"}],
)
```

```python
# Anthropic SDK/agent -> OpenAI-compatible backend
import anthropic
client = anthropic.Anthropic(base_url="https://your-deployment/api", api_key="anything")
client.messages.create(
    model="anthropic/claude-5", max_tokens=1024,
    messages=[{"role": "user", "content": "Hello"}],
)
```

## Custom APIs

Set type `custom` and the full endpoint URL. Dialectly POSTs
`{model, messages, temperature, max_tokens}` (OpenAI shape, real backend
model name) and accepts replies shaped like `{response}`, `{output}`,
`{text}`, `{result}`, `{message}`, `{content}` or OpenAI `choices` —
then returns proper OpenAI or Anthropic format, labelled with your alias.

## Project layout

```
app/page.tsx                       shadcn/ui dashboard + playground
app/api/v1/chat/completions/       OpenAI endpoint
app/api/v1/messages/               Anthropic endpoint
app/api/v1/models/  app/api/health/
lib/router/translate.ts            pure format conversion (testable)
lib/router/upstream.ts             routing, model aliases, SSE translation
components/ui/                     shadcn/ui components only — no custom CSS
docs/banner.svg                    project banner
```

## License

MIT
