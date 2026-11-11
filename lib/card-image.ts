// Preview images are data URLs for a JPEG, PNG, GIF, or WebP figure. Anything else is not shown.
// FIGURE_CAP and MAX_IMAGE_BYTES match api/_engine/figures.py. The preview is built from bytes
// the browser already has, so the generate response does not carry the images a second time.
// A source over MAX_IMAGE_BYTES is shrunk before it is shown. The .apkg path does the same
// with Pillow, so a photo the deck will keep is not hidden in the preview.
const SRC = /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const DATA_URI = /data:image\/(jpeg|jpg|png|gif|webp);base64,([A-Za-z0-9+/=]+)/gi;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" };
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const FIGURE_CAP = 15;
export const MAX_IMAGE_BYTES = 180_000;
// Raw image bytes accepted on a paste, before shrink. Matches figures.MAX_UPLOAD_BYTES.
export const MAX_IMAGE_UPLOAD_BYTES = 4_000_000;
const MAX_SOURCE_BYTES = 20_000_000;

export function safeImageSrc(src: string): string | null {
  if (src.length < 48 || src.length > 250_000) return null;
  return SRC.test(src) ? src : null;
}

export function declaredMime(subtype: string): string | null {
  const s = subtype.toLowerCase();
  if (s === "jpg" || s === "jpeg") return "image/jpeg";
  if (s === "png" || s === "gif" || s === "webp") return `image/${s}`;
  return null;
}

export function decodeB64(s: string): Uint8Array | null {
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function toB64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

/** File type from the magic bytes. Size is not a reason to reject: large files are shrunk later. */
export function imageMime(data: Uint8Array): string | null {
  if (data.length < 32 || data.length > MAX_SOURCE_BYTES) return null;
  if (data[0] === 0xff && data[1] === 0xd8) return "image/jpeg";
  if (PNG_SIG.every((b, i) => data[i] === b)) return "image/png";
  const sig = String.fromCharCode(data[0], data[1], data[2], data[3], data[4], data[5]);
  if (sig === "GIF87a" || sig === "GIF89a") return "image/gif";
  if (data.length >= 12 && sig.startsWith("RIFF") && String.fromCharCode(data[8], data[9], data[10], data[11]) === "WEBP") return "image/webp";
  return null;
}

function u32(data: Uint8Array, at: number): number {
  return ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0;
}

function crc32(data: Uint8Array): number {
  let c = ~0;
  for (const b of data) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function blobOf(data: Uint8Array, type?: string): Blob {
  const copy = new Uint8Array(new ArrayBuffer(data.byteLength));
  copy.set(data);
  return type ? new Blob([copy], { type }) : new Blob([copy]);
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = blobOf(data).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = blobOf(data).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(raw: Uint8Array, width: number, height: number, channels: number): Uint8Array | null {
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const dest = out.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? dest[i - channels] : 0;
      const up = y > 0 ? out[(y - 1) * stride + i] : 0;
      const ul = y > 0 && i >= channels ? out[(y - 1) * stride + i - channels] : 0;
      const v = row[i];
      if (filter === 0) dest[i] = v;
      else if (filter === 1) dest[i] = (v + left) & 255;
      else if (filter === 2) dest[i] = (v + up) & 255;
      else if (filter === 3) dest[i] = (v + ((left + up) >> 1)) & 255;
      else if (filter === 4) dest[i] = (v + paeth(left, up, ul)) & 255;
      else return null;
    }
  }
  return out;
}

function pngChunk(tag: string, data: Uint8Array): Uint8Array {
  const type = new Uint8Array([tag.charCodeAt(0), tag.charCodeAt(1), tag.charCodeAt(2), tag.charCodeAt(3)]);
  const body = new Uint8Array(type.length + data.length);
  body.set(type, 0);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out[0] = (data.length >>> 24) & 255;
  out[1] = (data.length >>> 16) & 255;
  out[2] = (data.length >>> 8) & 255;
  out[3] = data.length & 255;
  out.set(body, 4);
  const crc = crc32(body);
  out[out.length - 4] = (crc >>> 24) & 255;
  out[out.length - 3] = (crc >>> 16) & 255;
  out[out.length - 2] = (crc >>> 8) & 255;
  out[out.length - 1] = crc & 255;
  return out;
}

async function scalePng(data: Uint8Array): Promise<Uint8Array | null> {
  if (data.length < 8 || !PNG_SIG.every((b, i) => data[i] === b)) return null;
  let width = 0, height = 0, bit = 0, color = -1, interlace = 0;
  const idats: Uint8Array[] = [];
  let o = 8;
  while (o + 12 <= data.length) {
    const len = u32(data, o);
    if (o + 12 + len > data.length) return null;
    const tag = String.fromCharCode(data[o + 4], data[o + 5], data[o + 6], data[o + 7]);
    const chunk = data.subarray(o + 8, o + 8 + len);
    if (tag === "IHDR" && chunk.length >= 13) {
      width = u32(chunk, 0);
      height = u32(chunk, 4);
      bit = chunk[8];
      color = chunk[9];
      interlace = chunk[12];
    } else if (tag === "IDAT") idats.push(chunk);
    else if (tag === "IEND") break;
    o += 12 + len;
  }
  const channels = color === 0 ? 1 : color === 2 ? 3 : color === 4 ? 2 : color === 6 ? 4 : 0;
  if (bit !== 8 || interlace !== 0 || !channels || width < 1 || height < 1 || width * height > 8_000_000) return null;
  let pixels: Uint8Array;
  try {
    pixels = unfilter(await inflate(concat(idats)), width, height, channels) ?? new Uint8Array();
  } catch {
    return null;
  }
  if (pixels.length !== width * height * channels) return null;
  let w = width, h = height, src = pixels;
  for (let step = 0; step < 10; step++) {
    const raw = new Uint8Array(h * (w * channels + 1));
    for (let y = 0; y < h; y++) {
      raw[y * (w * channels + 1)] = 0;
      for (let x = 0; x < w; x++) {
        const sx = Math.min(width - 1, Math.floor(x * width / w));
        const sy = Math.min(height - 1, Math.floor(y * height / h));
        const from = (sy * width + sx) * channels;
        raw.set(src.subarray(from, from + channels), y * (w * channels + 1) + 1 + x * channels);
      }
    }
    const idat = await deflate(raw);
    const ihdr = new Uint8Array(13);
    ihdr[0] = (w >>> 24) & 255; ihdr[1] = (w >>> 16) & 255; ihdr[2] = (w >>> 8) & 255; ihdr[3] = w & 255;
    ihdr[4] = (h >>> 24) & 255; ihdr[5] = (h >>> 16) & 255; ihdr[6] = (h >>> 8) & 255; ihdr[7] = h & 255;
    ihdr[8] = 8;
    ihdr[9] = color;
    const png = concat([new Uint8Array(PNG_SIG), pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array())]);
    if (png.length <= MAX_IMAGE_BYTES && imageMime(png) === "image/png") return png;
    const nw = Math.max(1, Math.round(w * 0.7));
    const nh = Math.max(1, Math.round(h * 0.7));
    if (nw === w && nh === h) break;
    w = nw;
    h = nh;
    if (w < 8 || h < 8) break;
  }
  return null;
}

