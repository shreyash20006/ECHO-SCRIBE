-- ============================================================================
-- ECHO SCRIBE — Admin User Intelligence, Permanent ECH-000001 IDs,
-- Customer 360 (11 Sections) & Server-Side Universal Search
--
-- STAGING PROPOSAL ONLY:
--   • DO NOT auto-run against production (wabtndxxhjhxarvvisyz).
--   • Review and execute in your staging Supabase SQL Editor first.
--   • Preserves all 68 existing migrations, auth.users UUIDs, roles, orders,
--     payments, refunds, payouts, and wallet ledgers without deletion.
--   • Zero phone login added.
-- ============================================================================

-- Ensure pg_trgm exists for fast case-insensitive partial search where permitted
create extension if not exists pg_trgm;

-- ============================================================================
-- 1. PERMANENT IMMUTABLE ECHO ID (ECH-000001, ECH-000002, ...)
-- ============================================================================
create sequence if not exists public.echo_member_id_seq start with 1 increment by 1;

alter table public.profiles
  add column if not exists echo_member_id text,
  add column if not exists account_status text not null default 'active',
  add column if not exists admin_remarks text;

-- Safe constraint for account_status
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_account_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_account_status_check
      check (account_status in ('active', 'suspended', 'deactivated'));
  end if;
end $$;

-- Unique index ensuring no two accounts ever share an ECHO ID (deleted IDs never reused)
create unique index if not exists profiles_echo_member_id_uidx
  on public.profiles (echo_member_id)
  where echo_member_id is not null;

-- Helpful lookup indexes
create index if not exists profiles_lower_full_name_idx
  on public.profiles (lower(coalesce(full_name, '')));
create index if not exists payments_cf_order_lookup_idx
  on public.payments (cashfree_order_id) where cashfree_order_id is not null;
create index if not exists payments_cf_payment_lookup_idx
  on public.payments (cf_payment_id) where cf_payment_id is not null;
create index if not exists worker_payouts_utr_lookup_idx
  on public.worker_payouts (utr_reference) where utr_reference is not null;

-- Helper: format sequence number as ECH-000001 (scales past 6 digits automatically)
create or replace function public.format_echo_member_id(p_seq bigint)
returns text
language sql
immutable
as $function$
  select 'ECH-' || lpad(p_seq::text, greatest(6, length(p_seq::text)), '0');
$function$;

-- Keep the existing production assign trigger (`assign_echo_member_id`) when it
-- already issues permanent ECHO- IDs. Only install the ECH- formatter trigger
-- when no member-id insert trigger exists yet.
do $$
begin
  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    where c.relname = 'profiles'
      and t.tgname = 'trg_profiles_assign_echo_member_id'
      and not t.tgisinternal
  ) then
    execute $sql$
      create or replace function public.trg_fn_assign_echo_member_id()
      returns trigger
      language plpgsql
      security definer
      set search_path = ''
      as $function$
      begin
        if new.echo_member_id is null or btrim(new.echo_member_id) = '' then
          new.echo_member_id := public.format_echo_member_id(nextval('public.echo_member_id_seq'));
        end if;
        return new;
      end
      $function$;
    $sql$;

    execute $sql$
      create trigger trg_profiles_assign_echo_member_id
        before insert on public.profiles
        for each row
        execute function public.trg_fn_assign_echo_member_id()
    $sql$;
  end if;
end $$;

-- BEFORE UPDATE trigger: strict immutability (ECHO ID can NEVER change or clear)
create or replace function public.trg_fn_protect_echo_member_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.echo_member_id is not null
     and new.echo_member_id is distinct from old.echo_member_id then
    raise exception 'ECHO ID (%) is permanent and cannot be modified or cleared.', old.echo_member_id;
  end if;
  return new;
end
$function$;

drop trigger if exists trg_profiles_protect_echo_member_id on public.profiles;
create trigger trg_profiles_protect_echo_member_id
  before update on public.profiles
  for each row
  execute function public.trg_fn_protect_echo_member_id();

