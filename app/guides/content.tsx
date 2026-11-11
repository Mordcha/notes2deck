import { UPLOAD_LIMIT_MB, TIERS, CHARS_PER_PAGE, DOCS_PAGES_PER_MONTH, dollarsOf } from "@/lib/plans";
import { IMAGE_HELP } from "@/lib/image-help";

const uploadMb = `${UPLOAD_LIMIT_MB} MB`;
const pdfPages = TIERS.docs.maxPdfPages;
const deckChars = TIERS.docs.maxChars.toLocaleString();
const pageChars = CHARS_PER_PAGE.toLocaleString();
const freeChars = TIERS.free.maxChars.toLocaleString();
const docsPrice = dollarsOf("docs_month");
const pack100 = dollarsOf("pack_100");
const pack500 = dollarsOf("pack_500");

export type GuideIconName = "atom" | "cards" | "notion" | "lecture" | "pdf" | "slides" | "paper";
export type GuideExample =
  | { kind: "basic"; front: string; back: string; source: string }
  | { kind: "cloze"; text: string; source: string };
export type GuideFigure = { src: string; alt: string; width: number; height: number };
export type GuideStep = { title: string; text: string; figure?: GuideFigure };

const tryForm: GuideFigure = { src: "/guides/try-form-desktop.webp", alt: "Notes2Deck Try page form to paste notes and make a deck", width: 1280, height: 693 };
const tryPreview: GuideFigure = { src: "/guides/try-preview-desktop.webp", alt: "Deck result with coverage line and Download .apkg button", width: 1280, height: 693 };
const sampleCards: GuideFigure = { src: "/guides/sample-cards-desktop.webp", alt: "Sample Cloze and Basic cards from biology notes", width: 710, height: 460 };
const notionPublish: GuideFigure = { src: "/guides/notion-publish-desktop.webp", alt: "Notion Share Publish tab with Publish to web panel", width: 545, height: 345 };
const ankiImport: GuideFigure = { src: "/guides/anki-import-desktop.webp", alt: "How it works step 3: Import into Anki", width: 690, height: 190 };
export type GuidePart = { kind: "p"; text: string } | { kind: "ul"; items: string[] };
export type GuideBlock = { heading: string; text: string; parts?: GuidePart[] };
export type Guide = {
  slug: string;
  title: string;
  description: string;
  /** Document <title> only. The visible heading stays `title`. */
  metaTitle?: string;
  /** Meta description only. Guide cards and the page intro keep `description`. */
  metaDescription?: string;
  minutes: number;
  icon: GuideIconName;
  intro: string;
  preface?: GuideBlock;
  lead?: GuideBlock[];
  steps: GuideStep[];
  sections?: GuideBlock[];
  tail?: GuideBlock[];
  tip: string;
  tipsTitle?: string;
  tipItems?: string[];
  examples: GuideExample[];
  exampleFigure?: GuideFigure;
  snippet?: "cardtype" | "notion" | "result";
  close?: string;
  actions?: { href: string; label: string }[];
  related: string[];
  faq?: [string, string][];
};

