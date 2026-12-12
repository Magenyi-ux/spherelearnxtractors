import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "@/lib/auth";
import { dbRequest, validatePublicUrl } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!await hasSession()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const jobs = await dbRequest("crawler_jobs?select=id,start_url,status,max_pages,pages_discovered,pages_processed,records_found,last_error,created_at,updated_at&order=created_at.desc&limit=50");
    return NextResponse.json({ jobs });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load jobs." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!await hasSession()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: { url?: string; maxPages?: number };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  let url: string;
  try { url = validatePublicUrl(body.url ?? ""); } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid URL." }, { status: 400 });
  }
  const maxPages = Math.min(500, Math.max(1, Math.floor(Number(body.maxPages) || 50)));
  try {
    const created = await dbRequest("crawler_jobs", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify([{ start_url: url, status: "queued", max_pages: maxPages }])
    });
    const job = created?.[0];
    if (!job?.id) throw new Error("Job was not created.");
    await dbRequest("crawler_pages", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify([{ job_id: job.id, url, depth: 0, status: "pending" }])
    });
    return NextResponse.json({ job }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create job." }, { status: 503 });
  }
}