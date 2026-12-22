import { stats } from "@/lib/router/upstream";

export async function GET() {
  return Response.json({ service: "dialectly", ...stats });
}
