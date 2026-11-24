"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { plainFocus } from "@/lib/text";
import { countableNotes, extractFigures, guardImages, isImageLimitMessage } from "@/lib/embedded-images";
import SourceEditor from "./SourceEditor";
import { FileChip, attachSource, editSourceText, pasteSource, pdfPages, removeSource, toggleSourceText, type SourceDraft } from "./FileChip";
import { FIGURE_CAP, MAX_IMAGE_UPLOAD_BYTES, localFigureSrcs, safeImageSrc } from "@/lib/card-image";
import { IMAGE_HELP } from "@/lib/image-help";
import { parseCardTable } from "@/lib/card-table";
import { pagesFor, planLine, TIERS, LEGACY_UPLOAD_BYTES, UPLOAD_LIMIT_BYTES, UPLOAD_LIMIT_MB, dollarsOf, DAY_PASS_DECKS, DOCS_PAGES_PER_MONTH } from "@/lib/plans";
import { uploadUpsell } from "@/lib/upload-access";
import { apkgDownloadName, batchBillPages, combineBatchText, combinedDeckError, insufficientPagesError, isBatchDocument, perFileTotalPages, rejectExtraFiles, type BatchMode } from "@/lib/batch-upload";
import { LegalLinks } from "../legal";
import { PASS_REFUNDED_CODE, PASS_REFUNDED_MESSAGE, passRefundedSignInPath } from "@/lib/pass-refunded";
import { createTurnstileTokens, freshTurnstileToken } from "@/lib/turnstile-token";
import { parseUncovered, uncoveredHeading, visibleUncovered, type UncoveredLine } from "@/lib/uncovered-lines";
import { TURNSTILE_LOAD_FAILURE, createTurnstileErrorRetry, handleTurnstileError, recoverTurnstileWidget, releaseTurnstileHost, renderTurnstileHost, turnstileHostTaken } from "@/lib/turnstile-widget";

type Card = { type: "cloze" | "qa"; text?: string; front?: string; back?: string; source: string; table?: string; image?: string; image_src?: string };
type Figure = { id: string; page: number; near: string; mime: string; data_base64: string; reduced?: boolean };
type Result = { cards: Card[]; finalCards: number; notes?: number; coverage: number | null; url: string; filename: string; duplicates?: number; imageNote?: string; uncovered?: UncoveredLine[]; label?: string };
type StagedFile = { id: string; name: string; size: number; text: string; pdfPages: number | null; figures: Figure[] };
type Tier = "free" | "paste" | "docs";
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, o: object) => string;
      reset: (id?: string) => void;
      remove?: (id: string) => void;
    };
  }
}

const EXAMPLE = `Cell membrane notes
- fluid mosaic model proposed by Singer and Nicolson in 1972
- selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily
- ions + large polar molecules (glucose) can't cross w/o help
- aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)
- Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP`;
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const UPGRADE_KEY = "n2d-try-upgrade";

function upgradeAlreadyShown() {
  try { return sessionStorage.getItem(UPGRADE_KEY) === "1"; }
  catch { return false; }
}
function markUpgradeShown() {
  try { sessionStorage.setItem(UPGRADE_KEY, "1"); } catch { /* a private window still shows the panel once */ }
}

function PlanButton({ plan, className, children }: { plan: string; className: string; children: ReactNode }) {
  return <form action="/api/checkout" method="post">
    <input type="hidden" name="plan" value={plan} />
    <button className={className} type="submit">{children}</button>
  </form>;
}

function UpgradePanel({ kind, onHide }: { kind: "ready" | "cap"; onHide: () => void }) {
  const free = TIERS.free.maxChars.toLocaleString();
  const paste = TIERS.paste.maxChars.toLocaleString();
  const day = dollarsOf("paste_day");
  const monthly = dollarsOf("paste_month");
  const docs = dollarsOf("docs_month");
  const pages = TIERS.docs.maxPdfPages;
  return <aside className="notice upgrade" aria-label="Upgrade">
    {kind === "ready" ? <>
      <div className="upgrade-full">
        <p><b>Your deck is ready. Want the whole lecture?</b></p>
        <p>The free demo stops at {free} characters. Paste takes up to {paste} characters a deck. Full docs adds PDF, .txt, .md and public Notion pages, up to {pages} pages a deck.</p>
      </div>
      <p className="upgrade-note"><b>Liked it?</b> Do the whole lecture: <PlanButton plan="paste_day" className="link">{day} day pass</PlanButton> or <PlanButton plan="docs_month" className="link">Full docs {docs}/month</PlanButton> (PDF upload).{" "}
        <button className="link" type="button" onClick={onHide}>Not now</button></p>
      <div className="upgrade-note"><LegalLinks /></div>
    </> : <>
      <p><b>That was only the first {free} characters.</b></p>
      <p>A {day} day pass covers up to {paste} characters a deck for 24 hours ({DAY_PASS_DECKS} decks). Have it as a PDF or slides? Full docs takes PDFs up to {UPLOAD_LIMIT_MB} MB and {pages} pages.</p>
    </>}
    <div className={kind === "ready" ? "upgrade-full" : undefined}>
      <div className="row">
        <PlanButton plan="paste_day" className="btn">{day} day pass</PlanButton>
        <PlanButton plan="docs_month" className="btn ghost">Full docs {docs}/month</PlanButton>
      </div>
      <p className="small">{day} day pass: 24 hours, {DAY_PASS_DECKS} decks. Full docs: {DOCS_PAGES_PER_MONTH} pages a month, PDF upload.</p>
      <p className="small">{kind === "ready" && <>or <PlanButton plan="paste_month" className="link">Paste monthly, {monthly}/month</PlanButton>{" · "}</>}
        <button className="link" type="button" onClick={onHide}>Not now</button>
        {" · "}<a href="/#pricing">Pricing</a></p>
      <p className="small">Cancel anytime from your account.</p>
      <LegalLinks />
    </div>
  </aside>;
}

