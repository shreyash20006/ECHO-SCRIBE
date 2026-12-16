-- Notification System Audit & Root-Cause Repair Migration (LOCAL — DO NOT APPLY TO PRODUCTION WITHOUT REVIEW)
-- Fixes:
--   NOTIF-01: Pay-on-Delivery (COD) & writer-acceptance runner task generation + claiming
--   NOTIF-02: Unified, null-safe, bidirectional writer course/subject matching for requests & notifications
--   NOTIF-04: Runner Realtime SELECT RLS on runner_job_offers + UPDATE re-open trigger with idempotency
--   NOTIF-06: Push outbox order_id payload, dead-letter handling, and admin diagnostics

-- ============================================================================
-- 1. UNIFIED WRITER MATCHING HELPER (SHARED BY NOTIFICATIONS & AVAILABLE REQUESTS)
-- ============================================================================

create or replace function private.normalize_match_token(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(p_text, '')), '[^a-zA-Z0-9]+', '', 'g'))
$$;

create or replace function private.normalize_course_alias(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_token in ('bpharmacy', 'bachelorofpharmacy', 'bachelorpharmacy') then 'bpharm'
    when p_token in ('dpharmacy', 'diplomaofpharmacy', 'diplomainpharmacy') then 'dpharm'
    when p_token in ('bacheloroftechnology', 'bachelorofengineering', 'be') then 'btech'
    else p_token
  end
$$;

create or replace function private.writer_matches_order(
  p_writer_id uuid,
  p_order_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_writer record;
  v_course_name text;
  v_course_code text;
  v_subject_name text;
  v_has_course_filter boolean := false;
  v_has_subject_filter boolean := false;
  v_course_ok boolean := false;
  v_subject_ok boolean := false;
begin
  if p_writer_id is null or p_order_id is null then
    return false;
  end if;

  if not exists (
    select 1 from private.user_roles r
    where r.user_id = p_writer_id and r.role = 'writer'
  ) then
    return false;
  end if;

  select o.id, o.customer_id, o.page_count, o.deadline_at, o.status,
         c.name as course_name, c.code as course_code,
         coalesce(nullif(btrim(s.name), ''), nullif(btrim(o.subject_text), ''), 'Subject not listed') as subject_label
    into v_order
  from public.orders o
  join public.courses c on c.id = o.course_id
  left join public.subjects s on s.id = o.subject_id
  where o.id = p_order_id;

  if not found then
    return false;
  end if;

  -- Never match a writer to their own customer order
  if p_writer_id = v_order.customer_id then
    return false;
  end if;

  select w.*
    into v_writer
  from public.writer_applications w
  where w.user_id = p_writer_id
    and w.status = 'approved'
  order by w.created_at desc
  limit 1;

  if not found then
    return false;
  end if;

  if coalesce(nullif(lower(btrim(v_writer.availability)), ''), 'available') = 'unavailable' then
    return false;
  end if;

  if coalesce(v_order.page_count, 0) > coalesce(nullif(v_writer.weekly_page_capacity, 0), 1000) then
    return false;
  end if;

  v_course_name := private.normalize_course_alias(private.normalize_match_token(v_order.course_name));
  v_course_code := private.normalize_course_alias(private.normalize_match_token(v_order.course_code));
  v_subject_name := private.normalize_match_token(v_order.subject_label);

  select exists (
    select 1
    from unnest(coalesce(v_writer.course_names, '{}'::text[])) cn
    where nullif(private.normalize_match_token(cn), '') is not null
  ) into v_has_course_filter;

  if not v_has_course_filter then
    v_course_ok := true;
  else
    select exists (
      select 1
      from unnest(v_writer.course_names) raw_cn
      cross join lateral (
        select private.normalize_course_alias(private.normalize_match_token(raw_cn)) as tok
      ) norm
      where norm.tok <> ''
        and (
          norm.tok in (v_course_name, v_course_code, 'all', 'any', 'everything', 'allcourses', 'anycourse')
          or (length(v_course_code) >= 3 and position(v_course_code in norm.tok) > 0)
          or (length(v_course_name) >= 3 and position(v_course_name in norm.tok) > 0)
          or (length(norm.tok) >= 4 and position(norm.tok in v_course_name) > 0)
        )
    ) into v_course_ok;
  end if;

  if not v_course_ok then
    return false;
  end if;

  select exists (
    select 1
    from unnest(coalesce(v_writer.subject_names, '{}'::text[])) sn
    where nullif(private.normalize_match_token(sn), '') is not null
  ) into v_has_subject_filter;

  if not v_has_subject_filter then
    v_subject_ok := true;
  else
    select exists (
      select 1
      from unnest(v_writer.subject_names) raw_sn
      cross join lateral (
        select private.normalize_match_token(raw_sn) as tok
      ) norm
      where norm.tok <> ''
        and (
          norm.tok in (v_subject_name, 'all', 'any', 'everything', 'allsubjects', 'anysubject')
          or (length(norm.tok) >= 2 and v_subject_name <> '' and position(norm.tok in v_subject_name) > 0)
          or (length(v_subject_name) >= 2 and position(v_subject_name in norm.tok) > 0)
        )
    ) into v_subject_ok;
  end if;

  return v_subject_ok;
end
$$;
revoke all on function private.writer_matches_order(uuid, uuid) from public, anon, authenticated;

create or replace function public.writer_available_requests()
returns table (
  order_id uuid,
  course_name text,
  term_name text,
  subject_name text,
  page_count integer,
  deadline_at timestamptz,
  instructions text,
  pickup_location text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'writer')
     or not exists (
       select 1 from public.writer_applications a
       where a.user_id = auth.uid()
         and a.status = 'approved'
         and coalesce(nullif(lower(btrim(a.availability)), ''), 'available') <> 'unavailable'
     ) then
    raise exception 'Approved, available writer access required';
  end if;

  return query
  select o.id,
         c.name,
         t.name,
         coalesce(s.name, o.subject_text, 'Subject not listed'),
         o.page_count,
         o.deadline_at,
         o.instructions,
         o.pickup_location
  from public.orders o
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  where o.status = 'submitted'
    and o.deadline_at > now()
    and private.writer_matches_order(auth.uid(), o.id);
end
$$;
revoke all on function public.writer_available_requests() from public, anon;
grant execute on function public.writer_available_requests() to authenticated;

-- ============================================================================
-- 2. RUNNER TASK GENERATION & CLAIMING (PREPAID ADVANCE OR APPROVED COD)
-- ============================================================================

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
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return false;
  end if;

  if coalesce(v_order.total_amount_paise, 0) <= 0 then
    return false;
  end if;

  -- Pay on Delivery approved by Admin unlocks runner pickup without requiring upfront Razorpay capture
  if v_order.payment_mode = 'cod' and v_order.cod_approved = true then
    return true;
  end if;

  if coalesce(v_order.advance_percent, 0) <= 0 then
    return false;
  end if;

  v_required := ceil(v_order.total_amount_paise::numeric * v_order.advance_percent / 100)::bigint;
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
    on conflict (order_id, job_phase) do nothing;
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
    on conflict (order_id, job_phase) do nothing;
  end if;
exception when others then
  raise warning 'Runner job offer was not created for order %: %', p_order_id, sqlerrm;
end
$$;
revoke all on function public.runner_ensure_job_offer(uuid) from public, anon, authenticated;

-- Trigger runner_ensure_job_offer when order status OR COD approval changes
drop trigger if exists runner_offer_on_order_update on public.orders;
create trigger runner_offer_on_order_update
  after update of status, cod_approved, payment_mode on public.orders
  for each row
  when (
    old.status is distinct from new.status
    or old.cod_approved is distinct from new.cod_approved
    or old.payment_mode is distinct from new.payment_mode
  )
  execute function public.runner_offer_after_order_change();

create or replace function public.admin_approve_order_cod(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  update public.orders
  set payment_mode = 'cod',
      cod_approved = true,
      cod_approved_by = auth.uid(),
      cod_approved_at = now(),
      updated_at = now()
  where id = p_order_id
    and quote_confirmed_at is not null
    and total_amount_paise is not null
    and status in ('quote_confirmed', 'matching', 'assigned');

  if not found then
    raise exception 'Only a confirmed and payable order can be approved for COD';
  end if;

  insert into public.financial_audit_logs(actor_id, action, entity_type, entity_id)
  values (auth.uid(), 'cod_approved', 'order', p_order_id::text);

  perform public.runner_ensure_job_offer(p_order_id);
end
$$;
revoke all on function public.admin_approve_order_cod(uuid) from public, anon;
grant execute on function public.admin_approve_order_cod(uuid) to authenticated;

create or replace function public.runner_claim_job(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.runner_job_offers%rowtype;
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications a
       where a.user_id = auth.uid()
         and a.status = 'approved'
         and a.operational_status = 'active'
         and a.is_available
     ) then
    raise exception 'Approved, active and available runner access required';
  end if;

  select * into v_offer
  from public.runner_job_offers
  where id = p_offer_id and status = 'available'
  for update;

  if not found then
    raise exception 'This runner job was already claimed or is no longer available';
  end if;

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
        and t.runner_id <> auth.uid()
        and t.status <> 'cancelled'
    ) then
      raise exception 'Another runner is already assigned to first pickup';
    end if;

    update public.runner_job_offers
    set status = 'claimed', runner_id = auth.uid(), claimed_at = now()
    where id = v_offer.id;

    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, auth.uid(), 'customer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_writer')
    on conflict (order_id, stage) do nothing;
  elsif v_offer.job_phase = 'return_pickup' then
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id
        and t.stage in ('writer_to_runner', 'runner_to_customer')
        and t.runner_id <> auth.uid()
        and t.status <> 'cancelled'
    ) then
      raise exception 'Another runner is already assigned to return delivery';
    end if;

    update public.runner_job_offers
    set status = 'claimed', runner_id = auth.uid(), claimed_at = now()
    where id = v_offer.id;

    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, auth.uid(), 'writer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_customer')
    on conflict (order_id, stage) do nothing;
  else
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id and t.runner_id <> auth.uid() and t.status <> 'cancelled'
    ) then
      raise exception 'Admin has already assigned a different runner to this order';
    end if;

    update public.runner_job_offers
    set status = 'claimed', runner_id = auth.uid(), claimed_at = now()
    where id = v_offer.id;

    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, auth.uid(), 'customer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_writer'),
           (v_order.id, v_order.customer_id, auth.uid(), 'writer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_customer')
    on conflict (order_id, stage) do nothing;
  end if;

  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (
    v_order.id,
    auth.uid(),
    'runner_job.claimed',
    jsonb_build_object('offer_id', v_offer.id, 'job_phase', v_offer.job_phase)
  );

  return v_offer.order_id;
