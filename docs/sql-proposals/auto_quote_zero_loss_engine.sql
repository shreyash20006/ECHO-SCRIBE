-- ECHO SCRIBE — Zero-Loss Auto-Quote & Writer Quota Engine (STAGING PROPOSAL)
-- DO NOT run automatically on production. Review settings & execute manually in Supabase SQL Editor.
--
-- Goals:
--   1. Zero manual Admin quoting: every new manual order gets an instant zero-loss quote automatically.
--   2. Zero loss guarantee: blocks ₹1 / ₹4 loss quotes; guarantees (commission - Cashfree fee) >= min_net_profit_paise.
--   3. Automatic writer quota enforcement: respects weekly_page_capacity AND max_active_orders_per_writer.
--   4. Explicit GRANTs & private.is_admin() checks (safe with stripped service_role defaults).

alter table public.marketplace_finance_settings
  add column if not exists auto_quote_enabled boolean not null default true,
  add column if not exists base_rate_per_page_paise integer not null default 500 check (base_rate_per_page_paise >= 50),
  add column if not exists min_order_subtotal_paise integer not null default 12000 check (min_order_subtotal_paise >= 0),
  add column if not exists pg_fee_bps integer not null default 250 check (pg_fee_bps >= 0 and pg_fee_bps <= 1500),
  add column if not exists min_net_profit_paise integer not null default 1500 check (min_net_profit_paise >= 0),
  add column if not exists urgent_hours_threshold integer not null default 48 check (urgent_hours_threshold >= 1 and urgent_hours_threshold <= 720),
  add column if not exists urgent_multiplier_bps integer not null default 12500 check (urgent_multiplier_bps >= 10000 and urgent_multiplier_bps <= 30000),
  add column if not exists max_active_orders_per_writer integer not null default 3 check (max_active_orders_per_writer >= 1 and max_active_orders_per_writer <= 50),
  add column if not exists quote_expiry_hours integer not null default 48 check (quote_expiry_hours >= 1 and quote_expiry_hours <= 336);

-- Ensure Admin-only policy uses private.is_admin() helper cleanly
drop policy if exists marketplace_finance_settings_admin_only on public.marketplace_finance_settings;
create policy marketplace_finance_settings_admin_only on public.marketplace_finance_settings
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

grant select, update on public.marketplace_finance_settings to authenticated, service_role;

-- 1) Compute minimum zero-loss service subtotal (paise)
create or replace function public.min_zero_loss_subtotal_paise()
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_s public.marketplace_finance_settings%rowtype;
  v_spread bigint;
  v_floor bigint;
  v_comm bigint;
  v_pg bigint;
  i integer;
begin
  select * into v_s from public.marketplace_finance_settings where id = true;
  if not found then
    return 12500; -- safe ₹125 fallback
  end if;

  if v_s.platform_commission_bps <= v_s.pg_fee_bps then
    raise exception 'Invalid commercial settings: commission bps must exceed pg_fee_bps';
  end if;

  v_spread := v_s.platform_commission_bps - v_s.pg_fee_bps;
  v_floor := ceil((v_s.min_net_profit_paise::numeric * 10000 + v_s.runner_fee_paise::numeric * v_s.pg_fee_bps) / v_spread)::bigint;
  v_floor := greatest(v_s.min_order_subtotal_paise::bigint, v_floor);
  v_floor := (ceil(v_floor::numeric / 100) * 100)::bigint;

  for i in 1..20 loop
    v_comm := ((v_floor * v_s.platform_commission_bps + 5000) / 10000)::bigint;
    v_pg := ceil(((v_floor + v_s.runner_fee_paise)::numeric * v_s.pg_fee_bps) / 10000)::bigint;
    exit when (v_comm - v_pg >= v_s.min_net_profit_paise and v_floor - v_comm > 0);
    v_floor := v_floor + 100;
  end loop;

  return v_floor;
end
$function$;

revoke all on function public.min_zero_loss_subtotal_paise() from public, anon;
grant execute on function public.min_zero_loss_subtotal_paise() to authenticated, service_role;

