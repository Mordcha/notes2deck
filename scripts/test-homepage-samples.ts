// Run: npx tsx scripts/test-homepage-samples.ts
// Locks the homepage sample cards to the selected cloze_v1.6 / basic_v1.6 output.
import assert from "node:assert/strict";
import { SAMPLES } from "../app/page";

const EXPECTED = [
  { kind: "cloze", text: "The fluid mosaic model was proposed by {{Singer and Nicolson}} in 1972.", source: "Singer and Nicolson in 1972" },
  { kind: "cloze", text: "Aquaporins are water channels that were discovered by {{Peter Agre}}.", source: "discovered by Peter Agre" },
  { kind: "cloze", text: "The Na+/K+ pump moves {{3 Na+ out}} and 2 K+ in per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
  { kind: "cloze", text: "The cell membrane is a phospholipid bilayer that is {{~7-8 nm thick}}.", source: "~7-8 nm thick" },
  { kind: "basic", front: "Who proposed the fluid mosaic model in 1972?", back: "Singer and Nicolson", source: "Singer and Nicolson in 1972" },
  { kind: "basic", front: "What term equals water channels in cell membranes?", back: "aquaporins", source: "aquaporins = water channels" },
] as const;

assert.deepEqual(SAMPLES, EXPECTED);

// Same splitter the homepage Cloze component uses. One blank per cloze card.
function blanks(t: string) {
  return t.split(/(\{\{.*?\}\})/).filter((p) => p.startsWith("{{")).map((p) => p.slice(2, -2));
}

const clozeBlanks = SAMPLES.flatMap((c) => c.kind === "cloze" ? [blanks(c.text)] : []);
const basicFaces = SAMPLES.flatMap((c) => c.kind === "basic" ? [[c.front, c.back]] : []);
assert.deepEqual(clozeBlanks, [
  ["Singer and Nicolson"],
  ["Peter Agre"],
  ["3 Na+ out"],
  ["~7-8 nm thick"],
]);
assert.deepEqual(basicFaces, [
  ["Who proposed the fluid mosaic model in 1972?", "Singer and Nicolson"],
  ["What term equals water channels in cell membranes?", "aquaporins"],
]);
assert.ok(SAMPLES.every((c) => c.source.length > 0));

console.log("homepage samples: 6 cards match cloze_v1.6 / basic_v1.6 selection");
