// JWT sessions have no row to delete. A day-pass refund bumps this counter; cookies
// minted earlier fail the next auth() until the person signs in again.
import { store } from "./store";
import { PASS_REFUNDED_CODE } from "./pass-refunded";

const epochKey = (email: string) => `session-epoch:${email.trim().toLowerCase()}`;
const onceKey = (paymentId: string) => `session-epoch-once:${paymentId}`;

export function epochOf(value: unknown): number {
  const n = typeof value === "number" ? value
    : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value.trim())
    : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function jwtEpochStale(issued: unknown, current: unknown): boolean {
  return epochOf(current) > epochOf(issued);
}

export async function getSessionEpoch(email: string): Promise<number> {
  return epochOf(await store.get(epochKey(email)));
}

export async function bumpSessionEpoch(email: string): Promise<number> {
  return store.incrby(epochKey(email), 1);
}

// One bump per PaymentIntent. A replayed refund must not log a newer sign-in out again.
// The gate is deleted if the epoch write fails so the retry can still bump.
export async function bumpSessionEpochOnce(email: string, paymentId: string): Promise<number> {
  if (!paymentId) return bumpSessionEpoch(email);
  const gate = onceKey(paymentId);
  if ((await store.incrby(gate, 1, 400 * 86400)) !== 1) return getSessionEpoch(email);
  try {
    return await bumpSessionEpoch(email);
  } catch (err) {
    await store.del(gate);
    throw err;
  }
}

type EpochToken = { email?: string | null; sessionEpoch?: number };

// Called only when a JWT is issued. Later auth() reads re-save the cookie; copying
// the store epoch into the token there would undo the logout.
export async function stampSessionEpoch<T extends EpochToken>(
  token: T,
  opts: { userEmail?: string | null; signIn: boolean },
): Promise<T & { sessionEpoch?: number }> {
  if (!opts.signIn) return token;
  const email = (opts.userEmail || token.email || "").trim().toLowerCase();
  if (!email) return { ...token, sessionEpoch: epochOf(token.sessionEpoch) };
  return { ...token, email, sessionEpoch: await getSessionEpoch(email) };
}

type GatedUser = { email?: string | null; name?: string | null; image?: string | null };
type GatedSession = { user?: GatedUser | null; error?: string };

// auth() merges `{ user: token, ...session }`. The returned session has to replace
// `user`, or the JWT email is put back and the stale cookie still counts as signed in.
export async function rejectStaleSession<S extends GatedSession>(session: S, token: EpochToken): Promise<S & { error?: string }> {
  const email = (token.email || "").trim().toLowerCase();
  if (!email) return session;
  if (!jwtEpochStale(token.sessionEpoch, await getSessionEpoch(email))) return session;
  const user = { email: null, name: null, image: null };
  return { ...session, error: PASS_REFUNDED_CODE, user };
}
