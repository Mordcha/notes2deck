import type { ReactNode } from "react";

export const ENTITY = "Notes2Deck";
export const CONTACT = "support@notes2deck.com";
export const UPDATED = "November 2026";

export function ContactLink({ children }: { children?: ReactNode }) {
  return <a href={`mailto:${CONTACT}`}>{children ?? CONTACT}</a>;
}

export function LegalLinks({ lead = "By purchasing you agree to the" }: { lead?: string }) {
  return <p className="small">{lead} <a href="/terms">terms</a>, <a href="/privacy">privacy policy</a>, and <a href="/refunds">refund policy</a>.</p>;
}
