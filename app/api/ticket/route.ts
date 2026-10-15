import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { safeAuth as auth } from "@/auth";
import { TIERS, CHARS_PER_PAGE } from "@/lib/plans";
import { getEnt, tierOf, pagesLeft, consumePages } from "@/lib/entitlements";
import { allow, reserveSpend, estimateCostUsd, signTicket } from "@/lib/limits";

// Step 1 of a generation: check identity, plan, rate limits, page quota and the global daily spend cap,
// then hand back a 2-minute ticket bound to this exact text. Step 2: browser POSTs text + ticket to /api/generate (Python).
export async function POST(req: Request) {
  const { text = "", card_type = "cloze" } = await req.json().catch(() => ({}));
  const t = String(text).trim();
  if (!process.env.ENGINE_TICKET_SECRET && process.env.VERCEL) return NextResponse.json({ error: "Generator not configured yet (ENGINE_TICKET_SECRET)." }, { status: 503 });
  const ip = (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "local").split(",")[0].trim();
  const s = await auth(); const email = s?.user?.email?.toLowerCase();
  const ent = email ? await getEnt(email) : {};
  const tier = tierOf(ent); const lim = TIERS[tier];
  const who = email ? `u:${email}` : `ip:${ip}`;

  if (t.length < 40) return NextResponse.json({ error: "Paste at least a few sentences of notes." }, { status: 400 });
  if (t.length > lim.maxChars) return NextResponse.json({ error: tier === "free"
    ? `The free demo is capped at ${lim.maxChars.toLocaleString()} characters. Get a $1 day pass for longer notes.`
    : `Your plan allows up to ${lim.maxChars.toLocaleString()} characters per deck.` }, { status: 413 });
  if (!["cloze", "qa", ...(tier === "free" ? [] : ["both"])].includes(card_type)) return NextResponse.json({ error: "Unsupported card type" }, { status: 400 });

  const ok = (await allow(`${who}:h`, lim.perHour, 3600)) && (await allow(`${who}:d`, lim.perDay, 86400))
    && (tier !== "free" || (await allow(`ip:${ip}:free-d`, TIERS.free.perDay, 86400)));
  if (!ok) return NextResponse.json({ error: tier === "free" ? "Demo limit reached. Try again later, or grab a $1 day pass." : "Rate limit reached. Try again in a bit." }, { status: 429 });

  if (tier === "docs") {
    const pages = Math.ceil(t.length / CHARS_PER_PAGE);
    if ((await pagesLeft(email!, ent)) < pages) return NextResponse.json({ error: "Out of pages this period. Add a page pack on your account page." }, { status: 402 });
    await consumePages(email!, ent, pages);
  }
  if (!(await reserveSpend(estimateCostUsd(t.length))))
    return NextResponse.json({ error: "We're at today's capacity. Please try again tomorrow." }, { status: 503 });

  const sha = createHash("sha256").update(t).digest("hex");
  return NextResponse.json({ ticket: signTicket({ sha, maxChars: lim.maxChars, cardTypes: [card_type] }), tier });
}
