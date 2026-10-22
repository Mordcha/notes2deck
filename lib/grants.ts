import { store } from "./store";

// One grant per Checkout session. A replayed event, or a second event for the same session, does not add the day pass or pack again.
export async function claimGrant(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  return (await store.incrby(`grant:${sessionId}`, 1, 40 * 86400)) === 1;
}
