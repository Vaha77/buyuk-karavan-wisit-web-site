import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sehBot } from "@/lib/seh-kirim/bot";

export const runtime = "nodejs";
export const maxDuration = 300;

// Vercel Cron, daily: which seh / UCS messages of the last 30 days were deleted in Telegram (lib/seh-kirim/core.ts checkDeleted).
function authorized(header: string | null) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const expected = Buffer.from(secret), received = Buffer.from(header.slice(7));
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...await sehBot().checkDeleted() });
  } catch (error) {
    console.error("Seh deleted check failed", { type: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
