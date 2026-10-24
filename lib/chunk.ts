// Split long documents into chunks for separate engine calls. Splits on blank lines, then single lines,
// then sentences, so no source line is cut in half. Each chunk stays <= max chars.
// 3,500 raw chars fit in one engine chunk (api/_engine/prompts_v1.py CHUNK_CHARS = 4,500 numbered chars),
// so each /api/generate call is exactly one engine chunk and pays the system prompt once.
export const CHUNK_CHARS = 3500;
export function chunkText(text: string, max = CHUNK_CHARS): string[] {
  if (text.length <= max) return [text];
  const pieces: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    if (para.length <= max) { pieces.push(para); continue; }
    for (const line of para.split("\n")) {
      if (line.length <= max) { pieces.push(line); continue; }
      let cur = "";
      for (const s of line.split(/(?<=[.!?])\s+/)) {
        if (cur && cur.length + s.length + 1 > max) { pieces.push(cur); cur = ""; }
        cur = cur ? cur + " " + s : s.slice(0, max);
      }
      if (cur) pieces.push(cur);
    }
  }
  const out: string[] = []; let cur = "";
  for (const p of pieces) {
    if (cur && cur.length + p.length + 2 > max) { out.push(cur); cur = ""; }
    cur = cur ? cur + "\n\n" + p : p;
  }
  if (cur.trim()) out.push(cur);
  return out.map((c) => c.trim()).filter((c) => c.length > 0);
}