/** Bytes the preview can show. Large sources are reduced to MAX_IMAGE_BYTES instead of dropped. */
export async function fitPreview(data: Uint8Array): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const mime = imageMime(data);
  if (!mime || data.length > MAX_IMAGE_UPLOAD_BYTES) return null;
  if (data.length <= MAX_IMAGE_BYTES) return { mime, bytes: data };
  if (mime === "image/png") {
    const scaled = await scalePng(data);
    if (scaled && scaled.length <= MAX_IMAGE_BYTES && imageMime(scaled) === "image/png") return { mime: "image/png", bytes: scaled };
  }
  if (typeof createImageBitmap === "function" && typeof document !== "undefined") {
    const drawn = await drawFit(data, mime);
    if (drawn) return drawn;
  }
  return null;
}

async function drawFit(data: Uint8Array, mime: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  try {
    const bmp = await createImageBitmap(blobOf(data, mime));
    let w = bmp.width, h = bmp.height;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) { bmp.close(); return null; }
    for (let step = 0; step < 8; step++) {
      canvas.width = Math.max(1, w);
      canvas.height = Math.max(1, h);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const outMime = mime === "image/png" ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), outMime, 0.72));
      if (blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const got = imageMime(bytes);
        if (got && bytes.length <= MAX_IMAGE_BYTES) { bmp.close(); return { mime: got, bytes }; }
      }
      const nw = Math.max(1, Math.round(w * 0.7));
      const nh = Math.max(1, Math.round(h * 0.7));
      if (nw === w && nh === h) break;
      w = nw;
      h = nh;
    }
    bmp.close();
  } catch { /* undecodable */ }
  return null;
}

function dataUrl(mime: string, b64: string): string {
  return `data:${mime};base64,${b64}`;
}

/** Filename to data URL, in the same order the server keeps figures. */
export async function localFigureSrcs(notes: string, pdfFigures: { mime: string; data_base64: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const take = async (mime: string, b64: string) => {
    const data = decodeB64(b64);
    if (!data || imageMime(data) !== mime) return;
    const fit = await fitPreview(data);
    if (!fit || !EXT[fit.mime]) return;
    const src = dataUrl(fit.mime, toB64(fit.bytes));
    if (!safeImageSrc(src)) return;
    out.set(`n2d-${out.size}.${EXT[fit.mime]}`, src);
  };
  for (const m of (notes || "").matchAll(DATA_URI)) {
    if (out.size >= FIGURE_CAP) break;
    const mime = declaredMime(m[1]);
    if (mime) await take(mime, m[2]);
  }
  for (const fig of pdfFigures || []) {
    if (out.size >= FIGURE_CAP) break;
    if (EXT[fig.mime]) await take(fig.mime, fig.data_base64 || "");
  }
  return out;
}
