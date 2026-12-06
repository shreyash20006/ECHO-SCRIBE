-- Complete application, quotation, assignment and handover workflows.

alter table public.writer_applications
  add column if not exists email text,
  add column if not exists full_name text,
  add column if not exists phone text,
  add column if not exists college_name text,
  add column if not exists college_id text,
  add column if not exists course text,
  add column if not exists current_year text,
  add column if not exists semester text,
  add column if not exists department text,
  add column if not exists can_visit_campus boolean not null default false,
  add column if not exists languages text,
  add column if not exists writing_experience text,
  add column if not exists sample_object_path text;

create table if not exists public.delivery_partner_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  full_name text not null,
  phone text not null,
  college_name text,
  college_id text,
  has_own_delivery text not null check (has_own_delivery in ('Yes','No')),
  wants_echo_network text not null check (wants_echo_network in ('Yes','No')),
  partner_type text not null check (partner_type in ('Independent','ECHO-appointed')),
  can_visit_campus boolean not null default false,
  coverage_areas text not null,
  status text not null default 'pending_verification' check (status in ('pending_verification','approved','rejected')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.delivery_partner_applications enable row level security;
drop policy if exists delivery_applications_read_owner_admin on public.delivery_partner_applications;
create policy delivery_applications_read_owner_admin on public.delivery_partner_applications
for select to authenticated using (user_id=auth.uid() or private.is_admin());
drop policy if exists delivery_applications_insert_owner on public.delivery_partner_applications;
create policy delivery_applications_insert_owner on public.delivery_partner_applications
for insert to authenticated with check (user_id=auth.uid() and status='pending_verification');
drop policy if exists delivery_applications_admin_manage on public.delivery_partner_applications;
create policy delivery_applications_admin_manage on public.delivery_partner_applications
for all to authenticated using(private.is_admin()) with check(private.is_admin());
grant select,insert on public.delivery_partner_applications to authenticated;
grant update,delete on public.delivery_partner_applications to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('writer-samples','writer-samples',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists writer_sample_upload_own on storage.objects;
create policy writer_sample_upload_own on storage.objects for insert to authenticated
with check(bucket_id='writer-samples' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists writer_sample_read_participants on storage.objects;
create policy writer_sample_read_participants on storage.objects for select to authenticated
using(bucket_id='writer-samples' and ((storage.foldername(name))[1]=auth.uid()::text or private.is_admin()));
drop policy if exists writer_sample_update_own on storage.objects;
create policy writer_sample_update_own on storage.objects for update to authenticated
using(bucket_id='writer-samples' and (storage.foldername(name))[1]=auth.uid()::text)
with check(bucket_id='writer-samples' and (storage.foldername(name))[1]=auth.uid()::text);

create or replace function public.admin_review_application(p_kind text,p_application_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if p_kind='writer' then
   update public.writer_applications set status=case when p_approve then 'approved'::public.writer_application_status else 'rejected'::public.writer_application_status end,
     reviewed_by=auth.uid(),reviewed_at=now() where id=p_application_id returning user_id into v_user;
   if not found then raise exception 'Writer application not found'; end if;
 elsif p_kind='delivery' then
   update public.delivery_partner_applications set status=case when p_approve then 'approved' else 'rejected' end,
     reviewed_by=auth.uid(),reviewed_at=now() where id=p_application_id returning user_id into v_user;
   if not found then raise exception 'Delivery application not found'; end if;
 else raise exception 'Invalid application type'; end if;
 if p_approve then
   insert into private.user_roles(user_id,role) values(v_user,(case when p_kind='writer' then 'writer' else 'runner' end)::public.app_role) on conflict do nothing;
 else
   delete from private.user_roles where user_id=v_user and role=case when p_kind='writer' then 'writer' else 'runner' end;
 end if;
end $$;
revoke all on function public.admin_review_application(text,uuid,boolean) from public,anon;
grant execute on function public.admin_review_application(text,uuid,boolean) to authenticated;

create or replace function public.admin_quote_order(p_order_id uuid,p_quote numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if p_quote<=0 or p_quote>1000000 then raise exception 'Enter a valid quote'; end if;
 update public.orders set estimated_quote=p_quote,final_quote=p_quote,status='quoted',updated_at=now()
 where id=p_order_id and status in ('submitted','quoted');
 if not found then raise exception 'Order cannot be quoted in its current state'; end if;
end $$;
revoke all on function public.admin_quote_order(uuid,numeric) from public,anon;
grant execute on function public.admin_quote_order(uuid,numeric) to authenticated;

create or replace function public.confirm_order_quote(p_order_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.orders set quote_confirmed_at=now(),status='quote_confirmed',updated_at=now()
 where id=p_order_id and customer_id=auth.uid() and status='quoted' and final_quote is not null;
 if not found then raise exception 'No quote is ready to confirm'; end if;
end $$;
revoke all on function public.confirm_order_quote(uuid) from public,anon;
grant execute on function public.confirm_order_quote(uuid) to authenticated;

create or replace function public.admin_offer_order(p_order_id uuid,p_writer_id uuid,p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_offer uuid;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if p_expires_at<=now() or p_expires_at>now()+interval '14 days' then raise exception 'Offer expiry must be within 14 days'; end if;
 if not exists(select 1 from private.user_roles where user_id=p_writer_id and role='writer') then raise exception 'Writer is not approved'; end if;
 if not exists(select 1 from public.writer_applications where user_id=p_writer_id and status='approved') then raise exception 'Writer application is not approved'; end if;
 update public.orders set status='matching',updated_at=now() where id=p_order_id and status='quote_confirmed';
 if not found and not exists(select 1 from public.orders where id=p_order_id and status='matching') then raise exception 'Order must have a confirmed quote'; end if;
 insert into public.order_offers(order_id,writer_id,expires_at) values(p_order_id,p_writer_id,p_expires_at)
 on conflict(order_id,writer_id) do update set status='offered',offered_at=now(),expires_at=excluded.expires_at,accepted_at=null returning id into v_offer;
 return v_offer;
end $$;
revoke all on function public.admin_offer_order(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.admin_offer_order(uuid,uuid,timestamptz) to authenticated;

create or replace function public.accept_order_offer(p_offer_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_order uuid; v_customer uuid;
begin
 if not exists(select 1 from private.user_roles where user_id=auth.uid() and role='writer') or not exists(select 1 from public.writer_applications where user_id=auth.uid() and status='approved') then raise exception 'Approved writer access required'; end if;
 select o.id,o.customer_id into v_order,v_customer from public.order_offers f join public.orders o on o.id=f.order_id
 where f.id=p_offer_id and f.writer_id=auth.uid() and f.status='offered' and f.expires_at>now() and o.status='matching' for update of f,o;
 if v_order is null then raise exception 'Offer expired or unavailable'; end if;
 update public.order_offers set status='accepted',accepted_at=now() where id=p_offer_id;
 insert into public.order_assignments(order_id,customer_id,writer_id) values(v_order,v_customer,auth.uid());
 update public.orders set status='assigned',updated_at=now() where id=v_order;
 return v_order;
end $$;
revoke all on function public.accept_order_offer(uuid) from public,anon;
grant execute on function public.accept_order_offer(uuid) to authenticated;

create or replace function public.admin_assign_runner(p_order_id uuid,p_runner_id uuid,p_stage public.handover_stage)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_task uuid; v_customer uuid;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if not exists(select 1 from private.user_roles where user_id=p_runner_id and role='runner') or not exists(select 1 from public.delivery_partner_applications where user_id=p_runner_id and status='approved') then raise exception 'Runner is not approved'; end if;
 select customer_id into v_customer from public.orders where id=p_order_id and status not in ('submitted','quoted','cancelled','expired');
 if v_customer is null then raise exception 'Order is not ready for delivery assignment'; end if;
 insert into public.runner_tasks(order_id,customer_id,runner_id,stage) values(p_order_id,v_customer,p_runner_id,p_stage)
 on conflict(order_id,stage) do update set runner_id=excluded.runner_id,status='assigned',assigned_at=now(),completed_at=null returning id into v_task;
 return v_task;
end $$;
revoke all on function public.admin_assign_runner(uuid,uuid,public.handover_stage) from public,anon;
grant execute on function public.admin_assign_runner(uuid,uuid,public.handover_stage) to authenticated;

create table if not exists public.handover_challenges(
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.orders(id) on delete cascade,
 stage public.handover_stage not null,created_by uuid not null references auth.users(id),code_hash text not null,
 expires_at timestamptz not null,verified_at timestamptz,attempts integer not null default 0,created_at timestamptz not null default now()
);
alter table public.handover_challenges enable row level security;
revoke all on public.handover_challenges from public,anon,authenticated;

create or replace function public.create_handover_code(p_order_id uuid,p_stage public.handover_stage)
returns text language plpgsql security definer set search_path='' as $$
declare v_code text; v_writer uuid; v_customer uuid; v_runner uuid; v_challenge uuid;
begin
 select customer_id into v_customer from public.orders where id=p_order_id;
 select writer_id into v_writer from public.order_assignments where order_id=p_order_id;
 select runner_id into v_runner from public.runner_tasks where order_id=p_order_id and stage=p_stage;
 if v_customer is null or v_writer is null or v_runner is null then raise exception 'This handover has not been assigned'; end if;
 if (p_stage='customer_to_runner' and auth.uid() not in (v_customer,v_runner))
    or (p_stage in ('runner_to_writer','writer_to_runner') and auth.uid() not in (v_writer,v_runner))
    or (p_stage='runner_to_customer' and auth.uid() not in (v_customer,v_runner)) then raise exception 'You are not part of this handover'; end if;
 if not exists(select 1 from public.runner_tasks where order_id=p_order_id and stage=p_stage and runner_id=v_runner and status<>'cancelled') then raise exception 'Runner task is inactive'; end if;
 if p_stage='runner_to_writer' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='customer_to_runner') then raise exception 'Customer pickup must be verified first'; end if;
 if p_stage='writer_to_runner' and not exists(select 1 from public.orders where id=p_order_id and status='ready_for_collection') then raise exception 'Writer must mark the work ready first'; end if;
 if p_stage='runner_to_customer' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='writer_to_runner') then raise exception 'Writer handover must be verified first'; end if;
 v_code:=lpad((floor(random()*1000000)::bigint)::text,6,'0');
 update public.handover_challenges set verified_at=now() where order_id=p_order_id and stage=p_stage and verified_at is null;
 insert into public.handover_challenges(order_id,stage,created_by,code_hash,expires_at)
 values(p_order_id,p_stage,auth.uid(),encode(extensions.digest(convert_to(v_code,'UTF8'),'sha256'),'hex'),now()+interval '10 minutes') returning id into v_challenge;
 return v_code;
end $$;
revoke all on function public.create_handover_code(uuid,public.handover_stage) from public,anon;
grant execute on function public.create_handover_code(uuid,public.handover_stage) to authenticated;

create or replace function public.verify_handover_code(p_order_id uuid,p_stage public.handover_stage,p_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_challenge public.handover_challenges%rowtype; v_customer uuid; v_writer uuid; v_runner uuid;
begin
 select customer_id into v_customer from public.orders where id=p_order_id;
 select writer_id into v_writer from public.order_assignments where order_id=p_order_id;
 select runner_id into v_runner from public.runner_tasks where order_id=p_order_id and stage=p_stage and status<>'cancelled';
 if v_customer is null or v_writer is null or v_runner is null then raise exception 'This handover has not been assigned'; end if;
 if (p_stage='customer_to_runner' and auth.uid() not in (v_customer,v_runner))
    or (p_stage in ('runner_to_writer','writer_to_runner') and auth.uid() not in (v_writer,v_runner))
    or (p_stage='runner_to_customer' and auth.uid() not in (v_customer,v_runner)) then raise exception 'You are not part of this handover'; end if;
 select * into v_challenge from public.handover_challenges where order_id=p_order_id and stage=p_stage and verified_at is null order by created_at desc limit 1 for update;
 if not found or v_challenge.expires_at<now() or v_challenge.created_by=auth.uid() then raise exception 'Ask the other participant for a current handover code'; end if;
 if v_challenge.attempts>=5 then raise exception 'Too many code attempts; request a new code'; end if;
 if v_challenge.code_hash<>encode(extensions.digest(convert_to(coalesce(p_code,''),'UTF8'),'sha256'),'hex') then
   update public.handover_challenges set attempts=attempts+1 where id=v_challenge.id;
   return false;
 end if;
 update public.handover_challenges set verified_at=now() where id=v_challenge.id;
 insert into public.handover_events(order_id,customer_id,stage,actor_id,verification_method) values(p_order_id,v_customer,p_stage,auth.uid(),'qr_otp');
 update public.runner_tasks set status='completed',completed_at=now() where order_id=p_order_id and stage=p_stage;
 if p_stage='customer_to_runner' then update public.orders set status='in_progress',updated_at=now() where id=p_order_id and status in ('assigned','in_progress'); end if;
 if p_stage='writer_to_runner' then update public.orders set status='out_for_delivery',updated_at=now() where id=p_order_id and status='ready_for_collection'; end if;
 if p_stage='runner_to_customer' then update public.orders set status='completed',updated_at=now() where id=p_order_id and status='out_for_delivery'; end if;
 return true;
end $$;
revoke all on function public.verify_handover_code(uuid,public.handover_stage,text) from public,anon;
grant execute on function public.verify_handover_code(uuid,public.handover_stage,text) to authenticated;

create or replace function public.writer_update_order(p_order_id uuid,p_status public.order_status)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('in_progress','ready_for_collection') then raise exception 'Invalid writer status'; end if;
 if not exists(select 1 from public.order_assignments where order_id=p_order_id and writer_id=auth.uid()) then raise exception 'Order is not assigned to this writer'; end if;
 update public.orders set status=p_status,updated_at=now() where id=p_order_id and status in ('assigned','in_progress');
 if not found then raise exception 'Order cannot be updated in its current state'; end if;
end $$;
revoke all on function public.writer_update_order(uuid,public.order_status) from public,anon;
grant execute on function public.writer_update_order(uuid,public.order_status) to authenticated;

