import { DraftBanner, ENTITY, CONTACT, ADDRESS, UPDATED } from "../legal";
export const metadata = { title: "Privacy policy (draft)", alternates: { canonical: "/privacy" }, robots: { index: false } };
export default function Privacy() {
  return <main><section className="prose"><h1>Privacy policy</h1><DraftBanner /><p className="muted">Effective: {UPDATED}</p>
    <p>{ENTITY} (&quot;Notes2Deck&quot;, &quot;we&quot;) operates notes2deck. This policy explains what we collect and why.</p>
    <h2>What we collect</h2><ul>
      <li><b>Notes you submit</b> (pasted text, uploaded files, imported Notion pages). We process them to generate your deck. We do not store the text after generation, except transiently in server memory and logs that record sizes and counts, not content.</li>
      <li><b>Account data:</b> your email address, used for magic-link sign-in and receipts.</li>
      <li><b>Billing data:</b> handled by Stripe. We store your Stripe customer ID and plan status, never your card number.</li>
      <li><b>Technical data:</b> IP address and request metadata for rate limiting and abuse prevention, kept for up to [N] days.</li></ul>
    <h2>Service providers</h2><ul>
      <li>xAI (AI model provider): receives your note text to generate cards. [Confirm xAI API data-retention terms.]</li>
      <li>Vercel (hosting), Upstash (rate limits and account records), Stripe (payments), Resend (sign-in emails), Cloudflare Turnstile (bot checks, if enabled).</li></ul>
    <h2>Your choices</h2><p>You can ask us to delete your account and associated records by emailing {CONTACT}. [Add GDPR/CCPA rights language if applicable.]</p>
    <h2>Cookies</h2><p>We use a session cookie for sign-in and no advertising cookies.</p>
    <h2>Contact</h2><p>{ENTITY}, {ADDRESS}, {CONTACT}</p></section></main>;
}
