// One-time: create Notes2Deck products + prices in Stripe TEST mode and print the env lines to paste.
// Usage: STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs   (refuses live keys)
import Stripe from "stripe";
const key = process.env.STRIPE_SECRET_KEY || "";
if (!key.startsWith("sk_test_")) { console.error("Use a sk_test_ key. Live setup is a separate, deliberate step."); process.exit(1); }
const s = new Stripe(key);
const items = [
  ["STRIPE_PRICE_PASTE_DAY", "Notes2Deck Paste day pass (24h)", 100, null],
  ["STRIPE_PRICE_PASTE_MONTH", "Notes2Deck Paste monthly", 300, "month"],
  ["STRIPE_PRICE_DOCS_MONTH", "Notes2Deck Full docs monthly (~300 pages)", 900, "month"],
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
