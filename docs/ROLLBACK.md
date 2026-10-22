# Rollback

Production deploys from the `overnight` branch. A rollback puts the site back on a previous build. It does not undo Stripe charges, customers, or subscriptions, and it does not undo Upstash data (plans, page counters, day passes, or rate limits).

## Vercel Instant Rollback

Use this when production is bad and you want the last good site back without waiting for a new build.

1. Open the Notes2Deck project in the Vercel dashboard and go to **Deployments**.
2. Find a production deployment whose status is **Ready**, from before the bad change. The deployment page shows the git commit.
3. Open that deployment's menu and choose **Instant Rollback**. Confirm.
4. Vercel points the production domains, including notes2deck.com, at that deployment. It does not rebuild, and it does not change the `overnight` branch.

The next push to `overnight` deploys again and replaces the rolled-back deployment. Roll the branch back too if that commit should stay gone.

## Revert on `overnight`

Use this when the bad commit should leave the branch, so the following deploy matches the site you rolled back to.

1. Check out `overnight` and pull.
2. Revert the bad commit (or commits), oldest first if you revert more than one: `git revert <sha>`.
3. Run `npm run build` and `npx tsx scripts/test-units.ts`.
4. Push `overnight` only. Do not force-push, and do not rewrite history.

Do not revert by deploying `main` or `preview`. Production follows `overnight`.

## What a rollback does not change

Instant Rollback and a git revert only change the running code.

- Stripe keeps the live customer, subscription, invoice, and payment records. A test-mode customer id that was stored before the live switch is not repaired by rolling back; checkout clears a rejected customer id itself.
- Upstash keeps entitlements, page balances, day-pass expiry, webhook grant keys, and spend counters. Restoring an older deploy does not refund a page or remove a day pass.
