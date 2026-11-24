import type { Metadata } from "next";
import TryForm from "./TryForm";
import { safeAuth as auth } from "@/auth";
import { getEnt, tierOf, pagesLeft } from "@/lib/entitlements";
import { TIERS, dollarsOf, DAY_PASS_DECKS } from "@/lib/plans";
import { promptsV1Enabled } from "@/lib/flags";
import { SITE_URL, NAME } from "../site";
import { tryAppJsonLd } from "../jsonld";
import { isPassRefundedSession, passRefundedSignInPath } from "@/lib/pass-refunded";
import { redirect } from "next/navigation";

const TRY_DESC = "Paste notes free, or upload a PDF or public Notion page on Full docs, and download an Anki .apkg of atomic, source-anchored flashcards.";
// Runs before the notes box hydrates, so a dropped or pasted file cannot land in the editable.
const DROP_GUARD = `(function(){function files(e){var dt=e.dataTransfer;return dt&&dt.types&&Array.prototype.indexOf.call(dt.types,"Files")!==-1;}document.addEventListener("dragover",function(e){if(files(e))e.preventDefault();},true);document.addEventListener("drop",function(e){var dt=e.dataTransfer;if(dt&&dt.files&&dt.files.length)e.preventDefault();},true);document.addEventListener("paste",function(e){var dt=e.clipboardData;if(!dt||!dt.files||!dt.files.length)return;var text="";try{text=dt.getData("text/plain")||dt.getData("text/html");}catch(err){text="";}if(!text)e.preventDefault();},true);})();`;
const SOCIAL_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: "Notes2Deck: turn pasted notes into atomic Anki decks" };
export const metadata: Metadata = {
  title: "Try it free: notes to Anki deck",
  description: TRY_DESC,
  alternates: { canonical: "/try" },
  // A page openGraph object replaces the root one, including the file-based image.
  openGraph: {
    type: "website",
    url: `${SITE_URL}/try`,
    siteName: NAME,
    title: "Try Notes2Deck free: notes, PDFs and Notion pages to Anki",
    description: TRY_DESC,
    images: [SOCIAL_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Try Notes2Deck free: notes, PDFs and Notion pages to Anki",
    description: TRY_DESC,
    images: [{ ...SOCIAL_IMAGE, url: "/twitter-image" }],
  },
};
export default async function Try({ searchParams }: { searchParams: Promise<{ payments?: string }> }) {
  const sp = await searchParams;
  const s = await auth();
  if (isPassRefundedSession(s)) redirect(passRefundedSignInPath("/try"));
  const ent = s?.user?.email ? await getEnt(s.user.email) : {};
  const tier = s?.user?.email ? tierOf(ent) : ("free" as const);
  const max = TIERS[tier].maxChars;
  const left = tier === "docs" && s?.user?.email ? await pagesLeft(s.user.email, ent) : 0;
  return <main><section>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(tryAppJsonLd()) }} />
    <h1>{tier === "free" ? "Try Notes2Deck free" : "Make a deck"}</h1>
    {tier !== "docs" && <script dangerouslySetInnerHTML={{ __html: DROP_GUARD }} />}
    {sp.payments && <p className="notice">Paid plans are launching soon. The free demo is open now.</p>}
    <TryForm maxChars={max} tier={tier} pagesRemaining={left} promptsV1={promptsV1Enabled()} />
    {tier === "free" && <p className="small upsell">
      Need more than {TIERS.free.maxChars.toLocaleString()} characters? A <a href="/#pricing">{dollarsOf("paste_day")} day pass</a> gives you 24 hours and {DAY_PASS_DECKS} decks of up to {TIERS.paste.maxChars.toLocaleString()} characters. Paste monthly is {TIERS.paste.perDay} decks a day.
      Have a PDF, slides, or a public Notion page? <a href="/#pricing">Full docs ({dollarsOf("docs_month")}/month)</a> adds uploads up to {TIERS.docs.maxPdfPages} pages.
      {" "}<a href="/guides/pdf-to-anki">How PDF to Anki works</a>.
    </p>}
    {tier === "paste" && <p className="small upsell">
      Have a PDF or a public Notion page? <a href="/#pricing">Full docs ({dollarsOf("docs_month")}/month)</a> adds PDF, .txt and .md upload and Notion import, up to {TIERS.docs.maxChars.toLocaleString()} characters per deck.
    </p>}
    </section></main>;
}
