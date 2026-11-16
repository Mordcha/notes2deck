// Browser check for /try paste. Synthetic clipboard HTML and files, real page CSP.
// Serves the production build so Next's dev runtime is not blocked by script-src.
// Run: npx next build && npx tsx scripts/test-paste-browser.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { chromium, type Page } from "playwright";

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const png = Buffer.from(PNG, "base64");
const LEAD = "Cell membrane notes are selectively permeable to small molecules.";
const TAIL = "Aquaporins are water channels discovered by Peter Agre.";

function jpeg(): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(40, 7)]);
}

function pngChunk(tag: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(tag), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body) >>> 0, 8 + data.length);
  return out;
}

function solidPng(w: number, h: number): Buffer {
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const o = row + 1 + x * 3;
      raw[o] = 79; raw[o + 1] = 70; raw[o + 2] = 229;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function waitForServer(child: ChildProcess) {
  const deadline = Date.now() + 120_000;
  let log = "";
  child.stdout?.on("data", (b) => { log += b.toString(); });
  child.stderr?.on("data", (b) => { log += b.toString(); });
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error("next exited\n" + log.slice(-2000));
    try {
      const res = await fetch(`${BASE}/try`, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) return;
      log += `\n/try ${res.status}\n`;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("next did not start\n" + log.slice(-2000));
}

async function paste(page: Page, payload: { html?: string; plain?: string; rtf?: string; file?: { b64: string; mime: string; name: string } }) {
  await page.locator("[aria-label='Your notes']").click();
  await page.evaluate((p) => {
    const el = document.querySelector("[aria-label='Your notes']");
    if (!(el instanceof HTMLElement)) throw new Error("notes box missing");
    el.focus();
    const dt = new DataTransfer();
    if (p.file) {
      const bin = Uint8Array.from(atob(p.file.b64), (c) => c.charCodeAt(0));
      dt.items.add(new File([bin], p.file.name, { type: p.file.mime }));
    }
    if (p.html != null) dt.setData("text/html", p.html);
    if (p.plain != null) dt.setData("text/plain", p.plain);
    if (p.rtf != null) dt.setData("text/rtf", p.rtf);
    const ev = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "clipboardData", { value: dt });
    el.dispatchEvent(ev);
  }, payload);
}

async function clear(page: Page) {
  const box = page.locator("[aria-label='Your notes']");
  await box.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  await page.waitForFunction(() => {
    const el = document.querySelector("[aria-label='Your notes']");
    return !!el && !el.textContent?.trim() && el.querySelectorAll("img").length === 0;
  });
}

async function counter(page: Page) {
  const text = await page.locator(".try .row > span").first().innerText();
  return Number(text.split("/")[0].replace(/[^\d]/g, ""));
}

async function waitCount(page: Page, min: number, max: number) {
  await page.waitForFunction(({ min, max }) => {
    const t = document.querySelector(".try .row > span")?.textContent || "";
    const n = Number(t.split("/")[0].replace(/[^\d]/g, ""));
    return n >= min && n < max;
  }, { min, max });
  return counter(page);
}

async function main() {
  writeFileSync("public/_paste_pump.png", png);
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", MAINTENANCE: "0" };
  delete env.PORT;
  const child = spawn("npx", ["next", "start", "-p", String(PORT)], { cwd: process.cwd(), detached: true, env, stdio: ["ignore", "pipe", "pipe"] });
  const browser = await chromium.launch();
  try {
    await waitForServer(child);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const foreign: string[] = [];
    page.on("request", (req) => {
      if (/cdn\.example\.test|googleusercontent|notion\.so|prod-files-secure/i.test(req.url())) foreign.push(req.url());
    });
    page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
    page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text()); });
    await page.goto(`${BASE}/try`, { waitUntil: "networkidle" });
    const box = page.locator("[aria-label='Your notes']");
    await box.waitFor();

    await paste(page, { plain: "Plain words with no picture at all, long enough to count." });
    try {
      await page.waitForFunction(() => (document.querySelector("[aria-label='Your notes']")?.textContent || "").includes("Plain words"), null, { timeout: 5000 });
    } catch (err) {
      console.log("BOX", await page.locator("[aria-label='Your notes']").evaluate((el) => ({ text: el.textContent, html: el.innerHTML.slice(0, 300), editable: el.getAttribute("contenteditable") })));
      throw err;
    }
    assert.equal(await box.locator("img").count(), 0);
    const plainCount = await waitCount(page, 40, 80);
    await clear(page);

    const diagram = solidPng(220, 48).toString("base64");
    const docsHtml = `<meta charset="utf-8"><b id="docs-internal-guid-1"><span>${LEAD}</span><br><img src="data:image/png;base64,${diagram}" style="width: 220px"><br><span>${TAIL}</span></b>`;
    await paste(page, { plain: `${LEAD}\n${TAIL}`, html: docsHtml });
    await box.locator("img").waitFor();
    assert.equal(await box.locator("img").count(), 1);
    const src = await box.locator("img").getAttribute("src");
    assert.equal(src, `data:image/png;base64,${diagram}`);
    const visible = await box.innerText();
    assert.equal(visible.includes("data:image"), false);
    assert.match(visible, /Cell membrane notes/);
    assert.match(visible, /Aquaporins are water channels/);
    const docsCount = await waitCount(page, 40, 180);
    mkdirSync("/opt/cursor/artifacts", { recursive: true });
    await page.screenshot({ path: "/opt/cursor/artifacts/paste-inline-docs.png", fullPage: true });

    await box.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" extra");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second line");
    await page.waitForFunction(() => (document.querySelector("[aria-label='Your notes']")?.textContent || "").includes("second line"));
    assert.equal(await box.locator("img").getAttribute("src"), `data:image/png;base64,${diagram}`);
    assert.ok((await counter(page)) > docsCount);
    await clear(page);

    await box.fill("BEFORE AFTER the membrane note is long enough.");
    await page.evaluate(() => {
      const el = document.querySelector("[aria-label='Your notes']");
      const node = el?.firstChild;
      if (!node || !el) throw new Error("no text");
      const i = node.textContent?.indexOf("AFTER") ?? 0;
      const range = document.createRange();
      range.setStart(node, i);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    });
    await paste(page, { html: `<img src="data:image/png;base64,${PNG}">`, plain: "" });
    await box.locator("img").waitFor();
    const mid = await box.innerText();
    assert.match(mid, /BEFORE/);
    assert.match(mid, /AFTER/);
    assert.equal(mid.includes("data:image"), false);
    await clear(page);

    const sameOrigin = `${BASE}/_paste_pump.png`;
    await paste(page, {
      html: `<p>${LEAD}</p><img src="${sameOrigin}" alt="pump"><p>${TAIL}</p>`,
      plain: `${LEAD}\n${TAIL}`,
    });
    await box.locator("img").waitFor({ timeout: 8000 });
    assert.match(await box.locator("img").getAttribute("src") || "", /^data:image\/png;base64,/);
    assert.match(await box.innerText(), /Cell membrane notes/);
    assert.equal((await box.innerText()).includes(sameOrigin), false);
    await clear(page);

    await paste(page, {
      html: `<p>${LEAD}</p><img src="https://cdn.example.test/pump.png"><p>${TAIL}</p>`,
      plain: `${LEAD}\n${TAIL}`,
    });
    await page.getByText("This image came in as a link").waitFor();
    mkdirSync("/opt/cursor/artifacts", { recursive: true });
    await page.screenshot({ path: "/opt/cursor/artifacts/paste-link-notice.png", fullPage: true });
    assert.equal(await box.locator("img").count(), 0, "a foreign image URL is not fetched or shown");
    assert.match(await box.innerText(), /Cell membrane notes/);
    assert.match(await box.innerText(), /Aquaporins/);
    assert.match(await box.innerText(), /Right-click it, choose Copy image/);
    await page.getByRole("button", { name: "Remove" }).click();
    await page.waitForFunction(() => !(document.querySelector("[aria-label='Your notes']")?.textContent || "").includes("This image came in as a link"));
    assert.match(await box.innerText(), /Cell membrane notes/);
    await clear(page);

    await paste(page, {
      html: `<p>${LEAD}</p><img src="https://cdn.example.test/pump.png"><p>${TAIL}</p>`,
      plain: `${LEAD}\n${TAIL}`,
      file: { b64: PNG, mime: "image/png", name: "pump.png" },
    });
    await page.getByText("This image came in as a link").waitFor();
    assert.equal(await box.locator("img").count(), 0, "a foreign URL is not replaced by a clipboard file");
    await clear(page);

    const wordRtf = `{\\rtf1\\ansi{\\pict\\pngblip ${png.toString("hex")}}{\\pict\\jpegblip ${jpeg().toString("hex")}}}`;
    await paste(page, {
      html: `<!--StartFragment--><p>The Na+/K+ pump moves ions.</p><img src="file:///C:/Temp/clip_image001.png"><p>Middle of the note stays.</p><img src="file:///C:/Temp/clip_image002.jpg"><p>${TAIL}</p><!--EndFragment-->`,
      plain: `The Na+/K+ pump moves ions.\nMiddle of the note stays.\n${TAIL}`,
      rtf: wordRtf,
    });
    await page.waitForFunction(() => document.querySelectorAll("[aria-label='Your notes'] img").length === 2);
    const wordSrc = await box.locator("img").evaluateAll((imgs) => imgs.map((img) => {
      const src = (img as HTMLImageElement).src;
      if (src.startsWith("data:image/png;base64,")) return "png";
      if (src.startsWith("data:image/jpeg;base64,")) return "jpeg";
      return src.slice(0, 30);
    }));
    assert.deepEqual(wordSrc, ["png", "jpeg"]);
    assert.match(await box.innerText(), /Na\+\/K\+ pump/);
    assert.equal((await box.innerText()).includes("file:///"), false);
    await clear(page);

    await paste(page, { file: { b64: PNG, mime: "image/png", name: "shot.png" }, plain: LEAD });
    await box.locator("img").waitFor();
    assert.equal(await box.locator("img").count(), 1);
    assert.match(await box.innerText(), /Cell membrane notes/);
    assert.equal((await box.innerText()).includes("data:image"), false);
    await waitCount(page, 40, 400);

    let ticket: { text?: string; figures?: { mime: string; data_base64: string; near: string }[] } | null = null;
    await page.route("**/api/ticket", async (route) => {
      ticket = route.request().postDataJSON();
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "stopped for the paste test" }) });
    });
    await page.getByRole("button", { name: "Make my deck" }).click();
    await page.getByText("stopped for the paste test").waitFor();
    assert.ok(ticket);
    const sent = ticket as { text?: string; figures?: { mime: string; data_base64: string; near: string }[] };
    assert.equal(sent.text?.includes("data:image"), false);
    assert.match(sent.text || "", /Cell membrane notes/);
    assert.equal(sent.figures?.length, 1);
    assert.equal(sent.figures?.[0].mime, "image/png");
    assert.equal(sent.figures?.[0].data_base64, PNG);
    assert.match(sent.figures?.[0].near || "", /Cell membrane notes/);
    assert.equal(sent.text?.includes("This image came in as a link"), false);
    assert.equal(sent.text?.includes("n2d-image-link"), false);

    await clear(page);
    await paste(page, {
      html: `<p>${LEAD}</p><img src="https://cdn.example.test/pump.png"><p>${TAIL}</p>`,
      plain: `${LEAD}\n${TAIL}`,
    });
    await page.getByText("This image came in as a link").waitFor();
    await waitCount(page, 40, 400);
    await page.getByRole("button", { name: "Make my deck" }).click();
    await page.getByText("stopped for the paste test").waitFor();
    const withNotice = ticket as { text?: string; figures?: { mime: string }[] };
    assert.equal(withNotice.text?.includes("This image came in as a link"), false);
    assert.equal(withNotice.text?.includes("n2d-image-link"), false);
    assert.match(withNotice.text || "", /Cell membrane notes/);
    assert.equal(withNotice.figures?.length ?? 0, 0);
    await clear(page);

    await box.fill("BEFORE AFTER the membrane note is long enough.");
    await page.evaluate(() => {
      const el = document.querySelector("[aria-label='Your notes']");
      const node = el?.firstChild;
      if (!node || !el) throw new Error("no text");
      const i = node.textContent?.indexOf("AFTER") ?? 0;
      const range = document.createRange();
      range.setStart(node, i);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    });
    await page.evaluate((b64) => {
      const el = document.querySelector("[aria-label='Your notes']");
      if (!(el instanceof HTMLElement)) throw new Error("notes box missing");
      const dt = new DataTransfer();
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      dt.items.add(new File([bin], "drop.png", { type: "image/png" }));
      const ev = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: dt });
      el.dispatchEvent(ev);
    }, PNG);
    await box.locator("img").waitFor();
    const dropped = await box.innerText();
    assert.match(dropped, /BEFORE/);
    assert.match(dropped, /AFTER/);
    assert.equal(dropped.includes("data:image"), false);
    assert.equal(await box.locator("img").count(), 1);
    await clear(page);
    const many = `<p>${"x".repeat(40)} membrane facts for the cap.</p>` + Array.from({ length: 16 }, () => `<img src="data:image/png;base64,${PNG}">`).join("");
    await paste(page, { html: many, plain: "x".repeat(40) });
    await page.waitForFunction(() => document.querySelectorAll("[aria-label='Your notes'] img").length === 16);
    const cap = page.getByRole("alert").filter({ hasText: "up to 15 images" });
    await cap.waitFor();
    assert.match(await cap.innerText(), /This deck has 16/);

    await page.getByRole("button", { name: "Use example notes" }).click();
    await page.waitForFunction(() => (document.querySelector("[aria-label='Your notes']")?.textContent || "").includes("fluid mosaic"));
    assert.equal(await box.locator("img").count(), 0);
    assert.equal(await page.locator("p.error").count(), 0);

    await page.locator("[aria-label='Anything to focus on?']").fill("definitions");
    await page.waitForFunction(() => document.body.innerText.includes("11 / 300"));
    assert.deepEqual(foreign, [], "foreign image hosts were requested: " + foreign.join(" "));

    console.log("paste browser ok");
  } finally {
    await browser.close();
    try { process.kill(-child.pid!, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    try { unlinkSync("public/_paste_pump.png"); } catch { /* already gone */ }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
