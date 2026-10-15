import { DraftBanner, CONTACT, UPDATED } from "../legal";
export const metadata = { title: "Refund policy (draft)", alternates: { canonical: "/refunds" }, robots: { index: false } };
export default function Refunds() {
  return <main><section className="prose"><h1>Refund policy</h1><DraftBanner /><p className="muted">Effective: {UPDATED}</p>
    <ul>
      <li><b>Day pass ($1):</b> [refundable within 24 hours if no deck was generated / not refundable].</li>
      <li><b>Monthly plans:</b> cancel anytime from your account page; you keep access until the end of the paid period. [Pro-rated refunds: yes/no.]</li>
      <li><b>Page packs:</b> [refundable within N days if unused].</li>
      <li><b>Full docs jobs:</b> if a job is not assembled within 1 hour of its first ticket, the pages deducted for that job are returned to your allowance automatically.</li>
    </ul>
    <p>To request a refund, email {CONTACT} with the email address on your account.</p></section></main>;
}
