// Run: npx tsx scripts/test-units.ts
import assert from "node:assert/strict";
import { chunkText } from "../lib/chunk";
import { blocksToText, notionPageId } from "../lib/notion";
import { clientIp } from "../lib/ip";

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
console.log("unit tests passed");
