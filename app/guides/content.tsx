import type { ReactNode } from "react";
export type Guide = { slug: string; title: string; description: string; body: ReactNode; faq?: [string, string][] };

export const GUIDES: Guide[] = [
  { slug: "atomic-anki-cards", title: "How to make atomic Anki cards (one fact per card)",
    description: "What atomic flashcards are, why they beat multi-fact cards for spaced repetition, and a checklist for writing them.",
    body: <>
      <p>An <b>atomic card</b> tests exactly one fact. If you can get the card half right, it isn&apos;t atomic. Atomic cards matter in Anki because the scheduler can only rate the whole card: when a card bundles three facts and you forget one, you either fail all three or pass the one you forgot.</p>
      <h2>Checklist</h2><ol>
        <li><b>One answer.</b> A Q/A back is a short phrase, never a list or a sentence joined with &quot;and&quot;.</li>
        <li><b>One cloze deletion</b> per card. A list of three items becomes three cards, each keeping enough context.</li>
        <li><b>Keep inseparable pairs together.</b> &quot;Singer and Nicolson&quot; or a range like &quot;20 to 25%&quot; is one answer.</li>
        <li><b>No trivial cards.</b> If the answer is obvious from the question, delete the card.</li>
        <li><b>Short context.</b> Keep only the clause that gives the blank its meaning (under about 20 words).</li>
        <li><b>Cite the source.</b> Keep the line the fact came from, so you can check the card and find it again.</li></ol>
      <h2>Example</h2>
      <p>Notes: <i>&quot;small nonpolar molecules (O2, CO2, N2) cross easily&quot;</i>. Non-atomic: &quot;Which molecules cross easily? → O2, CO2, N2&quot;. Atomic: three cloze cards, one each for O2, CO2 and N2, with the same context.</p>
      <p>Notes2Deck applies this checklist automatically and drops any card whose answer isn&apos;t in its source line. <a href="/try">Try it on your notes</a>, or read <a href="/guides/cloze-vs-basic-cards">cloze vs basic cards</a>.</p></>,
    faq: [["What is an atomic flashcard?", "A flashcard that tests exactly one fact, with a single cloze deletion or a short single answer."],
          ["Why do atomic cards work better in Anki?", "Anki schedules whole cards. One fact per card means each fact gets its own review schedule, so forgotten facts are not hidden behind remembered ones."]] },

  { slug: "cloze-vs-basic-cards", title: "Cloze vs basic (Q/A) cards in Anki: which to use",
    description: "When to use cloze deletions and when to use question/answer cards, with examples and common mistakes.",
    body: <>
      <p><b>Cloze cards</b> hide part of a sentence: &quot;Aquaporins were discovered by {"{{"}c1::Peter Agre{"}}"}.&quot; <b>Basic cards</b> ask a question: &quot;Who discovered aquaporins? → Peter Agre&quot;.</p>
      <h2>Use cloze when</h2><ul><li>the fact lives naturally in a sentence (definitions, dates, numbers, names);</li><li>you are converting lots of notes quickly;</li><li>the wording itself matters (terms, formulas like MR = MC).</li></ul>
      <h2>Use basic Q/A when</h2><ul><li>you want to practise recall from a cue that isn&apos;t in the sentence (&quot;What does the Na+/K+ pump use per cycle?&quot;);</li><li>the answer is a short concept that should be recalled from many directions.</li></ul>
      <h2>Common mistakes</h2><ul><li>Several deletions in one cloze card (c1, c2, c3 on the same note creates separate cards, but one card with three blanks is not atomic).</li><li>Blanking a generic word (&quot;the {"{{"}c1::membrane{"}}"}&quot;) instead of the informative term.</li><li>Q/A answers that are full sentences.</li></ul>
      <p>Notes2Deck makes cloze cards by default and Q/A on request. <a href="/try">Generate both from the same notes</a> and compare. See also <a href="/guides/atomic-anki-cards">atomic cards</a>.</p></>,
    faq: [["Are cloze cards better than basic cards?", "Neither is always better. Cloze is faster for sentence-shaped facts; basic Q/A is better for recall from a cue."]] },

  { slug: "notion-to-anki", title: "Notion to Anki: turn a Notion page into flashcards",
    description: "How to convert Notion notes into an Anki deck: export options, publishing a page, and keeping one fact per card.",
    body: <>
      <h2>Option 1: paste</h2><p>Select the page content in Notion, copy, and paste it into <a href="/try">Notes2Deck</a>. Headings, bullets and tables are kept well enough for card generation.</p>
      <h2>Option 2: publish and import (Full docs plan)</h2><ol><li>In Notion, open the page and choose <b>Share → Publish</b> (publish to web).</li><li>Copy the public link.</li><li>On the Notes2Deck Try page, paste the link into <b>Import from Notion</b>.</li></ol>
      <p>Private-workspace import through Notion&apos;s official integration is coming soon.</p>
      <h2>Option 3: export Markdown</h2><p>Use Notion&apos;s <b>Export → Markdown &amp; CSV</b>, unzip, and upload the .md file (Full docs plan) or paste it.</p>
      <h2>Tips</h2><ul><li>Tables convert well: each cell becomes one card naming its row and column.</li><li>Crossed-out text and TODOs are skipped.</li><li>Each card keeps the Notion line it came from, so you can trace it back.</li></ul>
      <p>Read more: <a href="/guides/atomic-anki-cards">how atomic cards work</a>.</p></>,
    faq: [["Can I import a private Notion page?", "Not yet. Publish the page to the web and paste its link, or copy and paste the content."]] },

  { slug: "lecture-notes-to-anki", title: "Turn lecture notes into an Anki deck in minutes",
    description: "A practical workflow for converting messy lecture notes, slides and PDFs into accurate Anki flashcards.",
    body: <>
      <ol><li><b>Clean lightly, not heavily.</b> Shorthand like w/, →, bc is fine; Notes2Deck expands it on the card while keeping your original line as the source.</li>
        <li><b>Paste or upload.</b> Paste up to 1,500 characters free, or upload a PDF on the Full docs plan.</li>
        <li><b>Review the coverage report.</b> It shows what share of your lines got at least one card. Lines with no facts (headings, logistics) are normal gaps.</li>
        <li><b>Import into Anki.</b> Double-click the .apkg file, or use File → Import in Anki desktop. AnkiDroid and AnkiMobile import .apkg too.</li>
        <li><b>Suspend, don&apos;t edit, cards you disagree with.</b> Then fix the note in your source for next time.</li></ol>
      <p>Scanned PDFs (images of text) aren&apos;t supported yet; use a PDF with selectable text. <a href="/try">Start with your notes</a>.</p></>,
    faq: [["How do I import an .apkg into Anki?", "Double-click the file with Anki installed, or use File → Import in Anki desktop. AnkiDroid and AnkiMobile can open .apkg files as well."]] },
];
export const guide = (slug: string) => GUIDES.find((g) => g.slug === slug);
