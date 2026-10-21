// Pasted notes sometimes include HTML from Docs, Notion, or Word.
// Decode entities first so "&amp;lt;strong&amp;gt;" becomes a real tag, then strip tags.
// Only tags that start with a letter are removed, so "5 < 10 and 20 > 3" stays intact.
// Idempotent: the browser and /api/ticket both run this, and the ticket hash must match.

const NAMED: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  hellip: "…", mdash: "—", ndash: "–",
};

function decodeOnce(s: string) {
  return s.replace(/&(#(?:x[0-9a-fA-F]+|\d+)|[a-zA-Z][a-zA-Z0-9]+);/g, (m, body: string) => {
    if (body[0] !== "#") return NAMED[body] ?? m;
    const hex = body[1] === "x" || body[1] === "X";
    const cp = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isInteger(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return m;
    // A regular space, not U+00A0: Python's str.strip() does not remove nbsp, and the ticket hash would diverge.
    if (cp === 0xa0) return " ";
    return String.fromCodePoint(cp);
  });
}

export function plainNotes(s: string) {
  let t = decodeOnce(decodeOnce(s));
  t = t.replace(/<br\b[^>]*>/gi, "\n");
  t = t.replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote)\b[^>]*>/gi, "\n");
  t = t.replace(/<\/?[a-zA-Z][^>]*>/g, "");
  return t;
}

// Optional "focus" note. One line, no HTML, capped, so it can be dropped into the model prompt.
export const FOCUS_MAX = 300;
export function plainFocus(s: string) {
  return plainNotes(s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/<<<|>>>/g, "").replace(/\s+/g, " ").trim().slice(0, FOCUS_MAX);
}
