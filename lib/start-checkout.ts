import { NextResponse } from "next/server";
import { PlanKey, PLANS, priceId } from "./plans";
import { stripe, baseUrl } from "./stripe";
import { getEnt, tierOf } from "./entitlements";
import { withStripeCustomer } from "./stripe-customer";
import { allow } from "./limits";

// Shared by the pricing form (POST /api/checkout) and the post-login resume (GET /resume-checkout).
export async function startCheckout(plan: PlanKey, email: string) {
  if (!(await allow(`checkout:em:${email.toLowerCase()}`, 8, 3600))) return NextResponse.redirect(new URL("/account?checkout=error", baseUrl()), 303);
  if (!process.env.STRIPE_SECRET_KEY || !priceId(plan)) return NextResponse.redirect(new URL("/account?payments=soon", baseUrl()), 303);
  const e = await getEnt(email);
  if (PLANS[plan].pages && tierOf(e) !== "docs") return NextResponse.redirect(new URL("/account?needs=docs", baseUrl()), 303);
  // Card and Link settle immediately. Bank debits and buy-now-pay-later can complete later, so they are left out.
  const cs = await withStripeCustomer(email, (customer) => stripe().checkout.sessions.create({
    mode: PLANS[plan].mode, customer, client_reference_id: email,
    line_items: [{ price: priceId(plan), quantity: 1 }],
    allowed_payment_method_types: ["card", "link"],
    metadata: { plan, email },
    ...(PLANS[plan].mode === "subscription" ? { subscription_data: { metadata: { plan, email } } } : {}),
    success_url: `${baseUrl()}/account?checkout=success`, cancel_url: `${baseUrl()}/#pricing`,
    allow_promotion_codes: true,
    // Checkout collects the billing address Stripe Tax needs. A Customer is always
    // passed and is created with an email only, so save that address and any name
    // Checkout collects (subscription Checkout always collects one).
    automatic_tax: { enabled: true },
    billing_address_collection: "auto",
    customer_update: { address: "auto", name: "auto" },
  }));
  return NextResponse.redirect(cs.url!, 303);
}
