import { store } from "./store";
import { DOCS_PAGES_PER_MONTH, DAY_PASS_DECKS, Tier } from "./plans";

export type Ent = {
  customerId?: string;
  dayPassUntil?: number;                                   // ms epoch
  dayPassStart?: number;                                   // ms epoch the current run of passes began (deck counter key)
  dayPassDecks?: number;                                   // decks granted to the current run of passes (5 per purchase)
  sub?: { id: string; plan: "paste_month" | "docs_month"; status: string; periodEnd: number; periodStart: number };
  packPages?: number;                                      // purchased extra pages (never expire)
};
const key = (email: string) => `ent:${email.toLowerCase()}`;
export const getEnt = async (email: string) => (await store.get<Ent>(key(email))) || {};
export async function updateEnt(email: string, f: (e: Ent) => Ent) { const e = f(await getEnt(email)); await store.set(key(email), e); return e; }
export const setCustomerEmail = (customerId: string, email: string) => store.set(`cust:${customerId}`, email.toLowerCase());
export const emailForCustomer = (customerId: string) => store.get<string>(`cust:${customerId}`);

export const activeSub = (e: Ent) => e.sub && ["active", "trialing"].includes(e.sub.status) && e.sub.periodEnd > Date.now() ? e.sub : undefined;
// One $2 purchase adds 24 hours and 5 decks. Buying again while a pass is running extends the same run,
// so unused decks carry over; buying after it lapsed starts a new run with a fresh counter.
export function grantDayPass(e: Ent, now = Date.now()): Ent {
  const active = (e.dayPassUntil || 0) > now;
  return {
    ...e,
    dayPassUntil: Math.max(now, e.dayPassUntil || 0) + 86400_000,
    dayPassStart: active ? passRunId(e) : now,
    dayPassDecks: (active ? (e.dayPassDecks ?? DAY_PASS_DECKS) : 0) + DAY_PASS_DECKS,
  };
}
// Passes bought before deck counting existed have no dayPassStart; their run is keyed by dayPassUntil.
export const passRunId = (e: Ent) => e.dayPassStart ?? e.dayPassUntil ?? 0;

// Undo one day-pass purchase (a full refund or a dispute). Stacked passes lose 24 hours and
// DAY_PASS_DECKS. When nothing active is left, the pass fields are removed so the tier drops.
// A second call on an already-cleared entitlement changes nothing.
export function revokeDayPass(e: Ent, now = Date.now()): Ent {
  if (!e.dayPassUntil && !e.dayPassDecks && !e.dayPassStart) return e;
  const decks = Math.max(0, (e.dayPassDecks ?? DAY_PASS_DECKS) - DAY_PASS_DECKS);
  const until = (e.dayPassUntil || 0) - 86400_000;
  if (decks <= 0 || until <= now) {
    const next = { ...e };
    delete next.dayPassUntil;
    delete next.dayPassStart;
    delete next.dayPassDecks;
    return next;
  }
  return { ...e, dayPassDecks: decks, dayPassUntil: until };
}

export function tierOf(e: Ent): Tier {
  const s = activeSub(e);
  if (s?.plan === "docs_month") return "docs";
  if (s?.plan === "paste_month" || (e.dayPassUntil || 0) > Date.now()) return "paste";
  return "free";
}

// Docs-tier page accounting: monthly allowance first, then purchased packs.
export type PageSplit = { fromMonthly: number; fromPack: number; periodStart?: number };
const pagesKey = (email: string, periodStart?: number) => `pages:${email.toLowerCase()}:${periodStart ?? "none"}`;
const usageKey = (email: string, e: Ent) => pagesKey(email, activeSub(e)?.periodStart);
export async function pagesLeft(email: string, e: Ent) {
  const used = Number((await store.get(usageKey(email, e))) || 0);
  return Math.max(0, DOCS_PAGES_PER_MONTH - used) + (e.packPages || 0);
}
export async function consumePages(email: string, e: Ent, pages: number): Promise<PageSplit> {
  const periodStart = activeSub(e)?.periodStart;
  const k = pagesKey(email, periodStart);
  const used = Number((await store.get(k)) || 0);
  const fromMonthly = Math.min(pages, Math.max(0, DOCS_PAGES_PER_MONTH - used));
  await store.incrby(k, fromMonthly, 40 * 86400);
  const fromPack = pages - fromMonthly;
  if (fromPack > 0) await updateEnt(email, (x) => ({ ...x, packPages: Math.max(0, (x.packPages || 0) - fromPack) }));
  return { fromMonthly, fromPack, periodStart };
}
// Reverse a previous consumePages split. Monthly pages go back to the same billing period they came from.
export async function restorePages(email: string, split: PageSplit) {
  if (split.fromMonthly > 0) {
    const k = pagesKey(email, split.periodStart);
    const used = Number((await store.get(k)) || 0);
    const give = Math.min(split.fromMonthly, Math.max(0, used));
    if (give > 0) await store.incrby(k, -give, 40 * 86400);
  }
  if (split.fromPack > 0) await updateEnt(email, (x) => ({ ...x, packPages: (x.packPages || 0) + split.fromPack }));
}
