// Screenshots of key pages + a full UI run of free and Full docs (chunked) generation.
// Usage: node scripts/screens.mjs [next-server-log]   (servers running; for the docs run Next needs
// STRIPE_SECRET_KEY=sk_test_dummy_local STRIPE_WEBHOOK_SECRET=whsec_local_test and the log path)
import fs from "node:fs";
import { chromium } from "playwright";
import Stripe from "stripe";
const B = "http://localhost:3000", LOG = process.argv[2];
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
const shot = async (path, name) => { await p.goto(B + path); await p.screenshot({ path: `screens/${name}.png`, fullPage: true }); };
await shot("/", "landing"); await shot("/try", "try"); await shot("/guides/atomic-anki-cards", "guide"); await shot("/status", "status"); await shot("/privacy", "privacy-draft");
await p.goto(B + "/try"); await p.click("text=Use example notes"); await p.click("text=Make my deck");
await p.waitForSelector(".result", { timeout: 180000 }); await p.screenshot({ path: "screens/try-result.png", fullPage: true });
if (LOG) {
  const csrf = (await (await p.request.get(B + "/api/auth/csrf")).json()).csrfToken;
  await p.request.post(B + "/api/auth/signin/resend", { form: { email: "ui-docs@example.com", csrfToken: csrf, callbackUrl: "/account" } });
  await new Promise((r) => setTimeout(r, 500));
  await p.goto(fs.readFileSync(LOG, "utf8").match(/\[dev magic link\] ui-docs@example\.com: (\S+)/g).pop().split(": ")[1]);
  const s = new Stripe("sk_test_dummy_local"); const now = Math.floor(Date.now() / 1000);
  const ev = JSON.stringify({ id: "evt_ui_" + now, type: "customer.subscription.created", data: { object: { id: "sub_ui", customer: "cus_ui", status: "active",
    metadata: { plan: "docs_month", email: "ui-docs@example.com" }, items: { data: [{ price: { id: "x" }, current_period_start: now, current_period_end: now + 30 * 86400 }] } } } });
  await p.request.post(B + "/api/stripe/webhook", { data: ev, headers: { "stripe-signature": s.webhooks.generateTestHeaderString({ payload: ev, secret: "whsec_local_test" }), "content-type": "application/json" } });
  await p.goto(B + "/try");
  await p.setInputFiles('input[type=file]', "scripts/fixtures/sample.pdf");
  await p.waitForFunction(() => (document.querySelector("[aria-label='Your notes']")?.textContent || "").length > 1000, null, { timeout: 60000 });
  await p.locator("[aria-label='Your notes']").fill(fs.readFileSync("scripts/fixtures/long.txt", "utf8"));
  await p.screenshot({ path: "screens/try-docs.png", fullPage: true });
  await p.click("text=Make my deck"); await p.waitForSelector(".result", { timeout: 600000 });
  await p.screenshot({ path: "screens/try-docs-result.png", fullPage: true });
  console.log("docs result:", await p.textContent(".result p"));
}
await b.close();
