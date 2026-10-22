import { store, storeKind } from "./store";
import { turnstileEnabled } from "./turnstile";
// Configuration + dependency health. Exposes only booleans, never values.
export async function health() {
  let storeOk = false;
  try { const k = `health:${Date.now()}`; await store.set(k, 1, 30); storeOk = (await store.get(k)) === 1; await store.del(k); } catch { storeOk = false; }
  let engineOk: boolean | null = null;
  // Engine check: Python function answers 403 "invalid ticket" to an empty request when it is up.
  // VERCEL_URL is this deployment's own host, which is login-protected in production, so prefer the public origin.
  const base = engineBase();
  if (base) {
    try { const r = await fetch(`${base}/api/generate`, { method: "POST", body: "{}", signal: AbortSignal.timeout(5000) }); engineOk = r.status === 403; } catch { engineOk = false; }
  }
  const cfg = {
    xai: !!process.env.XAI_API_KEY || null,   // only visible to the Python function on Vercel; null = unknown from here
    ticketSecret: !!process.env.ENGINE_TICKET_SECRET,
    authSecret: !!process.env.AUTH_SECRET,
    emailSignIn: !!process.env.AUTH_RESEND_KEY,
    stripe: !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET,
    turnstile: turnstileEnabled(),
  };
  return { ok: storeOk && engineOk !== false, time: new Date().toISOString(), store: { kind: storeKind, ok: storeOk }, engine: { ok: engineOk }, config: cfg,
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local" };
}

// Public site first, then the production alias, then this deployment or the local Python process.
export function engineBase() {
  const pub = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  if (pub) return pub;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.LOCAL_PY_API === "1" || process.env.NODE_ENV === "development") return "http://127.0.0.1:8001";
  return "";
}

// Config stays hidden unless HEALTH_TOKEN is set and the HEALTH_TOKEN header matches it exactly.
export function visibleHealth<T extends { config: unknown }>(h: T, presented: string | null) {
  const token = process.env.HEALTH_TOKEN || "";
  if (token && presented === token) return h;
  const { config: _config, ...pub } = h;
  return pub;
}
