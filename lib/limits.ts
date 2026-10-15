import { createHmac, randomUUID } from "crypto";
import { store } from "./store";

// Fixed-window rate limit in the shared store. Returns true when the call is allowed.
export async function allow(id: string, limit: number, windowSec: number) {
  const bucket = Math.floor(Date.now() / 1000 / windowSec);
  return (await store.incrby(`rl:${id}:${windowSec}:${bucket}`, 1, windowSec + 5)) <= limit;
}

// Global daily xAI spend cap. We RESERVE a conservative estimate before each generation
// (measured: ~$0.004 per 1,000 chars with grok-4.20 non-reasoning; we reserve 1.5x), so the cap holds even if the
// engine never reports back. Day = UTC.
export const DAILY_CAP_USD = Number(process.env.XAI_DAILY_SPEND_CAP_USD || "5");
export const estimateCostUsd = (chars: number) => Math.max(0.005, (chars / 1000) * 0.006);
export async function reserveSpend(usd: number) {
  const k = `spend:${new Date().toISOString().slice(0, 10)}`;
  const total = await store.incrbyfloat(k, usd, 2 * 86400);
  if (total > DAILY_CAP_USD) { await store.incrbyfloat(k, -usd); return false; }
  return true;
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
