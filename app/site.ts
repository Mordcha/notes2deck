// TODO: replace with the real domain once purchased.
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://notes2deck.example";
export const NAME = "Notes2Deck";
export const TAGLINE = "Turn pasted notes into atomic Anki decks";
export const DESCRIPTION =
  "Paste your notes and get an Anki deck (.apkg) of truly atomic flashcards: one fact per card, each tied to a source line, no invented facts, full coverage of your document. $1 day pass or $3/month.";
export const FAQ: [string, string][] = [
  ["What does Notes2Deck make?", "An Anki .apkg file of cloze or question/answer flashcards generated from the notes you paste. Import it into Anki desktop, AnkiDroid, or AnkiMobile."],
  ["What does \"atomic\" mean?", "Each card tests exactly one fact. Lists are split into one card per item, and every card has a single cloze deletion or a short answer."],
  ["Will it make things up?", "No. Every card is tied to a source line copied verbatim from your notes, and cards whose answer can't be found in that line are dropped automatically."],
  ["Does it cover the whole document?", "Yes. The engine checks which lines of your notes are covered by at least one card and reports the coverage percentage."],
  ["How much does it cost?", "Paste tier: $1 for a day pass or $3/month. Full docs tier: $9/month for about 300 pages, with Notion import (coming soon) and extra page packs."],
  ["Is there a free trial?", "Yes. The free demo on the Try page converts up to about 1,500 characters, with a small hourly limit."],
  ["Can I upload a PDF or import from Notion?", "On the Full docs plan, yes: upload a PDF with selectable text or a .txt/.md file, or paste the link of a Notion page published to the web. Private Notion workspaces are coming soon."],
  ["How long can my document be?", "Up to 1,500 characters free, 20,000 characters per deck on Paste, and 60,000 characters per deck on Full docs (long documents are processed in sections and merged into one deck)."],
  ["Do you keep my notes?", "The demo processes your text to generate the deck and does not store it."],
];
export const PRICING = [
  { name: "Paste", price: "$1", period: "day pass", alt: "or $3/month", buy: [{ plan: "paste_day", label: "$1 day pass" }, { plan: "paste_month", label: "$3/month" }], features: ["Paste notes, get an .apkg", "Cloze or Q/A cards", "Source line on every card", "Coverage report"] },
  { name: "Full docs", price: "$9", period: "per month", alt: "about 300 pages / month", buy: [{ plan: "docs_month", label: "Get Full docs" }], features: ["Everything in Paste", "Long documents", "Notion import (coming soon)", "Page packs: 100 pages $4, 500 pages $15"] },
];
