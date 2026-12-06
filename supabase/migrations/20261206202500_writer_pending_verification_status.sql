-- Align the writer review state with the public application workflow.
drop policy if exists writer_applications_submit_own on public.writer_applications;
alter table public.writer_applications alter column status drop default;
alter table public.writer_applications alter column status type text using status::text;
update public.writer_applications set status='pending_verification' where status='pending';
alter table public.writer_applications alter column status set default 'pending_verification';
alter table public.writer_applications add constraint writer_applications_status_check
check(status in ('pending_verification','approved','rejected'));
create policy writer_applications_submit_own on public.writer_applications
for insert to authenticated with check(user_id=auth.uid() and status='pending_verification');

create or replace function public.admin_review_application(p_kind text,p_application_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if p_kind='writer' then
   update public.writer_applications set status=case when p_approve then 'approved' else 'rejected' end,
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
