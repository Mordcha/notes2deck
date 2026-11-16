// Paste sources the notes box has to keep: Docs, Word, Notion, a web page, a screenshot.
// Run: npx tsx scripts/test-paste-images.ts
import assert from "node:assert/strict";
import { countableNotes, extractFigures, guardImages, imageCapMessage, IMAGE_BYTES_MESSAGE, IMAGE_LINK_MARK, IMAGE_LINK_NOTICE } from "../lib/embedded-images";
import { MAX_IMAGE_UPLOAD_BYTES } from "../lib/card-image";
import { composePastedNotes, fetchRemoteImage, separateImages, spliceNotes, type RemoteImage } from "../lib/paste-images";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const png = Buffer.from(PNG, "base64");
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(40, 7)]);
const gif = Buffer.alloc(32);
gif.write("GIF89a");
const webp = Buffer.alloc(32);
webp.write("RIFF");
webp.writeUInt32LE(24, 4);
webp.write("WEBP", 8);

const none = async (): Promise<RemoteImage> => null;

function wrappedHex(buf: Buffer): string {
  const hex = buf.toString("hex").toUpperCase();
  return hex.replace(/(.{64})/g, "$1\r\n");
}

async function main() {
  const docs = await composePastedNotes({
    plain: "Cell membrane notes\nselectively permeable: small nonpolar molecules cross easily.",
    html: `<meta charset="utf-8"><b id="docs-internal-guid-1"><span>Cell membrane notes</span><br><img src="data:image/png;base64,${PNG}" style="width: 200px"><br><span>selectively permeable: small nonpolar molecules cross easily.</span></b>`,
  }, none);
  assert.ok(docs);
  assert.match(docs.text, /Cell membrane notes\n/);
  assert.match(docs.text, new RegExp(`data:image/png;base64,${PNG}\\n`));
  assert.match(docs.text, /selectively permeable: small nonpolar molecules cross easily\.$/);
  assert.equal(docs.text.includes("docs-internal-guid"), false);
  const docsCount = countableNotes(docs.text);
  assert.equal(docsCount.includes("data:image"), false);
  assert.ok(docsCount.length < 1500);
  // The picture sits on its own line, so the counted text keeps a blank line where it was. The bytes do not count.
  assert.equal(docsCount.replace(/\n+/g, "\n"), "Cell membrane notes\nselectively permeable: small nonpolar molecules cross easily.");
  const docsFigs = extractFigures(docs.text);
  assert.equal(docsFigs.length, 1);
  assert.equal(docsFigs[0].mime, "image/png");
  assert.match(docsFigs[0].near, /Cell membrane notes/);
  assert.equal(docsFigs[0].near.includes("selectively permeable"), false);

  const wordHtml = `Version:1.0
StartHTML:0000000100
EndHTML:0000009999
StartFragment:0000000250
EndFragment:0000009000
SourceURL:file:///C:/Users/x/Doc.docx
<html><body><!--StartFragment-->
<p>The Na+/K+ pump</p>
<!--[if gte vml 1]>
<v:shape><v:imagedata src="file:///C:/Temp/clip_image001.png"/></v:shape>
<![endif]-->
<![if !vml]>
<img width=100 height=80 src="file:///C:/Temp/clip_image001.png">
<![endif]>
<p>Middle of the note</p>
<img src="file:///C:/Temp/clip_image002.jpg">
<p>moves 3 Na+ out and 2 K+ in per ATP.</p>
<!--EndFragment--></body></html>`;
  const wordRtf = `{\\rtf1\\ansi{\\pict\\pngblip\\picw10\\pich8\\picwgoal100\\pichgoal80 ${wrappedHex(png)}}{\\pict\\jpegblip\\bliptag-99 ${wrappedHex(jpeg)}}}`;
  const word = await composePastedNotes({
    html: wordHtml,
    plain: "The Na+/K+ pump\nMiddle of the note\nmoves 3 Na+ out and 2 K+ in per ATP.",
    rtf: wordRtf,
    files: [{ data: gif }],
  }, none);
  assert.ok(word);
  assert.equal(word.text.includes("StartHTML"), false);
  assert.equal(word.text.includes("SourceURL"), false);
  assert.equal(word.text.includes("file:///"), false);
  assert.match(word.text, /The Na\+\/K\+ pump\n/);
  const wordFigs = extractFigures(word.text);
  assert.equal(wordFigs.length, 2);
  assert.equal(wordFigs[0].mime, "image/png");
  assert.equal(wordFigs[1].mime, "image/jpeg");
  assert.match(wordFigs[0].near, /The Na\+\/K\+ pump/);
  assert.match(wordFigs[1].near, /Middle of the note/);
  assert.equal(word.text.includes("data:image/gif"), false);
  assert.equal(countableNotes(word.text).includes("data:image"), false);

  let fetched = "";
  const sameSite = await composePastedNotes({
    html: `<p>See the <img alt="pump" src="http://127.0.0.1:3456/pump.png?a=1&amp;b=2"> pump diagram in the notes here.</p>`,
    plain: "See the  pump diagram in the notes here.",
    siteOrigin: "http://127.0.0.1:3456",
  }, async (url) => { fetched = url; return png; });
  assert.equal(fetched, "http://127.0.0.1:3456/pump.png?a=1&b=2");
  assert.ok(sameSite);
  assert.match(sameSite.text, /^See the\ndata:image\/png;base64,/);
  assert.match(sameSite.text, /pump diagram in the notes here\.$/);
  assert.equal(extractFigures(sameSite.text).length, 1);
  assert.match(extractFigures(sameSite.text)[0].near, /See the/);
  assert.equal(sameSite.text.includes(IMAGE_LINK_MARK), false);

  let foreignCalls = 0;
  const web = await composePastedNotes({
    html: `<p>See the <img alt="pump" src="https://cdn.example.test/pump.png?a=1&amp;b=2"> pump diagram in the notes here.</p>`,
    siteOrigin: "https://notes2deck.com",
  }, async () => { foreignCalls++; return png; });
  assert.equal(foreignCalls, 0);
  assert.ok(web);
  assert.equal(web.text.includes("data:image"), false);
  assert.ok(web.text.includes(IMAGE_LINK_MARK));
  assert.match(web.text, /See the\n/);
  assert.match(web.text, /pump diagram in the notes here\.$/);
  const webCounted = countableNotes(web.text);
  assert.equal(webCounted.includes(IMAGE_LINK_NOTICE), false);
  assert.equal(webCounted.includes("n2d-image-link"), false);
  assert.equal(webCounted.includes(IMAGE_LINK_MARK), false);
  assert.match(webCounted, /See the/);
  assert.match(webCounted, /pump diagram in the notes here/);
  assert.equal(countableNotes(webCounted), webCounted);

  const notion = await composePastedNotes({
    html: `<div><p>Aquaporins are water channels in the cell.</p><figure><img src="https://prod-files-secure.s3.example/pump.png" alt="diagram"></figure><p>Discovered by Peter Agre in 1992.</p></div>`,
    plain: "Aquaporins are water channels in the cell.\n\nDiscovered by Peter Agre in 1992.",
    siteOrigin: "https://notes2deck.com",
  }, async () => { foreignCalls++; return png; });
  assert.equal(foreignCalls, 0);
  assert.ok(notion);
  assert.ok(notion.text.includes(IMAGE_LINK_MARK));
  assert.equal(notion.text.includes("data:image"), false);
  assert.match(countableNotes(notion.text), /Aquaporins are water channels in the cell\./);
  assert.match(countableNotes(notion.text), /Discovered by Peter Agre in 1992\./);
  assert.equal(countableNotes(notion.text).includes(IMAGE_LINK_NOTICE), false);
  assert.ok(countableNotes(notion.text).length < 1500);

  const shot = await composePastedNotes({ files: [{ data: png }] }, none);
  assert.ok(shot);
  assert.equal(shot.text, `data:image/png;base64,${PNG}\n`);
  assert.equal(countableNotes(shot.text), "");
  const shotWithText = await composePastedNotes({
    plain: "Notes about the pump diagram follow here.",
    files: [{ data: png }],
  }, none);
  assert.ok(shotWithText);
  assert.match(shotWithText.text, /^Notes about the pump diagram follow here\.\ndata:image\/png/);
  assert.match(extractFigures(shotWithText.text)[0].near, /pump diagram follow here/);

  const mixed = await composePastedNotes({
    html: `<p>Alpha facts about the membrane.</p><img src='data:image/gif;base64,${gif.toString("base64")}'><p>Beta continues the sentence here.</p><img src="https://cdn.example.test/p.png"><p>Gamma closes the note.</p>`,
    siteOrigin: "https://notes2deck.com",
  }, async () => { foreignCalls++; return png; });
  assert.equal(foreignCalls, 0);
  assert.ok(mixed);
  const mixedFigs = extractFigures(mixed.text);
  assert.deepEqual(mixedFigs.map((f) => f.mime), ["image/gif"]);
  assert.ok(mixed.text.includes(IMAGE_LINK_MARK));
  assert.match(mixed.text, /Alpha facts about the membrane\./);
  assert.match(mixed.text, /Beta continues the sentence here\./);
  assert.match(mixed.text, /Gamma closes the note\./);
  assert.match(mixedFigs[0].near, /Alpha facts/);
  assert.equal(countableNotes(mixed.text).includes(IMAGE_LINK_NOTICE), false);

  const missed = await composePastedNotes({
    html: `<p>Only the words survive this paste.</p><img src="https://cdn.example.test/missing.png"><p>Still here.</p>`,
    siteOrigin: "https://notes2deck.com",
  }, none);
  assert.ok(missed);
  assert.equal(missed.text.includes("data:image"), false);
  assert.ok(missed.text.includes(IMAGE_LINK_MARK));
  assert.match(missed.text, /Only the words survive this paste\./);
  assert.match(missed.text, /Still here\./);
  assert.match(countableNotes(missed.text), /Only the words survive this paste\.\n+Still here\./);

  const saved = await composePastedNotes({
    html: `<p>The pump diagram sits here.</p><img src="file:///C:/Temp/clip.png">`,
    files: [{ data: webp }],
  }, async () => { throw new Error("drop must not fetch"); });
  assert.ok(saved);
  assert.equal(extractFigures(saved.text)[0].mime, "image/webp");
  assert.equal(saved.text.includes(IMAGE_LINK_MARK), false);

  const local = await composePastedNotes({
    html: `<p>Kept</p><img src="data:image/png;base64,${PNG}">`,
    files: [{ data: gif }],
  }, none);
  assert.ok(local);
  assert.equal(extractFigures(local.text).length, 1);
  assert.equal(local.text.includes("data:image/gif"), false);

  const svg = await composePastedNotes({
    html: `<p>Label stays</p><img src="data:image/svg+xml;base64,PHN2Zy8+"><p>After</p>`,
  }, none);
  assert.ok(svg);
  assert.equal(svg.text.includes("data:image"), false);
  assert.match(svg.text, /Label stays/);

  const spaced = PNG.slice(0, 20) + "\n" + PNG.slice(20);
  const wrapped = await composePastedNotes({
    html: `<p>Wrapped</p><img src="data:image/png;base64,${spaced}">`,
  }, none);
  assert.ok(wrapped);
  assert.match(wrapped.text, new RegExp(`data:image/png;base64,${PNG}\\n`));

  const asJpg = await composePastedNotes({
    html: `<img src="data:image/jpg;base64,${jpeg.toString("base64")}">`,
  }, none);
  assert.ok(asJpg);
  assert.match(asJpg.text, /^data:image\/jpeg;base64,/);

  const markdown = await composePastedNotes({
    plain: "Aquaporins are water channels.\n\n![diagram](https://cdn.example.test/pump.png)\n\nDiscovered by Peter Agre.",
    siteOrigin: "https://notes2deck.com",
  }, async () => { foreignCalls++; return png; });
  assert.equal(foreignCalls, 0);
  assert.ok(markdown);
  assert.ok(markdown.text.includes(IMAGE_LINK_MARK));
  assert.match(markdown.text, /Discovered by Peter Agre\.$/);
  assert.equal(markdown.text.includes("!["), false);
  assert.equal(countableNotes(markdown.text).includes(IMAGE_LINK_NOTICE), false);

  assert.equal(await composePastedNotes({ plain: "Just words, no pictures here at all.", html: "<p><b>Just words</b>, no pictures here at all.</p>" }, none), null);

  const compare = `<p>5 &lt; 10 and 20 &gt; 3</p><img src="data:image/png;base64,${PNG}"><p>Tom &amp; Jerry</p>`;
  const symbols = await composePastedNotes({ html: compare }, none);
  assert.ok(symbols);
  assert.match(countableNotes(symbols.text), /5 < 10 and 20 > 3/);
  assert.match(countableNotes(symbols.text), /Tom & Jerry/);

  const many = `<p>${"x".repeat(40)}</p>` + Array.from({ length: 16 }, () => `<img src="data:image/png;base64,${PNG}">`).join("");
  const sixteen = await composePastedNotes({ html: many }, none);
  assert.ok(sixteen);
  assert.equal(countableNotes(sixteen.text).replace(/\s/g, ""), "x".repeat(40));
  assert.equal(extractFigures(sixteen.text).length, 16);
  const blocked = guardImages(extractFigures(sixteen.text));
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.error, imageCapMessage(16));

  const big = Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1);
  big[0] = 0xff; big[1] = 0xd8;
  const huge = await composePastedNotes({ plain: "A note that stays.", files: [{ data: big }] }, none);
  assert.ok(huge);
  assert.equal(huge.oversized, true);
  assert.equal(huge.text.includes("data:image"), false);
  assert.match(huge.text, /A note that stays\./);
  let fetchCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (() => { fetchCalls++; return Promise.reject(new Error("foreign fetch")); }) as typeof fetch;
  try {
    const remoteBig = await composePastedNotes({
      html: `<p>A note that stays.</p><img src="https://cdn.example.test/huge.jpg">`,
      siteOrigin: "https://notes2deck.com",
    });
    assert.ok(remoteBig);
    assert.equal(remoteBig.oversized, false);
    assert.equal(remoteBig.text.includes("data:image"), false);
    assert.ok(remoteBig.text.includes(IMAGE_LINK_MARK));
    assert.equal(await fetchRemoteImage("https://cdn.example.test/huge.jpg", "https://notes2deck.com"), null);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(IMAGE_BYTES_MESSAGE.includes("4 MB"), true);

  const uri = `data:image/png;base64,${PNG}`;
  assert.equal(separateImages(`${uri}!`), `${uri}\n!`);
  assert.equal(separateImages(`${uri}\n!`), `${uri}\n!`);
  assert.equal(spliceNotes("abcdef", 3, 3, "X", 100).text, "abcXdef");
  assert.equal(spliceNotes("abcdef", 1, 4, "Z", 100).text, "aZef");
  const trimmed = spliceNotes("hello", 5, 5, `\n${uri}\n`, 10);
  assert.equal(trimmed.trimmed, true);
  assert.equal(trimmed.text.includes("data:image"), false);
  assert.match(trimmed.text, /hello/);

  const dropped = await composePastedNotes({ files: [{ data: png }, { data: jpeg }, { data: gif }, { data: webp }] }, async () => {
    throw new Error("a file drop must not fetch");
  });
  assert.ok(dropped);
  assert.deepEqual(extractFigures(dropped.text).map((f) => f.mime), ["image/png", "image/jpeg", "image/gif", "image/webp"]);
  const at = "BEFORE ".length;
  const landed = spliceNotes("BEFORE AFTER", at, at, dropped.text, 1_000_000);
  assert.match(landed.text, /^BEFORE data:image\/png/);
  assert.match(landed.text, /AFTER$/);
  assert.equal(countableNotes(landed.text).replace(/\s+/g, " "), "BEFORE AFTER");
  assert.equal(countableNotes(landed.text).includes("data:image"), false);
  const junk = await composePastedNotes({ files: [{ data: Buffer.from("not an image") }] }, none);
  assert.ok(junk);
  assert.equal(junk.text, "");
  assert.equal(extractFigures(junk.text).length, 0);

  console.log("paste images ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
