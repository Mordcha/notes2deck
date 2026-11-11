// Preview images are data URLs for a JPEG, PNG, GIF, or WebP figure. Anything else is not shown.
// FIGURE_CAP and MAX_IMAGE_BYTES match api/_engine/figures.py. The preview is built from bytes
// the browser already has, so the generate response does not carry the images a second time.
const SRC = /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const DATA_URI = /data:image\/(jpeg|jpg|png|gif|webp);base64,([A-Za-z0-9+/=]+)/gi;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" };

export const FIGURE_CAP = 15;
export const MAX_IMAGE_BYTES = 180_000;

export function safeImageSrc(src: string): string | null {
  if (src.length < 48 || src.length > 250_000) return null;
  return SRC.test(src) ? src : null;
}

function declaredMime(subtype: string): string | null {
  const s = subtype.toLowerCase();
  if (s === "jpg" || s === "jpeg") return "image/jpeg";
  if (s === "png" || s === "gif" || s === "webp") return `image/${s}`;
  return null;
}

function decodeB64(s: string): Uint8Array | null {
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

function kindOf(data: Uint8Array): string | null {
  if (data.length < 32 || data.length > MAX_IMAGE_BYTES) return null;
  if (data[0] === 0xff && data[1] === 0xd8) return "image/jpeg";
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47 && data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a) return "image/png";
  const sig = String.fromCharCode(data[0], data[1], data[2], data[3], data[4], data[5]);
  if (sig === "GIF87a" || sig === "GIF89a") return "image/gif";
  if (sig.startsWith("RIFF") && String.fromCharCode(data[8], data[9], data[10], data[11]) === "WEBP") return "image/webp";
  return null;
}

function dataUrl(mime: string, b64: string): string {
  return `data:${mime};base64,${b64}`;
}

/** Filename to data URL, in the same order the server keeps figures. */
export function localFigureSrcs(notes: string, pdfFigures: { mime: string; data_base64: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  const take = (mime: string, b64: string) => {
    const src = dataUrl(mime, b64);
    if (!safeImageSrc(src)) return;
    out.set(`n2d-${out.size}.${EXT[mime]}`, src);
  };
  for (const m of (notes || "").matchAll(DATA_URI)) {
    if (out.size >= FIGURE_CAP) break;
    const mime = declaredMime(m[1]);
    const data = mime ? decodeB64(m[2]) : null;
    if (!mime || !data || kindOf(data) !== mime) continue;
    take(mime, m[2]);
  }
  for (const fig of pdfFigures || []) {
    if (out.size >= FIGURE_CAP) break;
    if (!EXT[fig.mime]) continue;
    const data = decodeB64(fig.data_base64 || "");
    if (!data || kindOf(data) !== fig.mime) continue;
    take(fig.mime, fig.data_base64);
  }
  return out;
}
