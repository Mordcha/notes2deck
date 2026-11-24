import { NextResponse } from "next/server";
import { issueTicket } from "@/lib/issue-ticket";
import { log } from "@/lib/log";

const err = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  try { return await issueTicket(req); }
  catch (e) { log.error("ticket_failed", e); return err("Something went wrong. Please try again.", 500); }
}
