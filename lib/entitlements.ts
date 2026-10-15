import { store } from "./store";
import { DOCS_PAGES_PER_MONTH, Tier } from "./plans";

export type Ent = {
  customerId?: string;
  dayPassUntil?: number;                                   // ms epoch
  sub?: { id: string; plan: "paste_month" | "docs_month"; status: string; periodEnd: number; periodStart: number };
  packPages?: number;                                      // purchased extra pages (never expire)
};
const key = (email: string) => `ent:${email.toLowerCase()}`;
export const getEnt = async (email: string) => (await store.get<Ent>(key(email))) || {};
export async function updateEnt(email: string, f: (e: Ent) => Ent) { const e = f(await getEnt(email)); await store.set(key(email), e); return e; }
export const setCustomerEmail = (customerId: string, email: string) => store.set(`cust:${customerId}`, email.toLowerCase());
export const emailForCustomer = (customerId: string) => store.get<string>(`cust:${customerId}`);

const activeSub = (e: Ent) => e.sub && ["active", "trialing"].includes(e.sub.status) && e.sub.periodEnd > Date.now() ? e.sub : undefined;
export function tierOf(e: Ent): Tier {
  const s = activeSub(e);
  if (s?.plan === "docs_month") return "docs";
  if (s?.plan === "paste_month" || (e.dayPassUntil || 0) > Date.now()) return "paste";
  return "free";
}

// Docs-tier page accounting: monthly allowance first, then purchased packs.
const usageKey = (email: string, e: Ent) => `pages:${email.toLowerCase()}:${activeSub(e)?.periodStart ?? "none"}`;
export async function pagesLeft(email: string, e: Ent) {
  const used = Number((await store.get(usageKey(email, e))) || 0);
  return Math.max(0, DOCS_PAGES_PER_MONTH - used) + (e.packPages || 0);
}
export async function consumePages(email: string, e: Ent, pages: number) {
  const k = usageKey(email, e);
  const used = Number((await store.get(k)) || 0);
  const fromMonthly = Math.min(pages, Math.max(0, DOCS_PAGES_PER_MONTH - used));
  await store.incrby(k, fromMonthly, 40 * 86400);
  const fromPack = pages - fromMonthly;
  if (fromPack > 0) await updateEnt(email, (x) => ({ ...x, packPages: Math.max(0, (x.packPages || 0) - fromPack) }));
}
