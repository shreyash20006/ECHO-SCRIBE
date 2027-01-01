-- ECHO SCRIBE — Unified Admin Control Centre Analytics RPC Migration
-- Provides real-time, zero-leakage, security-definer platform analytics for Admin Control Centre.

create or replace function public.admin_platform_analytics(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz;
  v_prev_cutoff timestamptz;

  v_total_users integer;
  v_prev_users integer;
  v_user_growth numeric := 0;

  v_active_orders integer;
  v_prev_active integer;
  v_active_growth numeric := 0;

  v_revenue_paise bigint := 0;
  v_prev_revenue_paise bigint := 0;
  v_revenue_growth numeric := 0;

  v_completed_orders integer;
  v_prev_completed integer;
  v_completed_growth numeric := 0;

  v_approved_writers integer;
  v_active_writers integer;
  v_approved_runners integer;
  v_active_runners integer;
  v_pending_applications integer;
  v_rejected_applications integer;

  v_captured_payments_paise bigint := 0;
  v_failed_payments_count integer := 0;
  v_refunded_amount_paise bigint := 0;
  v_cod_collections_paise bigint := 0;
  v_pending_payouts_paise bigint := 0;

  v_pending_notifications integer := 0;
  v_failed_notifications integer := 0;
  v_last_reconciliation_at timestamptz;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  v_cutoff := now() - (p_days || ' days')::interval;
  v_prev_cutoff := now() - ((p_days * 2) || ' days')::interval;

  -- 1. TOTAL USERS & GROWTH
  select count(*) into v_total_users from public.profiles;
  select count(*) into v_prev_users from public.profiles where created_at < v_cutoff;
  if v_prev_users > 0 then
    v_user_growth := round(((v_total_users - v_prev_users)::numeric / v_prev_users::numeric) * 100, 1);
  else
    v_user_growth := 100.0;
  end if;

  -- 2. ACTIVE ORDERS & GROWTH
  select count(*) into v_active_orders
  from public.orders
  where status not in ('completed', 'cancelled', 'expired');

  select count(*) into v_prev_active
  from public.orders
  where status not in ('completed', 'cancelled', 'expired') and created_at < v_cutoff;

  if v_prev_active > 0 then
    v_active_growth := round(((v_active_orders - v_prev_active)::numeric / v_prev_active::numeric) * 100, 1);
  else
    v_active_growth := 0.0;
  end if;

  -- 3. REVENUE COLLECTED (Captured payments + COD Collections)
  select coalesce(sum(amount_paise), 0) into v_revenue_paise
  from (
    select amount_paise from public.payments where status = 'captured'
    union all
    select amount_paise from public.cod_collections
  ) t;

  select coalesce(sum(amount_paise), 0) into v_prev_revenue_paise
  from (
    select amount_paise from public.payments where status = 'captured' and created_at < v_cutoff
    union all
    select amount_paise from public.cod_collections where collected_at < v_cutoff
  ) t;

  if v_prev_revenue_paise > 0 then
    v_revenue_growth := round(((v_revenue_paise - v_prev_revenue_paise)::numeric / v_prev_revenue_paise::numeric) * 100, 1);
  else
    v_revenue_growth := 100.0;
  end if;

  -- 4. COMPLETED ORDERS & GROWTH
  select count(*) into v_completed_orders from public.orders where status = 'completed';
  select count(*) into v_prev_completed from public.orders where status = 'completed' and created_at < v_cutoff;
  if v_prev_completed > 0 then
    v_completed_growth := round(((v_completed_orders - v_prev_completed)::numeric / v_prev_completed::numeric) * 100, 1);
  else
    v_completed_growth := 0.0;
  end if;

  -- 5. WORKER MANAGEMENT & APPLICATIONS
  select count(*) into v_approved_writers from public.writer_applications where status = 'approved';
  select count(*) into v_approved_runners from public.delivery_partner_applications where status = 'approved';
  select count(*) into v_active_runners from public.delivery_partner_applications where status = 'approved' and operational_status = 'active';

  select count(*) into v_pending_applications
  from (
    select id from public.writer_applications where status in ('pending_verification', 'pending_review')
    union all
    select id from public.delivery_partner_applications where status in ('pending_verification', 'pending_review', 'resubmitted')
  ) t;

  select count(*) into v_rejected_applications
  from (
    select id from public.writer_applications where status = 'rejected'
    union all
    select id from public.delivery_partner_applications where status = 'rejected'
  ) t;

  -- 6. FINANCE CONTROL BREAKDOWN
  select coalesce(sum(amount_paise), 0) into v_captured_payments_paise from public.payments where status = 'captured';
  select count(*) into v_failed_payments_count from public.payments where status = 'failed';
  select coalesce(sum(amount_paise), 0) into v_refunded_amount_paise from public.payments where status = 'refunded';
  select coalesce(sum(amount_paise), 0) into v_cod_collections_paise from public.cod_collections;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'worker_earnings') then
    select coalesce(sum(round(net_amount * 100)), 0) into v_pending_payouts_paise
    from public.worker_earnings
    where payout_id is null;
  end if;

  -- 7. PLATFORM HEALTH
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notification_push_outbox') then
    select count(*) into v_pending_notifications from public.notification_push_outbox where status = 'pending';
    select count(*) into v_failed_notifications from public.notification_push_outbox where status = 'failed';
  elsif exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notification_outbox') then
    select count(*) into v_pending_notifications from public.notification_outbox where status = 'pending';
    select count(*) into v_failed_notifications from public.notification_outbox where status = 'failed';
  end if;

  select max(captured_at) into v_last_reconciliation_at from public.payments where status = 'captured';

  return jsonb_build_object(
    'period_days', p_days,
    'total_users', v_total_users,
    'user_growth_pct', v_user_growth,
    'active_orders', v_active_orders,
    'active_growth_pct', v_active_growth,
    'revenue_collected_paise', v_revenue_paise,
    'revenue_growth_pct', v_revenue_growth,
    'completed_orders', v_completed_orders,
    'completed_growth_pct', v_completed_growth,
    'approved_writers', v_approved_writers,
    'approved_runners', v_approved_runners,
    'active_runners', v_active_runners,
    'pending_applications', v_pending_applications,
    'rejected_applications', v_rejected_applications,
    'captured_payments_paise', v_captured_payments_paise,
    'failed_payments_count', v_failed_payments_count,
    'refunded_amount_paise', v_refunded_amount_paise,
    'cod_collections_paise', v_cod_collections_paise,
    'pending_payouts_paise', v_pending_payouts_paise,
    'pending_notifications', v_pending_notifications,
    'failed_notifications', v_failed_notifications,
    'last_reconciliation_at', v_last_reconciliation_at
  );
end
$$;

revoke all on function public.admin_platform_analytics(integer) from public, anon;
grant execute on function public.admin_platform_analytics(integer) to authenticated;
