// Character count for /try. Image payloads are not part of the note, so a data URI,
// a markdown image, or an HTML img does not use up the free 1,500 characters.
// The browser counter and /api/ticket both call countableNotes, then the same image guard.
import { plainNotes } from "./text";
import { FIGURE_CAP, MAX_IMAGE_UPLOAD_BYTES, decodeB64, declaredMime, imageMime } from "./card-image";

const dataUri = () => /data:image\/(jpeg|jpg|png|gif|webp);base64,([A-Za-z0-9+/=]+)/gi;

// A pasted picture whose address we will not fetch. The notes box shows IMAGE_LINK_NOTICE
// and stores only this marker. stripImageSources removes both, so neither the marker nor
// the sentence is counted or sent to the generator.
export const IMAGE_LINK_MARK = "\u2060n2d-image-link\u2060";
export const IMAGE_LINK_NOTICE = "This image came in as a link. Right-click it, choose Copy image, and paste it here, or drag the file in.";

export type EmbeddedFigure = { mime: string; data_base64: string; near: string };

export function stripImageSources(raw: string): string {
  return (raw || "")
    .split(IMAGE_LINK_MARK).join("")
    .split(IMAGE_LINK_NOTICE).join("")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(dataUri(), "");
}

/** Text that counts toward the deck cap. Idempotent, so the client and the server hash the same string. */
export function countableNotes(raw: string): string {
  return plainNotes(stripImageSources(raw)).trim();
}

export function imageCapMessage(n: number): string {
  return `A deck can include up to 15 images. This deck has ${n}. Remove the extra images and try again.`;
}

export const IMAGE_BYTES_MESSAGE = "These images are over 4 MB together. Remove one, or use a smaller image. Large images under that limit are shrunk to fit.";

export function isImageLimitMessage(message: string): boolean {
  return message === IMAGE_BYTES_MESSAGE || message.startsWith("A deck can include up to 15 images.");
}

export function extractFigures(raw: string): EmbeddedFigure[] {
  const out: EmbeddedFigure[] = [];
  for (const m of (raw || "").matchAll(dataUri())) {
    const mime = declaredMime(m[1]);
    const data = mime ? decodeB64(m[2]) : null;
    if (!mime || !data || imageMime(data) !== mime) continue;
    const prefix = raw.slice(Math.max(0, m.index - 600), m.index);
    out.push({
      mime,
      data_base64: m[2],
      near: plainNotes(stripImageSources(prefix)).replace(/\s+/g, " ").trim().slice(-400),
    });
  }
  return out;
}

export function guardImages(figs: { data_base64?: string }[]): { ok: true } | { ok: false; error: string } {
  if (figs.length > FIGURE_CAP) return { ok: false, error: imageCapMessage(figs.length) };
  let total = 0;
  for (const fig of figs) {
    const data = decodeB64(fig.data_base64 || "");
    if (data) total += data.length;
  }
  if (total > MAX_IMAGE_UPLOAD_BYTES) return { ok: false, error: IMAGE_BYTES_MESSAGE };
  return { ok: true };
}
