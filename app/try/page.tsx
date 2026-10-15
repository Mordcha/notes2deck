import type { Metadata } from "next";
import TryForm from "./TryForm";
import { safeAuth as auth } from "@/auth";
import { getEnt, tierOf } from "@/lib/entitlements";
import { TIERS } from "@/lib/plans";
export const metadata: Metadata = {
  title: "Try it free: notes to Anki deck",
  description: "Paste up to about 1,500 characters of notes and download an Anki .apkg of atomic, source-anchored flashcards.",
  alternates: { canonical: "/try" },
};
export default async function Try({ searchParams }: { searchParams: Promise<{ payments?: string }> }) {
  const sp = await searchParams;
  const s = await auth(); const tier = s?.user?.email ? tierOf(await getEnt(s.user.email)) : ("free" as const); const max = TIERS[tier].maxChars;
  return <main><section><h1>{tier === "free" ? "Try Notes2Deck free" : "Make a deck"}</h1>
    {sp.payments && <p className="notice">Paid plans are launching soon. The free demo is open now.</p>}
    <p className="muted">{tier === "free" ? "Free demo: paste" : "Your plan: paste"} up to {max.toLocaleString()} characters of notes. You get a preview and a downloadable .apkg.</p><TryForm maxChars={max} tier={tier} /></section></main>;
}
