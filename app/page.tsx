import { SITE_URL, NAME, DESCRIPTION, FAQ, PRICING } from "./site";
import { PLANS } from "@/lib/plans";
import { ContactLink, LegalLinks } from "./legal";
import { GUIDES } from "./guides/content";
import { GuideCard } from "./guides/ui";

const SAMPLES = [
  { text: "Small nonpolar molecules like {{O2}} cross the plasma membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
  { text: "Small nonpolar molecules like O2, {{CO2}} cross the plasma membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
  { text: "{{Aquaporins}} are water channels discovered by Peter Agre.", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
  { text: "Ions and large polar molecules like {{glucose}} cannot cross the membrane without help.", source: "ions + large polar molecules (glucose) basically can't cross w/o help" },
];

function Cloze({ t }: { t: string }) {
  return <>{t.split(/(\{\{.*?\}\})/).map((p, i) => p.startsWith("{{") ? <mark key={i}>{p.slice(2, -2)}</mark> : p)}</>;
}

export default function Home() {
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "SoftwareApplication", name: NAME, url: SITE_URL, description: DESCRIPTION,
      applicationCategory: "EducationalApplication", operatingSystem: "Web",
      offers: [
        { "@type": "Offer", name: "Paste day pass", price: (PLANS.paste_day.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Paste monthly", price: (PLANS.paste_month.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Full docs monthly (about 300 pages)", price: (PLANS.docs_month.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Page pack, 100 pages", price: (PLANS.pack_100.amount / 100).toFixed(2), priceCurrency: "USD" },
        { "@type": "Offer", name: "Page pack, 500 pages", price: (PLANS.pack_500.amount / 100).toFixed(2), priceCurrency: "USD" },
      ] },
    { "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "HowTo", name: "Turn notes into an Anki deck",
      step: ["Paste your notes", "Choose Cloze or Basic cards", "Download the .apkg and import it into Anki"].map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: s })) },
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
          <li><b>Paste</b><span>Lecture notes, textbook summaries, messy bullets with shorthand. Tables work too.</span></li>
          <li><b>We split facts</b><span>Lists become one card per item. Each card keeps the exact source line it came from, and anything not backed by your notes is dropped.</span></li>
          <li><b>Import into Anki</b><span>Download the .apkg, double-click, study. A coverage report shows which lines got cards.</span></li>
        </ol>
      </section>

      <section id="samples"><h2>Sample cards</h2><p className="muted">Real output from messy biology notes. Note how one list becomes several single-fact cards.</p>
        <div className="cards">{SAMPLES.map((c, i) => (
          <div className="card" key={i}><div className="q"><Cloze t={c.text} /></div><div className="src">Source: “{c.source}”</div></div>))}</div>
      </section>

      <section id="pricing"><h2>Pricing</h2>
        <div className="pricing">{PRICING.map((p) => (
          <div className="plan" key={p.name}><h3>{p.name}</h3><div className="price">{p.price} <small>{p.period}</small></div><div className="muted">{p.alt}</div>
            <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
            <div className="row" style={{ justifyContent: "flex-start" }}>{p.buy.map((b) => <form key={b.plan} action="/api/checkout" method="post"><input type="hidden" name="plan" value={b.plan} /><button className="btn" type="submit">{b.label}</button></form>)}</div>
            <LegalLinks />
          </div>))}</div>
        <p className="small">Need more pages on Full docs? Page packs: 100 pages for $4 or 500 pages for $15, used after your monthly allowance and never expire. Cancel anytime from your account.</p>
      </section>

      <section id="guides"><h2>Guides</h2>
        <p className="muted">Short reads on atomic cards, Cloze and Basic, public Notion pages, and lecture notes.</p>
        <div className="guide-grid">{GUIDES.map((g) => <GuideCard key={g.slug} g={g} heading="h3" />)}</div>
      </section>

      <section id="contact"><h2>Contact</h2>
        <p>Questions about billing, your deck, or the site: email <ContactLink />.</p>
      </section>

      <section id="faq"><h2>FAQ</h2>
        {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </section>
    </main>
  );
}
