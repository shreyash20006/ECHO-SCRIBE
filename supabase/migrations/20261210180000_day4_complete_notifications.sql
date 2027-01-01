-- DAY 4 COMPLETE NOTIFICATION SYSTEM MIGRATION (LOCAL — DO NOT APPLY WITHOUT REVIEW)
-- Evolves existing public.marketplace_notifications and marketplace_order_events triggers
-- without duplicating tables or weakening existing RLS/financial/payment security.

-- ============================================================================
-- 1. EVOLVE EXISTING IN-APP NOTIFICATION TABLE (BACKWARD-COMPATIBLE)
-- ============================================================================

alter table public.marketplace_notifications
  alter column event_id drop not null,
  alter column order_id drop not null,
  add column if not exists category text not null default 'orders'
    check (category in ('orders', 'delivery', 'payments', 'announcements', 'applications')),
  add column if not exists source_type text not null default 'order_event'
    check (source_type in ('order_event', 'worker_payout', 'admin_broadcast', 'system')),
  add column if not exists is_essential boolean not null default false,
  add column if not exists action_url text,
  add column if not exists broadcast_id uuid,
  add column if not exists payout_id uuid references public.worker_payouts(id) on delete cascade,
  add column if not exists payout_status text check (payout_status is null or payout_status in ('paid', 'failed', 'rejected')),
  add column if not exists application_review_event_id uuid references public.application_review_events(id) on delete cascade,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create index if not exists idx_marketplace_notifications_user_unread
  on public.marketplace_notifications(user_id, created_at desc)
  where read_at is null;

-- Non-partial unique indexes so ON CONFLICT (...) resolves cleanly without 42P10
-- while PostgreSQL preserves standard multiple-NULL behavior for unrelated rows.
drop index if exists public.idx_marketplace_notifications_payout_user;
create unique index if not exists idx_marketplace_notifications_payout_user
  on public.marketplace_notifications(payout_id, user_id, payout_status);

drop index if exists public.idx_marketplace_notifications_app_review_user;
create unique index if not exists idx_marketplace_notifications_app_review_user
  on public.marketplace_notifications(application_review_event_id, user_id);

-- ============================================================================
-- 2. USER NOTIFICATION PREFERENCES
-- ============================================================================

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  order_updates boolean not null default true,
  delivery_updates boolean not null default true,
  payment_payout_updates boolean not null default true,
  announcements boolean not null default true,
  push_enabled boolean not null default true,
  email_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists notification_preferences_owner_select on public.notification_preferences;
create policy notification_preferences_owner_select on public.notification_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists notification_preferences_owner_insert on public.notification_preferences;
create policy notification_preferences_owner_insert on public.notification_preferences
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists notification_preferences_owner_update on public.notification_preferences;
create policy notification_preferences_owner_update on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.notification_preferences to authenticated;

