import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { SITE_URL, NAME, HOME_TITLE, DESCRIPTION } from "./site";
import N2dJump from "./n2d-jump";
import HashScroll from "./hash-scroll";
import Logo from "@/components/Logo";
import GoogleAnalytics from "./google-analytics";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: HOME_TITLE, template: `%s | ${NAME}` },
  description: DESCRIPTION,
  keywords: ["Anki", "flashcards", "apkg", "notes to Anki", "cloze", "spaced repetition", "AI flashcard generator", "atomic flashcards"],
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: SITE_URL, siteName: NAME, title: HOME_TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: HOME_TITLE, description: DESCRIPTION },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="nav"><a href="/" className="logo"><Logo size={40} /><span className="wordmark">Notes<span className="mark">2</span>Deck</span></a>
          <a className="btn sm nav-try" href="/try">Try free</a>
          <nav><a href="/#how">How it works</a><a href="/#pricing">Pricing</a><a href="/guides">Guides</a><a href="/#faq">FAQ</a><a href="/account">Account</a></nav></header>
        {children}
        <footer>
          <a href="/" className="logo"><Logo size={40} /><span className="wordmark">Notes<span className="mark">2</span>Deck</span></a>
          <nav><a href="/guides">Guides</a><a href="/#pricing">Pricing</a><a href="/#contact">Contact</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/refunds">Refunds</a><a href="/status">Status</a></nav>
          <div>© 2026 Notes2Deck · Not affiliated with Anki, AnkiWeb, or Notion.</div>
        </footer>
        <N2dJump />
        <HashScroll />
        <Analytics />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
