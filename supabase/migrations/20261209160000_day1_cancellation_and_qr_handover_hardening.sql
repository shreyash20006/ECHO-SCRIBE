-- DAY 1.6 REMEDIATED STABILIZATION MIGRATION (PREPARED ONLY — DO NOT APPLY WITHOUT CTO APPROVAL)
-- Remediations applied for P0/P1 CTO security review findings:
-- 1. P0: Explicit REVOKE ALL FROM PUBLIC, ANON and scoped GRANT EXECUTE TO authenticated on all RPCs.
-- 2. P0: Fix verify_handover_reference failed attempt persistence (never roll back attempts on auth/mismatch; zero order/stage leakage).
-- 3. P1: Validate order status, stage prerequisites, duplicate handover_events, runner eligibility, and canonical lock ordering
--        (orders -> handover_challenges -> runner_tasks) across create_handover_challenge, verify_handover_reference, and verify_handover_code.
-- 4. P1: Enforce expires_at <= now() boundary consistently on both QR reference and 6-digit OTP verification.
-- 5. P1: Deduplicate cancellation timeline events & notifications, correlate historical backfill safely without inventing
--        missing statuses (flagging unverified rows via needs_status_review), add partial unique pending index, and prevent
--        false restoration/audit logs when orders move to disputed or other non-cancellation_requested states.

-- ============================================================================
-- 1. CANCELLATION WORKFLOW INTEGRITY & SAFE HISTORICAL BACKFILL
-- ============================================================================

alter table public.cancellation_requests
  add column if not exists previous_status public.order_status,
  add column if not exists needs_status_review boolean not null default false;

-- Enforce at most one pending ('requested') cancellation request per order at schema level.
create unique index if not exists idx_cancellation_requests_one_pending_per_order
  on public.cancellation_requests(order_id)
  where status = 'requested';

-- Correlate historical cancellation_requests safely to recorded marketplace_order_events.
-- Never cast unvalidated text to order_status and never guess/invent missing historical states.
update public.cancellation_requests cr
set previous_status = (
  select (e.event_details->>'old_status')::public.order_status
  from public.marketplace_order_events e
  where e.order_id = cr.order_id
    and e.event_type = 'order.cancellation_requested'
    and (
      e.event_details->>'request_id' = cr.id::text
      or e.created_at between cr.requested_at - interval '15 seconds' and cr.requested_at + interval '15 seconds'
    )
    and e.event_details->>'old_status' in (
      'submitted',
      'quoted',
      'quote_confirmed',
      'matching',
      'assigned',
      'in_progress',
      'ready_for_collection'
    )
  order by
    (e.event_details->>'request_id' = cr.id::text) desc,
    abs(extract(epoch from (e.created_at - cr.requested_at))) asc
  limit 1
)
where cr.previous_status is null;

-- Flag any remaining historical rows whose previous_status could not be reliably reconstructed.
update public.cancellation_requests
set needs_status_review = true
where previous_status is null;

create or replace function public.create_marketplace_event_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_short_id text := left(new.order_id::text, 8);
  v_title text;
  v_body text;
  v_phase text := coalesce(new.event_details->>'job_phase', 'first_pickup');
  v_stage text := coalesce(new.event_details->>'stage', '');
  v_amount_rupees text;
