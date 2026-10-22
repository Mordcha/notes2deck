import { GUIDES } from "./content";
import { GuideCard } from "./ui";

export const metadata = {
  title: "Anki flashcard guides",
  description: "Guides on atomic Anki cards, Cloze vs Basic cards, Notion to Anki, and turning lecture notes into decks.",
  alternates: { canonical: "/guides" },
};

export default function Guides() {
  return <main><section>
    <h1>Guides</h1>
    <p className="muted">Short guides on atomic cards, Cloze and Basic, public Notion pages, and lecture notes.</p>
    <div className="guide-grid">{GUIDES.map((g) => <GuideCard key={g.slug} g={g} heading="h2" />)}</div>
  </section></main>;
}
