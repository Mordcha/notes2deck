import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { PLANS, PlanKey, planByPrice } from "@/lib/plans";
import { updateEnt, emailForCustomer, grantDayPass, revokeDayPass } from "@/lib/entitlements";
import { dayPassRevokeAction } from "@/lib/day-pass-revoke";
import { store } from "@/lib/store";
import { claimGrant, claimRevoke, releaseRevoke } from "@/lib/grants";
import { log } from "@/lib/log";

// Grants and revokes entitlements. The Dashboard endpoint must subscribe to:
// checkout.session.completed, customer.subscription.created|updated|deleted,
// charge.refunded, and charge.dispute.created.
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
      if (plan === "paste_day") await updateEnt(email, (e) => grantDayPass(e));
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
  } else if (ev.type === "charge.refunded" || ev.type === "charge.dispute.created") {
    await revokeDayPassEvent(ev);
  }
  await store.set(`evt:${ev.id}`, 1, 7 * 86400);
  log.info("stripe_event", { type: ev.type, id: ev.id });
  return NextResponse.json({ ok: true });
}

function stripeId(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof (value as { id: unknown }).id === "string") return (value as { id: string }).id;
  return "";
}

// The grant was written to metadata.email (else client_reference_id). The customer map is the fallback.
async function dayPassPurchase(charge: Stripe.Charge): Promise<{ email: string; plan: string; paymentId: string }> {
  const paymentIntent = stripeId(charge.payment_intent);
  const customer = stripeId(charge.customer);
  let plan = "";
  let fromSession = "";
  if (paymentIntent) {
    const list = await stripe().checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 });
    const cs = list.data[0];
    if (cs) {
      plan = cs.metadata?.plan || "";
      fromSession = cs.metadata?.email || cs.client_reference_id || cs.customer_email || cs.customer_details?.email || "";
    }
  }
  const fromCustomer = customer ? (await emailForCustomer(customer)) || "" : "";
  return { email: (fromSession || fromCustomer).toLowerCase(), plan, paymentId: paymentIntent || charge.id };
}

async function revokeDayPassEvent(ev: Stripe.Event) {
  const dispute = ev.type === "charge.dispute.created";
  let charge: Stripe.Charge;
  if (dispute) {
    const d = ev.data.object as Stripe.Dispute;
    charge = typeof d.charge === "string" ? await stripe().charges.retrieve(d.charge) : d.charge;
  } else {
    charge = ev.data.object as Stripe.Charge;
  }
  const purchase = await dayPassPurchase(charge);
  const action = dayPassRevokeAction({
    plan: purchase.plan,
    amount: charge.amount,
    amountRefunded: charge.amount_refunded,
    dispute,
  });
  if (action !== "revoke" || !purchase.email) {
    log.info("day_pass_revoke_skipped", { type: ev.type, id: ev.id, reason: purchase.email ? action : "missing" });
    return;
  }
  if (!(await claimRevoke(purchase.paymentId))) {
    log.info("day_pass_revoke_skipped", { type: ev.type, id: ev.id, reason: "already" });
    return;
  }
  try {
    await updateEnt(purchase.email, (e) => revokeDayPass(e));
  } catch (err) {
    await releaseRevoke(purchase.paymentId);
    throw err;
  }
  log.info("day_pass_revoked", { type: ev.type, id: ev.id });
}
