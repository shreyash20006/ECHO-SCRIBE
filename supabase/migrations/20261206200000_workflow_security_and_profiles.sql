-- Security and UI support for application reviews, profile photos and payouts.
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
   delete from private.user_roles where user_id=v_user and role=(case when p_kind='writer' then 'writer' else 'runner' end)::public.app_role;
 end if;
end $$;
revoke all on function public.admin_review_application(text,uuid,boolean) from public,anon;
grant execute on function public.admin_review_application(text,uuid,boolean) to authenticated;

create or replace function public.writer_offer_summaries()
returns table(offer_id uuid,order_id uuid,expires_at timestamptz,page_count integer,deadline_at timestamptz,course_name text,term_name text,subject_name text)
language sql stable security definer set search_path='' as $$
 select f.id,o.id,f.expires_at,o.page_count,o.deadline_at,c.name,t.name,coalesce(s.name,o.subject_text)
 from public.order_offers f join public.orders o on o.id=f.order_id
 join public.courses c on c.id=o.course_id join public.terms t on t.id=o.term_id left join public.subjects s on s.id=o.subject_id
 where f.writer_id=auth.uid() and f.status='offered' and f.expires_at>now()
 and exists(select 1 from private.user_roles r where r.user_id=auth.uid() and r.role='writer')
 and exists(select 1 from public.writer_applications a where a.user_id=auth.uid() and a.status='approved');
$$;
revoke all on function public.writer_offer_summaries() from public,anon;
grant execute on function public.writer_offer_summaries() to authenticated;

alter table public.profiles add column if not exists avatar_path text;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('profile-photos','profile-photos',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists profile_photo_upload_own on storage.objects;
create policy profile_photo_upload_own on storage.objects for insert to authenticated
with check(bucket_id='profile-photos' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists profile_photo_read_participants on storage.objects;
create policy profile_photo_read_participants on storage.objects for select to authenticated
using(bucket_id='profile-photos' and ((storage.foldername(name))[1]=auth.uid()::text or private.is_admin()));
drop policy if exists profile_photo_update_own on storage.objects;
create policy profile_photo_update_own on storage.objects for update to authenticated
using(bucket_id='profile-photos' and (storage.foldername(name))[1]=auth.uid()::text)
with check(bucket_id='profile-photos' and (storage.foldername(name))[1]=auth.uid()::text);

create table if not exists public.writer_payouts(
 id uuid primary key default gen_random_uuid(),writer_id uuid not null references auth.users(id),
 order_id uuid not null references public.orders(id),amount numeric(12,2) not null check(amount>0),
 status text not null default 'pending' check(status in ('pending','paid')),
 recorded_by uuid not null references auth.users(id),recorded_at timestamptz not null default now(),paid_at timestamptz,
 unique(writer_id,order_id)
);
alter table public.writer_payouts enable row level security;
drop policy if exists writer_payouts_read_owner_admin on public.writer_payouts;
create policy writer_payouts_read_owner_admin on public.writer_payouts for select to authenticated
using(writer_id=auth.uid() or private.is_admin());
drop policy if exists writer_payouts_admin_manage on public.writer_payouts;
create policy writer_payouts_admin_manage on public.writer_payouts for all to authenticated
using(private.is_admin()) with check(private.is_admin());
grant select,insert,update,delete on public.writer_payouts to authenticated;

create or replace function public.admin_record_writer_payout(p_writer_id uuid,p_order_id uuid,p_amount numeric,p_paid boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if p_amount<=0 or p_amount>1000000 then raise exception 'Enter a valid payout amount'; end if;
 if not exists(select 1 from public.order_assignments where order_id=p_order_id and writer_id=p_writer_id) then raise exception 'Writer is not assigned to this order'; end if;
 if not exists(select 1 from public.orders where id=p_order_id and status='completed') then raise exception 'Payouts can be recorded after order completion'; end if;
 insert into public.writer_payouts(writer_id,order_id,amount,status,recorded_by,paid_at)
 values(p_writer_id,p_order_id,p_amount,case when p_paid then 'paid' else 'pending' end,auth.uid(),case when p_paid then now() else null end)
 on conflict(writer_id,order_id) do update set amount=excluded.amount,status=excluded.status,recorded_by=excluded.recorded_by,recorded_at=now(),paid_at=excluded.paid_at
 returning id into v_id;
 return v_id;
end $$;
revoke all on function public.admin_record_writer_payout(uuid,uuid,numeric,boolean) from public,anon;
grant execute on function public.admin_record_writer_payout(uuid,uuid,numeric,boolean) to authenticated;

