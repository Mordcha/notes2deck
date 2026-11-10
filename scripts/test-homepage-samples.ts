// Run: npx tsx scripts/test-homepage-samples.ts
// Locks the homepage sample row: one closed-list Cloze (O2 blanked, CO2 and N2 visible)
// from "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily",
// plus the existing Basic "Who proposed the fluid mosaic model in 1972?".
// Sibling Clozes and the Singer-and-Nicolson Cloze stay off this grid.
// scripts/test_prompts_v1.py accepts that Cloze shape through validate_card (no paid generate).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(root, "../app/page.tsx"), "utf8");
const css = readFileSync(join(root, "../app/globals.css"), "utf8");
const guides = readFileSync(join(root, "../app/guides/ui.tsx"), "utf8");
const tryForm = readFileSync(join(root, "../app/try/TryForm.tsx"), "utf8");
// Site preview is the pre-#21 marketing chrome (lavender pill, left-bar source).
// Anki notetype colors stay in api/_engine/ankigen.py, not in this stylesheet.
assert.match(css, /mark\{background:#e0e7ff;color:#3730a3;padding:1px 6px;border-radius:4px;font-weight:600\}/);
assert.match(css, /\.src\{margin-top:10px;font-size:13px;color:var\(--muted\);border-left:3px solid #c7d2fe;padding-left:8px\}/);
assert.match(css, /\.card\{background:var\(--surface\);border:1px solid var\(--line\);border-radius:12px;padding:18px\}/);
assert.equal(css.includes(".anki-preview"), false);
assert.equal(css.includes("--cloze-color"), false);
assert.equal(css.includes("#F0F0F0"), false);
const block = page.match(/const SAMPLES:[^\n]*\n([\s\S]*?)\n\];/);
assert.ok(block, "SAMPLES array missing from app/page.tsx");
const body = block[1];

const EXPECTED = [
  { kind: "cloze" as const, text: "Small nonpolar molecules ({{O2}}, CO2, N2) cross the cell membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
  { kind: "basic" as const, front: "Who proposed the fluid mosaic model in 1972?", back: "Singer and Nicolson", source: "Singer and Nicolson in 1972" },
];

function line(card: (typeof EXPECTED)[number]) {
  return card.kind === "cloze"
    ? `{ kind: "cloze", text: ${JSON.stringify(card.text)}, source: ${JSON.stringify(card.source)} }`
    : `{ kind: "basic", front: ${JSON.stringify(card.front)}, back: ${JSON.stringify(card.back)}, source: ${JSON.stringify(card.source)} }`;
}

const lines = body.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{ kind:"));
assert.deepEqual(lines.map((l) => l.replace(/,$/, "")), EXPECTED.map(line));

for (const gone of [
  "Nobel Chem 2003",
  "What does the Na+/K+ pump move per ATP?",
  "{{Aquaporins}}",
  "{{CO2}}",
  "{{N2}}",
  "{{Singer and Nicolson}}",
  "discovered by Peter Agre",
  "~7-8 nm thick",
  "aquaporins = water channels",
]) {
  assert.equal(body.includes(gone), false, gone);
}

assert.match(page, /t\.split\(\/\(\\\{\\\{.*?\\\}\\}\)\/\)/);
assert.match(page, /Source: “\{c\.source\}”/);
assert.match(page, /<mark key=\{i\}>/);
for (const src of [page, guides, tryForm]) {
  assert.equal(src.includes("AnkiCard"), false);
  assert.equal(src.includes("anki-preview"), false);
  assert.match(src, /className="src"/);
}

function blanks(t: string) {
  return t.split(/(\{\{.*?\}\})/).filter((p) => p.startsWith("{{")).map((p) => p.slice(2, -2));
}
assert.deepEqual(EXPECTED.flatMap((c) => c.kind === "cloze" ? [blanks(c.text)] : []), [
  ["O2"],
]);
assert.equal(EXPECTED.length, 2);
console.log("homepage samples: one O2 list Cloze and one Basic");
