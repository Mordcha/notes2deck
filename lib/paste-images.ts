// A textarea only inserts text/plain, so a paste from Docs, Word, Notion, a web page,
// or a screenshot drops the pictures. Rebuild the notes with each image inline as a
// data URI. extractFigures and the generator already read that shape.
// A data URI is kept. A same-origin http(s) URL is fetched in the browser. Any other
// address is not fetched: the notes get IMAGE_LINK_MARK instead. Word file:// images
// still come from the RTF or the clipboard file. More than 15 images, or more than
// 4 MB together, is reported by the existing guard. Large images under that limit are
// shrunk later, on the preview and in the deck.
import { IMAGE_LINK_MARK } from "./embedded-images";
import { plainNotes } from "./text";
import { MAX_IMAGE_UPLOAD_BYTES, decodeB64, declaredMime, imageMime } from "./card-image";

const URI = /data:image\/(?:jpeg|jpg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}/gi;
const DATA_SRC = /^data:image\/(jpeg|jpg|png|gif|webp)(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i;

export function embeddedImagePattern(): RegExp {
  return new RegExp(URI.source, "gi");
}

export function isEmbeddedImage(src: string): boolean {
  return new RegExp(`^${URI.source}$`, "i").test(src);
}

/** Keep a data URI from running into the next word, which would corrupt the base64. */
export function separateImages(raw: string): string {
  return (raw || "").replace(embeddedImagePattern(), (uri, offset, str) => {
    const next = str[offset + uri.length];
    return next && !/\s/.test(next) ? `${uri}\n` : uri;
  });
}

export function spliceNotes(current: string, start: number, end: number, insert: string, maxLength: number): { text: string; trimmed: boolean } {
  const a = Math.max(0, Math.min(start, current.length));
  const b = Math.max(a, Math.min(end, current.length));
  let next = current.slice(0, a) + insert + current.slice(b);
  let trimmed = false;
  while (next.length > maxLength) {
    const all = [...next.matchAll(embeddedImagePattern())];
    if (!all.length) {
      next = next.slice(0, maxLength);
      break;
    }
    const last = all[all.length - 1];
    const at = last.index ?? 0;
    next = next.slice(0, at) + next.slice(at + last[0].length);
    trimmed = true;
  }
  return { text: separateImages(next), trimmed };
}

export type HtmlPart = { kind: "text"; text: string } | { kind: "img"; src: string };

function htmlFragment(html: string): string {
  const start = html.indexOf("<!--StartFragment-->");
  const end = html.indexOf("<!--EndFragment-->");
  if (start >= 0 && end > start) return html.slice(start + "<!--StartFragment-->".length, end);
  return html;
}

function imgSrc(tag: string): string {
  const m = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  return plainNotes(m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
}

/** Text and img srcs in document order. Word's commented VML copy of an image is ignored. */
export function htmlParts(raw: string): HtmlPart[] {
  const html = htmlFragment(raw || "");
  const parts: HtmlPart[] = [];
  let text = "";
  const flush = () => {
    if (!text) return;
    parts.push({ kind: "text", text: plainNotes(text) });
    text = "";
  };
  let i = 0;
  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<!", i)) {
      const end = html.indexOf(">", i + 2);
      i = end < 0 ? html.length : end + 1;
      continue;
    }
    if (html[i] === "<" && /^<\/?[a-zA-Z]/.test(html.slice(i))) {
      const end = html.indexOf(">", i + 1);
      if (end < 0) { text += html.slice(i); break; }
      const tag = html.slice(i, end + 1);
      const name = /^<\/?([a-zA-Z]+)/.exec(tag)?.[1]?.toLowerCase() ?? "";
      if ((name === "script" || name === "style" || name === "head") && !tag.startsWith("</")) {
        const close = new RegExp(`</${name}\\s*>`, "i").exec(html.slice(end + 1));
        i = close ? end + 1 + close.index + close[0].length : html.length;
        continue;
      }
      if (/^<br\b/i.test(tag) || /^<\/(?:p|div|li|h[1-6]|tr|blockquote|figure)\b/i.test(tag)) text += "\n";
      else if (name === "img" && /^<img\b/i.test(tag)) {
        flush();
        const src = imgSrc(tag);
        if (src) parts.push({ kind: "img", src });
      }
      i = end + 1;
      continue;
    }
    const next = html.indexOf("<", i + (html[i] === "<" ? 1 : 0));
    if (html[i] === "<") { text += "<"; i++; continue; }
    const chunk = next < 0 ? html.slice(i) : html.slice(i, next);
    text += chunk;
    i = next < 0 ? html.length : next;
  }
  flush();
  return parts;
}

