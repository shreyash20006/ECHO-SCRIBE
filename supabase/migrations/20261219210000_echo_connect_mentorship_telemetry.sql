-- ============================================================================
-- ECHO CONNECT — Live Visitors & Total Visits Telemetry
-- Exclusively scoped to the Mentorship Coming Soon page (`page_key = 'echo-connect'`).
-- Isolated tables, strict RLS, zero PII, server-side counters, pg_cron cleanup.
-- ============================================================================

create schema if not exists private;

-- 1. Persistent visit events table (zero PII)
create table if not exists public.echo_connect_visits (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  page_key text not null check (page_key = 'echo-connect'),
  visit_id uuid not null,
  unique (page_key, visit_id)
);

create index if not exists echo_connect_visits_page_created_idx
  on public.echo_connect_visits(page_key, created_at desc);

alter table public.echo_connect_visits enable row level security;
revoke all on public.echo_connect_visits from public, anon, authenticated;

-- 2. Ephemeral live tab presence table (zero PII: random tab identifier only)
create table if not exists public.echo_connect_presence (
  id uuid primary key default gen_random_uuid(),
  page_key text not null check (page_key = 'echo-connect'),
  anonymous_tab_id uuid not null,
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '45 seconds'),
  unique (page_key, anonymous_tab_id)
);

create index if not exists echo_connect_presence_page_expires_idx
  on public.echo_connect_presence(page_key, expires_at);

alter table public.echo_connect_presence enable row level security;
revoke all on public.echo_connect_presence from public, anon, authenticated;

-- Read-only policy for Realtime presence subscription strictly on active non-expired rows (zero PII columns exist)
grant select on public.echo_connect_presence to anon, authenticated;
drop policy if exists echo_connect_presence_read_active on public.echo_connect_presence;
create policy echo_connect_presence_read_active on public.echo_connect_presence
  for select to public
  using (page_key = 'echo-connect' and expires_at > now());

-- 3. Internal server-side rate-limit bucket table (inaccessible to clients)
create table if not exists private.echo_connect_rate_limits (
  bucket_key text primary key,
  window_start timestamptz not null default now(),
  request_count integer not null default 1 check (request_count >= 1)
);

revoke all on private.echo_connect_rate_limits from public, anon, authenticated;

