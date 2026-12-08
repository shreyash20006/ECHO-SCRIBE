alter table public.delivery_partner_applications
  add column if not exists updated_at timestamptz not null default now();

alter table public.application_review_events alter column admin_id drop not null;
alter table public.application_review_events
  drop constraint if exists application_review_events_new_status_check;
alter table public.application_review_events
  add constraint application_review_events_new_status_check
  check (new_status in ('approved','rejected','changes_requested','pending_review'));

create or replace function public.runner_resubmit_application(
  p_application_id uuid,
  p_full_name text,
  p_phone text,
  p_college_name text,
  p_college_id text,
  p_has_own_delivery text,
  p_wants_echo_network text,
  p_partner_type text,
  p_coverage_areas text,
  p_can_visit_campus boolean
) returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_app public.delivery_partner_applications%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(p_full_name),'') is null or nullif(btrim(p_phone),'') is null
     or length(btrim(p_phone)) < 8 or length(btrim(p_phone)) > 20
     or nullif(btrim(p_college_name),'') is null or nullif(btrim(p_coverage_areas),'') is null then
    raise exception 'Name, valid phone, college and service areas are required';
  end if;
  if p_has_own_delivery not in ('Yes','No') or p_wants_echo_network not in ('Yes','No')
     or p_partner_type not in ('Independent','ECHO-appointed') then
    raise exception 'Choose valid delivery network and partner options';
  end if;
  select * into v_app from public.delivery_partner_applications
    where id=p_application_id and user_id=auth.uid() for update;
  if not found then raise exception 'Runner application not found'; end if;
  if v_app.status <> 'changes_requested' then raise exception 'Only applications with requested changes can be resubmitted'; end if;
  update public.delivery_partner_applications set
    full_name=btrim(p_full_name),phone=btrim(p_phone),college_name=btrim(p_college_name),
    college_id=nullif(btrim(p_college_id),''),has_own_delivery=p_has_own_delivery,
    wants_echo_network=p_wants_echo_network,partner_type=p_partner_type,
    coverage_areas=btrim(p_coverage_areas),can_visit_campus=coalesce(p_can_visit_campus,false),
    status='pending_review',reviewed_by=null,reviewed_at=null,operational_status='inactive',
    is_available=false,updated_at=now()
  where id=v_app.id;
  insert into public.application_review_events(application_id,user_id,admin_id,previous_status,new_status,reason)
    values(v_app.id,v_app.user_id,null,v_app.status,'pending_review',null);
  return v_app.id;
end
$function$;
revoke all on function public.runner_resubmit_application(uuid,text,text,text,text,text,text,text,text,boolean) from public,anon;
grant execute on function public.runner_resubmit_application(uuid,text,text,text,text,text,text,text,text,boolean) to authenticated;
