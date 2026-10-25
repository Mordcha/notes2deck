// A page redirect drops the hash. The Location header has to carry it.
export function GET() {
  return new Response(null, { status: 308, headers: { Location: "/#pricing" } });
}
export function HEAD() {
  return GET();
}
