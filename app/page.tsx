import { FAQ, PRICING } from "./site";
import { homepageJsonLd } from "./jsonld";
import { ContactLink, LegalLinks } from "./legal";
import { GUIDES } from "./guides/content";
import { GuideCard } from "./guides/ui";
import Icon from "@/components/Icon";
import shown from "../fixtures/generated/shown.json";

type Sample = { kind: "cloze"; text: string; source: string } | { kind: "basic"; front: string; back: string; source: string };
const SAMPLES = shown.homepage as Sample[];

function Cloze({ t }: { t: string }) {
  return <>{t.split(/(\{\{.*?\}\})/).map((p, i) => p.startsWith("{{")
    ? <mark key={i}>{p.slice(2, -2).replace(/^c\d+::/, "")}</mark> : p)}</>;
}

export default function Home() {
  const jsonLd = homepageJsonLd();
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <section className="hero">
        <h1>Paste your notes. Get an Anki deck of <em>truly atomic</em> cards.</h1>
        <p className="lead">One fact per card. Every card tied to a line in your notes. No invented facts. Your whole document covered.</p>
        <div className="cta"><a className="btn" href="/try">Try it free</a><a className="btn ghost" href="#pricing">See pricing</a></div>
        <p className="small">Exports a standard .apkg for Anki desktop, AnkiDroid and AnkiMobile.</p>
      </section>

      <section id="how"><h2>How it works</h2>
        <ol className="steps">
          <li><Icon name="paste" /><b>Paste or upload</b><span>Paste lecture notes or messy bullets. On Full docs, upload a PDF, .txt or .md file, or import a public Notion page. Tables work too.</span></li>
          <li><Icon name="note" /><b>One fact</b><span>Each card tests one fact. When a sentence lists items, each item becomes its own Cloze card: the full sentence stays, with that one item blanked. Every card keeps the source line it came from, and anything not in your notes is dropped.</span></li>
          <li><Icon name="download" /><b>Import into Anki</b><span>Download the .apkg, double-click, study. A coverage report shows which lines got cards.</span></li>
        </ol>
        <p className="small">Studying medicine, nursing, PA, NP, imaging, or a STEM course? Start with a guide: <a href="/guides/pdf-to-anki">PDF to Anki</a> · <a href="/guides/study-guide-to-anki">study guides</a> · <a href="/guides/lecture-slides-to-anki">lecture slides to Anki</a> · <a href="/guides/research-paper-to-anki">research paper to Anki</a> · <a href="/guides">all guides</a>.</p>
      </section>

      <section id="samples"><h2>Sample cards</h2>
        <div className="cards">{SAMPLES.map((c, i) => (
          <div className="card" key={i}>
            <p className="kind">{c.kind === "basic" ? "Basic" : "Cloze"}</p>
            <div className="q">{c.kind === "cloze" ? <Cloze t={c.text} /> : <><span className="face">Front</span> {c.front}<br /><span className="face">Back</span> {c.back}</>}</div>
            <div className="src">Source: “{c.source}”</div>
          </div>))}</div>
      </section>

      <section id="pricing"><h2>Pricing</h2>
        <div className="pricing">{PRICING.map((p) => (
          <div className="plan" key={p.name}><h3><Icon name={p.name === "Paste" ? "lines" : "docs"} />{p.name}</h3><div className="price">{p.price} <small>{p.period}</small></div><div className="muted">{p.alt}</div>
            <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
            <div className="row" style={{ justifyContent: "flex-start" }}>{p.buy.map((b) => <form key={b.plan} action="/api/checkout" method="post"><input type="hidden" name="plan" value={b.plan} /><button className="btn" type="submit">{b.label}</button></form>)}</div>
            <LegalLinks />
          </div>))}</div>
        <p className="small">Need more pages on Full docs? Page packs: 100 pages for $4 or 500 pages for $15, used after your monthly allowance and never expire. Cancel anytime from your account.</p>
      </section>

      <section id="working-on"><h2>What we're working on</h2>
        <p className="muted">These are plans, not promises.</p>
        <ul className="working-on">
          <li><b>Images and tables in generated notes.</b> Keep a picture or a table on the card that comes from that part of your notes.</li>
          <li><b>Image occlusion cards.</b> Hide part of a picture and ask you to recall what is there.</li>
          <li><b>A smarter duplicate check.</b> Skip a card when it asks the same fact as one already in the deck.</li>
          <li><b>More export options.</b> Download the deck in more formats than an Anki .apkg.</li>
        </ul>
        <p><ContactLink>Suggest a feature</ContactLink></p>
      </section>

      <section id="guides"><h2>Guides</h2>
        <p className="muted">Short guides on PDFs, study guides, lecture slides, research papers, public Notion pages, lecture notes, atomic cards, and Cloze vs Basic.</p>
        <div className="guide-grid">{GUIDES.map((g) => <GuideCard key={g.slug} g={g} heading="h3" />)}</div>
      </section>

      <section id="contact"><h2>Contact</h2>
        <p className="contact-line"><Icon name="mail" /><span>Questions about billing, your deck, or the site: email <ContactLink />.</span></p>
      </section>

      <section id="faq"><h2>FAQ</h2>
        <div className="faq-list">
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
    </main>
  );
}
