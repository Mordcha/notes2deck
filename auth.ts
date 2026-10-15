// Sign-in: Auth.js v5 + Resend magic links (passwordless, no extra vendor; Resend is already connected).
// Without AUTH_RESEND_KEY in non-production, the magic link is printed to the server console instead of emailed.
import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import { StoreAdapter } from "@/lib/authAdapter";

const devLog = !process.env.AUTH_RESEND_KEY && process.env.VERCEL_ENV !== "production";
export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: StoreAdapter(),
  session: { strategy: "jwt" },
  secret: process.env.AUTH_SECRET || (process.env.VERCEL ? undefined : "dev-only-auth-secret"),
  trustHost: true,
  pages: { signIn: "/signin", verifyRequest: "/signin?sent=1" },
  providers: [Resend({
    apiKey: process.env.AUTH_RESEND_KEY || "unset",
    from: process.env.AUTH_EMAIL_FROM || "Notes2Deck <login@notes2deck.example>",
    ...(devLog ? { sendVerificationRequest: async ({ identifier, url }: { identifier: string; url: string }) => {
      console.log(`[dev magic link] ${identifier}: ${url}`);
    } } : {}),
  })],
});

// Never let a misconfigured auth (e.g. AUTH_SECRET not yet set on a preview) take down public pages.
export async function safeAuth() { try { return await auth(); } catch (e) { console.error("auth unavailable:", (e as Error).message); return null; } }
