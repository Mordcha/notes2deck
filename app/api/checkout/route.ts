import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { loggedOutCheckoutPath, planKey } from "@/lib/checkout-return";
import { startCheckout } from "@/lib/start-checkout";
import { baseUrl } from "@/lib/stripe";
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
  const plan = planKey(String((await req.formData()).get("plan")));
  if (!plan) return NextResponse.json({ error: "Unknown plan" }, { status: 400 });
  const s = await auth(); const email = s?.user?.email;
  // Path + query only. A hash in `next` is stripped by the magic-link callback and the buyer lands on `/`.
  if (!email) return NextResponse.redirect(new URL(loggedOutCheckoutPath(plan)!, baseUrl()), 303);
  return startCheckout(plan, email);
}