begin
  -- Avoid duplicate or misleading notifications alongside order.cancelled / order.cancellation_denied
  if new.event_type = 'order.cancellation_approved' then
    return new;
  end if;
  if coalesce(new.event_details->>'old_status', '') = 'cancellation_requested'
     and new.event_type not in ('order.cancelled', 'order.disputed', 'order.cancellation_denied') then
    return new;
  end if;

  select customer_id into v_customer_id from public.orders where id = new.order_id;
  if nullif(new.event_details->>'amount_paise', '') is not null then
    v_amount_rupees := 'INR ' || trim(to_char((new.event_details->>'amount_paise')::numeric / 100.0, 'FM999999990.00'));
  elsif nullif(new.event_details->>'quote_paise', '') is not null then
    v_amount_rupees := 'INR ' || trim(to_char((new.event_details->>'quote_paise')::numeric / 100.0, 'FM999999990.00'));
  end if;

  if new.event_type = 'order.submitted' then
    v_title := 'New order request';
    v_body := 'Order ' || v_short_id || ' has been submitted and is open for writer quotes and Admin review.';
  elsif new.event_type = 'writer_quote.pending' then
    v_title := 'New writer quote';
    v_body := 'A verified writer submitted a quote' || coalesce(' (' || v_amount_rupees || ')', '') || ' for order ' || v_short_id || '.';
  elsif new.event_type = 'writer_quote.selected' then
    v_title := 'Writer selected';
    v_body := 'A writer was selected for order ' || v_short_id || '. Complete payment to dispatch a Runner.';
  elsif new.event_type = 'writer_offer.offered' then
    v_title := 'New Admin work offer';
    v_body := 'ECHO Admin sent you an assignment offer for order ' || v_short_id || '.';
  elsif new.event_type = 'writer_offer.accepted' then
    v_title := 'Writer accepted offer';
    v_body := 'The writer accepted the assignment offer for order ' || v_short_id || '.';
  elsif new.event_type = 'order.quoted' then
    v_title := 'Quote ready for review';
    v_body := 'ECHO Admin prepared a quote for order ' || v_short_id || '. Review and confirm to proceed.';
  elsif new.event_type = 'order.quote_confirmed' then
    v_title := 'Quote confirmed';
    v_body := 'Customer confirmed the final quote for order ' || v_short_id || '.';
  elsif new.event_type = 'order.assigned' then
    v_title := 'Writer assigned to order';
    v_body := 'Order ' || v_short_id || ' now has an assigned writer. Payment verification unlocks Runner pickup.';
  elsif new.event_type = 'payment.captured' then
    v_title := 'Payment captured';
    v_body := 'Verified payment' || coalesce(' (' || v_amount_rupees || ')', '') || ' captured for order ' || v_short_id || '.';
  elsif new.event_type = 'runner_job.available' then
    if v_phase = 'return_pickup' then
      v_title := 'Return pickup task available';
      v_body := 'Order ' || v_short_id || ' is ready for return pickup (Writer -> Runner -> Student).';
    else
      v_title := 'Pickup task available';
      v_body := 'Order ' || v_short_id || ' is ready for pickup (Student -> Runner -> Writer).';
    end if;
  elsif new.event_type = 'runner_job.claimed' then
    v_title := 'Runner assigned';
    v_body := 'A verified runner accepted ' || replace(v_phase, '_', ' ') || ' for order ' || v_short_id || '.';
  elsif new.event_type = 'order.in_progress' then
    v_title := 'Manual writing started';
    v_body := 'Writer started work on order ' || v_short_id || '.';
  elsif new.event_type = 'order.ready_for_collection' then
    v_title := 'Manual ready for return pickup';
    v_body := 'Writer marked order ' || v_short_id || ' ready for return pickup.';
  elsif new.event_type = 'order.out_for_delivery' then
    v_title := 'Out for delivery';
    v_body := 'Order ' || v_short_id || ' is out for delivery to the student.';
  elsif new.event_type = 'handover.verified' then
    v_title := 'Handover verified';
    v_body := 'Verified handover (' || coalesce(nullif(replace(v_stage, '_', ' '), ''), 'stage') || ') recorded for order ' || v_short_id || '.';
  elsif new.event_type = 'order.completed' then
    v_title := 'Order delivered';
    v_body := 'All handovers and payments are completed for order ' || v_short_id || '.';
  elsif new.event_type = 'order.cancellation_denied' then
    v_title := 'Cancellation request declined';
    v_body := 'Cancellation request for order ' || v_short_id || ' was declined; status restored to '
      || replace(coalesce(nullif(new.event_details->>'restored_status', ''), 'previous status'), '_', ' ') || '.';
  elsif new.event_type in ('order.cancellation_requested', 'order.cancelled', 'order.disputed') then
    v_title := replace(initcap(replace(new.event_type, '.', ' ')), '_', ' ');
    v_body := 'Attention required on order ' || v_short_id || ' (' || replace(new.event_type, 'order.', '') || ').';
  else
    v_title := replace(initcap(replace(new.event_type, '.', ' ')), '_', ' ');
    v_body := 'Order ' || v_short_id || ' has a new update.';
  end if;

  insert into public.marketplace_notifications(event_id, user_id, order_id, title, body)
  select distinct new.id, recipients.user_id, new.order_id, v_title, v_body
  from (
    select v_customer_id as user_id
    union all
    select a.writer_id from public.order_assignments a where a.order_id = new.order_id
    union all
    select q.writer_id
    from public.writer_quotes q
    where q.order_id = new.order_id
      and q.status in ('pending', 'selected')
      and new.event_type like 'writer_quote.%'
    union all
    select f.writer_id
    from public.order_offers f
    where f.order_id = new.order_id
      and new.event_type like 'writer_offer.%'
    union all
    select t.runner_id from public.runner_tasks t where t.order_id = new.order_id and t.status <> 'cancelled'
    union all
    select r.user_id from private.user_roles r where r.role = 'admin'
    union all
    select r.user_id
    from private.user_roles r
    join public.delivery_partner_applications d on d.user_id = r.user_id
    where new.event_type = 'runner_job.available'
      and r.role = 'runner'
      and d.status = 'approved'
      and d.operational_status = 'active'
      and d.is_available
    union all
    select r.user_id
    from private.user_roles r
    join public.writer_applications w on w.user_id = r.user_id
    join public.orders o on o.id = new.order_id
    join public.courses c on c.id = o.course_id
    left join public.subjects s on s.id = o.subject_id
    where new.event_type = 'order.submitted'
      and r.role = 'writer'
      and w.status = 'approved'
      and w.availability <> 'unavailable'
      and o.page_count <= coalesce(nullif(w.weekly_page_capacity, 0), 1000)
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
  ) recipients
  where recipients.user_id is not null
    and recipients.user_id is distinct from new.actor_id
  on conflict (event_id, user_id) do nothing;

  return new;
