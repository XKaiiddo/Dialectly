// Dialectly — upstream calling + format routing.
// Client speaks OpenAI OR Anthropic; upstream can be OpenAI, Anthropic,
// or any custom JSON API. Config per-request via headers, or via env:
//   x-router-upstream-type: openai | anthropic | custom
//   x-router-upstream-url:  base URL (custom = full endpoint URL)
//   x-router-upstream-key:  upstream API key (else client's own key is used)
//   x-router-model:         force upstream model (optional)
// Env fallbacks: ROUTER_UPSTREAM_TYPE / _URL / _KEY / _MODEL

import {
  anthropicResponseToOpenai,
  anthropicToOpenai,
  customResponseText,
  openaiResponseToAnthropic,
  openaiToAnthropic,
  type RouterConfig,
  type UpstreamType,
} from "./translate";

type AnyObj = Record<string, any>;

/** In-memory usage stats (per server instance). */
export const stats = {
  startedAt: new Date().toISOString(),
  total: 0, ok: 0, errors: 0, fallbacksUsed: 0,
  byAlias: {} as Record<string, number>,
  byUpstreamType: {} as Record<string, number>,
};
let keyCursor = 0;
export type ClientFormat = "openai" | "anthropic";

export function configFromRequest(req: Request): RouterConfig {
  const h = req.headers;
  const clientKey =
    h.get("authorization")?.replace(/^Bearer\s+/i, "") || h.get("x-api-key") || "";
  const type = (h.get("x-router-upstream-type") ||
    process.env.ROUTER_UPSTREAM_TYPE ||
    "openai") as UpstreamType;
  return {
    type,
    url: (h.get("x-router-upstream-url") || process.env.ROUTER_UPSTREAM_URL || defaultUrl(type)).replace(/\/$/, ""),
    key: pickKey(h.get("x-router-upstream-keys") || process.env.ROUTER_UPSTREAM_KEYS)
      || h.get("x-router-upstream-key") || process.env.ROUTER_UPSTREAM_KEY || clientKey,
    clientKey,
    fallbackModels: splitList(h.get("x-router-fallback-models") || process.env.ROUTER_FALLBACK_MODELS),
    model: h.get("x-router-model") || process.env.ROUTER_UPSTREAM_MODEL || undefined,
    modelMap: parseModelMap(h.get("x-router-model-map") || process.env.ROUTER_MODEL_MAP),
    timeoutMs: Number(h.get("x-router-timeout-ms") || 120000),
    retries: Number(h.get("x-router-retries") || 1),
  };
}

const splitList = (raw?: string | null) =>
  (raw ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/** Round-robin across multiple upstream keys (rate-limit friendly). */
function pickKey(raw?: string | null): string {
  const keys = splitList(raw);
  if (!keys.length) return "";
  return keys[keyCursor++ % keys.length];
}

/** Exact alias first, then wildcard aliases like "claude-*" or "anthropic/*". */
export function resolveAlias(map: Record<string, string>, clientModel: string): string | undefined {
  if (map[clientModel]) return map[clientModel];
  for (const [pattern, backend] of Object.entries(map)) {
    if (pattern.endsWith("*") && clientModel.startsWith(pattern.slice(0, -1))) return backend;
  }
  return undefined;
}

/** Optional client key gate: set ROUTER_CLIENT_KEYS=key1,key2 on the server. */
export function clientKeyAllowed(cfg: RouterConfig): boolean {
  const allowed = splitList(process.env.ROUTER_CLIENT_KEYS);
  return !allowed.length || allowed.includes(cfg.clientKey ?? "");
}

export function parseModelMap(raw?: string | null): Record<string, string> {
  if (!raw) return {};
  try { const j = JSON.parse(raw); return j && typeof j === "object" ? j : {}; }
  catch { return {}; }
}

const defaultUrl = (t: UpstreamType) =>
  t === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com/v1";

async function callUpstream(cfg: RouterConfig, body: AnyObj): Promise<Response> {
  const url =
    cfg.type === "anthropic"
      ? `${cfg.url}/v1/messages`
      : cfg.type === "openai"
        ? `${cfg.url}/chat/completions`
        : cfg.url;
  const headers: Record<string, string> = { "content-type": "application/json", ...cfg.extraHeaders };
  if (cfg.type === "anthropic") {
    headers["x-api-key"] = cfg.key;
    headers["anthropic-version"] = "2023-06-01";
  } else if (cfg.key) {
    headers["authorization"] = `Bearer ${cfg.key}`;
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt <= (cfg.retries ?? 0); attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(cfg.timeoutMs ?? 120000),
      });
      if (res.status < 500 || attempt === cfg.retries) return res;
      lastErr = new Error(`upstream ${res.status}`);
    } catch (e) {
      lastErr = e;
      if (attempt === cfg.retries) throw e;
    }
  }
  throw lastErr;
}

