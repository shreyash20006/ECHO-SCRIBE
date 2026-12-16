-- ECHO SCRIBE — Runner Availability & Active Status Enforcement Migration
-- Enforces approved status, operational active status, and is_available flag in
-- both runner_available_jobs() and atomic runner_claim_job() / claim_runner_job_offer() RPCs.

-- ============================================================================
-- 1. FIX AVAILABLE JOBS LISTING RPC (RETURNS 0 ROWS IF INACTIVE/UNAVAILABLE)
-- ============================================================================

drop function if exists public.runner_available_jobs();
create or replace function public.runner_available_jobs()
returns table (
  offer_id uuid,
  order_id uuid,
  job_phase text,
  course_name text,
  term_name text,
  subject_name text,
  page_count integer,
  deadline_at timestamptz,
  pickup_location text,
  writer_location text,
  runner_fee_paise bigint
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
    return;
  end if;

  -- Return zero rows if caller is not an approved, active AND available runner
  if not exists (
    select 1 from private.user_roles r
    where r.user_id = v_uid and r.role = 'runner'
  ) or not exists (
    select 1 from public.delivery_partner_applications a
    where a.user_id = v_uid
      and a.status = 'approved'
      and a.operational_status = 'active'
      and a.is_available = true
  ) then
    return;
  end if;

  return query
  select f.id as offer_id,
         o.id as order_id,
         f.job_phase as job_phase,
         c.name as course_name,
         t.name as term_name,
         coalesce(s.name, o.subject_text, 'Subject not listed') as subject_name,
         o.page_count as page_count,
         o.deadline_at as deadline_at,
         o.pickup_location as pickup_location,
         coalesce(wa.college_name, 'Campus') as writer_location,
         coalesce(o.runner_fee_paise, 0) as runner_fee_paise
  from public.runner_job_offers f
  join public.orders o on o.id = f.order_id
  join public.order_assignments a on a.order_id = o.id
  left join lateral (
    select w.college_name
    from public.writer_applications w
    where w.user_id = a.writer_id
    order by (w.status = 'approved') desc, w.created_at desc
    limit 1
  ) wa on true
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  where f.status = 'available'
    and (
      (f.job_phase = 'first_pickup' and o.status = 'assigned' and o.deadline_at > now())
      or (f.job_phase = 'return_pickup' and o.status = 'ready_for_collection')
      or (f.job_phase = 'full_order' and o.status in ('assigned','in_progress','ready_for_collection','out_for_delivery') and o.deadline_at > now())
    );
end
$$;

revoke all on function public.runner_available_jobs() from public, anon;
grant execute on function public.runner_available_jobs() to authenticated;

-- ============================================================================
-- 2. ENFORCE RUNNER SET AVAILABILITY RPC
-- ============================================================================

create or replace function public.runner_set_availability(p_available boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_app public.delivery_partner_applications%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_app
  from public.delivery_partner_applications
  where user_id = v_uid and status = 'approved' and operational_status = 'active';

  if not found then
    raise exception 'Only approved active runners can change availability status';
  end if;

  update public.delivery_partner_applications
  set is_available = p_available,
      updated_at = now()
  where id = v_app.id;

  return p_available;
end
$$;

revoke all on function public.runner_set_availability(boolean) from public, anon;
grant execute on function public.runner_set_availability(boolean) to authenticated;

-- ============================================================================
-- 3. SECURE ATOMIC CLAIM RPC WITH INDEPENDENT RUNNER ELIGIBILITY REVALIDATION
-- ============================================================================

create or replace function public.runner_claim_job(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_offer public.runner_job_offers%rowtype;
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Independent backend revalidation: caller must be approved, operationally active AND available
  if not exists (
    select 1 from private.user_roles r where r.user_id = v_uid and r.role = 'runner'
  ) or not exists (
    select 1 from public.delivery_partner_applications a
    where a.user_id = v_uid
      and a.status = 'approved'
      and a.operational_status = 'active'
      and a.is_available = true
  ) then
    raise exception 'Approved, active and available runner access required';
  end if;

  -- Atomic row lock on job offer
  select * into v_offer
  from public.runner_job_offers
  where id = p_offer_id and status = 'available'
  for update;

  if not found then
    raise exception 'This runner job was already claimed or is no longer available';
  end if;

  -- Atomic row lock on order
  select * into v_order
  from public.orders
  where id = v_offer.order_id
  for update;

  if v_offer.job_phase = 'first_pickup' and v_order.status <> 'assigned' then
    raise exception 'Order is no longer awaiting first pickup';
  elsif v_offer.job_phase = 'return_pickup' and v_order.status <> 'ready_for_collection' then
    raise exception 'Order is not ready for return pickup';
  elsif v_order.status not in ('assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery') then
    raise exception 'Order is not eligible for delivery';
  end if;

  if not private.order_cleared_for_runner_dispatch(v_order.id) then
    raise exception 'Required advance payment or COD approval is not verified';
  end if;

  if v_offer.job_phase = 'first_pickup' then
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id
        and t.stage in ('customer_to_runner', 'runner_to_writer')
        and t.runner_id <> v_uid
        and t.status <> 'cancelled'
    ) then
      raise exception 'Another runner is already assigned to first pickup';
    end if;

    update public.runner_job_offers
    set status = 'claimed', runner_id = v_uid, claimed_at = now()
    where id = v_offer.id;

    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, v_uid, 'customer_to_runner'),
           (v_order.id, v_order.customer_id, v_uid, 'runner_to_writer')
    on conflict (order_id, stage) do nothing;
  elsif v_offer.job_phase = 'return_pickup' then
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id
        and t.stage in ('writer_to_runner', 'runner_to_customer')
        and t.runner_id <> v_uid
        and t.status <> 'cancelled'
    ) then
      raise exception 'Another runner is already assigned to return delivery';
    end if;

    update public.runner_job_offers
    set status = 'claimed', runner_id = v_uid, claimed_at = now()
    where id = v_offer.id;

    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, v_uid, 'writer_to_runner'),
           (v_order.id, v_order.customer_id, v_uid, 'runner_to_customer')
    on conflict (order_id, stage) do nothing;
  else
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id and t.runner_id <> v_uid and t.status <> 'cancelled'
    ) then
      raise exception 'Admin has already assigned a different runner to this order';
    end if;

    update public.runner_job_offers
    set status = 'claimed', runner_id = v_uid, claimed_at = now()
    where id = v_offer.id;

    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, v_uid, 'customer_to_runner'),
           (v_order.id, v_order.customer_id, v_uid, 'runner_to_writer'),
           (v_order.id, v_order.customer_id, v_uid, 'writer_to_runner'),
           (v_order.id, v_order.customer_id, v_uid, 'runner_to_customer')
    on conflict (order_id, stage) do nothing;
  end if;

  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (
    v_order.id,
    v_uid,
    'runner_job.claimed',
    jsonb_build_object('offer_id', v_offer.id, 'job_phase', v_offer.job_phase)
  );

  return v_offer.order_id;
end
$$;

revoke all on function public.runner_claim_job(uuid) from public, anon;
grant execute on function public.runner_claim_job(uuid) to authenticated;

-- Alias function claim_runner_job_offer for complete backwards-compatibility
create or replace function public.claim_runner_job_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.runner_claim_job(p_offer_id);
end
$$;

revoke all on function public.claim_runner_job_offer(uuid) from public, anon;
grant execute on function public.claim_runner_job_offer(uuid) to authenticated;
