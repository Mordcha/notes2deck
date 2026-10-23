import { NextResponse } from "next/server";
import { createHash, randomUUID } from "crypto";
import { safeAuth as auth } from "@/auth";
import { TIERS, CHARS_PER_PAGE, pagesFor } from "@/lib/plans";
import { getEnt, tierOf, pagesLeft, consumePages, restorePages } from "@/lib/entitlements";
import { allow, reserveSpend, estimateCostUsd, signTicket, holdAttempt, releaseFreeAttempt } from "@/lib/limits";
import { acceptedPdfPages } from "@/lib/pdf-proof";
import { plainNotes, plainFocus } from "@/lib/text";
import { clientIp } from "@/lib/ip";
import { verifyTurnstile } from "@/lib/turnstile";
import { chunkText } from "@/lib/chunk";
import { log } from "@/lib/log";
import { openDocsJob, markJobAssembled, refundStaleJobs } from "@/lib/jobs";
import { sameOrigin } from "@/lib/origin";
import { promptsV1Enabled } from "@/lib/flags";

const err = (error: string, status: number) => NextResponse.json({ error }, { status });

// Issues single-use tickets for the Python functions after checking identity, plan, Turnstile (if enabled),
// rate limits, page quota and the global daily spend cap.
//  {kind:"gen", text, card_type, turnstile?}  -> {mode:"deck", ticket, job?} or {mode:"chunked", job, chunks:[{text,ticket}], assembleTicket}
//  {kind:"extract", sha256, bytes}            -> {ticket}   (PDF upload, Full docs only)
//  {kind:"assembled", job}                     -> {ok:true}  (Full docs finished; keeps the page charge)
//  {kind:"release", release}                  -> {ok:true}  (free demo failed before cards; refund that attempt)
export async function POST(req: Request) {
  try { return await issueTicket(req); }
  catch (e) { log.error("ticket_failed", e); return err("Something went wrong. Please try again.", 500); }
}
async function issueTicket(req: Request) {
  if (!sameOrigin(req)) return err("Please refresh the page and try again.", 403);
  const body = await req.json().catch(() => ({}));
  // Before Turnstile and before any new rate-limit charge. Invalid tokens still return ok so a retry cannot burn quota.
  if (body.kind === "release") {
    await releaseFreeAttempt(String(body.release ?? ""));
    return NextResponse.json({ ok: true });
  }
  if (!process.env.ENGINE_TICKET_SECRET && process.env.VERCEL) {
    log.error("ticket_unconfigured", new Error("ENGINE_TICKET_SECRET missing"));
    return err("The generator isn't available right now.", 503);
  }
  const ip = clientIp(req.headers);
  const s = await auth(); const email = s?.user?.email?.toLowerCase();
  if (email) await refundStaleJobs(email);
  const ent = email ? await getEnt(email) : {};
  const tier = tierOf(ent); const lim = TIERS[tier];
  const who = email ? `u:${email}` : `ip:${ip}`;

  if (body.kind === "assembled") {
    if (!email) return err("Sign in required.", 401);
    if (!(await markJobAssembled(email, String(body.job ?? "")))) return err("Unknown job.", 404);
    return NextResponse.json({ ok: true });
  }

  // Bot check is free-tier only. Paid plans are signed in and rate-limited per account.
  if (tier === "free" && !(await verifyTurnstile(body.turnstile, ip))) return err("Please complete the bot check and try again.", 403);

  if (body.kind === "extract") {
    if (tier !== "docs" || !email) return err("File upload is part of the Full docs plan.", 402);
    if (!/^[0-9a-f]{64}$/.test(String(body.sha256)) || !(Number(body.bytes) > 0)) return err("Bad request", 400);
    if (Number(body.bytes) > TIERS.docs.maxUploadBytes) return err(`That file is too big for your plan. Full docs accepts uploads up to ${TIERS.docs.maxUploadBytes / 1_000_000} MB.`, 413);
    if (!(await allow(`${who}:x`, 30, 3600))) return err("Too many uploads. Try again in a bit.", 429);
    return NextResponse.json({ ticket: signTicket({ kind: "extract", sha: body.sha256, maxPages: TIERS.docs.maxPdfPages, maxChars: TIERS.docs.maxChars, sub: email }) });
  }

  const t = plainNotes(String(body.text ?? "")).trim(); const card_type = String(body.card_type ?? "cloze");
  const focus = plainFocus(String(body.focus ?? ""));
  if (t.length < 40) return err("Paste at least a few sentences of notes.", 400);
  if (t.length > lim.maxChars) {
    const deckPages = Math.ceil(lim.maxChars / CHARS_PER_PAGE);
    return err(tier === "free"
      ? `The free demo is capped at ${lim.maxChars.toLocaleString()} characters. Get a $1 day pass for longer notes.`
      : tier === "docs"
      ? `This is too long for one deck. Full docs allows ${lim.maxChars.toLocaleString()} characters, about ${deckPages} pages, per deck.`
      : `Your plan allows up to ${lim.maxChars.toLocaleString()} characters per deck.`, 413);
  }
  const allowBoth = tier !== "free" && !promptsV1Enabled();
  if (!["cloze", "qa", ...(allowBoth ? ["both"] : [])].includes(card_type)) return err("Unsupported card type", 400);

  const at = Date.now();
  const ok = (await allow(`${who}:h`, lim.perHour, 3600, at)) && (await allow(`${who}:d`, lim.perDay, 86400, at))
    && (tier !== "free" || (await allow(`ip:${ip}:free-d`, TIERS.free.perDay, 86400, at)));
  if (!ok) return err(tier === "free" ? "Demo limit reached. Try again later, or grab a $1 day pass." : "Rate limit reached. Try again in a bit.", 429);

  // Pasted text is billed by length. A PDF page count counts only when extract signed it for this
  // account and this exact text. A missing or lowered pdfPages falls back to the character estimate.
  const pdfPages = tier === "docs" && email ? acceptedPdfPages(body.pdfPages, body.pdfProof, t, email) : undefined;
  const pages = pagesFor(t.length, pdfPages);
  if (tier === "docs" && (await pagesLeft(email!, ent)) < pages) return err("Out of pages this period. Add a page pack on your account page.", 402);
  const spend = await reserveSpend(estimateCostUsd(t.length), tier === "free");
  if (spend === "free") return err("Free capacity is used for today. Try again tomorrow, or get a $1 day pass.", 503);
  if (spend === "global") return err("We're at today's capacity. Please try again tomorrow.", 503);
  const split = tier === "docs" ? await consumePages(email!, ent, pages) : undefined;
  // Read after the deduction. Pack pages live on the entitlement, monthly use lives in the counter.
  const pagesLeftNow = split ? await pagesLeft(email!, await getEnt(email!)) : undefined;

  const sha = (x: string) => createHash("sha256").update(x).digest("hex");
  const chunks = chunkText(t);
  const job = chunks.length > 1 || split ? randomUUID() : undefined;
  if (split && job) {
    try { await openDocsJob(email!, job, pages, split); }
    catch (e) { await restorePages(email!, split); throw e; }
  }
  log.info("ticket", { tier, chars: t.length, chunks: chunks.length, pages: split ? pages : 0, job });
  const balance = pagesLeftNow != null ? { pagesLeft: pagesLeftNow } : {};
  const ticketFor = (text: string, ttlSec?: number) => signTicket({ sha: sha(text), maxChars: lim.maxChars, cardTypes: [card_type], focus, ...balance, ...(job ? { job } : {}), ...(ttlSec ? { ttlSec } : {}) });
  if (chunks.length === 1) {
    const ticket = ticketFor(t);
    // Free notes are one chunk (1,500 chars, chunks are 3,500). Hold that ticket's charges so a pre-card failure can be returned.
    if (tier === "free") await holdAttempt(ticket, who, ip, at);
    return NextResponse.json({ mode: "deck", tier, ...balance, ...(job ? { job } : {}), ticket });
  }
  return NextResponse.json({
    mode: "chunked", tier, job, ...balance,
    chunks: chunks.map((c) => ({ text: c, ticket: ticketFor(c, 1800) })),
    assembleTicket: signTicket({ kind: "assemble", job, maxCards: 5000, ttlSec: 3600, ...balance }),
  });
}