function UncoveredList({ coverage, lines }: { coverage: number | null; lines?: UncoveredLine[] }) {
  const shown = visibleUncovered(coverage, lines || []);
  if (!shown) return null;
  return <details>
    <summary>{uncoveredHeading(shown.length)}</summary>
    <ul>{shown.map((row, i) => <li key={i}>{row.text} <span className="small">{row.reason}</span></li>)}</ul>
  </details>;
}
function CardTable({ html }: { html: string }) {
  const table = parseCardTable(html);
  if (!table) return null;
  return <table><thead><tr>{table.headers.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
    <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody></table>;
}
function cloze(t: string) {
  // Show each deletion as a blank, so one sentence with three facts does not look like the raw sentence three times.
  return t.split(/(\{\{c\d+::.*?\}\})/).map((p, i) => p.startsWith("{{")
    ? <mark key={i}>[{p.replace(/^\{\{c\d+::/, "").replace(/(::[^}]*)?\}\}$/, "")}]</mark> : p);
}
async function post<T>(url: string, body: unknown, tries = 1): Promise<T> {
  for (let a = 1; ; a++) {
    let r: Response;
    try { r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
    catch { if (a < tries) continue; throw new Error("Network error. Check your connection and try again."); }
    const j = await r.json().catch(() => ({ error: r.status === 504 ? "The server took too long. Try a shorter text." : "Unexpected server response.", code: "" }));
    if (r.ok) return j as T;
    if (j.code === PASS_REFUNDED_CODE) {
      window.location.assign(passRefundedSignInPath("/try"));
      throw new Error(PASS_REFUNDED_MESSAGE);
    }
    if (r.status >= 500 && r.status !== 503 && a < tries) continue;
    throw new Error(j.error || `Request failed (${r.status})`);
  }
}
// Generate tickets are single-use. A 500 must not be retried with the same ticket (that 403 hides the real error).
// The user clicks again, which fetches a new ticket. A server-signed release gives the free demo charge back.
async function generate<T>(body: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("Network error. Check your connection and try again."); }
  const j = await r.json().catch(() => ({} as { error?: string; release?: string }));
  if (r.ok) return j as T;
  if (r.status >= 500) {
    if (j.release) { try { await post("/api/ticket", { kind: "release", release: j.release }); } catch { /* a lost refund keeps the charge */ } }
    throw new Error("Generation failed. Please try again.");
  }
  throw new Error(j.error || `Request failed (${r.status})`);
}
const toBlobUrl = (b64: string) => URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "application/octet-stream" }));
async function sha256Hex(buf: ArrayBuffer) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64(buf: ArrayBuffer) { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }

