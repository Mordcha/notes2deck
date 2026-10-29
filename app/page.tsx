import { SITE_URL, NAME, DESCRIPTION, FAQ, PRICING } from "./site";
import { PLANS } from "@/lib/plans";
import { ContactLink, LegalLinks } from "./legal";
import { GUIDES } from "./guides/content";
import { GuideCard } from "./guides/ui";
import Icon from "@/components/Icon";

const SAMPLES: ({ kind: "cloze"; text: string; source: string } | { kind: "basic"; front: string; back: string; source: string })[] = [
  { kind: "cloze", text: "Small nonpolar molecules like {{oxygen}}, CO2, and N2 cross the plasma membrane freely.", source: "Small nonpolar molecules like oxygen, CO2, and N2 cross the plasma membrane freely." },
  { kind: "cloze", text: "Small nonpolar molecules like oxygen, {{CO2}}, and N2 cross the plasma membrane freely.", source: "Small nonpolar molecules like oxygen, CO2, and N2 cross the plasma membrane freely." },
  { kind: "cloze", text: "Small nonpolar molecules like oxygen, CO2, and {{N2}} cross the plasma membrane freely.", source: "Small nonpolar molecules like oxygen, CO2, and N2 cross the plasma membrane freely." },
  { kind: "cloze", text: "The fluid mosaic model was proposed by {{Singer and Nicolson}} in 1972.", source: "Singer and Nicolson in 1972" },
  { kind: "cloze", text: "Aquaporins are water channels that were discovered by {{Peter Agre}}.", source: "discovered by Peter Agre" },
  { kind: "cloze", text: "The Na+/K+ pump moves {{3 Na+ out}} and 2 K+ in per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
  { kind: "cloze", text: "The cell membrane is a phospholipid bilayer that is {{~7-8 nm thick}}.", source: "~7-8 nm thick" },
  { kind: "basic", front: "Who proposed the fluid mosaic model in 1972?", back: "Singer and Nicolson", source: "Singer and Nicolson in 1972" },
  { kind: "basic", front: "What term equals water channels in cell membranes?", back: "aquaporins", source: "aquaporins = water channels" },
];

function Cloze({ t }: { t: string }) {
  return <>{t.split(/(\{\{.*?\}\})/).map((p, i) => p.startsWith("{{") ? <mark key={i}>{p.slice(2, -2)}</mark> : p)}</>;
}

export default function Home() {
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "SoftwareApplication", name: NAME, url: SITE_URL, description: DESCRIPTION,
      applicationCategory: "EducationalApplication", operatingSystem: "Web",
      offers: [
        { "@type": "Offer", name: "Paste day pass (24 hours, 5 decks)", price: (PLANS.paste_day.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Paste monthly", price: (PLANS.paste_month.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Full docs monthly (300 pages)", price: (PLANS.docs_month.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Page pack, 100 pages", price: (PLANS.pack_100.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Page pack, 500 pages", price: (PLANS.pack_500.amount / 100).toFixed(2), priceCurrency: "USD" },
      ] },
    { "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "HowTo", name: "Turn notes, a PDF, or a Notion page into an Anki deck",
      step: [
        "Paste your notes, or on Full docs upload a PDF, .txt or .md file or import a public Notion page",
        "Choose Cloze or Basic cards",
        "Download the .apkg and import it into Anki",
      ].map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: s })) },
  ];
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

      <section id="samples"><h2>Sample cards</h2><p className="muted">Each card tests one fact. A closed list becomes separate Cloze cards that keep the full sentence, with one item blanked. A Basic card asks for one short answer.</p>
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

      <section id="guides"><h2>Guides</h2>
        <p className="muted">Short guides on PDFs, study guides, lecture slides, research papers, public Notion pages, lecture notes, atomic cards, and Cloze vs Basic.</p>
        <div className="guide-grid">{GUIDES.map((g) => <GuideCard key={g.slug} g={g} heading="h3" />)}</div>
      </section>

      <section id="contact"><h2>Contact</h2>
        <p className="contact-line"><Icon name="mail" /><span>Questions about billing, your deck, or the site: email <ContactLink />.</span></p>
      </section>

      <section id="faq"><h2>FAQ</h2>
        {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </section>
    </main>
  );
}
