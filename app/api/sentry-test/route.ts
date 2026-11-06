// Deliberate Sentry test. Off unless SENTRY_TEST_ERROR=1 and this is not production.
// Returns 404 otherwise. Not linked from any page.
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { flushLogErrors, log } from "@/lib/log";
import { initSentry } from "@/lib/sentry";

export const dynamic = "force-dynamic";

function enabled() {
  return process.env.SENTRY_TEST_ERROR === "1" && process.env.VERCEL_ENV !== "production";
}

function watchIngest() {
  const box: { status?: number } = {};
  try {
    initSentry();
    const transport = Sentry.getClient()?.getTransport() as { send?: (req: unknown) => unknown; __n2d?: boolean } | undefined;
    if (!transport?.send || transport.__n2d) return box;
    const orig = transport.send.bind(transport);
    transport.send = (req: unknown) => {
      const pending = orig(req);
      void Promise.resolve(pending).then((res) => {
        if (res && typeof res === "object" && "statusCode" in res && typeof res.statusCode === "number") box.status = res.statusCode;
      }).catch(() => { box.status = 0; });
      return pending;
    };
    transport.__n2d = true;
  } catch { /* the test response still reports the error path */ }
  return box;
}

export async function GET() {
  if (!enabled()) return new NextResponse(null, { status: 404 });
  const ingest = watchIngest();
  log.error("sentry_test_next", new Error("sentry_test_next"), { route: "/api/sentry-test", status: 500 });
  await flushLogErrors();
  return NextResponse.json({ ok: false, side: "next", ingest: ingest.status ?? null }, { status: 500 });
}
