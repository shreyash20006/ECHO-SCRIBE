-- Let approved writers quote matching, unassigned student requests.
-- Existing order_offers remain the Admin-directed fixed-price workflow.

create table if not exists public.writer_quotes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  writer_id uuid not null references auth.users(id) on delete cascade,
  quote_paise bigint not null check (quote_paise > 0 and quote_paise <= 100000000),
  expected_completion_hours integer not null check (expected_completion_hours between 1 and 720),
  status text not null default 'pending' check (status in ('pending','selected','rejected','withdrawn')),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, writer_id)
);

alter table public.writer_quotes enable row level security;
drop policy if exists writer_quotes_read_participants on public.writer_quotes;
create policy writer_quotes_read_participants on public.writer_quotes
  for select to authenticated
  using (
    writer_id = (select auth.uid())
    or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid()))
    or private.is_admin()
  );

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
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'writer')
     or not exists (select 1 from public.writer_applications a where a.user_id = auth.uid() and a.status = 'approved' and a.availability <> 'unavailable') then
    raise exception 'Approved, available writer access required';
  end if;

  return query
  select o.id, c.name, t.name, coalesce(s.name, o.subject_text, 'Subject not listed'),
         o.page_count, o.deadline_at, o.instructions, o.pickup_location
  from public.orders o
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  join public.writer_applications a on a.user_id = auth.uid() and a.status = 'approved'
  where o.status = 'submitted'
    and o.deadline_at > now()
    and a.availability <> 'unavailable'
    and o.page_count <= a.weekly_page_capacity
    and (cardinality(a.course_names) = 0 or c.name = any(a.course_names))
    and (cardinality(a.subject_names) = 0 or coalesce(s.name, o.subject_text, 'Subject not listed') = any(a.subject_names));
end
$function$;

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
  v_order_status public.order_status;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_quote_rupees is null or p_quote_rupees <= 0 or p_quote_rupees > 1000000 then
    raise exception 'Enter a valid quote';
  end if;
  if p_expected_completion_hours is null or p_expected_completion_hours < 1 or p_expected_completion_hours > 720 then
    raise exception 'Enter an expected completion time from 1 to 720 hours';
  end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'writer')
     or not exists (select 1 from public.writer_applications a where a.user_id = auth.uid() and a.status = 'approved' and a.availability <> 'unavailable') then
    raise exception 'Approved, available writer access required';
  end if;

  select o.status into v_order_status from public.orders o where o.id = p_order_id for update;
  if not found or v_order_status <> 'submitted' then raise exception 'This request is no longer available'; end if;
  if not exists (select 1 from public.writer_available_requests() r where r.order_id = p_order_id) then
    raise exception 'This request does not match your approved writer profile';
  end if;

  insert into public.writer_quotes(order_id, writer_id, quote_paise, expected_completion_hours, status, expires_at, updated_at)
  values (p_order_id, auth.uid(), round(p_quote_rupees * 100)::bigint, p_expected_completion_hours, 'pending', now() + interval '48 hours', now())
  on conflict (order_id, writer_id) do update
    set quote_paise = excluded.quote_paise,
        expected_completion_hours = excluded.expected_completion_hours,
        status = 'pending', expires_at = excluded.expires_at, updated_at = now()
    where public.writer_quotes.status in ('pending','rejected','withdrawn')
  returning id into v_quote_id;

  if v_quote_id is null then raise exception 'Your quote has already been selected'; end if;
  return v_quote_id;
end
$function$;