-- 2) Pure zero-loss quote breakdown for any page count & deadline
create or replace function public.compute_zero_loss_quote(
  p_page_count integer,
  p_deadline_at timestamptz
)
returns table (
  subtotal_paise bigint,
  commission_paise bigint,
  commission_bps integer,
  runner_fee_paise bigint,
  writer_earning_paise bigint,
  total_amount_paise bigint,
  cashfree_fee_paise bigint,
  net_profit_paise bigint,
  advance_percent integer,
  is_urgent boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_s public.marketplace_finance_settings%rowtype;
  v_pages integer := greatest(1, coalesce(p_page_count, 1));
  v_urgent boolean := false;
  v_mult integer := 10000;
  v_raw bigint;
  v_min bigint;
  v_sub bigint;
  v_comm bigint;
  v_pg bigint;
  v_total bigint;
begin
  select * into v_s from public.marketplace_finance_settings where id = true;
  if not found then raise exception 'Marketplace finance settings missing'; end if;

  v_urgent := p_deadline_at is not null
    and p_deadline_at > now()
    and p_deadline_at <= now() + make_interval(hours => v_s.urgent_hours_threshold);
  if v_urgent then v_mult := v_s.urgent_multiplier_bps; end if;

  v_raw := (ceil((v_pages::numeric * v_s.base_rate_per_page_paise * v_mult) / 1000000) * 100)::bigint;
  v_min := public.min_zero_loss_subtotal_paise();
  v_sub := greatest(v_raw, v_min);
  v_total := v_sub + v_s.runner_fee_paise;
  v_comm := ((v_sub * v_s.platform_commission_bps + 5000) / 10000)::bigint;
  v_pg := ceil((v_total::numeric * v_s.pg_fee_bps) / 10000)::bigint;

  return query select
    v_sub::bigint,
    v_comm::bigint,
    v_s.platform_commission_bps::integer,
    v_s.runner_fee_paise::bigint,
    (v_sub - v_comm)::bigint,
    v_total::bigint,
    v_pg::bigint,
    (v_comm - v_pg)::bigint,
    v_s.advance_percent::integer,
    v_urgent::boolean;
end
$function$;

revoke all on function public.compute_zero_loss_quote(integer, timestamptz) from public, anon;
grant execute on function public.compute_zero_loss_quote(integer, timestamptz) to authenticated, service_role;

-- 3) Automatic writer quota check (weekly pages + max concurrent orders)
create or replace function public.writer_within_quota(
  p_writer_id uuid,
  p_new_pages integer
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_capacity integer := 0;
  v_max_active integer := 3;
  v_active_count integer := 0;
  v_week_pages integer := 0;
begin
  select a.weekly_page_capacity into v_capacity
  from public.writer_applications a
  where a.user_id = p_writer_id and a.status = 'approved' and a.availability <> 'unavailable'
  limit 1;

  if coalesce(v_capacity, 0) <= 0 then
    return false;
  end if;

  select coalesce(max_active_orders_per_writer, 3) into v_max_active
  from public.marketplace_finance_settings where id = true;

  select count(*)::int, coalesce(sum(o.page_count), 0)::int
  into v_active_count, v_week_pages
  from public.order_assignments oa
  join public.orders o on o.id = oa.order_id
  where oa.writer_id = p_writer_id
    and o.status in ('assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery');

  return v_active_count < v_max_active
    and (v_week_pages + greatest(1, coalesce(p_new_pages, 1))) <= v_capacity;
end
$function$;

revoke all on function public.writer_within_quota(uuid, integer) from public, anon;
grant execute on function public.writer_within_quota(uuid, integer) to authenticated, service_role;

-- 4) Hardened writer_submit_quote: blocks loss quotes below min_zero_loss_subtotal_paise() AND enforces quota
create or replace function public.writer_submit_quote(
  p_order_id uuid,
  p_quote_rupees numeric,
  p_expected_completion_hours integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_quote_id uuid;
  v_order public.orders%rowtype;
  v_min_paise bigint;
  v_quote_paise bigint;
  v_expiry_hours integer := 48;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_quote_rupees is null or p_quote_rupees <= 0 or p_quote_rupees > 1000000 then
    raise exception 'Enter a valid quote';
  end if;
  if p_expected_completion_hours is null or p_expected_completion_hours < 1 or p_expected_completion_hours > 720 then
    raise exception 'Enter an expected completion time from 1 to 720 hours';
  end if;

  v_min_paise := public.min_zero_loss_subtotal_paise();
  v_quote_paise := round(p_quote_rupees * 100)::bigint;
  if v_quote_paise < v_min_paise then
    raise exception 'Quote must be at least ₹% to prevent loss after fees and minimum margin.', ceil(v_min_paise::numeric / 100);
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status not in ('submitted', 'quoted') then
    raise exception 'This request is no longer accepting quotes';
  end if;

  if not public.writer_within_quota(auth.uid(), v_order.page_count) then
    raise exception 'Your weekly page capacity or active order quota is full.';
  end if;

  select coalesce(quote_expiry_hours, 48) into v_expiry_hours
  from public.marketplace_finance_settings where id = true;

  insert into public.writer_quotes(order_id, writer_id, quote_paise, expected_completion_hours, status, expires_at, updated_at)
  values (p_order_id, auth.uid(), v_quote_paise, p_expected_completion_hours, 'pending', now() + make_interval(hours => v_expiry_hours), now())
  on conflict (order_id, writer_id) do update
    set quote_paise = excluded.quote_paise,
        expected_completion_hours = excluded.expected_completion_hours,
        status = 'pending',
        expires_at = excluded.expires_at,
        updated_at = now()
    where public.writer_quotes.status in ('pending','rejected','withdrawn')
  returning id into v_quote_id;

  if v_quote_id is null then raise exception 'Your quote has already been selected'; end if;
  return v_quote_id;
end
$function$;

revoke all on function public.writer_submit_quote(uuid, numeric, integer) from public, anon;
grant execute on function public.writer_submit_quote(uuid, numeric, integer) to authenticated, service_role;

-- 5) Instant zero-loss auto-quote on new order INSERT (zero manual Admin work!)
create or replace function public.trg_fn_auto_quote_new_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_enabled boolean := false;
  v_q record;
