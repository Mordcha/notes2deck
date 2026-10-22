// Magic-link envelope. The HTML and text bodies are Auth.js's own template (host dots escaped),
// so the message stays the one Resend's provider already sent. This only adds reply-to, the
// production from-address check, and the production link host.
import { html, text } from "../node_modules/@auth/core/lib/utils/email.js";

type Theme = { brandColor?: string; buttonText?: string; colorScheme?: "auto" | "dark" | "light" };

export const SUPPORT_REPLY_TO = "support@notes2deck.com";
const DEV_FROM = "Notes2Deck <login@notes2deck.example>";

function addressOf(from: string) {
  const angled = from.match(/<([^<>]+)>/);
  return (angled ? angled[1] : from).trim().toLowerCase();
}

// Production must name a notes2deck.com mailbox. The error text deliberately omits the value.
export function mailFrom() {
  const from = process.env.AUTH_EMAIL_FROM || "";
  if (process.env.VERCEL_ENV !== "production") return from || DEV_FROM;
  const addr = addressOf(from);
  const at = addr.lastIndexOf("@");
  if (!from || /[\r\n]/.test(from) || at < 1 || addr.slice(at + 1) !== "notes2deck.com") {
    throw new Error("AUTH_EMAIL_FROM must be a notes2deck.com address");
  }
  return from;
}

// Auth.js builds magic-link URLs from AUTH_URL. In production, pin that to the public site
// unless it is already https://notes2deck.com, so a missing or local value cannot leak into the email.
export function pinProductionAuthUrl() {
  if (process.env.VERCEL_ENV !== "production") return;
  const raw = process.env.AUTH_URL;
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" && u.host === "notes2deck.com") return;
    } catch { /* fall through and pin */ }
  }
  process.env.AUTH_URL = "https://notes2deck.com";
}

export function verificationBody(p: { identifier: string; url: string; from: string; theme: Theme }) {
  const host = new URL(p.url).host;
  return {
    from: p.from,
    to: p.identifier,
    subject: `Sign in to ${host}`,
    html: html({ url: p.url, host, theme: p.theme }),
    text: text({ url: p.url, host }),
    reply_to: SUPPORT_REPLY_TO,
  };
}
