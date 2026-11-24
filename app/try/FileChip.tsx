"use client";

// `React` stays in scope so the unit suite can render this file with the classic JSX transform.
import React from "react";

export type SourceFile = {
  name: string;
  bytes?: number;
  pages?: number;
};

export type SourceDraft = {
  text: string;
  file: SourceFile | null;
  showText: boolean;
};

export function formatFileSize(bytes: number): string {
  const n = Math.max(0, Math.round(bytes));
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${scaled(n / 1000)} KB`;
  if (n < 1_000_000_000) return `${scaled(n / 1_000_000)} MB`;
  return `${scaled(n / 1_000_000_000)} GB`;
}

function scaled(n: number): string {
  const tenths = Math.round(n * 10) / 10;
  return Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1);
}

export function pdfPages(n: unknown): number | undefined {
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
}

export function attachSource(file: SourceFile, text: string): SourceDraft {
  return { text, file, showText: false };
}

export function editSourceText(draft: SourceDraft, text: string): SourceDraft {
  return { ...draft, text };
}

export function pasteSource(text: string): SourceDraft {
  return { text, file: null, showText: false };
}

export function removeSource(): SourceDraft {
  return { text: "", file: null, showText: false };
}

export function toggleSourceText(draft: SourceDraft): SourceDraft {
  if (!draft.file) return draft;
  return { ...draft, showText: !draft.showText };
}

export function sourceNotesHidden(draft: SourceDraft): boolean {
  return draft.file != null && !draft.showText;
}

function pageLabel(pages: number): string {
  return `${pages} ${pages === 1 ? "page" : "pages"}`;
}

export function FileChip({ name, bytes, pages, onRemove, disabled }: {
  name: string;
  bytes?: number;
  pages?: number;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const knownPages = pdfPages(pages);
  return <span className="file-chip">
    <span className="file-chip-name">{name}</span>
    {bytes != null && <span className="file-chip-meta">{formatFileSize(bytes)}</span>}
    {knownPages != null && <span className="file-chip-meta">{pageLabel(knownPages)}</span>}
    <button type="button" className="file-chip-x" aria-label={`Remove ${name}`} disabled={disabled} onClick={onRemove}>×</button>
  </span>;
}