/** Convert client request to upstream shape, call, convert response back. */
export async function route(client: ClientFormat, reqBody: AnyObj, cfg: RouterConfig): Promise<Response> {
  if (!clientKeyAllowed(cfg))
    return errorResponse(client, 401, "Invalid or missing client API key.");
  stats.total++;
  const clientModel = reqBody.model || "default";
  stats.byAlias[clientModel] = (stats.byAlias[clientModel] ?? 0) + 1;
  stats.byUpstreamType[cfg.type] = (stats.byUpstreamType[cfg.type] ?? 0) + 1;
  // Model alias: client calls any custom name (e.g. "anthropic/claude-5"),
  // upstream receives the real backend model (e.g. "deepseek/deepseek-v4.1-flash-1214-free").
  const model = cfg.model || resolveAlias(cfg.modelMap ?? {}, clientModel) || clientModel;
  let upstreamBody: AnyObj;
  if (cfg.type === "custom") {
    const oai = client === "openai" ? reqBody : anthropicToOpenai(reqBody);
    upstreamBody = { ...oai, model, stream: false };
  } else if (client === "openai" && cfg.type === "anthropic") {
    upstreamBody = { ...openaiToAnthropic(reqBody), model };
  } else if (client === "anthropic" && cfg.type === "openai") {
    upstreamBody = { ...anthropicToOpenai(reqBody), model };
  } else {
    upstreamBody = { ...reqBody, model };
  }

  const wantStream = !!reqBody.stream && cfg.type !== "custom";
  if (!wantStream) upstreamBody.stream = false;

  // Fallback chain: if the backend model fails, try the next model
  // (same upstream) before giving up. Client still sees its alias.
  const candidates = [model, ...(cfg.fallbackModels ?? []).filter((m) => m !== model)];
  let upstream: Response | null = null;
  let lastText = "";
  let lastStatus = 502;
  for (let i = 0; i < candidates.length; i++) {
    upstreamBody.model = candidates[i];
    try {
      const res = await callUpstream(cfg, upstreamBody);
      if (res.ok) { upstream = res; if (i > 0) stats.fallbacksUsed++; break; }
      lastStatus = res.status;
      lastText = await res.text();
    } catch (e) {
      lastStatus = 502;
      lastText = e instanceof Error ? e.message : String(e);
    }
  }
  if (!upstream) {
    stats.errors++;
    return errorResponse(client, lastStatus, `Upstream error: ${lastText.slice(0, 500)}`);
  }
  stats.ok++;

  // Upstream sometimes answers a stream request with plain JSON
  // (rate-limit / error body). Surface it properly instead of an empty stream.
  const upstreamIsSse = (upstream.headers.get("content-type") ?? "").includes("text/event-stream");
  if (wantStream && upstream.body && upstreamIsSse) {
    const sameFormat =
      (client === "openai" && cfg.type === "openai") ||
      (client === "anthropic" && cfg.type === "anthropic");
    if (sameFormat)
      return new Response(upstream.body, {
        headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
      });
    return new Response(translateStream(upstream.body, client, clientModel), {
      headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    });
  }

  const data = await upstream.json().catch(() => ({}));
  if (data?.error) {
    stats.errors++;
    const msg = typeof data.error === "string" ? data.error : data.error.message ?? JSON.stringify(data.error);
    return errorResponse(client, 502, `Upstream error: ${msg}`);
  }
  let out: AnyObj;
  if (cfg.type === "custom") {
    const text = customResponseText(data);
    out =
      client === "openai"
        ? openaiTextResponse(text, model)
        : openaiResponseToAnthropic(openaiTextResponse(text, model), model);
  } else if (client === "openai" && cfg.type === "anthropic") {
    out = anthropicResponseToOpenai(data, model);
  } else if (client === "anthropic" && cfg.type === "openai") {
    out = openaiResponseToAnthropic(data, model);
  } else {
    out = data;
  }
  out.model = clientModel; // client always sees the name it asked for
  return Response.json(out);
}

function openaiTextResponse(text: string, model: string): AnyObj {
  return {
    id: `chatcmpl-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

export function errorResponse(client: ClientFormat, status: number, message: string): Response {
  const body =
    client === "anthropic"
      ? { type: "error", error: { type: "api_error", message } }
      : { error: { message, type: "router_error", code: status } };
  return Response.json(body, { status });
}

/** Translate a text-delta SSE stream between OpenAI and Anthropic shapes. */
function translateStream(body: ReadableStream, client: ClientFormat, model: string): ReadableStream {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let buf = "";
  const id = client === "openai" ? `chatcmpl-${Date.now()}` : `msg_${Date.now()}`;
  return new ReadableStream({
    async start(controller) {
      const send = (s: string) => controller.enqueue(enc.encode(s));
      if (client === "anthropic") {
        send(`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id, type: "message", role: "assistant", model, content: [], stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } })}\n\n`);
        send(`event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })}\n\n`);
      }
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let json: AnyObj;
          try { json = JSON.parse(payload); } catch { continue; }
          const delta =
            client === "openai"
              ? json.delta?.type === "text_delta" ? json.delta.text : ""
              : json.choices?.[0]?.delta?.content ?? "";
          if (!delta) continue;
          if (client === "openai")
            send(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { content: delta }, finish_reason: null }] })}\n\n`);
          else
            send(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: delta } })}\n\n`);
        }
      }
      if (client === "openai") {
        send(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
        send("data: [DONE]\n\n");
      } else {
        send(`event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n\n`);
        send(`event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 0 } })}\n\n`);
        send(`event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`);
      }
      controller.close();
    },
  });
}
