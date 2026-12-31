-- ============================================================================
-- ECHO SCRIBE — End-to-End Zero-Admin Auto-Dispatch (Student → Writer → Runner)
--
-- FIXES:
--   Orders #59bd9473 (₹55, ₹16.50 paid) and #46b0d425 (₹40, ₹12 paid) stayed at
--   status='quote_confirmed' with has_writer=false, so runner_job_offers stayed NULL.
--
-- WHAT THIS DOES (100% AUTOMATIC, ZERO MANUAL ADMIN CLICK):
--   1. When an order is quote_confirmed (or matching) AND cleared for dispatch
--      (30% advance captured OR COD approved) with no writer assigned yet,
--      automatically creates `order_offers` for ALL matching approved, available writers!
--   2. Writer clicks "Accept offer" (already live in Writer Workspace) ->
--      inserts `order_assignments` + sets status='assigned' ->
--      `runner_offer_on_assignment` trigger IMMEDIATELY creates `runner_job_offers` ->
--      Runner sees the open job right inside "Available Tasks"!
--   3. Also immediately backfills offers for existing paid unassigned orders
--      (like #59bd9473 and #46b0d425).
-- ============================================================================

-- 0) Restore missing gate function (root cause of 42883 silent failures!)
create or replace function private.order_cleared_for_runner_dispatch(p_order_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_required bigint;
  v_paid bigint;
  v_cod bigint;
  v_adv integer;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return false; end if;

  -- Pay on Delivery approved by Admin unlocks dispatch without upfront capture
  if v_order.payment_mode = 'cod' and v_order.cod_approved = true then
    return true;
  end if;

  if coalesce(v_order.total_amount_paise, 0) <= 0 then
    return false;
  end if;

  v_adv := coalesce(nullif(v_order.advance_percent, 0), 30);
  v_required := ceil(v_order.total_amount_paise::numeric * v_adv / 100)::bigint;

  select coalesce(sum(p.amount_paise), 0)::bigint into v_paid
  from public.payments p
  where p.order_id = p_order_id and p.status = 'captured';

  select coalesce(sum(c.amount_paise), 0)::bigint into v_cod
  from public.cod_collections c
  where c.order_id = p_order_id;

  return (v_paid + v_cod) >= v_required;
end
$$;

revoke all on function private.order_cleared_for_runner_dispatch(uuid) from public, anon, authenticated;
grant execute on function private.order_cleared_for_runner_dispatch(uuid) to service_role;

create or replace function public.auto_broadcast_writer_offers(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_count integer := 0;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return 0; end if;

  if v_order.status not in ('quote_confirmed', 'matching') then return 0; end if;
  if v_order.deadline_at <= now() then return 0; end if;
  if exists (select 1 from public.order_assignments oa where oa.order_id = p_order_id) then
    return 0;
  end if;
  if not private.order_cleared_for_runner_dispatch(p_order_id) then
    return 0;
  end if;

  insert into public.order_offers (order_id, writer_id, status, offered_at, expires_at, accepted_at)
  select
    v_order.id,
    wa.user_id,
    'offered',
    now(),
    least(v_order.deadline_at, now() + interval '48 hours'),
    null
  from public.writer_applications wa
  join private.user_roles ur on ur.user_id = wa.user_id and ur.role = 'writer'
  join public.courses c on c.id = v_order.course_id
  left join public.subjects s on s.id = v_order.subject_id
  where wa.status = 'approved'
    and coalesce(wa.availability, 'available') <> 'unavailable'
    and v_order.page_count <= coalesce(wa.weekly_page_capacity, 9999)
    and (
      cardinality(wa.course_names) = 0
      or exists (
        select 1 from unnest(wa.course_names) as cn
        where regexp_replace(lower(cn), '[^a-z0-9]', '', 'g')
            = regexp_replace(lower(c.name), '[^a-z0-9]', '', 'g')
      )
    )
  on conflict (order_id, writer_id) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
exception when others then
  raise warning 'auto_broadcast_writer_offers failed for %: %', p_order_id, sqlerrm;
  return 0;
end
$$;

revoke all on function public.auto_broadcast_writer_offers(uuid) from public, anon, authenticated;

-- Trigger 1: Auto-broadcast when order moves to quote_confirmed / matching or COD approved
create or replace function public.trg_fn_auto_writer_offers_on_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('quote_confirmed', 'matching') then
    perform public.auto_broadcast_writer_offers(new.id);
  end if;
  return new;
end
$$;

drop trigger if exists trg_auto_writer_offers_on_order on public.orders;
create trigger trg_auto_writer_offers_on_order
  after update of status, cod_approved, payment_mode on public.orders
  for each row
  execute function public.trg_fn_auto_writer_offers_on_order();

-- Trigger 2: Auto-broadcast when 30% advance payment is captured
create or replace function public.trg_fn_auto_writer_offers_on_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'captured' then
    perform public.auto_broadcast_writer_offers(new.order_id);
  end if;
  return new;
end
$$;

drop trigger if exists trg_auto_writer_offers_on_payment on public.payments;
create trigger trg_auto_writer_offers_on_payment
  after insert or update of status on public.payments
  for each row
  execute function public.trg_fn_auto_writer_offers_on_payment();

-- Trigger 3: Immediately create runner_job_offer when writer accepts (order_assignments INSERT)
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

-- Backfill writer offers NOW for existing paid unassigned orders (#59bd9473, #46b0d425, etc.)
-- AND backfill runner job offers NOW for existing assigned cleared orders (#5321f587, etc.)
do $$
declare
  r record;
begin
  for r in
    select o.id
    from public.orders o
    left join public.order_assignments oa on oa.order_id = o.id
    where o.status in ('quote_confirmed', 'matching')
      and oa.order_id is null
  loop
    perform public.auto_broadcast_writer_offers(r.id);
  end loop;

  for r in
    select o.id
    from public.orders o
    join public.order_assignments oa on oa.order_id = o.id
    where o.status in ('assigned', 'ready_for_collection')
  loop
    perform public.runner_ensure_job_offer(r.id);
  end loop;
end $$;

-- Check what just got unlocked:
select
  left(o.id::text, 8) as order_code,
  o.status,
  (select count(*) from public.order_offers oo where oo.order_id = o.id and oo.status = 'offered') as writer_offers_sent,
  (select count(*) from public.runner_job_offers rjo where rjo.order_id = o.id and rjo.status = 'available') as runner_jobs_open
from public.orders o
where o.status in ('quote_confirmed', 'matching', 'assigned')
order by o.created_at desc
limit 10;

-- 4) Fix accept_order_offer to accept BOTH 'quote_confirmed' AND 'matching' orders
--    and atomically cancel competing offers + trigger runner open job immediately!
create or replace function public.accept_order_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order uuid;
  v_customer uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles where user_id = auth.uid() and role = 'writer')
     or not exists (select 1 from public.writer_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'Approved writer access required';
  end if;

  select o.id, o.customer_id
  into v_order, v_customer
  from public.order_offers f
  join public.orders o on o.id = f.order_id
  where f.id = p_offer_id
    and f.writer_id = auth.uid()
    and f.status = 'offered'
    and f.expires_at > now()
    and o.status in ('quote_confirmed', 'matching')
    and not exists (select 1 from public.order_assignments oa where oa.order_id = o.id)
  for update of f, o;

  if v_order is null then
    raise exception 'Offer expired or already accepted by another writer';
  end if;

  update public.order_offers
  set status = 'accepted', accepted_at = now()
  where id = p_offer_id;

  -- Expire competing open offers safely regardless of status enum/check values
  begin
    update public.order_offers
    set status = 'expired', expires_at = now()
    where order_id = v_order and id <> p_offer_id and status = 'offered';
  exception when check_violation or invalid_text_representation then
    update public.order_offers
    set expires_at = now()
    where order_id = v_order and id <> p_offer_id and status = 'offered';
  end;

  insert into public.order_assignments(order_id, customer_id, writer_id)
  values (v_order, v_customer, auth.uid())
  on conflict (order_id) do nothing;

  update public.orders
  set status = 'assigned', updated_at = now()
  where id = v_order;

  -- Guarantee runner open job appears immediately (zero manual Admin work)
  perform public.runner_ensure_job_offer(v_order);

  return v_order;
end
$$;

revoke all on function public.accept_order_offer(uuid) from public, anon;
grant execute on function public.accept_order_offer(uuid) to authenticated, service_role;

-- 5) Upgrade runner_ensure_job_offer so COD-approved, NULL/0 advance_percent,
--    and reopened cancelled offers ALL auto-appear in Runner Available Tasks!
create or replace function public.runner_ensure_job_offer(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return;
  end if;

  if v_order.status in ('cancelled', 'expired', 'completed', 'disputed') then
    update public.runner_job_offers
    set status = 'cancelled'
    where order_id = p_order_id and status = 'available';
    return;
  end if;

  if v_order.status not in ('assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery') then
    return;
  end if;

  if not exists (select 1 from public.order_assignments a where a.order_id = p_order_id) then
    return;
  end if;

  if not private.order_cleared_for_runner_dispatch(p_order_id) then
    return;
  end if;

  -- Skip separate phase generation if a legacy full_order offer exists
  if exists (select 1 from public.runner_job_offers f where f.order_id = p_order_id and f.job_phase = 'full_order') then
    return;
  end if;

  -- Phase 1: First Pickup (Student -> Runner -> Writer)
  if v_order.status = 'assigned'
     and not exists (
       select 1 from public.runner_tasks t
       where t.order_id = p_order_id and t.stage = 'customer_to_runner' and t.status <> 'cancelled'
     ) then
    insert into public.runner_job_offers(order_id, job_phase, status)
    values (p_order_id, 'first_pickup', 'available')
    on conflict (order_id, job_phase) do update
      set status = 'available'
      where public.runner_job_offers.status = 'cancelled';
  end if;

  -- Phase 2: Return Pickup (Writer -> Runner -> Student)
  if v_order.status = 'ready_for_collection'
     and exists (
       select 1 from public.handover_events h
       where h.order_id = p_order_id and h.stage = 'runner_to_writer'
     )
     and not exists (
       select 1 from public.runner_tasks t
       where t.order_id = p_order_id and t.stage = 'writer_to_runner' and t.status <> 'cancelled'
     ) then
    insert into public.runner_job_offers(order_id, job_phase, status)
    values (p_order_id, 'return_pickup', 'available')
    on conflict (order_id, job_phase) do update
      set status = 'available'
      where public.runner_job_offers.status = 'cancelled';
  end if;
exception when others then
  raise warning 'Runner job offer was not created for order %: %', p_order_id, sqlerrm;
end
$$;

revoke all on function public.runner_ensure_job_offer(uuid) from public, anon, authenticated;
grant execute on function public.runner_ensure_job_offer(uuid) to service_role;

create or replace function public.runner_offer_after_order_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.runner_ensure_job_offer(new.id);
  return new;
end
$$;
revoke all on function public.runner_offer_after_order_update() from public, anon, authenticated;

-- Ensure trigger on public.orders ALSO refreshes runner offers when status/COD changes
drop trigger if exists runner_offer_on_order_update on public.orders;
create trigger runner_offer_on_order_update
  after update of status, cod_approved, payment_mode on public.orders
  for each row
  when (
    old.status is distinct from new.status
    or old.cod_approved is distinct from new.cod_approved
    or old.payment_mode is distinct from new.payment_mode
  )
  execute function public.runner_offer_after_order_update();

-- Backfill + Diagnostic Report for latest orders (#DBA507FB, #59BD9473, etc.)
do $$
declare
  r record;
begin
  for r in
    select o.id from public.orders o
    left join public.order_assignments oa on oa.order_id = o.id
    where o.status in ('quote_confirmed', 'matching') and oa.order_id is null
  loop
    perform public.auto_broadcast_writer_offers(r.id);
  end loop;

  for r in
    select o.id from public.orders o
    join public.order_assignments oa on oa.order_id = o.id
    where o.status in ('assigned', 'ready_for_collection')
  loop
    perform public.runner_ensure_job_offer(r.id);
  end loop;
end $$;

select
  left(o.id::text, 8) as order_code,
  o.status,
  o.payment_mode,
  o.cod_approved,
  private.order_cleared_for_runner_dispatch(o.id) as cleared,
  (select count(*) from public.order_offers oo where oo.order_id = o.id and oo.status = 'offered') as writer_offers_open,
  exists(select 1 from public.order_assignments oa where oa.order_id = o.id) as has_writer,
  coalesce((select string_agg(rjo.job_phase || ':' || rjo.status, ',') from public.runner_job_offers rjo where rjo.order_id = o.id), 'NONE') as runner_offers,
  coalesce((select string_agg(rt.stage || ':' || rt.status, ',') from public.runner_tasks rt where rt.order_id = o.id), 'NONE') as runner_tasks
from public.orders o
order by o.created_at desc
limit 8;