create or replace function public.get_my_notification_preferences()
returns table (
  user_id uuid,
  order_updates boolean,
  delivery_updates boolean,
  payment_payout_updates boolean,
  announcements boolean,
  push_enabled boolean,
  email_enabled boolean,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    v_uid,
    coalesce(np.order_updates, true),
    coalesce(np.delivery_updates, true),
    coalesce(np.payment_payout_updates, true),
    coalesce(np.announcements, true),
    coalesce(np.push_enabled, true),
    coalesce(np.email_enabled, true),
    coalesce(np.updated_at, now())
  from (select 1) s
  left join public.notification_preferences np on np.user_id = v_uid;
end
$$;
revoke all on function public.get_my_notification_preferences() from public, anon;
grant execute on function public.get_my_notification_preferences() to authenticated;

create or replace function public.update_my_notification_preferences(
  p_order_updates boolean default true,
  p_delivery_updates boolean default true,
  p_payment_payout_updates boolean default true,
  p_announcements boolean default true,
  p_push_enabled boolean default true,
  p_email_enabled boolean default true
)
returns table (
  user_id uuid,
  order_updates boolean,
  delivery_updates boolean,
  payment_payout_updates boolean,
  announcements boolean,
  push_enabled boolean,
  email_enabled boolean,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.notification_preferences%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  insert into public.notification_preferences (
    user_id,
    order_updates,
    delivery_updates,
    payment_payout_updates,
    announcements,
    push_enabled,
    email_enabled,
    updated_at
  )
  values (
    v_uid,
    coalesce(p_order_updates, true),
    coalesce(p_delivery_updates, true),
    coalesce(p_payment_payout_updates, true),
    coalesce(p_announcements, true),
    coalesce(p_push_enabled, true),
    coalesce(p_email_enabled, true),
    now()
  )
  on conflict (user_id) do update
    set order_updates = excluded.order_updates,
        delivery_updates = excluded.delivery_updates,
        payment_payout_updates = excluded.payment_payout_updates,
        announcements = excluded.announcements,
        push_enabled = excluded.push_enabled,
        email_enabled = excluded.email_enabled,
        updated_at = now()
  returning * into v_row;

  return query
  select
    v_row.user_id,
    v_row.order_updates,
    v_row.delivery_updates,
    v_row.payment_payout_updates,
    v_row.announcements,
    v_row.push_enabled,
    v_row.email_enabled,
    v_row.updated_at;
end
$$;
revoke all on function public.update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;

-- ============================================================================
-- 3. MULTI-DEVICE PUSH TOKENS (FCM) — RPC-ONLY MUTATIONS & STRICT OWNERSHIP
-- ============================================================================

create table if not exists public.user_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null check (length(btrim(token)) between 20 and 4096),
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  device_id text not null check (length(btrim(device_id)) between 4 and 160),
  device_label text,
  app_version text,
  is_active boolean not null default true,
  invalidated_at timestamptz,
  invalid_reason text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(token)
);

create index if not exists idx_user_push_tokens_user_active
  on public.user_push_tokens(user_id, is_active, updated_at desc);

create index if not exists idx_user_push_tokens_user_device
  on public.user_push_tokens(user_id, device_id)
  where is_active = true;

alter table public.user_push_tokens enable row level security;

drop policy if exists user_push_tokens_owner_select on public.user_push_tokens;
create policy user_push_tokens_owner_select on public.user_push_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Restrict direct table writes and prevent raw FCM token selection from authenticated clients.
drop policy if exists user_push_tokens_owner_insert on public.user_push_tokens;
drop policy if exists user_push_tokens_owner_update on public.user_push_tokens;
drop policy if exists user_push_tokens_owner_delete on public.user_push_tokens;

revoke all on public.user_push_tokens from public, anon, authenticated;
grant select (
  id,
  user_id,
  platform,
  device_id,
  device_label,
  app_version,
  is_active,
  invalidated_at,
  invalid_reason,
  last_seen_at,
  created_at,
  updated_at
) on public.user_push_tokens to authenticated;

create or replace function public.upsert_push_token(
  p_token text,
  p_platform text default 'android',
  p_device_id text default 'android-device',
  p_device_label text default null,
  p_app_version text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_platform text := lower(btrim(coalesce(p_platform, 'android')));
  v_device_id text := btrim(coalesce(p_device_id, 'android-device'));
  v_existing public.user_push_tokens%rowtype;
  v_can_reassign boolean := false;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if length(v_token) < 20 or length(v_token) > 4096 then
    raise exception 'Invalid push registration token';
  end if;
  if v_platform not in ('android', 'ios', 'web') then
    raise exception 'Unsupported push platform';
  end if;
  if length(v_device_id) < 4 or length(v_device_id) > 160 then
    v_device_id := 'device-' || left(encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'), 16);
  end if;

  -- Lock any existing token row first to verify ownership before updating
  select * into v_existing
  from public.user_push_tokens
  where token = v_token
  for update;

  if found and v_existing.user_id <> v_uid then
    v_can_reassign :=
      (not v_existing.is_active)
      or (v_existing.last_seen_at < now() - interval '30 days')
      or exists (
        select 1 from public.account_deletion_requests adr
        where adr.user_id = v_existing.user_id
          and adr.status in ('requested', 'completed')
      )
      or exists (
        select 1 from auth.users u
        where u.id = v_existing.user_id
          and u.deleted_at is not null
      );

    if not v_can_reassign then
      raise exception 'Push token is currently registered to another active account';
    end if;
  end if;

  -- Retire any previous rotated token for this same user + device_id so duplicate pushes are prevented
  update public.user_push_tokens
  set is_active = false,
      invalidated_at = now(),
      invalid_reason = 'token_rotated',
      updated_at = now()
  where user_id = v_uid
    and device_id = v_device_id
    and token <> v_token
    and is_active = true;

  if v_existing.id is not null then
    update public.user_push_tokens
    set user_id = v_uid,
        platform = v_platform,
        device_id = v_device_id,
        device_label = coalesce(nullif(left(btrim(coalesce(p_device_label, '')), 120), ''), device_label),
        app_version = coalesce(nullif(left(btrim(coalesce(p_app_version, '')), 40), ''), app_version),
        is_active = true,
        invalidated_at = null,
        invalid_reason = null,
        last_seen_at = now(),
        updated_at = now()
    where id = v_existing.id
    returning id into v_id;
  else
    insert into public.user_push_tokens (
      user_id,
      token,
      platform,
      device_id,
      device_label,
      app_version,
      is_active,
      invalidated_at,
      invalid_reason,
      last_seen_at,
      updated_at
    )
    values (
      v_uid,
      v_token,
      v_platform,
      v_device_id,
      nullif(left(btrim(coalesce(p_device_label, '')), 120), ''),
      nullif(left(btrim(coalesce(p_app_version, '')), 40), ''),
      true,
      null,
      null,
      now(),
      now()
    )
    returning id into v_id;
  end if;

  return v_id;
end
$$;
revoke all on function public.upsert_push_token(text, text, text, text, text) from public, anon;
grant execute on function public.upsert_push_token(text, text, text, text, text) to authenticated;

create or replace function public.deactivate_push_token(
  p_token text default null,
  p_device_id text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.user_push_tokens
  set is_active = false,
      invalidated_at = now(),
      invalid_reason = 'user_logout',
      updated_at = now()
  where user_id = v_uid
    and is_active = true
    and (
      (nullif(btrim(coalesce(p_token, '')), '') is not null and token = btrim(p_token))
      or (nullif(btrim(coalesce(p_device_id, '')), '') is not null and device_id = btrim(p_device_id))
      or (nullif(btrim(coalesce(p_token, '')), '') is null and nullif(btrim(coalesce(p_device_id, '')), '') is null)
    );

  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke all on function public.deactivate_push_token(text, text) from public, anon;
grant execute on function public.deactivate_push_token(text, text) to authenticated;

-- Drop legacy token-only signature and scope invalidation to exact token ID + expected user ownership
drop function if exists public.mark_push_token_invalid(text, text);

create or replace function public.mark_push_token_invalid(
  p_token_id uuid,
  p_expected_user_id uuid,
  p_reason text default 'unregistered'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if p_token_id is null or p_expected_user_id is null then
    return false;
  end if;

  update public.user_push_tokens
  set is_active = false,
      invalidated_at = now(),
      invalid_reason = left(coalesce(nullif(btrim(p_reason), ''), 'unregistered'), 120),
      updated_at = now()
  where id = p_token_id
    and user_id = p_expected_user_id
    and is_active = true;

  return found;
end
$$;
revoke all on function public.mark_push_token_invalid(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_push_token_invalid(uuid, uuid, text) to service_role;

-- ============================================================================
-- 4. ADMIN BROADCASTS & DELIVERY AUDIT (ATOMIC IDEMPOTENCY + RECOVERY)
-- ============================================================================

create table if not exists public.admin_broadcasts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id),
  idempotency_key text not null unique check (length(btrim(idempotency_key)) between 8 and 128),
  audience_type text not null check (
    audience_type in (
      'all_users',
      'students',
      'writers',
      'runners',
      'admins',
      'approved_writers',
      'approved_runners',
      'custom_filter'
    )
  ),
  audience_filter jsonb not null default '{}'::jsonb,
  channel text not null check (channel in ('in_app', 'push', 'push_and_in_app', 'email')),
  category text not null default 'announcements' check (category in ('orders', 'delivery', 'payments', 'announcements')),
  title text not null check (length(btrim(title)) between 2 and 140),
  body text not null check (length(btrim(body)) between 2 and 1000),
  action_url text,
  status text not null default 'processing' check (status in ('processing', 'completed', 'partial', 'failed')),
  processing_started_at timestamptz default now(),
  total_targets integer not null default 0,
  sent_count integer not null default 0,
  delivered_count integer not null default 0,
  failed_count integer not null default 0,
  skipped_count integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.admin_broadcasts
  add column if not exists processing_started_at timestamptz default now();

create index if not exists idx_admin_broadcasts_created_at
  on public.admin_broadcasts(created_at desc);

alter table public.admin_broadcasts enable row level security;

drop policy if exists admin_broadcasts_read_admin on public.admin_broadcasts;
create policy admin_broadcasts_read_admin on public.admin_broadcasts
  for select to authenticated
  using (private.is_admin());

revoke insert, update, delete on public.admin_broadcasts from anon, authenticated;
grant select on public.admin_broadcasts to authenticated;

create table if not exists public.admin_broadcast_deliveries (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.admin_broadcasts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivery_channel text not null check (delivery_channel in ('in_app', 'push', 'email')),
  status text not null check (status in ('sent', 'delivered', 'failed', 'skipped')),
  attempts integer not null default 1,
  provider_message_id text,
  error_reason text,
  created_at timestamptz not null default now(),
  unique(broadcast_id, user_id, delivery_channel)
);

alter table public.admin_broadcast_deliveries enable row level security;

drop policy if exists admin_broadcast_deliveries_read_admin on public.admin_broadcast_deliveries;
create policy admin_broadcast_deliveries_read_admin on public.admin_broadcast_deliveries
  for select to authenticated
  using (private.is_admin());

revoke insert, update, delete on public.admin_broadcast_deliveries from anon, authenticated;
grant select on public.admin_broadcast_deliveries to authenticated;

alter table public.marketplace_notifications
  drop constraint if exists marketplace_notifications_broadcast_id_fkey;
alter table public.marketplace_notifications
  add constraint marketplace_notifications_broadcast_id_fkey
  foreign key (broadcast_id) references public.admin_broadcasts(id) on delete cascade;

-- Non-partial unique index so PostgREST on_conflict=broadcast_id,user_id resolves without 42P10
drop index if exists public.idx_marketplace_notifications_broadcast_user;
create unique index if not exists idx_marketplace_notifications_broadcast_user
  on public.marketplace_notifications(broadcast_id, user_id);

-- Server-only broadcast authorization check
create or replace function public.notification_actor_is_admin(p_actor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.user_roles
    where user_id = p_actor_id and role = 'admin'
  )
$$;
revoke all on function public.notification_actor_is_admin(uuid) from public, anon, authenticated;
grant execute on function public.notification_actor_is_admin(uuid) to service_role;

-- Atomic broadcast claim / idempotent replay / stale-processing recovery
create or replace function public.begin_admin_broadcast_run(
  p_actor_id uuid,
  p_idempotency_key text,
  p_audience_type text,
  p_audience_filter jsonb,
  p_channel text,
  p_title text,
  p_body text,
  p_action_url text default null,
  p_lease_seconds integer default 120
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.admin_broadcasts%rowtype;
  v_lease interval := make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 120), 600)));
  v_filter jsonb := coalesce(p_audience_filter, '{}'::jsonb);
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if not exists (
    select 1 from private.user_roles r where r.user_id = p_actor_id and r.role = 'admin'
  ) then
    raise exception 'Administrator access required';
  end if;

  insert into public.admin_broadcasts (
    created_by,
    idempotency_key,
    audience_type,
    audience_filter,
    channel,
    category,
    title,
    body,
    action_url,
    status,
    processing_started_at
  )
  values (
    p_actor_id,
    p_idempotency_key,
    p_audience_type,
    v_filter,
    p_channel,
    'announcements',
    p_title,
    p_body,
    p_action_url,
    'processing',
    now()
  )
  on conflict (idempotency_key) do nothing
  returning * into v_row;

  if v_row.id is not null then
    return jsonb_build_object('action', 'execute', 'broadcast', to_jsonb(v_row));
  end if;

  select * into v_row
  from public.admin_broadcasts
  where idempotency_key = p_idempotency_key
  for update;

  if v_row.audience_type is distinct from p_audience_type
     or v_row.channel is distinct from p_channel
     or v_row.title is distinct from p_title
     or v_row.body is distinct from p_body
     or coalesce(v_row.action_url, '') is distinct from coalesce(p_action_url, '')
     or v_row.audience_filter is distinct from v_filter then
    return jsonb_build_object('action', 'payload_mismatch', 'broadcast', to_jsonb(v_row));
  end if;

  if v_row.status = 'completed' then
    return jsonb_build_object('action', 'replay', 'broadcast', to_jsonb(v_row));
  end if;

  if v_row.status = 'processing'
     and coalesce(v_row.processing_started_at, v_row.created_at) > now() - v_lease then
    return jsonb_build_object('action', 'in_progress', 'broadcast', to_jsonb(v_row));
  end if;

  update public.admin_broadcasts
  set status = 'processing',
      processing_started_at = now()
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object('action', 'execute', 'broadcast', to_jsonb(v_row));
end
$$;
revoke all on function public.begin_admin_broadcast_run(uuid, text, text, jsonb, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.begin_admin_broadcast_run(uuid, text, text, jsonb, text, text, text, text, integer) to service_role;

-- Authoritative delivery aggregation & terminal status update for broadcasts
create or replace function public.finalize_admin_broadcast(
  p_broadcast_id uuid,
  p_total_targets integer,
  p_notes text default null,
  p_force_failed boolean default false
)
returns public.admin_broadcasts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivered integer := 0;
  v_failed integer := 0;
  v_skipped integer := 0;
  v_status text;
  v_row public.admin_broadcasts%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  select
    coalesce(count(*) filter (where d.status in ('delivered', 'sent')), 0)::integer,
    coalesce(count(*) filter (where d.status = 'failed'), 0)::integer,
    coalesce(count(*) filter (where d.status = 'skipped'), 0)::integer
    into v_delivered, v_failed, v_skipped
  from public.admin_broadcast_deliveries d
  where d.broadcast_id = p_broadcast_id;

  if p_force_failed and v_delivered = 0 then
    v_status := 'failed';
  elsif v_failed > 0 and v_delivered = 0 then
    v_status := 'failed';
  elsif v_failed > 0 or p_force_failed or nullif(btrim(coalesce(p_notes, '')), '') is not null then
    v_status := 'partial';
  else
    v_status := 'completed';
  end if;

  update public.admin_broadcasts
  set status = v_status,
      total_targets = greatest(0, coalesce(p_total_targets, 0)),
      sent_count = v_delivered,
      delivered_count = v_delivered,
      failed_count = v_failed,
      skipped_count = v_skipped,
      notes = nullif(left(btrim(coalesce(p_notes, '')), 500), ''),
      processing_started_at = null,
      completed_at = now()
  where id = p_broadcast_id
  returning * into v_row;

  return v_row;
end
$$;
revoke all on function public.finalize_admin_broadcast(uuid, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.finalize_admin_broadcast(uuid, integer, text, boolean) to service_role;

-- ============================================================================
-- 5. PUSH OUTBOX QUEUE (SERVER-ONLY DISPATCH, LEASES, EXPONENTIAL BACKOFF)
-- ============================================================================

create table if not exists public.notification_push_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references public.marketplace_notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'orders' check (category in ('orders', 'delivery', 'payments', 'announcements', 'applications')),
  channel_id text not null default 'echo_orders' check (channel_id in ('echo_orders', 'echo_payments', 'echo_delivery', 'echo_announcements')),
  title text not null,
  body text not null,
  action_url text,
  is_essential boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'skipped', 'failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 5 check (max_attempts between 1 and 10),
  processing_started_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.notification_push_outbox
  add column if not exists max_attempts integer not null default 5,
  add column if not exists processing_started_at timestamptz,
  add column if not exists next_attempt_at timestamptz not null default now();

-- Non-partial unique index so ON CONFLICT (notification_id) resolves without 42P10
drop index if exists public.idx_notification_push_outbox_notification;
create unique index if not exists idx_notification_push_outbox_notification
  on public.notification_push_outbox(notification_id);

drop index if exists public.idx_notification_push_outbox_pending;
create index if not exists idx_notification_push_outbox_pending
  on public.notification_push_outbox(next_attempt_at, created_at)
  where status in ('pending', 'failed');

create index if not exists idx_notification_push_outbox_processing_stale
  on public.notification_push_outbox(processing_started_at)
  where status = 'processing';

alter table public.notification_push_outbox enable row level security;
revoke all on public.notification_push_outbox from public, anon, authenticated;

create or replace function public.enqueue_push_for_marketplace_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel text;
begin
  -- Admin broadcasts manage push delivery directly inside admin-broadcast Edge Function
  if new.source_type = 'admin_broadcast' then
    return new;
  end if;

  v_channel := case new.category
    when 'payments' then 'echo_payments'
    when 'delivery' then 'echo_delivery'
    when 'announcements' then 'echo_announcements'
    else 'echo_orders'
  end;

  insert into public.notification_push_outbox (
    notification_id,
    user_id,
    category,
    channel_id,
    title,
    body,
    action_url,
    is_essential,
    next_attempt_at
  )
  values (
    new.id,
    new.user_id,
    new.category,
    v_channel,
    new.title,
    new.body,
    new.action_url,
    new.is_essential,
    now()
  )
  on conflict (notification_id) do nothing;

  return new;
end
$$;
revoke all on function public.enqueue_push_for_marketplace_notification() from public, anon, authenticated;

drop trigger if exists marketplace_notifications_enqueue_push on public.marketplace_notifications;
create trigger marketplace_notifications_enqueue_push
  after insert on public.marketplace_notifications
  for each row execute function public.enqueue_push_for_marketplace_notification();

drop function if exists public.claim_pending_push_outbox(integer);
create or replace function public.claim_pending_push_outbox(
  p_limit integer default 50,
  p_lease_seconds integer default 180
)
returns table (
  id uuid,
  notification_id uuid,
  user_id uuid,
  category text,
  channel_id text,
  title text,
  body text,
  action_url text,
  is_essential boolean,
  attempts integer,
  max_attempts integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_lease interval := make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 180), 900)));
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  return query
  with expired_terminal as (
    update public.notification_push_outbox q
    set status = 'failed',
        processing_started_at = null,
        processed_at = now(),
        last_error = left(coalesce(nullif(q.last_error, ''), 'Processing lease expired after max attempts'), 300)
    where q.status = 'processing'
      and q.attempts >= q.max_attempts
      and (q.processing_started_at is null or q.processing_started_at <= now() - v_lease)
  ),
  picked as (
    select q.id
    from public.notification_push_outbox q
    where q.attempts < q.max_attempts
      and (
        (q.status in ('pending', 'failed') and q.next_attempt_at <= now())
        or (
          q.status = 'processing'
          and (q.processing_started_at is null or q.processing_started_at <= now() - v_lease)
        )
      )
    order by q.next_attempt_at asc, q.created_at asc
    limit v_limit
    for update skip locked
  )
  update public.notification_push_outbox q
  set status = 'processing',
      processing_started_at = now(),
      attempts = q.attempts + 1,
      last_error = case
        when q.status = 'processing' then 'Recovered stale processing lease'
        else q.last_error
      end
  from picked
  where q.id = picked.id
  returning q.id, q.notification_id, q.user_id, q.category, q.channel_id, q.title, q.body, q.action_url, q.is_essential, q.attempts, q.max_attempts;
end
$$;
revoke all on function public.claim_pending_push_outbox(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_pending_push_outbox(integer, integer) to service_role;

create or replace function public.complete_push_outbox_item(
  p_id uuid,
  p_status text,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notification_push_outbox%rowtype;
  v_backoff_seconds integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if p_status not in ('sent', 'skipped', 'failed') then
    raise exception 'Invalid outbox completion status';
  end if;

  select * into v_row
  from public.notification_push_outbox q
  where q.id = p_id
  for update;

  if not found then
    return false;
  end if;

  if p_status in ('sent', 'skipped') then
    update public.notification_push_outbox
    set status = p_status,
        processing_started_at = null,
        processed_at = now(),
        last_error = case when p_status = 'sent' then null else left(coalesce(p_error, ''), 300) end
    where id = p_id;
    return true;
  end if;

  if v_row.attempts < v_row.max_attempts then
    v_backoff_seconds := least(3600, (30 * power(2, greatest(0, v_row.attempts - 1)))::integer);
    update public.notification_push_outbox
    set status = 'failed',
        processing_started_at = null,
        processed_at = now(),
        next_attempt_at = now() + make_interval(secs => v_backoff_seconds),
        last_error = left(coalesce(nullif(btrim(p_error), ''), 'Push delivery failed'), 300)
    where id = p_id;
  else
    update public.notification_push_outbox
    set status = 'failed',
        processing_started_at = null,
        processed_at = now(),
        last_error = left(coalesce(nullif(btrim(p_error), ''), 'Max push retry attempts reached'), 300)
    where id = p_id;
  end if;

  return true;
end
$$;
revoke all on function public.complete_push_outbox_item(uuid, text, text) from public, anon, authenticated;
grant execute on function public.complete_push_outbox_item(uuid, text, text) to service_role;

-- Automated push dispatcher helper (uses Vault secrets + pg_net when configured;
-- never blocks or fails transactions if pg_net/vault/pg_cron are unavailable).
create or replace function private.invoke_push_dispatcher(p_limit integer default 50)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supabase_url text;
  v_dispatch_secret text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  select decrypted_secret into v_supabase_url
  from vault.decrypted_secrets
  where name = 'echo_supabase_url'
  limit 1;

  select decrypted_secret into v_dispatch_secret
  from vault.decrypted_secrets
  where name = 'echo_push_dispatch_secret'
  limit 1;

  if nullif(btrim(coalesce(v_supabase_url, '')), '') is null
     or nullif(btrim(coalesce(v_dispatch_secret, '')), '') is null then
    return;
  end if;

  perform net.http_post(
    url := rtrim(btrim(v_supabase_url), '/') || '/functions/v1/dispatch-push-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-echo-internal-secret', btrim(v_dispatch_secret)
    ),
    body := jsonb_build_object('limit', v_limit, 'source', 'pg_auto_dispatch'),
    timeout_milliseconds := 5000
  );
exception when others then
  -- Asynchronous dispatch failure must never roll back business transactions
  return;
end
$$;
revoke all on function private.invoke_push_dispatcher(integer) from public, anon, authenticated;

create or replace function private.trigger_push_outbox_dispatcher()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.invoke_push_dispatcher(50);
  return null;
end
$$;
revoke all on function private.trigger_push_outbox_dispatcher() from public, anon, authenticated;

drop trigger if exists notification_push_outbox_async_dispatch on public.notification_push_outbox;
create trigger notification_push_outbox_async_dispatch
  after insert on public.notification_push_outbox
  for each statement execute function private.trigger_push_outbox_dispatcher();

-- Register periodic retry & stale-lease sweep via pg_cron when available
do $$
declare
  v_existing_job_id bigint;
begin
  if to_regclass('cron.job') is not null and to_regprocedure('cron.schedule(text,text,text)') is not null then
    select jobid into v_existing_job_id
    from cron.job
    where jobname = 'echo-dispatch-push-outbox'
    limit 1;

    if v_existing_job_id is not null and to_regprocedure('cron.unschedule(bigint)') is not null then
      perform cron.unschedule(v_existing_job_id);
    end if;

    perform cron.schedule(
      'echo-dispatch-push-outbox',
      '* * * * *',
      $cron$select private.invoke_push_dispatcher(100);$cron$
    );
  end if;
exception when others then
  raise notice 'Skipped automatic pg_cron registration: %', sqlerrm;
end $$;

-- ============================================================================
-- 6. AUTOMATIC ORDER, OFFER, RUNNER, APPLICATION & PAYOUT TRIGGERS (NO PII)
-- ============================================================================

create or replace function public.log_marketplace_order_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_order_id uuid;
  v_actor_id uuid;
  v_type text;
  v_details jsonb;
begin
  if tg_op = 'UPDATE' and tg_table_name = 'runner_tasks'
     and (v_old->>'status') is not distinct from (v_new->>'status')
     and (v_old->>'runner_id') is not distinct from (v_new->>'runner_id') then
    return new;
  end if;

  v_order_id := coalesce(
    nullif(v_new->>'order_id', '')::uuid,
    nullif(v_new->>'id', '')::uuid,
    nullif(v_old->>'order_id', '')::uuid,
    nullif(v_old->>'id', '')::uuid
  );
  if v_order_id is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  v_actor_id := coalesce(auth.uid(), nullif(coalesce(v_new->>'actor_id', v_old->>'actor_id'), '')::uuid);
  v_type := case tg_table_name
    when 'orders' then 'order.' || coalesce(v_new->>'status', v_old->>'status', 'updated')
    when 'payments' then 'payment.' || coalesce(v_new->>'status', v_old->>'status', 'updated')
    when 'order_offers' then 'writer_offer.' || coalesce(v_new->>'status', v_old->>'status', 'updated')
    when 'writer_quotes' then 'writer_quote.' || coalesce(v_new->>'status', v_old->>'status', 'updated')
    when 'runner_tasks' then 'runner_handover.' || coalesce(v_new->>'stage', v_old->>'stage', 'updated')
    when 'handover_events' then 'handover.verified'
    else tg_table_name || '.' || lower(tg_op)
  end;

  v_details := jsonb_strip_nulls(jsonb_build_object(
    'operation', lower(tg_op),
    'old_status', v_old->>'status',
    'new_status', v_new->>'status',
    'stage', coalesce(v_new->>'stage', v_old->>'stage'),
    'offer_id', case when tg_table_name = 'order_offers' then v_new->>'id' else null end,
    'runner_changed', case
      when tg_table_name = 'runner_tasks' and tg_op = 'UPDATE'
        then ((v_old->>'runner_id') is distinct from (v_new->>'runner_id'))
      else null
    end,
    'payment_type', v_new->>'payment_type',
    'amount_paise', v_new->>'amount_paise',
    'quote_paise', v_new->>'quote_paise',
    'expected_completion_hours', v_new->>'expected_completion_hours',
    'verification_method', v_new->>'verification_method'
  ));

  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (v_order_id, v_actor_id, v_type, v_details);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
revoke all on function public.log_marketplace_order_event() from public, anon, authenticated;

drop trigger if exists marketplace_event_runner_tasks on public.runner_tasks;
create trigger marketplace_event_runner_tasks
  after insert or update of status, runner_id on public.runner_tasks
  for each row execute function public.log_marketplace_order_event();

create or replace function public.create_marketplace_event_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_short_id text := left(new.order_id::text, 8);
  v_phase text := coalesce(new.event_details->>'job_phase', 'first_pickup');
  v_stage text := coalesce(new.event_details->>'stage', '');
  v_op text := coalesce(new.event_details->>'operation', '');
  v_new_status text := coalesce(new.event_details->>'new_status', '');
  v_old_status text := coalesce(new.event_details->>'old_status', '');
  v_runner_changed boolean := coalesce((new.event_details->>'runner_changed')::boolean, false);
  v_offer_id uuid := nullif(new.event_details->>'offer_id', '')::uuid;
  v_amount_rupees text;
  v_title text;
  v_body text;
  v_category text := 'orders';
  v_essential boolean := false;
begin
  -- Never emit notifications for failed/intermediate payment attempts, duplicate cancellation transitions,
  -- rejected quotes, expired offers, or completed/cancelled runner task updates handled by handover/order events.
  if new.event_type in (
    'order.cancellation_approved',
    'payment.created',
    'payment.pending',
    'payment.authorized',
    'payment.failed',
    'writer_quote.rejected',
    'writer_quote.selected',
    'writer_offer.accepted',
    'writer_offer.expired',
    'writer_offer.declined'
  ) then
    return new;
  end if;

  if new.event_type like 'runner_handover.%' then
    if v_new_status in ('completed', 'cancelled') then
      return new;
    end if;
    if v_op <> 'insert' and not (
      v_op = 'update'
      and v_new_status = 'assigned'
      and (v_runner_changed or v_old_status is distinct from 'assigned')
    ) then
      return new;
    end if;
  end if;

  if v_old_status = 'cancellation_requested'
     and new.event_type not in ('order.cancelled', 'order.disputed', 'order.cancellation_denied') then
    return new;
  end if;

  select customer_id into v_customer_id from public.orders where id = new.order_id;
  if nullif(new.event_details->>'amount_paise', '') is not null then
    v_amount_rupees := 'INR ' || trim(to_char((new.event_details->>'amount_paise')::numeric / 100.0, 'FM999999990.00'));
  elsif nullif(new.event_details->>'quote_paise', '') is not null then
    v_amount_rupees := 'INR ' || trim(to_char((new.event_details->>'quote_paise')::numeric / 100.0, 'FM999999990.00'));
  end if;

  -- 1 & 2. Order placed (Student) + New eligible work available (Matching Approved Writers) + Admin notice
  if new.event_type = 'order.submitted' then
    if v_customer_id is not null then
      insert into public.marketplace_notifications(
        event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
      )
      values (
        new.id,
        v_customer_id,
        new.order_id,
        'Order placed',
        'Order ' || v_short_id || ' has been placed and is open for writer quotes and Admin review.',
        'orders',
        'order_event',
        true,
        '/app/orders?order=' || new.order_id
      )
      on conflict (event_id, user_id) do nothing;
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id,
      r.user_id,
      new.order_id,
      'New eligible work available',
      'Order ' || v_short_id || ' matches your course, subjects, and weekly page capacity.',
      'orders',
      'order_event',
      false,
      '/app/writer?order=' || new.order_id
    from private.user_roles r
    join public.writer_applications w on w.user_id = r.user_id
    join public.orders o on o.id = new.order_id
    join public.courses c on c.id = o.course_id
    left join public.subjects s on s.id = o.subject_id
    where r.role = 'writer'
      and w.status = 'approved'
      and w.availability <> 'unavailable'
      and o.page_count <= coalesce(nullif(w.weekly_page_capacity, 0), 1000)
      and r.user_id is distinct from v_customer_id
      and (
        coalesce(cardinality(w.course_names), 0) = 0
        or exists (
          select 1 from unnest(w.course_names) cn
          where private.normalize_match_token(cn) in (
            private.normalize_match_token(c.name),
            private.normalize_match_token(c.code),
            'all', 'any', 'everything', 'allcourses', 'anycourse'
          )
        )
      )
      and (
        coalesce(cardinality(w.subject_names), 0) = 0
        or exists (
          select 1 from unnest(w.subject_names) sn
          where private.normalize_match_token(sn) in (
            private.normalize_match_token(coalesce(s.name, o.subject_text, 'Subject not listed')),
            'all', 'any', 'everything', 'allsubjects', 'anysubject'
          )
          or position(private.normalize_match_token(sn) in private.normalize_match_token(coalesce(s.name, o.subject_text, ''))) > 0
        )
      )
    on conflict (event_id, user_id) do nothing;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id,
      r.user_id,
      new.order_id,
      'New order request',
      'Order ' || v_short_id || ' was placed and is awaiting writer quotes or Admin review.',
      'orders',
      'order_event',
      false,
      '/admin?order=' || new.order_id
    from private.user_roles r
    where r.role = 'admin'
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- 3. Writer assigned -> Student + Assigned Writer (+ Admin)
  if new.event_type = 'order.assigned' then
    if v_customer_id is not null then
      insert into public.marketplace_notifications(
        event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
      )
      values (
        new.id,
        v_customer_id,
        new.order_id,
        'Writer assigned',
        'A verified writer is assigned to order ' || v_short_id || '. Complete payment to unlock Runner pickup.',
        'orders',
        'order_event',
        true,
        '/app/orders?order=' || new.order_id
      )
      on conflict (event_id, user_id) do nothing;
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id,
      a.writer_id,
      new.order_id,
      'Writer assigned',
      'You have been assigned to order ' || v_short_id || '. Watch for student payment confirmation and pickup.',
      'orders',
      'order_event',
      true,
      '/app/writer?order=' || new.order_id
    from public.order_assignments a
    where a.order_id = new.order_id
    on conflict (event_id, user_id) do nothing;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id,
      r.user_id,
      new.order_id,
      'Writer assigned',
      'Order ' || v_short_id || ' now has an assigned writer.',
      'orders',
      'order_event',
      false,
      '/admin?order=' || new.order_id
    from private.user_roles r
    where r.role = 'admin'
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- 4. Payment confirmed -> Student + relevant Admin ONLY
  if new.event_type = 'payment.captured' then
    v_title := 'Payment confirmed';
    v_body := 'Verified payment' || coalesce(' (' || v_amount_rupees || ')', '') || ' confirmed for order ' || v_short_id || '.';

    if v_customer_id is not null then
      insert into public.marketplace_notifications(
        event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
      )
      values (
        new.id, v_customer_id, new.order_id, v_title, v_body, 'payments', 'order_event', true, '/app/orders?order=' || new.order_id
      )
      on conflict (event_id, user_id) do nothing;
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id, r.user_id, new.order_id, v_title, v_body, 'payments', 'order_event', false, '/admin?order=' || new.order_id
    from private.user_roles r
    where r.role = 'admin'
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- 5. Runner task created -> Eligible active Runners ONLY
  if new.event_type = 'runner_job.available' then
    if v_phase = 'return_pickup' then
      v_title := 'Return runner task created';
      v_body := 'Order ' || v_short_id || ' is ready for return pickup (Writer -> Runner -> Student).';
    else
      v_title := 'Runner task created';
      v_body := 'Order ' || v_short_id || ' is ready for campus pickup (Student -> Runner -> Writer).';
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id,
      r.user_id,
      new.order_id,
      v_title,
      v_body,
      'delivery',
      'order_event',
      false,
      '/app/runner?order=' || new.order_id
    from private.user_roles r
    join public.delivery_partner_applications d on d.user_id = r.user_id
    where r.role = 'runner'
      and d.status = 'approved'
      and d.operational_status = 'active'
      and d.is_available = true
      and r.user_id is distinct from v_customer_id
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- Direct runner assignment or reassignment (admin_assign_runner)
  if new.event_type like 'runner_handover.%' then
    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id,
      t.runner_id,
      new.order_id,
      'Runner task assigned',
      'You have been assigned handover stage (' || replace(coalesce(nullif(v_stage, ''), 'delivery'), '_', ' ') || ') for order ' || v_short_id || '.',
      'delivery',
      'order_event',
      true,
      '/app/runner?order=' || new.order_id
    from public.runner_tasks t
    where t.order_id = new.order_id
      and t.stage::text = v_stage
      and t.status <> 'cancelled'
      and t.runner_id is distinct from new.actor_id
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- 6 & 8. Handover verified -> Stage-specific Student + Writer
  if new.event_type = 'handover.verified' then
    if v_stage = 'customer_to_runner' then
      v_title := 'Pickup completed';
      v_body := 'Manual picked up from student by ECHO Runner for order ' || v_short_id || '.';
    elsif v_stage = 'runner_to_writer' then
      v_title := 'Manual delivered to writer';
      v_body := 'Runner handed over the reference manual to the assigned writer for order ' || v_short_id || '.';
    elsif v_stage = 'writer_to_runner' then
      v_title := 'Return pickup completed';
      v_body := 'Completed manual handed over to ECHO Runner for delivery on order ' || v_short_id || '.';
    elsif v_stage = 'runner_to_customer' then
      v_title := 'Delivery completed';
      v_body := 'Completed manual delivered to student for order ' || v_short_id || '.';
    else
      v_title := 'Handover verified';
      v_body := 'Verified handover recorded for order ' || v_short_id || '.';
    end if;

    if v_customer_id is not null then
      insert into public.marketplace_notifications(
        event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
      )
      values (
        new.id, v_customer_id, new.order_id, v_title, v_body, 'delivery', 'order_event', true, '/app/orders?order=' || new.order_id
      )
      on conflict (event_id, user_id) do nothing;
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id, a.writer_id, new.order_id, v_title, v_body, 'delivery', 'order_event', true, '/app/writer?order=' || new.order_id
    from public.order_assignments a
    where a.order_id = new.order_id
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- 7. Manual completed (order.ready_for_collection) -> Student + Runner
  if new.event_type = 'order.ready_for_collection' then
    v_title := 'Manual completed';
    v_body := 'Writer completed manual for order ' || v_short_id || '; ready for return pickup.';

    if v_customer_id is not null then
      insert into public.marketplace_notifications(
        event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
      )
      values (
        new.id, v_customer_id, new.order_id, v_title, v_body, 'delivery', 'order_event', true, '/app/orders?order=' || new.order_id
      )
      on conflict (event_id, user_id) do nothing;
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id, t.runner_id, new.order_id, v_title, v_body, 'delivery', 'order_event', true, '/app/runner?order=' || new.order_id
    from public.runner_tasks t
    where t.order_id = new.order_id
      and t.status <> 'cancelled'
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- 9. Order completed -> Student + Writer + Runner
  if new.event_type = 'order.completed' then
    v_title := 'Order completed';
    v_body := 'All handovers and payments are completed for order ' || v_short_id || '.';

    if v_customer_id is not null then
      insert into public.marketplace_notifications(
        event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
      )
      values (
        new.id, v_customer_id, new.order_id, v_title, v_body, 'orders', 'order_event', true, '/app/orders?order=' || new.order_id
      )
      on conflict (event_id, user_id) do nothing;
    end if;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id, a.writer_id, new.order_id, v_title, v_body, 'orders', 'order_event', true, '/app/writer?order=' || new.order_id
    from public.order_assignments a
    where a.order_id = new.order_id
    on conflict (event_id, user_id) do nothing;

    insert into public.marketplace_notifications(
      event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
    )
    select distinct
      new.id, t.runner_id, new.order_id, v_title, v_body, 'orders', 'order_event', true, '/app/runner?order=' || new.order_id
    from public.runner_tasks t
    where t.order_id = new.order_id and t.status <> 'cancelled'
    on conflict (event_id, user_id) do nothing;

    return new;
  end if;

  -- Other order lifecycle events (quotes, offers, runner claim, cancellations, disputes)
  if new.event_type = 'writer_quote.pending' then
    v_title := 'New writer quote';
    v_body := 'A verified writer submitted a quote' || coalesce(' (' || v_amount_rupees || ')', '') || ' for order ' || v_short_id || '.';
    v_category := 'orders';
    v_essential := true;
  elsif new.event_type = 'writer_offer.offered' then
    v_title := 'New Admin work offer';
    v_body := 'ECHO Admin sent you an assignment offer for order ' || v_short_id || '.';
    v_category := 'orders';
    v_essential := true;
  elsif new.event_type = 'order.quoted' then
    v_title := 'Quote ready for review';
    v_body := 'ECHO Admin prepared a quote for order ' || v_short_id || '. Review and confirm to proceed.';
    v_category := 'orders';
    v_essential := true;
  elsif new.event_type = 'order.quote_confirmed' then
    v_title := 'Quote confirmed';
    v_body := 'Student confirmed the final quote for order ' || v_short_id || '.';
    v_category := 'orders';
  elsif new.event_type = 'runner_job.claimed' then
    v_title := 'Runner assigned';
    v_body := 'A verified runner accepted ' || replace(v_phase, '_', ' ') || ' for order ' || v_short_id || '.';
    v_category := 'delivery';
    v_essential := true;
  elsif new.event_type = 'order.in_progress' then
    v_title := 'Manual writing started';
    v_body := 'Writer started work on order ' || v_short_id || '.';
    v_category := 'orders';
  elsif new.event_type = 'order.out_for_delivery' then
    v_title := 'Out for delivery';
    v_body := 'Order ' || v_short_id || ' is out for delivery to the student.';
    v_category := 'delivery';
    v_essential := true;
  elsif new.event_type = 'order.cancellation_denied' then
    v_title := 'Cancellation request declined';
    v_body := 'Cancellation request for order ' || v_short_id || ' was declined; status restored to '
      || replace(coalesce(nullif(new.event_details->>'restored_status', ''), 'previous status'), '_', ' ') || '.';
    v_category := 'orders';
    v_essential := true;
  elsif new.event_type in ('order.cancellation_requested', 'order.cancelled', 'order.disputed', 'order.dispute_resolved') then
    v_title := replace(initcap(replace(new.event_type, '.', ' ')), '_', ' ');
    v_body := 'Attention required on order ' || v_short_id || ' (' || replace(new.event_type, 'order.', '') || ').';
    v_category := 'orders';
    v_essential := true;
  else
    v_title := replace(initcap(replace(new.event_type, '.', ' ')), '_', ' ');
    v_body := 'Order ' || v_short_id || ' has a new update.';
    v_category := 'orders';
  end if;

  insert into public.marketplace_notifications(
    event_id, user_id, order_id, title, body, category, source_type, is_essential, action_url
  )
  select distinct
    new.id,
    recipients.user_id,
    new.order_id,
    v_title,
    v_body,
    v_category,
    'order_event',
    v_essential,
    recipients.action_url
  from (
    select v_customer_id as user_id, '/app/orders?order=' || new.order_id as action_url
    where new.event_type <> 'writer_offer.offered'
    union all
    select a.writer_id, '/app/writer?order=' || new.order_id
    from public.order_assignments a
    where a.order_id = new.order_id
      and new.event_type not in ('order.quoted', 'order.quote_confirmed', 'writer_quote.pending')
    union all
    select f.writer_id, '/app/writer?order=' || new.order_id
    from public.order_offers f
    where f.order_id = new.order_id
      and f.status = 'offered'
      and f.expires_at > now()
      and (v_offer_id is null or f.id = v_offer_id)
      and new.event_type = 'writer_offer.offered'
    union all
    select t.runner_id, '/app/runner?order=' || new.order_id
    from public.runner_tasks t
    where t.order_id = new.order_id
      and t.status <> 'cancelled'
      and new.event_type in ('runner_job.claimed', 'order.out_for_delivery', 'order.cancelled', 'order.disputed', 'order.dispute_resolved')
    union all
    select r.user_id, '/admin?order=' || new.order_id
    from private.user_roles r
    where r.role = 'admin'
      and new.event_type <> 'writer_offer.offered'
  ) recipients
  where recipients.user_id is not null
    and recipients.user_id is distinct from new.actor_id
  on conflict (event_id, user_id) do nothing;

  return new;
end
$$;
revoke all on function public.create_marketplace_event_notifications() from public, anon, authenticated;

-- 10. Payout status updates -> Relevant Worker ONLY (Zero bank/UTR/UPI details leaked)
create or replace function public.notify_worker_payout_processed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount text;
  v_route text;
  v_title text;
  v_body text;
begin
  if new.status not in ('paid', 'failed', 'rejected') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  v_amount := 'INR ' || trim(to_char(new.amount::numeric, 'FM999999990.00'));
  v_route := case when new.worker_role = 'writer' then '/app/writer' else '/app/runner' end;

  if new.status = 'paid' then
    v_title := 'Payout processed';
    v_body := 'Your ' || new.worker_role || ' payout of ' || v_amount || ' for cycle ' || new.cycle_monday || ' has been marked paid.';
  elsif new.status = 'failed' then
    v_title := 'Payout transfer failed';
    v_body := 'Your ' || new.worker_role || ' payout of ' || v_amount || ' for cycle ' || new.cycle_monday || ' failed and your earnings were returned to available balance.';
  else
    v_title := 'Payout request rejected';
    v_body := 'Your ' || new.worker_role || ' payout of ' || v_amount || ' for cycle ' || new.cycle_monday || ' was rejected and your earnings remain available.';
  end if;

  insert into public.marketplace_notifications (
    user_id,
    payout_id,
    payout_status,
    title,
    body,
    category,
    source_type,
    is_essential,
    action_url,
    metadata
  )
  values (
    new.worker_id,
    new.id,
    new.status,
    v_title,
    v_body,
    'payments',
    'worker_payout',
    true,
    v_route,
    jsonb_build_object('worker_role', new.worker_role, 'cycle_monday', new.cycle_monday, 'payout_status', new.status)
  )
  on conflict (payout_id, user_id, payout_status) do nothing;

  return new;
end
$$;
revoke all on function public.notify_worker_payout_processed() from public, anon, authenticated;

drop trigger if exists worker_payout_paid_notification on public.worker_payouts;
drop trigger if exists worker_payout_status_notification on public.worker_payouts;
create trigger worker_payout_status_notification
  after insert or update of status on public.worker_payouts
  for each row execute function public.notify_worker_payout_processed();

-- 11. Application review & resubmission notifications (state transition FIRST, zero KYC leakage)
create or replace function public.admin_review_delivery_application(
  p_application_id uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.delivery_partner_applications%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
  v_event_id uuid;
  v_title text;
  v_body text;
  v_action text;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_decision not in ('approved', 'rejected', 'changes_requested') then
    raise exception 'Invalid application decision';
  end if;
  if p_decision in ('rejected', 'changes_requested') and v_reason is null then
    raise exception 'A reason is required for this decision';
  end if;

  select * into v_app
  from public.delivery_partner_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Runner application not found';
  end if;
  if v_app.status not in ('submitted', 'pending_review', 'pending_verification', 'changes_requested') then
    raise exception 'Runner application is not awaiting review';
  end if;

  -- Perform status & role transitions BEFORE emitting audit/notification records
  update public.delivery_partner_applications
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      operational_status = case when p_decision = 'approved' then 'active' else 'pending' end,
      is_available = case when p_decision = 'approved' then true else false end,
      updated_at = now()
  where id = v_app.id;

  if p_decision = 'approved' then
    insert into private.user_roles(user_id, role)
    values (v_app.user_id, 'runner'::public.app_role)
    on conflict do nothing;
  else
    delete from private.user_roles
    where user_id = v_app.user_id and role = 'runner'::public.app_role;
  end if;

  insert into public.application_review_events(
    application_id, user_id, admin_id, previous_status, new_status, reason
  )
  values (
    v_app.id, v_app.user_id, auth.uid(), v_app.status, p_decision, v_reason
  )
  returning id into v_event_id;

  if p_decision = 'approved' then
    v_title := 'Runner application approved';
    v_body := 'Congratulations! Your ECHO SCRIBE Runner application has been approved. Your account is now active.'
      || case when v_reason is not null then ' Note: ' || v_reason else '' end;
    v_action := '/app/runner';
  elsif p_decision = 'rejected' then
    v_title := 'Runner application update';
    v_body := 'Your ECHO SCRIBE Runner application was not approved.'
      || case when v_reason is not null then ' Reason: ' || v_reason else '' end;
    v_action := '/app/runner';
  else
    v_title := 'Changes requested for runner application';
    v_body := 'ECHO Admin requested updates to your Runner application.'
      || case when v_reason is not null then ' Note: ' || v_reason else '' end;
    v_action := '/app/application/' || v_app.id;
  end if;

  insert into public.marketplace_notifications (
    user_id,
    title,
    body,
    category,
    source_type,
    is_essential,
    action_url,
    application_review_event_id,
    metadata
  )
  values (
    v_app.user_id,
    v_title,
    v_body,
    'applications',
    'system',
    true,
    v_action,
    v_event_id,
    jsonb_build_object('application_kind', 'runner', 'decision', p_decision)
  )
  on conflict (application_review_event_id, user_id) do nothing;
end
$$;
revoke all on function public.admin_review_delivery_application(uuid, text, text) from public, anon;
grant execute on function public.admin_review_delivery_application(uuid, text, text) to authenticated;

create or replace function public.runner_resubmit_application(
  p_application_id uuid,
  p_full_name text,
  p_phone text,
  p_college_name text,
  p_college_id text,
  p_has_own_delivery text,
  p_wants_echo_network text,
  p_partner_type text,
  p_coverage_areas text,
  p_can_visit_campus boolean,
  p_document_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.delivery_partner_applications%rowtype;
  v_event_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if nullif(btrim(p_full_name), '') is null or nullif(btrim(p_phone), '') is null
     or length(btrim(p_phone)) < 8 or length(btrim(p_phone)) > 20
     or nullif(btrim(p_college_name), '') is null or nullif(btrim(p_coverage_areas), '') is null then
    raise exception 'Name, valid phone, college and service areas are required';
  end if;
  if p_has_own_delivery not in ('Yes', 'No')
     or p_wants_echo_network not in ('Yes', 'No')
     or p_partner_type not in ('Independent', 'ECHO-appointed') then
    raise exception 'Choose valid delivery network and partner options';
  end if;
  if nullif(btrim(p_document_path), '') is not null
     and split_part(btrim(p_document_path), '/', 1) <> auth.uid()::text then
    raise exception 'Invalid verification document reference';
  end if;

  select * into v_app
  from public.delivery_partner_applications
  where id = p_application_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Runner application not found';
  end if;
  if v_app.status <> 'changes_requested' then
    raise exception 'Only applications with requested changes can be resubmitted';
  end if;

  update public.delivery_partner_applications
  set full_name = btrim(p_full_name),
      phone = btrim(p_phone),
      college_name = btrim(p_college_name),
      college_id = nullif(btrim(p_college_id), ''),
      has_own_delivery = p_has_own_delivery,
      wants_echo_network = p_wants_echo_network,
      partner_type = p_partner_type,
      coverage_areas = btrim(p_coverage_areas),
      can_visit_campus = coalesce(p_can_visit_campus, false),
      document_path = coalesce(nullif(btrim(p_document_path), ''), document_path),
      status = 'pending_review',
      reviewed_by = null,
      reviewed_at = null,
      operational_status = 'pending',
      is_available = false,
      updated_at = now()
  where id = v_app.id;

  insert into public.application_review_events(
    application_id, user_id, admin_id, previous_status, new_status, reason
  )
  values (
    v_app.id, v_app.user_id, null, v_app.status, 'pending_review', null
  )
  returning id into v_event_id;

  -- Notify Admins (not the applicant) about the resubmitted application, with zero private KYC data
  insert into public.marketplace_notifications (
    user_id,
    title,
    body,
    category,
    source_type,
    is_essential,
    action_url,
    application_review_event_id,
    metadata
  )
  select distinct
    r.user_id,
    'Runner application resubmitted',
    'A runner resubmitted application ' || left(v_app.id::text, 8) || ' for Admin review.',
    'applications',
    'system',
    true,
    '/admin/runner-applications/' || v_app.id,
    v_event_id,
    jsonb_build_object('application_kind', 'runner', 'decision', 'pending_review')
  from private.user_roles r
  where r.role = 'admin'
    and r.user_id is distinct from v_app.user_id
  on conflict (application_review_event_id, user_id) do nothing;

  return v_app.id;
end
$$;
revoke all on function public.runner_resubmit_application(uuid, text, text, text, text, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.runner_resubmit_application(uuid, text, text, text, text, text, text, text, text, boolean, text) to authenticated;

create or replace function public.admin_review_writer_application(
  p_application_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.writer_applications%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
  v_new_status text := case when p_approve then 'approved' else 'rejected' end;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if not p_approve and v_reason is null then
    raise exception 'Provide a reason before rejecting a writer application';
  end if;

  select * into v_app
  from public.writer_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Writer application not found';
  end if;

  -- Perform status & role transitions BEFORE emitting audit/notification records
  update public.writer_applications
  set status = v_new_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_reason = v_reason,
      updated_at = now()
  where id = v_app.id;

  if p_approve then
    insert into private.user_roles(user_id, role)
    values (v_app.user_id, 'writer'::public.app_role)
    on conflict do nothing;
  else
    delete from private.user_roles
    where user_id = v_app.user_id and role = 'writer'::public.app_role;
  end if;

  insert into public.financial_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    case when p_approve then 'writer_application_approved' else 'writer_application_rejected' end,
    'writer_application',
    v_app.id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'previous_status', v_app.status,
      'new_status', v_new_status,
      'reason', v_reason
    ))
  );

  if v_app.status is distinct from v_new_status then
    insert into public.marketplace_notifications (
      user_id,
      title,
      body,
      category,
      source_type,
      is_essential,
      action_url,
      metadata
    )
    values (
      v_app.user_id,
      case when p_approve then 'Writer application approved' else 'Writer application update' end,
      case
        when p_approve then
          'Your ECHO SCRIBE Writer application has been approved. You can now review eligible requests and submit quotes.'
          || case when v_reason is not null then ' Note: ' || v_reason else '' end
        else
          'Your ECHO SCRIBE Writer application was not approved.'
          || case when v_reason is not null then ' Reason: ' || v_reason else '' end
      end,
      'applications',
      'system',
      true,
      case when p_approve then '/app/writer' else '/app/profile' end,
      jsonb_build_object('application_kind', 'writer', 'decision', v_new_status)
    );
  end if;
end
$$;
revoke all on function public.admin_review_writer_application(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_writer_application(uuid, boolean, text) to authenticated;

-- 12. Account deletion lifecycle: deactivate push tokens on request & completion
create or replace function private.deactivate_tokens_on_account_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('requested', 'completed') then
    update public.user_push_tokens
    set is_active = false,
        invalidated_at = now(),
        invalid_reason = case
          when new.status = 'completed' then 'account_deleted'
          else 'account_deletion_requested'
        end,
        updated_at = now()
    where user_id = new.user_id
      and is_active = true;
  end if;
  return new;
end
$$;
revoke all on function private.deactivate_tokens_on_account_deletion() from public, anon, authenticated;

drop trigger if exists account_deletion_deactivate_push_tokens on public.account_deletion_requests;
create trigger account_deletion_deactivate_push_tokens
  after insert or update of status on public.account_deletion_requests
  for each row execute function private.deactivate_tokens_on_account_deletion();

create or replace function public.request_account_deletion(p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req_id uuid;
  v_active_orders integer := 0;
  v_active_tasks integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select count(*) into v_active_orders
  from public.orders o
  left join public.order_assignments a on a.order_id = o.id
  where (o.customer_id = v_uid or a.writer_id = v_uid)
    and o.status not in ('completed', 'cancelled', 'expired');

  if v_active_orders > 0 then
    raise exception 'Complete or cancel active orders before requesting account deletion';
  end if;

  select count(*) into v_active_tasks
  from public.runner_tasks t
  where t.runner_id = v_uid
    and t.status not in ('completed', 'cancelled');

  if v_active_tasks > 0 then
    raise exception 'Complete active runner tasks before requesting account deletion';
  end if;

  update public.delivery_partner_applications
  set is_available = false,
      operational_status = case when operational_status = 'active' then 'inactive' else operational_status end,
      updated_at = now()
  where user_id = v_uid;

  update public.writer_applications
  set availability = 'unavailable',
      updated_at = now()
  where user_id = v_uid;

  update public.user_push_tokens
  set is_active = false,
      invalidated_at = now(),
      invalid_reason = 'account_deletion_requested',
      updated_at = now()
  where user_id = v_uid
    and is_active = true;

  insert into public.account_deletion_requests(user_id, reason, status, requested_at)
  values (v_uid, nullif(btrim(coalesce(p_reason, '')), ''), 'requested', now())
  on conflict (user_id) do update
    set reason = coalesce(excluded.reason, public.account_deletion_requests.reason),
        status = 'requested',
        requested_at = now()
  returning id into v_req_id;

  insert into public.financial_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (v_uid, 'account_deletion_requested', 'user', v_uid::text, jsonb_build_object('reason', nullif(btrim(coalesce(p_reason, '')), '')));

  return v_req_id;
end
$$;
revoke all on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

-- ============================================================================
-- 7. IN-APP NOTIFICATION CENTRE RPCS (PAGINATION + MARK READ + MARK ALL READ)
-- ============================================================================

create or replace function public.my_marketplace_notifications()
returns table(
  notification_id uuid,
  order_id uuid,
  title text,
  body text,
  created_at timestamptz,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.order_id, n.title, n.body, n.created_at, n.read_at
  from public.marketplace_notifications n
  where n.user_id = auth.uid()
  union all
  select
    e.id,
    null::uuid,
    case e.new_status
      when 'approved' then 'Runner application approved'
      when 'rejected' then 'Runner application update'
      when 'pending_review' then 'Runner application resubmitted'
      else 'Changes requested for runner application'
    end,
    case
      when e.new_status = 'approved' then
        'Congratulations! Your ECHO SCRIBE Runner application has been approved. Your account is now active.'
        || case when e.reason is not null then ' Note: ' || e.reason else '' end
      when e.reason is not null then e.reason
      when e.new_status = 'pending_review' then 'Your updated application is back under Admin review.'
      else 'Your application status is now ' || replace(e.new_status, '_', ' ') || '.'
    end,
    e.created_at,
    e.read_at
  from public.application_review_events e
  where e.user_id = auth.uid()
    and e.new_status in ('approved', 'rejected', 'changes_requested', 'pending_review')
    and not exists (
      select 1 from public.marketplace_notifications mn
      where mn.application_review_event_id = e.id
        and mn.user_id = e.user_id
    )
  order by created_at desc
  limit 50
$$;
revoke all on function public.my_marketplace_notifications() from public, anon;
grant execute on function public.my_marketplace_notifications() to authenticated;

create or replace function public.my_marketplace_notifications_page(
  p_limit integer default 20,
  p_offset integer default 0,
  p_unread_only boolean default false
)
returns table (
  notification_id uuid,
  order_id uuid,
  title text,
  body text,
  category text,
  source_type text,
  action_url text,
  is_essential boolean,
  created_at timestamptz,
  read_at timestamptz,
  unread_count bigint,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with combined as (
    select
      n.id as notification_id,
      n.order_id,
      n.title,
      n.body,
      n.category,
      n.source_type,
      coalesce(n.action_url, case when n.order_id is not null then '/app/orders?order=' || n.order_id else '/app' end) as action_url,
      n.is_essential,
      n.created_at,
      n.read_at
    from public.marketplace_notifications n
    where n.user_id = auth.uid()
    union all
    select
      e.id as notification_id,
      null::uuid as order_id,
      case e.new_status
        when 'approved' then 'Runner application approved'
        when 'rejected' then 'Runner application update'
        when 'pending_review' then 'Runner application resubmitted'
        else 'Changes requested for runner application'
      end as title,
      case
        when e.new_status = 'approved' then
          'Congratulations! Your ECHO SCRIBE Runner application has been approved. Your account is now active.'
          || case when e.reason is not null then ' Note: ' || e.reason else '' end
        when e.reason is not null then e.reason
        when e.new_status = 'pending_review' then 'Your updated application is back under Admin review.'
        else 'Your application status is now ' || replace(e.new_status, '_', ' ') || '.'
      end as body,
      'applications'::text as category,
      'system'::text as source_type,
      case when e.new_status = 'changes_requested' then '/app/application/' || e.application_id else '/app/runner' end as action_url,
      true as is_essential,
      e.created_at,
      e.read_at
    from public.application_review_events e
    where e.user_id = auth.uid()
      and e.new_status in ('approved', 'rejected', 'changes_requested', 'pending_review')
      and not exists (
        select 1 from public.marketplace_notifications mn
        where mn.application_review_event_id = e.id
          and mn.user_id = e.user_id
      )
  ),
  counts as (
    select
      count(*) filter (where read_at is null) as unread_total,
      count(*) filter (where not coalesce(p_unread_only, false) or read_at is null) as filtered_total
    from combined
  )
  select
    c.notification_id,
    c.order_id,
    c.title,
    c.body,
    c.category,
    c.source_type,
    c.action_url,
    c.is_essential,
    c.created_at,
    c.read_at,
    counts.unread_total,
    counts.filtered_total
  from combined c
  cross join counts
  where not coalesce(p_unread_only, false) or c.read_at is null
  order by c.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 100))
  offset greatest(0, coalesce(p_offset, 0))
$$;
revoke all on function public.my_marketplace_notifications_page(integer, integer, boolean) from public, anon;
grant execute on function public.my_marketplace_notifications_page(integer, integer, boolean) to authenticated;

create or replace function public.mark_marketplace_notification_read(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated boolean := false;
  v_review_event_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.marketplace_notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id and user_id = auth.uid()
  returning application_review_event_id into v_review_event_id;
  if found then
    v_updated := true;
    if v_review_event_id is not null then
      update public.application_review_events
      set read_at = coalesce(read_at, now())
      where id = v_review_event_id and user_id = auth.uid();
    end if;
  end if;

  update public.application_review_events
  set read_at = coalesce(read_at, now())
  where id = p_notification_id and user_id = auth.uid();
  if found then
    v_updated := true;
    update public.marketplace_notifications
    set read_at = coalesce(read_at, now())
    where application_review_event_id = p_notification_id and user_id = auth.uid();
  end if;

  return v_updated;
end
$$;
revoke all on function public.mark_marketplace_notification_read(uuid) from public, anon;
grant execute on function public.mark_marketplace_notification_read(uuid) to authenticated;

create or replace function public.mark_all_marketplace_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count_main integer := 0;
  v_count_reviews integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.marketplace_notifications
  set read_at = now()
  where user_id = auth.uid() and read_at is null;
  get diagnostics v_count_main = row_count;

  update public.application_review_events
  set read_at = now()
  where user_id = auth.uid() and read_at is null;
  get diagnostics v_count_reviews = row_count;

  return v_count_main + v_count_reviews;
end
$$;
revoke all on function public.mark_all_marketplace_notifications_read() from public, anon;
grant execute on function public.mark_all_marketplace_notifications_read() to authenticated;

-- Server-only audience resolver for admin-broadcast Edge Function
create or replace function public.resolve_broadcast_audience(
  p_audience_type text,
  p_audience_filter jsonb default '{}'::jsonb
)
returns table (
  user_id uuid,
  email text,
  full_name text,
  roles text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_filter_role text := nullif(lower(btrim(coalesce(p_audience_filter->>'role', ''))), '');
  v_filter_course text := nullif(lower(btrim(coalesce(p_audience_filter->>'course', ''))), '');
  v_filter_city text := nullif(lower(btrim(coalesce(p_audience_filter->>'city', ''))), '');
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  if p_audience_type not in (
    'all_users',
    'students',
    'writers',
    'runners',
    'admins',
    'approved_writers',
    'approved_runners',
    'custom_filter'
  ) then
    raise exception 'Unsupported broadcast audience type';
  end if;

  if v_filter_role is not null and v_filter_role not in ('student', 'customer', 'writer', 'runner', 'admin') then
    raise exception 'Unsupported role filter';
  end if;
  if length(coalesce(v_filter_course, '')) > 60 or length(coalesce(v_filter_city, '')) > 60 then
    raise exception 'Custom filter value exceeds 60 characters';
  end if;
  if coalesce(v_filter_course, '') ~ '[%_\\[:cntrl:]]'
     or coalesce(v_filter_city, '') ~ '[%_\\[:cntrl:]]' then
    raise exception 'Custom filter contains disallowed wildcard or control characters';
  end if;

  return query
  with user_base as (
    select
      u.id as uid,
      u.email::text as user_email,
      coalesce(p.full_name, '')::text as display_name,
      coalesce(
        (select array_agg(distinct r.role::text) from private.user_roles r where r.user_id = u.id),
        array[]::text[]
      ) as role_list,
      coalesce(apd.student_course, '') as student_course,
      coalesce(apd.city, '') as user_city,
      exists (
        select 1 from public.writer_applications wa
        where wa.user_id = u.id and wa.status = 'approved'
      ) as is_approved_writer,
      exists (
        select 1 from public.delivery_partner_applications dpa
        where dpa.user_id = u.id and dpa.status = 'approved' and dpa.operational_status = 'active'
      ) as is_approved_runner
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.account_profile_details apd on apd.user_id = u.id
    where u.deleted_at is null
      and not exists (
        select 1 from public.account_deletion_requests adr
        where adr.user_id = u.id and adr.status = 'completed'
      )
  )
  select
    ub.uid,
    ub.user_email,
    ub.display_name,
    ub.role_list
  from user_base ub
  where
    case p_audience_type
      when 'all_users' then true
      when 'students' then (
        'customer' = any(ub.role_list)
        or (not ('admin' = any(ub.role_list)) and not ('writer' = any(ub.role_list)) and not ('runner' = any(ub.role_list)))
      )
      when 'writers' then 'writer' = any(ub.role_list)
      when 'runners' then 'runner' = any(ub.role_list)
      when 'admins' then 'admin' = any(ub.role_list)
      when 'approved_writers' then ('writer' = any(ub.role_list) and ub.is_approved_writer)
      when 'approved_runners' then ('runner' = any(ub.role_list) and ub.is_approved_runner)
      when 'custom_filter' then (
        (
          v_filter_role is null
          or v_filter_role = any(ub.role_list)
          or (v_filter_role = 'student' and not ('admin' = any(ub.role_list)) and not ('writer' = any(ub.role_list)) and not ('runner' = any(ub.role_list)))
        )
        and (v_filter_course is null or strpos(lower(ub.student_course), v_filter_course) > 0)
        and (v_filter_city is null or strpos(lower(ub.user_city), v_filter_city) > 0)
      )
      else false
    end;
end
$$;
revoke all on function public.resolve_broadcast_audience(text, jsonb) from public, anon, authenticated;
grant execute on function public.resolve_broadcast_audience(text, jsonb) to service_role;
