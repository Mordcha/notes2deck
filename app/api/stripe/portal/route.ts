import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getEnt } from "@/lib/entitlements";
import { withStripeCustomer } from "@/lib/stripe-customer";
import { stripe, baseUrl } from "@/lib/stripe";
import { allow } from "@/lib/limits";
import { clientIp } from "@/lib/ip";
import { sameOrigin } from "@/lib/origin";
import { log } from "@/lib/log";

// A portal configuration created here so Manage billing works even if the Stripe
// dashboard default was never saved. Subscribers can cancel at period end; everyone
// with a customer (including page-pack buyers) can see invoices and update a card.
async function configurationId() {
  const s = stripe();
  const list = await s.billingPortal.configurations.list({ active: true, limit: 20 });
  const ours = list.data.find((c) => c.metadata?.app === "notes2deck");
  if (ours) return ours.id;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://notes2deck.com").replace(/\/$/, "");
  const created = await s.billingPortal.configurations.create({
    name: "Notes2Deck",
    metadata: { app: "notes2deck" },
    default_return_url: `${site}/account`,
    business_profile: {
      headline: "Manage your Notes2Deck billing",
      privacy_policy_url: `${site}/privacy`,
      terms_of_service_url: `${site}/terms`,
    },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
    },
  });
  return created.id;
}

export async function POST(req: Request) {
  const back = new URL("/account", baseUrl());
  if (!sameOrigin(req)) return NextResponse.redirect(back, 303);
  try {
    const s = await auth();
    if (!s?.user?.email) return NextResponse.redirect(new URL("/signin?next=/account", baseUrl()), 303);
    const who = s.user.email.toLowerCase();
    if (!(await allow(`portal:ip:${clientIp(req.headers)}`, 30, 3600)) || !(await allow(`portal:em:${who}`, 20, 3600))) {
      back.searchParams.set("billing", "error");
      return NextResponse.redirect(back, 303);
    }
    if (!(await getEnt(who)).customerId) return NextResponse.redirect(back, 303);
    const configuration = await configurationId();
    const session = await withStripeCustomer(who, (customer) => stripe().billingPortal.sessions.create({
      customer,
      return_url: `${baseUrl()}/account`,
      configuration,
    }));
    return NextResponse.redirect(session.url, 303);
  } catch (err) {
    log.error("portal_failed", err);
    back.searchParams.set("billing", "error");
    return NextResponse.redirect(back, 303);
  }
}
