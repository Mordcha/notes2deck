import { NextResponse } from "next/server";
import { safeAuth as auth } from "@/auth";
import { getEnt, tierOf } from "@/lib/entitlements";
import { allow } from "@/lib/limits";
import { TIERS, CHARS_PER_PAGE } from "@/lib/plans";
import { importPublicNotionPage, notionImportError } from "@/lib/notion";
import { sameOrigin } from "@/lib/origin";
import { log } from "@/lib/log";
import { passRefundedPayload } from "@/lib/pass-refunded";

// POST {url} -> {title, text}. Full docs only. Text is returned to the editor; pages are charged when generating.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Please refresh the page and try again." }, { status: 403 });
  const s = await auth();
  const refunded = passRefundedPayload(s);
  if (refunded) return NextResponse.json(refunded, { status: 401 });
  const email = s?.user?.email?.toLowerCase();
  if (!email || tierOf(await getEnt(email)) !== "docs") return NextResponse.json({ error: "Notion import is part of the Full docs plan." }, { status: 402 });
  if (!(await allow(`u:${email}:notion`, 30, 3600))) return NextResponse.json({ error: "Too many imports. Try again in a bit." }, { status: 429 });
  const { url = "" } = await req.json().catch(() => ({}));
  try {
    const r = await importPublicNotionPage(String(url));
    if (r.text.length < 40) return NextResponse.json({ error: "That page has no text we can read." }, { status: 422 });
    if (r.text.length > TIERS.docs.maxChars) {
      const pages = Math.ceil(r.text.length / CHARS_PER_PAGE);
      const maxPages = Math.ceil(TIERS.docs.maxChars / CHARS_PER_PAGE);
      return NextResponse.json({ error: `That Notion page is about ${pages} pages. Full docs allows about ${maxPages} pages (${TIERS.docs.maxChars.toLocaleString()} characters) per deck.` }, { status: 413 });
    }
    log.info("notion_import", { chars: r.text.length });
    return NextResponse.json(r);
  } catch (e) {
    const m = (e as Error).message;
    const resp = notionImportError(m);
    if (resp.error === "Notion didn't respond. Please try again.") log.error("notion_import_failed", e);
    return NextResponse.json({ error: resp.error }, { status: resp.status });
  }
}
