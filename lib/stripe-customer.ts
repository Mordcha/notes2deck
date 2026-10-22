import type { Ent } from "./entitlements";
import { getEnt, setCustomerEmail, updateEnt } from "./entitlements";
import { stripe } from "./stripe";
import { log } from "./log";

// A test-mode customer id is rejected after the live-key switch. The message is the
// discriminator: resource_missing is also used for a bad price, which must not wipe the account.
export function missingStripeCustomer(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; raw?: { code?: string; message?: string } };
  const code = e.code || e.raw?.code || "";
  const message = `${e.message || ""} ${e.raw?.message || ""}`;
  return /no such customer/i.test(message) && (code === "" || code === "resource_missing");
}

// Drop the id Stripe no longer recognizes, and the subscription that lived on that customer.
// A day pass and page packs were granted here and stay.
export function dropStaleBilling(e: Ent): Ent {
  const next = { ...e };
  delete next.customerId;
  delete next.sub;
  return next;
}

async function rememberCustomer(email: string) {
  const customer = (await stripe().customers.create({ email })).id;
  await setCustomerEmail(customer, email);
  await updateEnt(email, (x) => ({ ...x, customerId: customer }));
  return customer;
}

async function forgetCustomer(email: string) {
  log.warn("stripe_customer_stale");
  await updateEnt(email, dropStaleBilling);
}

// Saved id, or a new customer after a stale one is cleared. Throws on any other Stripe error.
export async function ensureStripeCustomer(email: string): Promise<string> {
  const saved = (await getEnt(email)).customerId;
  if (saved) {
    try {
      const c = await stripe().customers.retrieve(saved);
      if (!c.deleted) return saved;
    } catch (err) {
      if (!missingStripeCustomer(err)) throw err;
    }
    await forgetCustomer(email);
  }
  return rememberCustomer(email);
}

// One retry when Checkout or the portal rejects the id we just trusted.
export async function withStripeCustomer<T>(email: string, fn: (customerId: string) => Promise<T>): Promise<T> {
  const customer = await ensureStripeCustomer(email);
  try {
    return await fn(customer);
  } catch (err) {
    if (!missingStripeCustomer(err)) throw err;
    await forgetCustomer(email);
    return fn(await ensureStripeCustomer(email));
  }
}
