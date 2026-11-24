"use client";
// `React` stays in scope so the unit suite can render this file with the classic JSX transform.
import React, { useLayoutEffect, useRef, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { IMAGE_BYTES_MESSAGE, IMAGE_LINK_MARK, IMAGE_LINK_NOTICE } from "@/lib/embedded-images";
import { composePastedNotes, embeddedImagePattern, isEmbeddedImage, separateImages, spliceNotes } from "@/lib/paste-images";

const PLACEHOLDER = "Paste your notes here…";

function imgText(el: HTMLImageElement): string {
  const src = el.getAttribute("src") || "";
  return isEmbeddedImage(src) ? src : "";
}

// The image's trailing newline lives on the <img>, not in a text node, so typing
// beside a picture cannot extend its base64.
export function readNotes(root: HTMLElement): string {
  let out = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { out += node.textContent || ""; return; }
    if (!(node instanceof HTMLElement)) return;
    if (node.dataset.n2dLink === "1") { out += `${IMAGE_LINK_MARK}\n`; return; }
    if (node instanceof HTMLImageElement) {
      const src = imgText(node);
      if (src) out += `${src}\n`;
      return;
    }
    if (node.tagName === "BR") { out += "\n"; return; }
    const block = /^(DIV|P|LI|H[1-6]|TR|BLOCKQUOTE|FIGURE)$/.test(node.tagName);
    if (block && out && !out.endsWith("\n")) out += "\n";
    for (const child of node.childNodes) walk(child);
    if (block && out && !out.endsWith("\n")) out += "\n";
  };
  for (const child of root.childNodes) walk(child);
  return out;
}

function linkNotice(root: HTMLElement): HTMLElement {
  const span = document.createElement("span");
  span.className = "notes-link";
  span.contentEditable = "false";
  span.dataset.n2dLink = "1";
  span.append(document.createTextNode(IMAGE_LINK_NOTICE + " "));
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Remove";
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    span.remove();
    root.dispatchEvent(new Event("input", { bubbles: true }));
  });
  span.append(btn);
  return span;
}

function noteTokens() {
  return new RegExp(`${embeddedImagePattern().source}|${IMAGE_LINK_MARK}`, "gi");
}

function fillNotes(root: HTMLElement, value: string) {
  root.replaceChildren();
  let last = 0;
  for (const m of value.matchAll(noteTokens())) {
    const at = m.index ?? 0;
    if (at > last) root.append(document.createTextNode(value.slice(last, at)));
    if (m[0] === IMAGE_LINK_MARK) root.append(linkNotice(root));
    else {
      const img = document.createElement("img");
      img.alt = "";
      img.src = m[0];
      root.append(img);
    }
    last = at + m[0].length;
    if (value[last] === "\n") last += 1;
  }
  if (last < value.length) root.append(document.createTextNode(value.slice(last)));
  const tail = root.lastChild;
  if (tail instanceof HTMLImageElement || (tail instanceof HTMLElement && tail.dataset.n2dLink === "1")) root.append(document.createTextNode(""));
}

function offsetAt(root: HTMLElement, container: Node, offset: number): number {
  const pre = document.createRange();
  try {
    pre.selectNodeContents(root);
    pre.setEnd(container, offset);
  } catch {
    return readNotes(root).length;
  }
  const holder = document.createElement("div");
  holder.appendChild(pre.cloneContents());
  return readNotes(holder).length;
}

function selectionOffsets(root: HTMLElement): [number, number] {
  const all = readNotes(root).length;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return [all, all];
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return [all, all];
  const start = offsetAt(root, range.startContainer, range.startOffset);
  const end = offsetAt(root, range.endContainer, range.endOffset);
  return start <= end ? [start, end] : [end, start];
}

function setCaret(root: HTMLElement, offset: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  let left = Math.max(0, offset);
  const place = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = node.textContent?.length ?? 0;
      if (left <= len) { range.setStart(node, left); range.collapse(true); return true; }
      left -= len;
      return false;
    }
    if (node instanceof HTMLElement && node.dataset.n2dLink === "1") {
      const total = IMAGE_LINK_MARK.length + 1;
      if (left <= total) {
        if (left <= 0) range.setStartBefore(node);
        else range.setStartAfter(node);
        range.collapse(true);
        return true;
      }
      left -= total;
      return false;
    }
    if (node instanceof HTMLImageElement) {
      const len = imgText(node).length;
      if (!len) return false;
      const total = len + 1;
      if (left <= total) {
        if (left <= 0) range.setStartBefore(node);
        else range.setStartAfter(node);
        range.collapse(true);
        return true;
      }
      left -= total;
      return false;
    }
    if (node instanceof HTMLBRElement) {
      if (left <= 0) { range.setStartBefore(node); range.collapse(true); return true; }
      left -= 1;
      return false;
    }
    if (node instanceof HTMLElement) {
      for (const child of [...node.childNodes]) if (place(child)) return true;
    }
    return false;
  };
  if (!place(root)) { range.selectNodeContents(root); range.collapse(false); }
  sel.removeAllRanges();
  sel.addRange(range);
}

function hasForeignFile(dt: DataTransfer): boolean {
  const files: File[] = [];
  const items = dt.items;
  if (items) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (!files.length && dt.files) for (const file of dt.files) files.push(file);
  return files.some((file) => !file.type.startsWith("image/"));
}

function fileBlobs(dt: DataTransfer): File[] {
  const out: File[] = [];
  const items = dt.items;
  if (items) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) out.push(file);
      }
    }
  }
  if (!out.length && dt.files) {
    for (const file of dt.files) if (file.type.startsWith("image/")) out.push(file);
  }
  return out;
}

