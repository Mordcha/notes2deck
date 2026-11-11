import { store } from "./store";
import { Ent, activeSub, passRunId } from "./entitlements";
import { PASTE_CHARS_PER_MONTH, DAY_PASS_DECKS, dollarsOf } from "./plans";

// Server-side Paste caps, on the same Upstash counters as the rate limits:
//  - monthly subscribers: PASTE_CHARS_PER_MONTH characters per billing period;
//  - day-pass buyers: DAY_PASS_DECKS decks per pass run, and the same monthly character cap per UTC calendar month.
// Each counter is incremented first and rolled back when it goes over, so two parallel requests cannot both slip past.
// Charges are not refunded when generation later fails (a known limitation, same as the hourly/daily limits).
export type PasteCharge = { key: string; n: number }[];
export type PasteResult = { ok: true; charge: PasteCharge } | { ok: false; status: number; error: string };


const monthStart = (now: number) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
const nextMonth = (now: number) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function pastePeriod(e: Ent, now = Date.now()) {
  const s = activeSub(e);
  if (s?.plan === "paste_month") return { id: `s${s.periodStart}`, resets: s.periodEnd, monthly: true };
  return { id: `m${day(monthStart(now)).slice(0, 7)}`, resets: nextMonth(now), monthly: false };
}
export const pasteCharsKey = (email: string, periodId: string) => `paste:chars:${email.toLowerCase()}:${periodId}`;
export const passDecksKey = (email: string, runId: number) => `paste:pass:${email.toLowerCase()}:${runId}`;

export async function pasteCharsUsed(email: string, e: Ent, now = Date.now()) {
  return Number((await store.get(pasteCharsKey(email, pastePeriod(e, now).id))) || 0);
}

export async function passDecksLeft(email: string, e: Ent) {
  if (!((e.dayPassUntil || 0) > Date.now())) return 0;
  const used = Number((await store.get(passDecksKey(email, passRunId(e)))) || 0);
  return Math.max(0, (e.dayPassDecks ?? DAY_PASS_DECKS) - used);
}

export async function chargePaste(email: string, e: Ent, chars: number, now = Date.now()): Promise<PasteResult> {
  const charge: PasteCharge = [];
  const period = pastePeriod(e, now);
  if (!period.monthly) {
    const granted = e.dayPassDecks ?? DAY_PASS_DECKS;
    const key = passDecksKey(email, passRunId(e));
    const used = await store.incrby(key, 1, Math.ceil(((e.dayPassUntil || now) - now) / 1000) + 2 * 86400);
    if (used > granted) {
      await store.incrby(key, -1);
      return { ok: false, status: 402, error: `You've used all ${granted} decks on your day pass. Get another day pass (${dollarsOf("paste_day")} for ${DAY_PASS_DECKS} more decks) or Paste monthly (${dollarsOf("paste_month")}/month).` };
    }
    charge.push({ key, n: 1 });
  }
  const ckey = pasteCharsKey(email, period.id);
  const total = await store.incrby(ckey, chars, 40 * 86400);
  if (total > PASTE_CHARS_PER_MONTH) {
    await store.incrby(ckey, -chars);
    await refundPaste(charge);
    const left = Math.max(0, PASTE_CHARS_PER_MONTH - (total - chars));
    const resets = day(Math.max(period.resets, now + 1));
    const cap = PASTE_CHARS_PER_MONTH.toLocaleString();
    return { ok: false, status: 402, error: left > 0
      ? `This deck is ${chars.toLocaleString()} characters and you have ${left.toLocaleString()} of your ${cap} monthly Paste characters left. Shorten the notes, or wait until ${resets} when it resets.`
      : `You've used your ${cap} Paste characters for this month. It resets on ${resets}. Full docs (${dollarsOf("docs_month")}/month) includes 300 pages.` };
  }
  charge.push({ key: ckey, n: chars });
  return { ok: true, charge };
}

// Give back a charge when the request is refused after chargePaste (spend cap, errors before a ticket is issued).
export async function refundPaste(charge: PasteCharge) {
  for (const c of charge) {
    const cur = Number((await store.get(c.key)) || 0);
    const give = Math.min(c.n, Math.max(0, cur));
    if (give > 0) await store.incrby(c.key, -give);
  }
}

