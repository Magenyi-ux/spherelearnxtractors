# SphereLearn Cloud Scraper

A low-cost cloud prototype for queueing public website crawls, extracting page content, persisting progress in Supabase, and exporting records for the Examply/SphereLearn dataset pipeline.

## Prototype architecture

- **Dashboard:** Next.js app under `cloud-scraper/`, deployed as a Vercel project with this directory as the root.
- **Persistent queue and data:** Supabase Postgres.
- **Worker:** Python batch worker invoked by GitHub Actions every five minutes and manually via workflow dispatch. State persists in Postgres, so jobs can resume across runs.
- **Exports:** JSONL, JSON and CSV.
- **Extractor:** generic HTML text extractor with a basic heuristic label for likely exam-question pages. Site-specific plugins should be added after a sample target site is selected.

This is a scheduled batch worker, not an always-running process. On a free prototype, jobs may wait between scheduled runs. For high-volume crawling, move the worker to a dedicated queue/worker host and add concurrency controls.

## Setup

### 1. Supabase
1. Create a dedicated Supabase project for this tool (do not reuse a production project without approval).
2. Run `sql/schema.sql` in the SQL editor.
3. Copy the project URL and service-role key into secure server-side settings. Never expose the service-role key to the browser.

### 2. Dashboard on Vercel
1. Import the repository into Vercel.
2. Set **Root Directory** to `cloud-scraper`.
3. Use the default Next.js build settings.
4. Add these Production and Preview environment variables:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `DASHBOARD_PASSWORD` — a long unique password
   - `SESSION_SECRET` — a random secret of at least 32 bytes
5. Deploy. The dashboard uses a signed, HTTP-only, SameSite=Strict cookie.

### 3. Worker secrets
In GitHub repository Settings → Secrets and variables → Actions, add:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

The root-level `.github/workflows/spherelearn-cloud-worker.yml` workflow runs a small batch every five minutes. You can also run it manually from Actions.

### 4. Local dashboard
```bash
cd cloud-scraper
cp .env.example .env.local
npm install
npm run dev
```

Fill in local environment values before starting.

## Dataset format
Each record includes `source_url`, `title`, `content`, `record_type`, `metadata`, `content_hash`, and `created_at`. Export endpoints are protected by dashboard session and support `jsonl`, `json`, and `csv`. Export is capped at 10,000 records per request in this prototype.

## Responsible crawling and limits
- Crawl only sites you have permission to collect from and content you are allowed to store or redistribute.
- The worker stays on the starting hostname, checks robots.txt, uses conservative timeouts, and caps each job at 500 pages.
- Do not use this system to bypass logins, paywalls, CAPTCHAs, rate limits or other access controls.
- Review extracted content for copyright permissions, accuracy, duplicates and answer correctness before adding it to Examply.
- For real production use, add authentication/authorization per user, request-level rate limits, stronger network egress protections, job cancellation, backoff, structured logs, and a site-specific extractor plugin system.
