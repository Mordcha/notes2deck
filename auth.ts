// Sign-in: Auth.js v5 + Resend magic links (passwordless, no extra vendor; Resend is already connected).
// Without AUTH_RESEND_KEY in non-production, the magic link is printed to the server console instead of emailed.
import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import { headers } from "next/headers";
import { StoreAdapter } from "@/lib/authAdapter";
import { allow } from "@/lib/limits";
import { clientIp } from "@/lib/ip";
import { log } from "@/lib/log";
import { mailFrom, pinProductionAuthUrl, verificationBody } from "@/lib/auth-mail";
import { SIGNIN_EMAIL_LIMIT, SIGNIN_IP_LIMIT, SIGNIN_WINDOW_SEC, signInAddress } from "@/lib/signin-limit";
import { rejectStaleSession, stampSessionEpoch } from "@/lib/session-epoch";
import { withUploadTier } from "@/lib/upload-access";

pinProductionAuthUrl();

const devLog = !process.env.AUTH_RESEND_KEY && process.env.VERCEL_ENV !== "production";
const secure = !!process.env.VERCEL;
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, path: "/", secure };
const resendKey = process.env.AUTH_RESEND_KEY || "unset";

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
  callbacks: {
    // Runs before a verification token is stored, for the form and for POST /api/auth/signin/resend.
    // Clicking the link is a separate call and is not counted.
    async signIn({ user, email }) {
      if (!email?.verificationRequest) return true;
      const addr = signInAddress(user.email || "");
      const ip = clientIp(await headers());
      if (!(await allow(`signin:ip:${ip}`, SIGNIN_IP_LIMIT, SIGNIN_WINDOW_SEC))) return false;
      if (!(await allow(`signin:em:${addr}`, SIGNIN_EMAIL_LIMIT, SIGNIN_WINDOW_SEC))) return false;
      return true;
    },
    // Stamp the epoch only when the JWT is issued. auth() re-saves this cookie on
    // every read; refreshing the epoch there would keep a refunded session alive.
    async jwt({ token, user, trigger }) {
      // Epoch is stamped only when the JWT is issued. Refreshing it on later
      // auth() reads would keep a refunded session alive. The plan is refreshed
      // so the extract function, which cannot read the Next.js memory store, can
      // see Full docs from the cookie when Upstash is not configured.
      const issued = trigger === "signIn" || trigger === "signUp"
        ? await stampSessionEpoch(token, { userEmail: user?.email, signIn: true })
        : token;
      return withUploadTier(issued);
    },
    async session({ session, token }) {
      return rejectStaleSession(session, token);
    },
  },
  providers: [Resend({
    apiKey: resendKey,
    from: process.env.AUTH_EMAIL_FROM || "Notes2Deck <login@notes2deck.example>",
    maxAge: 60 * 60,
    sendVerificationRequest: async (params) => {
      if (devLog) { console.log(`[dev magic link] ${params.identifier}: ${params.url}`); return; }
      try {
        const body = verificationBody({ identifier: params.identifier, url: params.url, theme: params.theme, from: mailFrom() });
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${params.provider.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error("Could not send the sign-in email.");
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (msg.startsWith("AUTH_EMAIL_FROM")) {
          log.error("auth_from_invalid", new Error("AUTH_EMAIL_FROM must be a notes2deck.com address"));
          throw e;
        }
        log.error("resend_failed", new Error("resend"), { status: msg === "Could not send the sign-in email." ? "http" : "error" });
        throw new Error("Could not send the sign-in email.");
      }
    },
  })],
});

// Never let a misconfigured auth (e.g. AUTH_SECRET not yet set on a preview) take down public pages.
export async function safeAuth() { try { return await auth(); } catch (e) { console.error("auth unavailable:", (e as Error).message); return null; } }
