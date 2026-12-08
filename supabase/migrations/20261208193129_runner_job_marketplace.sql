-- One runner accepts the whole order's four handovers, preserving the agreed
-- single ₹20 runner earning per completed order.
create table if not exists public.runner_job_offers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  runner_id uuid references auth.users(id),
  status text not null default 'available' check (status in ('available','claimed','cancelled')),
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
alter table public.runner_job_offers enable row level security;

create or replace function public.runner_ensure_job_offer(p_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_order public.orders%rowtype; v_required bigint; v_paid bigint;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.status not in ('assigned','in_progress','ready_for_collection','out_for_delivery') then return; end if;
  if not exists (select 1 from public.order_assignments a where a.order_id = p_order_id) then return; end if;
  if coalesce(v_order.total_amount_paise,0) <= 0 or coalesce(v_order.advance_percent,0) <= 0 then return; end if;
  v_required := ceil(v_order.total_amount_paise::numeric * v_order.advance_percent / 100)::bigint;
  select coalesce(sum(p.amount_paise),0) into v_paid from public.payments p
    where p.order_id = p_order_id and p.status = 'captured';
  if v_paid < v_required then return; end if;
  insert into public.runner_job_offers(order_id) values (p_order_id)
  on conflict (order_id) do nothing;
exception when others then
  -- Payment capture/order updates must not fail if job-offer creation needs repair.
  raise warning 'Runner job offer was not created for order %', p_order_id;
end
$function$;

create or replace function public.runner_offer_after_order_change()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.runner_ensure_job_offer(new.id);
  return new;
end
$function$;

create or replace function public.runner_offer_after_payment_change()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status = 'captured' and old.status is distinct from new.status then
    perform public.runner_ensure_job_offer(new.order_id);
  end if;
  return new;
end
$function$;

create or replace function public.runner_offer_after_assignment()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.runner_ensure_job_offer(new.order_id);
  return new;
end
$function$;

drop trigger if exists runner_offer_on_order_update on public.orders;
create trigger runner_offer_on_order_update after update of status on public.orders
for each row when (old.status is distinct from new.status)
execute function public.runner_offer_after_order_change();

drop trigger if exists runner_offer_on_payment_capture on public.payments;
create trigger runner_offer_on_payment_capture after update of status on public.payments
for each row execute function public.runner_offer_after_payment_change();

drop trigger if exists runner_offer_on_assignment on public.order_assignments;
create trigger runner_offer_on_assignment after insert on public.order_assignments
for each row execute function public.runner_offer_after_assignment();

create or replace function public.runner_available_jobs()
returns table (
  offer_id uuid,
  order_id uuid,
  course_name text,
  term_name text,
  subject_name text,
  page_count integer,
  deadline_at timestamptz,
  pickup_location text,
  writer_location text,
  runner_fee_paise bigint
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (select 1 from public.delivery_partner_applications a where a.user_id = auth.uid() and a.status = 'approved') then
    raise exception 'Approved runner access required';
  end if;
  return query
  select f.id,o.id,c.name,t.name,coalesce(s.name,o.subject_text,'Subject not listed'),o.page_count,
         o.deadline_at,o.pickup_location,wa.college_name,coalesce(o.runner_fee_paise,0)
  from public.runner_job_offers f
  join public.orders o on o.id = f.order_id
  join public.order_assignments a on a.order_id = o.id
  join public.writer_applications wa on wa.user_id = a.writer_id
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  where f.status = 'available' and o.deadline_at > now()
    and not exists (select 1 from public.runner_job_offers claimed where claimed.order_id = o.id and claimed.status = 'claimed');
end
$function$;

create or replace function public.runner_claim_job(p_offer_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_offer public.runner_job_offers%rowtype; v_order public.orders%rowtype; v_required bigint; v_paid bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (select 1 from public.delivery_partner_applications a where a.user_id = auth.uid() and a.status = 'approved') then
    raise exception 'Approved runner access required';
  end if;
  select * into v_offer from public.runner_job_offers where id = p_offer_id and status = 'available' for update;
  if not found then raise exception 'This runner job was already claimed or is no longer available'; end if;
  select * into v_order from public.orders where id = v_offer.order_id for update;
  if v_order.status not in ('assigned','in_progress','ready_for_collection','out_for_delivery') then raise exception 'Order is not eligible for delivery'; end if;
  v_required := ceil(v_order.total_amount_paise::numeric * v_order.advance_percent / 100)::bigint;
  select coalesce(sum(p.amount_paise),0) into v_paid from public.payments p where p.order_id = v_order.id and p.status = 'captured';
  if v_required <= 0 or v_paid < v_required then raise exception 'Required advance payment is not verified'; end if;
  if exists (select 1 from public.runner_tasks t where t.order_id = v_offer.order_id and t.runner_id <> auth.uid() and t.status <> 'cancelled') then
    raise exception 'Admin has already assigned a different runner to this order';
  end if;
  update public.runner_job_offers set status = 'claimed', runner_id = auth.uid(), claimed_at = now() where id = v_offer.id;
  insert into public.runner_tasks(order_id,customer_id,runner_id,stage)
  values
    (v_order.id,v_order.customer_id,auth.uid(),'customer_to_runner'),
    (v_order.id,v_order.customer_id,auth.uid(),'runner_to_writer'),
    (v_order.id,v_order.customer_id,auth.uid(),'writer_to_runner'),
    (v_order.id,v_order.customer_id,auth.uid(),'runner_to_customer')
  on conflict (order_id,stage) do nothing;
  if exists (select 1 from public.runner_tasks t where t.order_id = v_order.id and t.runner_id <> auth.uid() and t.status <> 'cancelled') then
    raise exception 'Order task ownership changed; ask Admin to review';
  end if;
  return v_offer.order_id;
end
$function$;

revoke all on function public.runner_ensure_job_offer(uuid) from public,anon,authenticated;
revoke all on function public.runner_offer_after_order_change() from public,anon,authenticated;
revoke all on function public.runner_offer_after_payment_change() from public,anon,authenticated;
revoke all on function public.runner_offer_after_assignment() from public,anon,authenticated;
revoke all on function public.runner_available_jobs() from public,anon;
revoke all on function public.runner_claim_job(uuid) from public,anon;
grant execute on function public.runner_available_jobs() to authenticated;
grant execute on function public.runner_claim_job(uuid) to authenticated;
