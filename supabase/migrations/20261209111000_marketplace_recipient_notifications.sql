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
    union all select r.user_id from private.user_roles r
      join public.writer_applications w on w.user_id = r.user_id
      where new.event_type = 'order.submitted' and r.role = 'writer'
        and w.status = 'approved' and w.availability <> 'unavailable'
  ) recipients
  where recipients.user_id is not null and recipients.user_id is distinct from new.actor_id
  on conflict(event_id,user_id) do nothing;
  return new;
end
$function$;

-- Resubmission alerts use the same in-app inbox, with no order reference.
create or replace function public.my_marketplace_notifications()
returns table(notification_id uuid,order_id uuid,title text,body text,created_at timestamptz,read_at timestamptz)
language sql stable security definer set search_path = ''
as $function$
  select n.id,n.order_id,n.title,n.body,n.created_at,n.read_at
  from public.marketplace_notifications n where n.user_id = auth.uid()
  union all
  select e.id,null::uuid,
    case e.new_status when 'approved' then 'Runner application approved'
      when 'rejected' then 'Runner application update'
      when 'pending_review' then 'Runner application resubmitted'
      else 'Changes requested for runner application' end,
    case when e.reason is not null then e.reason
      when e.new_status='pending_review' then 'Your updated application is back under Admin review.'
      else 'Your application status is now ' || replace(e.new_status,'_',' ') || '.' end,
    e.created_at,e.read_at
  from public.application_review_events e where e.user_id = auth.uid()
  order by created_at desc limit 50
$function$;
revoke all on function public.my_marketplace_notifications() from public,anon;
grant execute on function public.my_marketplace_notifications() to authenticated;
