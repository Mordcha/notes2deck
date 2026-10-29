// Whether a Stripe charge should take back a day pass. Partial refunds do not.
// A dispute is the customer challenging that purchase, so it revokes the same way as a full refund.
import { updateEnt, revokeDayPass } from "./entitlements";
import { claimRevoke, releaseRevoke } from "./grants";
import { bumpSessionEpochOnce } from "./session-epoch";


export function isFullRefund(amount: number, amountRefunded: number): boolean {
  return amount > 0 && amountRefunded >= amount;
}

export function dayPassRevokeAction(opts: {
  plan?: string | null;
  amount?: number | null;
  amountRefunded?: number | null;
  dispute?: boolean;
}): "revoke" | "partial" | "not_day_pass" | "missing" {
  if (!opts.plan) return "missing";
  if (opts.plan !== "paste_day") return "not_day_pass";
  if (opts.dispute) return "revoke";
  if (!isFullRefund(opts.amount || 0, opts.amountRefunded || 0)) return "partial";
  return "revoke";
}

export type DayPassRevokeSkip = "partial" | "not_day_pass" | "missing" | "already";

// Full day-pass refund or dispute: take back one grant and bump the session epoch
// so JWTs issued before this write stop authenticating. Partial refunds and other
// plans do not. A second delivery of the same payment does not take a second day
// off a stacked pass; it only finishes the epoch bump if the first attempt died
// after the entitlement write.
export async function applyDayPassRevoke(opts: {
  email?: string | null;
  plan?: string | null;
  amount?: number | null;
  amountRefunded?: number | null;
  dispute?: boolean;
  paymentId: string;
}): Promise<{ ok: true } | { ok: false; reason: DayPassRevokeSkip }> {
  const action = dayPassRevokeAction(opts);
  const email = (opts.email || "").trim().toLowerCase();
  if (!email) return { ok: false, reason: "missing" };
  if (action !== "revoke") return { ok: false, reason: action };
  if (!(await claimRevoke(opts.paymentId))) {
    if (opts.paymentId) await bumpSessionEpochOnce(email, opts.paymentId);
    return { ok: false, reason: "already" };
  }
  let revoked = false;
  try {
    await updateEnt(email, (e) => revokeDayPass(e));
    revoked = true;
    await bumpSessionEpochOnce(email, opts.paymentId);
  } catch (err) {
    if (!revoked) await releaseRevoke(opts.paymentId);
    throw err;
  }
  return { ok: true };
}
