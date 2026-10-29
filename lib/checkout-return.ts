// Where a logged-out checkout should come back after the magic link.
// Auth.js callback URLs drop hash fragments, so `next=/#pricing` lands on `/`.
// The return path is path + query only, and names the plan that was posted.
import { PLANS, PlanKey } from "./plans";

export function planKey(plan: string | null | undefined): PlanKey | null {
  if (!plan || !Object.prototype.hasOwnProperty.call(PLANS, plan)) return null;
  return plan as PlanKey;
}

/** `/resume-checkout?plan=paste_day`. No hash. */
export function resumeCheckoutPath(plan: PlanKey): string {
  return `/resume-checkout?plan=${encodeURIComponent(plan)}`;
}

export function signInPath(next: string): string {
  return `/signin?next=${encodeURIComponent(next)}`;
}

/** Sign-in redirect for a logged-out checkout POST. Null when the plan is unknown. */
export function loggedOutCheckoutPath(plan: string | null | undefined): string | null {
  const key = planKey(plan);
  if (!key) return null;
  return signInPath(resumeCheckoutPath(key));
}

// Same-origin relative paths only. Protocol-relative and backslash tricks stay rejected.
export function safeNext(n?: string | null): string {
  if (!n || !n.startsWith("/") || n.startsWith("//") || n.includes("\\")) return "";
  return n;
}
