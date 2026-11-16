import type { ReactNode } from "react";
import type { Guide, GuideBlock, GuideExample, GuideFigure, GuideIconName, GuidePart } from "./content";

export function GuideIcon({ name }: { name: GuideIconName }) {
  const path: Record<GuideIconName, ReactNode> = {
    atom: <><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /><ellipse cx="12" cy="12" rx="8" ry="3.2" /><ellipse cx="12" cy="12" rx="8" ry="3.2" transform="rotate(60 12 12)" /><ellipse cx="12" cy="12" rx="8" ry="3.2" transform="rotate(120 12 12)" /></>,
    cards: <><rect x="3" y="6" width="12" height="14" rx="2" /><rect x="9" y="4" width="12" height="14" rx="2" /></>,
    notion: <><path d="M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" /><path d="M14 3.5V8h4.5" /><path d="M9 12h6M9 15.5h6" /></>,
    lecture: <><path d="M5 5.5h14v11H5z" /><path d="M8 9h8M8 12h5" /><path d="M8 19.5l2.2-3h3.6l2.2 3" /></>,
    pdf: <><path d="M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" /><path d="M14 3.5V8h4.5" /><path d="M9 12.5h6M9 16h4" /></>,
    slides: <><rect x="3" y="4" width="13" height="10" rx="1.5" /><rect x="8" y="9" width="13" height="10" rx="1.5" /></>,
    paper: <><path d="M6 3h12v18H6z" /><path d="M9 7.5h6M9 11h6M9 14.5h6M9 18h3" /></>,
    compare: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11M15 9v11" /></>,
  };
  return <span className="guide-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{path[name]}</svg></span>;
}

export function GuideCard({ g, heading }: { g: Guide; heading: "h2" | "h3" }) {
  const H = heading;
  return <a className="guide-card" href={`/guides/${g.slug}`}>
    <GuideIcon name={g.icon} />
    <H>{g.title}</H>
    <p>{g.description}</p>
    <span className="small">{g.minutes} min read</span>
  </a>;
}

function inline(text: string): ReactNode {
  return text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g).map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = link[2];
      const internal = (href.startsWith("/") && !href.startsWith("//")) || href.startsWith("#");
      const external = /^https:\/\/[a-z0-9.-]+(?:\/[^\s]*)?$/i.test(href);
      if (internal) return <a key={i} href={href}>{link[1]}</a>;
      if (external) return <a key={i} href={href} rel="noopener noreferrer">{link[1]}</a>;
    }
    const bold = part.match(/^\*\*([^*]+)\*\*$/);
    if (bold) return <b key={i}>{bold[1]}</b>;
    return part;
  });
}

