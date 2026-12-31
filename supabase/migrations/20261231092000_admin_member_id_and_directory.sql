-- ECHO SCRIBE — Admin Login Directory, Unique Member IDs (ECHO-1001+) & 360° User History
-- STAGING PROPOSAL: Review and run manually in Supabase SQL Editor (wabtndxxhjhxarvvisyz).
--
-- Features:
--   1. Adds unique human-readable Member ID (`profiles.echo_member_id`, e.g. ECHO-1001, ECHO-1002...)
--   2. Backfills every existing account in chronological order (oldest = ECHO-1001)
--   3. Auto-assigns ECHO-XXXX ID to every new account on signup / profile creation
--   4. Admin-only RPC `admin_list_all_users`: every account that logged in (email, providers, roles, orders, paid, wallet, last sign-in)
--   5. Admin-only RPC `admin_get_user_history`: full 360° user history (orders, payments, wallet, mentorship, mini-services, tickets, applications)
--   All return columns are explicitly cast to prevent PostgreSQL 42804 mismatches.

-- 1) Sequence + column on profiles
create sequence if not exists public.echo_member_id_seq start with 1001 increment by 1;

alter table public.profiles
  add column if not exists echo_member_id text;

-- Backfill existing profiles chronologically (only rows missing an ID)
with ordered as (
  select p.id, nextval('public.echo_member_id_seq') as seq_no
  from public.profiles p
  where p.echo_member_id is null
  order by p.created_at asc, p.id asc
)
update public.profiles p
set echo_member_id = 'ECHO-' || ordered.seq_no::text
from ordered
where p.id = ordered.id;

-- Ensure unique index exists cleanly
create unique index if not exists profiles_echo_member_id_uidx
  on public.profiles (echo_member_id)
  where echo_member_id is not null;

-- Trigger to auto-assign ECHO-XXXX to every new profile
create or replace function public.assign_echo_member_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.echo_member_id is null or btrim(new.echo_member_id) = '' then
    new.echo_member_id := 'ECHO-' || nextval('public.echo_member_id_seq')::text;
  end if;
  return new;
end
$function$;

drop trigger if exists trg_profiles_assign_echo_member_id on public.profiles;
create trigger trg_profiles_assign_echo_member_id
  before insert on public.profiles
  for each row
  execute function public.assign_echo_member_id();

-- Also ensure every auth.users row has a profile row + member ID (safe backfill)
insert into public.profiles (id, full_name, echo_member_id)
select
  u.id,
  coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1)),
  'ECHO-' || nextval('public.echo_member_id_seq')::text
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- 2) Admin-only RPC: complete directory of everyone who signed up / logged in
drop function if exists public.admin_list_all_users(text, integer, integer);
create or replace function public.admin_list_all_users(
  p_search text default '',
  p_limit integer default 300,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  echo_member_id text,
  full_name text,
  email text,
  phone text,
  avatar_url text,
  roles text[],
  auth_providers text[],
  order_count bigint,
  paid_total_paise bigint,
  wallet_balance_paise bigint,
  last_sign_in_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_q text := lower(btrim(coalesce(p_search, '')));
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
  select
    u.id::uuid as user_id,
    coalesce(p.echo_member_id, 'PENDING')::text as echo_member_id,
    coalesce(
      nullif(btrim(p.full_name), ''),
      nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'name'), ''),
      split_part(coalesce(u.email, ''), '@', 1),
      'ECHO User'
    )::text as full_name,
    coalesce(u.email, '')::text as email,
    coalesce(p.phone, u.phone, '')::text as phone,
    coalesce(p.avatar_url, u.raw_user_meta_data->>'avatar_url', '')::text as avatar_url,
    coalesce(
      (select array_agg(distinct r.role::text order by r.role::text)
       from private.user_roles r where r.user_id = u.id),
      array[]::text[]
    )::text[] as roles,
    coalesce(
      (select array_agg(distinct i.provider::text order by i.provider::text)
       from auth.identities i where i.user_id = u.id),
      array[]::text[]
    )::text[] as auth_providers,
    coalesce(
      (select count(*)::bigint from public.orders o where o.customer_id = u.id),
      0::bigint
    )::bigint as order_count,
    coalesce(
      (select sum(pay.amount_paise)::bigint from public.payments pay where pay.customer_id = u.id and pay.status = 'captured'),
      0::bigint
    )::bigint as paid_total_paise,
    coalesce(
      (select w.balance_paise::bigint from public.echo_wallets w where w.user_id = u.id),
      0::bigint
    )::bigint as wallet_balance_paise,
    u.last_sign_in_at::timestamptz as last_sign_in_at,
    u.created_at::timestamptz as created_at
  from auth.users u
  left join public.profiles p on p.id = u.id
  where v_q = ''
    or lower(coalesce(p.echo_member_id, '')) like '%' || v_q || '%'
    or lower(coalesce(u.email, '')) like '%' || v_q || '%'
    or lower(coalesce(p.full_name, '')) like '%' || v_q || '%'
    or lower(coalesce(u.raw_user_meta_data->>'full_name', '')) like '%' || v_q || '%'
    or lower(coalesce(p.phone, u.phone, '')) like '%' || v_q || '%'
    or lower(u.id::text) like '%' || v_q || '%'
  order by coalesce(u.last_sign_in_at, u.created_at) desc nulls last
  limit greatest(1, least(coalesce(p_limit, 300), 1000))
  offset greatest(0, coalesce(p_offset, 0));
