-- Repair writer wildcard matching ("Everything"), complete notification routing across
-- Student / Writer / Runner / Admin, and allow Admin COD approval on writer-assigned orders.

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
       where a.user_id = auth.uid() and a.status = 'approved' and a.availability <> 'unavailable'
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
  join public.writer_applications a on a.user_id = auth.uid() and a.status = 'approved'
  where o.status = 'submitted'
    and o.deadline_at > now()
    and a.availability <> 'unavailable'
    and o.page_count <= coalesce(nullif(a.weekly_page_capacity, 0), 1000)
    and (
      coalesce(cardinality(a.course_names), 0) = 0
      or exists (
        select 1 from unnest(a.course_names) cn
        where private.normalize_match_token(cn) in (
          private.normalize_match_token(c.name),
          private.normalize_match_token(c.code),
          'all', 'any', 'everything', 'allcourses', 'anycourse'
        )
      )
    )
    and (
      coalesce(cardinality(a.subject_names), 0) = 0
      or exists (
        select 1 from unnest(a.subject_names) sn
        where private.normalize_match_token(sn) in (
          private.normalize_match_token(coalesce(s.name, o.subject_text, 'Subject not listed')),
          'all', 'any', 'everything', 'allsubjects', 'anysubject'
        )
        or position(private.normalize_match_token(sn) in private.normalize_match_token(coalesce(s.name, o.subject_text, ''))) > 0
      )
    );
end
$$;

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
end
$$;

create or replace function public.create_razorpay_payment_attempt(
  p_customer_id uuid,
  p_order_id uuid,
  p_payment_type text,
  p_idempotency_key text
)
returns table (
  id uuid,
  amount_paise bigint,
  currency text,
  payment_type text,
  razorpay_order_id text,
  status text,
  receipt text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_total bigint;
  v_paid bigint;
  v_amount bigint;
  v_receipt text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if p_payment_type not in ('advance', 'full', 'balance', 'cod_advance')
     or length(coalesce(p_idempotency_key, '')) not between 12 and 128 then
    raise exception 'Invalid payment request';
  end if;

  select o.*
    into v_order
  from public.orders o
  where o.id = p_order_id
    and o.customer_id = p_customer_id
  for update;

  if not found or v_order.quote_confirmed_at is null or v_order.total_amount_paise is null then
    raise exception 'A confirmed final quote is required before payment';
  end if;
  if v_order.status not in ('quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery') then
    raise exception 'Order is not eligible for payment';
  end if;

  v_total := v_order.total_amount_paise;
  select coalesce(sum(p.amount_paise), 0)::bigint
    into v_paid
  from public.payments p
  where p.order_id = p_order_id
    and p.status = 'captured';

  if p_payment_type in ('advance', 'cod_advance') then
    if v_paid > 0 or exists (
      select 1 from public.payments p
      where p.order_id = p_order_id
        and p.status in ('created', 'pending', 'authorized')
    ) then
      raise exception 'An advance or payment attempt already exists';
    end if;
    if p_payment_type = 'cod_advance' and not (v_order.cod_approved and v_order.payment_mode = 'cod') then
      raise exception 'Cash on delivery has not been approved';
    end if;
    if p_payment_type = 'advance' and v_order.payment_mode = 'cod' then
      raise exception 'Choose the approved COD advance option';
    end if;
    v_amount := (v_total * coalesce(v_order.advance_percent, 30) + 50) / 100;
  elsif p_payment_type = 'balance' then
    if v_order.status not in ('ready_for_collection', 'out_for_delivery') then
      raise exception 'Remaining payment is available at final handover';
    end if;
    if v_paid <= 0 then
      raise exception 'No captured advance payment exists';
    end if;
    v_amount := greatest(v_total - v_paid, 0);
  else
    if v_order.payment_mode = 'cod' and not v_order.cod_approved then
      raise exception 'Cash on delivery has not been approved';
    end if;
    v_amount := greatest(v_total - v_paid, 0);
  end if;

  if v_amount <= 0 then
    raise exception 'This order has no online balance due';
  end if;

  select p.*
    into v_payment
  from public.payments p
  where p.idempotency_key = p_idempotency_key;

  if found then
    if v_payment.order_id <> p_order_id
       or v_payment.customer_id <> p_customer_id
       or v_payment.payment_type <> p_payment_type then
      raise exception 'Idempotency key was already used for another payment';
    end if;
    return query
    select v_payment.id, v_payment.amount_paise, v_payment.currency, v_payment.payment_type,
           v_payment.razorpay_order_id, v_payment.status, v_payment.receipt;
    return;
  end if;

  if exists (
    select 1 from public.payments p
    where p.order_id = p_order_id
      and p.status in ('created', 'pending', 'authorized')
  ) then
    raise exception 'A payment attempt is already in progress';
  end if;

  v_receipt := 'echo_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.payments (order_id, customer_id, payment_type, amount_paise, idempotency_key, receipt)
  values (p_order_id, p_customer_id, p_payment_type, v_amount, p_idempotency_key, v_receipt)
  returning * into v_payment;

  return query
  select v_payment.id, v_payment.amount_paise, v_payment.currency, v_payment.payment_type,
         v_payment.razorpay_order_id, v_payment.status, v_payment.receipt;
end
$$;