end
$$;
revoke all on function public.create_marketplace_event_notifications() from public, anon, authenticated;

create or replace function public.customer_request_cancellation(p_order_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_req_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 4 then
    raise exception 'Provide a brief cancellation reason';
  end if;

  -- Lock orders row first (canonical lock order).
  select * into v_order
  from public.orders
  where id = p_order_id and customer_id = auth.uid()
  for update;

  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.status not in ('submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned') then
    raise exception 'This order cannot be cancelled directly after work has begun';
  end if;
  if exists (select 1 from public.handover_events where order_id = p_order_id) then
    raise exception 'Physical handover has already begun; contact Admin for dispute/cancellation review';
  end if;
  if exists (select 1 from public.cancellation_requests where order_id = p_order_id and status = 'requested') then
    raise exception 'A cancellation request is already pending for this order';
  end if;

  insert into public.cancellation_requests(order_id, customer_id, reason, status, previous_status, needs_status_review)
  values (p_order_id, auth.uid(), btrim(p_reason), 'requested', v_order.status, false)
  returning id into v_req_id;

  -- Trigger marketplace_event_orders automatically records the single authoritative
  -- 'order.cancellation_requested' event (with old_status = v_order.status) and notification.
  update public.orders
  set status = 'cancellation_requested',
      updated_at = now()
  where id = p_order_id;

  return v_req_id;
end
$$;
revoke all on function public.customer_request_cancellation(uuid, text) from public, anon;
grant execute on function public.customer_request_cancellation(uuid, text) to authenticated;

create or replace function public.admin_resolve_cancellation_request(
  p_request_id uuid,
  p_approve boolean,
  p_restore_status public.order_status default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_req public.cancellation_requests%rowtype;
  v_order public.orders%rowtype;
  v_restore public.order_status;
  v_used_manual_review boolean := false;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  -- Resolve order_id without locking cancellation_requests first, so we preserve
  -- canonical lock order: orders -> cancellation_requests.
  select cr.order_id into v_order_id
  from public.cancellation_requests cr
  where cr.id = p_request_id;

  if v_order_id is null then
    raise exception 'Pending cancellation request not found';
  end if;

  select * into v_order
  from public.orders
  where id = v_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  select * into v_req
  from public.cancellation_requests
  where id = p_request_id
  for update;

  if not found or v_req.status <> 'requested' then
    raise exception 'Pending cancellation request not found';
  end if;

  -- Reject if order is disputed or no longer in cancellation_requested so we never falsely
  -- restore status or write bogus audit rows.
  if v_order.status <> 'cancellation_requested' then
    raise exception 'Order is currently % and cannot be resolved via cancellation restoration', replace(v_order.status::text, '_', ' ');
  end if;

  if p_approve then
    update public.orders
    set status = 'cancelled',
        updated_at = now()
    where id = v_req.order_id
      and status = 'cancellation_requested';

    if not found then
      raise exception 'Order status changed concurrently; cancellation approval aborted';
    end if;

    update public.cancellation_requests
    set status = 'approved'::public.cancellation_status,
        needs_status_review = false,
        reviewed_by = auth.uid(),
        decided_at = now()
    where id = p_request_id;

    update public.runner_job_offers
    set status = 'cancelled'
    where order_id = v_req.order_id and status = 'available';

    update public.runner_tasks
    set status = 'cancelled'
    where order_id = v_req.order_id and status <> 'completed';

    insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
    values (
      v_req.order_id,
      auth.uid(),
      'order.cancellation_approved',
      jsonb_strip_nulls(jsonb_build_object(
        'request_id', p_request_id,
        'previous_status', v_req.previous_status,
        'restored_status', 'cancelled',
        'note', nullif(btrim(p_note), '')
      ))
    );
  else
    -- Prefer strictly server-captured previous_status when valid and restorable.
    if v_req.previous_status is not null
       and v_req.previous_status::text in (
         'submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection'
       ) then
      v_restore := v_req.previous_status;
    end if;

    -- Next, check correlated timeline history without guessing.
    if v_restore is null then
      select (e.event_details->>'old_status')::public.order_status
        into v_restore
      from public.marketplace_order_events e
      where e.order_id = v_req.order_id
        and e.event_type = 'order.cancellation_requested'
        and (
          e.event_details->>'request_id' = v_req.id::text
          or e.created_at between v_req.requested_at - interval '15 seconds' and v_req.requested_at + interval '15 seconds'
        )
        and e.event_details->>'old_status' in (
          'submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection'
        )
      order by
        (e.event_details->>'request_id' = v_req.id::text) desc,
        abs(extract(epoch from (e.created_at - v_req.requested_at))) asc
      limit 1;
    end if;

    -- Do NOT invent historical statuses: only accept explicit whitelisted p_restore_status
    -- when the historical row is flagged needs_status_review = true.
    if v_restore is null then
      if v_req.needs_status_review
         and p_restore_status is not null
         and p_restore_status::text in (
           'submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection'
         ) then
        v_restore := p_restore_status;
        v_used_manual_review := true;
      else
        raise exception 'Historical previous order status could not be verified; review timeline and provide an explicit valid restore status';
      end if;
    end if;

    update public.orders
    set status = v_restore,
        updated_at = now()
    where id = v_req.order_id
      and status = 'cancellation_requested';

    if not found then
      raise exception 'Order is no longer in cancellation_requested status; restoration aborted';
    end if;

    update public.cancellation_requests
    set status = 'denied'::public.cancellation_status,
        previous_status = coalesce(previous_status, v_restore),
        needs_status_review = false,
        reviewed_by = auth.uid(),
        decided_at = now()
    where id = p_request_id;

    insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
    values (
      v_req.order_id,
      auth.uid(),
      'order.cancellation_denied',
      jsonb_strip_nulls(jsonb_build_object(
        'request_id', p_request_id,
        'restored_status', v_restore,
        'manual_status_review', case when v_used_manual_review then true else null end,
        'note', nullif(btrim(p_note), '')
      ))
    );
  end if;

  insert into public.financial_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    case when p_approve then 'cancellation_approved' else 'cancellation_denied' end,
    'order',
    v_req.order_id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'request_id', p_request_id,
      'restored_status', case when p_approve then 'cancelled' else v_restore::text end,
      'manual_status_review', case when not p_approve and v_used_manual_review then true else null end,
      'note', nullif(btrim(p_note), '')
    ))
  );
