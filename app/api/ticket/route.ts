import { NextResponse } from "next/server";
import { createHash, randomUUID } from "crypto";
import { safeAuth as auth } from "@/auth";
import { TIERS, CHARS_PER_PAGE, LEGACY_UPLOAD_BYTES, pagesFor, dollarsOf } from "@/lib/plans";
import { getEnt, tierOf, pagesLeft, consumePages, restorePages } from "@/lib/entitlements";
import { allow, refundCharge, reserveSpend, estimateCostUsd, signTicket, holdAttempt, releaseFreeAttempt } from "@/lib/limits";
import { chargePaste, refundPaste, PasteCharge } from "@/lib/paste-caps";
import { r2Config, uploadUrls } from "@/lib/r2";
import { plainFocus } from "@/lib/text";
import { countableNotes, extractFigures, guardImages } from "@/lib/embedded-images";
import { clientIp } from "@/lib/ip";
import { verifyTurnstile } from "@/lib/turnstile";
import { chunkText } from "@/lib/chunk";
import { log } from "@/lib/log";
import { openDocsJob, markJobAssembled, refundStaleJobs } from "@/lib/jobs";
import { sameOrigin } from "@/lib/origin";
import { promptsV1Enabled } from "@/lib/flags";
import { passRefundedPayload } from "@/lib/pass-refunded";
import { UPLOAD_SIGNIN, uploadAccess } from "@/lib/upload-access";
import { quoteDocsBatch } from "@/lib/issue-ticket";

const err = (error: string, status: number) => NextResponse.json({ error }, { status });

// Issues single-use tickets for the Python functions after checking identity, plan, Turnstile (if enabled),
// rate limits, page quota and the global daily spend cap.
//  {kind:"gen", text, card_type, turnstile?}  -> {mode:"deck", ticket, job?} or {mode:"chunked", job, chunks:[{text,ticket}], assembleTicket}
//  {kind:"extract", sha256, bytes}            -> {upload:"r2", putUrl, ticket} or {upload:"base64", ticket}  (PDF upload, Full docs only)
//  {kind:"batch", lengths}                    -> {ok, pages, perFile}  (Full docs quote; does not charge)
//  {kind:"assembled", job}                     -> {ok:true}  (Full docs finished; keeps the page charge)
//  {kind:"release", release}                  -> {ok:true}  (free demo failed before cards; refund that attempt)
export async function POST(req: Request) {
  try { return await issueTicket(req); }
  catch (e) { log.error("ticket_failed", e); return err("Something went wrong. Please try again.", 500); }
}

async function issueExtract(req: Request, body: { sha256?: unknown; bytes?: unknown }) {
  const s = await auth();
  const refunded = passRefundedPayload(s);
  if (refunded) return NextResponse.json(refunded, { status: 401 });
  const email = s?.user?.email?.toLowerCase();
  const tier = email ? tierOf(await getEnt(email)) : "free";
  const gate = uploadAccess(email, tier);
  if (gate || !email) return err(gate?.error ?? UPLOAD_SIGNIN, gate?.status ?? 401);
  if (!sameOrigin(req)) return err("Please refresh the page and try again.", 403);
  if (!process.env.ENGINE_TICKET_SECRET && process.env.VERCEL) {
    log.error("ticket_unconfigured", new Error("ENGINE_TICKET_SECRET missing"));
    return err("The generator isn't available right now.", 503);
  }
  if (email) await refundStaleJobs(email);
  if (!/^[0-9a-f]{64}$/.test(String(body.sha256)) || !(Number.isInteger(Number(body.bytes)) && Number(body.bytes) > 0)) return err("Bad request", 400);
  const bytes = Number(body.bytes);
  // R2 when configured (50 MB); otherwise the old base64 body, which Vercel caps near 4.5 MB.
  // This server check follows the R2_* env vars only. The advertised/browser limit follows NEXT_PUBLIC_R2_UPLOADS
  // (lib/plans.ts UPLOAD_LIMIT_BYTES); set that flag to 1 together with the R2_* vars, or the copy and server disagree.
  const r2 = r2Config();
  const maxBytes = r2 ? TIERS.docs.maxUploadBytes : LEGACY_UPLOAD_BYTES;
  if (bytes > maxBytes) return err(`That file is over ${maxBytes / 1_000_000} MB, the upload limit. Split longer documents into parts of up to ${TIERS.docs.maxPdfPages} pages and upload each part.`, 413);
  if (!(await allow(`u:${email}:x`, 30, 3600))) return err("Too many uploads. Try again in a bit.", 429);
  const limits = { sha: body.sha256, maxPages: TIERS.docs.maxPdfPages, maxChars: TIERS.docs.maxChars, maxBytes, sub: email };
  if (!r2) return NextResponse.json({ upload: "base64", ticket: signTicket({ kind: "extract", ...limits }) });
  const u = uploadUrls(r2, bytes);
  log.info("upload_url", { bytes });
  return NextResponse.json({ upload: "r2", putUrl: u.putUrl,
    ticket: signTicket({ kind: "extract", ttlSec: 900, src: "r2", getUrl: u.getUrl, delUrl: u.delUrl, ...limits }) });
}