export default function TryForm({ maxChars: MAX = 1500, tier = "free", pagesRemaining = 0, promptsV1 = false }: { maxChars?: number; tier?: Tier; pagesRemaining?: number; promptsV1?: boolean }) {
  const [draft, setDraft] = useState<SourceDraft>({ text: "", file: null, showText: false });
  const text = draft.text;
  const docName = draft.file?.name ?? "";
  const [focus, setFocus] = useState("");
  const [type, setType] = useState("cloze");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [err, setErr] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [notionUrl, setNotionUrl] = useState("");
  const [figures, setFigures] = useState<Figure[]>([]);
  const [upgrade, setUpgrade] = useState<"ready" | "cap" | null>(null);
  const [tsDown, setTsDown] = useState(false);
  const [left, setLeft] = useState(pagesRemaining);
  const [batch, setBatch] = useState<StagedFile[]>([]);
  const [batchMode, setBatchMode] = useState<BatchMode>("combined");
  const [decks, setDecks] = useState<Result[]>([]);
  const notePages = (n: unknown) => { if (typeof n === "number" && Number.isInteger(n) && n >= 0) setLeft(n); };
  const tsBox = useRef<HTMLDivElement>(null); const tsId = useRef<string>(""); const tokens = useRef(createTurnstileTokens());
  const fileSeq = useRef(0);
  const picking = useRef(false);

  useEffect(() => {
    if (!SITE_KEY || tier !== "free") return;
    let cancelled = false;
    let gaveUp = false;
    const retry = createTurnstileErrorRetry();
    const giveUp = () => {
      if (cancelled || gaveUp) return;
      gaveUp = true;
      const box = tsBox.current;
      if (box) releaseTurnstileHost(box, (id) => window.turnstile?.remove?.(id));
      tsId.current = "";
      tokens.current.fail();
      setTsDown(true);
    };
    const opts = {
      sitekey: SITE_KEY,
      // One reset is ours. The widget's own auto retry would keep the failed checkbox on screen.
      retry: "never",
      callback: (token: string) => {
        if (cancelled) return;
        retry.onSuccess();
        setTsDown(false);
        tokens.current.set(token);
      },
      "expired-callback": () => { if (!cancelled) tokens.current.clear(); },
      // Returning true tells Turnstile we handled the error, so it does not paint "Verification failed".
      "error-callback": () => cancelled ? true : handleTurnstileError(retry, () => {
        const box = tsBox.current;
        const api = window.turnstile;
        if (!box || !api) throw new Error("turnstile");
        tsId.current = recoverTurnstileWidget(box, api, () => api.render(box, opts));
      }, giveUp),
    };
    const render = () => {
      const box = tsBox.current;
      const api = window.turnstile;
      if (cancelled || !box?.isConnected || !api) return;
      const place = () => {
        const id = renderTurnstileHost(box, () => api.render(box, opts));
        if (id) tsId.current = id;
        return id;
      };
      try {
        if (place()) return;
        // The script already drew a widget on this node. render() again would be rejected.
        if (turnstileHostTaken(box)) return;
        releaseTurnstileHost(box, (id) => api.remove?.(id));
        if (place()) return;
      } catch {
        // A claimed node can throw. Clear it and render once. Do not loop.
        try {
          releaseTurnstileHost(box, (id) => api.remove?.(id));
          if (place()) return;
        } catch { /* the retry did not start */ }
      }
      giveUp();
    };
    // The Turnstile ready helper throws when api.js is loaded with async or defer. Render from the script's load event instead.
    const src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    let script = document.querySelector<HTMLScriptElement>(`script[src^="${src}"]`);
    if (window.turnstile) render();
    else {
      if (!script) {
        script = document.createElement("script");
        script.src = `${src}?render=explicit`;
        script.async = true;
        // Listen before append. A cached script can fire load during appendChild.
        script.addEventListener("load", render);
        document.head.appendChild(script);
      } else script.addEventListener("load", render);
      // A cached script can finish between the check above and the listener.
      if (window.turnstile) render();
    }
    return () => {
      cancelled = true;
      script?.removeEventListener("load", render);
      const box = tsBox.current;
      if (box) releaseTurnstileHost(box, (id) => window.turnstile?.remove?.(id));
      tsId.current = "";
      tokens.current.clear();
      tokens.current.arm();
    };
  }, [tier]);

  useEffect(() => {
    if (tier === "docs") return;
    const block = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt || ![...dt.types].includes("Files")) return;
      e.preventDefault();
      if (e.type !== "drop") return;
      if ([...dt.files].some((file) => !file.type.startsWith("image/"))) setErr(uploadUpsell(tier));
    };
    document.addEventListener("dragover", block);
    document.addEventListener("drop", block);
    return () => {
      document.removeEventListener("dragover", block);
      document.removeEventListener("drop", block);
    };
  }, [tier]);

  function resetTurnstile() {
    if (window.turnstile && tsId.current) window.turnstile.reset(tsId.current);
  }

  function noteUpgrade(notesLen: number) {
    if (tier !== "free" || upgradeAlreadyShown()) { setUpgrade(null); return; }
    markUpgradeShown();
    setUpgrade(notesLen >= MAX ? "cap" : "ready");
  }

  async function runDeck(notes: string, name: string, figs: { mime: string; data_base64: string; near?: string; id?: string; page?: number; reduced?: boolean }[]): Promise<Result> {
    const blocked = guardImages(figs);
    if (!blocked.ok) throw new Error(blocked.error);
    setProgress(null);
    setStatus(SITE_KEY && tier === "free" ? "Checking you're a person…" : "Checking your plan…");
    try {
      const body = { text: notes, card_type: type, focus: plainFocus(focus), ...(figs.length ? { figures: figs } : {}) };
      type T = { mode: "deck"; ticket: string; job?: string } | { mode: "chunked"; job: string; chunks: { text: string; ticket: string }[]; assembleTicket: string };
      // The widget callback is async. Posting before it fires sends "" and the server asks for a bot check; the next click then works.
      let turnstile = "";
      if (SITE_KEY && tier === "free") turnstile = await freshTurnstileToken(tokens.current, resetTurnstile);
      setStatus("Checking your plan…");
      let t: T & { pagesLeft?: number };
      try {
        t = await post<T & { pagesLeft?: number }>("/api/ticket", { kind: "gen", ...body, turnstile }, 1);
      } finally {
        // Siteverify burns the token whether the ticket is issued or refused. Reset so the next click gets a new one.
        if (turnstile) resetTurnstile();
      }
      notePages(t.pagesLeft);
      if (t.mode === "deck") {
        setStatus("Writing your cards… (usually under a minute)");
        const j = await generate<{ cards: Card[]; summary: { final_cards: number; note_count?: number; coverage_pct: number; uncovered_lines?: unknown }; apkg_base64: string; filename: string; pagesLeft?: number; image_note?: string }>({ ...body, doc_name: name, mode: "deck", ticket: t.ticket });
        notePages(j.pagesLeft);
        const srcs = await localFigureSrcs(notes, figs);
        const cards = j.cards.map((c) => {
          const image_src = c.image ? srcs.get(c.image) : undefined;
          return image_src ? { ...c, image_src } : c;
        });
        void ackJob(t.job);
        return { cards, finalCards: j.summary.final_cards, notes: j.summary.note_count, coverage: j.summary.coverage_pct, url: toBlobUrl(j.apkg_base64), filename: j.filename, imageNote: j.image_note || "", uncovered: parseUncovered(j.summary.uncovered_lines) };
      } else {
        const n = t.chunks.length; const all: Card[][] = new Array(n); let done = 0; let cov = 0; let factN = 0; let factHit = 0; let sawFacts = false; const uncovered: UncoveredLine[] = [];
        setProgress([0, n]); setStatus(`Long document: processing ${n} sections…`);
        let next = 0;
        const worker = async () => {
          while (next < n) {
            const i = next++;
            const j = await generate<{ cards: Card[]; summary: { coverage_pct: number; fact_lines?: number; fact_lines_covered?: number; uncovered_lines?: unknown }; pagesLeft?: number }>({ text: t.chunks[i].text, card_type: type, focus: body.focus, mode: "cards", ticket: t.chunks[i].ticket });
            notePages(j.pagesLeft);
            all[i] = j.cards;
            uncovered.push(...parseUncovered(j.summary.uncovered_lines));
            if (typeof j.summary.fact_lines === "number" && typeof j.summary.fact_lines_covered === "number") {
              sawFacts = true; factN += j.summary.fact_lines; factHit += j.summary.fact_lines_covered;
            } else cov += (j.summary.coverage_pct || 0) * t.chunks[i].text.length;
            setProgress([++done, n]);
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        setStatus("Merging sections and removing duplicates…");
        const merged = all.flat();
        const a = await generate<{ apkg_base64: string; filename: string; final_cards: number; note_count?: number; duplicates_removed: number; pagesLeft?: number; image_note?: string }>({ mode: "assemble", job: t.job, cards: merged, doc_name: name, ticket: t.assembleTicket, ...(figs.length ? { figures: figs } : {}) });
        notePages(a.pagesLeft);
        const totalLen = t.chunks.reduce((s, c) => s + c.text.length, 0);
        const coverage = sawFacts ? (factN ? Math.round((1000 * factHit) / factN) / 10 : 0) : Math.round((cov / totalLen) * 10) / 10;
        void ackJob(t.job);
        return { cards: merged.slice(0, 60), finalCards: a.final_cards, notes: a.note_count, coverage, url: toBlobUrl(a.apkg_base64), filename: a.filename, duplicates: a.duplicates_removed, imageNote: a.image_note || "", uncovered };
      }
    } finally { setStatus(""); }
  }

  async function go() {
    if (batch.length >= 2) { await goBatch(); return; }
    const notes = countableNotes(text);
    const figs = [...extractFigures(text), ...figures];
    const blocked = guardImages(figs);
    if (!blocked.ok) { setErr(blocked.error); setRes(null); setDecks([]); return; }
    setBusy(true); setErr(""); setRes(null); setDecks([]); setProgress(null);
    try {
      setRes(await runDeck(notes, docName, figs));
      noteUpgrade(notes.length);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setStatus(""); }
  }

  async function goBatch() {
    const files = batch;
    const mode = batchMode;
    setBusy(true); setErr(""); setRes(null); setDecks([]); setProgress(null);
    try {
      if (mode === "combined") {
        const cap = combinedDeckError(files, MAX);
        if (cap) throw new Error(cap);
        const notes = countableNotes(combineBatchText(files));
        const short = insufficientPagesError(pagesFor(notes.length), left);
        if (short) throw new Error(short);
        await post("/api/ticket", { kind: "batch", lengths: [notes.length] }, 1);
        const figs = files.flatMap((f, i) => f.figures.map((fig) => ({ ...fig, id: `b${i}-${fig.id}` }))).slice(0, FIGURE_CAP);
        setRes(await runDeck(notes, "", figs));
      } else if (mode === "each") {
        for (const f of files) {
          const n = countableNotes(f.text).length;
          if (n > MAX) throw new Error(`${f.name} is over ${MAX.toLocaleString()} characters, the limit for one deck.`);
          if (n < 40) throw new Error(`${f.name} needs at least a few sentences of notes.`);
        }
        const short = insufficientPagesError(perFileTotalPages(files), left);
        if (short) throw new Error(short);
        await post("/api/ticket", { kind: "batch", lengths: files.map((f) => countableNotes(f.text).length) }, 1);
        const made: Result[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          setStatus(`Writing deck ${i + 1} of ${files.length}: ${f.name}`);
          try {
            const result = await runDeck(countableNotes(f.text), f.name, f.figures);
            made.push({ ...result, filename: apkgDownloadName(f.name), label: f.name });
            setDecks([...made]);
          } catch (e) {
            const partial = made.length ? " The decks above were made. The remaining files were not started." : "";
            throw new Error(`${f.name}: ${(e as Error).message}${partial}`);
          }
        }
      } else {
        const unreachable: never = mode;
        throw new Error(unreachable);
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setStatus(""); }
  }

  function removeUpload() {
    setDraft(removeSource());
    setFigures([]);
    setErr((prev) => isImageLimitMessage(prev) ? "" : prev);
  }

  async function onFile(f: File) {
    if (tier !== "docs") { setErr(uploadUpsell(tier)); return; }
    setErr("");
    if (/\.(txt|md|markdown)$/i.test(f.name) || f.type.startsWith("text/")) {
      if (f.size > 1_000_000) return setErr("Text file too large (max 1 MB).");
      const s = await f.text();
      const kept = s.slice(0, MAX);
      setFigures([]);
      setDraft(attachSource({ name: f.name, bytes: f.size }, kept));
      if (s.length > MAX) setErr(`File trimmed to your plan's ${MAX.toLocaleString()} characters.`);
      return;
    }
    if (!/\.pdf$/i.test(f.name)) return setErr("Upload a .pdf, .txt or .md file.");
    const maxMb = UPLOAD_LIMIT_MB; const pages = TIERS.docs.maxPdfPages;
    const split = `Split longer documents into parts of up to ${pages} pages and upload each part.`;
    if (f.size > UPLOAD_LIMIT_BYTES) return setErr(`That PDF is over ${maxMb} MB. ${split}`);
    setBusy(true); setStatus("Uploading your PDF…");
    try {
      const buf = await f.arrayBuffer();
      const tk = await post<{ ticket: string; upload: "r2" | "base64"; putUrl?: string }>("/api/ticket", { kind: "extract", sha256: await sha256Hex(buf), bytes: f.size }, 1);
      let body: Record<string, string>;
      if (tk.upload === "r2" && tk.putUrl) {
        // Exact size and type are signed into the URL. The extract function deletes the object after reading it.
        let up: Response;
        try { up = await fetch(tk.putUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: new Blob([buf], { type: "application/pdf" }) }); }
        catch { throw new Error("Upload failed. Check your connection and try again."); }
        if (!up.ok) throw new Error("Upload failed. Please try again.");
        body = { ticket: tk.ticket };
      } else {
        if (f.size > LEGACY_UPLOAD_BYTES) throw new Error(`Large uploads aren't available right now. PDFs up to ${LEGACY_UPLOAD_BYTES / 1_000_000} MB work. ${split}`);
        body = { filename: f.name, data_base64: b64(buf), ticket: tk.ticket };
      }
      setStatus("Reading your PDF…");
      const j = await post<{ text: string; pdf_pages: number; figures?: Figure[] }>("/api/extract", body, 1);
      const kept = j.text.slice(0, MAX);
      const pageCount = pdfPages(j.pdf_pages);
      setFigures(Array.isArray(j.figures) ? j.figures.slice(0, FIGURE_CAP) : []);
      setDraft(attachSource({ name: f.name, bytes: f.size, ...(pageCount ? { pages: pageCount } : {}) }, kept));
      if (j.text.length > MAX) setErr(`Extracted ${j.text.length.toLocaleString()} characters from ${j.pdf_pages} PDF pages; trimmed to ${MAX.toLocaleString()} per deck.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setStatus(""); }
  }

  async function readUpload(f: File): Promise<{ text: string; figures: Figure[]; pdfPages: number | null }> {
    const textLike = /\.(txt|md|markdown)$/i.test(f.name) || f.type.startsWith("text/");
    if (textLike) {
      if (f.size > 1_000_000) throw new Error(`${f.name} is over 1 MB.`);
      return { text: await f.text(), figures: [], pdfPages: null };
    }
    if (!/\.pdf$/i.test(f.name)) throw new Error("Upload a .pdf, .txt or .md file.");
    const limitPages = TIERS.docs.maxPdfPages;
    const split = `Split longer documents into parts of up to ${limitPages} pages and upload each part.`;
    if (f.size > UPLOAD_LIMIT_BYTES) throw new Error(`${f.name} is over ${UPLOAD_LIMIT_MB} MB. ${split}`);
    setStatus("Uploading your PDF…");
    const buf = await f.arrayBuffer();
    const tk = await post<{ ticket: string; upload: "r2" | "base64"; putUrl?: string }>("/api/ticket", { kind: "extract", sha256: await sha256Hex(buf), bytes: f.size }, 1);
    let body: Record<string, string>;
    if (tk.upload === "r2" && tk.putUrl) {
      let up: Response;
      try { up = await fetch(tk.putUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: new Blob([buf], { type: "application/pdf" }) }); }
      catch { throw new Error("Upload failed. Check your connection and try again."); }
      if (!up.ok) throw new Error("Upload failed. Please try again.");
      body = { ticket: tk.ticket };
    } else {
      if (f.size > LEGACY_UPLOAD_BYTES) throw new Error(`Large uploads aren't available right now. PDFs up to ${LEGACY_UPLOAD_BYTES / 1_000_000} MB work. ${split}`);
      body = { filename: f.name, data_base64: b64(buf), ticket: tk.ticket };
    }
    setStatus("Reading your PDF…");
    const j = await post<{ text: string; pdf_pages: number; figures?: Figure[] }>("/api/extract", body, 1);
    return { text: j.text, figures: Array.isArray(j.figures) ? j.figures : [], pdfPages: pdfPages(j.pdf_pages) ?? null };
  }

  async function onPicked(files: File[]) {
    if (tier !== "docs") { setErr(uploadUpsell(tier)); return; }
    if (picking.current) return;
    picking.current = true;
    try {
      if (files.length === 1 && batch.length === 0) { await onFile(files[0]); return; }
      const extra = rejectExtraFiles(batch.length, files.length);
      if (extra) { setErr(extra); return; }
      if (files.some((f) => !isBatchDocument(f.name, f.type))) { setErr("Upload a .pdf, .txt or .md file."); return; }
      setErr(""); setBusy(true); setRes(null); setDecks([]);
      const startingEmpty = batch.length === 0;
      try {
        const staged: StagedFile[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          setStatus(`Reading ${i + 1} of ${files.length}: ${f.name}`);
          const read = await readUpload(f);
          const notes = countableNotes(read.text);
          if (notes.length > MAX) throw new Error(`${f.name} is over ${MAX.toLocaleString()} characters, the limit for one deck.`);
          if (notes.length < 40) throw new Error(`${f.name} needs at least a few sentences of notes.`);
          staged.push({ id: `batch-${++fileSeq.current}`, name: f.name, size: f.size, text: notes, pdfPages: read.pdfPages, figures: read.figures.slice(0, FIGURE_CAP) });
        }
        if (startingEmpty) setBatchMode("combined");
        setBatch((prev) => [...prev, ...staged]);
        setDraft(removeSource());
        setFigures([]);
      } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setStatus(""); }
    } finally { picking.current = false; }
  }

  function removeStaged(id: string) {
    const next = batch.filter((f) => f.id !== id);
    setErr(""); setDecks([]); setRes(null);
    if (next.length >= 2) { setBatch(next); return; }
    setBatch([]);
    if (next.length === 1) {
      const f = next[0];
      setFigures(f.figures);
      setDraft(attachSource({ name: f.name, bytes: f.size, ...(pdfPages(f.pdfPages) ? { pages: pdfPages(f.pdfPages) } : {}) }, f.text));
    }
  }

  // Full docs only. A failed ack leaves the job open, so the page charge is returned after an hour.
  async function ackJob(job?: string) {
    if (tier !== "docs" || !job) return;
    try { await post("/api/ticket", { kind: "assembled", job }, 1); } catch { /* refund covers a lost ack */ }
  }

  async function importNotion() {
    setErr(""); setBusy(true); setStatus("Importing from Notion…");
    try {
      const j = await post<{ title: string; text: string }>("/api/import/notion", { url: notionUrl }, 1);
      const kept = j.text.slice(0, MAX);
      const title = (j.title || "").replace(/\s+/g, " ").trim();
      setBatch([]); setDecks([]); setFigures([]);
      setDraft(attachSource({ name: title || "Notion page", bytes: new TextEncoder().encode(kept).length }, kept));
      if (j.text.length > MAX) setErr(`Page trimmed to ${MAX.toLocaleString()} characters.`);
    }
    catch (e) {
      const m = (e as Error).message;
      setErr(/isn.t public|Publish to web|public Notion link/.test(m) ? m : `${m} Notion import is in beta. Copy the page text and paste it into the box instead.`);
    }
    finally { setBusy(false); setStatus(""); }
  }

  const counted = countableNotes(text);
  const pages = pagesFor(counted.length);
  const batchActive = batch.length >= 2;
  const billPages = batchActive ? batchBillPages(batch, batchMode) : pages;
  const combinedBlock = batchActive && batchMode === "combined" ? combinedDeckError(batch, MAX) : null;
  const pageBlock = batchActive ? insufficientPagesError(billPages, left) : null;
  const overFree = tier === "free" && counted.length > MAX;
  const canMake = batchActive ? !combinedBlock && !pageBlock : counted.length >= 40;
  return <>
    <p className="muted" aria-live="polite">{planLine(tier, left)} You get a preview and a downloadable .apkg.</p>
    <div className="try" onDragOver={tier === "docs" ? (e) => { if ([...e.dataTransfer.types].includes("Files")) e.preventDefault(); } : undefined} onDrop={tier === "docs" ? (e) => {
      const dropped = [...e.dataTransfer.files].filter((f) => isBatchDocument(f.name, f.type));
      if (!dropped.length) return;
      e.preventDefault();
      void onPicked(dropped);
    } : undefined}>
    {tier === "docs" && <div className="imports">
      <label className="btn ghost sm">Upload PDF / .txt / .md<input type="file" accept=".pdf,.txt,.md,.markdown,text/plain,text/markdown,application/pdf" multiple hidden disabled={busy} onChange={(e) => { const input = e.target; const picked = [...(input.files || [])]; input.value = ""; if (picked.length) void onPicked(picked); }} /></label>
      <span className="small">Notion <span className="beta">Beta</span></span>
      <input className="input sm" aria-label="Public Notion page link (Beta)" placeholder="Public Notion page link (Share > Publish to web)" value={notionUrl} onChange={(e) => setNotionUrl(e.target.value)} />
      <button className="btn ghost sm" disabled={busy || !notionUrl} onClick={importNotion}>Import</button>
    </div>}
    {batchActive && <>
      <div className="file-sources">
        {batch.map((f) => <FileChip key={f.id} name={f.name} bytes={f.size} pages={pdfPages(f.pdfPages)} disabled={busy} onRemove={() => removeStaged(f.id)} />)}
      </div>
      <fieldset className="batch-choice">
        <legend className="small">How should these files become decks?</legend>
        <label><input type="radio" name="batch-mode" checked={batchMode === "combined"} disabled={busy} onChange={() => setBatchMode("combined")} /> One combined deck</label>
        <label><input type="radio" name="batch-mode" checked={batchMode === "each"} disabled={busy} onChange={() => setBatchMode("each")} /> One deck per file</label>
      </fieldset>
      {!pageBlock && <p className="small">This batch will use {billPages.toLocaleString()} {billPages === 1 ? "page" : "pages"}.</p>}
    </>}
    {!batchActive && (
      <SourceEditor draft={draft} maxLength={MAX + Math.ceil(MAX_IMAGE_UPLOAD_BYTES / 3) * 4 + 64_000} disabled={busy} onToggle={() => setDraft(toggleSourceText)} onRemove={removeUpload} onForeignFile={tier === "docs" ? undefined : () => setErr(uploadUpsell(tier))} onChange={(next, imageError) => {
        if (draft.file && !draft.showText) return;
        setDraft((d) => (d.file && !d.showText ? d : editSourceText(d, next)));
        if (!next.trim() && !draft.file) setFigures([]);
        const blocked = guardImages([...extractFigures(next), ...figures]);
        const limit = !blocked.ok ? blocked.error : imageError || "";
        setErr((prev) => limit ? limit : isImageLimitMessage(prev) ? "" : prev);
      }} />
    )}
    <p className="small">{IMAGE_HELP}</p>
    <label className="focus">
      <span className="small">Anything to focus on? Optional.</span>
      <textarea aria-label="Anything to focus on?" value={focus} maxLength={300} rows={2} disabled={busy} placeholder="e.g. definitions, formulas, or key names; keep cards short" onChange={(e) => setFocus(e.target.value)} />
      <span className="small">{plainFocus(focus).length} / 300</span>
    </label>
    <div className="row">
      <span className={counted.length > MAX * 0.95 ? "warn" : "muted"}>{batchActive ? <>{batch.length} files · {billPages.toLocaleString()} page{billPages === 1 ? "" : "s"}</> : <>{counted.length.toLocaleString()} / {MAX.toLocaleString()}{tier === "docs" && counted.length > 0 && ` · ${pages} page${pages > 1 ? "s" : ""}`}</>}</span>
      <button className="link" disabled={busy} onClick={() => { setDraft(pasteSource(EXAMPLE)); setBatch([]); setDecks([]); setFigures([]); setErr((prev) => isImageLimitMessage(prev) ? "" : prev); }}>Use example notes</button>
      <select aria-label="Card type" value={type} disabled={busy} onChange={(e) => setType(e.target.value)}><option value="cloze">Cloze cards</option><option value="qa">Basic cards</option>{tier !== "free" && !promptsV1 && <option value="both">Cloze and Basic (beta)</option>}</select>
      <button className="btn" disabled={busy || !canMake} onClick={go}>{busy ? <><span className="spinner" aria-hidden /> Working…</> : "Make my deck"}</button>
    </div>
    {!busy && !batchActive && counted.length < 40 && <p className="small">Paste at least a few sentences (40 characters) to enable Make my deck.</p>}
    {SITE_KEY && tier === "free" && (tsDown
      ? <p className="error" role="alert">{TURNSTILE_LOAD_FAILURE} <button type="button" className="btn sm" onClick={() => window.location.reload()}>Reload</button></p>
      : <div ref={tsBox} className="turnstile" />)}
    {busy && status && <div className="loading" role="status" aria-live="polite"><span className="spinner" aria-hidden /> {status}
      {progress && <div className="bar"><div style={{ width: `${(100 * progress[0]) / progress[1]}%` }} /></div>}
      {progress && <span className="small"> {progress[0]} / {progress[1]} sections</span>}</div>}
    {overFree && <p className="error" role="alert">That is past the free {MAX.toLocaleString()} characters. Get a {dollarsOf("paste_day")} day pass for {DAY_PASS_DECKS} decks today, or Full docs ({dollarsOf("docs_month")}/month) for PDFs and long notes. See pricing: <a href="/#pricing">/#pricing</a>.</p>}
    {combinedBlock && <p className="error" role="alert">{combinedBlock}</p>}
    {pageBlock && <p className="error" role="alert">{pageBlock}</p>}
    {err && !(overFree && err.includes("free demo is capped")) && <p className="error" role="alert">{err}</p>}
    {res && <div className="result">
      <p><b>{res.finalCards} cards</b>{res.notes != null && res.notes !== res.finalCards && <> from {res.notes} notes</>}{res.coverage != null && <> · {res.coverage}% of {promptsV1 ? "fact lines" : "your lines"} covered</>}{res.duplicates ? <> · {res.duplicates} duplicates removed</> : null} · <a className="btn sm" href={res.url} download={res.filename}>Download .apkg</a></p>
      <UncoveredList coverage={res.coverage} lines={res.uncovered} />
      {upgrade ? <UpgradePanel kind={upgrade} onHide={() => setUpgrade(null)} /> : null}
      {res.imageNote ? <p className="small">{res.imageNote}</p> : null}
      {res.cards.length < res.finalCards && <p className="small">Showing a preview of {res.cards.length} cards. The download has all of them.</p>}
      {res.finalCards === 0 && <p className="warn">No cards could be made from this text. Try notes with concrete facts (definitions, names, numbers).</p>}
      <div className="cards">{res.cards.map((c, i) => <div className="card" key={i}>
        <div className="q">{c.type === "cloze" ? cloze(c.text || "") : <><div>{c.front}</div><div>{c.back}</div></>}</div>
        {c.table ? <CardTable html={c.table} /> : null}
        {c.image_src && safeImageSrc(c.image_src) ? <img alt="" src={safeImageSrc(c.image_src) || undefined} /> : null}
        <div className="src">Source: “{c.source}”</div></div>)}</div>
    </div>}
    {decks.map((deck, i) => <div className="result" key={`${deck.label || "deck"}-${i}`}>
      <p>{deck.label && <><b>{deck.label}</b> · </>}<b>{deck.finalCards} cards</b>{deck.notes != null && deck.notes !== deck.finalCards && <> from {deck.notes} notes</>}{deck.coverage != null && <> · {deck.coverage}% of {promptsV1 ? "fact lines" : "your lines"} covered</>}{deck.duplicates ? <> · {deck.duplicates} duplicates removed</> : null} · <a className="btn sm" href={deck.url} download={deck.filename}>Download .apkg</a></p>
      <UncoveredList coverage={deck.coverage} lines={deck.uncovered} />
      {deck.imageNote ? <p className="small">{deck.imageNote}</p> : null}
      {deck.cards.length < deck.finalCards && <p className="small">Showing a preview of {deck.cards.length} cards. The download has all of them.</p>}
      {deck.finalCards === 0 && <p className="warn">No cards could be made from this text. Try notes with concrete facts (definitions, names, numbers).</p>}
      <div className="cards">{deck.cards.map((c, n) => <div className="card" key={n}>
        <div className="q">{c.type === "cloze" ? cloze(c.text || "") : <><div>{c.front}</div><div>{c.back}</div></>}</div>
        {c.table ? <CardTable html={c.table} /> : null}
        {c.image_src && safeImageSrc(c.image_src) ? <img alt="" src={safeImageSrc(c.image_src) || undefined} /> : null}
        <div className="src">Source: “{c.source}”</div></div>)}</div>
    </div>)}
  </div></>;
}
