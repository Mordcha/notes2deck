import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { store } from "./store";

// Fixed-window rate limit in the shared store. Returns true when the call is allowed.
// atMs lets a later refund target the same bucket that was charged.
export async function allow(id: string, limit: number, windowSec: number, atMs = Date.now()) {
  const bucket = Math.floor(atMs / 1000 / windowSec);
  return (await store.incrby(`rl:${id}:${windowSec}:${bucket}`, 1, windowSec + 5)) <= limit;
}

const rlKey = (id: string, windowSec: number, atMs: number) =>
  `rl:${id}:${windowSec}:${Math.floor(atMs / 1000 / windowSec)}`;

// Read the current window without charging it. Sign-in peeks here, then `allow` runs once
// inside the Auth.js callback so the form and POST /api/auth/signin/resend share one count.
export async function underLimit(id: string, limit: number, windowSec: number, atMs = Date.now()) {
  const used = Number((await store.get(rlKey(id, windowSec, atMs))) ?? 0);
  return used < limit;
}

// Remaining charges in the current window. A multi-file quote reads this and does not increment it.
export async function chargesLeft(id: string, limit: number, windowSec: number, atMs = Date.now()) {
  const used = Number((await store.get(rlKey(id, windowSec, atMs))) ?? 0);
  return Math.max(0, limit - used);
}

export async function spendReserved(at = new Date()) {
  const day = at.toISOString().slice(0, 10);
  return Number((await store.get(`spend:${day}`)) ?? 0);
}

// Give back one charge from the bucket that was incremented at atMs. Never creates a negative key.
export async function refundCharge(id: string, windowSec: number, atMs: number) {
  const key = rlKey(id, windowSec, atMs);
  if (!(Number(await store.get(key) ?? 0) > 0)) return;
  await store.incrby(key, -1);
}

// Global daily xAI spend cap. We RESERVE a conservative estimate before each generation, so the cap holds even
// if the engine never reports back. Day = UTC. Measured on cost-fixes (eval it14/it15, PROMPTS_V1 with prompt
// caching, grok-4.20 non-reasoning): $0.0057-0.0061 per 1,000 chars, including repair and cover calls. We reserve
// $0.009 per 1,000 chars (about 1.5x) with a $0.012 floor for short notes, where the fixed prompt dominates.
function dollars(raw: string | undefined, fallback: string) {
  const n = Number(raw && raw.trim() ? raw : fallback);
  return Number.isFinite(n) && n > 0 ? n : Number(fallback);
}
export const DAILY_CAP_USD = dollars(process.env.XAI_DAILY_SPEND_CAP_USD, "5");
// Free and logged-out generations only. Paying plans share the global cap above.
export const FREE_DAILY_CAP_USD = dollars(process.env.XAI_FREE_DAILY_SPEND_CAP_USD, "1");
export const COST_PER_1K_CHARS_USD = 0.009;
export const MIN_COST_USD = 0.012;
export const estimateCostUsd = (chars: number) => Math.max(MIN_COST_USD, (chars / 1000) * COST_PER_1K_CHARS_USD);
export type SpendResult = "ok" | "free" | "global";
export async function reserveSpend(usd: number, free = false): Promise<SpendResult> {
  const day = new Date().toISOString().slice(0, 10);
  const ttl = 2 * 86400;
  const freeKey = `spend:free:${day}`;
  if (free) {
    const freeTotal = await store.incrbyfloat(freeKey, usd, ttl);
    if (freeTotal > FREE_DAILY_CAP_USD) { await store.incrbyfloat(freeKey, -usd); return "free"; }
  }
  const total = await store.incrbyfloat(`spend:${day}`, usd, ttl);
  if (total > DAILY_CAP_USD) {
    await store.incrbyfloat(`spend:${day}`, -usd);
    if (free) await store.incrbyfloat(freeKey, -usd);
    return "global";
  }
  return "ok";
}

// Short-lived signed ticket that lets the browser call the Python engine once for this exact text.
const SECRET = process.env.ENGINE_TICKET_SECRET || (process.env.VERCEL ? "" : "dev-only-ticket-secret");
// Every ticket has a random jti; the Python side burns it on first use (Redis SET NX), so tickets can't be replayed.
export type TicketKind = "gen" | "assemble" | "extract";
export function signTicket(p: { kind?: TicketKind; ttlSec?: number; [k: string]: unknown }) {
  if (!SECRET) throw new Error("ENGINE_TICKET_SECRET not set");
  const { ttlSec = 120, kind = "gen", ...rest } = p;
  const body = Buffer.from(JSON.stringify({ ...rest, kind, jti: randomUUID(), exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

// Free-demo charges for one issued ticket. Refunded only with a release token the Python
// function signs when generation throws before any cards are returned. Paid plans are not held.
const HOLD_TTL = 900;
type Hold = { at: number; charges: { id: string; windowSec: number }[] };

export async function holdAttempt(ticket: string, who: string, ip: string, at = Date.now()) {
  const jti = ticketJti(ticket);
  if (!jti) return;
  const charges = [
    { id: `${who}:h`, windowSec: 3600 },
    { id: `${who}:d`, windowSec: 86400 },
    { id: `ip:${ip}:free-d`, windowSec: 86400 },
  ];
  await store.set(`qhold:${jti}`, { at, charges } satisfies Hold, HOLD_TTL);
}

// Must match release_token() in api/_shared/common.py: unpadded base64url JSON, keys kind, jti, exp.
export function signRelease(jti: string, ttlSec = 600) {
  if (!SECRET) throw new Error("ENGINE_TICKET_SECRET not set");
  const body = Buffer.from(JSON.stringify({ kind: "release", jti, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

function ticketJti(ticket: string) {
  try {
    const body = ticket.slice(0, ticket.lastIndexOf("."));
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { jti?: string };
    return p.jti || "";
  } catch { return ""; }
}

function verifyRelease(token: string) {
  if (!SECRET) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", SECRET).update(body).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { kind?: string; jti?: string; exp?: number };
    if (p.kind !== "release" || !p.jti || typeof p.exp !== "number" || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p.jti;
  } catch { return null; }
}

// Apply a Python-signed release once. Returns false for a bad, expired, replayed, or hold-less token.
export async function releaseFreeAttempt(release: string) {
  const jti = verifyRelease(release);
  if (!jti) return false;
  if ((await store.incrby(`qrel:${jti}`, 1, HOLD_TTL)) !== 1) return false;
  const hold = await store.get<Hold>(`qhold:${jti}`);
  if (!hold?.charges?.length) return false;
  for (const c of hold.charges) await refundCharge(c.id, c.windowSec, hold.at);
  await store.del(`qhold:${jti}`);
  return true;
}
