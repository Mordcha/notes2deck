import type { Metadata } from "next";
import { ContactLink, UPDATED } from "../legal";
import { socialMeta } from "../site";

const REFUND_DESC = "How Notes2Deck refunds work: the first Paste or Full docs subscription charge is refundable within 7 days. Day passes are non-refundable. Cancel anytime.";
export const metadata: Metadata = {
  title: "Refund policy",
  description: REFUND_DESC,
  alternates: { canonical: "/refunds" },
  ...socialMeta("/refunds", "Refund policy", REFUND_DESC),
};

export default function Refunds() {
  return <main><section className="prose"><h1>Refund policy</h1>
    <p className="muted">Last updated {UPDATED}</p>
    <ul>
      <li><b>Subscriptions</b> (Paste monthly and Full docs): cancel anytime from your account page with Manage billing. You keep access until the end of the period you've already paid for. The first subscription charge is refundable within 7 days of that charge. Later charges are not refunded, and we don't refund a partial month.</li>
      <li><b>Day passes</b> are non-refundable, whether or not you've used them.</li>
      <li><b>Page packs</b> are non-refundable once used. If none of the pages have been used, email us within 7 days of purchase and we'll refund the pack.</li>
      <li><b>Full docs jobs</b>: if a job isn't assembled within 1 hour of its first ticket, the pages deducted for that job are returned to your allowance automatically.</li>
    </ul>
    <p>To request a refund, email <ContactLink /> from the address on your account and include the date of the charge, and we'll review it against the terms above.</p>
  </section></main>;
}
