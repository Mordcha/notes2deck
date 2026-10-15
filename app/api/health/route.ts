import { NextResponse } from "next/server";
import { health, visibleHealth } from "@/lib/health";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const h = await health();
  const body = visibleHealth(h, req.headers.get("health_token"));
  return NextResponse.json(body, { status: h.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
