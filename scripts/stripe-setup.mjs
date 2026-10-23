// One-time: create Notes2Deck products + prices in Stripe TEST mode and print the env lines to paste.
// The $12 Full docs and $2 day-pass prices were added on Oct 22, 2026 to the existing sandbox products
// (lookup keys stripe_price_docs_month_12 / stripe_price_paste_day_2); the $9 / $1 prices stay for old subscriptions.
// On a fresh account this script creates new products for every line.
// Usage: STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs   (refuses live keys)
import Stripe from "stripe";
const key = process.env.STRIPE_SECRET_KEY || "";
if (!key.startsWith("sk_test_")) { console.error("Use a sk_test_ key. Live setup is a separate, deliberate step."); process.exit(1); }
const s = new Stripe(key);
const items = [
  ["STRIPE_PRICE_PASTE_DAY_2", "Notes2Deck Paste day pass (24h, 5 decks)", 200, null],
  ["STRIPE_PRICE_PASTE_MONTH", "Notes2Deck Paste monthly", 300, "month"],
  ["STRIPE_PRICE_DOCS_MONTH_12", "Notes2Deck Full docs monthly (300 pages)", 1200, "month"],
  ["STRIPE_PRICE_PACK_100", "Notes2Deck page pack: 100 pages", 400, null],
  ["STRIPE_PRICE_PACK_500", "Notes2Deck page pack: 500 pages", 1500, null],
];
for (const [env, name, amount, interval] of items) {
  const lookup_key = env.toLowerCase();
  const found = (await s.prices.list({ lookup_keys: [lookup_key] })).data[0];
  const price = found || await s.prices.create({ currency: "usd", unit_amount: amount, lookup_key,
    product_data: { name }, ...(interval ? { recurring: { interval } } : {}) });
  console.log(`${env}=${price.id}`);
}
