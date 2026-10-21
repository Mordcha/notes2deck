// Run: npx tsx scripts/test-units.ts
import assert from "node:assert/strict";
import { chunkText } from "../lib/chunk";
import { blocksToText, notionPageId } from "../lib/notion";
import { clientIp } from "../lib/ip";
import { DOCS_PAGES_PER_MONTH } from "../lib/plans";
import { getEnt, updateEnt, pagesLeft, consumePages } from "../lib/entitlements";
import { openDocsJob, markJobAssembled, refundStaleJobs, sweepStaleJobs, ASSEMBLE_WINDOW_MS } from "../lib/jobs";
import { visibleHealth, engineBase } from "../lib/health";

// chunking: no chunk over max, nothing lost, lines never split
const doc = Array.from({ length: 400 }, (_, i) => `- fact number ${i} is about topic ${i % 7}.` + (i % 10 === 9 ? "\n" : "")).join("\n");
const ch = chunkText(doc, 5000);
assert.ok(ch.length > 1 && ch.every((c) => c.length <= 5000));
assert.equal(ch.join("\n").replace(/\s+/g, " ").trim(), doc.replace(/\s+/g, " ").trim());
assert.ok(ch.every((c) => c.split("\n").every((l) => doc.includes(l))));
assert.deepEqual(chunkText("short"), ["short"]);
const longLine = "Sentence one is here. ".repeat(600);
assert.ok(chunkText(longLine, 5000).every((c) => c.length <= 5000));

