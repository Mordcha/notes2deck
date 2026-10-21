import { signIn } from "@/auth";
export const metadata = { title: "Sign in", description: "Email yourself a one-time link to sign in to Notes2Deck. No password.", alternates: { canonical: "/signin" }, robots: { index: false } };
export default async function SignIn({ searchParams }: { searchParams: Promise<{ sent?: string; next?: string }> }) {
  const sp = await searchParams;
  return <main><section style={{ maxWidth: 420 }}><h1>Sign in</h1>
    {sp.sent ? <p className="notice">Check your email for a sign-in link.</p> :
    <form action={async (f: FormData) => { "use server"; await signIn("resend", { email: String(f.get("email")), redirectTo: sp.next || "/account" }); }}>
      <p className="muted">We'll email you a one-time sign-in link. No password.</p>
      <input name="email" type="email" required placeholder="you@example.com" className="input" />
      <button className="btn" type="submit" style={{ marginTop: 12 }}>Email me a link</button>
    </form>}</section></main>;
}
