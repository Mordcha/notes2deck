export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://notes2deck.com";
export const NAME = "Notes2Deck";
export const TAGLINE = "Anki decks from pasted notes, PDFs, and public Notion pages";
export const DESCRIPTION =
  "Notes2Deck turns pasted notes, PDFs, and public Notion pages into an Anki deck (.apkg) of truly atomic flashcards: one fact per card, each tied to a source line, no invented facts, full coverage of your document.";
export const FAQ: [string, string][] = [
  ["What does Notes2Deck do?", "You give it pasted notes, a PDF, or a public Notion page and get an Anki .apkg of cloze or question-and-answer flashcards. Each card tests one fact and cites the line it came from."],
  ["What does \"atomic\" mean?", "Each card tests exactly one fact. Lists are split into one card per item, and every card has a single cloze deletion or a short answer."],
  ["Will it make things up?", "No. Every card is tied to a source line copied verbatim from your notes, and cards whose answer can't be found in that line are dropped automatically."],
  ["Does it cover the whole document?", "Yes. The engine checks which lines of your notes are covered by at least one card and reports the coverage percentage."],
  ["How much does it cost?", "Paste tier: $1 for a day pass or $3/month. Full docs tier: $9/month for about 300 pages, with public Notion pages and extra page packs."],
  ["Is there a free trial?", "Yes. The free demo on the Try page converts up to about 1,500 characters, with a small hourly limit."],
  ["What can I put in?", "Paste text on every plan. Full docs also accepts a PDF with selectable text, a .txt or .md file, or a link to a Notion page published to the web. Scanned PDFs and private Notion workspaces aren't supported yet."],
  ["What card styles are there?", "Cloze (fill-in-the-blank) and question/answer. Paid plans can also ask for both in one deck. Every card keeps the source line it came from."],
  ["How do I import the deck into Anki?", "Download the .apkg and double-click it, or in Anki use File > Import. The same file works in Anki desktop, AnkiDroid, and AnkiMobile."],
  ["How long can my document be?", "Up to 1,500 characters free, 20,000 characters per deck on Paste, and 60,000 characters per deck on Full docs (long documents are processed in sections and merged into one deck)."],
  ["Do you keep my notes or use them for training?", "No. Notes are processed only to make your deck. They are not used to train models, and they are not kept beyond what's needed to generate that deck."],
];
export const PRICING = [
  { name: "Paste", price: "$1", period: "day pass", alt: "or $3/month", buy: [{ plan: "paste_day", label: "$1 day pass" }, { plan: "paste_month", label: "$3/month" }], features: ["Paste notes, get an .apkg", "Cloze or Q/A cards", "Source line on every card", "Coverage report"] },
  { name: "Full docs", price: "$9", period: "per month", alt: "about 300 pages / month", buy: [{ plan: "docs_month", label: "Get Full docs" }], features: ["Everything in Paste", "Long documents", "Public Notion pages", "Page packs: 100 pages $4, 500 pages $15"] },
];