end
$$;
revoke all on function public.admin_resolve_cancellation_request(uuid, boolean, public.order_status, text) from public, anon;
grant execute on function public.admin_resolve_cancellation_request(uuid, boolean, public.order_status, text) to authenticated;

-- ============================================================================
-- 2. SECURE OPAQUE HANDOVER QR REFERENCE & HARDENED OTP ARCHITECTURE
-- ============================================================================

alter table public.handover_challenges
  add column if not exists ref_hash text;

create unique index if not exists idx_handover_challenges_ref_hash
  on public.handover_challenges(ref_hash)
  where ref_hash is not null;

create or replace function public.create_handover_challenge(
  p_order_id uuid,
  p_stage public.handover_stage
)
returns table (
  otp_code text,
  handover_ref text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_ref text;
  v_order public.orders%rowtype;
  v_writer uuid;
  v_runner uuid;
  v_bytes bytea;
  v_number bigint;
  v_exp timestamptz := now() + interval '10 minutes';
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- Lock orders row first (canonical lock order: orders -> handover_challenges).
  select * into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.status in ('cancellation_requested', 'cancelled', 'disputed', 'expired', 'completed') then
    raise exception 'Handovers are disabled while order is %', replace(v_order.status::text, '_', ' ');
  end if;

  if exists (
    select 1 from public.handover_events he
    where he.order_id = p_order_id and he.stage = p_stage
  ) then
    raise exception 'This handover stage has already been verified';
  end if;

  select a.writer_id into v_writer
  from public.order_assignments a
  where a.order_id = p_order_id;

  select t.runner_id into v_runner
  from public.runner_tasks t
  where t.order_id = p_order_id
    and t.stage = p_stage
    and t.status not in ('cancelled', 'completed')
  order by t.created_at desc
  limit 1;

  if v_order.customer_id is null or v_writer is null or v_runner is null then
    raise exception 'This handover has not been assigned';
  end if;

  if (p_stage = 'customer_to_runner' and auth.uid() not in (v_order.customer_id, v_runner))
     or (p_stage in ('runner_to_writer', 'writer_to_runner') and auth.uid() not in (v_writer, v_runner))
     or (p_stage = 'runner_to_customer' and auth.uid() not in (v_order.customer_id, v_runner)) then
    raise exception 'You are not part of this handover';
  end if;

  if not exists (select 1 from private.user_roles r where r.user_id = v_runner and r.role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications d
       where d.user_id = v_runner and d.status = 'approved' and d.operational_status <> 'suspended'
     ) then
    raise exception 'Suspended or unapproved runners cannot participate in handover codes';
  end if;

  if p_stage = 'customer_to_runner' and v_order.status not in ('assigned', 'in_progress') then
    raise exception 'Order is not eligible for customer pickup handover';
  end if;
  if p_stage = 'runner_to_writer' then
    if v_order.status not in ('assigned', 'in_progress')
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = p_order_id and he.stage = 'customer_to_runner'
       ) then
      raise exception 'Customer pickup must be verified first';
    end if;
  end if;
  if p_stage = 'writer_to_runner' then
    if v_order.status <> 'ready_for_collection'
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = p_order_id and he.stage = 'runner_to_writer'
       ) then
      raise exception 'Writer must mark the work ready first';
    end if;
  end if;
  if p_stage = 'runner_to_customer' then
    if v_order.status <> 'out_for_delivery'
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = p_order_id and he.stage = 'writer_to_runner'
       ) then
      raise exception 'Writer handover must be verified first';
    end if;
  end if;

  v_bytes := extensions.gen_random_bytes(4);
  v_number := (get_byte(v_bytes, 0)::bigint * 16777216)
            + (get_byte(v_bytes, 1)::bigint * 65536)
            + (get_byte(v_bytes, 2)::bigint * 256)
            + get_byte(v_bytes, 3)::bigint;
  v_code := lpad((v_number % 1000000)::text, 6, '0');
  v_ref := 'echohv_' || encode(extensions.gen_random_bytes(16), 'hex');

  update public.handover_challenges hc
  set expires_at = now()
  where hc.order_id = p_order_id
    and hc.stage = p_stage
    and hc.verified_at is null
    and hc.expires_at > now();

  insert into public.handover_challenges(order_id, stage, created_by, code_hash, ref_hash, expires_at)
  values (
    p_order_id,
    p_stage,
    auth.uid(),
    encode(extensions.digest(convert_to(v_code, 'UTF8'), 'sha256'), 'hex'),
    encode(extensions.digest(convert_to(v_ref, 'UTF8'), 'sha256'),
    v_exp
  );

  return query select v_code, v_ref, v_exp;
end
$$;
revoke all on function public.create_handover_challenge(uuid, public.handover_stage) from public, anon;
grant execute on function public.create_handover_challenge(uuid, public.handover_stage) to authenticated;

create or replace function public.create_handover_code(
  p_order_id uuid,
  p_stage public.handover_stage
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_otp text;
begin
  select c.otp_code into v_otp
  from public.create_handover_challenge(p_order_id, p_stage) c;
  return v_otp;
end
$$;
revoke all on function public.create_handover_code(uuid, public.handover_stage) from public, anon;
grant execute on function public.create_handover_code(uuid, public.handover_stage) to authenticated;

create or replace function public.verify_handover_reference(p_ref text)
returns table (
  verified boolean,
  order_id uuid,
  stage public.handover_stage,
  next_order_status public.order_status
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_ref text := btrim(coalesce(p_ref, ''));
  v_ref_hash text;
  v_lookup_order_id uuid;
  v_order public.orders%rowtype;
  v_challenge public.handover_challenges%rowtype;
  v_writer uuid;
  v_runner uuid;
  v_is_authorized boolean := false;
  v_next_status public.order_status;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if length(v_clean_ref) < 16 or v_clean_ref !~ '^echohv_[0-9a-f]{32}$' then
    raise exception 'Invalid handover QR reference';
  end if;

  v_ref_hash := encode(extensions.digest(convert_to(v_clean_ref, 'UTF8'), 'sha256'), 'hex');

  -- Look up order_id without locking first, then acquire locks in canonical order:
  -- orders -> handover_challenges to prevent AB-BA deadlocks with admin_assign_runner / cancellations.
  select hc.order_id into v_lookup_order_id
  from public.handover_challenges hc
  where hc.ref_hash = v_ref_hash;

  if v_lookup_order_id is null then
    raise exception 'Handover QR reference was not found';
  end if;

  select * into v_order
  from public.orders o
  where o.id = v_lookup_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  select * into v_challenge
  from public.handover_challenges hc
  where hc.ref_hash = v_ref_hash
  for update;

  if not found then
    raise exception 'Handover QR reference was not found';
  end if;
  if v_challenge.verified_at is not null then
    raise exception 'This handover QR code has already been used';
  end if;
  if v_challenge.expires_at <= now() then
    raise exception 'This handover QR code has expired. Ask the other participant for a fresh code.';
  end if;
  if v_challenge.attempts >= 5 then
    raise exception 'Too many handover attempts; request a new code';
  end if;

  select a.writer_id into v_writer
  from public.order_assignments a
  where a.order_id = v_challenge.order_id;

  select t.runner_id into v_runner
  from public.runner_tasks t
  where t.order_id = v_challenge.order_id
    and t.stage = v_challenge.stage
    and t.status not in ('cancelled', 'completed')
  order by t.created_at desc
  limit 1;

  v_is_authorized :=
    v_order.customer_id is not null
    and v_writer is not null
    and v_runner is not null
    and (
      (v_challenge.stage = 'customer_to_runner' and auth.uid() in (v_order.customer_id, v_runner))
      or (v_challenge.stage in ('runner_to_writer', 'writer_to_runner') and auth.uid() in (v_writer, v_runner))
      or (v_challenge.stage = 'runner_to_customer' and auth.uid() in (v_order.customer_id, v_runner))
    );

  if not v_is_authorized then
    -- Commit attempt increment cleanly by returning false with NULL order/stage (no leakage).
    update public.handover_challenges
    set attempts = attempts + 1
    where id = v_challenge.id;

    return query select false, null::uuid, null::public.handover_stage, null::public.order_status;
    return;
  end if;

  if v_challenge.created_by = auth.uid() then
    raise exception 'Ask the other participant to confirm this handover';
  end if;

  if not exists (select 1 from private.user_roles r where r.user_id = v_runner and r.role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications d
       where d.user_id = v_runner and d.status = 'approved' and d.operational_status <> 'suspended'
     ) then
    raise exception 'Suspended or unapproved runners cannot verify handovers';
  end if;

  if v_order.status in ('cancellation_requested', 'cancelled', 'disputed', 'expired', 'completed') then
    raise exception 'Handovers are disabled while order is %', replace(v_order.status::text, '_', ' ');
  end if;

  if exists (
    select 1 from public.handover_events he
    where he.order_id = v_challenge.order_id and he.stage = v_challenge.stage
  ) then
    raise exception 'This handover stage has already been verified';
  end if;

  if v_challenge.stage = 'customer_to_runner' and v_order.status not in ('assigned', 'in_progress') then
    raise exception 'Order is not eligible for customer pickup verification';
  end if;
  if v_challenge.stage = 'runner_to_writer' then
    if v_order.status not in ('assigned', 'in_progress')
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = v_challenge.order_id and he.stage = 'customer_to_runner'
       ) then
      raise exception 'Customer pickup must be verified first';
    end if;
  end if;
  if v_challenge.stage = 'writer_to_runner' then
    if v_order.status <> 'ready_for_collection'
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = v_challenge.order_id and he.stage = 'runner_to_writer'
       ) then
      raise exception 'Writer must mark the work ready first';
    end if;
  end if;
  if v_challenge.stage = 'runner_to_customer' then
    if v_order.status <> 'out_for_delivery'
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = v_challenge.order_id and he.stage = 'writer_to_runner'
       ) then
      raise exception 'Writer handover must be verified first';
    end if;
    if v_order.financially_cleared_at is null then
      raise exception 'Complete the outstanding customer payment before final handover';
    end if;
  end if;

  update public.handover_challenges
  set verified_at = now()
  where id = v_challenge.id;

  insert into public.handover_events(order_id, customer_id, stage, actor_id, verification_method)
  values (v_challenge.order_id, v_order.customer_id, v_challenge.stage, auth.uid(), 'qr_opaque');

  update public.runner_tasks
  set status = 'completed',
      completed_at = now()
  where order_id = v_challenge.order_id
    and stage = v_challenge.stage
    and status <> 'cancelled';

  if v_challenge.stage = 'writer_to_runner' then
    update public.orders
    set status = 'out_for_delivery',
        updated_at = now()
    where id = v_challenge.order_id and status = 'ready_for_collection';

    if not found then
      raise exception 'Order is no longer ready for return pickup';
    end if;
  elsif v_challenge.stage = 'runner_to_customer' then
    update public.orders
    set status = 'completed',
        updated_at = now()
    where id = v_challenge.order_id and status = 'out_for_delivery';

    if not found then
      raise exception 'Order is no longer out for delivery';
    end if;
  end if;

  select o.status into v_next_status from public.orders o where o.id = v_challenge.order_id;
  return query select true, v_challenge.order_id, v_challenge.stage, v_next_status;
