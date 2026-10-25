import { UPLOAD_LIMIT_MB } from "@/lib/plans";

export type GuideIconName = "atom" | "cards" | "notion" | "lecture";
export type GuideExample =
  | { kind: "basic"; front: string; back: string; source: string }
  | { kind: "cloze"; text: string; source: string };
export type GuideStep = { title: string; text: string };
export type Guide = {
  slug: string;
  title: string;
  description: string;
  minutes: number;
  icon: GuideIconName;
  intro: string;
  steps: GuideStep[];
  tip: string;
  examples: GuideExample[];
  snippet?: "cardtype" | "notion" | "result";
  related: string[];
  faq?: [string, string][];
};

export const GUIDES: Guide[] = [
  {
    slug: "atomic-anki-cards",
    title: "How to make atomic Anki cards (one fact per card)",
    description: "What atomic flashcards are, why they beat multi-fact cards for spaced repetition, and a checklist for writing them.",
    minutes: 4,
    icon: "atom",
    intro: "An atomic card tests one fact. Anki stores a single rating for each card, whether you use the older SM-2 scheduler or FSRS. If one card bundles three facts and you miss one, Again or Good applies to all three.",
    steps: [
      { title: "Write one answer", text: "A Basic back is a short phrase. If you can put “and” between two answers, they are two cards." },
      { title: "Use one Cloze deletion", text: "In Anki, every {{c1::…}} on a note is hidden together on one card. {{c2::…}} becomes a second card from the same note. One fact needs one deletion." },
      { title: "Keep a pair that is one fact", text: "“Singer and Nicolson” or a range such as “20 to 25%” is a single answer. Splitting it makes a card you cannot answer from the cue." },
      { title: "Drop a trivial card", text: "If the answer is obvious from the front, or the card is yes or no, delete it. Anki will still schedule it, and the review is wasted." },
      { title: "Keep the context short", text: "Leave only the clause that makes the blank meaningful, usually under about 20 words. Extra sentences become extra things to fail." },
      { title: "Keep the source line", text: "Notes2Deck stores the line the fact came from on the card. In Anki that line is the Source field, so you can check the card against the notes." },
    ],
    tip: "A list of three molecules is three cards that share the same context, not one card whose back is “O2, CO2, N2”.",
    examples: [
      { kind: "basic", front: "Who proposed the fluid mosaic model, and in what year?", back: "Singer and Nicolson, 1972", source: "fluid mosaic model proposed by Singer and Nicolson in 1972" },
      { kind: "cloze", text: "Small nonpolar molecules like {{c1::oxygen}}, CO2, and N2 cross the plasma membrane freely.", source: "Small nonpolar molecules like oxygen, CO2, and N2 cross the plasma membrane freely." },
    ],
    related: ["cloze-vs-basic-cards", "lecture-notes-to-anki"],
    faq: [
      ["What is an atomic flashcard?", "A flashcard that tests exactly one fact, with a single Cloze deletion or a short Basic back."],
      ["Why do atomic cards work better in Anki?", "Anki schedules cards, not the facts inside them. One fact per card means a forgotten fact gets its own Again, instead of hiding behind facts you already know."],
    ],
  },
  {
    slug: "cloze-vs-basic-cards",
    title: "Cloze vs Basic cards in Anki: which to use",
    description: "When to use cloze deletions and when to use Basic cards, with examples and common mistakes.",
    minutes: 4,
    icon: "cards",
    intro: "Anki’s Cloze note type hides part of a sentence. Anki’s Basic note type shows a front and asks for the back. Notes2Deck writes both, and the deck names them Notes2Deck Cloze and Notes2Deck Basic.",
    steps: [
      { title: "Choose Cloze for a sentence-shaped fact", text: "Definitions, dates, numbers, and names already sit in a sentence. A deletion keeps the wording you want to remember, such as a formula like MR = MC." },
      { title: "Choose Basic for a cue that is not in the sentence", text: "“What does the Na+/K+ pump move per ATP?” is a question you wrote. The notes never asked it. That is a Basic front, with a short back." },
      { title: "Pick the card type on the Try page", text: "Cloze is the default. Basic is the other choice in the card-type menu. Paid plans can request both note types in one deck. That option is marked beta." },
      { title: "Expect one card from a Basic note", text: "Notes2Deck Basic has a single card template. It does not add the reversed “Back → Front” card that Anki’s “Basic (and reversed card)” note type adds. A Cloze note with c1 and c2 produces two cards." },
    ],
    tip: "Three different deletions on one note (c1, c2, c3) are three sibling cards, still one sentence studied three ways. For one fact, use a single deletion. The same cloze number, repeated, hides every copy on one card.",
    examples: [
      { kind: "cloze", text: "Aquaporins were discovered by {{c1::Peter Agre}}.", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
      { kind: "basic", front: "What does the Na+/K+ pump move per ATP?", back: "3 Na+ out and 2 K+ in", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
    ],
    snippet: "cardtype",
    related: ["atomic-anki-cards", "lecture-notes-to-anki"],
    faq: [
      ["Are Cloze cards better than Basic cards?", "Neither is always better. Cloze is faster when the fact is already a sentence. Basic is better when you need to recall an answer from a cue you wrote."],
    ],
  },
  {
    slug: "notion-to-anki",
    title: "Notion to Anki: turn a Notion page into flashcards",
    description: "How to convert Notion notes into an Anki deck: export options, publishing a page, and keeping one fact per card.",
    minutes: 3,
    icon: "notion",
    intro: "Notes2Deck can read a Notion page that has been published to the web. A private page stays in your workspace until Notion’s own integration is available. Until then, publish the page or paste the text.",
    steps: [
      { title: "Publish the page", text: "In Notion, open the page, choose Share, then Publish, and turn on Publish to web. Copy the notion.so or notion.site link. A link that is only shared with people in your workspace is not public." },
      { title: "Import it on the Try page", text: "Full docs includes the Notion field. Paste the public link and choose Import. The field is labeled Notion, with a Beta tag. Headings, bullets, quotes, and tables come through as text." },
      { title: "Or paste, on any plan", text: "Select the page in Notion, copy, and paste into the notes box. The free demo accepts about 1,500 characters. Longer notes need Paste or Full docs." },
      { title: "Or export Markdown", text: "Notion’s Export → Markdown & CSV writes an .md file. Upload that file on Full docs, or paste it. Images in the export are not turned into cards." },
    ],
    tip: "A to-do is imported as a bullet, so remove checklist items you do not want to study. Images, files, and embeds are skipped. Each card still keeps the line it came from.",
    examples: [
      { kind: "cloze", text: "The fluid mosaic model was proposed by {{c1::Singer and Nicolson}} in 1972.", source: "fluid mosaic model proposed by Singer and Nicolson in 1972" },
      { kind: "basic", front: "What is an aquaporin?", back: "A water channel", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
    ],
    snippet: "notion",
    related: ["lecture-notes-to-anki", "atomic-anki-cards"],
    faq: [
      ["Can I import a private Notion page?", "Not yet. Publish the page to the web and paste its link, or copy the content into the notes box."],
    ],
  },
  {
    slug: "lecture-notes-to-anki",
    title: "Turn lecture notes into an Anki deck in minutes",
    description: "A practical workflow for converting messy lecture notes, slides and PDFs into accurate Anki flashcards.",
    minutes: 4,
    icon: "lecture",
    intro: "Messy lecture notes are enough. Notes2Deck expands shorthand on the card (w/ becomes with, bc becomes because) and keeps your original line in the Source field, so you can see what the card was made from.",
    steps: [
      { title: "Bring the notes in", text: "Paste them, or on Full docs upload a PDF, .txt, or .md file. The PDF has to contain selectable text. A scan, which is a picture of a page, is not read." },
      { title: "Stay inside the plan limit", text: `The free demo is about 1,500 characters. Paste allows 20,000 characters per deck and 10 decks a day. Full docs allows 150,000 characters per deck, 50 pages, and draws from a monthly allowance of 300 pages (3,000 characters each). PDFs can be up to ${UPLOAD_LIMIT_MB} MB and 50 pages; split longer documents into parts.` },
      { title: "Generate, then read the coverage line", text: "Choose Cloze or Basic and make the deck. The result line reports how many of your lines got at least one card. A heading, a date, or “see slide 12” often stays uncovered. That gap is expected." },
      { title: "Import the .apkg", text: "On Anki desktop, double-click the file or use File → Import. AnkiDroid and AnkiMobile open an .apkg as well. The note type in the deck is Notes2Deck Cloze or Notes2Deck Basic." },
      { title: "Suspend a card you do not want", text: "In Anki’s browser, select the card and suspend it (the @ shortcut on desktop). Fix the source line in your notes if the fact was wrong, then generate again. An unchanged card is the same note on a later import, because its identity is the card text." },
    ],
    tip: "Notes2Deck Cloze and Notes2Deck Basic keep the same note type each time you import, so Anki does not add a second copy of those note types.",
    examples: [
      { kind: "cloze", text: "The Na+/K+ pump moves {{c1::3 Na+ out and 2 K+ in}} per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
      { kind: "basic", front: "Who discovered aquaporins?", back: "Peter Agre", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
    ],
    snippet: "result",
    related: ["atomic-anki-cards", "cloze-vs-basic-cards"],
    faq: [
      ["How do I import an .apkg into Anki?", "On Anki desktop, double-click the file or use File → Import. AnkiDroid and AnkiMobile can open an .apkg as well. The cards use the Notes2Deck Cloze or Notes2Deck Basic note type."],
    ],
  },
];

export const guide = (slug: string) => GUIDES.find((g) => g.slug === slug);
