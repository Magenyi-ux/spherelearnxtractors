import { NextRequest, NextResponse } from "next/server";
import { clearSession, setSession, validPassword } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { password?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (!validPassword(body.password ?? "")) return NextResponse.json({ error: "Incorrect dashboard password." }, { status: 401 });
  await setSession();
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  await clearSession();
  return NextResponse.json({ ok: true });
}