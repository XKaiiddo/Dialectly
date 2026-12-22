import { configFromRequest } from "@/lib/router/upstream";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const cfg = configFromRequest(req);
  const aliases = Object.entries(cfg.modelMap ?? {});
  const data = aliases.length
    ? aliases.map(([alias, backend]) => ({ id: alias, object: "model", owned_by: "dialectly", backend_model: backend, upstream_type: cfg.type }))
    : [{ id: cfg.model || "dialectly-default", object: "model", owned_by: "dialectly", upstream_type: cfg.type }];
  return Response.json({ object: "list", data });
}