end
$function$;

revoke all on function public.admin_list_all_users(text, integer, integer) from public, anon;
grant execute on function public.admin_list_all_users(text, integer, integer) to authenticated, service_role;

-- 3) Admin-only RPC: full 360° user history bundle (orders, payments, wallet, mentorship, mini-services, tickets, apps)
drop function if exists public.admin_get_user_history(uuid);
create or replace function public.admin_get_user_history(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_profile jsonb := '{}'::jsonb;
  v_orders jsonb := '[]'::jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_refunds jsonb := '[]'::jsonb;
  v_wallet jsonb := 'null'::jsonb;
  v_wallet_txns jsonb := '[]'::jsonb;
  v_mentorship jsonb := '[]'::jsonb;
  v_mini_services jsonb := '[]'::jsonb;
  v_tickets jsonb := '[]'::jsonb;
  v_writer_apps jsonb := '[]'::jsonb;
  v_runner_apps jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select jsonb_build_object(
    'user_id', u.id,
    'echo_member_id', coalesce(p.echo_member_id, 'PENDING'),
    'full_name', coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(u.email, ''), '@', 1)),
    'email', coalesce(u.email, ''),
    'phone', coalesce(p.phone, u.phone, ''),
    'avatar_url', coalesce(p.avatar_url, u.raw_user_meta_data->>'avatar_url', ''),
    'roles', coalesce((select jsonb_agg(distinct r.role::text) from private.user_roles r where r.user_id = u.id), '[]'::jsonb),
    'auth_providers', coalesce((select jsonb_agg(distinct i.provider::text) from auth.identities i where i.user_id = u.id), '[]'::jsonb),
    'email_confirmed_at', u.email_confirmed_at,
    'last_sign_in_at', u.last_sign_in_at,
    'created_at', u.created_at
  )
  into v_profile
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user_id;

  if v_profile is null then
    raise exception 'User not found';
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_orders
  from (
    select id, status, page_count, final_quote, total_amount_paise, pickup_location, deadline_at, payment_mode, created_at
    from public.orders
    where customer_id = p_user_id
    order by created_at desc
    limit 100
  ) t;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_payments
  from (
    select id, order_id, amount_paise, currency, payment_type, payment_method, status, cashfree_order_id, cf_payment_id, captured_at, created_at
    from public.payments
    where customer_id = p_user_id
    order by created_at desc
    limit 100
  ) t;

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

  if to_regclass('public.echo_wallets') is not null then
    select to_jsonb(w) into v_wallet from public.echo_wallets w where w.user_id = p_user_id;
  end if;

  if to_regclass('public.echo_wallet_transactions') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_wallet_txns
    from (
      select id, txn_type, amount_paise, balance_after_paise, description, reference_id, created_at
      from public.echo_wallet_transactions
      where user_id = p_user_id
      order by created_at desc
      limit 50
    ) t;
  end if;

  if to_regclass('public.mentorship_bookings') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_mentorship
    from (
      select id, session_id, booking_status, payment_status, amount_paise, meeting_url, created_at
      from public.mentorship_bookings
      where user_id = p_user_id
      order by created_at desc
      limit 50
    ) t;
  end if;

  if to_regclass('public.mini_service_orders') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_mini_services
    from (
      select id, service_title, price_paise, payment_status, order_status, created_at
      from public.mini_service_orders
      where user_id = p_user_id
      order by created_at desc
      limit 50
    ) t;
  end if;

  if to_regclass('public.support_tickets') is not null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_tickets
    from (
      select id, category, subject, order_reference, status, admin_reply, created_at
      from public.support_tickets
      where user_id = p_user_id
      order by created_at desc
      limit 50
    ) t;
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_writer_apps
  from (
    select id, status, college_name, availability, weekly_page_capacity, created_at
    from public.writer_applications
    where user_id = p_user_id
    order by created_at desc
    limit 10
  ) t;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_runner_apps
  from (
    select id, status, college_name, availability, created_at
    from public.delivery_partner_applications
    where user_id = p_user_id
    order by created_at desc
    limit 10
  ) t;

  return jsonb_build_object(
    'profile', v_profile,
    'orders', v_orders,
    'payments', v_payments,
    'refunds', v_refunds,
    'wallet', v_wallet,
    'wallet_txns', v_wallet_txns,
    'mentorship_bookings', v_mentorship,
    'mini_service_orders', v_mini_services,
    'support_tickets', v_tickets,
    'writer_applications', v_writer_apps,
    'runner_applications', v_runner_apps
  );
end
$function$;

revoke all on function public.admin_get_user_history(uuid) from public, anon;
grant execute on function public.admin_get_user_history(uuid) to authenticated, service_role;