-- Safe idempotent backfill for ALL existing accounts (oldest first).
-- Does NOT reassign users who already have a valid ECH-XXXXXX ID.
do $$
declare
  v_preserved bigint := 0;
  v_newly_assigned bigint := 0;
  v_rec record;
begin
  select count(*) into v_preserved
  from public.profiles
  where echo_member_id is not null and echo_member_id ~ '^ECH-[0-9]{6,}$';

  -- Ensure every auth.users record has a profile row without duplicating existing ones
  insert into public.profiles (id, full_name)
  select
    u.id,
    coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(u.email, ''), '@', 1), 'Echo Student')
  from auth.users u
  left join public.profiles p on p.id = u.id
  where p.id is null
  on conflict (id) do nothing;

  -- Backfill missing / non-canonical IDs chronologically
  for v_rec in
    select p.id
    from public.profiles p
    where p.echo_member_id is null or btrim(p.echo_member_id) = ''
    order by p.created_at asc nulls last, p.id asc
  loop
    update public.profiles
    set echo_member_id = public.format_echo_member_id(nextval('public.echo_member_id_seq'))
    where id = v_rec.id and (echo_member_id is null or btrim(echo_member_id) = '');
    v_newly_assigned := v_newly_assigned + 1;
  end loop;

  raise notice 'ECHO ID backfill complete: preserved=%, newly_assigned=%', v_preserved, v_newly_assigned;
end $$;

-- Add format CHECK constraint after backfill succeeds
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_echo_member_id_format_check'
  ) then
    alter table public.profiles
      add constraint profiles_echo_member_id_format_check
      check (
        echo_member_id is null
        or echo_member_id ~ '^ECH-[0-9]{6,}$'
        or echo_member_id ~ '^ECHO-[0-9]+$'
      );
  end if;
end $$;

-- Reconciliation query (inspect after running backfill in staging):
-- select
--   (select count(*) from auth.users) as total_auth_users,
--   (select count(*) from public.profiles where echo_member_id ~ '^ECH-[0-9]{6,}$') as assigned_echo_ids,
--   (select count(*) from public.profiles p left join auth.users u on u.id = p.id where u.id is null) as orphaned_profiles,
--   (select count(*) from (select echo_member_id from public.profiles where echo_member_id is not null group by 1 having count(*) > 1) d) as duplicate_ids;

-- ============================================================================
-- 2. ONGOING LOGIN EVENT TRACKING & ADMIN ACCESS AUDIT (ADDITIVE, ZERO PII BLOAT)
-- ============================================================================
create table if not exists public.user_auth_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('login_success', 'logout', 'session_created', 'login_failed')),
  provider text,
  device_summary text,
  created_at timestamptz not null default now()
);

create index if not exists user_auth_events_user_created_idx
  on public.user_auth_events (user_id, created_at desc);

alter table public.user_auth_events enable row level security;
drop policy if exists user_auth_events_admin_read on public.user_auth_events;
create policy user_auth_events_admin_read on public.user_auth_events
  for select to authenticated using (private.is_admin());
grant select on public.user_auth_events to authenticated;
grant select, insert on public.user_auth_events to service_role;

