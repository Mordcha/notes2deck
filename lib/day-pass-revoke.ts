// Whether a Stripe charge should take back a day pass. Partial refunds do not.
// A dispute is the customer challenging that purchase, so it revokes the same way as a full refund.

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
