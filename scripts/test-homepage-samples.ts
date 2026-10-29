// Run: npx tsx scripts/test-homepage-samples.ts
// Locks the homepage sample cards. The first three are closed parenthetical siblings
// of the sample note line "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily".
// scripts/test_prompts_v1.py accepts that shape through validate_card (no paid generate).
// The rest stay the selected cloze_v1.7 / basic_v1.7 cards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatSource, sourceQuote } from "../components/AnkiCard";

const root = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(root, "../app/page.tsx"), "utf8");
const css = readFileSync(join(root, "../app/globals.css"), "utf8");
assert.match(css, /--bg-color:#F0F0F0/);
assert.match(css, /--text-color:#333333/);
assert.match(css, /--cloze-color:#0077CC/);
assert.match(css, /--highlight-color:lightgrey/);
assert.equal(css.includes("background:#e0e7ff"), false);
assert.equal(css.includes(".src{"), false);
const block = page.match(/const SAMPLES:[^\n]*\n([\s\S]*?)\n\];/);
assert.ok(block, "SAMPLES array missing from app/page.tsx");
const body = block[1];

const EXPECTED = [
  { kind: "cloze" as const, text: "Small nonpolar molecules ({{O2}}, CO2, N2) cross the cell membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
  { kind: "cloze" as const, text: "Small nonpolar molecules (O2, {{CO2}}, N2) cross the cell membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
  { kind: "cloze" as const, text: "Small nonpolar molecules (O2, CO2, {{N2}}) cross the cell membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
  { kind: "cloze" as const, text: "The fluid mosaic model was proposed by {{Singer and Nicolson}} in 1972.", source: "Singer and Nicolson in 1972" },
  { kind: "cloze" as const, text: "Aquaporins are water channels that were discovered by {{Peter Agre}}.", source: "discovered by Peter Agre" },
  { kind: "cloze" as const, text: "The Na+/K+ pump moves {{3 Na+ out}} and 2 K+ in per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
  { kind: "cloze" as const, text: "The cell membrane is a phospholipid bilayer that is {{~7-8 nm thick}}.", source: "~7-8 nm thick" },
  { kind: "basic" as const, front: "Who proposed the fluid mosaic model in 1972?", back: "Singer and Nicolson", source: "Singer and Nicolson in 1972" },
  { kind: "basic" as const, front: "What term equals water channels in cell membranes?", back: "aquaporins", source: "aquaporins = water channels" },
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
]) {
  assert.equal(body.includes(gone), false, gone);
}

assert.match(page, /<AnkiCard/);
assert.equal(page.includes('className="src"'), false);
assert.equal(sourceQuote("L008: high bleeding risk, meaning a major bleeding rate above 1.5%"), "high bleeding risk, meaning a major bleeding rate above 1.5%");
assert.equal(sourceQuote("L043 L044: Risk rises above 140/90 mm Hg"), "Risk rises above 140/90 mm Hg");
assert.equal(sourceQuote("L5: short id is not ours"), "L5: short id is not ours");
assert.equal(formatSource("Singer and Nicolson in 1972", ""), '"Singer and Nicolson in 1972"');
assert.equal(formatSource("L008: classed as high bleeding risk", "SIR.pdf"), 'Source: SIR.pdf\n"classed as high bleeding risk"');
assert.equal(formatSource("aquaporins = water channels", "   "), '"aquaporins = water channels"');

function blanks(t: string) {
  return t.split(/(\{\{.*?\}\})/).filter((p) => p.startsWith("{{")).map((p) => p.slice(2, -2));
}
assert.deepEqual(EXPECTED.flatMap((c) => c.kind === "cloze" ? [blanks(c.text)] : []), [
  ["O2"],
  ["CO2"],
  ["N2"],
  ["Singer and Nicolson"],
  ["Peter Agre"],
  ["3 Na+ out"],
  ["~7-8 nm thick"],
]);
console.log("homepage samples: 3 closed-list siblings plus 6 selected cards");