-- Safe RPC for authenticated user to record their own login/logout metadata (no tokens stored)
create or replace function public.record_my_auth_event(
  p_event_type text,
  p_provider text default null,
  p_device_summary text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then return; end if;
  if p_event_type not in ('login_success', 'logout', 'session_created') then return; end if;

  insert into public.user_auth_events (user_id, event_type, provider, device_summary)
  values (
    auth.uid(),
    p_event_type,
    left(coalesce(nullif(btrim(p_provider), ''), 'unknown'), 40),
    left(coalesce(nullif(btrim(p_device_summary), ''), 'web'), 140)
  );
end
$function$;

revoke all on function public.record_my_auth_event(text, text, text) from public, anon;
grant execute on function public.record_my_auth_event(text, text, text) to authenticated, service_role;

-- Admin access audit log (records which admin inspected sensitive Customer 360 sections)
create table if not exists public.admin_access_audit (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid references auth.users(id) on delete set null,
  target_echo_id text,
  section text not null,
  action text not null default 'view',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_access_audit_target_created_idx
  on public.admin_access_audit (target_user_id, created_at desc);

alter table public.admin_access_audit enable row level security;
drop policy if exists admin_access_audit_admin_read on public.admin_access_audit;
create policy admin_access_audit_admin_read on public.admin_access_audit
  for select to authenticated using (private.is_admin());
grant select on public.admin_access_audit to authenticated;
grant select, insert on public.admin_access_audit to service_role;

-- ============================================================================
-- 3. SERVER-SIDE PAGINATED, FILTERED, SORTED USER DIRECTORY RPC
-- ============================================================================
drop function if exists public.admin_list_users_paginated(text, text, text, text, boolean, boolean, text, integer, integer);
create or replace function public.admin_list_users_paginated(
  p_search text default '',
  p_role text default 'all',
  p_status text default 'all',
  p_verification text default 'all',
  p_has_orders boolean default null,
  p_has_payments boolean default null,
  p_sort text default 'last_activity_desc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  echo_member_id text,
  full_name text,
  email text,
  phone text,
  avatar_path text,
  roles text[],
  auth_providers text[],
  account_status text,
  verification_status text,
  order_count bigint,
  paid_total_paise bigint,
  wallet_balance_paise bigint,
  last_sign_in_at timestamptz,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_q text := lower(btrim(coalesce(p_search, '')));
  v_role text := lower(btrim(coalesce(p_role, 'all')));
  v_status text := lower(btrim(coalesce(p_status, 'all')));
  v_ver text := lower(btrim(coalesce(p_verification, 'all')));
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
  with base as (
    select
      u.id::uuid as uid,
      coalesce(p.echo_member_id, 'PENDING')::text as eid,
      coalesce(
        nullif(btrim(p.full_name), ''),
        nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
        nullif(btrim(u.raw_user_meta_data->>'name'), ''),
        split_part(coalesce(u.email, ''), '@', 1),
        'ECHO User'
      )::text as fname,
      coalesce(u.email, '')::text as em,
      coalesce(p.phone, u.phone, '')::text as ph,
      coalesce(to_jsonb(p)->>'avatar_path', to_jsonb(p)->>'avatar_url', u.raw_user_meta_data->>'avatar_url', '')::text as av,
      coalesce(
        (select array_agg(distinct r.role::text order by r.role::text)
         from private.user_roles r where r.user_id = u.id),
        array['student']::text[]
      )::text[] as rls,
      coalesce(
        (select array_agg(distinct i.provider::text order by i.provider::text)
         from auth.identities i where i.user_id = u.id),
        array[]::text[]
      )::text[] as provs,
      coalesce(p.account_status, 'active')::text as astatus,
      case
        when exists(select 1 from public.writer_applications wa where wa.user_id = u.id and wa.status = 'approved')
          or exists(select 1 from public.delivery_partner_applications ra where ra.user_id = u.id and ra.status = 'approved')
          then 'verified'
        when exists(select 1 from public.writer_applications wa where wa.user_id = u.id and wa.status in ('pending_review', 'pending_verification'))
          or exists(select 1 from public.delivery_partner_applications ra where ra.user_id = u.id and ra.status in ('pending_review', 'pending_verification'))
          then 'pending'
        else 'unverified'
      end::text as vstatus,
      coalesce((select count(*)::bigint from public.orders o where o.customer_id = u.id), 0::bigint)::bigint as ocnt,
      coalesce((select sum(pay.amount_paise)::bigint from public.payments pay where pay.customer_id = u.id and pay.status = 'captured'), 0::bigint)::bigint as ptotal,
      coalesce((select w.balance_paise::bigint from public.echo_wallets w where w.user_id = u.id), 0::bigint)::bigint as wbal,
      u.last_sign_in_at::timestamptz as lsi,
      u.created_at::timestamptz as cat
    from auth.users u
    left join public.profiles p on p.id = u.id
  ),
  filtered as (
    select b.*
    from base b
    where (
      v_q = ''
      or lower(b.eid) like '%' || v_q || '%'
      or lower(b.em) like '%' || v_q || '%'
      or lower(b.fname) like '%' || v_q || '%'
      or lower(b.ph) like '%' || v_q || '%'
      or lower(b.uid::text) like '%' || v_q || '%'
      or exists (
        select 1 from public.orders o
        where o.customer_id = b.uid and lower(o.id::text) like '%' || v_q || '%'
      )
    )
    and (v_role = 'all' or v_role = any(b.rls))
    and (v_status = 'all' or b.astatus = v_status)
    and (v_ver = 'all' or b.vstatus = v_ver)
    and (p_has_orders is null or (p_has_orders and b.ocnt > 0) or (not p_has_orders and b.ocnt = 0))
    and (p_has_payments is null or (p_has_payments and b.ptotal > 0) or (not p_has_payments and b.ptotal = 0))
  )
  select
    f.uid,
    f.eid,
    f.fname,
    f.em,
    f.ph,
    f.av,
    f.rls,
    f.provs,
    f.astatus,
    f.vstatus,
    f.ocnt,
    f.ptotal,
    f.wbal,
    f.lsi,
    f.cat,
    count(*) over()::bigint as total_count
  from filtered f
  order by
    case when p_sort = 'created_desc' then extract(epoch from f.cat) end desc nulls last,
    case when p_sort = 'created_asc' then extract(epoch from f.cat) end asc nulls last,
    case when p_sort = 'paid_desc' then f.ptotal end desc nulls last,
    case when p_sort = 'orders_desc' then f.ocnt end desc nulls last,
    case when p_sort = 'name_asc' then f.fname end asc nulls last,
    coalesce(f.lsi, f.cat) desc nulls last
  limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
end
$function$;

revoke all on function public.admin_list_users_paginated(text, text, text, text, boolean, boolean, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users_paginated(text, text, text, text, boolean, boolean, text, integer, integer) to authenticated, service_role;

-- ============================================================================
-- 4. CUSTOMER 360° COMPLETE HISTORY RPC (11 SECTIONS + ACCESS AUDIT)
-- ============================================================================
drop function if exists public.admin_get_customer_360(uuid, text);
create or replace function public.admin_get_customer_360(
  p_user_id uuid,
  p_section text default 'overview'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_profile jsonb;
  v_echo_id text;
  v_orders jsonb := '[]'::jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_refunds jsonb := '[]'::jsonb;
  v_wallet jsonb := 'null'::jsonb;
  v_wallet_txns jsonb := '[]'::jsonb;
  v_payouts jsonb := '[]'::jsonb;
  v_payout_methods jsonb := '[]'::jsonb;
  v_writer_apps jsonb := '[]'::jsonb;
  v_runner_apps jsonb := '[]'::jsonb;
  v_mentor_apps jsonb := '[]'::jsonb;
  v_review_events jsonb := '[]'::jsonb;
  v_mentorship jsonb := '[]'::jsonb;
  v_library_purchases jsonb := '[]'::jsonb;
  v_notifications jsonb := '[]'::jsonb;
  v_auth_events jsonb := '[]'::jsonb;
  v_tickets jsonb := '[]'::jsonb;
  v_mini_services jsonb := '[]'::jsonb;
  v_journey jsonb := '[]'::jsonb;
  v_tracking_started timestamptz;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select
    jsonb_build_object(
      'user_id', u.id,
      'echo_member_id', coalesce(p.echo_member_id, 'PENDING'),
      'full_name', coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(u.email, ''), '@', 1)),
      'email', coalesce(u.email, ''),
      'phone', coalesce(p.phone, u.phone, ''),
      'avatar_path', coalesce(to_jsonb(p)->>'avatar_path', to_jsonb(p)->>'avatar_url', u.raw_user_meta_data->>'avatar_url', ''),
      'account_status', coalesce(p.account_status, 'active'),
      'admin_remarks', coalesce(p.admin_remarks, ''),
      'roles', coalesce((select jsonb_agg(distinct r.role::text) from private.user_roles r where r.user_id = u.id), '["student"]'::jsonb),
      'auth_providers', coalesce((select jsonb_agg(distinct i.provider::text) from auth.identities i where i.user_id = u.id), '[]'::jsonb),
      'email_confirmed_at', u.email_confirmed_at,
      'last_sign_in_at', u.last_sign_in_at,
      'created_at', u.created_at
    ),
    coalesce(p.echo_member_id, 'PENDING')
  into v_profile, v_echo_id
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user_id;

  if v_profile is null then
    raise exception 'User not found';
  end if;

  -- Log admin access for accountability (no sensitive credentials stored)
  insert into public.admin_access_audit (admin_id, target_user_id, target_echo_id, section, action)
  values (auth.uid(), p_user_id, v_echo_id, left(coalesce(p_section, 'overview'), 40), 'view');

  -- Auth event tracking history + earliest tracked timestamp
  select min(created_at) into v_tracking_started from public.user_auth_events;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_auth_events
  from (
    select id, event_type, provider, device_summary, created_at
    from public.user_auth_events
    where user_id = p_user_id
    order by created_at desc
    limit 100
  ) t;

  -- Orders
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_orders
  from (
    select id, status, page_count, final_quote, total_amount_paise, pickup_location, deadline_at, payment_mode, created_at, updated_at
    from public.orders
    where customer_id = p_user_id
    order by created_at desc
    limit 100
  ) t;

  -- Payments (strictly NO tokens, CVV, full cards, secrets)
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_payments
  from (
    select id, order_id, amount_paise, currency, payment_type, payment_method, status, cashfree_order_id, cf_payment_id, captured_at, created_at
    from public.payments
    where customer_id = p_user_id
    order by created_at desc
    limit 100
  ) t;

  -- Refunds
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_refunds
  from (
    select r.id, r.payment_id, r.order_id, r.amount_paise, r.status, r.reason, r.created_at
    from public.refunds r
    join public.payments p on p.id = r.payment_id
    where p.customer_id = p_user_id
    order by r.created_at desc
    limit 50
  ) t;

  -- Echo Wallet & Ledger
  if to_regclass('public.echo_wallets') is not null then
    select to_jsonb(w) into v_wallet from public.echo_wallets w where w.user_id = p_user_id;
  end if;
  if to_regclass('public.echo_wallet_transactions') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_wallet_txns
    from (
      select id, txn_type, amount_paise, description, reference_id, created_at
      from public.echo_wallet_transactions
      where user_id = p_user_id
      order by created_at desc
      limit 50
    ) t;
  end if;

  -- Payouts & masked payout accounts (NO full bank numbers or raw credentials)
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_payouts
  from (
    select id, worker_role, amount, cycle_monday, status, utr_reference, transfer_date, created_at
    from public.worker_payouts
    where worker_id = p_user_id
    order by created_at desc
    limit 50
  ) t;

  if to_regclass('public.admin_payout_accounts_masked') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at desc), '[]'::jsonb)
    into v_payout_methods
    from (
      select id, method, account_holder_name, bank_name, account_number_masked, ifsc_code, upi_id, verification_status, updated_at
      from public.admin_payout_accounts_masked
      where user_id = p_user_id
    ) t;
  end if;

  -- Applications & Review Events
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_writer_apps
  from (
    select id, status, college_name, availability, weekly_page_capacity, created_at
    from public.writer_applications where user_id = p_user_id order by created_at desc limit 10
  ) t;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_runner_apps
  from (
      select id, status, college_name, is_available as availability, created_at
      from public.delivery_partner_applications where user_id = p_user_id order by created_at desc limit 10
  ) t;

  if to_regclass('public.mentor_applications') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_mentor_apps
    from (
      select id, status, designation, organization, suggested_fee_inr, admin_notes, created_at
      from public.mentor_applications where user_id = p_user_id order by created_at desc limit 10
    ) t;
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_review_events
  from (
    select id, application_id, previous_status, new_status, reason, admin_id, created_at
    from public.application_review_events where user_id = p_user_id order by created_at desc limit 30
  ) t;

  -- Mentorship bookings
  if to_regclass('public.mentorship_bookings') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_mentorship
    from (
      select id, session_id, booking_status, payment_status, amount_paise, google_meet_url as meeting_url, created_at
      from public.mentorship_bookings where student_id = p_user_id order by created_at desc limit 50
    ) t;
  end if;

  -- Digital Library purchases
  if to_regclass('public.library_resource_purchases') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_library_purchases
    from (
      select id, resource_id, price_paise, payment_method, created_at
      from public.library_resource_purchases where user_id = p_user_id order by created_at desc limit 50
    ) t;
  end if;

  -- Notifications
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_notifications
  from (
    select id, title, body, read_at, created_at
    from public.marketplace_notifications where user_id = p_user_id order by created_at desc limit 50
  ) t;

  -- Support tickets & Mini-Services
  if to_regclass('public.support_tickets') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_tickets
    from (
      select id, category, subject, order_reference, status, admin_reply, created_at
      from public.support_tickets where user_id = p_user_id order by created_at desc limit 50
    ) t;
  end if;
  if to_regclass('public.mini_service_orders') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_mini_services
    from (
      select id, service_title, price_paise, payment_status, order_status, created_at
      from public.mini_service_orders where user_id = p_user_id order by created_at desc limit 50
    ) t;
  end if;

  -- Real-data chronological User Journey Timeline (zero fabricated events)
  with events as (
    select 'account_created' as kind, 'Account Registered' as title, ('Joined ECHO SCRIBE as ' || v_echo_id) as detail, 'system' as source, (v_profile->>'created_at')::timestamptz as ts
    union all
    select 'login', 'Login (' || coalesce(provider, 'auth') || ')', coalesce(device_summary, 'web session'), 'user', created_at
    from public.user_auth_events where user_id = p_user_id
    union all
    select 'order_created', 'Order #' || upper(left(id::text, 8)), status || ' · ' || page_count || ' pages', 'user', created_at
    from public.orders where customer_id = p_user_id
    union all
    select 'payment', 'Payment ' || upper(status), '₹' || round(amount_paise::numeric / 100, 2)::text || ' · ' || coalesce(payment_type, 'payment'), 'gateway', coalesce(captured_at, created_at)
    from public.payments where customer_id = p_user_id
    union all
    select 'verification', 'Application ' || upper(new_status), coalesce(reason, 'Reviewed by admin'), 'admin', created_at
    from public.application_review_events where user_id = p_user_id
    union all
    select 'payout', 'Payout ' || upper(status), '₹' || amount::text || ' (' || worker_role || ')', 'admin', created_at
    from public.worker_payouts where worker_id = p_user_id
  )
  select coalesce(jsonb_agg(to_jsonb(e) order by e.ts desc), '[]'::jsonb)
  into v_journey
  from (select * from events where ts is not null order by ts desc limit 120) e;

  return jsonb_build_object(
    'profile', v_profile,
    'tracking_started_at', v_tracking_started,
    'auth_events', v_auth_events,
    'orders', v_orders,
    'payments', v_payments,
    'refunds', v_refunds,
    'wallet', v_wallet,
    'wallet_txns', v_wallet_txns,
    'payouts', v_payouts,
    'payout_methods', v_payout_methods,
    'writer_applications', v_writer_apps,
    'runner_applications', v_runner_apps,
    'mentor_applications', v_mentor_apps,
    'review_events', v_review_events,
    'mentorship_bookings', v_mentorship,
    'library_purchases', v_library_purchases,
    'notifications', v_notifications,
    'support_tickets', v_tickets,
    'mini_service_orders', v_mini_services,
    'journey_timeline', v_journey
  );
end
$function$;

revoke all on function public.admin_get_customer_360(uuid, text) from public, anon;
grant execute on function public.admin_get_customer_360(uuid, text) to authenticated, service_role;

-- ============================================================================
-- 5. SERVER-SIDE UNIVERSAL SEARCH RPC (Ctrl+K / Cmd+K)
-- ============================================================================
drop function if exists public.admin_universal_search(text, integer);
create or replace function public.admin_universal_search(
  p_query text,
  p_limit integer default 6
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
  v_lim integer := greatest(1, least(coalesce(p_limit, 6), 15));
  v_users jsonb := '[]'::jsonb;
  v_orders jsonb := '[]'::jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_payouts jsonb := '[]'::jsonb;
  v_tickets jsonb := '[]'::jsonb;
  v_mentorship jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if length(v_q) < 2 then
    return jsonb_build_object(
      'users', v_users, 'orders', v_orders, 'payments', v_payments,
      'payouts', v_payouts, 'tickets', v_tickets, 'mentorship', v_mentorship
    );
  end if;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_users
  from (
    select
      u.id as user_id,
      coalesce(p.echo_member_id, 'PENDING') as echo_member_id,
      coalesce(nullif(btrim(p.full_name), ''), split_part(coalesce(u.email, ''), '@', 1)) as full_name,
      coalesce(u.email, '') as email,
      coalesce(p.account_status, 'active') as status,
      coalesce(u.last_sign_in_at, u.created_at) as ts
    from auth.users u
    left join public.profiles p on p.id = u.id
    where lower(coalesce(p.echo_member_id, '')) like '%' || v_q || '%'
       or lower(coalesce(u.email, '')) like '%' || v_q || '%'
       or lower(coalesce(p.full_name, '')) like '%' || v_q || '%'
       or lower(u.id::text) like '%' || v_q || '%'
    order by coalesce(u.last_sign_in_at, u.created_at) desc nulls last
    limit v_lim
  ) t;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_orders
  from (
    select id, customer_id, status, page_count, total_amount_paise, created_at
    from public.orders
    where lower(id::text) like '%' || v_q || '%'
       or lower(status::text) like '%' || v_q || '%'
       or lower(coalesce(pickup_location, '')) like '%' || v_q || '%'
    order by created_at desc
    limit v_lim
  ) t;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_payments
  from (
    select id, order_id, customer_id, amount_paise, status, cashfree_order_id, cf_payment_id, created_at
    from public.payments
    where lower(coalesce(cashfree_order_id, '')) like '%' || v_q || '%'
       or lower(coalesce(cf_payment_id, '')) like '%' || v_q || '%'
       or lower(order_id::text) like '%' || v_q || '%'
       or lower(status::text) like '%' || v_q || '%'
    order by created_at desc
    limit v_lim
  ) t;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_payouts
  from (
    select id, worker_id, worker_role, amount, status, utr_reference, created_at
    from public.worker_payouts
    where lower(id::text) like '%' || v_q || '%'
       or lower(coalesce(utr_reference, '')) like '%' || v_q || '%'
       or lower(status::text) like '%' || v_q || '%'
    order by created_at desc
    limit v_lim
  ) t;

  if to_regclass('public.support_tickets') is not null then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_tickets
    from (
      select id, user_id, subject, category, status, created_at
      from public.support_tickets
      where lower(subject) like '%' || v_q || '%'
         or lower(coalesce(order_reference, '')) like '%' || v_q || '%'
         or lower(id::text) like '%' || v_q || '%'
      order by created_at desc
      limit v_lim
    ) t;
  end if;

  if to_regclass('public.mentorship_sessions') is not null then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_mentorship
    from (
      select id, title, status, session_date
      from public.mentorship_sessions
      where lower(title) like '%' || v_q || '%'
         or lower(id::text) like '%' || v_q || '%'
      order by session_date desc
      limit v_lim
    ) t;
  end if;

  return jsonb_build_object(
    'users', v_users,
    'orders', v_orders,
    'payments', v_payments,
    'payouts', v_payouts,
    'tickets', v_tickets,
    'mentorship', v_mentorship
  );
end
$function$;

revoke all on function public.admin_universal_search(text, integer) from public, anon;
grant execute on function public.admin_universal_search(text, integer) to authenticated, service_role;
