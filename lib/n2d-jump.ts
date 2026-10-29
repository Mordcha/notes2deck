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