create or replace function private.check_echo_connect_rate_limit(
  p_bucket_key text,
  p_max_per_minute integer default 30
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_window timestamptz := date_trunc('minute', v_now);
  v_count integer;
begin
  delete from private.echo_connect_rate_limits
  where window_start < (v_now - interval '5 minutes');

  insert into private.echo_connect_rate_limits (bucket_key, window_start, request_count)
  values (p_bucket_key || ':' || to_char(v_window, 'YYYYMMDDHH24MI'), v_window, 1)
  on conflict (bucket_key) do update set
    request_count = private.echo_connect_rate_limits.request_count + 1
  returning request_count into v_count;

  return v_count <= greatest(1, p_max_per_minute);
end
$$;

revoke all on function private.check_echo_connect_rate_limit(text, integer) from public, anon, authenticated;

-- 4. Cleanup stale/expired presence records (never count expired rows)
create or replace function public.echo_connect_cleanup_expired_presence()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  delete from public.echo_connect_presence
  where expires_at <= now();

  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$$;

revoke all on function public.echo_connect_cleanup_expired_presence() from public, anon, authenticated;
grant execute on function public.echo_connect_cleanup_expired_presence() to service_role;

-- 5. Read total persisted visits
create or replace function public.echo_connect_get_visit_total(
  p_page_key text default 'echo-connect'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
begin
  if p_page_key is distinct from 'echo-connect' then
    raise exception 'Unsupported ECHO CONNECT page key';
  end if;

  select count(*)::bigint into v_total
  from public.echo_connect_visits v
  where v.page_key = p_page_key;

  return coalesce(v_total, 0);
end
$$;

revoke all on function public.echo_connect_get_visit_total(text) from public, anon, authenticated;
grant execute on function public.echo_connect_get_visit_total(text) to service_role;

-- 6. Server-validated visit registration + initial presence upsert (idempotent per visit_id)
create or replace function public.echo_connect_register_visit(
  p_page_key text,
  p_visit_id uuid,
  p_anonymous_tab_id uuid
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_allowed boolean;
begin
  if p_page_key is distinct from 'echo-connect' then
    raise exception 'Invalid ECHO CONNECT page_key';
  end if;

  if p_visit_id is null or p_anonymous_tab_id is null then
    raise exception 'Visit and tab identifiers are required';
  end if;

  v_allowed := private.check_echo_connect_rate_limit('visit:' || p_anonymous_tab_id::text, 20);
  if not v_allowed then
    raise exception 'Rate limit exceeded for ECHO CONNECT visit registration';
  end if;

  perform public.echo_connect_cleanup_expired_presence();

  insert into public.echo_connect_visits (page_key, visit_id)
  values (p_page_key, p_visit_id)
  on conflict (page_key, visit_id) do nothing;

  insert into public.echo_connect_presence (page_key, anonymous_tab_id, last_seen_at, expires_at)
  values (p_page_key, p_anonymous_tab_id, now(), now() + interval '45 seconds')
  on conflict (page_key, anonymous_tab_id) do update set
    last_seen_at = now(),
    expires_at = now() + interval '45 seconds';

  select count(*)::bigint into v_total
  from public.echo_connect_visits v
  where v.page_key = p_page_key;

  return coalesce(v_total, 0);
end
$$;

revoke all on function public.echo_connect_register_visit(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.echo_connect_register_visit(text, uuid, uuid) to service_role;

-- 7. Live presence heartbeat (excludes expired records, prevents double-counting on reconnect)
create or replace function public.echo_connect_presence_heartbeat(
  p_page_key text,
  p_anonymous_tab_id uuid
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_live bigint;
  v_allowed boolean;
begin
  if p_page_key is distinct from 'echo-connect' then
    raise exception 'Invalid ECHO CONNECT page_key';
  end if;

  if p_anonymous_tab_id is null then
    raise exception 'Tab identifier is required';
  end if;

  v_allowed := private.check_echo_connect_rate_limit('hb:' || p_anonymous_tab_id::text, 30);
  if not v_allowed then
    raise exception 'Rate limit exceeded for ECHO CONNECT presence';
  end if;

  perform public.echo_connect_cleanup_expired_presence();

  insert into public.echo_connect_presence (page_key, anonymous_tab_id, last_seen_at, expires_at)
  values (p_page_key, p_anonymous_tab_id, now(), now() + interval '45 seconds')
  on conflict (page_key, anonymous_tab_id) do update set
    last_seen_at = now(),
    expires_at = now() + interval '45 seconds';

  select count(*)::bigint into v_live
  from public.echo_connect_presence p
  where p.page_key = p_page_key
    and p.expires_at > now();

  return coalesce(v_live, 0);
end
$$;

revoke all on function public.echo_connect_presence_heartbeat(text, uuid) from public, anon, authenticated;
grant execute on function public.echo_connect_presence_heartbeat(text, uuid) to service_role;

-- 8. Graceful tab leave / unmount presence removal (scoped strictly to the caller tab)
create or replace function public.echo_connect_presence_release(
  p_page_key text,
  p_anonymous_tab_id uuid
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_live bigint;
begin
  if p_page_key is distinct from 'echo-connect' then
    raise exception 'Invalid ECHO CONNECT page_key';
  end if;

  if p_anonymous_tab_id is null then
    raise exception 'Tab identifier is required';
  end if;

  delete from public.echo_connect_presence
  where page_key = p_page_key
    and anonymous_tab_id = p_anonymous_tab_id;

  perform public.echo_connect_cleanup_expired_presence();

  select count(*)::bigint into v_live
  from public.echo_connect_presence p
  where p.page_key = p_page_key
    and p.expires_at > now();

  return coalesce(v_live, 0);
end
$$;

revoke all on function public.echo_connect_presence_release(text, uuid) from public, anon, authenticated;
grant execute on function public.echo_connect_presence_release(text, uuid) to service_role;

-- 9. Enable Supabase Realtime on echo_connect_presence when publication exists
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'echo_connect_presence'
     ) then
    alter publication supabase_realtime add table public.echo_connect_presence;
  end if;
end $$;

-- 10. Scheduled cleanup of stale presence records every minute via pg_cron when available
do $$
begin
  if to_regclass('cron.job') is not null and to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.unschedule('echo-connect-cleanup-presence')
    where exists (
      select 1 from cron.job where jobname = 'echo-connect-cleanup-presence'
    );

    perform cron.schedule(
      'echo-connect-cleanup-presence',
      '*/1 * * * *',
      $cron$select public.echo_connect_cleanup_expired_presence();$cron$
    );
  end if;
exception when others then
  raise notice 'Skipped pg_cron schedule for ECHO CONNECT (opportunistic expiry active): %', sqlerrm;
end $$;
