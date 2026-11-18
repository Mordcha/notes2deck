// Which uncovered fact lines to show under the coverage line on /try.
// The engine decides the reason. This only hides the list at full coverage.

export type UncoveredLine = { text: string; reason: string };

export function parseUncovered(rows: unknown): UncoveredLine[] {
  if (!Array.isArray(rows)) return [];
  const out: UncoveredLine[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const text = "text" in row && typeof row.text === "string" ? row.text.trim() : "";
    const reason = "reason" in row && typeof row.reason === "string" ? row.reason.trim() : "";
    if (!text || !reason) continue;
    out.push({ text: text.slice(0, 300), reason: reason.slice(0, 80) });
  }
  return out;
}

/** Hidden at 100% coverage, and when the engine reported no gap. */
export function visibleUncovered(coverage: number | null, lines: UncoveredLine[]): UncoveredLine[] | null {
  if (coverage == null || coverage >= 100 || lines.length === 0) return null;
  return lines;
}

export function uncoveredHeading(count: number): string {
  return `Lines without a card (${count})`;
}
