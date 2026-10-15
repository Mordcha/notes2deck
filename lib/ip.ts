// Client IP for rate limiting. On Vercel, `x-real-ip` is set by the edge to the connecting client and cannot be
// supplied by the client; `x-forwarded-for` is rewritten by Vercel so its LEFTMOST entry is the client.
// Elsewhere (local dev, other proxies) these headers are client-controlled, so never trust them for auth decisions.
export function clientIp(h: Headers): string {
  const real = h.get("x-real-ip")?.trim();
  if (real && isIp(real)) return real;
  const left = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (left && isIp(left)) return left;
  return "unknown";
}
const isIp = (s: string) => /^[0-9.]{7,15}$/.test(s) || /^[0-9a-f:]{2,39}$/i.test(s);
