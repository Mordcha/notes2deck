// Sign-in: Auth.js v5 + Resend magic links (passwordless, no extra vendor; Resend is already connected).
// Without AUTH_RESEND_KEY in non-production, the magic link is printed to the server console instead of emailed.
import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import { StoreAdapter } from "@/lib/authAdapter";
import { allow } from "@/lib/limits";
import { clientIp } from "@/lib/ip";
import { log } from "@/lib/log";

const devLog = !process.env.AUTH_RESEND_KEY && process.env.VERCEL_ENV !== "production";
const secure = !!process.env.VERCEL;
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, path: "/", secure };
const resendFrom = process.env.AUTH_EMAIL_FROM || "Notes2Deck <login@notes2deck.example>";
const resendKey = process.env.AUTH_RESEND_KEY || "unset";
const sendMail = Resend({ apiKey: resendKey, from: resendFrom, maxAge: 60 * 60 }).sendVerificationRequest;

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: StoreAdapter(),
  session: { strategy: "jwt" },
  secret: process.env.AUTH_SECRET || (process.env.VERCEL ? undefined : "dev-only-auth-secret"),
  trustHost: true,
  useSecureCookies: secure,
  cookies: {
    sessionToken: { options: cookieOptions },
    callbackUrl: { options: cookieOptions },
    csrfToken: { options: cookieOptions },
    pkceCodeVerifier: { options: { ...cookieOptions, maxAge: 60 * 15 } },
    state: { options: { ...cookieOptions, maxAge: 60 * 15 } },
    nonce: { options: cookieOptions },
  },
  pages: { signIn: "/signin", verifyRequest: "/signin?sent=1" },
  providers: [Resend({
    apiKey: resendKey,
    from: resendFrom,
    maxAge: 60 * 60,
    sendVerificationRequest: async (params) => {
      const email = params.identifier.toLowerCase();
      const headers = params.request instanceof Request ? params.request.headers : new Headers();
      const ip = clientIp(headers);
      // Shared by the sign-in form and POST /api/auth/signin/resend.
      if (!(await allow(`signin:ip:${ip}`, 5, 3600)) || !(await allow(`signin:em:${email}`, 3, 3600))) {
        throw new Error("Too many sign-in emails. Try again later.");
      }
      if (devLog) { console.log(`[dev magic link] ${email}: ${params.url}`); return; }
      try { await sendMail(params); }
      catch (e) {
        const detail = e instanceof Error ? e.message.slice(0, 300) : "";
        log.error("resend_failed", new Error("resend"), { detail });
        throw new Error("Could not send the sign-in email.");
      }
    },
  })],
});

// Never let a misconfigured auth (e.g. AUTH_SECRET not yet set on a preview) take down public pages.
export async function safeAuth() { try { return await auth(); } catch (e) { console.error("auth unavailable:", (e as Error).message); return null; } }
