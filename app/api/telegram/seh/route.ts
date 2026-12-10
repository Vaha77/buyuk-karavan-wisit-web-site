import { after, NextResponse } from "next/server";
import { sehBot } from "@/lib/seh-kirim/bot";
import type { SehUpdate } from "@/lib/seh-kirim/core";

export const runtime = "nodejs";
// The AI reading runs in after(), past the immediate 200.
export const maxDuration = 60;

export async function POST(request: Request) {
  const update = await request.json().catch(() => null) as SehUpdate | null;
  const { status, run } = await sehBot().receive(request.headers.get("x-telegram-bot-api-secret-token"), update);
  if (run) after(() => run().catch(error => console.error("Seh bot update failed", { type: error instanceof Error ? error.name : "UnknownError", message: error instanceof Error ? error.message : undefined })));
  return NextResponse.json({ ok: status === 200 }, { status });
}
