import { store, storeKind } from "./store";
// Configuration + dependency health. Exposes only booleans, never values.
export async function health() {
  let storeOk = false;
  try { const k = `health:${Date.now()}`; await store.set(k, 1, 30); storeOk = (await store.get(k)) === 1; await store.del(k); } catch { storeOk = false; }
  let engineOk: boolean | null = null;
  // Engine check: Python function answers 403 "invalid ticket" to an empty request when it is up.
  const base = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : process.env.LOCAL_PY_API === "1" || process.env.NODE_ENV === "development" ? "http://127.0.0.1:8001" : "";
  if (base) {
    try { const r = await fetch(`${base}/api/generate`, { method: "POST", body: "{}", signal: AbortSignal.timeout(5000) }); engineOk = r.status === 403; } catch { engineOk = false; }
  }
  const cfg = {
    xai: !!process.env.XAI_API_KEY || null,   // only visible to the Python function on Vercel; null = unknown from here
    ticketSecret: !!process.env.ENGINE_TICKET_SECRET,
    authSecret: !!process.env.AUTH_SECRET,
    emailSignIn: !!process.env.AUTH_RESEND_KEY,
    stripe: !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET,
    turnstile: !!process.env.TURNSTILE_SECRET_KEY,
  };
  return { ok: storeOk && engineOk !== false, time: new Date().toISOString(), store: { kind: storeKind, ok: storeOk }, engine: { ok: engineOk }, config: cfg,
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local" };
}

// Config stays hidden unless HEALTH_TOKEN is set and the HEALTH_TOKEN header matches it exactly.
export function visibleHealth<T extends { config: unknown }>(h: T, presented: string | null) {
  const token = process.env.HEALTH_TOKEN || "";
  if (token && presented === token) return h;
  const { config: _config, ...pub } = h;
  return pub;
}
