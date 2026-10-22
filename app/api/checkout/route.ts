import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { PLANS, PlanKey, priceId } from "@/lib/plans";
import { stripe, baseUrl } from "@/lib/stripe";
import { getEnt, tierOf } from "@/lib/entitlements";
import { withStripeCustomer } from "@/lib/stripe-customer";
import { allow } from "@/lib/limits";
import { clientIp } from "@/lib/ip";
import { sameOrigin } from "@/lib/origin";
import { log } from "@/lib/log";

// POST form {plan} -> redirect to Stripe Checkout (test mode outside production).
export async function POST(req: Request) {
  try { return await checkout(req); }
  catch (e) { log.error("checkout_failed", e); return NextResponse.redirect(new URL("/account?checkout=error", baseUrl()), 303); }
}
async function checkout(req: Request) {
  if (!sameOrigin(req)) return NextResponse.redirect(new URL("/#pricing", baseUrl()), 303);
  if (!(await allow(`checkout:ip:${clientIp(req.headers)}`, 10, 3600))) return NextResponse.redirect(new URL("/#pricing", baseUrl()), 303);
  const plan = String((await req.formData()).get("plan")) as PlanKey;
  if (!PLANS[plan]) return NextResponse.json({ error: "Unknown plan" }, { status: 400 });
  const s = await auth(); const email = s?.user?.email;
  if (!email) return NextResponse.redirect(new URL(`/signin?next=/%23pricing`, baseUrl()), 303);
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
  }));
  return NextResponse.redirect(cs.url!, 303);
}
