// Cloudflare Turnstile bot check. OFF unless both TURNSTILE_SECRET_KEY and NEXT_PUBLIC_TURNSTILE_SITE_KEY
// are set. The site key is inlined at build time, so the widget appears on the next deploy after it is set.
// Uses only the public siteverify endpoint; no account is created by this code.
import { log } from "./log";
export const turnstileEnabled = () => !!process.env.TURNSTILE_SECRET_KEY && !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
export async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  if (!turnstileEnabled()) return true;
  if (!token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: token, ...(ip !== "unknown" ? { remoteip: ip } : {}) }),
    });
    const j = (await r.json()) as { success?: boolean; "error-codes"?: string[] };
    if (!j.success) log.warn("turnstile_failed", { codes: j["error-codes"] });
    return !!j.success;
  } catch (e) {
    log.error("turnstile_error", e);
    return false;   // fail closed for anonymous traffic
  }
}
