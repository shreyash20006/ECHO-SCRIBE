-- Repair runner application review, task availability, and event access.
-- Existing records and the legacy pending_verification status remain compatible.

alter table public.delivery_partner_applications
  add column if not exists operational_status text not null default 'inactive'
    check (operational_status in ('active','inactive','suspended')),
  add column if not exists is_available boolean not null default false;

update public.delivery_partner_applications
set operational_status = case when status = 'approved' then 'active' else 'inactive' end
where operational_status = 'inactive' and status = 'approved';

alter table public.delivery_partner_applications
  drop constraint if exists delivery_partner_applications_status_check;
alter table public.delivery_partner_applications
  add constraint delivery_partner_applications_status_check
  check (status in ('pending_verification','pending_review','changes_requested','approved','rejected'));

drop policy if exists delivery_applications_insert_owner on public.delivery_partner_applications;
create policy delivery_applications_insert_owner on public.delivery_partner_applications
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status in ('pending_verification','pending_review'));

create table if not exists public.application_review_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.delivery_partner_applications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  admin_id uuid not null references auth.users(id),
  previous_status text not null,
  new_status text not null check (new_status in ('approved','rejected','changes_requested')),
  reason text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists application_review_events_user_created_idx
  on public.application_review_events(user_id, created_at desc);
create index if not exists application_review_events_application_created_idx
  on public.application_review_events(application_id, created_at desc);
alter table public.application_review_events enable row level security;
drop policy if exists application_review_events_read_owner_admin on public.application_review_events;
create policy application_review_events_read_owner_admin on public.application_review_events
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
revoke all on public.application_review_events from anon, authenticated;
grant select on public.application_review_events to authenticated;

create or replace function public.admin_review_delivery_application(
  p_application_id uuid, p_decision text, p_reason text default null
) returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_app public.delivery_partner_applications%rowtype;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_decision not in ('approved','rejected','changes_requested') then raise exception 'Invalid application decision'; end if;
  if p_decision in ('rejected','changes_requested') and nullif(btrim(p_reason),'') is null then
    raise exception 'A reason is required for this decision';
  end if;
  select * into v_app from public.delivery_partner_applications where id = p_application_id for update;
  if not found then raise exception 'Runner application not found'; end if;
  if v_app.status not in ('pending_review','pending_verification','changes_requested') then
    raise exception 'Runner application is not awaiting review';
  end if;
  insert into public.application_review_events(application_id,user_id,admin_id,previous_status,new_status,reason)
  values(v_app.id,v_app.user_id,auth.uid(),v_app.status,p_decision,nullif(btrim(p_reason),''));
  update public.delivery_partner_applications
  set status = p_decision,
      reviewed_by = auth.uid(), reviewed_at = now(),
      operational_status = case when p_decision = 'approved' then 'active' else 'inactive' end,
      is_available = case when p_decision = 'approved' then is_available else false end
  where id = v_app.id;
  if p_decision = 'approved' then
    insert into private.user_roles(user_id,role) values(v_app.user_id,'runner'::public.app_role) on conflict do nothing;
  else
    delete from private.user_roles where user_id = v_app.user_id and role = 'runner'::public.app_role;
  end if;
end
$function$;
revoke all on function public.admin_review_delivery_application(uuid,text,text) from public,anon;
grant execute on function public.admin_review_delivery_application(uuid,text,text) to authenticated;

create or replace function public.runner_set_availability(p_available boolean)
returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.delivery_partner_applications
    set is_available = p_available
    where user_id = auth.uid() and status = 'approved' and operational_status = 'active';
  if not found then raise exception 'Only an active, approved runner can change availability'; end if;
  return p_available;
end
$function$;
revoke all on function public.runner_set_availability(boolean) from public,anon;
grant execute on function public.runner_set_availability(boolean) to authenticated;