function scanGroup(s: string, start: number): number {
  let depth = 0;
  for (let j = start; j < s.length; j++) {
    const ch = s[j];
    if (ch === "\\") {
      const n = s[j + 1];
      if (n === "\\" || n === "{" || n === "}") j++;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return s.length;
}

function pictBytes(group: string): Uint8Array | null {
  const key = group.includes("\\pngblip") ? "\\pngblip" : group.includes("\\jpegblip") ? "\\jpegblip" : "";
  if (!key) return null;
  const mime = key === "\\pngblip" ? "image/png" : "image/jpeg";
  const after = group.slice(group.indexOf(key) + key.length).replace(/\{\\\*[\s\S]*?\}/g, "");
  const hex = after.replace(/\\[a-zA-Z]+-?\d* ?/g, "").replace(/[^0-9a-fA-F]/g, "");
  if (hex.length < 32 || hex.length % 2 !== 0) return null;
  const data = new Uint8Array(hex.length / 2);
  for (let i = 0; i < data.length; i++) data[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return imageMime(data) === mime ? data : null;
}

/** PNG and JPEG blobs embedded in Word's RTF clipboard, in document order. */
export function rtfImages(rtf: string): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < (rtf || "").length) {
    const start = rtf.indexOf("{\\pict", i);
    if (start < 0) break;
    const end = scanGroup(rtf, start);
    const data = pictBytes(rtf.slice(start, end));
    if (data) out.push(data);
    i = Math.max(end, start + 6);
  }
  return out;
}

function toB64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

function uriFor(data: Uint8Array): string | null {
  if (data.length > MAX_IMAGE_UPLOAD_BYTES) return null;
  const mime = imageMime(data);
  return mime ? `data:${mime};base64,${toB64(data)}` : null;
}

function readDataImage(src: string): { data: Uint8Array | null; oversized: boolean } {
  const m = DATA_SRC.exec(src.trim());
  if (!m) return { data: null, oversized: false };
  const data = decodeB64(m[2].replace(/\s+/g, ""));
  if (!data || imageMime(data) !== declaredMime(m[1])) return { data: null, oversized: false };
  if (data.length > MAX_IMAGE_UPLOAD_BYTES) return { data: null, oversized: true };
  return { data, oversized: false };
}

export const REMOTE_TOO_BIG = "too-big";
export type RemoteImage = Uint8Array | null | typeof REMOTE_TOO_BIG;

/** True when url is http(s) on the same origin as the page. Foreign hosts are never fetched. */
export function isSameSiteImageUrl(src: string, siteOrigin?: string): boolean {
  if (!siteOrigin) return false;
  let page: URL;
  try { page = new URL(siteOrigin); } catch { return false; }
  if (page.protocol !== "http:" && page.protocol !== "https:") return false;
  let url: URL;
  try { url = new URL(src, page); } catch { return false; }
  if (url.username || url.password) return false;
  return (url.protocol === "http:" || url.protocol === "https:") && url.protocol === page.protocol && url.host === page.host;
}

function httpUrl(src: string, siteOrigin?: string): boolean {
  try {
    const url = new URL(src, siteOrigin || "https://notes2deck.com");
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// Same-origin only. A foreign address returns null and does not call fetch.
export async function fetchRemoteImage(url: string, siteOrigin?: string): Promise<RemoteImage> {
  if (!isSameSiteImageUrl(url, siteOrigin)) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.username || parsed.password) return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(parsed.href, {
      mode: "cors",
      credentials: "omit",
      redirect: "follow",
      referrerPolicy: "no-referrer",
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) return null;
    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > MAX_IMAGE_UPLOAD_BYTES) return REMOTE_TOO_BIG;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      if (!step.value) continue;
      total += step.value.length;
      if (total > MAX_IMAGE_UPLOAD_BYTES) {
        await reader.cancel().catch(() => {});
        return REMOTE_TOO_BIG;
      }
      chunks.push(step.value);
    }
    const data = new Uint8Array(total);
    let o = 0;
    for (const chunk of chunks) { data.set(chunk, o); o += chunk.length; }
    return imageMime(data) ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type PasteFile = { data: Uint8Array };
export type PasteBuild = { text: string; oversized: boolean };

function finish(text: string): string {
  let t = text.replace(/\r\n?/g, "\n").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "").replace(/\n+$/, "");
  // A following word must not extend the base64. The newline is not part of the image.
  if (new RegExp(`${URI.source}$`, "i").test(t) || t.endsWith(IMAGE_LINK_MARK)) t += "\n";
  return t;
}

function joinImage(out: string, uri: string): string {
  const left = out && !out.endsWith("\n") ? `${out}\n` : out;
  return `${left}${uri}\n`;
}

/**
 * Notes text with images inline, or null when the clipboard has no images
 * (the caller inserts text/plain itself).
 * `oversized` is true when a picture was left out because it was over 4 MB.
 */
export async function composePastedNotes(
  input: { html?: string; plain?: string; rtf?: string; files?: PasteFile[]; siteOrigin?: string },
  fetchImage: (url: string, siteOrigin?: string) => Promise<RemoteImage> = fetchRemoteImage,
): Promise<PasteBuild | null> {
  const files = (input.files || []).map((f) => f.data);
  const picts = rtfImages(input.rtf || "");
  const parts = input.html ? htmlParts(input.html) : [];
  const slots = parts.filter((p): p is { kind: "img"; src: string } => p.kind === "img");
  const plain = input.plain || "";
  const markdown = !slots.length ? [...plain.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)] : [];
  if (!slots.length && !files.length && !picts.length && !markdown.length) return null;

  let oversized = false;
  const keep = (data: Uint8Array | null): string | null => {
    if (!data) return null;
    if (data.length > MAX_IMAGE_UPLOAD_BYTES) { oversized = true; return null; }
    return uriFor(data);
  };

  const site = input.siteOrigin || "";
  const urls = [...new Set(
    [...slots.map((s) => s.src), ...markdown.map((m) => m[1] || "")]
      .map((src) => isSameSiteImageUrl(src, site) ? new URL(src, site).href : "")
      .filter(Boolean),
  )].slice(0, 30);
  const fetched = new Map<string, RemoteImage>();
  await Promise.all(urls.map(async (url) => {
    try { fetched.set(url, await fetchImage(url, site)); }
    catch { fetched.set(url, null); }
  }));

  let pictI = 0;
  let fileI = 0;
  const fallback = (): Uint8Array | null => {
    if (pictI < picts.length) return picts[pictI++];
    if (fileI < files.length) return files[fileI++];
    return null;
  };
  const place = (src: string): string | null => {
    if (/^data:/i.test(src)) {
      const read = readDataImage(src);
      if (read.oversized) oversized = true;
      return read.data ? uriFor(read.data) : null;
    }
    if (isSameSiteImageUrl(src, site)) {
      const got = fetched.get(new URL(src, site).href);
      if (got === REMOTE_TOO_BIG) oversized = true;
      const uri = got && got !== REMOTE_TOO_BIG ? keep(got) : null;
      return uri || IMAGE_LINK_MARK;
    }
    // Foreign http(s), protocol-relative, and every other remote address. Do not fetch.
    if (httpUrl(src, site)) return IMAGE_LINK_MARK;
    const local = keep(fallback());
    return local || IMAGE_LINK_MARK;
  };

  if (slots.length) {
    let out = "";
    for (const part of parts) {
      if (part.kind === "text") out += part.text;
      else {
        const uri = place(part.src);
        if (uri) out = joinImage(out, uri);
      }
    }
    return { text: finish(out), oversized };
  }

  if (markdown.length) {
    let out = "";
    let last = 0;
    for (const m of markdown) {
      out += plain.slice(last, m.index);
      const uri = place(m[1] || "");
      if (uri) out = joinImage(out, uri);
      else out += m[0];
      last = (m.index ?? 0) + m[0].length;
    }
    out += plain.slice(last);
    return { text: finish(out), oversized };
  }

  const fromHtml = parts.map((p) => p.kind === "text" ? p.text : "").join("");
  let out = (plain || fromHtml).replace(/\r\n?/g, "\n");
  for (const data of files.length ? files : picts) {
    const uri = keep(data);
    if (uri) out = joinImage(out, uri);
  }
  return { text: finish(out), oversized };
}
