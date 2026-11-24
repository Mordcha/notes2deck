// Run: npx tsx scripts/test-file-chip.ts
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FileChip, formatFileSize, pdfPages, attachSource, editSourceText, pasteSource, removeSource, toggleSourceText, sourceNotesHidden, type SourceDraft } from "../app/try/FileChip";
import SourceEditor from "../app/try/SourceEditor";

assert.equal(formatFileSize(0), "0 B");
assert.equal(formatFileSize(842), "842 B");
assert.equal(formatFileSize(1000), "1 KB");
assert.equal(formatFileSize(1500), "1.5 KB");
assert.equal(formatFileSize(4096), "4.1 KB");
assert.equal(formatFileSize(2_400_000), "2.4 MB");
assert.equal(formatFileSize(50_000_000), "50 MB");

assert.equal(pdfPages(12), 12);
assert.equal(pdfPages(1), 1);
assert.equal(pdfPages(0), undefined);
assert.equal(pdfPages(1.5), undefined);
assert.equal(pdfPages(-3), undefined);
assert.equal(pdfPages("12"), undefined);
assert.equal(pdfPages(undefined), undefined);

const empty: SourceDraft = { text: "", file: null, showText: false };
const lecture = "Mitochondria produce ATP in the cell.";
const attached = attachSource({ name: "lecture.pdf", bytes: 2_400_000, pages: 12 }, lecture);
assert.equal(attached.showText, false);
assert.equal(attached.text, lecture);
assert.deepEqual(attached.file, { name: "lecture.pdf", bytes: 2_400_000, pages: 12 });
assert.equal(sourceNotesHidden(attached), true);

const shown = toggleSourceText(attached);
assert.equal(shown.showText, true);
assert.equal(shown.text, lecture);
assert.equal(sourceNotesHidden(shown), false);

const edited = editSourceText(shown, "Mitochondria produce ATP and heat.");
assert.equal(edited.text, "Mitochondria produce ATP and heat.");
assert.equal(edited.file?.name, "lecture.pdf");
assert.equal(edited.showText, true);
assert.equal(edited.text.includes("heat"), true);

const removed = removeSource();
assert.deepEqual(removed, empty);
assert.equal(sourceNotesHidden(removed), false);

const pasted = pasteSource("Cell membrane notes are selectively permeable.");
assert.equal(pasted.file, null);
assert.equal(pasted.showText, false);
assert.equal(pasted.text, "Cell membrane notes are selectively permeable.");
assert.equal(sourceNotesHidden(pasted), false);
assert.equal(toggleSourceText(pasted), pasted);

const replaced = attachSource({ name: "notes.md", bytes: 80 }, "second file");
assert.equal(replaced.file?.name, "notes.md");
assert.equal(replaced.file?.pages, undefined);
assert.equal(replaced.showText, false);
assert.equal(replaced.text, "second file");
assert.equal(sourceNotesHidden(replaced), true);

const chip = renderToStaticMarkup(createElement(FileChip, {
  name: "lecture.pdf",
  bytes: 2_400_000,
  pages: 12,
  onRemove: () => {},
}));
assert.match(chip, /class="file-chip"/);
assert.match(chip, /lecture\.pdf/);
assert.match(chip, /2\.4 MB/);
assert.match(chip, /12 pages/);
assert.match(chip, /aria-label="Remove lecture\.pdf"/);
assert.doesNotMatch(chip, /Mitochondria/);
assert.doesNotMatch(chip, /Show text/);

const onePage = renderToStaticMarkup(createElement(FileChip, {
  name: "slide.pdf",
  bytes: 1000,
  pages: 1,
  onRemove: () => {},
}));
assert.match(onePage, /1 KB/);
assert.match(onePage, /1 page/);
assert.doesNotMatch(onePage, /1 pages/);

const notion = renderToStaticMarkup(createElement(FileChip, {
  name: "Cell membrane",
  bytes: 4096,
  onRemove: () => {},
}));
assert.match(notion, /Cell membrane/);
assert.match(notion, /4\.1 KB/);
assert.doesNotMatch(notion, /page/);

const disabled = renderToStaticMarkup(createElement(FileChip, {
  name: "a.txt",
  bytes: 10,
  disabled: true,
  onRemove: () => {},
}));
assert.match(disabled, /disabled/);

const list = renderToStaticMarkup(createElement("div", { className: "file-sources" },
  createElement(FileChip, { name: "a.pdf", bytes: 10, pages: 2, onRemove: () => {} }),
  createElement(FileChip, { name: "b.md", bytes: 20, onRemove: () => {} }),
));
assert.match(list, /a\.pdf/);
assert.match(list, /b\.md/);
assert.equal(list.match(/class="file-chip"/g)?.length, 2);

const noop = () => {};
const hidden = renderToStaticMarkup(createElement(SourceEditor, {
  draft: attached,
  maxLength: 150_000,
  disabled: false,
  onToggle: noop,
  onRemove: noop,
  onChange: noop,
}));
assert.match(hidden, /lecture\.pdf/);
assert.match(hidden, /2\.4 MB/);
assert.match(hidden, /12 pages/);
assert.match(hidden, />Show text</);
assert.match(hidden, /aria-expanded="false"/);
assert.doesNotMatch(hidden, /aria-label="Your notes"/);
assert.doesNotMatch(hidden, /Mitochondria/);

const open = renderToStaticMarkup(createElement(SourceEditor, {
  draft: edited,
  maxLength: 150_000,
  disabled: false,
  onToggle: noop,
  onRemove: noop,
  onChange: noop,
}));
assert.match(open, /lecture\.pdf/);
assert.match(open, />Hide text</);
assert.match(open, /aria-expanded="true"/);
assert.match(open, /aria-label="Your notes"/);

const pasteBox = renderToStaticMarkup(createElement(SourceEditor, {
  draft: pasted,
  maxLength: 1500,
  disabled: false,
  onToggle: noop,
  onRemove: noop,
  onChange: noop,
}));
assert.match(pasteBox, /aria-label="Your notes"/);
assert.doesNotMatch(pasteBox, /file-chip/);
assert.doesNotMatch(pasteBox, /Show text/);

console.log("file chip ok");
