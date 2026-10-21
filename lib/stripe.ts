import Stripe from "stripe";
let s: Stripe | null = null;
export function stripe() {
  const k = process.env.STRIPE_SECRET_KEY;
  if (!k) throw new Error("STRIPE_SECRET_KEY not set");
  if (process.env.VERCEL_ENV !== "production" && !k.startsWith("sk_test_") && !k.startsWith("rk_test_"))
    throw new Error("Refusing to use a live Stripe key outside production");
  return (s ||= new Stripe(k, { timeout: 20000, maxNetworkRetries: 1 }));
}
export const baseUrl = () => process.env.AUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
