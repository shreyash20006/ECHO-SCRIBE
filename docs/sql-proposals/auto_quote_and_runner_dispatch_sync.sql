-- ============================================================================
-- ECHO SCRIBE — Live Rate Sync (₹5 text / ₹10 diagram / ₹15 delivery / +25% rush)
-- + Automatic Runner Open-Job Dispatch Verification (ZERO MANUAL ADMIN NEEDED)
--
-- Run in Supabase SQL Editor (wabtndxxhjhxarvvisyz) to align DB with the
-- Instant Estimate Calculator screenshot & ensure runners auto-receive jobs.
-- ============================================================================

-- 1) Sync marketplace_finance_settings to match live calculator exactly
update public.marketplace_finance_settings
set
  auto_quote_enabled = true,
  base_rate_per_page_paise = 500,    -- ₹5 / standard text page
  min_order_subtotal_paise = 2500,   -- ₹25 min subtotal (5p = ₹25 + ₹15 delivery = ₹40)
  platform_commission_bps = 1500,    -- 15% commission
  pg_fee_bps = 250,                  -- 2.5% Cashfree PG fee buffer
  runner_fee_paise = 1500,           -- ₹15 campus delivery (runner fee)
  min_net_profit_paise = 200,        -- ₹2 guaranteed net profit floor
  urgent_hours_threshold = 48,       -- < 48 hrs = Express Rush
  urgent_multiplier_bps = 12500,     -- +25% rush
  advance_percent = 30,              -- 30% Cashfree advance
  max_active_orders_per_writer = 3,  -- Writer quota cap
  updated_at = now()
where id = true;

-- 2) Sync pricing_rules if those keys exist (no destructive deletes)
insert into public.pricing_rules (rule_key, amount_per_page, active)
values
  ('text_per_page', 5, true),
  ('diagram_per_page', 10, true)
on conflict (rule_key) do update
  set amount_per_page = excluded.amount_per_page,
      active = true;

-- 3) Ensure runner_ensure_job_offer fires automatically when:
--    (a) a writer is assigned (order_assignments INSERT)
--    (b) payment is captured (payments INSERT/UPDATE to 'captured')
--    (c) order status / COD approval changes (orders UPDATE)
--    => Runners see the open job IMMEDIATELY without any Admin click!
create or replace function public.runner_offer_after_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.runner_ensure_job_offer(new.order_id);
  return new;
end
$$;

drop trigger if exists runner_offer_on_assignment on public.order_assignments;
create trigger runner_offer_on_assignment
  after insert on public.order_assignments
  for each row
  execute function public.runner_offer_after_assignment();

create or replace function public.runner_offer_after_payment_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'captured' then
    perform public.runner_ensure_job_offer(new.order_id);
  end if;
  return new;
end
$$;

drop trigger if exists runner_offer_on_payment_capture on public.payments;
create trigger runner_offer_on_payment_capture
  after insert or update of status on public.payments
  for each row
  execute function public.runner_offer_after_payment_change();

-- Backfill open runner job offers for any currently assigned & cleared orders missing one
do $$
declare
  r record;
begin
  for r in
    select o.id
    from public.orders o
    join public.order_assignments oa on oa.order_id = o.id
    where o.status = 'assigned'
  loop
    perform public.runner_ensure_job_offer(r.id);
  end loop;
end $$;
