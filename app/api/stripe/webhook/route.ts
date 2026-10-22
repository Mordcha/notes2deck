import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { PLANS, PlanKey, planByPrice } from "@/lib/plans";
import { updateEnt, emailForCustomer } from "@/lib/entitlements";
import { store } from "@/lib/store";
import { claimGrant } from "@/lib/grants";
import { log } from "@/lib/log";

// Grants entitlements. Subscribe to: checkout.session.completed, customer.subscription.created|updated|deleted.
export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature"); const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) { log.warn("stripe_webhook_rejected"); return NextResponse.json({ error: "rejected" }, { status: 400 }); }
  let ev: Stripe.Event;
  try { ev = stripe().webhooks.constructEvent(await req.text(), sig, secret); }
  catch { log.warn("stripe_bad_signature"); return NextResponse.json({ error: "rejected" }, { status: 400 }); }
  if (await store.get(`evt:${ev.id}`)) return NextResponse.json({ ok: true, duplicate: true });   // idempotency

  if (ev.type === "checkout.session.completed") {
    const cs = ev.data.object as Stripe.Checkout.Session;
    const email = (cs.metadata?.email || cs.client_reference_id || "").toLowerCase();
    const plan = cs.metadata?.plan as PlanKey | undefined;
    if (email && plan && cs.mode === "payment" && cs.payment_status === "paid" && cs.id && await claimGrant(cs.id)) {
      if (plan === "paste_day") await updateEnt(email, (e) => ({ ...e, dayPassUntil: Math.max(Date.now(), e.dayPassUntil || 0) + 86400_000 }));
      else if (PLANS[plan]?.pages) await updateEnt(email, (e) => ({ ...e, packPages: (e.packPages || 0) + PLANS[plan].pages! }));
    }
  } else if (ev.type.startsWith("customer.subscription.")) {
    const sub = ev.data.object as Stripe.Subscription;
    const email = (sub.metadata?.email || (await emailForCustomer(String(sub.customer))) || "").toLowerCase();
    const item = sub.items.data[0];
    const plan = (sub.metadata?.plan as PlanKey) || planByPrice(item?.price.id || "");
    if (email && (plan === "paste_month" || plan === "docs_month")) {
      const status = ev.type === "customer.subscription.deleted" ? "canceled" : sub.status;
      await updateEnt(email, (e) => ({ ...e, sub: { id: sub.id, plan, status,
        periodStart: (item?.current_period_start ?? 0) * 1000, periodEnd: (item?.current_period_end ?? 0) * 1000 } }));
    }
  }
  await store.set(`evt:${ev.id}`, 1, 7 * 86400);
  log.info("stripe_event", { type: ev.type, id: ev.id });
  return NextResponse.json({ ok: true });
}
