import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Script from "next/script";
import { signIn } from "@/auth";
import { safeNext } from "@/lib/checkout-return";
import { clientIp } from "@/lib/ip";
import { signInWithinLimit } from "@/lib/signin-limit";
import { verifyTurnstile } from "@/lib/turnstile";
import { socialMeta } from "../site";
import { PASS_REFUNDED_CODE, PASS_REFUNDED_MESSAGE } from "@/lib/pass-refunded";

const SIGNIN_DESC = "Email yourself a one-time link to sign in to Notes2Deck. No password.";
export const metadata = { title: "Sign in", description: SIGNIN_DESC, alternates: { canonical: "/signin" }, robots: { index: false }, ...socialMeta("/signin", "Sign in", SIGNIN_DESC) };

function isNextRedirect(e: unknown) {
  return typeof e === "object" && e !== null && "digest" in e && String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT");
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{ sent?: string; next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  return <main><section style={{ maxWidth: 420 }}><h1>Sign in</h1>
    {sp.sent ? <p className="notice">Check your email for a sign-in link.</p> :
    <form action={async (f: FormData) => {
      "use server";
      const email = String(f.get("email") || "");
      const ip = clientIp(await headers());
      const fail = (code: string) => redirect(`/signin?error=${code}${next ? `&next=${encodeURIComponent(next)}` : ""}`);
      // The widget is rendered only when the public site key exists. Without it there is no token to send,
      // and demanding one would block every sign-in. Verification itself stays off until the secret is set.
      if (siteKey && !(await verifyTurnstile(String(f.get("cf-turnstile-response") || "") || undefined, ip))) fail("bot");
      if (!(await signInWithinLimit(email, ip))) fail("rate");
      try { await signIn("resend", { email, redirectTo: next || "/account" }); }
      catch (e) {
        if (isNextRedirect(e)) throw e;
        const m = e instanceof Error ? e.message : "";
        fail(/too many|accessdenied/i.test(m) ? "rate" : "send");
      }
    }}>
      <p className="muted">We'll email you a one-time sign-in link. No password.</p>
      {sp.error === PASS_REFUNDED_CODE && <p className="error">{PASS_REFUNDED_MESSAGE}</p>}
      {sp.error === "rate" && <p className="error">Too many sign-in emails. Try again later.</p>}
      {sp.error === "bot" && <p className="error">Please complete the bot check and try again.</p>}
      {sp.error === "send" && <p className="error">Could not send the sign-in email. Try again in a minute.</p>}
      <input name="email" type="email" required placeholder="you@example.com" className="input" autoComplete="email" />
      {siteKey && <div className="cf-turnstile" data-sitekey={siteKey} style={{ marginTop: 12 }} />}
      <button className="btn" type="submit" style={{ marginTop: 12 }}>Email me a link</button>
    </form>}
    {siteKey && !sp.sent && <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer />}
    </section></main>;
}
