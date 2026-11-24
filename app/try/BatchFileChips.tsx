"use client";
// Chip list for a multi-file batch only. A single uploaded file keeps the existing notes-box path
// so this list can be reconciled later with a separate one-file chip.
// `React` stays in scope so the unit suite can render this file with the classic JSX transform.
import React from "react";
import { formatFileSize, pagesLabel } from "@/lib/batch-upload";

export type BatchChipFile = {
  id: string;
  name: string;
  size: number;
  pages: number;
  pdfPages?: number;
};

export function BatchFileChips({ files, onRemove, disabled = false }: {
  files: BatchChipFile[];
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  return <ul className="batch-files" aria-label="Selected files">
    {files.map((file) => <li key={file.id} className="batch-file">
      <span className="batch-file-name">{file.name}</span>
      <span className="small">{formatFileSize(file.size)} · {pagesLabel(file.pages)}
        {file.pdfPages && file.pdfPages > 0 ? <> · {file.pdfPages} PDF page{file.pdfPages === 1 ? "" : "s"}</> : null}
      </span>
      <button type="button" className="link" disabled={disabled} aria-label={`Remove ${file.name}`} onClick={() => onRemove(file.id)}>Remove</button>
    </li>)}
  </ul>;
}
