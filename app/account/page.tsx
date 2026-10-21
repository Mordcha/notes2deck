import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { getEnt, tierOf, pagesLeft } from "@/lib/entitlements";
import { refundStaleJobs } from "@/lib/jobs";
import { ContactLink, LegalLinks } from "../legal";
export const metadata = { title: "Account", description: "See your Notes2Deck plan, pages left, and manage billing.", alternates: { canonical: "/account" }, robots: { index: false } };
export default async function Account({ searchParams }: { searchParams: Promise<{ checkout?: string; billing?: string }> }) {
  const s = await auth(); if (!s?.user?.email) redirect("/signin?next=/account");
  const sp = await searchParams;
  await refundStaleJobs(s.user.email);
  const e = await getEnt(s.user.email); const tier = tierOf(e);
  return <main><section><h1>Your account</h1>
    {sp.checkout === "error" && <p className="error">We couldn&apos;t start checkout. Please try again in a minute.</p>}
    {sp.billing === "error" && <p className="error">We couldn&apos;t open billing. Please try again, or email <ContactLink />.</p>}
    {sp.checkout === "success" && <p className="notice">Payment received. Your plan updates within a few seconds.</p>}
    <p>Signed in as <b>{s.user.email}</b></p>
    <p>Plan: <b>{tier === "docs" ? "Full docs" : tier === "paste" ? "Paste" : "Free demo"}</b>
      {e.dayPassUntil && e.dayPassUntil > Date.now() && <> · day pass until {new Date(e.dayPassUntil).toUTCString()}</>}
      {e.sub && <> · subscription {e.sub.status}, renews {new Date(e.sub.periodEnd).toUTCString()}</>}</p>
    {tier === "docs" && <p>Pages left this period (incl. packs): <b>{await pagesLeft(s.user.email, e)}</b></p>}
    <div className="row" style={{ justifyContent: "flex-start" }}>
      <a className="btn" href="/try">Make a deck</a>
      {e.customerId && <form action="/api/stripe/portal" method="post"><button className="btn ghost">Manage billing</button></form>}
      <a className="btn ghost" href="/#pricing">Plans</a>
      <form action={async () => { "use server"; await signOut({ redirectTo: "/" }); }}><button className="link">Sign out</button></form>
    </div>
    <LegalLinks lead="Billing, cancellation, and refunds are covered in the" />
    </section></main>;
}
