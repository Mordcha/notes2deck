# Notes2Deck site
Next.js App Router + a Vercel Python function (`api/generate.py`) wrapping the card engine (`api/_engine/ankigen.py`, a copy of `../proto/ankigen.py`; refresh with `npm run sync-engine`).

## Request flow
1. Browser -> `POST /api/ticket` (Next): session (Auth.js), plan (entitlements in Redis), per-user/IP rate limits, docs page quota, global daily xAI spend cap (reserved up front). Returns a 2-minute HMAC ticket bound to sha256(text).
2. Browser -> `POST /api/generate` (Python) with text + ticket: verifies ticket, runs `generate_deck`, returns cards + base64 .apkg.

## Long documents, files, Notion
- Text over 5,000 chars is split server-side (`lib/chunk.ts`) into chunks; `/api/ticket` returns one single-use ticket per chunk plus an assemble ticket. The browser runs up to 3 chunks in parallel (`mode: "cards"`), then `mode: "assemble"` merges and de-duplicates (same cited line + same answer) into one .apkg. Measured: ~5,400 chars ≈ 70 s with the LLM, so a 5,000-char chunk stays far below the 300 s limit.
- PDF: `/api/ticket {kind:"extract"}` (Full docs) -> browser PUTs the file to a presigned Cloudflare R2 URL (when `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` are set; 50 MB) or, without R2, posts it base64 (3 MB) -> `api/extract.py` (pypdfium2; 50 pages, 150,000 chars; deletes the R2 object after reading).
  - **Turning R2 uploads on:** set `NEXT_PUBLIC_R2_UPLOADS=1` (Production) **together with** the four `R2_*` vars, then redeploy (it is a build-time flag). The flag controls the upload size the site advertises and the browser checks (`UPLOAD_LIMIT_BYTES` in `lib/plans.ts`: 50 MB on, 3 MB off); the server follows the `R2_*` vars alone. **Rollback:** unset `NEXT_PUBLIC_R2_UPLOADS` (or set it to anything but `1`) and redeploy; the copy goes back to 3 MB. Remove the `R2_*` vars too if the server should stop issuing R2 upload URLs. .txt/.md are read in the browser. Every deck is charged by characters at generation (1 page = 3,000 chars), PDFs included.
- Notion: `/api/import/notion` reads PUBLIC (published-to-web) pages via Notion's public page endpoint (`lib/notion.ts`); OAuth path is a TODO.
- Tickets are single-use: Python burns the ticket's `jti` in Redis (SET NX) or memory locally.

## Tests
    npx tsx scripts/test-units.ts                               # chunking, Notion conversion, client IP
    node scripts/test-integration.mjs /tmp/n2d_next.log         # see header of the file for how to start servers

## Local
    npm install
    cp .env.example .env.local        # all optional locally; empty = in-memory store, console magic links, stub-free if XAI_API_KEY in env
    python3 scripts/dev_api.py        # Python engine on :8001
    npm run dev                       # :3000 (proxies /api/generate -> :8001)
Sign in at /signin: without AUTH_RESEND_KEY the magic link is printed in the `npm run dev` console.
Stripe (test): `STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs` -> paste price IDs into .env.local;
`stripe listen --forward-to localhost:3000/api/stripe/webhook` -> STRIPE_WEBHOOK_SECRET; pay with card 4242 4242 4242 4242.
Offline webhook test (no Stripe account): start with STRIPE_SECRET_KEY=sk_test_dummy STRIPE_WEBHOOK_SECRET=whsec_local_test, then `node scripts/test-webhook.mjs`.
Screenshots: `node scripts/screens.mjs` (servers running).
<!-- deploy trigger 2026-10-15 -->
