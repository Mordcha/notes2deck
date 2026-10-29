import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { getEnt, tierOf, pagesLeft } from "@/lib/entitlements";
import { refundStaleJobs } from "@/lib/jobs";
import { pasteCharsUsed, passDecksLeft, pastePeriod } from "@/lib/paste-caps";
import { PASTE_CHARS_PER_MONTH } from "@/lib/plans";
import { ContactLink, LegalLinks } from "../legal";
import { LocalTime } from "../local-time";
import { socialMeta } from "../site";
import { isPassRefundedSession, passRefundedSignInPath } from "@/lib/pass-refunded";

const ACCOUNT_DESC = "See your Notes2Deck plan, pages left, and manage billing.";
export const metadata = { title: "Account", description: ACCOUNT_DESC, alternates: { canonical: "/account" }, robots: { index: false }, ...socialMeta("/account", "Account", ACCOUNT_DESC) };
export default async function Account({ searchParams }: { searchParams: Promise<{ checkout?: string; billing?: string; needs?: string; payments?: string }> }) {
  const s = await auth();
  if (isPassRefundedSession(s)) redirect(passRefundedSignInPath("/account"));
  if (!s?.user?.email) redirect("/signin?next=/account");
  const sp = await searchParams;
  await refundStaleJobs(s.user.email);
  const e = await getEnt(s.user.email); const tier = tierOf(e);
  return <main><section><h1>Your account</h1>
    {sp.checkout === "error" && <p className="error">We couldn&apos;t start checkout. Please try again in a minute.</p>}
    {sp.billing === "error" && <p className="error">We couldn&apos;t open billing. Please try again, or email <ContactLink />.</p>}
    {sp.checkout === "success" && <p className="notice">Payment received. Your plan updates within a few seconds.</p>}
    {sp.needs === "docs" && <p className="notice">Page packs are part of Full docs. Subscribe to Full docs first, then add a 100-page or 500-page pack from <a href="/#pricing">pricing</a>.</p>}
    {sp.payments === "soon" && <p className="notice">Checkout isn&apos;t available right now. The free demo still works. If this keeps happening, email <ContactLink />.</p>}
    <p>Signed in as <b>{s.user.email}</b></p>
    <p>Plan: <b>{tier === "docs" ? "Full docs" : tier === "paste" ? "Paste" : "Free demo"}</b>
      {e.sub && <> · subscription {e.sub.status}, renews <LocalTime ms={e.sub.periodEnd} /></>}</p>
    {e.dayPassUntil && e.dayPassUntil > Date.now() && <p>Day pass active until <b><LocalTime ms={e.dayPassUntil} /></b>{!pastePeriod(e).monthly && <>, <b>{await passDecksLeft(s.user.email, e)}</b> decks left</>}.</p>}
    {tier === "paste" && <p>Paste characters used this month: <b>{(await pasteCharsUsed(s.user.email, e)).toLocaleString()}</b> of {PASTE_CHARS_PER_MONTH.toLocaleString()}.</p>}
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
