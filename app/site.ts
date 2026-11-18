import type { Metadata } from "next";
import { TIERS, DOCS_PAGES_PER_MONTH, PASTE_CHARS_PER_MONTH, DAY_PASS_DECKS, CHARS_PER_PAGE, UPLOAD_LIMIT_MB, dollarsOf } from "@/lib/plans";
import { CONTACT } from "./legal";
import { IMAGE_HELP } from "../lib/image-help";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://notes2deck.com";
export const SOCIAL_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: "Notes2Deck: turn pasted notes into atomic Anki decks" };

/** Page-level Open Graph. A page openGraph object replaces the root one, including its image, so every secondary page sets both url and image. */
export function socialMeta(path: string, title: string, description: string, type: "website" | "article" = "website"): Pick<Metadata, "openGraph" | "twitter"> {
  const shareTitle = title.includes(NAME) ? title : `${title} | ${NAME}`;
  return {
    openGraph: { type, url: `${SITE_URL}${path}`, siteName: NAME, title: shareTitle, description, images: [SOCIAL_IMAGE] },
    twitter: { card: "summary_large_image", title: shareTitle, description, images: [{ url: "/twitter-image", alt: SOCIAL_IMAGE.alt }] },
  };
}
export const NAME = "Notes2Deck";
export const TAGLINE = "Anki decks from pasted notes, PDFs, and public Notion pages";
// Document title only. The homepage heading is written in app/page.tsx and does not use this.
export const HOME_TITLE = "Notes2Deck: Anki from notes, PDFs, Notion";
export const DESCRIPTION =
  "Notes2Deck turns pasted notes, PDFs, and public Notion pages into an Anki deck of atomic flashcards, each tied to a source line.";
