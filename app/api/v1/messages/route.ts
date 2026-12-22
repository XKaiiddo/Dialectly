import { configFromRequest, errorResponse, route } from "@/lib/router/upstream";

export const runtime = "nodejs";

// Anthropic-compatible endpoint. Upstream may be Anthropic, OpenAI, or custom.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body?.messages) return errorResponse("anthropic", 400, "messages[] is required");
  try {
    return await route("anthropic", body, configFromRequest(req));
  } catch (e) {
    return errorResponse("anthropic", 502, e instanceof Error ? e.message : "router failed");
  }
}
