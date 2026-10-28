import { GUIDES } from "./content";
import { GuideCard } from "./ui";

export const metadata = {
  title: "Anki flashcard guides",
  description: "Short guides on PDFs, study guides, lecture slides, research papers, public Notion pages, lecture notes, atomic cards, and Cloze vs Basic.",
  alternates: { canonical: "/guides" },
};

export default function Guides() {
  return <main><section>
    <h1>Guides</h1>
    <p className="muted">Short guides on PDFs, study guides, lecture slides, research papers, public Notion pages, lecture notes, atomic cards, and Cloze vs Basic.</p>
    <div className="guide-grid">{GUIDES.map((g) => <GuideCard key={g.slug} g={g} heading="h2" />)}</div>
  </section></main>;
}