create or replace function public.customer_order_quotes(p_order_id uuid)
returns table (
  quote_id uuid,
  writer_id uuid,
  writer_name text,
  writer_college text,
  writer_languages text,
  writer_experience text,
  quote_paise bigint,
  expected_completion_hours integer,
  expires_at timestamptz,
  status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not exists (select 1 from public.orders o where o.id = p_order_id and o.customer_id = auth.uid()) then
    raise exception 'Order not found';
  end if;

  return query
  select q.id, q.writer_id, coalesce(a.full_name, 'Approved writer'), a.college_name,
         a.languages, a.writing_experience, q.quote_paise, q.expected_completion_hours,
         q.expires_at, q.status
  from public.writer_quotes q
  join public.writer_applications a on a.user_id = q.writer_id and a.status = 'approved'
  where q.order_id = p_order_id and q.status in ('pending','selected')
    and (q.status = 'selected' or q.expires_at > now())
  order by q.created_at;
end
$function$;

create or replace function public.customer_select_writer_quote(p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_quote public.writer_quotes%rowtype;
  v_settings public.marketplace_finance_settings%rowtype;
  v_subtotal bigint;
  v_commission bigint;
  v_runner bigint;
  v_writer bigint;
  v_total bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select o.* into v_order
  from public.orders o
  join public.writer_quotes q on q.order_id = o.id
  where q.id = p_quote_id and o.customer_id = auth.uid()
  for update of o;
  if not found or v_order.status <> 'submitted' then raise exception 'This order can no longer select a writer'; end if;

  select q.* into v_quote from public.writer_quotes q
  where q.id = p_quote_id and q.order_id = v_order.id and q.status = 'pending' and q.expires_at > now()
  for update;
  if not found then raise exception 'This writer quote has expired or was already used'; end if;

  select * into v_settings from public.marketplace_finance_settings where id = true;
  if not found then raise exception 'Marketplace finance settings are missing'; end if;
  v_subtotal := v_quote.quote_paise;
  v_commission := (v_subtotal * v_settings.platform_commission_bps + 5000) / 10000;
  v_writer := v_subtotal - v_commission;
  if v_writer <= 0 then raise exception 'Quote is too small for the configured commission'; end if;
  v_runner := v_settings.runner_fee_paise;
  v_total := v_subtotal + v_runner;

  insert into public.order_assignments(order_id, customer_id, writer_id)
  values (v_order.id, v_order.customer_id, v_quote.writer_id);

  update public.writer_quotes set status = 'selected', updated_at = now() where id = v_quote.id;
  update public.writer_quotes set status = 'rejected', updated_at = now()
    where order_id = v_order.id and id <> v_quote.id and status = 'pending';
  update public.orders set
    estimated_quote = v_subtotal::numeric / 100,
    final_quote = v_subtotal::numeric / 100,
    service_subtotal_paise = v_subtotal,
    platform_commission_paise = v_commission,
    platform_commission_bps = v_settings.platform_commission_bps,
    runner_fee_paise = v_runner,
    writer_earning_paise = v_writer,
    advance_percent = v_settings.advance_percent,
    total_amount_paise = v_total,
    commercial_terms_snapshot = jsonb_build_object(
      'version', 1, 'currency', 'INR', 'service_subtotal_paise', v_subtotal,
      'platform_commission_bps', v_settings.platform_commission_bps,
      'platform_commission_paise', v_commission, 'writer_earning_paise', v_writer,
      'runner_fee_paise', v_runner, 'advance_percent', v_settings.advance_percent,
      'writer_quote_id', v_quote.id, 'captured_at', now()
    ),
    financially_cleared_at = null,
    status = 'quoted',
    updated_at = now()
  where id = v_order.id;
  return v_order.id;
end
$function$;

revoke all on function public.writer_available_requests() from public, anon;
revoke all on function public.writer_submit_quote(uuid,numeric,integer) from public, anon;
revoke all on function public.customer_order_quotes(uuid) from public, anon;
revoke all on function public.customer_select_writer_quote(uuid) from public, anon;
grant execute on function public.writer_available_requests() to authenticated;
grant execute on function public.writer_submit_quote(uuid,numeric,integer) to authenticated;
grant execute on function public.customer_order_quotes(uuid) to authenticated;
grant execute on function public.customer_select_writer_quote(uuid) to authenticated;
