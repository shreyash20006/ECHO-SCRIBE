-- Optional durable idempotency & audit log for Brevo transactional emails (receipts & handover updates).
-- Server-only table: no client roles may read or write this table.

create table if not exists public.transactional_email_logs (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique check (length(dedupe_key) between 1 and 180),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_transactional_email_logs_created_at
  on public.transactional_email_logs(created_at desc);

alter table public.transactional_email_logs enable row level security;
revoke all on public.transactional_email_logs from public, anon, authenticated;
