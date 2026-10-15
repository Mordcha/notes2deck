# Notes2Deck site
Next.js App Router + a Vercel Python function (`api/generate.py`) wrapping the card engine (`api/_engine/ankigen.py`, a copy of `../proto/ankigen.py`; refresh with `npm run sync-engine`).

## Request flow
1. Browser -> `POST /api/ticket` (Next): session (Auth.js), plan (entitlements in Redis), per-user/IP rate limits, docs page quota, global daily xAI spend cap (reserved up front). Returns a 2-minute HMAC ticket bound to sha256(text).
2. Browser -> `POST /api/generate` (Python) with text + ticket: verifies ticket, runs `generate_deck`, returns cards + base64 .apkg.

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