begin
  select coalesce(auto_quote_enabled, false) into v_enabled
  from public.marketplace_finance_settings where id = true;

  if not v_enabled or new.status <> 'submitted' or new.final_quote is not null then
    return new;
  end if;

  select * into v_q from public.compute_zero_loss_quote(new.page_count, new.deadline_at);

  update public.orders set
    estimated_quote = v_q.subtotal_paise::numeric / 100,
    final_quote = v_q.subtotal_paise::numeric / 100,
    service_subtotal_paise = v_q.subtotal_paise,
    platform_commission_paise = v_q.commission_paise,
    platform_commission_bps = v_q.commission_bps,
    runner_fee_paise = v_q.runner_fee_paise,
    writer_earning_paise = v_q.writer_earning_paise,
    advance_percent = v_q.advance_percent,
    total_amount_paise = v_q.total_amount_paise,
    status = 'quoted',
    commercial_terms_snapshot = jsonb_build_object(
      'version', 2,
      'mode', 'auto_zero_loss',
      'currency', 'INR',
      'service_subtotal_paise', v_q.subtotal_paise,
      'platform_commission_bps', v_q.commission_bps,
      'platform_commission_paise', v_q.commission_paise,
      'writer_earning_paise', v_q.writer_earning_paise,
      'runner_fee_paise', v_q.runner_fee_paise,
      'cashfree_fee_buffer_paise', v_q.cashfree_fee_paise,
      'guaranteed_net_profit_paise', v_q.net_profit_paise,
      'advance_percent', v_q.advance_percent,
      'is_urgent', v_q.is_urgent,
      'captured_at', now()
    ),
    updated_at = now()
  where id = new.id;

  return new;
end
$function$;

drop trigger if exists trg_orders_auto_quote on public.orders;
create trigger trg_orders_auto_quote
  after insert on public.orders
  for each row
  execute function public.trg_fn_auto_quote_new_order();
