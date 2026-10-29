import { store } from "./store";

// One grant per Checkout session. A replayed event, or a second event for the same session, does not add the day pass or pack again.
export async function claimGrant(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  return (await store.incrby(`grant:${sessionId}`, 1, 40 * 86400)) === 1;
}

const revokeKey = (paymentId: string) => `revoke:${paymentId}`;

// One revoke per PaymentIntent (or charge id). A refund replay, or a dispute after the refund, does not subtract the pass twice.
// Kept well past Stripe's dispute window so a late duplicate cannot revoke a newer pass.
export async function claimRevoke(paymentId: string): Promise<boolean> {
  if (!paymentId) return false;
  return (await store.incrby(revokeKey(paymentId), 1, 400 * 86400)) === 1;
}

// Drop the claim when the entitlement write failed, so Stripe's retry can revoke.
export async function releaseRevoke(paymentId: string): Promise<void> {
  if (!paymentId) return;
  await store.del(revokeKey(paymentId));
}
