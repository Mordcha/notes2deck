import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getEnt } from "@/lib/entitlements";
import { stripe, baseUrl } from "@/lib/stripe";
export async function POST() {
  const s = await auth(); if (!s?.user?.email) return NextResponse.redirect(new URL("/signin?next=/account", baseUrl()), 303);
  const e = await getEnt(s.user.email);
  if (!e.customerId) return NextResponse.redirect(new URL("/account", baseUrl()), 303);
  const p = await stripe().billingPortal.sessions.create({ customer: e.customerId, return_url: `${baseUrl()}/account` });
  return NextResponse.redirect(p.url, 303);
}
