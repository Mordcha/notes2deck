// Multi-file upload rules for Full docs. A quote only checks the batch. It does not
// charge pages, rate limit, or the daily spend cap. Each deck is billed later by /api/ticket kind "gen".
import { countableNotes } from "./embedded-images";
import { estimateCostUsd } from "./limits";
import { TIERS, pagesFor } from "./plans";

export const MAX_BATCH_FILES = 5;
export type BatchMode = "combined" | "each";

export function rejectExtraFiles(have: number, adding: number): string | null {
  if (!Number.isInteger(have) || !Number.isInteger(adding) || adding < 1 || have < 0) {
    return "Choose a PDF, .txt, or .md file.";
  }
  if (have + adding > MAX_BATCH_FILES) return `You can upload up to ${MAX_BATCH_FILES} files at a time.`;
  return null;
}

export function isBatchDocument(name: string, type = ""): boolean {
  if (/\.(pdf|txt|md|markdown)$/i.test(name)) return true;
  if (type.startsWith("text/")) return true;
  return false;
}

export function sourceHeader(name: string): string {
  const clean = name.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim() || "untitled";
  return `# Source: ${clean}`;
}

export function combineBatchText(files: { name: string; text: string }[]): string {
  return files.map((f) => `${sourceHeader(f.name)}\n\n${f.text.trim()}`).join("\n\n");
}

export function combinedDeckError(files: { name: string; text: string }[], maxChars: number = TIERS.docs.maxChars): string | null {
  if (countableNotes(combineBatchText(files)).length > maxChars) {
    return `These files together are over ${maxChars.toLocaleString()} characters, the limit for one deck. Choose One deck per file.`;
  }
  return null;
}

export function perFileBill(files: { text: string }[]): { chars: number; pages: number }[] {
  return files.map((f) => {
    const chars = countableNotes(f.text).length;
    return { chars, pages: pagesFor(chars) };
  });
}

export function perFileTotalPages(files: { text: string }[]): number {
  return perFileBill(files).reduce((sum, row) => sum + row.pages, 0);
}

export function batchBillPages(files: { name: string; text: string }[], mode: BatchMode): number {
  switch (mode) {
    case "each":
      return perFileTotalPages(files);
    case "combined":
      return pagesFor(countableNotes(combineBatchText(files)).length);
    default: {
      const unreachable: never = mode;
      return unreachable;
    }
  }
}

export function pagesLabel(n: number): string {
  return `${n.toLocaleString()} page${n === 1 ? "" : "s"}`;
}

export function insufficientPagesError(pages: number, left: number): string | null {
  if (pages > left) {
    return `This batch will use ${pagesLabel(pages)} and you have ${pagesLabel(left)} left this period. Remove a file or add a page pack on your account page.`;
  }
  return null;
}

export type BatchQuoteInput = {
  lengths: number[];
  pagesLeft: number;
  perHourLeft: number;
  perDayLeft: number;
  spendUsedUsd: number;
  spendCapUsd: number;
  maxChars?: number;
  maxFiles?: number;
};

export type BatchQuote =
  | { ok: true; pages: number; perFile: number[]; costUsd: number }
  | { ok: false; error: string; status: 400 | 402 | 413 | 429 | 503 };

export function quoteBatch(input: BatchQuoteInput): BatchQuote {
  const maxChars = input.maxChars ?? TIERS.docs.maxChars;
  const maxFiles = input.maxFiles ?? MAX_BATCH_FILES;
  const lengths = Array.isArray(input.lengths) ? input.lengths : [];
  if (lengths.length < 1 || lengths.length > maxFiles) {
    return {
      ok: false,
      error: lengths.length > maxFiles ? `You can upload up to ${maxFiles} files at a time.` : "Choose a PDF, .txt, or .md file.",
      status: 400,
    };
  }
  if (lengths.some((n) => !Number.isInteger(n) || n < 40)) {
    return { ok: false, error: "Paste at least a few sentences of notes.", status: 400 };
  }
  for (const n of lengths) {
    if (n > maxChars) {
      return { ok: false, error: `A file is over ${maxChars.toLocaleString()} characters, the limit for one deck.`, status: 413 };
    }
  }
  const perFile = lengths.map((n) => pagesFor(n));
  const pages = perFile.reduce((sum, n) => sum + n, 0);
  const short = insufficientPagesError(pages, input.pagesLeft);
  if (short) return { ok: false, error: short, status: 402 };
  if (lengths.length > input.perHourLeft || lengths.length > input.perDayLeft) {
    return { ok: false, error: "Rate limit reached. Try again in a bit.", status: 429 };
  }
  const costUsd = lengths.reduce((sum, n) => sum + estimateCostUsd(n), 0);
  if (input.spendUsedUsd + costUsd > input.spendCapUsd) {
    return { ok: false, error: "We're at today's capacity. Please try again tomorrow.", status: 503 };
  }
  return { ok: true, pages, perFile, costUsd };
}

export function apkgDownloadName(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || "deck";
  const stem = base.replace(/\.(pdf|txt|md|markdown)$/i, "").trim() || "deck";
  const safe = stem.replace(/[\\/:*?"<>|]+/g, "").trim() || "deck";
  return `${safe}.apkg`;
}

export function formatFileSize(bytes: number): string {
  if (!(bytes >= 0)) return "0 B";
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 100) / 10} KB`;
  return `${Math.round(bytes / 100_000) / 10} MB`;
}
