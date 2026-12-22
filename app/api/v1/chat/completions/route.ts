import { configFromRequest, errorResponse, route } from "@/lib/router/upstream";

export const runtime = "nodejs";

// OpenAI-compatible endpoint. Upstream may be OpenAI, Anthropic, or custom.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body?.messages) return errorResponse("openai", 400, "messages[] is required");
  try {
    return await route("openai", body, configFromRequest(req));
  } catch (e) {
    return errorResponse("openai", 502, e instanceof Error ? e.message : "router failed");
  }
}
