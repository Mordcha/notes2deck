// documentElement first: some mobile browsers leave window.scrollY at 0 while the root element scrolls.
export function pageOffset(documentTop = 0, pageYOffset = 0, scrollY = 0): number {
  return documentTop || pageYOffset || scrollY || 0;
}

// Half a viewport, and never more than 400px. A full-viewport strict `>` check stayed hidden
// after a scroll that was only about one screen.
export function showN2dJump(offset: number, viewport: number): boolean {
  if (!(offset > 0)) return false;
  const height = viewport > 0 ? viewport : 800;
  return offset >= Math.min(400, height * 0.5);
}

// Fanboy's Annoyances hides [aria-label="Back to top"] on every site.
export const N2D_JUMP_LABEL = "Return to page start";

// A pixel still counts as the top. Subpixel remainder should not keep the pill on screen.
const TOP_PX = 1;

/** Smooth scroll, or an instant jump when the reader prefers reduced motion. */
export function jumpScrollBehavior(reduceMotion: boolean): "auto" | "smooth" {
  return reduceMotion ? "auto" : "smooth";
}

/** True when location.hash still has a fragment that can snap the page. */
export function hasPageHash(hash: string): boolean {
  return hash.length > 0;
}

/**
 * Path and query for history.replaceState. The fragment is left off so a leftover
 * /#how or /#pricing cannot pull the document back down after the jump.
 */
export function locationWithoutHash(pathname: string, search = ""): string {
  return `${pathname || "/"}${search}`;
}

/** The document is back at the top, so the pill must hide. */
export function jumpReachedTop(offset: number): boolean {
  return !(offset > TOP_PX);
}

/**
 * Hold the pill open through a smooth jump that has not reached the top.
 * An instant jump (reduced motion) does not hold: it is already done.
 */
export function holdN2dJump(behavior: "auto" | "smooth", offset: number): boolean {
  return behavior === "smooth" && !jumpReachedTop(offset);
}

/**
 * Next hold flag. `settled` means scroll events paused, so the jump finished
 * above the top (the reader let go) and the normal threshold can hide the pill.
 */
export function nextJumpHold(holding: boolean, offset: number, settled: boolean): boolean {
  if (!holding) return false;
  if (settled || jumpReachedTop(offset)) return false;
  return true;
}

/**
 * Visibility for one sample. A hold keeps the control mounted through the jump.
 * Hiding it early, while it is still focused, moves focus into the header and
 * the browser stops the scroll so that control stays on screen.
 */
export function showN2dJumpDuring(offset: number, viewport: number, holding: boolean): boolean {
  if (holding && !jumpReachedTop(offset)) return true;
  return showN2dJump(offset, viewport);
}

/** How long scroll events may pause before a smooth jump counts as finished. */
export const JUMP_HOLD_SETTLE_MS = 200;