export default function NotesBox({ value, maxLength, disabled, onChange, onForeignFile }: {
  value: string;
  maxLength: number;
  disabled: boolean;
  onChange: (next: string, imageError?: string) => void;
  onForeignFile?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const writing = useRef(false);
  const gen = useRef(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || writing.current) return;
    if (readNotes(el) === value) return;
    fillNotes(el, value);
  }, [value]);

  function publish(next: string, imageError?: string) {
    const normalized = next.trim() ? separateImages(next) : "";
    if (normalized === valueRef.current && !imageError) return;
    onChangeRef.current(normalized, imageError);
  }

  function apply(current: string, insert: string, start: number, end: number, oversized: boolean) {
    const el = ref.current;
    if (!el) return;
    const spliced = spliceNotes(current, start, end, insert, maxLength);
    const caret = start + (spliced.text.length - (current.length - (end - start)));
    writing.current = true;
    fillNotes(el, spliced.text);
    el.focus();
    setCaret(el, Math.max(0, caret));
    writing.current = false;
    publish(readNotes(el), oversized || spliced.trimmed ? IMAGE_BYTES_MESSAGE : undefined);
  }

  function takeClipboard(dt: DataTransfer) {
    const el = ref.current;
    if (!el || disabled) return;
    const token = ++gen.current;
    const html = dt.getData("text/html");
    const plain = dt.getData("text/plain");
    const rtf = dt.getData("text/rtf");
    const blobs = fileBlobs(dt);
    const [start, end] = selectionOffsets(el);
    const current = readNotes(el);
    void (async () => {
      const files = await Promise.all(blobs.map(async (file) => ({ data: new Uint8Array(await file.arrayBuffer()) })));
      if (token !== gen.current) return;
      const built = await composePastedNotes({ html, plain, rtf, files, siteOrigin: window.location.origin });
      if (token !== gen.current || !ref.current) return;
      const insert = built?.text ?? plain.replace(/\r\n?/g, "\n");
      if (!insert) {
        if (built?.oversized) onChangeRef.current(valueRef.current, IMAGE_BYTES_MESSAGE);
        return;
      }
      // Keep text typed after the caret while a remote image was loading.
      const latest = readNotes(ref.current);
      const prefixOk = latest.slice(0, start) === current.slice(0, start);
      const middleOk = latest.slice(start, start + (end - start)) === current.slice(start, end);
      apply(prefixOk && middleOk ? latest : current, insert, start, end, Boolean(built?.oversized));
    })();
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const dt = e.clipboardData;
    const text = dt.getData("text/plain") || dt.getData("text/html");
    if (onForeignFile && hasForeignFile(dt) && !text) {
      onForeignFile();
      return;
    }
    takeClipboard(dt);
  }

  function pointOffset(el: HTMLElement, x: number, y: number): number | null {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const doc = document as Document & {
      caretRangeFromPoint?: (cx: number, cy: number) => Range | null;
      caretPositionFromPoint?: (cx: number, cy: number) => { offsetNode: Node; offset: number } | null;
    };
    try {
      const range = doc.caretRangeFromPoint?.(x, y);
      if (range && el.contains(range.startContainer)) return offsetAt(el, range.startContainer, range.startOffset);
      const pos = doc.caretPositionFromPoint?.(x, y);
      if (pos && el.contains(pos.offsetNode)) return offsetAt(el, pos.offsetNode, pos.offset);
    } catch { /* a synthetic drop can hand the caret API a bad point */ }
    return null;
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const el = ref.current;
    if (!el || disabled) return;
    if (onForeignFile && hasForeignFile(e.dataTransfer)) {
      onForeignFile();
      return;
    }
    const blobs = fileBlobs(e.dataTransfer).filter((file) => !file.type || /^image\/(png|jpe?g|gif|webp)$/i.test(file.type));
    if (!blobs.length) return;
    const token = ++gen.current;
    const at = pointOffset(el, e.clientX, e.clientY) ?? selectionOffsets(el)[0];
    const current = readNotes(el);
    void (async () => {
      const files = await Promise.all(blobs.map(async (file) => ({ data: new Uint8Array(await file.arrayBuffer()) })));
      if (token !== gen.current || !ref.current) return;
      // Files only. A drop never fetches an address that came along in text/html.
      const built = await composePastedNotes({ files });
      if (!built?.text) {
        if (built?.oversized) onChangeRef.current(valueRef.current, IMAGE_BYTES_MESSAGE);
        return;
      }
      apply(current, built.text, at, at, built.oversized);
    })();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && ["b", "i", "u"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      return;
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode("\n");
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    publish(readNotes(el));
  }

  function onInput() {
    if (writing.current) return;
    const el = ref.current;
    if (!el) return;
    let next = readNotes(el);
    if (next.length > maxLength) {
      writing.current = true;
      fillNotes(el, valueRef.current);
      setCaret(el, valueRef.current.length);
      writing.current = false;
      return;
    }
    if (!next.trim()) {
      next = "";
      if (el.childNodes.length) {
        writing.current = true;
        fillNotes(el, "");
        writing.current = false;
      }
    }
    publish(next);
  }

  return <div
    ref={ref}
    className={value.trim() ? "notes" : "notes is-empty"}
    role="textbox"
    aria-multiline="true"
    aria-label="Your notes"
    aria-placeholder={PLACEHOLDER}
    aria-disabled={disabled || undefined}
    data-placeholder={PLACEHOLDER}
    contentEditable={disabled ? "false" : "true"}
    spellCheck
    suppressContentEditableWarning
    onPaste={onPaste}
    onDrop={onDrop}
    onDragOver={(e) => e.preventDefault()}
    onKeyDown={onKeyDown}
    onInput={onInput}
  />;
}
