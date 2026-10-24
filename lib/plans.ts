// Single source of truth for pricing. Stripe price IDs come from env (created by scripts/stripe-setup.mjs, test mode).
// The $12 Full docs and $2 day-pass prices use new env names, so a deploy that still has only the old
// $9 / $1 price IDs shows "payments soon" instead of charging an old price under new copy.
// `legacyEnv` keeps webhooks for subscriptions on the old price mapping to the same plan.
export type PlanKey = "paste_day" | "paste_month" | "docs_month" | "pack_100" | "pack_500";
export const PLANS: Record<PlanKey, { name: string; amount: number; mode: "payment" | "subscription"; env: string; legacyEnv?: string[]; pages?: number }> = {
  paste_day:   { name: "Paste day pass (24h, 5 decks)", amount: 200, mode: "payment", env: "STRIPE_PRICE_PASTE_DAY_2", legacyEnv: ["STRIPE_PRICE_PASTE_DAY"] },
  paste_month: { name: "Paste monthly", amount: 300, mode: "subscription", env: "STRIPE_PRICE_PASTE_MONTH" },
  docs_month:  { name: "Full docs monthly (300 pages)", amount: 1200, mode: "subscription", env: "STRIPE_PRICE_DOCS_MONTH_12", legacyEnv: ["STRIPE_PRICE_DOCS_MONTH"] },
  pack_100:    { name: "Page pack: 100 pages", amount: 400, mode: "payment", env: "STRIPE_PRICE_PACK_100", pages: 100 },
  pack_500:    { name: "Page pack: 500 pages", amount: 1500, mode: "payment", env: "STRIPE_PRICE_PACK_500", pages: 500 },
};
export const priceId = (k: PlanKey) => process.env[PLANS[k].env] || "";
export const planByPrice = (id: string) => !id ? undefined : (Object.keys(PLANS) as PlanKey[]).find((k) =>
  priceId(k) === id || (PLANS[k].legacyEnv || []).some((e) => process.env[e] === id));
export const dollarsOf = (k: PlanKey) => { const c = PLANS[k].amount; return c % 100 ? `$${(c / 100).toFixed(2)}` : `$${c / 100}`; };

// Usage limits per tier. 1 page = 3,000 characters, for pasted text and uploaded files alike.
export const CHARS_PER_PAGE = 3000;
export const DOCS_PAGES_PER_MONTH = 300;
export const TIERS = {
  free:  { maxChars: 1500,    perHour: 3,  perDay: 5,   maxUploadBytes: 0,          maxPdfPages: 0 },
  paste: { maxChars: 20000,   perHour: 10, perDay: 10,  maxUploadBytes: 0,          maxPdfPages: 0 },
  docs:  { maxChars: 150_000, perHour: 60, perDay: 300, maxUploadBytes: 50_000_000, maxPdfPages: 50 },
} as const;
export type Tier = keyof typeof TIERS;
// Paste plan caps (server-side, lib/paste-caps.ts). Monthly: 300,000 characters per billing period.
// Day pass: 5 decks per pass (each purchase adds 5 and 24 hours). Both also have the 10 decks/day limit above.
export const PASTE_CHARS_PER_MONTH = 300_000;
export const DAY_PASS_DECKS = 5;
// Uploads without object storage (R2 env missing) go through the old base64 body, which Vercel caps near 4.5 MB.
export const LEGACY_UPLOAD_BYTES = 3_000_000;
// Build-time public flag: set NEXT_PUBLIC_R2_UPLOADS=1 (and redeploy) only together with the R2_* server env vars
// (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET). It decides the upload size the site
// advertises and the browser checks. The server decides on its own from the R2_* vars (app/api/ticket/route.ts),
// so with the flag off the copy shows the 3 MB fallback even if R2 happens to be configured.
export const R2_UPLOADS = process.env.NEXT_PUBLIC_R2_UPLOADS === "1";
// The one upload-size limit all copy and the /try check use.
export const UPLOAD_LIMIT_BYTES = R2_UPLOADS ? TIERS.docs.maxUploadBytes : LEGACY_UPLOAD_BYTES;
export const UPLOAD_LIMIT_MB = UPLOAD_LIMIT_BYTES / 1_000_000;

// Every deck is billed by length: 3,000 characters is one page. PDF page counts are not used for billing.
export function pagesFor(chars: number): number {
  if (!(chars > 0)) return 0;
  return Math.ceil(chars / CHARS_PER_PAGE);
}

// The /try plan sentence. Full docs names the deck cap and the pages still left (monthly allowance plus packs).
export function planLine(tier: Tier, pagesRemaining = 0): string {
  const max = TIERS[tier].maxChars.toLocaleString();
  if (tier === "free") return `Free demo: paste up to ${max} characters of notes.`;
  if (tier === "docs") {
    const deckPages = Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE);
    return `Full docs: up to ${max} characters per deck (about ${deckPages} pages). ${pagesRemaining.toLocaleString()} pages left this period, including page packs.`;
  }
  return `Paste plan: up to ${max} characters per deck and ${TIERS.paste.perDay} decks a day (day pass: ${DAY_PASS_DECKS} decks; monthly: ${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month).`;
}
