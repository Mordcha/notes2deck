// Run: npx tsx scripts/test-homepage-samples.ts
// Homepage and guide example cards are the live Try-page cards in
// fixtures/generated/shown.json. Nothing on the page is a hand rewrite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(root, "../app/page.tsx"), "utf8");
const guides = readFileSync(join(root, "../app/guides/content.tsx"), "utf8");
const css = readFileSync(join(root, "../app/globals.css"), "utf8");
const ui = readFileSync(join(root, "../app/guides/ui.tsx"), "utf8");
type Card = { kind: string; text?: string; front?: string; back?: string; source: string; rawSource?: string };
const shown = JSON.parse(readFileSync(join(root, "../fixtures/generated/shown.json"), "utf8")) as Record<string, Card[]>;
const runs = JSON.parse(readFileSync(join(root, "../fixtures/generated/live-try-runs.json"), "utf8")) as { runs: { cards: Card[] }[] };
assert.match(css, /mark\{background:#e0e7ff;color:#3730a3;padding:1px 6px;border-radius:4px;font-weight:600\}/);
assert.match(css, /\.related-title\{font-size:18px;font-weight:700;line-height:1\.3;color:#4f46e5;text-decoration:none\}/);
assert.match(page, /import shown from "\.\.\/fixtures\/generated\/shown\.json"/);
assert.match(page, /const SAMPLES = shown\.homepage/);
assert.equal(page.includes("Each card hides one fact"), false);
assert.equal(ui.includes("Each card hides one fact"), false);
assert.match(guides, /import shown from "\.\.\/\.\.\/fixtures\/generated\/shown\.json"/);
for (const slug of ["pdf-to-anki", "lecture-slides-to-anki", "research-paper-to-anki", "atomic-anki-cards", "cloze-vs-basic-cards"]) {
  assert.match(guides, new RegExp(`shown\\["${slug}"\\]`));
  assert.ok(shown[slug].length > 0, slug);
}
const returned = new Set(runs.runs.flatMap((run) => run.cards.map((card) => {
  const { rawSource: _raw, ...shownCard } = card;
  return JSON.stringify(shownCard);
})));
for (const [pageName, cards] of Object.entries(shown)) {
  for (const card of cards) {
    assert.equal(returned.has(JSON.stringify(card)), true, `${pageName} card is not in a live run`);
  }
}
assert.equal(shown.homepage.length, 6);
const kinds = new Set(shown.homepage.map((c) => c.kind));
assert.equal(kinds.has("cloze") && kinds.has("basic"), true);
console.log("example cards match the live Try runs");
