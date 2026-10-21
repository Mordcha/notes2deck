import type { Metadata } from "next";
import { CONTACT, UPDATED } from "../legal";

export const metadata: Metadata = {
  title: "Refund policy",
  description: "How Notes2Deck refunds work: cancel a subscription anytime, and request a refund within 7 days if a day pass or page pack is unused.",
  alternates: { canonical: "/refunds" },
};

export default function Refunds() {
  return <main><section className="prose"><h1>Refund policy</h1>
    <p className="muted">Last updated {UPDATED}</p>
    <ul>
      <li><b>Subscriptions</b> (Paste monthly and Full docs): cancel anytime from your account page with Manage billing. You keep access until the end of the period you've already paid for. We don't refund a partial month.</li>
      <li><b>Day passes</b> are non-refundable once used (a deck was generated). If you haven't used the pass, email us within 7 days of purchase and we'll refund it.</li>
      <li><b>Page packs</b> are non-refundable once used. If none of the pages have been used, email us within 7 days of purchase and we'll refund the pack.</li>
      <li><b>Full docs jobs:</b> if a job isn't assembled within 1 hour of its first ticket, the pages deducted for that job are returned to your allowance automatically.</li>
    </ul>
    <p>To request a refund, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a> from the address on your account and include the date of the charge.</p>
  </section></main>;
}
