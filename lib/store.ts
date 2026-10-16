// Shared key-value store. Production: Upstash Redis (works with Vercel's Upstash/KV marketplace integration).
// Local dev without Upstash env vars: in-memory fallback (single process only, NOT for production).
import { Redis } from "@upstash/redis";

export interface Store {
  get<T = unknown>(k: string): Promise<T | null>;
  set(k: string, v: unknown, ttlSec?: number): Promise<void>;
  del(k: string): Promise<void>;
  incrby(k: string, n: number, ttlSec?: number): Promise<number>;
  incrbyfloat(k: string, n: number, ttlSec?: number): Promise<number>;
}

const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

function upstash(): Store {
  const r = new Redis({ url: url!, token: token! });
  return {
    get: (k) => r.get(k),
    set: async (k, v, ttl) => { ttl ? await r.set(k, v, { ex: ttl }) : await r.set(k, v); },
    del: async (k) => { await r.del(k); },
    incrby: async (k, n, ttl) => { const v = await r.incrby(k, n); if (ttl && v === n) await r.expire(k, ttl); return v; },
    incrbyfloat: async (k, n, ttl) => { const v = Number(await r.incrbyfloat(k, n)); if (ttl) await r.expire(k, ttl, "NX"); return v; },
  };
}

function memory(): Store {
  const g = globalThis as unknown as { __n2dMem?: Map<string, { v: unknown; exp?: number }> };
  const m = (g.__n2dMem ||= new Map());
  const live = (k: string) => { const e = m.get(k); if (e?.exp && e.exp < Date.now()) { m.delete(k); return undefined; } return e; };
  const put = (k: string, v: unknown, ttl?: number) => m.set(k, { v, exp: ttl ? Date.now() + ttl * 1000 : live(k)?.exp });
  return {
    get: async <T,>(k: string) => (live(k)?.v as T) ?? null,
    set: async (k, v, ttl) => { m.set(k, { v: JSON.parse(JSON.stringify(v)), exp: ttl ? Date.now() + ttl * 1000 : undefined }); },
    del: async (k) => { m.delete(k); },
    incrby: async (k, n, ttl) => { const e = live(k); const v = Number(e?.v ?? 0) + n; put(k, v, e ? undefined : ttl); return v; },
    incrbyfloat: async (k, n, ttl) => { const e = live(k); const v = Number(e?.v ?? 0) + n; put(k, v, e ? undefined : ttl); return v; },
  };
}

// Do not throw while the module loads. `next build` on Vercel sets VERCEL_ENV=production
// and imports every route; secrets may still be absent. Calls fail later with the same error.
function unconfigured(): Store {
  const fail = async () => { throw new Error("UPSTASH_REDIS_REST_URL/TOKEN required in production"); };
  return { get: fail, set: fail, del: fail, incrby: fail, incrbyfloat: fail };
}
const production = process.env.VERCEL_ENV === "production";
export const store: Store = url && token ? upstash() : production ? unconfigured() : memory();
export const storeKind = url && token ? "upstash" : production ? "unconfigured" : "memory";
