// Shared bits for the DRAFT legal templates. Replace every [PLACEHOLDER] and have counsel review before launch.
export const ENTITY = "[BUSINESS LEGAL NAME]";
export const CONTACT = "[CONTACT EMAIL]";
export const ADDRESS = "[POSTAL ADDRESS]";
export const JURISDICTION = "[GOVERNING LAW / STATE]";
export const UPDATED = "[EFFECTIVE DATE]";
export function DraftBanner() {
  return <p className="draft"><b>DRAFT TEMPLATE, NOT LEGAL ADVICE.</b> This page is a placeholder and has not been reviewed by a lawyer. Bracketed items must be completed before launch.</p>;
}
