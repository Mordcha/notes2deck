// End-to-end checks against a local server (next start with LOCAL_PY_API=1 + scripts/dev_api.py).
// Start Next with: STRIPE_SECRET_KEY=sk_test_dummy_local STRIPE_WEBHOOK_SECRET=whsec_local_test (no Stripe account needed).
// Usage: node scripts/test-integration.mjs <path-to-next-server-log>
import fs from "node:fs";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import Stripe from "stripe";
const B = "http://localhost:3000", LOG = process.argv[2];
const jar = new Map();
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
async function req(path, { method = "GET", json, form, headers = {}, raw } = {}) {
  const h = { cookie: cookie(), ...headers };
  let body = raw;
  if (json) { h["content-type"] = "application/json"; body = JSON.stringify(json); }
  if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
  const r = await fetch(B + path, { method, headers: h, body, redirect: "manual" });
  for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(";"); const i = kv.indexOf("="); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
  return { status: r.status, j, loc: r.headers.get("location") };
}
const ok = (m) => console.log("  ✓ " + m);
const notes = fs.readFileSync(new URL("./fixtures/long.txt", import.meta.url), "utf8");
const short = notes.slice(0, 1400);
const ip = (n) => ({ "x-real-ip": `203.0.113.${n}` });

console.log("1) abuse");
{
  const denied = await req("/api/extract", { method: "POST", raw: "not-json", headers: { "content-type": "text/plain" } });
  assert.equal(denied.status, 401, JSON.stringify(denied.j));
  assert.match(denied.j.error, /Sign in required/);
  const boundary = "----n2dgate";
  const multipart = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4 tiny\r\n--${boundary}--\r\n`;
  assert.equal((await req("/api/extract", { method: "POST", raw: multipart, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } })).status, 401);
  assert.equal((await req("/api/ticket", { method: "POST", json: { kind: "extract", sha256: "ab".repeat(32), bytes: 5600 } })).status, 401);
  assert.equal((await req("/api/import/notion", { method: "POST", json: { url: "https://www.notion.so/Notion-Official-83715d7703ee4b8699b5e659a4712dd8" } })).status, 401);
  ok("signed-out upload, presign, and Notion import are 401 before the file is read");
}
let t = await req("/api/ticket", { method: "POST", json: { kind: "gen", text: short, card_type: "cloze" }, headers: ip(1) });
assert.equal(t.status, 200); assert.equal(t.j.mode, "deck");
let g = await req("/api/generate", { method: "POST", json: { text: short, card_type: "cloze", mode: "deck", ticket: t.j.ticket } });
assert.equal(g.status, 200, JSON.stringify(g.j).slice(0, 200)); assert.ok(g.j.cards.length > 0 && g.j.apkg_base64.length > 1000); ok(`free deck: ${g.j.cards.length} cards`);
g = await req("/api/generate", { method: "POST", json: { text: short, card_type: "cloze", mode: "deck", ticket: t.j.ticket } });
assert.equal(g.status, 403); assert.equal(g.j.error, "ticket already used"); ok("replayed ticket rejected");
g = await req("/api/generate", { method: "POST", json: { text: short + "x", card_type: "cloze", ticket: t.j.ticket } });
assert.equal(g.status, 403); ok("tampered text rejected");
const forged = t.j.ticket.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
assert.equal((await req("/api/generate", { method: "POST", json: { text: short, ticket: forged } })).status, 403); ok("forged signature rejected");
for (let i = 0; i < 3; i++) await req("/api/ticket", { method: "POST", json: { kind: "gen", text: short }, headers: ip(2) });
t = await req("/api/ticket", { method: "POST", json: { kind: "gen", text: short }, headers: ip(2) });
assert.equal(t.status, 429); ok("per-IP limit (3/h) enforced via x-real-ip");
t = await req("/api/ticket", { method: "POST", json: { kind: "gen", text: short }, headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.1" } });
assert.equal(t.status, 200); ok("leftmost x-forwarded-for used when x-real-ip absent");
assert.equal((await req("/api/ticket", { method: "POST", json: { kind: "gen", text: notes } , headers: ip(3) })).status, 413); ok("free cap 1,500 chars");
if (process.env.EXPECT_TURNSTILE === "fail") {
  // run separately with TURNSTILE_SECRET_KEY=2x0000000000000000000000000000000AA (Cloudflare's always-fail test key)
}

console.log("2) sign in + Full docs via signed webhook");
const csrf = (await req("/api/auth/csrf")).j.csrfToken;
await req("/api/auth/signin/resend", { method: "POST", form: { email: "docs@example.com", csrfToken: csrf, callbackUrl: "/account" } });
await new Promise((r) => setTimeout(r, 500));
const link = fs.readFileSync(LOG, "utf8").match(/\[dev magic link\] docs@example\.com: (\S+)/g).pop().split(": ")[1];
const cb = await req(link.replace(/^https?:\/\/[^/]+/, ""));
assert.equal(cb.status, 302); ok("magic link sign-in");
assert.equal((await req("/api/ticket", { method: "POST", json: { kind: "extract", sha256: "ab".repeat(32), bytes: 10 } })).status, 402, "free account");
assert.equal((await req("/api/import/notion", { method: "POST", json: { url: "https://www.notion.so/Notion-Official-83715d7703ee4b8699b5e659a4712dd8" } })).status, 402);
assert.equal((await req("/api/extract", { method: "POST", raw: "not-json", headers: { "content-type": "text/plain" } })).status, 402);
ok("signed-in free account is 402 before the file is read");
const s = new Stripe("sk_test_dummy_local"); const now = Math.floor(Date.now() / 1000);
const ev = JSON.stringify({ id: "evt_" + crypto.randomUUID(), type: "customer.subscription.created", data: { object: { id: "sub_t", customer: "cus_t", status: "active",
  metadata: { plan: "docs_month", email: "docs@example.com" }, items: { data: [{ price: { id: "x" }, current_period_start: now, current_period_end: now + 30 * 86400 }] } } } });
const wh = await req("/api/stripe/webhook", { method: "POST", raw: ev, headers: { "stripe-signature": s.webhooks.generateTestHeaderString({ payload: ev, secret: "whsec_local_test" }), "content-type": "application/json" } });
assert.equal(wh.status, 200); ok("subscription webhook -> Full docs");

console.log("3) chunked long document");
t = await req("/api/ticket", { method: "POST", json: { kind: "gen", text: notes, card_type: "cloze" } });
assert.equal(t.status, 200, JSON.stringify(t.j)); assert.equal(t.j.mode, "chunked"); ok(`${notes.length} chars -> ${t.j.chunks.length} chunks`);
const t0 = Date.now(); const all = []; let slowest = 0;
await Promise.all(t.j.chunks.map(async (c, i) => {
  const s0 = Date.now();
  const r = await req("/api/generate", { method: "POST", json: { text: c.text, card_type: "cloze", mode: "cards", ticket: c.ticket } });
  assert.equal(r.status, 200, JSON.stringify(r.j)); all[i] = r.j.cards; slowest = Math.max(slowest, Date.now() - s0);
}));
const merged = all.flat();
const dupSeed = merged.slice(0, 5).map((c) => ({ ...c }));   // inject duplicates to prove cross-chunk dedupe
const a = await req("/api/generate", { method: "POST", json: { mode: "assemble", job: t.j.job, cards: [...merged, ...dupSeed], ticket: t.j.assembleTicket } });
assert.equal(a.status, 200, JSON.stringify(a.j)); assert.ok(a.j.duplicates_removed >= 5); assert.ok(a.j.apkg_base64.length > 1000);
ok(`merged ${merged.length + 5} -> ${a.j.final_cards} cards, ${a.j.duplicates_removed} duplicates removed; slowest chunk ${slowest} ms, total ${Date.now() - t0} ms`);
assert.equal((await req("/api/generate", { method: "POST", json: { mode: "assemble", job: t.j.job, cards: merged, ticket: t.j.assembleTicket } })).status, 403); ok("assemble ticket single-use");
assert.equal((await req("/api/generate", { method: "POST", json: { mode: "assemble", job: "other", cards: merged, ticket: t.j.assembleTicket } })).status, 403); ok("assemble ticket bound to job");
fs.writeFileSync("/tmp/merged.apkg", Buffer.from(a.j.apkg_base64, "base64"));

console.log("4) PDF upload");
const pdf = fs.readFileSync(new URL("./fixtures/sample.pdf", import.meta.url));
const sha = crypto.createHash("sha256").update(pdf).digest("hex");
t = await req("/api/ticket", { method: "POST", json: { kind: "extract", sha256: sha, bytes: pdf.length } });
assert.equal(t.status, 200);
let x = await req("/api/extract", { method: "POST", json: { filename: "sample.pdf", data_base64: pdf.toString("base64"), ticket: t.j.ticket } });
assert.equal(x.status, 200, JSON.stringify(x.j)); assert.match(x.j.text, /aquaporin/i); ok(`PDF -> ${x.j.chars} chars from ${x.j.pdf_pages} pages`);
t = await req("/api/ticket", { method: "POST", json: { kind: "extract", sha256: sha, bytes: pdf.length } });
x = await req("/api/extract", { method: "POST", json: { filename: "x.pdf", data_base64: Buffer.from("not a pdf at all").toString("base64"), ticket: t.j.ticket } });
assert.equal(x.status, 403); ok("extract ticket bound to file hash");
for (const key of [...jar.keys()]) if (key.includes("authjs.session-token")) jar.delete(key);
assert.equal((await req("/api/ticket", { method: "POST", json: { kind: "extract", sha256: sha, bytes: 10 }, headers: ip(9) })).status, 401); ok("signed-out extract ticket is 401");
assert.equal((await req("/api/extract", { method: "POST", raw: "not-json", headers: { "content-type": "text/plain" } })).status, 401); ok("signed-out extract is 401");

console.log("5) Notion");
assert.equal((await req("/api/import/notion", { method: "POST", json: { url: "https://www.notion.so/Notion-Official-83715d7703ee4b8699b5e659a4712dd8" } })).status, 401); ok("signed-out Notion import is 401");
await req("/api/auth/signin/resend", { method: "POST", form: { email: "docs@example.com", csrfToken: (await req("/api/auth/csrf")).j.csrfToken, callbackUrl: "/account" } });
await new Promise((r) => setTimeout(r, 500));
await req(fs.readFileSync(LOG, "utf8").match(/\[dev magic link\] docs@example\.com: (\S+)/g).pop().split(": ")[1].replace(/^https?:\/\/[^/]+/, ""));
const n = await req("/api/import/notion", { method: "POST", json: { url: "https://www.notion.so/Notion-Official-83715d7703ee4b8699b5e659a4712dd8" } });
assert.equal(n.status, 200, JSON.stringify(n.j)); assert.match(n.j.text, /Careers at Notion/); ok(`public Notion page -> ${n.j.text.length} chars`);
assert.equal((await req("/api/import/notion", { method: "POST", json: { url: "https://example.com/x" } })).status, 400); ok("non-Notion URL rejected");

console.log("6/7) pages + health");
for (const p of ["/", "/try", "/guides", "/guides/atomic-anki-cards", "/guides/notion-to-anki", "/privacy", "/terms", "/refunds", "/status", "/llms.txt", "/sitemap.xml", "/robots.txt"]) {
  const r = await req(p); assert.equal(r.status, 200, p);
}
ok("all public pages 200");
assert.equal((await req("/nope")).status, 404); ok("404 page");
const sm = (await req("/sitemap.xml")).j; assert.match(sm, /guides\/cloze-vs-basic-cards/); ok("sitemap lists guides");
const h = await req("/api/health"); assert.equal(h.status, 200, JSON.stringify(h.j)); assert.equal(h.j.engine.ok, true); assert.ok(!JSON.stringify(h.j).match(/sk_|whsec|re_/)); ok(`health: ${JSON.stringify(h.j)}`);
console.log("ALL INTEGRATION TESTS PASSED");
