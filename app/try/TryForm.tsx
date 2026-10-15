"use client";
import { useState } from "react";

type Card = { type: "cloze" | "qa"; text?: string; front?: string; back?: string; source: string };
const EXAMPLE = `Cell membrane notes
- fluid mosaic model proposed by Singer and Nicolson in 1972
- selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily
- ions + large polar molecules (glucose) can't cross w/o help
- aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)
- Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP`;

function cloze(t: string) {
  return t.split(/(\{\{c\d+::.*?\}\})/).map((p, i) => p.startsWith("{{") ? <mark key={i}>{p.replace(/^\{\{c\d+::/, "").replace(/(::[^}]*)?\}\}$/, "")}</mark> : p);
}

export default function TryForm({ maxChars: MAX = 1500 }: { maxChars?: number }) {
  const [text, setText] = useState("");
  const [type, setType] = useState("cloze");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [res, setRes] = useState<{ cards: Card[]; summary: { final_cards: number; coverage_pct: number }; url: string; filename: string } | null>(null);

  async function go() {
    setBusy(true); setErr(""); setRes(null);
    try {
      const body = { text: text.trim(), card_type: type };
      const t = await fetch("/api/ticket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const tj = await t.json();
      if (!t.ok) throw new Error(tj.error || "Something went wrong");
      const r = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, ticket: tj.ticket }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Something went wrong");
      const bin = Uint8Array.from(atob(j.apkg_base64), (c) => c.charCodeAt(0));
      setRes({ ...j, url: URL.createObjectURL(new Blob([bin], { type: "application/octet-stream" })) });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return <div className="try">
    <textarea value={text} maxLength={MAX} onChange={(e) => setText(e.target.value)} placeholder="Paste your notes here…" rows={12} />
    <div className="row">
      <span className={text.length > MAX * 0.95 ? "warn" : "muted"}>{text.length} / {MAX}</span>
      <button className="link" onClick={() => setText(EXAMPLE)}>Use example notes</button>
      <select value={type} onChange={(e) => setType(e.target.value)}><option value="cloze">Cloze cards</option><option value="qa">Q/A cards</option></select>
      <button className="btn" disabled={busy || text.trim().length < 40} onClick={go}>{busy ? "Generating… (up to a minute)" : "Make my deck"}</button>
    </div>
    {err && <p className="error">{err}</p>}
    {res && <div className="result">
      <p><b>{res.summary.final_cards} cards</b> · {res.summary.coverage_pct}% of your lines covered · <a className="btn sm" href={res.url} download={res.filename}>Download .apkg</a></p>
      <div className="cards">{res.cards.map((c, i) => <div className="card" key={i}>
        <div className="q">{c.type === "cloze" ? cloze(c.text || "") : <><b>Q:</b> {c.front}<br /><b>A:</b> {c.back}</>}</div>
        <div className="src">Source: “{c.source}”</div></div>)}</div>
    </div>}
  </div>;
}
