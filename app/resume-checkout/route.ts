import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { planKey, resumeCheckoutPath, signInPath } from "@/lib/checkout-return";
import { startCheckout } from "@/lib/start-checkout";
import { baseUrl } from "@/lib/stripe";
import { allow } from "@/lib/limits";
import { clientIp } from "@/lib/ip";
import { log } from "@/lib/log";

// After the magic link, Auth.js sends the browser here with a session cookie (SameSite=Lax, so a
// top-level GET from the email client still carries it). A same-origin check would reject that
// navigation: webmail sets Sec-Fetch-Site: cross-site. The plan is an allowlist, and the Stripe
// session is the same one POST /api/checkout creates.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const plan = planKey(new URL(req.url).searchParams.get("plan"));
  if (!plan) return NextResponse.redirect(new URL("/#pricing", baseUrl()), 303);
  try {
    const s = await auth(); const email = s?.user?.email;
    if (!email) return NextResponse.redirect(new URL(signInPath(resumeCheckoutPath(plan)), baseUrl()), 303);
    if (!(await allow(`checkout:ip:${clientIp(req.headers)}`, 10, 3600))) return NextResponse.redirect(new URL("/#pricing", baseUrl()), 303);
    return await startCheckout(plan, email);
  } catch (e) {
    log.error("checkout_failed", e);
    return NextResponse.redirect(new URL("/account?checkout=error", baseUrl()), 303);
  }
}