create table if not exists public.runner_operational_events (
  id uuid primary key default gen_random_uuid(),
  runner_id uuid not null references auth.users(id) on delete cascade,
  admin_id uuid not null references auth.users(id),
  previous_status text not null,
  new_status text not null check (new_status in ('active','inactive','suspended')),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists runner_operational_events_user_created_idx
  on public.runner_operational_events(runner_id,created_at desc);
alter table public.runner_operational_events enable row level security;
drop policy if exists runner_operational_events_admin_read on public.runner_operational_events;
create policy runner_operational_events_admin_read on public.runner_operational_events
  for select to authenticated using (private.is_admin());
revoke all on public.runner_operational_events from anon,authenticated;
grant select on public.runner_operational_events to authenticated;

create or replace function public.admin_set_runner_operational_status(
  p_runner_id uuid, p_status text, p_reason text default null
) returns void language plpgsql security definer set search_path = ''
as $function$
declare v_previous text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_status not in ('active','inactive','suspended') then raise exception 'Invalid runner operational status'; end if;
  select operational_status into v_previous from public.delivery_partner_applications
    where user_id = p_runner_id and status = 'approved' for update;
  if not found then raise exception 'Approved runner not found'; end if;
  update public.delivery_partner_applications set operational_status = p_status,
    is_available = case when p_status = 'active' then is_available else false end
    where user_id = p_runner_id and status = 'approved';
  insert into public.runner_operational_events(runner_id,admin_id,previous_status,new_status,reason)
    values(p_runner_id,auth.uid(),v_previous,p_status,nullif(btrim(p_reason),''));
end
$function$;
revoke all on function public.admin_set_runner_operational_status(uuid,text,text) from public,anon;
grant execute on function public.admin_set_runner_operational_status(uuid,text,text) to authenticated;

create or replace function public.runner_available_jobs()
returns table (
  offer_id uuid, order_id uuid, course_name text, term_name text, subject_name text,
  page_count integer, deadline_at timestamptz, pickup_location text,
  writer_location text, runner_fee_paise bigint
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (select 1 from public.delivery_partner_applications a
       where a.user_id = auth.uid() and a.status = 'approved'
         and a.operational_status = 'active' and a.is_available) then
    raise exception 'Approved, active and available runner access required';
  end if;
  return query
  select f.id,o.id,c.name,t.name,coalesce(s.name,o.subject_text,'Subject not listed'),
         o.page_count,o.deadline_at,o.pickup_location,wa.college_name,coalesce(o.runner_fee_paise,0)
  from public.runner_job_offers f
  join public.orders o on o.id = f.order_id
  join public.order_assignments a on a.order_id = o.id
  left join public.writer_applications wa on wa.user_id = a.writer_id
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  where f.status = 'available' and o.deadline_at > now();
end
$function$;

create or replace function public.runner_claim_job(p_offer_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_offer public.runner_job_offers%rowtype; v_order public.orders%rowtype; v_required bigint; v_paid bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (select 1 from public.delivery_partner_applications a
       where a.user_id = auth.uid() and a.status = 'approved'
         and a.operational_status = 'active' and a.is_available) then
    raise exception 'Approved, active and available runner access required';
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
  values (v_order.id,v_order.customer_id,auth.uid(),'customer_to_runner'),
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

-- RLS used uncorrelated inner-column comparisons, which could reveal other orders' events.
drop policy if exists marketplace_order_events_read_participants on public.marketplace_order_events;
create policy marketplace_order_events_read_participants on public.marketplace_order_events
  for select to authenticated using (
    private.is_admin()
    or exists (select 1 from public.orders o where o.id = marketplace_order_events.order_id and o.customer_id = (select auth.uid()))
    or exists (select 1 from public.order_assignments a where a.order_id = marketplace_order_events.order_id and a.writer_id = (select auth.uid()))
    or exists (select 1 from public.runner_tasks t where t.order_id = marketplace_order_events.order_id and t.runner_id = (select auth.uid()))
  );

-- Application decisions share the in-app inbox and Realtime feed without an order_id.
create or replace function public.my_marketplace_notifications()
returns table(notification_id uuid,order_id uuid,title text,body text,created_at timestamptz,read_at timestamptz)
language sql stable security definer set search_path = ''
as $function$
  select n.id,n.order_id,n.title,n.body,n.created_at,n.read_at
  from public.marketplace_notifications n where n.user_id = auth.uid()
  union all
  select e.id,null::uuid,
    case e.new_status when 'approved' then 'Runner application approved'
      when 'rejected' then 'Runner application update' else 'Changes requested for runner application' end,
    case when e.reason is null then 'Your application status is now ' || replace(e.new_status,'_',' ') || '.' else e.reason end,
    e.created_at,e.read_at
  from public.application_review_events e where e.user_id = auth.uid()
  order by created_at desc limit 50
$function$;

create or replace function public.mark_marketplace_notification_read(p_notification_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  update public.marketplace_notifications set read_at = coalesce(read_at,now())
    where id = p_notification_id and user_id = auth.uid();
  if found then return true; end if;
  update public.application_review_events set read_at = coalesce(read_at,now())
    where id = p_notification_id and user_id = auth.uid();
  return found;
end
$function$;
revoke all on function public.my_marketplace_notifications() from public,anon;
revoke all on function public.mark_marketplace_notification_read(uuid) from public,anon;
grant execute on function public.my_marketplace_notifications() to authenticated;
grant execute on function public.mark_marketplace_notification_read(uuid) to authenticated;

create or replace function public.create_marketplace_event_notifications()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_customer_id uuid; v_title text; v_body text;
begin
  select customer_id into v_customer_id from public.orders where id = new.order_id;
  v_title := replace(initcap(replace(new.event_type,'.',' ')),'_',' ');
  v_body := 'Order ' || left(new.order_id::text,8) || ' has a new update.';
  insert into public.marketplace_notifications(event_id,user_id,order_id,title,body)
  select distinct new.id,recipients.user_id,new.order_id,v_title,v_body
  from (
    select v_customer_id as user_id
    union all select a.writer_id from public.order_assignments a where a.order_id = new.order_id
    union all select t.runner_id from public.runner_tasks t where t.order_id = new.order_id and t.status <> 'cancelled'
    union all select r.user_id from private.user_roles r where r.role = 'admin'
    union all select r.user_id from private.user_roles r
      join public.delivery_partner_applications d on d.user_id = r.user_id
      where new.event_type = 'runner_job.available' and r.role = 'runner'
        and d.status = 'approved' and d.operational_status = 'active' and d.is_available
  ) recipients
  where recipients.user_id is not null and recipients.user_id is distinct from new.actor_id
  on conflict(event_id,user_id) do nothing;
  return new;
end
$function$;

create or replace function public.log_runner_job_offer_event()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status = 'available' then
    insert into public.marketplace_order_events(order_id,actor_id,event_type,event_details)
    values(new.order_id,null,'runner_job.available',jsonb_build_object('offer_id',new.id));
  end if;
  return new;
end
$function$;
revoke all on function public.log_runner_job_offer_event() from public,anon,authenticated;
drop trigger if exists marketplace_event_runner_job_offers on public.runner_job_offers;
create trigger marketplace_event_runner_job_offers after insert on public.runner_job_offers
for each row execute function public.log_runner_job_offer_event();

drop policy if exists runner_job_offers_admin_read on public.runner_job_offers;
create policy runner_job_offers_admin_read on public.runner_job_offers
  for select to authenticated using (private.is_admin());
grant select on public.runner_job_offers to authenticated;

do $function$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='application_review_events') then
    execute 'alter publication supabase_realtime add table public.application_review_events';
  end if;
end
$function$;

-- Repair previously eligible orders whose assignment/payment predated the triggers.
do $function$
declare v_order_id uuid;
begin
  for v_order_id in
    select o.id from public.orders o
    where o.status in ('assigned','in_progress','ready_for_collection','out_for_delivery')
      and exists (select 1 from public.order_assignments a where a.order_id = o.id)
      and coalesce(o.total_amount_paise,0) > 0 and coalesce(o.advance_percent,0) > 0
      and coalesce((select sum(p.amount_paise) from public.payments p where p.order_id=o.id and p.status='captured'),0)
        >= ceil(o.total_amount_paise::numeric * o.advance_percent / 100)::bigint
  loop
    perform public.runner_ensure_job_offer(v_order_id);
  end loop;
end
$function$;
