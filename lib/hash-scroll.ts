// In-page hashes (`/#pricing`, `#how`, …). Next.js scrolls the document to the top after
// load, which beats the browser's own hash jump. The id check is pure so tests can pin it.

/** Fragment id, or "" when there is nothing to scroll to. */
export function hashElementId(hash: string): string {
  if (!hash || hash === "#") return "";
  const raw = (hash.startsWith("#") ? hash.slice(1) : hash).split(/[?&]/)[0];
  if (!raw) return "";
  let id: string;
  try { id = decodeURIComponent(raw); }
  catch { return ""; }
  if (!id || id.length > 100 || /[\s"'<>]/.test(id)) return "";
  return id;
}

/** The target sits below the top of the viewport, so a scroll-to-top still needs correcting. */
export function needsHashScroll(top: number | null): boolean {
  return top !== null && top > 24;
}
