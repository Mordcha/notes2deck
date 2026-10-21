// Cross-site POSTs are rejected. Browsers send Origin; a missing Origin with no
// Sec-Fetch-Site is a non-browser client (curl, server jobs) and is allowed.
export function sameOrigin(req: Request): boolean {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  if (!host) return false;
  const origin = req.headers.get("origin");
  if (origin) {
    try { return new URL(origin).host.toLowerCase() === host; }
    catch { return false; }
  }
  const site = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (site) return site === "same-origin" || site === "same-site" || site === "none";
  return true;
}
