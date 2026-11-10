import { GUIDES } from "./content";
import { GuideCard } from "./ui";
import { socialMeta } from "../site";
import { guidesIndexJsonLd } from "./ld";

const GUIDES_TITLE = "Anki flashcard guides";
const GUIDES_DESC = "Short guides on PDFs, study guides, lecture slides, research papers, public Notion pages, lecture notes, atomic cards, and Cloze vs Basic.";
export const metadata = {
  title: GUIDES_TITLE,
  description: GUIDES_DESC,
  alternates: { canonical: "/guides" },
  ...socialMeta("/guides", GUIDES_TITLE, GUIDES_DESC),
};

export default function Guides() {
  const ld = guidesIndexJsonLd("Guides", GUIDES_DESC);
  return <main><section>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
    <h1>Guides</h1>
    <p className="muted">Short guides on PDFs, study guides, lecture slides, research papers, public Notion pages, lecture notes, atomic cards, and Cloze vs Basic.</p>
    <div className="guide-grid">{GUIDES.map((g) => <GuideCard key={g.slug} g={g} heading="h2" />)}</div>
  </section></main>;
}