function CompareTable({ part }: { part: Extract<GuidePart, { kind: "table" }> }) {
  return <div className="compare">
    <table>
      <caption>{part.caption}</caption>
      <thead><tr>{part.columns.map((col) => <th key={col} scope="col">{inline(col)}</th>)}</tr></thead>
      <tbody>{part.rows.map((row) => <tr key={row[0]}>{row.map((cell, i) => i === 0
        ? <th key={cell} scope="row">{inline(cell)}</th>
        : <td key={i}>{inline(cell)}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

function Block({ block }: { block: GuideBlock }) {
  return <div>
    <h2 id={block.id}>{block.heading}</h2>
    <p>{inline(block.text)}</p>
    {block.parts?.map((part, i) => part.kind === "ul"
      ? <ul key={i}>{part.items.map((item) => <li key={item}>{inline(item)}</li>)}</ul>
      : part.kind === "table"
      ? <CompareTable key={part.caption} part={part} />
      : <p key={i}>{inline(part.text)}</p>)}
  </div>;
}

function cloze(t: string) {
  return t.split(/(\{\{c\d+::.*?\}\})/).map((p, i) => p.startsWith("{{")
    ? <mark key={i}>[{p.replace(/^\{\{c\d+::/, "").replace(/(::[^}]*)?\}\}$/, "")}]</mark> : p);
}

function GuideShot({ shot }: { shot: GuideFigure }) {
  return <figure className="guide-shot">
    <img src={shot.src} alt={shot.alt} width={shot.width} height={shot.height} />
    <figcaption className="small">{shot.alt}</figcaption>
  </figure>;
}

function Example({ ex }: { ex: GuideExample }) {
  return <div className="card">
    <p className="small">{ex.kind === "basic" ? "Basic" : "Cloze"}</p>
    <div className="q">{ex.kind === "cloze" ? cloze(ex.text) : <><b>Q:</b> {ex.front}<br /><b>A:</b> {ex.back}</>}</div>
    <div className="src">Source: “{ex.source}”</div>
  </div>;
}

function Snippet({ kind }: { kind: NonNullable<Guide["snippet"]> }) {
  if (kind === "cardtype") return <figure className="snippet">
    <figcaption className="small">Card type on the Try page</figcaption>
    <div className="row" aria-hidden="true"><select disabled defaultValue="cloze" aria-label="Card type"><option value="cloze">Cloze cards</option><option value="qa">Basic cards</option></select></div>
  </figure>;
  if (kind === "notion") return <figure className="snippet">
    <figcaption className="small">The Notion field on the Try page, on the Full docs plan</figcaption>
    <div className="imports" aria-hidden="true">
      <span className="small">Notion <span className="beta">Beta</span></span>
      <input className="input sm" readOnly tabIndex={-1} value="https://www.notion.so/Biology-notes" />
      <span className="btn ghost sm">Import</span>
    </div>
  </figure>;
  return <figure className="snippet">
    <figcaption className="small">The result line on the Try page, with example counts</figcaption>
    <p aria-hidden="true"><b>12 cards</b> from 9 notes · 96% of your lines covered · <span className="btn sm">Download .apkg</span></p>
  </figure>;
}

export function GuideBody({ g, related }: { g: Guide; related: Guide[] }) {
  return <>
    <p className="small"><a href="/guides">Guides</a> · {g.minutes} min read</p>
    <h1>{g.title}</h1>
    <p>{inline(g.intro)}</p>
    {g.preface && <Block block={g.preface} />}
    {g.lead?.map((block) => <Block key={block.heading} block={block} />)}
    <h2>Steps</h2>
    <ol className="guide-steps">{g.steps.map((s) => <li key={s.title}><b>{s.title}</b><span>{inline(s.text)}</span>{s.figure && <GuideShot shot={s.figure} />}</li>)}</ol>
    {g.sections?.map((block) => <Block key={block.heading} block={block} />)}
    {g.tipItems?.length
      ? <><h2>{g.tipsTitle || "Tips"}</h2><ul>{g.tipItems.map((t) => <li key={t}>{inline(t)}</li>)}</ul></>
      : <p className="callout"><b>Tip.</b> {g.tip}</p>}
    {g.tail?.map((block) => <Block key={block.heading} block={block} />)}
    <h2>Example cards</h2>
    <p className="small">Rendered the way the Try page preview shows them. A Cloze deletion is the highlighted answer. A Basic card shows the front, then the back.</p>
    {g.exampleFigure && <GuideShot shot={g.exampleFigure} />}
    <div className="cards">{g.examples.map((ex, i) => <Example key={i} ex={ex} />)}</div>
    {g.snippet && <Snippet kind={g.snippet} />}
    {g.close && <p>{inline(g.close)}</p>}
    {g.actions?.length
      ? <p className="guide-actions">{g.actions.map((a, i) => <span key={a.href}>{i > 0 && " · "}<a href={a.href}>{a.label}</a></span>)}</p>
      : <p><a className="btn" href="/try">Try it free</a></p>}
    <h2>Related guides</h2>
    <div className="related">{related.map((r) => <a className="related-card" key={r.slug} href={`/guides/${r.slug}`}><span className="related-title">{r.title}</span><span className="related-desc">{r.description}</span></a>)}</div>
    {g.faq && <><h2>FAQ</h2>{g.faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{inline(a)}</p></details>)}</>}
  </>;
}