end
$$;
revoke all on function public.runner_claim_job(uuid) from public, anon;
grant execute on function public.runner_claim_job(uuid) to authenticated;

-- Allow approved active Runners to receive Realtime updates on eligible runner_job_offers (no customer PII in table)
drop policy if exists runner_job_offers_active_runner_read on public.runner_job_offers;
create policy runner_job_offers_active_runner_read on public.runner_job_offers
  for select to authenticated
  using (
    private.is_admin()
    or runner_id = (select auth.uid())
    or (
      status = 'available'
      and exists (
        select 1 from private.user_roles r
        where r.user_id = (select auth.uid()) and r.role = 'runner'
      )
      and exists (
        select 1 from public.delivery_partner_applications d
        where d.user_id = (select auth.uid())
          and d.status = 'approved'
          and d.operational_status = 'active'
      )
    )
  );

-- Fire runner_job.available on INSERT OR status reopen, with per-offer idempotency guard
create or replace function public.log_runner_job_offer_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'available' and (tg_op = 'INSERT' or old.status is distinct from 'available') then
    if not exists (
      select 1
      from public.marketplace_order_events e
      where e.order_id = new.order_id
        and e.event_type = 'runner_job.available'
        and e.event_details->>'offer_id' = new.id::text
    ) then
      insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
      values (
        new.order_id,
        null,
        'runner_job.available',
        jsonb_build_object('offer_id', new.id, 'job_phase', new.job_phase)
      );
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.log_runner_job_offer_event() from public, anon, authenticated;

