import { underLimit } from "./limits";

// One magic-link email per address every hour, and a wider cap per IP so a shared network
// (a campus, or a cafe) is not locked out by a few people.
export const SIGNIN_EMAIL_LIMIT = 3;
export const SIGNIN_IP_LIMIT = 20;
export const SIGNIN_WINDOW_SEC = 3600;

export function signInAddress(email: string) {
  return email.normalize("NFKC").toLowerCase().trim();
}

// Peek only. The Auth.js signIn callback is what charges the window, once, for both the
// form and POST /api/auth/signin/resend, and it runs before a verification token is created.
export async function signInWithinLimit(email: string, ip: string) {
  const addr = signInAddress(email);
  if (!addr) return false;
  return (await underLimit(`signin:em:${addr}`, SIGNIN_EMAIL_LIMIT, SIGNIN_WINDOW_SEC))
    && (await underLimit(`signin:ip:${ip}`, SIGNIN_IP_LIMIT, SIGNIN_WINDOW_SEC));
}
