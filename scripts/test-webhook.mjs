import Stripe from "stripe";
const s = new Stripe("sk_test_dummy_local"); const now = Math.floor(Date.now()/1000);
const send = async (ev) => { const payload = JSON.stringify(ev);
  const header = s.webhooks.generateTestHeaderString({ payload, secret: "whsec_local_test" });
  const r = await fetch("http://localhost:3000/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": header, "content-type": "application/json" } });
  console.log(ev.type, r.status, await r.text()); };
await send({ id: "evt_test_sub1", type: "customer.subscription.created", data: { object: { id: "sub_test1", customer: "cus_test1", status: "active",
  metadata: { plan: "docs_month", email: "tester@example.com" }, items: { data: [{ price: { id: "price_docs_test" }, current_period_start: now, current_period_end: now + 30*86400 }] } } } });
await send({ id: "evt_test_pack", type: "checkout.session.completed", data: { object: { mode: "payment", payment_status: "paid", client_reference_id: "tester@example.com", metadata: { plan: "pack_100", email: "tester@example.com" } } } });
await send({ id: "evt_test_pack", type: "checkout.session.completed", data: { object: {} } });
const bad = await fetch("http://localhost:3000/api/stripe/webhook", { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=bad" } }); console.log("bad sig", bad.status);
