"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type Job = {
  id: string; start_url: string; status: string; max_pages: number;
  pages_discovered: number; pages_processed: number; records_found: number;
  last_error?: string | null; created_at: string;
};

export default function Home() {
  const [password, setPassword] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState("50");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const loadJobs = useCallback(async () => {
    const response = await fetch("/api/jobs", { cache: "no-store" });
    if (response.status === 401) { setAuthenticated(false); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load jobs.");
    setJobs(data.jobs || []);
  }, []);

  useEffect(() => {
    let live = true;
    fetch("/api/jobs", { cache: "no-store" }).then(async r => {
      if (live && r.ok) { setAuthenticated(true); const data = await r.json(); setJobs(data.jobs || []); }
    }).catch(() => {}).finally(() => { if (live) setChecking(false); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    const timer = setInterval(() => { loadJobs().catch(e => setError(e.message)); }, 10000);
    return () => clearInterval(timer);
  }, [authenticated, loadJobs]);

  async function login(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Login failed.");
      setAuthenticated(true); setPassword(""); await loadJobs();
    } catch (e) { setError(e instanceof Error ? e.message : "Login failed."); }
    finally { setBusy(false); setChecking(false); }
  }

  async function submitJob(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const r = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, maxPages: Number(maxPages) }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Could not queue job.");
      setUrl(""); setNotice("Job queued. The cloud worker will pick it up on its next run."); await loadJobs();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not queue job."); }
    finally { setBusy(false); }
  }

  async function logout() {
    await fetch("/api/auth", { method: "DELETE" }); setAuthenticated(false); setJobs([]);
  }

  const totalPages = jobs.reduce((sum, j) => sum + (j.pages_processed || 0), 0);
  const totalRecords = jobs.reduce((sum, j) => sum + (j.records_found || 0), 0);
  const active = jobs.filter(j => ["queued", "running"].includes(j.status)).length;

  if (checking) return <main className="center"><div className="loader" /><p>Loading workspace…</p></main>;
  if (!authenticated) return <main className="login-wrap"><div className="login-card">
    <div className="brand-mark">SL</div><p className="eyebrow">SPHERELEARN / DATA SYSTEMS</p><h1>Cloud Scraper</h1>
    <p className="muted">A cloud workspace for collecting, validating and exporting educational datasets.</p>
    <form onSubmit={login} className="stack"><label>Dashboard password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label><button disabled={busy}>{busy ? "Signing in…" : "Open workspace"} <span>→</span></button></form>
    {error && <p className="error">{error}</p>}<p className="tiny">Private workspace · No public job submission</p>
  </div></main>;

  return <main className="shell">
    <header className="topbar"><div className="brand"><div className="brand-mark">SL</div><div><strong>SphereLearn</strong><span>Cloud Scraper</span></div></div><div className="top-actions"><span className="live"><i /> WORKSPACE</span><button className="ghost" onClick={logout}>Sign out</button></div></header>
    <section className="hero"><div><p className="eyebrow">DATA COLLECTION / CONTROL PLANE</p><h1>Scrape with purpose.</h1><p className="muted hero-copy">Queue a permitted public website. The worker crawls in batches, saves structured records and keeps job progress in the cloud.</p></div><div className="hero-stamp"><span>SL</span><small>EXAMPLy<br/>DATA PIPELINE</small></div></section>
    <section className="stats">
      <article className="stat"><span>ACTIVE JOBS</span><strong>{active}</strong><small>Queued or running</small></article>
      <article className="stat"><span>PAGES PROCESSED</span><strong>{totalPages.toLocaleString()}</strong><small>Across visible jobs</small></article>
      <article className="stat"><span>RECORDS COLLECTED</span><strong>{totalRecords.toLocaleString()}</strong><small>Deduplicated content</small></article>
      <article className="stat"><span>WORKER MODE</span><strong className="mode">BATCH</strong><small>Scheduled cloud runs</small></article>
    </section>
    <section className="main-grid">
      <article className="panel"><div className="panel-head"><div><p className="eyebrow">NEW COLLECTION</p><h2>Create a crawl job</h2></div><span className="number">01</span></div>
        <form onSubmit={submitJob} className="stack"><label>Starting URL<input type="url" placeholder="https://example.org/resources" value={url} onChange={e => setUrl(e.target.value)} required /></label><label>Maximum pages<select value={maxPages} onChange={e => setMaxPages(e.target.value)}><option value="10">10 pages · test</option><option value="50">50 pages · small</option><option value="100">100 pages · medium</option><option value="250">250 pages · large</option><option value="500">500 pages · maximum</option></select></label><button disabled={busy}>{busy ? "Queueing…" : "Queue scraping job"} <span>→</span></button></form>
        {notice && <p className="success">{notice}</p>}{error && <p className="error">{error}</p>}<p className="tiny">Only public HTTP/HTTPS pages. The worker is designed to respect robots.txt, crawl limits and site access controls.</p>
      </article>
      <article className="panel export-panel"><div className="panel-head"><div><p className="eyebrow">EXAMPly / OUTPUT</p><h2>Export dataset</h2></div><span className="number">02</span></div><p className="muted">Download extracted records for review or integration into the SphereLearn question pipeline.</p><div className="export-list"><a href="/api/export?format=jsonl"> <span className="file-tag">JL</span><span><strong>JSONL</strong><small>One record per line · recommended</small></span><b>↗</b></a><a href="/api/export?format=json"><span className="file-tag">JS</span><span><strong>JSON</strong><small>Structured dataset</small></span><b>↗</b></a><a href="/api/export?format=csv"><span className="file-tag">CSV</span><span><strong>CSV</strong><small>Spreadsheet-compatible</small></span><b>↗</b></a></div><p className="tiny">Exports are capped at 10,000 records per request in this prototype.</p></article>
    </section>
    <section className="panel jobs-panel"><div className="panel-head"><div><p className="eyebrow">JOB QUEUE</p><h2>Recent collections</h2></div><button className="ghost" onClick={() => loadJobs().catch(e => setError(e.message))}>↻ Refresh</button></div>
      {jobs.length === 0 ? <div className="empty"><div className="empty-icon">↘</div><strong>No crawl jobs yet</strong><p>Submit a website above to start your first collection.</p></div> : <div className="table-wrap"><table><thead><tr><th>START URL</th><th>STATUS</th><th>PROGRESS</th><th>RECORDS</th><th>CREATED</th></tr></thead><tbody>{jobs.map(job => <tr key={job.id}><td><strong className="url-cell">{job.start_url}</strong><small className="id-cell">{job.id.slice(0, 8)}</small>{job.last_error && <small className="error">{job.last_error}</small>}</td><td><span className={"status " + job.status}>{job.status}</span></td><td><div className="progress-label">{job.pages_processed || 0} / {job.max_pages}</div><div className="progress"><i style={{ width: Math.min(100, (job.pages_processed / Math.max(1, job.max_pages)) * 100) + "%" }} /></div></td><td>{job.records_found || 0}</td><td>{new Date(job.created_at).toLocaleDateString()}</td></tr>)}</tbody></table></div>}
    </section>
    <footer><span>SPHERELEARN CLOUD SCRAPER <b>·</b> PROTOTYPE 0.1</span><span>Built for responsible educational data collection.</span></footer>
  </main>;
}