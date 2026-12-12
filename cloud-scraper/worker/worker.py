"""Batch worker for SphereLearn Cloud Scraper.

Designed for scheduled execution (e.g. GitHub Actions). Persistent state lives in Supabase,
so a job can continue across runs. Respects robots.txt, same-host scope and page limits.
"""
import hashlib
import ipaddress
import os
import socket
import time
from urllib.parse import urljoin, urlparse, urldefrag
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup

BASE = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
HEADERS = {"apikey": KEY, "Authorization": f"Bearer {KEY}", "Content-Type": "application/json"}
UA = "SphereLearnCloudScraper/0.1 (+respect robots.txt; educational indexing)"
SESSION = requests.Session()
SESSION.headers.update({"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,application/pdf;q=0.8,*/*;q=0.5"})
TIMEOUT = 15


def api(path, method="GET", payload=None, prefer=None):
    headers = dict(HEADERS)
    if prefer:
        headers["Prefer"] = prefer
    response = requests.request(method, BASE + "/rest/v1/" + path, headers=headers, json=payload, timeout=TIMEOUT)
    response.raise_for_status()
    return response.json() if response.content else None


def safe_url(raw, base_url=None):
    url = urljoin(base_url or "", raw)
    url, _ = urldefrag(url)
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        return None
    host = parsed.hostname.lower()
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        return None
    try:
        addresses = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
        for address in addresses:
            ip = ipaddress.ip_address(address[4][0])
            if not ip.is_global:
                return None
    except (OSError, ValueError):
        return None
    return url


def robots_allowed(url, cache):
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if origin not in cache:
        rp = RobotFileParser()
        rp.set_url(origin + "/robots.txt")
        try:
            r = SESSION.get(rp.url, timeout=TIMEOUT, allow_redirects=False)
            if r.status_code == 200:
                rp.parse(r.text.splitlines())
            elif r.status_code in (401, 403):
                rp.parse(["User-agent: *", "Disallow: /"])
            else:
                rp.parse(["User-agent: *", "Allow: /"])
        except requests.RequestException:
            rp.parse(["User-agent: *", "Disallow: /"])
        cache[origin] = rp
    return cache[origin].can_fetch(UA, url)


def update_job(job_id, fields):
    api(f"crawler_jobs?id=eq.{job_id}", "PATCH", fields, "return=minimal")


def process_job(job):
    job_id = job["id"]
    max_pages = int(job["max_pages"])
    start_host = urlparse(job["start_url"]).hostname
    robots = {}
    processed_this_run = 0

    while processed_this_run < 20:
        if int(job.get("pages_processed", 0)) >= max_pages:
            update_job(job_id, {"status": "completed", "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            return
        pages = api(
            f"crawler_pages?job_id=eq.{job_id}&status=eq.pending&select=id,url,depth&order=id.asc&limit=1"
        )
        if not pages:
            update_job(job_id, {"status": "completed", "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            return
        page = pages[0]
        claimed = api(
            f"crawler_pages?id=eq.{page['id']}&status=eq.pending",
            "PATCH", {"status": "processing"}, "return=representation"
        )
        if not claimed:
            continue
        url = safe_url(page["url"])
        if not url or urlparse(url).hostname != start_host or not robots_allowed(url, robots):
            api(f"crawler_pages?id=eq.{page['id']}", "PATCH", {"status": "skipped"}, "return=minimal")
            processed_this_run += 1
            job["pages_processed"] = int(job.get("pages_processed", 0)) + 1
            update_job(job_id, {"pages_processed": job["pages_processed"], "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            continue

        try:
            response = SESSION.get(url, timeout=TIMEOUT, allow_redirects=False, stream=True)
            if response.is_redirect:
                target = safe_url(response.headers.get("Location", ""), url)
                if target and urlparse(target).hostname == start_host:
                    api("crawler_pages", "POST", [{"job_id": job_id, "url": target, "depth": int(page["depth"]) + 1, "status": "pending"}], "resolution=ignore-duplicates,return=minimal")
                response.close()
                status = "skipped"
            elif response.status_code >= 400:
                response.close()
                status = "failed"
            else:
                ctype = response.headers.get("Content-Type", "").lower()
                if "text/html" not in ctype and "application/xhtml" not in ctype:
                    response.close()
                    status = "skipped"
                else:
                    response.raw.decode_content = True
                    html = response.raw.read(2_000_000).decode(response.encoding or "utf-8", errors="replace")
                    response.close()
                    soup = BeautifulSoup(html, "html.parser")
                    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header"]):
                        tag.decompose()
                    title = (soup.title.get_text(" ", strip=True) if soup.title else "")[:500]
                    content = soup.get_text(" ", strip=True)
                    content = " ".join(content.split())[:50000]
                    if content:
                        digest = hashlib.sha256((url + "\n" + content).encode("utf-8")).hexdigest()
                        record_type = "exam_question" if "?" in content and any(x in content.lower() for x in ["option a", "a)", "answer", "correct option"]) else "webpage"
                        api("scraped_records", "POST", [{
                            "job_id": job_id, "source_url": url, "title": title, "content": content,
                            "record_type": record_type, "metadata": {"host": start_host, "depth": int(page["depth"]), "extractor": "generic-html-v1"},
                            "content_hash": digest
                        }], "resolution=ignore-duplicates,return=minimal")
                        job["records_found"] = int(job.get("records_found", 0)) + 1
                    if int(page["depth"]) < 5 and int(job.get("pages_discovered", 0)) < max_pages:
                        for anchor in soup.find_all("a", href=True):
                            target = safe_url(anchor.get("href", ""), url)
                            if not target or urlparse(target).hostname != start_host:
                                continue
                            try:
                                api("crawler_pages", "POST", [{"job_id": job_id, "url": target, "depth": int(page["depth"]) + 1, "status": "pending"}], "resolution=ignore-duplicates,return=minimal")
                                job["pages_discovered"] = int(job.get("pages_discovered", 0)) + 1
                            except requests.HTTPError:
                                pass
                    status = "done"
            api(f"crawler_pages?id=eq.{page['id']}", "PATCH", {"status": status}, "return=minimal")
        except Exception as exc:
            api(f"crawler_pages?id=eq.{page['id']}", "PATCH", {"status": "failed", "error": str(exc)[:500]}, "return=minimal")

        processed_this_run += 1
        job["pages_processed"] = int(job.get("pages_processed", 0)) + 1
        update_job(job_id, {
            "pages_processed": job["pages_processed"],
            "pages_discovered": min(max_pages, int(job.get("pages_discovered", 0))),
            "records_found": job.get("records_found", 0),
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        })

    remaining = api(f"crawler_pages?job_id=eq.{job_id}&status=eq.pending&select=id&limit=1")
    update_job(job_id, {"status": "queued" if remaining else "completed", "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})


def main():
    jobs = api("rpc/claim_scraper_job", "POST", {})
    if not jobs:
        print("No queued jobs.")
        return
    job = jobs[0] if isinstance(jobs, list) else jobs
    print(f"Processing job {job['id']} ({job['start_url']})")
    process_job(job)
    print("Batch complete.")


if __name__ == "__main__":
    main()