// Same order as extract: who is calling, then Full docs, before origin or the quote.
async function issueBatch(req: Request, body: { lengths?: unknown }) {
  const s = await auth();
  const refunded = passRefundedPayload(s);
  if (refunded) return NextResponse.json(refunded, { status: 401 });
  const email = s?.user?.email?.toLowerCase();
  const tier = email ? tierOf(await getEnt(email)) : "free";
  const gate = uploadAccess(email, tier);
  if (gate || !email) return err(gate?.error ?? UPLOAD_SIGNIN, gate?.status ?? 401);
  if (!sameOrigin(req)) return err("Please refresh the page and try again.", 403);
  if (!process.env.ENGINE_TICKET_SECRET && process.env.VERCEL) {
    log.error("ticket_unconfigured", new Error("ENGINE_TICKET_SECRET missing"));
    return err("The generator isn't available right now.", 503);
  }
  await refundStaleJobs(email);
  return quoteDocsBatch(email, body.lengths);
}

async function issueTicket(req: Request) {
  const body = await req.json().catch(() => ({}));
  // File upload is decided here, before origin, Turnstile, size, or a presigned URL.
  if (body.kind === "extract") return issueExtract(req, body);
  if (body.kind === "batch") return issueBatch(req, body);
  if (!sameOrigin(req)) return err("Please refresh the page and try again.", 403);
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
  const s = await auth();
  const refunded = passRefundedPayload(s);
  if (refunded) return NextResponse.json(refunded, { status: 401 });
  const email = s?.user?.email?.toLowerCase();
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

  const rawNotes = String(body.text ?? "");
  const t = countableNotes(rawNotes); const card_type = String(body.card_type ?? "cloze");
  const focus = plainFocus(String(body.focus ?? ""));
  const uploaded = Array.isArray(body.figures) ? body.figures : [];
  const images = guardImages([...extractFigures(rawNotes), ...uploaded]);
  if (!images.ok) return err(images.error, 413);
  if (t.length < 40) return err("Paste at least a few sentences of notes.", 400);
  if (t.length > lim.maxChars) {
    const deckPages = Math.ceil(lim.maxChars / CHARS_PER_PAGE);
    return err(tier === "free"
      ? `The free demo is capped at ${lim.maxChars.toLocaleString()} characters. Get a ${dollarsOf("paste_day")} day pass (${TIERS.paste.maxChars.toLocaleString()} characters per deck) for longer notes.`
      : tier === "docs"
      ? `This is too long for one deck. Full docs allows ${lim.maxChars.toLocaleString()} characters, ${deckPages} pages, per deck. Split longer documents into parts.`
      : `Paste allows up to ${lim.maxChars.toLocaleString()} characters per deck. Split the notes, or use Full docs for up to ${TIERS.docs.maxChars.toLocaleString()}.`, 413);
  }
  const allowBoth = tier !== "free" && !promptsV1Enabled();
  if (!["cloze", "qa", ...(allowBoth ? ["both"] : [])].includes(card_type)) return err("Unsupported card type", 400);

  const at = Date.now();
  // Paste: perHour equals perDay (10) and hour buckets sit inside UTC day buckets, so either refusal is the daily cap.
  const ok = (await allow(`${who}:h`, lim.perHour, 3600, at)) && (await allow(`${who}:d`, lim.perDay, 86400, at)) && (tier !== "free" || (await allow(`ip:${ip}:free-d`, TIERS.free.perDay, 86400, at)));
  if (!ok) return err(tier === "free" ? `Demo limit reached. Try again later, or grab a ${dollarsOf("paste_day")} day pass.`
    : tier === "paste" ? `You've made ${lim.perDay} decks today, the daily Paste limit. It resets at 00:00 UTC.`
    : "Rate limit reached. Try again in a bit.", 429);
  const giveBackRate = async () => { await refundCharge(`${who}:h`, 3600, at); await refundCharge(`${who}:d`, 86400, at); };

  // Every deck is billed by length (3,000 characters = 1 page), pasted or uploaded.
  const pages = pagesFor(t.length);
  if (tier === "docs" && (await pagesLeft(email!, ent)) < pages) { await giveBackRate(); return err("Out of pages this period. Add a page pack on your account page.", 402); }
  let pasteCharge: PasteCharge | undefined;
  if (tier === "paste" && email) {
    const c = await chargePaste(email, ent, t.length, at);
    if (!c.ok) { await giveBackRate(); return err(c.error, c.status); }
    pasteCharge = c.charge;
  }
  const spend = await reserveSpend(estimateCostUsd(t.length), tier === "free");
  if (spend !== "ok" && pasteCharge) await refundPaste(pasteCharge);
  if (spend === "free") return err(`Free capacity is used for today. Try again tomorrow, or get a ${dollarsOf("paste_day")} day pass.`, 503);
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
