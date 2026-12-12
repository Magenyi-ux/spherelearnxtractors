-- SphereLearn Cloud Scraper prototype schema.
-- Run this in a NEW Supabase project or an explicitly approved schema.
create extension if not exists pgcrypto;

create table if not exists public.crawler_jobs (
  id uuid primary key default gen_random_uuid(),
  start_url text not null,
  status text not null default 'queued' check (status in ('queued','running','completed','failed','paused')),
  max_pages integer not null default 50 check (max_pages between 1 and 500),
  pages_discovered integer not null default 1,
  pages_processed integer not null default 0,
  records_found integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.crawler_pages (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.crawler_jobs(id) on delete cascade,
  url text not null,
  depth integer not null default 0,
  status text not null default 'pending' check (status in ('pending','processing','done','skipped','failed')),
  http_status integer,
  error text,
  created_at timestamptz not null default now(),
  unique(job_id, url)
);

create table if not exists public.scraped_records (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.crawler_jobs(id) on delete cascade,
  source_url text not null,
  title text not null default '',
  content text not null default '',
  record_type text not null default 'webpage',
  metadata jsonb not null default '{}'::jsonb,
  content_hash text not null,
  created_at timestamptz not null default now(),
  unique(job_id, content_hash)
);

create index if not exists crawler_jobs_status_created_idx on public.crawler_jobs(status, created_at);
create index if not exists crawler_pages_job_status_idx on public.crawler_pages(job_id, status);
create index if not exists scraped_records_job_created_idx on public.scraped_records(job_id, created_at);

alter table public.crawler_jobs enable row level security;
alter table public.crawler_pages enable row level security;
alter table public.scraped_records enable row level security;
-- No anon/authenticated policies are intentionally created. Server/worker uses service role
-- stored only in server-side environment secrets; never expose it in browser code.

create or replace function public.claim_scraper_job()
returns setof public.crawler_jobs
language sql
security invoker
set search_path = public
as $$
  with next_job as (
    select id from public.crawler_jobs
    where status = 'queued'
    order by created_at
    for update skip locked
    limit 1
  )
  update public.crawler_jobs j
  set status = 'running', updated_at = now()
  from next_job
  where j.id = next_job.id
  returning j.*;
$$;

revoke execute on function public.claim_scraper_job() from public, anon, authenticated;
grant execute on function public.claim_scraper_job() to service_role;