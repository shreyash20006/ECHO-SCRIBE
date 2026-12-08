-- Private in-app notifications are generated from immutable order events.
create table if not exists public.marketplace_notifications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.marketplace_order_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique(event_id,user_id)
);
create index if not exists marketplace_notifications_user_created_idx
  on public.marketplace_notifications(user_id, created_at desc);
alter table public.marketplace_notifications enable row level security;
drop policy if exists marketplace_notifications_read_owner on public.marketplace_notifications;
create policy marketplace_notifications_read_owner on public.marketplace_notifications
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

create or replace function public.create_marketplace_event_notifications()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_customer_id uuid; v_title text; v_body text;
begin
  select customer_id into v_customer_id from public.orders where id = new.order_id;
  v_title := replace(initcap(replace(new.event_type,'.',' ')),'_',' ');
  v_body := 'Order ' || left(new.order_id::text,8) || ' has a new update.';
  insert into public.marketplace_notifications(event_id,user_id,order_id,title,body)
  select distinct new.id, recipients.user_id, new.order_id, v_title, v_body
  from (
    select v_customer_id as user_id
    union all select a.writer_id from public.order_assignments a where a.order_id = new.order_id
    union all select t.runner_id from public.runner_tasks t where t.order_id = new.order_id and t.status <> 'cancelled'
    union all select r.user_id from private.user_roles r where r.role = 'admin'
  ) recipients
  where recipients.user_id is not null and recipients.user_id is distinct from new.actor_id
  on conflict(event_id,user_id) do nothing;
  return new;
end
$function$;
revoke all on function public.create_marketplace_event_notifications() from public,anon,authenticated;
drop trigger if exists marketplace_notifications_after_order_event on public.marketplace_order_events;
create trigger marketplace_notifications_after_order_event after insert on public.marketplace_order_events
for each row execute function public.create_marketplace_event_notifications();

create or replace function public.my_marketplace_notifications()
returns table(notification_id uuid,order_id uuid,title text,body text,created_at timestamptz,read_at timestamptz)
language sql stable security definer set search_path = ''
as $function$
  select n.id,n.order_id,n.title,n.body,n.created_at,n.read_at
  from public.marketplace_notifications n
  where n.user_id = auth.uid()
  order by n.created_at desc
  limit 50
$function$;

create or replace function public.mark_marketplace_notification_read(p_notification_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  update public.marketplace_notifications set read_at = coalesce(read_at,now())
  where id = p_notification_id and user_id = auth.uid();
  return found;
end
$function$;
revoke all on function public.my_marketplace_notifications() from public,anon;
revoke all on function public.mark_marketplace_notification_read(uuid) from public,anon;
grant execute on function public.my_marketplace_notifications() to authenticated;
grant execute on function public.mark_marketplace_notification_read(uuid) to authenticated;
