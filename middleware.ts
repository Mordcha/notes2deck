import { NextResponse, type NextRequest } from "next/server";
import { markerRedirect } from "@/lib/marker-redirect";

// Maintenance mode. ON unless the MAINTENANCE env var is exactly "0".
// Every request gets a 503 maintenance page, except the Stripe webhook (so Stripe events,
// e.g. subscription cancellations, still land) and the favicon.
// api/generate.py and api/extract.py (Vercel Python functions) carry the same guard
// themselves, in case this middleware does not run in front of them.
// To bring the site back: set MAINTENANCE=0 in Vercel production env and redeploy, or revert this commit.

const PASS = new Set(["/api/stripe/webhook", "/api/stripe/webhook/", "/favicon.ico"]);
// Sentry smoke routes. Reachable during maintenance only when the test flag is on and this is not production.
const SENTRY_TEST = new Set(["/api/sentry-test", "/api/sentry-test/", "/api/sentry_test", "/api/sentry_test/"]);

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Notes2Deck is offline for maintenance</title>
<style>
html,body{margin:0;height:100%;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;background:#f1f5f9;line-height:1.55}
main{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}
.box{max-width:520px;background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:36px 32px;text-align:center}
.logo{font-weight:800;font-size:26px;letter-spacing:-0.045em;margin:0 0 18px}.logo span{color:#4f46e5}
h1{font-size:24px;line-height:1.25;margin:0 0 12px}p{margin:0;color:#334155}a{color:#4f46e5}
</style></head>
<body><main><div class="box">
<div class="logo">Notes<span>2</span>Deck</div>
<h1>Notes2Deck is offline for maintenance.</h1>
<p>We'll be back soon.</p>
<p style="margin-top:16px">Questions? <a href="mailto:support@notes2deck.com">support@notes2deck.com</a></p>
</div></main></body></html>
`;

export function middleware(req: NextRequest) {
  if (process.env.MAINTENANCE === "0") {
    if (markerRedirect(req.nextUrl.pathname)) {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return NextResponse.redirect(url, 308);
    }
    return NextResponse.next();
  }
  if (PASS.has(req.nextUrl.pathname)) return NextResponse.next();
  if (process.env.SENTRY_TEST_ERROR === "1" && process.env.VERCEL_ENV !== "production" && SENTRY_TEST.has(req.nextUrl.pathname)) return NextResponse.next();
  return new NextResponse(req.method === "HEAD" ? null : HTML, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": "86400",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}

// Run on every path (including /_next/*, /api/*, and files); the exceptions are handled above.
export const config = { matcher: ["/", "/:path*"] };
