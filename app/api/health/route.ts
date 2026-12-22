export async function GET() {
  return Response.json({ ok: true, service: "dialectly", time: new Date().toISOString() });
}
