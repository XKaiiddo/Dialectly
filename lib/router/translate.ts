// Dialectly — pure format translation.
// OpenAI Chat Completions  <->  Anthropic Messages  <->  Custom JSON APIs.
// No network here: every function is unit-testable.

export type UpstreamType = "openai" | "anthropic" | "custom";

export interface RouterConfig {
  type: UpstreamType;
  url: string; // base URL, e.g. https://api.openai.com/v1 or https://api.anthropic.com
  key: string;
  model?: string; // force this model upstream (optional)
  modelMap?: Record<string, string>; // client alias -> real backend model (wildcards: "claude-*")
  clientKey?: string; // key the client presented (for ROUTER_CLIENT_KEYS gate)
  fallbackModels?: string[]; // tried in order if the backend model fails
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
}

type AnyObj = Record<string, any>;

const textOf = (content: any): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((p) => (typeof p === "string" ? p : p?.text ?? p?.content ?? ""))
      .join("");
  return "";
};

/** OpenAI request -> Anthropic Messages request */
export function openaiToAnthropic(req: AnyObj): AnyObj {
  const system: string[] = [];
  const messages: AnyObj[] = [];
  for (const m of req.messages ?? []) {
    if (m.role === "system" || m.role === "developer") {
      system.push(textOf(m.content));
    } else if (m.role === "tool") {
      messages.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: m.tool_call_id, content: textOf(m.content) }],
      });
    } else if (m.role === "assistant" && m.tool_calls?.length) {
      const content: AnyObj[] = [];
      if (textOf(m.content)) content.push({ type: "text", text: textOf(m.content) });
      for (const tc of m.tool_calls)
        content.push({
          type: "tool_use",
          id: tc.id,
          name: tc.function?.name,
          input: safeJson(tc.function?.arguments),
        });
      messages.push({ role: "assistant", content });
    } else {
      messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: textOf(m.content) });
    }
  }
  const out: AnyObj = {
    model: req.model,
    messages,
    max_tokens: req.max_tokens ?? req.max_completion_tokens ?? 4096,
  };
  if (system.length) out.system = system.join("\n\n");
  if (req.temperature != null) out.temperature = req.temperature;
  if (req.top_p != null) out.top_p = req.top_p;
  if (req.stop) out.stop_sequences = Array.isArray(req.stop) ? req.stop : [req.stop];
  if (req.stream) out.stream = true;
  if (req.tools?.length)
    out.tools = req.tools.map((t: AnyObj) => ({
      name: t.function?.name ?? t.name,
      description: t.function?.description ?? t.description ?? "",
      input_schema: t.function?.parameters ?? t.input_schema ?? { type: "object", properties: {} },
    }));
  if (req.tool_choice && req.tool_choice !== "auto")
    out.tool_choice =
      req.tool_choice === "none"
        ? { type: "none" }
        : req.tool_choice === "required"
          ? { type: "any" }
          : { type: "tool", name: req.tool_choice.function?.name };
  return out;
}

/** Anthropic Messages request -> OpenAI request */
export function anthropicToOpenai(req: AnyObj): AnyObj {
  const messages: AnyObj[] = [];
  if (req.system) messages.push({ role: "system", content: textOf(req.system) });
  for (const m of req.messages ?? []) {
    if (Array.isArray(m.content)) {
      const toolResults = m.content.filter((p: AnyObj) => p.type === "tool_result");
      const toolUses = m.content.filter((p: AnyObj) => p.type === "tool_use");
      const text = textOf(m.content.filter((p: AnyObj) => p.type === "text"));
      for (const tr of toolResults)
        messages.push({ role: "tool", tool_call_id: tr.tool_use_id, content: textOf(tr.content) });
      if (toolUses.length)
        messages.push({
          role: "assistant",
          content: text || null,
          tool_calls: toolUses.map((tu: AnyObj) => ({
            id: tu.id,
            type: "function",
            function: { name: tu.name, arguments: JSON.stringify(tu.input ?? {}) },
          })),
        });
      else if (text && !toolResults.length) messages.push({ role: m.role, content: text });
    } else {
      messages.push({ role: m.role, content: textOf(m.content) });
    }
  }
  const out: AnyObj = { model: req.model, messages };
  if (req.max_tokens != null) out.max_tokens = req.max_tokens;
  if (req.temperature != null) out.temperature = req.temperature;
  if (req.top_p != null) out.top_p = req.top_p;
  if (req.stop_sequences) out.stop = req.stop_sequences;
  if (req.stream) out.stream = true;
  if (req.tools?.length)
    out.tools = req.tools.map((t: AnyObj) => ({
      type: "function",
      function: { name: t.name, description: t.description ?? "", parameters: t.input_schema ?? {} },
    }));
  if (req.tool_choice)
    out.tool_choice =
      req.tool_choice.type === "any"
        ? "required"
        : req.tool_choice.type === "tool"
          ? { type: "function", function: { name: req.tool_choice.name } }
          : req.tool_choice.type;
  return out;
}

/** Anthropic response -> OpenAI response */
export function anthropicResponseToOpenai(res: AnyObj, model: string): AnyObj {
  const text = (res.content ?? []).filter((c: AnyObj) => c.type === "text").map((c: AnyObj) => c.text).join("");
  const toolCalls = (res.content ?? [])
    .filter((c: AnyObj) => c.type === "tool_use")
    .map((c: AnyObj) => ({
      id: c.id,
      type: "function",
      function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
    }));
  return {
    id: res.id ?? `chatcmpl-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: res.model ?? model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: text || null,
          ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
        },
        finish_reason:
          res.stop_reason === "tool_use" ? "tool_calls" : res.stop_reason === "max_tokens" ? "length" : "stop",
      },
    ],
    usage: {
      prompt_tokens: res.usage?.input_tokens ?? 0,
      completion_tokens: res.usage?.output_tokens ?? 0,
      total_tokens: (res.usage?.input_tokens ?? 0) + (res.usage?.output_tokens ?? 0),
    },
  };
}

/** OpenAI response -> Anthropic response */
export function openaiResponseToAnthropic(res: AnyObj, model: string): AnyObj {
  const msg = res.choices?.[0]?.message ?? {};
  const content: AnyObj[] = [];
  if (msg.content) content.push({ type: "text", text: textOf(msg.content) });
  for (const tc of msg.tool_calls ?? [])
    content.push({
      type: "tool_use",
      id: tc.id,
      name: tc.function?.name,
      input: safeJson(tc.function?.arguments),
    });
  if (!content.length) content.push({ type: "text", text: "" });
  const finish = res.choices?.[0]?.finish_reason;
  return {
    id: res.id ?? `msg_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: res.model ?? model,
    content,
    stop_reason: finish === "tool_calls" ? "tool_use" : finish === "length" ? "max_tokens" : "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: res.usage?.prompt_tokens ?? 0,
      output_tokens: res.usage?.completion_tokens ?? 0,
    },
  };
}

/** Any custom JSON response -> plain assistant text */
export function customResponseText(res: any): string {
  if (typeof res === "string") return res;
  const candidates = [
    res?.choices?.[0]?.message?.content,
    res?.choices?.[0]?.text,
    res?.response,
    res?.output,
    res?.text,
    res?.result,
    res?.message,
    textOf(res?.content),
  ];
  for (const c of candidates) if (typeof c === "string" && c) return c;
  return "";
}

export function safeJson(s: any): AnyObj {
  if (s && typeof s === "object") return s;
  try {
    return JSON.parse(s ?? "{}");
  } catch {
    return {};
  }
}
