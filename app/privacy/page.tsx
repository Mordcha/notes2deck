import type { Metadata } from "next";
import { ContactLink, ENTITY, UPDATED } from "../legal";
import { R2_UPLOADS } from "@/lib/plans";
import { socialMeta } from "../site";

const PRIVACY_DESC = "What Notes2Deck collects, how notes are used to make your deck, and the services that process payments, email, storage, and generation.";
export const metadata: Metadata = {
  title: "Privacy policy",
  description: PRIVACY_DESC,
  alternates: { canonical: "/privacy" },
  ...socialMeta("/privacy", "Privacy policy", PRIVACY_DESC),
};

export default function Privacy() {
  return <main><section className="prose"><h1>Privacy policy</h1>
    <p className="muted">Last updated {UPDATED}</p>
    <p>{ENTITY} ("we") runs notes2deck.com. This page says what we collect and why. Contact: <ContactLink />.</p>

    <h2>Notes you submit</h2>
    <p>When you paste notes, upload a file, or import a public Notion page, we process that text only to make your deck. We do not use it to train models. We don't keep the notes beyond what's needed to generate the deck and to show you the result in that session. Server logs record sizes and counts (how long the text was, how many cards came out), not the text itself.</p>

    <h2>Account and billing</h2>
    <ul>
      <li><b>Email address</b>, so we can send a sign-in link and reach you about your account.</li>
      <li><b>Plan status</b>, such as whether a day pass or subscription is active and how many pages you have left.</li>
      <li><b>Payments</b> are handled by Stripe. We store a Stripe customer ID and the plan you bought. We do not store your card number.</li>
    </ul>

    <h2>Technical data</h2>
    <p>We use your IP address to enforce free-demo limits and to block abuse. A sign-in cookie keeps you logged in. We also use Google Analytics cookies to count visits and see which pages are used. We don't use advertising cookies.</p>

    <h2>Services that process data for us</h2>
    <ul>
      <li><b>xAI</b> generates the cards. Your note text is sent to the model for that purpose only.</li>
      <li><b>Stripe</b> processes payments.</li>
      <li><b>Resend</b> sends sign-in emails.</li>
      <li><b>Upstash</b> stores account records, rate limits, and similar operational data.</li>
      <li><b>Vercel</b> hosts the site.</li>
      <li><b>Google Analytics</b> (Google) counts visits and shows us which pages are used. It runs only on the live site. It receives the pages you visit, an approximate location, and device and browser info, through first-party cookies (_ga). It does not receive your notes or uploaded files.</li>
      <li><b>Sentry</b> receives server error reports so we can fix bugs. A report includes the error type, where in our code it happened (file, function, and line), and the page or API path that failed. Our configuration is set not to send your notes, uploaded file contents, generated cards, prompts, email address, or IP address. We do not record session replays or performance traces, and Sentry does not run in your browser. Sentry processes these reports as our service provider. Retention depends on our Sentry plan (published defaults: 30 days on Developer, 90 days on Team and Business). The data region (US or EU) is set in our Sentry project and is not visible in our source code. See Sentry's privacy policy (<a href="https://sentry.io/privacy/">https://sentry.io/privacy/</a>).</li>
      {R2_UPLOADS && <li><b>Cloudflare R2</b> holds an uploaded PDF for the moment it takes to read it. The file is deleted as soon as its text is extracted, and any file left behind by a failed upload is removed automatically within a day.</li>}
    </ul>
    <p>If a bot check is turned on, Cloudflare Turnstile receives the check result, not your notes.</p>

    <h2>Your choices</h2>
    <p>Email <ContactLink /> to ask for your account and the records we hold for it to be deleted. You'll lose access to any unused day pass, subscription time, or page pack.</p>

    <h2>Contact</h2>
    <p>{ENTITY}, <ContactLink />.</p>
  </section></main>;
}
