import { createHash, createHmac, timingSafeEqual } from "crypto";
import { TIERS } from "./plans";

// Same secret as generation tickets. The extract function signs; /api/ticket only verifies.
const SECRET = process.env.ENGINE_TICKET_SECRET || (process.env.VERCEL ? "" : "dev-only-ticket-secret");
const MAX_PROOF = 2048;
export const PDF_PROOF_TTL = 7 * 86400;

export function sha256Text(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

// Must match pdf_proof() in api/_shared/common.py: unpadded base64url JSON,
// keys kind, pages, sha, sub, exp.
export function signPdfProof(pages: number, text: string, sub: string, ttlSec = PDF_PROOF_TTL) {
  if (!SECRET) throw new Error("ENGINE_TICKET_SECRET not set");
  const body = Buffer.from(JSON.stringify({
    kind: "pdf",
    pages,
    sha: sha256Text(text),
    sub,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
  })).toString("base64url");
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

// Real page count for this exact text and account, or undefined when the token is missing,
// expired, signed for someone else, or bound to different text.
export function verifyPdfProof(token: string, text: string, email: string): number | undefined {
  if (!SECRET || !email || typeof token !== "string" || token.length > MAX_PROOF || token.length < 20) return undefined;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return undefined;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", SECRET).update(body).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { kind?: string; pages?: unknown; sha?: unknown; sub?: unknown; exp?: unknown };
    if (p.kind !== "pdf" || p.sub !== email || p.sha !== sha256Text(text)) return undefined;
    if (typeof p.exp !== "number" || p.exp < Math.floor(Date.now() / 1000)) return undefined;
    const pages = Number(p.pages);
    if (!Number.isInteger(pages) || pages < 1 || pages > TIERS.docs.maxPdfPages) return undefined;
    return pages;
  } catch { return undefined; }
}

// The browser's pdfPages counts only when it equals the signed page count.
// A missing proof, a swapped document, or a lowered count is not a page count.
export function acceptedPdfPages(claim: unknown, proof: unknown, text: string, email: string | undefined): number | undefined {
  if (!email || typeof proof !== "string") return undefined;
  const signed = verifyPdfProof(proof, text, email);
  const raw = Number(claim);
  if (!signed || !Number.isInteger(raw) || raw !== signed) return undefined;
  return signed;
}
