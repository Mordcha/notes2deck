import { getEnt, tierOf } from "./entitlements";
import { dollarsOf, TIERS, type Tier } from "./plans";
import { getSessionEpoch, jwtEpochStale } from "./session-epoch";

export const UPLOAD_SIGNIN = "Sign in required.";
export const UPLOAD_PLAN = "File upload is part of the Full docs plan.";
export const NOTION_PLAN = "Notion import is part of the Full docs plan.";

// Same sentences already shown under the form. A rejected drop repeats one of them.
export function uploadUpsell(tier: Tier): string {
  const docs = dollarsOf("docs_month");
  switch (tier) {
    case "paste":
      return `Have a PDF or a public Notion page? Full docs (${docs}/month) adds PDF, .txt and .md upload and Notion import, up to ${TIERS.docs.maxChars.toLocaleString()} characters per deck.`;
    case "free":
      return `Have a PDF, slides, or a public Notion page? Full docs (${docs}/month) adds uploads up to ${TIERS.docs.maxPdfPages} pages.`;
    case "docs":
      return "";
    default: {
      const unreachable: never = tier;
      return unreachable;
    }
  }
}

export function uploadAccess(email: string | undefined, tier: Tier, planError = UPLOAD_PLAN): { status: 401 | 402; error: string } | null {
  if (!email) return { status: 401, error: UPLOAD_SIGNIN };
  if (tier !== "docs") return { status: 402, error: planError };
  return null;
}

type TierToken = { email?: string | null; sessionEpoch?: number; tier?: string };

// Refresh the plan on each auth() read. The session epoch stays as issued:
// copying the store epoch here would keep a refunded session alive.
export async function withUploadTier<T extends TierToken>(token: T): Promise<T & { tier?: string }> {
  const email = String(token.email || "").trim().toLowerCase();
  if (!email) return token;
  try {
    if (jwtEpochStale(token.sessionEpoch, await getSessionEpoch(email))) return { ...token, tier: "revoked" };
    return { ...token, email, tier: tierOf(await getEnt(email)) };
  } catch {
    return token;
  }
}
