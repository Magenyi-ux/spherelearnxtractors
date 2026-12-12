import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "@/lib/auth";
import { dbRequest } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!await hasSession()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const format = request.nextUrl.searchParams.get("format") ?? "jsonl";
  const jobId = request.nextUrl.searchParams.get("jobId");
  if (!["jsonl", "json", "csv"].includes(format)) return NextResponse.json({ error: "Supported formats: jsonl, json, csv." }, { status: 400 });
  try {
    const filter = jobId ? "&job_id=eq." + encodeURIComponent(jobId) : "";
    const rows = await dbRequest("scraped_records?select=source_url,title,content,record_type,metadata,content_hash,created_at&order=created_at.asc" + filter + "&limit=10000");
    const records = Array.isArray(rows) ? rows : [];
    let output = "";
    let contentType = "application/x-ndjson; charset=utf-8";
    if (format === "json") { output = JSON.stringify(records, null, 2); contentType = "application/json; charset=utf-8"; }
    else if (format === "csv") {
      const keys = ["source_url", "title", "content", "record_type", "metadata", "content_hash", "created_at"];
      const cell = (value: unknown) => '"' + String(typeof value === "object" && value !== null ? JSON.stringify(value) : value ?? "").replace(/"/g, '""') + '"';
      output = [keys.join(","), ...records.map((row: Record<string, unknown>) => keys.map(k => cell(row[k])).join(","))].join("\n");
      contentType = "text/csv; charset=utf-8";
    } else output = records.map((row: unknown) => JSON.stringify(row)).join("\n");
    return new NextResponse(output, { headers: { "Content-Type": contentType, "Content-Disposition": 'attachment; filename="spherelearn-dataset.' + format + '"' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Export failed." }, { status: 503 });
  }
}