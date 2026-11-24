import { NextResponse } from "next/server";
import { TIERS } from "@/lib/plans";
import { getEnt, pagesLeft } from "@/lib/entitlements";
import { chargesLeft, spendReserved, DAILY_CAP_USD } from "@/lib/limits";
import { quoteBatch, rejectExtraFiles } from "@/lib/batch-upload";
import { log } from "@/lib/log";

const err = (error: string, status: number) => NextResponse.json({ error }, { status });

// Page, rate, and spend check for a Full docs batch. The route has already required a signed-in
// Full docs caller. This does not charge: each deck is billed later by kind "gen".
export async function quoteDocsBatch(email: string, rawLengths: unknown) {
  const count = Array.isArray(rawLengths) ? rawLengths.length : 0;
  const extra = rejectExtraFiles(0, count);
  if (extra) return err(extra, 400);
  const lengths = (rawLengths as unknown[]).map((n) => (typeof n === "number" ? n : Number.NaN));
  const ent = await getEnt(email);
  const lim = TIERS.docs;
  const who = `u:${email}`;
  const at = Date.now();
  const [perHourLeft, perDayLeft, leftPages, spendUsedUsd] = await Promise.all([
    chargesLeft(`${who}:h`, lim.perHour, 3600, at),
    chargesLeft(`${who}:d`, lim.perDay, 86400, at),
    pagesLeft(email, ent),
    spendReserved(new Date(at)),
  ]);
  const quote = quoteBatch({ lengths, pagesLeft: leftPages, perHourLeft, perDayLeft, spendUsedUsd, spendCapUsd: DAILY_CAP_USD });
  if (!quote.ok) return err(quote.error, quote.status);
  log.info("batch_quote", { files: lengths.length, pages: quote.pages });
  return NextResponse.json({ ok: true, pages: quote.pages, perFile: quote.perFile });
}
