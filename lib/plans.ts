// Single source of truth for pricing. Stripe price IDs come from env (created by scripts/stripe-setup.mjs, test mode).
export type PlanKey = "paste_day" | "paste_month" | "docs_month" | "pack_100" | "pack_500";
export const PLANS: Record<PlanKey, { name: string; amount: number; mode: "payment" | "subscription"; env: string; pages?: number }> = {
  paste_day:   { name: "Paste day pass (24h)", amount: 100, mode: "payment", env: "STRIPE_PRICE_PASTE_DAY" },
  paste_month: { name: "Paste monthly", amount: 300, mode: "subscription", env: "STRIPE_PRICE_PASTE_MONTH" },
  docs_month:  { name: "Full docs monthly (~300 pages)", amount: 900, mode: "subscription", env: "STRIPE_PRICE_DOCS_MONTH" },
  pack_100:    { name: "Page pack: 100 pages", amount: 400, mode: "payment", env: "STRIPE_PRICE_PACK_100", pages: 100 },
  pack_500:    { name: "Page pack: 500 pages", amount: 1500, mode: "payment", env: "STRIPE_PRICE_PACK_500", pages: 500 },
};
export const priceId = (k: PlanKey) => process.env[PLANS[k].env] || "";
export const planByPrice = (id: string) => (Object.keys(PLANS) as PlanKey[]).find((k) => priceId(k) === id);

// Usage limits per tier. 1 page = 3,000 characters.
export const CHARS_PER_PAGE = 3000;
export const DOCS_PAGES_PER_MONTH = 300;
export const TIERS = {
  free:  { maxChars: 1500,  perHour: 3,  perDay: 5,   maxUploadBytes: 0,         maxPdfPages: 0 },
  paste: { maxChars: 20000, perHour: 30, perDay: 100, maxUploadBytes: 0,         maxPdfPages: 0 },
  docs:  { maxChars: 60000, perHour: 60, perDay: 300, maxUploadBytes: 3_000_000, maxPdfPages: 300 },
} as const;
export type Tier = keyof typeof TIERS;

// Pasted notes are billed by length (3,000 characters is one page). A PDF is billed the real
// page count, and never more than that: a 3-page file whose text estimates as 4 pages is 3.
export function pagesFor(chars: number, pdfPages?: number): number {
  if (chars <= 0) return 0;
  const estimate = Math.ceil(chars / CHARS_PER_PAGE);
  const pdf = Number(pdfPages);
  if (Number.isInteger(pdf) && pdf > 0) return Math.min(pdf, estimate);
  return estimate;
}

// The /try plan sentence. Full docs names the deck cap and the pages still left (monthly allowance plus packs).
export function planLine(tier: Tier, pagesRemaining = 0): string {
  const max = TIERS[tier].maxChars.toLocaleString();
  if (tier === "free") return `Free demo: paste up to ${max} characters of notes.`;
  if (tier === "docs") {
    const deckPages = Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE);
    return `Full docs: up to ${max} characters per deck (about ${deckPages} pages). ${pagesRemaining.toLocaleString()} pages left this period, including page packs.`;
  }
  return `Paste plan: up to ${max} characters of notes.`;
}
