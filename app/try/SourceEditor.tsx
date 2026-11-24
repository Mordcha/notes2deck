"use client";

import React from "react";
import NotesBox from "./NotesBox";
import { FileChip, sourceNotesHidden, type SourceDraft } from "./FileChip";

export default function SourceEditor({ draft, maxLength, disabled, onToggle, onRemove, onForeignFile, onChange }: {
  draft: SourceDraft;
  maxLength: number;
  disabled: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onForeignFile?: () => void;
  onChange: (next: string, imageError?: string) => void;
}) {
  const file = draft.file;
  return <>
    {file && <div className="file-sources">
      <FileChip name={file.name} bytes={file.bytes} pages={file.pages} disabled={disabled} onRemove={onRemove} />
      <button type="button" className="link" aria-expanded={draft.showText} disabled={disabled} onClick={onToggle}>{draft.showText ? "Hide text" : "Show text"}</button>
    </div>}
    {!sourceNotesHidden(draft) && <NotesBox value={draft.text} maxLength={maxLength} disabled={disabled} onForeignFile={onForeignFile} onChange={onChange} />}
  </>;
}