// Homepage #faq, in reading order. Four tiers, A to Z inside each tier. FAQPage JSON-LD uses this same array.
export const FAQ: [string, string][] = [
  // 1. Deciding to try
  ["Is there a free trial?", "Yes. The free demo on the Try page converts up to about 1,500 characters, with a small hourly limit."],
  ["What can I put in?", "Paste text on every plan. Full docs also accepts a PDF with selectable text, a .txt or .md file, or a link to a Notion page published to the web. Scanned PDFs and private Notion workspaces aren't supported yet."],
  ["What does Notes2Deck do?", "You give it pasted notes, a PDF, or a public Notion page and get an Anki .apkg of Cloze or Basic flashcards. Each card tests one fact and cites the line it came from."],
  ["Which PDFs work? What about scanned PDFs?", "PDFs with selectable text work (if you can highlight and copy words in your PDF reader, it'll work). Scanned PDFs and photos of pages are images, not text, so they aren't supported yet. Workaround: run OCR first (many PDF apps can) or paste the text into Paste. Private Notion workspaces aren't supported; publish the page to the web first."],
  // 2. Card quality and using the deck
  ["Are images included?", IMAGE_HELP],
  ["Does it cover the whole document?", "Yes. The engine checks which lines of your notes are covered by at least one card and reports the coverage percentage."],
  ["How do I get the deck into Anki?", "Download the .apkg and double-click it, or in Anki use File → Import. It works in Anki desktop, AnkiDroid and AnkiMobile. To get it on your phone, import on desktop and sync with AnkiWeb. Importing again won't wipe your review history."],
  ["What card styles are there?", "Cloze (fill-in-the-blank) and Basic. Every card keeps the source line it came from."],
  ["What does \"atomic\" mean?", "Each card tests exactly one fact. List items become separate Cloze cards that keep the full sentence with one item blanked. A Basic card asks for one short answer."],
  ["Why one fact per card? Can I edit cards?", "Cards that test one fact are faster to review and easier to remember, so long notes become many short cards. Each card keeps the source line it came from and nothing is invented. Want to merge, reword or delete a card? Edit it in Anki like any other card (Browse > select card > edit)."],
  ["Will it make things up?", "No. Every card is tied to a source line copied verbatim from your notes, and cards whose answer can't be found in that line are dropped automatically."],
  // 3. Price and plans
  ["Can I get a refund?", `Yes, once: your first subscription charge is refundable within 7 days of that charge. Later renewals aren't refunded, and day passes aren't refundable. An unused page pack is refundable within 7 days of purchase if none of the pages have been used. Email ${CONTACT} from your account email and include the date of the charge, and we'll review it against the terms above. Tip: try the free demo first so you know it fits your notes.`],
  ["How are pages counted?", `By characters, for pasted text and uploaded files alike: every ${CHARS_PER_PAGE.toLocaleString()} characters is one page, rounded up per deck. A PDF's own page count doesn't change the bill.`],
  ["How is usage counted?", `By characters, not files. Paste counts the characters you paste; Full docs counts pages at ${CHARS_PER_PAGE.toLocaleString()} characters a page. Failed Full docs jobs return their pages automatically within an hour.`],
  ["How long can my document be?", `Up to ${TIERS.free.maxChars.toLocaleString()} characters free, ${TIERS.paste.maxChars.toLocaleString()} characters per deck on Paste, and ${TIERS.docs.maxChars.toLocaleString()} characters (${Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE)} pages) per deck on Full docs. A PDF can be up to ${UPLOAD_LIMIT_MB} MB and ${TIERS.docs.maxPdfPages} pages; split longer documents into parts. Long documents are processed in sections and merged into one deck.`],
  ["How much does it cost?", `Paste: ${dollarsOf("paste_day")} for a day pass (24 hours, ${DAY_PASS_DECKS} decks) or ${dollarsOf("paste_month")}/month (${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month). Full docs: ${dollarsOf("docs_month")}/month for ${DOCS_PAGES_PER_MONTH} pages, with PDF uploads, public Notion pages and extra page packs.`],
  ["If I cancel, do I lose access right away?", "No. Cancelling stops the next renewal; you keep your plan and its remaining monthly allowance until the end of the period you paid for. Decks you've already downloaded are yours to keep in Anki forever."],
  ["Paste, Full docs, or a day pass — which do I need?", `Day pass (${dollarsOf("paste_day")}): 24 hours, ${DAY_PASS_DECKS} decks, pasted text — good for one study session before an exam. Paste (${dollarsOf("paste_month")}/month): pasted text, ${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month. Full docs (${dollarsOf("docs_month")}/month): everything in Paste plus PDF, .txt/.md uploads and public Notion pages, ${DOCS_PAGES_PER_MONTH} pages a month (1 page = ${CHARS_PER_PAGE.toLocaleString()} characters), with optional page packs. If your notes are already text, Paste is enough.`],
  ["What are the plan limits?", `Free demo: ${TIERS.free.maxChars.toLocaleString()} characters per deck, ${TIERS.free.perDay} decks a day. Paste: ${TIERS.paste.maxChars.toLocaleString()} characters per deck and ${TIERS.paste.perDay} decks a day; a day pass includes ${DAY_PASS_DECKS} decks, and the monthly plan includes ${PASTE_CHARS_PER_MONTH.toLocaleString()} characters a month. Full docs: ${DOCS_PAGES_PER_MONTH} pages a month (plus any page packs), ${TIERS.docs.maxChars.toLocaleString()} characters (${Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE)} pages) per deck, ${TIERS.docs.perDay} decks a day, and PDF uploads up to ${UPLOAD_LIMIT_MB} MB and ${TIERS.docs.maxPdfPages} pages. Split longer documents into parts.`],
  // 4. Account, privacy and trust
  ["Do you keep my notes or use them for training?", "No. Notes are processed only to make your deck. They are not used to train models, and they are not kept beyond what's needed to generate that deck."],
  ["How do I manage billing?", "Go to Account and choose Manage billing to update your card, see invoices, switch plans, or cancel."],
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
      `PDFs up to ${UPLOAD_LIMIT_MB} MB and ${TIERS.docs.maxPdfPages} pages; split longer documents`,
      "Every deck billed by characters, PDFs included", `Up to ${TIERS.docs.perDay} decks a day`,
      `Page packs: 100 pages ${dollarsOf("pack_100")}, 500 pages ${dollarsOf("pack_500")}`] },
];