drop trigger if exists marketplace_event_runner_job_offers on public.runner_job_offers;
create trigger marketplace_event_runner_job_offers
  after insert or update of status on public.runner_job_offers
  for each row
  execute function public.log_runner_job_offer_event();

-- ============================================================================
-- 3. NOTIFICATION TRIGGER UPDATE (USE UNIFIED private.writer_matches_order)
-- ============================================================================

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
    where r.role = 'writer'
      and private.writer_matches_order(r.user_id, new.order_id)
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
        'A verified writer is assigned to order ' || v_short_id || '. Complete payment or COD confirmation to unlock Runner pickup.',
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
      'You have been assigned to order ' || v_short_id || '. Watch for student payment or COD confirmation and pickup.',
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

-- ============================================================================
-- 4. PUSH OUTBOX ORDER_ID, DEAD-LETTER HANDLING & ADMIN DIAGNOSTICS
-- ============================================================================

alter table public.notification_push_outbox
  add column if not exists order_id uuid references public.orders(id) on delete cascade,
  add column if not exists dead_lettered_at timestamptz;

do $$
declare
  v_con text;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.notification_push_outbox'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.notification_push_outbox drop constraint if exists %I', v_con);
  end loop;
end $$;

alter table public.notification_push_outbox
  add constraint notification_push_outbox_status_check
  check (status in ('pending', 'processing', 'sent', 'skipped', 'failed', 'dead_letter'));

