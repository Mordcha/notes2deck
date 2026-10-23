import { TIERS, DOCS_PAGES_PER_MONTH, PASTE_CHARS_PER_MONTH, DAY_PASS_DECKS, CHARS_PER_PAGE, dollarsOf } from "@/lib/plans";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://notes2deck.com";
export const NAME = "Notes2Deck";
export const TAGLINE = "Anki decks from pasted notes, PDFs, and public Notion pages";
export const DESCRIPTION =
  "Notes2Deck turns pasted notes, PDFs, and public Notion pages into an Anki deck (.apkg) of truly atomic flashcards: one fact per card, each tied to a source line, no invented facts, full coverage of your document.";
export const FAQ: [string, string][] = [
  ["What does Notes2Deck do?", "You give it pasted notes, a PDF, or a public Notion page and get an Anki .apkg of Cloze or Basic flashcards. Each card tests one fact and cites the line it came from."],
  ["What does \"atomic\" mean?", "Each card tests exactly one fact. A list in one sentence stays one Cloze note, with a blank for each item. A Basic card has one short answer."],
  ["Will it make things up?", "No. Every card is tied to a source line copied verbatim from your notes, and cards whose answer can't be found in that line are dropped automatically."],
  ["Does it cover the whole document?", "Yes. The engine checks which lines of your notes are covered by at least one card and reports the coverage percentage."],
  ["How much does it cost?", `Paste: ${dollarsOf("paste_day")} for a day pass (24 hours, ${DAY_PASS_DECKS} decks) or ${dollarsOf("paste_month")}/month (${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month). Full docs: ${dollarsOf("docs_month")}/month for ${DOCS_PAGES_PER_MONTH} pages, with PDF uploads, public Notion pages and extra page packs.`],
  ["How are pages counted?", `By characters, for pasted text and uploaded files alike: every ${CHARS_PER_PAGE.toLocaleString()} characters is one page, rounded up per deck. A PDF's own page count doesn't change the bill.`],
  ["What are the plan limits?", `Free demo: ${TIERS.free.maxChars.toLocaleString()} characters per deck, ${TIERS.free.perDay} decks a day. Paste: ${TIERS.paste.maxChars.toLocaleString()} characters per deck and ${TIERS.paste.perDay} decks a day; a day pass includes ${DAY_PASS_DECKS} decks, and the monthly plan includes ${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month. Full docs: ${DOCS_PAGES_PER_MONTH} pages a month (plus any page packs), ${TIERS.docs.maxChars.toLocaleString()} characters (${Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE)} pages) per deck, ${TIERS.docs.perDay} decks a day, and PDF uploads up to ${TIERS.docs.maxUploadBytes / 1_000_000} MB and ${TIERS.docs.maxPdfPages} pages. Split longer documents into parts.`],
  ["Is there a free trial?", "Yes. The free demo on the Try page converts up to about 1,500 characters, with a small hourly limit."],
  ["What can I put in?", "Paste text on every plan. Full docs also accepts a PDF with selectable text, a .txt or .md file, or a link to a Notion page published to the web. Scanned PDFs and private Notion workspaces aren't supported yet."],
  ["What card styles are there?", "Cloze (fill-in-the-blank) and Basic. Every card keeps the source line it came from."],
  ["How do I import the deck into Anki?", "Download the .apkg and double-click it, or in Anki use File > Import. The same file works in Anki desktop, AnkiDroid, and AnkiMobile."],
  ["How long can my document be?", `Up to ${TIERS.free.maxChars.toLocaleString()} characters free, ${TIERS.paste.maxChars.toLocaleString()} characters per deck on Paste, and ${TIERS.docs.maxChars.toLocaleString()} characters (${Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE)} pages) per deck on Full docs. A PDF can be up to ${TIERS.docs.maxUploadBytes / 1_000_000} MB and ${TIERS.docs.maxPdfPages} pages; split longer documents into parts. Long documents are processed in sections and merged into one deck.`],
  ["Do you keep my notes or use them for training?", "No. Notes are processed only to make your deck. They are not used to train models, and they are not kept beyond what's needed to generate that deck."],
];
export const PRICING = [
  { name: "Paste", price: dollarsOf("paste_day"), period: "day pass", alt: `or ${dollarsOf("paste_month")}/month`,
    buy: [{ plan: "paste_day", label: `${dollarsOf("paste_day")} day pass` }, { plan: "paste_month", label: `${dollarsOf("paste_month")}/month` }],
    features: ["Paste notes, get an .apkg", "Cloze or Basic cards, source line on every card", "Coverage report",
      `Up to ${TIERS.paste.maxChars.toLocaleString()} characters per deck`, `Up to ${TIERS.paste.perDay} decks a day`,
      `Day pass: 24 hours, ${DAY_PASS_DECKS} decks`, `Monthly: ${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month (about ${PASTE_CHARS_PER_MONTH / CHARS_PER_PAGE} pages)`] },
  { name: "Full docs", price: dollarsOf("docs_month"), period: "per month", alt: `${DOCS_PAGES_PER_MONTH} pages / month (1 page = ${CHARS_PER_PAGE.toLocaleString()} characters)`,
    buy: [{ plan: "docs_month", label: "Get Full docs" }],
    features: ["Everything in Paste", "PDF, .txt and .md upload, public Notion pages",
      `Up to ${TIERS.docs.maxChars.toLocaleString()} characters (${Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE)} pages) per deck`,
      `PDFs up to ${TIERS.docs.maxUploadBytes / 1_000_000} MB and ${TIERS.docs.maxPdfPages} pages; split longer documents`,
      "Every deck billed by characters, PDFs included", `Up to ${TIERS.docs.perDay} decks a day`,
      `Page packs: 100 pages ${dollarsOf("pack_100")}, 500 pages ${dollarsOf("pack_500")}`] },
];
