import { GUIDES } from "./content";
export const metadata = { title: "Anki flashcard guides", description: "Guides on atomic Anki cards, cloze vs basic cards, Notion to Anki, and turning lecture notes into decks.", alternates: { canonical: "/guides" } };
export default function Guides() {
  return <main><section className="prose"><h1>Guides</h1><ul>{GUIDES.map((g) => <li key={g.slug}><a href={`/guides/${g.slug}`}><b>{g.title}</b></a><br /><span className="muted">{g.description}</span></li>)}</ul></section></main>;
}