create index if not exists idx_notification_push_outbox_dead_letter
  on public.notification_push_outbox(dead_lettered_at desc)
  where status = 'dead_letter';

create or replace function public.enqueue_push_for_marketplace_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel text;
begin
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
    order_id,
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
    new.order_id,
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

drop function if exists public.claim_pending_push_outbox(integer, integer);
create or replace function public.claim_pending_push_outbox(
  p_limit integer default 50,
  p_lease_seconds integer default 180
)
returns table (
  id uuid,
  notification_id uuid,
  user_id uuid,
  order_id uuid,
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
    set status = 'dead_letter',
        processing_started_at = null,
        processed_at = now(),
        dead_lettered_at = coalesce(q.dead_lettered_at, now()),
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
  returning q.id, q.notification_id, q.user_id, q.order_id, q.category, q.channel_id, q.title, q.body, q.action_url, q.is_essential, q.attempts, q.max_attempts;
end
$$;
revoke all on function public.claim_pending_push_outbox(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_pending_push_outbox(integer, integer) to service_role;

drop function if exists public.complete_push_outbox_item(uuid, text, text);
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
  if p_status not in ('sent', 'skipped', 'failed', 'dead_letter') then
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

  if p_status = 'dead_letter' or v_row.attempts >= v_row.max_attempts then
    update public.notification_push_outbox
    set status = 'dead_letter',
        processing_started_at = null,
        processed_at = now(),
        dead_lettered_at = coalesce(dead_lettered_at, now()),
        last_error = left(coalesce(nullif(btrim(p_error), ''), 'Max push retry attempts reached'), 300)
    where id = p_id;
    return true;
  end if;

  v_backoff_seconds := least(3600, (30 * power(2, greatest(0, v_row.attempts - 1)))::integer);
  update public.notification_push_outbox
  set status = 'failed',
      processing_started_at = null,
      processed_at = now(),
      next_attempt_at = now() + make_interval(secs => v_backoff_seconds),
      last_error = left(coalesce(nullif(btrim(p_error), ''), 'Push delivery failed'), 300)
  where id = p_id;

  return true;
end
$$;
revoke all on function public.complete_push_outbox_item(uuid, text, text) from public, anon, authenticated;
grant execute on function public.complete_push_outbox_item(uuid, text, text) to service_role;

create or replace function public.admin_push_outbox_summary()
returns table (
  pending_count bigint,
  processing_count bigint,
  sent_count bigint,
  skipped_count bigint,
  failed_retryable_count bigint,
  dead_letter_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
  select
    count(*) filter (where status = 'pending'),
    count(*) filter (where status = 'processing'),
    count(*) filter (where status = 'sent'),
    count(*) filter (where status = 'skipped'),
    count(*) filter (where status = 'failed'),
    count(*) filter (where status = 'dead_letter')
  from public.notification_push_outbox;
end
$$;
revoke all on function public.admin_push_outbox_summary() from public, anon;
grant execute on function public.admin_push_outbox_summary() to authenticated;

create or replace function public.admin_requeue_dead_letter_push(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  with target as (
    select id
    from public.notification_push_outbox
    where status = 'dead_letter'
    order by dead_lettered_at asc nulls last, created_at asc
    limit v_limit
    for update skip locked
  )
  update public.notification_push_outbox q
  set status = 'pending',
      attempts = 0,
      processing_started_at = null,
      dead_lettered_at = null,
      next_attempt_at = now(),
      last_error = 'Requeued by Admin'
  from target
  where q.id = target.id;

  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform private.invoke_push_dispatcher(v_limit);
  end if;
  return v_count;
end
$$;
revoke all on function public.admin_requeue_dead_letter_push(integer) from public, anon;
grant execute on function public.admin_requeue_dead_letter_push(integer) to authenticated;

-- Allow smooth push token reassignment when switching authenticated accounts on the same mobile device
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
    -- Deactivate old user's registration for this token to allow smooth account handoff
    update public.user_push_tokens
    set is_active = false,
        invalidated_at = now(),
        invalid_reason = 'reassigned_to_another_user',
        updated_at = now()
    where id = v_existing.id;

    v_existing := null;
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

-- Backfill any existing COD-approved or advance-paid assigned orders that missed runner_job_offers
do $$
declare
  v_order_id uuid;
begin
  for v_order_id in
    select o.id
    from public.orders o
    where o.status in ('assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery')
      and exists (select 1 from public.order_assignments a where a.order_id = o.id)
      and private.order_cleared_for_runner_dispatch(o.id)
  loop
    perform public.runner_ensure_job_offer(v_order_id);
  end loop;
end $$;