end
$$;
revoke all on function public.verify_handover_reference(text) from public, anon;
grant execute on function public.verify_handover_reference(text) to authenticated;

-- Align legacy 6-digit OTP verification with hardened state/expiry/lock rules.
create or replace function public.verify_handover_code(
  p_order_id uuid,
  p_stage public.handover_stage,
  p_code text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_challenge public.handover_challenges%rowtype;
  v_writer uuid;
  v_runner uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- Canonical lock order: orders -> handover_challenges
  select * into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  select a.writer_id into v_writer
  from public.order_assignments a
  where a.order_id = p_order_id;

  select t.runner_id into v_runner
  from public.runner_tasks t
  where t.order_id = p_order_id
    and t.stage = p_stage
    and t.status not in ('cancelled', 'completed')
  order by t.created_at desc
  limit 1;

  if v_order.customer_id is null or v_writer is null or v_runner is null then
    raise exception 'This handover has not been assigned';
  end if;

  if (p_stage = 'customer_to_runner' and auth.uid() not in (v_order.customer_id, v_runner))
     or (p_stage in ('runner_to_writer', 'writer_to_runner') and auth.uid() not in (v_writer, v_runner))
     or (p_stage = 'runner_to_customer' and auth.uid() not in (v_order.customer_id, v_runner)) then
    raise exception 'You are not part of this handover';
  end if;

  if not exists (select 1 from private.user_roles r where r.user_id = v_runner and r.role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications d
       where d.user_id = v_runner and d.status = 'approved' and d.operational_status <> 'suspended'
     ) then
    raise exception 'Suspended or unapproved runners cannot verify handovers';
  end if;

  if v_order.status in ('cancellation_requested', 'cancelled', 'disputed', 'expired', 'completed') then
    raise exception 'Handovers are disabled while order is %', replace(v_order.status::text, '_', ' ');
  end if;

  if exists (
    select 1 from public.handover_events he
    where he.order_id = p_order_id and he.stage = p_stage
  ) then
    raise exception 'This handover stage has already been verified';
  end if;

  if p_stage = 'customer_to_runner' and v_order.status not in ('assigned', 'in_progress') then
    raise exception 'Order is not eligible for customer pickup verification';
  end if;
  if p_stage = 'runner_to_writer' then
    if v_order.status not in ('assigned', 'in_progress')
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = p_order_id and he.stage = 'customer_to_runner'
       ) then
      raise exception 'Customer pickup must be verified first';
    end if;
  end if;
  if p_stage = 'writer_to_runner' then
    if v_order.status <> 'ready_for_collection'
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = p_order_id and he.stage = 'runner_to_writer'
       ) then
      raise exception 'Writer must mark the work ready first';
    end if;
  end if;
  if p_stage = 'runner_to_customer' then
    if v_order.status <> 'out_for_delivery'
       or not exists (
         select 1 from public.handover_events he
         where he.order_id = p_order_id and he.stage = 'writer_to_runner'
       ) then
      raise exception 'Writer handover must be verified first';
    end if;
    if v_order.financially_cleared_at is null then
      raise exception 'Complete the outstanding customer payment before final handover';
    end if;
  end if;

  select * into v_challenge
  from public.handover_challenges hc
  where hc.order_id = p_order_id
    and hc.stage = p_stage
    and hc.verified_at is null
  order by hc.created_at desc
  limit 1
  for update;

  if not found or v_challenge.expires_at <= now() or v_challenge.created_by = auth.uid() then
    raise exception 'Ask the other participant for a current handover code';
  end if;
  if v_challenge.attempts >= 5 then
    raise exception 'Too many code attempts; request a new code';
  end if;
  if v_challenge.code_hash <> encode(extensions.digest(convert_to(coalesce(p_code, ''), 'UTF8'), 'sha256'), 'hex') then
    update public.handover_challenges
    set attempts = attempts + 1
    where id = v_challenge.id;
    return false;
  end if;

  update public.handover_challenges
  set verified_at = now()
  where id = v_challenge.id;

  insert into public.handover_events(order_id, customer_id, stage, actor_id, verification_method)
  values (p_order_id, v_order.customer_id, p_stage, auth.uid(), 'qr_otp');

  update public.runner_tasks
  set status = 'completed',
      completed_at = now()
  where order_id = p_order_id
    and stage = p_stage
    and status <> 'cancelled';

  if p_stage = 'writer_to_runner' then
    update public.orders
    set status = 'out_for_delivery',
        updated_at = now()
    where id = p_order_id and status = 'ready_for_collection';

    if not found then
      raise exception 'Order is no longer ready for return pickup';
    end if;
  elsif p_stage = 'runner_to_customer' then
    update public.orders
    set status = 'completed',
        updated_at = now()
    where id = p_order_id and status = 'out_for_delivery';

    if not found then
      raise exception 'Order is no longer out for delivery';
    end if;
  end if;

  return true;
end
$$;
revoke all on function public.verify_handover_code(uuid, public.handover_stage, text) from public, anon;
grant execute on function public.verify_handover_code(uuid, public.handover_stage, text) to authenticated;
