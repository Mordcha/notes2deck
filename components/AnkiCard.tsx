import type { ReactNode } from "react";

// Same line-id prefix the engine strips before the Anki Source field.
const LINE_TAG = /^\s*L\d{3,5}(?:[ ,]+L\d{3,5}){0,3}\s*:\s*/;

export function sourceQuote(source: string) {
  const raw = source || "";
  const quote = raw.replace(LINE_TAG, "");
  return (quote.trim() ? quote : raw).trim();
}

/** PDF shows `Source: <name>` then the quote. Paste omits the name line. */
export function formatSource(source: string, docName?: string) {
  const name = (docName || "").replace(/\s+/g, " ").trim();
  const quote = sourceQuote(source);
  const lines: string[] = [];
  if (name) lines.push(`Source: ${name}`);
  if (quote) lines.push(`"${quote}"`);
  return lines.join("\n");
}

function clozeNodes(t: string): ReactNode {
  return t.split(/(\{\{.*?\}\})/).map((p, i) => {
    if (!p.startsWith("{{") || !p.endsWith("}}")) return p;
    const inner = p.slice(2, -2).replace(/^c\d+::/, "").replace(/::.*$/, "");
    return <span className="cloze" key={i}>{inner}</span>;
  });
}

export function AnkiCard({
  type, text, front, back, source, docName,
}: {
  type: "cloze" | "qa" | "basic";
  text?: string;
  front?: string;
  back?: string;
  source?: string;
  docName?: string;
}) {
  const basic = type === "qa" || type === "basic";
  const extra = formatSource(source || "", docName);
  return <div className="anki-preview">
    <div className="card">
      <div className="q">{basic ? <>{front}<br />{back}</> : clozeNodes(text || "")}</div>
    </div>
    {extra ? <div className="extra">{extra.split("\n").map((line, i) => <span key={i}>{i > 0 && <br />}{line}</span>)}</div> : null}
  </div>;
}