export const GUIDES: Guide[] = [
  {
    slug: "pdf-to-anki",
    title: "PDF to Anki: turn a PDF into atomic flashcards",
    description: "How to turn a PDF into an Anki deck: what PDFs work, upload limits, what it costs on Full docs, and how each card keeps its source line.",
    minutes: 4,
    icon: "pdf",
    intro: "Notes2Deck reads the text inside a PDF and turns it into an Anki deck where each card tests one fact and keeps the line it came from. Lecture handouts, slide exports, review sheets, and journal articles all work, as long as the PDF has real text in it.",
    preface: {
      heading: "Check that your PDF has selectable text",
      text: "Open the PDF and try to highlight a sentence. If the words highlight, Notes2Deck can read them. If the whole page highlights as one picture, it is a scan. Scans are not read yet. Run the scan through your PDF app's text recognition (often called OCR) and save a new copy first.",
    },
    steps: [
      { title: "Pick the part you want to study", text: "A full 300-page textbook is not one deck. Choose a chapter, a lecture, or one paper. Smaller decks are easier to review and easier to fix." },
      { title: "Upload the PDF on Full docs", text: `On the Try page, choose Upload PDF / .txt / .md. Full docs takes PDFs up to ${uploadMb} and ${pdfPages} pages, and up to ${deckChars} characters per deck. Split longer files into parts.`, figure: tryForm },
      { title: "Add a focus if you want one", text: "The optional focus box takes a short hint, such as “drug mechanisms and doses only” or “skip the history section”." },
      { title: "Choose Cloze or Basic", text: "Cloze blanks a word or phrase in a sentence. Basic asks a short question. If you are not sure, read [Cloze vs Basic cards](/guides/cloze-vs-basic-cards)." },
      { title: "Make the deck and read the coverage line", text: "It shows how many cards you got and what share of your lines got at least one card. Running headers, page numbers, and figure captions often stay uncovered. That gap is expected.", figure: tryPreview },
      { title: "Import the .apkg", text: "Double-click the file with Anki open, or use File → Import on desktop. AnkiDroid and AnkiMobile open .apkg files too.", figure: ankiImport },
    ],
    sections: [
      { heading: "What a PDF costs on Full docs", text: `Full docs is ${docsPrice} a month for ${DOCS_PAGES_PER_MONTH} pages. A page here means ${pageChars} characters of extracted text, not a PDF page. A slide deck with a few words per slide uses far fewer pages than its page count. A dense two-column article uses more. The counter on the Try page shows the page cost before you make the deck. If you run out mid-month, page packs add 100 pages for ${pack100} or 500 pages for ${pack500}, and they do not expire.` },
    ],
    tipsTitle: "Tips for cleaner cards",
    tipItems: [
      "Cut what you will not study. Reference lists, appendices, and title pages add characters but not useful cards. Save only the pages you need with your PDF app's print or export option, then upload that file.",
      "Prefer the original over a printout. A PDF exported from Word, PowerPoint, or Google Docs has cleaner text than one printed and scanned.",
      "Tables come through as text. Each fact in a row becomes its own card, named by its row and column.",
      "Suspend, do not argue. If a card is not useful, suspend it in Anki (the @ shortcut on desktop). Every card keeps its Source line, so you can find the passage in the PDF in seconds.",
    ],
    tip: "Cut what you will not study. Reference lists, appendices, and title pages add characters but not useful cards.",
    examples: [
      { kind: "cloze", text: "The Na+/K+ pump moves {{c1::3 Na+ out and 2 K+ in}} per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
      { kind: "basic", front: "Who discovered aquaporins?", back: "Peter Agre", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
    ],
    snippet: "result",
    close: `The free demo takes about ${freeChars} characters of pasted text, which is enough to see the card style on one page of your PDF. Copy a page in, make a deck, and check the cards. When you want the whole file, Full docs adds PDF upload.`,
    actions: [
      { href: "/#pricing", label: `Get Full docs, ${docsPrice}/month` },
      { href: "/try", label: "Try a page free" },
    ],
    related: ["lecture-slides-to-anki", "research-paper-to-anki", "cloze-vs-basic-cards", "study-guide-to-anki"],
    faq: [
      ["Can Notes2Deck read a scanned PDF?", "Not yet. Use a PDF with selectable text, or run text recognition (OCR) in your PDF app first."],
      ["How many pages can one PDF have?", `Up to ${pdfPages} PDF pages and ${uploadMb} per upload, and up to ${deckChars} characters per deck. Split longer PDFs into parts.`],
      ["Does a 10-page PDF use 10 pages of my allowance?", `Not necessarily. Full docs counts ${pageChars} characters as one page, so a light slide PDF uses less and a dense article can use more.`],
    ],
  },
  {
    slug: "study-guide-to-anki",
    title: "Study guide to Anki: upload a study guide PDF of up to 50 pages",
    metaTitle: "Study guide to Anki: 50-page PDFs",
    description: "How to turn a study guide into an Anki deck: the 50-page upload limit, how to export and split a PDF, and what it costs on Full docs.",
    minutes: 7,
    icon: "pdf",
    intro: "A study guide is often the best thing to make cards from. Someone has already cut the course down to what matters. Notes2Deck reads the text in your study guide PDF and turns it into an Anki deck where each card tests one fact and keeps the line it came from. This works for exam review sheets in medicine, PA, NP, nursing, imaging, STEM, and any other course.",
    lead: [
      {
        heading: "The limits, up front",
        text: "Read these before you buy Full docs, so you know what fits.",
        parts: [
          { kind: "ul", items: [
            `**${pdfPages} pages per upload.** A PDF can have up to ${pdfPages} pages.`,
            `**${uploadMb} per upload.** Most text PDFs are far smaller than this.`,
            `**${deckChars} characters per deck.** That is about ${pdfPages} full pages of dense text.`,
            `**${DOCS_PAGES_PER_MONTH} pages a month on Full docs, for ${docsPrice}.** Here a page means ${pageChars} characters of extracted text, not a PDF page.`,
            "**Selectable text only.** Scanned pages are not read yet.",
          ] },
          { kind: "p", text: "Paste plans work differently: they take pasted text only, not file uploads. See [Pricing](/pricing) for every plan side by side." },
          { kind: "p", text: `Most study guides fit inside ${pdfPages} pages. A unit review, a midterm guide, or a block exam outline is usually 5 to 40 pages. If yours is longer, split it. That is covered below.` },
        ],
      },
      {
        heading: "Why 50 pages is a good size",
        text: `${pdfPages} pages of dense text is about ${deckChars} characters. That is roughly 37,000 tokens of input for the model, before any instructions are added. It is a lot of text to read closely, line by line. Keeping each upload to one section means every line gets checked for something worth a card. It also gives you a deck you can review and fix in one sitting.`,
        parts: [
          { kind: "p", text: "The less filler you send, the better. Title pages, tables of contents, and blank answer boxes add characters but not cards." },
        ],
      },
      {
        heading: "Prepare your PDF",
        text: "First, check that the PDF has real text. Open it and try to highlight a sentence. If the words highlight, Notes2Deck can read them. If the whole page highlights as one picture, it is a scan. Run text recognition (OCR) in your PDF app and save a new copy first.",
        parts: [
          { kind: "p", text: "If your study guide is not a PDF yet, or you only want some of its pages, export one. Any of these work:" },
          { kind: "ul", items: [
            `**Your browser.** Open the file or page, choose Print, and set the destination to **Save as PDF**. In the Pages box, type a range such as 1-${pdfPages} to save only those pages. On a Mac, you can also use the PDF button in the print dialog.`,
            "**Microsoft Word.** Choose File → Save As (or Export) and pick PDF. Under Options, you can set a page range.",
            "**PDF24.** A free PDF toolkit for Windows and the web. Use its Split or Extract pages tool to save the pages you want.",
            "**Sejda.** An online PDF editor. Use Split or Extract pages, then download the new file. The free version has daily limits.",
            "**PDFgear.** A free PDF app for Windows, Mac, and mobile. Use Split or Extract pages, or Print to PDF with a page range.",
          ] },
          { kind: "p", text: "Export from the original file when you can. A PDF saved from Word, Google Docs, or PowerPoint has cleaner text than one that was printed and scanned." },
        ],
      },
    ],
    steps: [
      { title: "Pick one section.", text: "Choose a unit, a chapter, or the part of the guide for one exam. Smaller decks are easier to review and easier to fix." },
      { title: "Trim what you will not study.", text: "Save only the pages you need. Leave out the cover, the table of contents, and answer keys you do not want as cards." },
      { title: "Upload the PDF on Full docs.", text: "On the [Try page](/try), choose Upload PDF / .txt / .md. The counter shows the page cost before you make the deck." },
      { title: "Add a focus if you want one.", text: "The optional focus box takes a short hint, such as “definitions and formulas only” or “skip the practice questions”." },
      { title: "Choose Cloze or Basic.", text: "Cloze blanks a word or phrase in a sentence. Basic asks a short question. If you are not sure, read [Cloze vs Basic cards](/guides/cloze-vs-basic-cards)." },
      { title: "Make the deck and read the coverage line.", text: "It shows how many cards you got and what share of your lines got at least one card. Headers, page numbers, and blank prompts often stay uncovered. That gap is expected." },
      { title: "Import the .apkg.", text: "Double-click the file with Anki open, or use File → Import. AnkiDroid and AnkiMobile open .apkg files too." },
    ],
    sections: [
      {
        heading: "When your study guide is over 50 pages",
        text: `Split it into parts of up to ${pdfPages} pages each, and upload each part as its own deck.`,
        parts: [
          { kind: "ul", items: [
            "**Split by section when you can.** A 90-page guide with three units becomes three uploads, one per unit. Each deck then matches a topic you can study on its own.",
            `**If there are no clear sections, split at ${pdfPages}.** Export pages 1-${pdfPages}, then 51-100, and so on. Use the full ${pdfPages} when you can. Fewer, larger parts mean fewer decks to manage.`,
            "**Name the files in order,** such as cardio-guide-part1.pdf and cardio-guide-part2.pdf, so you know which part you have done.",
          ] },
          { kind: "p", text: "Each part uses pages from your monthly allowance based on its characters. A 100-page guide split in two costs about the same as the whole guide would." },
        ],
      },
    ],
    tipsTitle: "Tips for cleaner cards",
    tipItems: [
      "**Delete the questions, keep the answers.** If your guide has blank practice questions, cut them or fill them in first. A blank line has no fact to test.",
      "**Tables come through as text.** Each fact in a row becomes its own card, named by its row and column.",
      "**Light pages cost less.** A sparse outline with a few words per page uses far fewer pages of your allowance than its PDF page count.",
      "**Suspend, do not argue.** If a card is not useful, suspend it in Anki. Every card keeps its Source line, so you can find the passage in your guide in seconds.",
    ],
    tip: "Delete the questions, keep the answers. If your guide has blank practice questions, cut them or fill them in first. A blank line has no fact to test.",
    tail: [
      {
        heading: "Example",
        text: "A 42-page midterm study guide for a physiology course has a cover page, a 2-page table of contents, and 6 pages of blank practice questions. Save pages 4-36 only and upload that file. The deck covers the content pages, and the coverage line tells you how many of those lines got a card.",
        parts: [
          { kind: "p", text: "A 120-page board review outline is too big for one upload. Split it by system into three PDFs of about 40 pages each, and make one deck per system." },
          { kind: "p", text: `Not sure yet? The free demo on the [Try page](/try) takes about ${freeChars} characters of pasted text. Copy one page of your guide in and check the card style before you upgrade.` },
        ],
      },
    ],
    examples: [
      { kind: "cloze", text: "The Na+/K+ pump moves {{c1::3 Na+ out and 2 K+ in}} per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
      { kind: "basic", front: "Who discovered aquaporins?", back: "Peter Agre", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
    ],
    snippet: "result",
    actions: [
      { href: "/#pricing", label: `Get Full docs, ${docsPrice}/month` },
      { href: "/try", label: "Try a page free" },
    ],
    related: ["pdf-to-anki", "lecture-notes-to-anki", "lecture-slides-to-anki", "cloze-vs-basic-cards", "atomic-anki-cards"],
    faq: [
      ["How many pages can one study guide PDF have?", `Up to ${pdfPages} PDF pages and ${uploadMb} per upload, and up to ${deckChars} characters per deck. Split longer guides into parts.`],
      ["Does a 30-page guide use 30 pages of my allowance?", `Not necessarily. Full docs counts ${pageChars} characters as one page. A sparse outline uses less, and a dense guide can use more. The Try page shows the cost before you make the deck.`],
      ["My guide is 80 pages. What should I do?", "Split it into two files, such as by unit, or pages 1-50 and 51-80. Upload each one as its own deck."],
      ["Can I upload a scanned study guide?", "Not yet. Use a PDF with selectable text, or run text recognition (OCR) in your PDF app first."],
      ["Do I need Full docs to use a study guide?", "To upload a PDF, yes. If you can copy the text out of your guide, the Paste plans take pasted text instead. See [Pricing](/pricing) for the limits on each plan."],
      ["Will it make up facts that are not in my guide?", "No. Every card keeps the line it came from, and cards whose answer is not in that line are dropped."],
    ],
  },
  {
    slug: "lecture-slides-to-anki",
    title: "Lecture slides to Anki: PowerPoint, Google Slides and Keynote",
    metaTitle: "Lecture slides to Anki from PowerPoint",
    description: "Export PowerPoint, Google Slides or Keynote slides as a PDF, speaker notes included, and turn them into an Anki deck of one-fact cards.",
    minutes: 4,
    icon: "slides",
    intro: "Most lecture slides already live in PowerPoint, Google Slides, or Keynote. Export them as a PDF, upload the PDF to Notes2Deck, and you get an Anki deck where each card tests one fact from a slide and keeps the slide text it came from.",
    preface: {
      heading: "Why slides make good decks",
      text: "Slides are short on words and heavy on facts: a heading, three bullets, a number. That is close to what a good Anki card needs. Because Notes2Deck bills by characters of text and not by slide, a long lecture often costs only a few pages of your Full docs allowance. For example, a 40-slide lecture with about 150 characters per slide is about 6,000 characters, or 2 pages.",
    },
    steps: [
      { title: "Export the slides as a PDF", text: "PowerPoint: File → Export (or Save As) → PDF. To include your speaker notes, choose the Notes Pages layout in the options. Google Slides: File → Download → PDF document. For speaker notes, use File → Print settings and preview, choose 1 slide with notes, then download as PDF. Keynote: File → Export To → PDF, and tick Include presenter notes if you want them. If your teacher only shares the slides as a PDF, skip this step. If they only share images or a scanned handout, the text cannot be read yet." },
      { title: "Upload on Full docs", text: `On the Try page, choose Upload PDF / .txt / .md. Full docs takes PDFs up to ${uploadMb} and ${pdfPages} pages. A 120-slide course block is three uploads: split by lecture, which also gives you tidier decks.`, figure: tryForm },
      { title: "Tell it what matters", text: "Use the optional focus box for a short hint, such as “mechanisms and side effects” or “skip the learning objectives slide”. Then choose Cloze or Basic. Cloze works well for slide bullets. Basic works well for “what is” and “why” questions." },
      { title: "Read the coverage line, then import", text: "The result line shows how many cards you got and what share of your lines got at least one card. Slide titles, “Questions?”, and dates usually stay uncovered, and that is fine. Download the .apkg and double-click it with Anki open, or use File → Import. AnkiDroid and AnkiMobile open it too.", figure: tryPreview },
    ],
    tipsTitle: "Tips for slide decks",
    tipItems: [
      "Diagrams are not read. If a slide is only a picture, add a line in the speaker notes that states the fact, then export with notes.",
      "One lecture, one deck. It keeps review sessions short and makes it easy to suspend a whole topic later.",
      "Keep the source. Every card shows the slide line it came from, so when a card looks odd you can find the slide in seconds.",
      "Re-export after edits. An unchanged card keeps the same identity on a later import, so fixing one slide does not duplicate the rest of the deck.",
    ],
    tip: "Diagrams are not read. If a slide is only a picture, add a line in the speaker notes that states the fact, then export with notes.",
    examples: [
      { kind: "cloze", text: "The fluid mosaic model was proposed by {{c1::Singer and Nicolson}} in 1972.", source: "fluid mosaic model proposed by Singer and Nicolson in 1972" },
      { kind: "basic", front: "What is an aquaporin?", back: "A water channel", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
    ],
    snippet: "result",
    close: `Paste the text from three or four slides into the free demo to see the card style. When you want the whole lecture in one go, Full docs adds PDF upload and ${DOCS_PAGES_PER_MONTH} pages a month.`,
    actions: [
      { href: "/#pricing", label: `Get Full docs, ${docsPrice}/month` },
      { href: "/try", label: "Try a few slides free" },
    ],
    related: ["pdf-to-anki", "lecture-notes-to-anki"],
    faq: [
      ["Can I upload a .pptx file directly?", "Not yet. Export it as a PDF first; it takes about ten seconds in PowerPoint, Google Slides, or Keynote."],
      ["Are my speaker notes used?", "Yes, if you export a PDF that includes them. Notes Pages in PowerPoint, 1 slide with notes in Google Slides, and Include presenter notes in Keynote."],
      ["What about images and charts?", "Text inside a picture is not read. Write the key fact in the notes or on the slide, then export again."],
    ],
  },
  {
    slug: "research-paper-to-anki",
    title: "Research paper to Anki: flashcards from a journal article PDF",
    metaTitle: "Research paper to Anki from a PDF",
    description: "Turn a journal article PDF into Anki cards for key findings, numbers and definitions, each tied to the sentence in the paper. For medical, PA, NP, nursing, STEM, and other students.",
    metaDescription: "Turn a journal article PDF into Anki cards for key findings, numbers, and definitions, each tied to a sentence in the paper.",
    minutes: 4,
    icon: "paper",
    intro: "A journal article is dense, and most of it is gone a week after you read it. Notes2Deck turns the article PDF into an Anki deck where each card tests one finding, number, or definition, and every card keeps the sentence from the paper it came from. You can check any card against the source in seconds, and nothing that is not in the paper is added.",
    preface: {
      heading: "Who this is for",
      text: "Medical students, PA students, NP students, nursing students, and students in STEM and other fields reading assigned papers want the key numbers to stick: effect sizes, doses, cutoffs, formulas, inclusion criteria, and named studies. The same goes for residents keeping up with guidelines and anyone in a journal club.",
    },
    steps: [
      { title: "Get the PDF with selectable text", text: "The publisher PDF or the version from your library is best. Try to highlight a sentence; if it highlights, Notes2Deck can read it. Scanned copies are not read yet." },
      { title: "Trim the parts you will not study", text: "References, author disclosures, and supplementary tables add characters without useful cards. Save only the pages you need with your PDF app's print or export option." },
      { title: "Upload on Full docs", text: `On the Try page, choose Upload PDF / .txt / .md. PDFs can be up to ${uploadMb} and ${pdfPages} pages, and a deck can hold up to ${deckChars} characters.`, figure: tryForm },
      { title: "Set a focus", text: "The optional focus box takes a short hint, such as “primary outcome, hazard ratios, adverse events” or “methods and inclusion criteria only”." },
      { title: "Choose Cloze or Basic", text: "Cloze is quick for numbers and names in a sentence. Basic is good for “what did the trial compare” style questions." },
      { title: "Check the coverage line, then import", text: "It shows how many cards you got and what share of lines got at least one card. Headers, figure labels, and affiliations usually stay uncovered. Double-click the .apkg with Anki open, or use File → Import.", figure: tryPreview },
    ],
    sections: [
      { heading: "What a paper costs on Full docs", text: `Full docs is ${docsPrice} a month for ${DOCS_PAGES_PER_MONTH} pages, where a page is ${pageChars} characters of extracted text. A typical 8 to 12 page article with the references trimmed is often 30,000 to 50,000 characters, about 10 to 17 pages, so a month covers roughly 15 to 30 papers depending on length. The counter on the Try page shows the cost before you make the deck. Page packs add 100 pages for ${pack100} or 500 pages for ${pack500} if you need more, and they do not expire.` },
    ],
    tipsTitle: "Tips for research papers",
    tipItems: [
      "Numbers stay exact. A card is kept only if its answer appears in the source sentence, so “HR 0.74 (95% CI 0.65 to 0.85)” stays as written.",
      "One paper, one deck. Name the deck after the first author and year, and suspend the whole deck when the paper is superseded.",
      "Abstract first. If you only have time for one pass, upload the abstract and results pages. That is where most of the testable facts are.",
      "Tables work. Each cell becomes a card that names its row and column, which suits baseline characteristics and outcome tables.",
    ],
    tip: "Numbers stay exact. A card is kept only if its answer appears in the source sentence.",
    examples: [
      { kind: "cloze", text: "Small nonpolar molecules ({{c1::O2}}, CO2, N2) cross the plasma membrane easily.", source: "selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily" },
      { kind: "basic", front: "What does the Na+/K+ pump move per ATP?", back: "3 Na+ out and 2 K+ in", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
    ],
    snippet: "result",
    close: `Copy the abstract into the free demo, which takes about ${freeChars} characters, and see what the cards look like. For the full paper, Full docs adds PDF upload.`,
    actions: [
      { href: "/#pricing", label: `Get Full docs, ${docsPrice}/month` },
      { href: "/try", label: "Try the abstract free" },
    ],
    related: ["pdf-to-anki", "atomic-anki-cards"],
    faq: [
      ["Will it make up facts from the paper?", "No. Each card keeps the sentence it came from, and cards whose answer is not in that sentence are dropped."],
      ["Can I upload a paper longer than 50 pages?", `Split it into parts. Each upload can be up to ${pdfPages} PDF pages and ${deckChars} characters.`],
      ["Does it read figures?", `No. Text inside an image is not read. Facts stated in the text and tables are. ${IMAGE_HELP}`],
    ],
  },
  {
    slug: "atomic-anki-cards",
    title: "How to make atomic Anki cards (one fact per card)",
    metaTitle: "Atomic Anki cards: one fact per card",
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
    exampleFigure: sampleCards,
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
    exampleFigure: sampleCards,
    snippet: "cardtype",
    related: ["atomic-anki-cards", "lecture-notes-to-anki"],
    faq: [
      ["Are Cloze cards better than Basic cards?", "Neither is always better. Cloze is faster when the fact is already a sentence. Basic is better when you need to recall an answer from a cue you wrote."],
    ],
  },
  {
    slug: "notion-to-anki",
    title: "Notion to Anki: turn a Notion page into flashcards",
    metaTitle: "Notion to Anki: a public page to cards",
    description: "How to convert Notion notes into an Anki deck: export options, publishing a page, and keeping one fact per card.",
    minutes: 3,
    icon: "notion",
    intro: "Notes2Deck can read a Notion page that has been published to the web. A private page stays in your workspace until Notion’s own integration is available. Until then, publish the page or paste the text.",
    steps: [
      { title: "Publish the page", text: "In Notion, open the page, choose Share, then Publish, and turn on Publish to web. Copy the notion.so or notion.site link. A link that is only shared with people in your workspace is not public.", figure: notionPublish },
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
      { title: "Bring the notes in", text: "Paste them, or on Full docs upload a PDF, .txt, or .md file. The PDF has to contain selectable text. A scan, which is a picture of a page, is not read. See [PDF to Anki](/guides/pdf-to-anki).", figure: tryForm },
      { title: "Stay inside the plan limit", text: `The free demo is about 1,500 characters. Paste monthly allows 20,000 characters per deck and 10 decks a day. A day pass is 5 decks in 24 hours. Full docs allows 150,000 characters per deck, 50 pages, and draws from a monthly allowance of 300 pages (3,000 characters each). PDFs can be up to ${UPLOAD_LIMIT_MB} MB and 50 pages; split longer documents into parts.` },
      { title: "Generate, then read the coverage line", text: "Choose Cloze or Basic and make the deck. The result line reports how many of your lines got at least one card. A heading, a date, or “see slide 12” often stays uncovered. That gap is expected.", figure: tryPreview },
      { title: "Import the .apkg", text: "On Anki desktop, double-click the file or use File → Import. AnkiDroid and AnkiMobile open an .apkg as well. The note type in the deck is Notes2Deck Cloze or Notes2Deck Basic.", figure: ankiImport },
      { title: "Suspend a card you do not want", text: "In Anki’s browser, select the card and suspend it (the @ shortcut on desktop). Fix the source line in your notes if the fact was wrong, then generate again. An unchanged card is the same note on a later import, because its identity is the card text." },
    ],
    tip: "Notes2Deck Cloze and Notes2Deck Basic keep the same note type each time you import, so Anki does not add a second copy of those note types.",
    examples: [
      { kind: "cloze", text: "The Na+/K+ pump moves {{c1::3 Na+ out and 2 K+ in}} per ATP.", source: "Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP" },
      { kind: "basic", front: "Who discovered aquaporins?", back: "Peter Agre", source: "aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)" },
    ],
    snippet: "result",
    related: ["pdf-to-anki", "atomic-anki-cards", "cloze-vs-basic-cards", "study-guide-to-anki"],
    faq: [
      ["How do I import an .apkg into Anki?", "On Anki desktop, double-click the file or use File → Import. AnkiDroid and AnkiMobile can open an .apkg as well. The cards use the Notes2Deck Cloze or Notes2Deck Basic note type."],
    ],
  },
];

export const guide = (slug: string) => GUIDES.find((g) => g.slug === slug);
