// Client-safe copy for a day-pass refund that invalidated the JWT.
// The store epoch and the Auth.js callbacks live in lib/session-epoch.ts.

export const PASS_REFUNDED_CODE = "pass-refunded";
export const PASS_REFUNDED_MESSAGE = "Your day pass was refunded. Sign in again.";

export function isPassRefundedSession(session: { error?: string } | null | undefined): boolean {
  return session?.error === PASS_REFUNDED_CODE;
}

export function passRefundedPayload(session: { error?: string } | null | undefined): { error: string; code: typeof PASS_REFUNDED_CODE } | null {
  if (!isPassRefundedSession(session)) return null;
  return { error: PASS_REFUNDED_MESSAGE, code: PASS_REFUNDED_CODE };
}

/** `/signin?error=pass-refunded&next=...` so the form can explain why the cookie was dropped. */
export function passRefundedSignInPath(next = "/try"): string {
  return `/signin?${new URLSearchParams({ error: PASS_REFUNDED_CODE, next }).toString()}`;
}