// notion
assert.equal(notionPageId("https://acme.notion.site/Bio-Notes-0123456789abcdef0123456789abcdef?pvs=4"), "01234567-89ab-cdef-0123-456789abcdef");
assert.equal(notionPageId("https://evil.com/0123456789abcdef0123456789abcdef"), null);
const B = (id: string, type: string, t?: string, content?: string[], extra = {}) => ({ id, type, properties: t ? { title: [[t]] } : undefined, content, ...extra });
const blocks = {
  r: B("r", "page", "Cell bio", ["h", "b1", "n1", "n2", "tb"]),
  h: B("h", "header", "Membranes"),
  b1: B("b1", "bulleted_list", "fluid mosaic model", ["b2"]),
  b2: B("b2", "bulleted_list", "Singer and Nicolson 1972"),
  n1: B("n1", "numbered_list", "first"), n2: B("n2", "numbered_list", "second"),
  tb: B("tb", "table", undefined, ["row0", "row1"], { format: { table_block_column_order: ["a", "b"] } }),
  row0: { id: "row0", type: "table_row", properties: { a: [["Market"]], b: [["Barriers"]] } },
  row1: { id: "row1", type: "table_row", properties: { a: [["Oligopoly"]], b: [["High"]] } },
};
const txt = blocksToText("r", blocks as never);
assert.match(txt, /# Membranes/); assert.match(txt, /- fluid mosaic model\n  - Singer and Nicolson 1972/);
assert.match(txt, /1\. first\n2\. second/); assert.match(txt, /\| Market \| Barriers \|\n\|---\|---\|\n\| Oligopoly \| High \|/);

// ip
assert.equal(clientIp(new Headers({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" })), "1.2.3.4");
assert.equal(clientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" })), "5.6.7.8");
assert.equal(clientIp(new Headers({ "x-forwarded-for": "<script>" })), "unknown");

async function main() {
// Full docs: pages come back only if the job is still open an hour after the first ticket.
const docsSub = () => ({ id: "sub_test", plan: "docs_month" as const, status: "active", periodEnd: Date.now() + 30 * 86400000, periodStart: Date.now() - 86400000 });
async function seedDocs(email: string, pack = 0) {
  await updateEnt(email, () => ({ sub: docsSub(), packPages: pack }));
}
{
  const email = "hold@example.com";
  await seedDocs(email);
  const ent = await getEnt(email);
  const left = await pagesLeft(email, ent);
  const split = await consumePages(email, ent, 4);
  const started = 1_800_000_000_000;
  await openDocsJob(email, "hold-job", 4, split, started);
  assert.equal(await refundStaleJobs(email, started + ASSEMBLE_WINDOW_MS - 1), 0);
  assert.equal(await pagesLeft(email, await getEnt(email)), left - 4);
  assert.equal(await markJobAssembled(email, "hold-job"), true);
}
{
  const email = "late@example.com";
  await seedDocs(email, 10);
  const ent = await getEnt(email);
  await consumePages(email, ent, DOCS_PAGES_PER_MONTH - 1);
  const mid = await getEnt(email);
  const left = await pagesLeft(email, mid);
  const split = await consumePages(email, mid, 4);
  assert.equal(split.fromMonthly, 1);
  assert.equal(split.fromPack, 3);
  const started = 1_800_000_000_000;
  await openDocsJob(email, "late-job", 4, split, started);
  assert.equal(await refundStaleJobs(email, started + ASSEMBLE_WINDOW_MS), 4);
  assert.equal(await pagesLeft(email, await getEnt(email)), left);
  assert.equal((await getEnt(email)).packPages, 10);
  assert.equal(await refundStaleJobs(email, started + ASSEMBLE_WINDOW_MS + 10_000), 0);
}
{
  const email = "done@example.com";
  await seedDocs(email);
  const ent = await getEnt(email);
  const left = await pagesLeft(email, ent);
  const split = await consumePages(email, ent, 2);
  const started = 1_800_000_000_000;
  await openDocsJob(email, "done-job", 2, split, started);
  assert.equal(await markJobAssembled("other@example.com", "done-job"), false);
  assert.equal(await markJobAssembled(email, "missing"), false);
  assert.equal(await markJobAssembled(email, "done-job"), true);
  assert.equal(await refundStaleJobs(email, started + ASSEMBLE_WINDOW_MS + 1), 0);
  assert.equal(await pagesLeft(email, await getEnt(email)), left - 2);
}
{
  const a = "sweep-a@example.com"; const b = "sweep-b@example.com";
  await seedDocs(a); await seedDocs(b);
  const ea = await getEnt(a); const eb = await getEnt(b);
  const leftA = await pagesLeft(a, ea); const leftB = await pagesLeft(b, eb);
  const sa = await consumePages(a, ea, 6); const sb = await consumePages(b, eb, 2);
  const t0 = 1_800_000_000_000;
  await openDocsJob(a, "sweep-old", 6, sa, t0);
  await openDocsJob(b, "sweep-new", 2, sb, t0 + ASSEMBLE_WINDOW_MS);
  assert.equal(await sweepStaleJobs(t0 + ASSEMBLE_WINDOW_MS + 5), 6);
  assert.equal(await pagesLeft(a, await getEnt(a)), leftA);
  assert.equal(await pagesLeft(b, await getEnt(b)), leftB - 2);
}

// /api/health config is hidden unless the HEALTH_TOKEN header matches.
{
  const sample = { ok: true, config: { stripe: true } };
  const prev = process.env.HEALTH_TOKEN;
  process.env.HEALTH_TOKEN = "health-token-test";
  assert.equal("config" in visibleHealth(sample, null), false);
  assert.equal("config" in visibleHealth(sample, ""), false);
  assert.equal("config" in visibleHealth(sample, "nope"), false);
  assert.equal((visibleHealth(sample, "health-token-test") as typeof sample).config.stripe, true);
  process.env.HEALTH_TOKEN = "";
  assert.equal("config" in visibleHealth(sample, "health-token-test"), false);
  if (prev === undefined) delete process.env.HEALTH_TOKEN; else process.env.HEALTH_TOKEN = prev;
}

// Engine health probe must not call the login-protected deployment URL when a public origin exists.
{
  const keys = ["NEXT_PUBLIC_SITE_URL", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"] as const;
  const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const set = (v: Partial<Record<(typeof keys)[number], string>>) => {
    for (const k of keys) { if (v[k] === undefined) delete process.env[k]; else process.env[k] = v[k]; }
  };
  set({ NEXT_PUBLIC_SITE_URL: "https://notes.example/", VERCEL_PROJECT_PRODUCTION_URL: "notes2deck.vercel.app", VERCEL_URL: "deploy.vercel.app" });
  assert.equal(engineBase(), "https://notes.example");
  set({ VERCEL_PROJECT_PRODUCTION_URL: "notes2deck.vercel.app", VERCEL_URL: "deploy.vercel.app" });
  assert.equal(engineBase(), "https://notes2deck.vercel.app");
  set({ VERCEL_URL: "deploy.vercel.app" });
  assert.equal(engineBase(), "https://deploy.vercel.app");
  for (const k of keys) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
}

console.log("unit tests passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
