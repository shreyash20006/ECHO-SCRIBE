-- Keep sensitive beneficiary changes and payout retries on server-validated paths.
create or replace function public.save_worker_payout_account(
 p_method text,p_account_holder_name text,p_upi_id text default null,
 p_account_number text default null,p_confirm_account_number text default null,
 p_ifsc_code text default null,p_bank_name text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from private.user_roles r where r.user_id=v_user and r.role in ('writer','runner')) then raise exception 'Approved worker access required'; end if;
 if length(trim(coalesce(p_account_holder_name,''))) not between 2 and 120 then raise exception 'Enter the account holder name'; end if;
 if p_method='upi' then
   if trim(coalesce(p_upi_id,'')) !~* '^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$' then raise exception 'Enter a valid UPI ID'; end if;
   insert into public.payout_accounts(user_id,method,account_holder_name,upi_id,account_number,ifsc_code,bank_name,verification_status,verified_by,verified_at)
   values(v_user,'upi',trim(p_account_holder_name),trim(p_upi_id),null,null,null,'unverified',null,null)
   on conflict(user_id,method) do update set account_holder_name=excluded.account_holder_name,upi_id=excluded.upi_id,account_number=null,ifsc_code=null,bank_name=null,verification_status='unverified',verified_by=null,verified_at=null,updated_at=now() returning id into v_id;
 elsif p_method='bank' then
   if p_account_number is null or length(trim(p_account_number)) not between 6 and 34 or trim(p_account_number)<>trim(coalesce(p_confirm_account_number,'')) then raise exception 'Bank account numbers must match'; end if;
   if trim(coalesce(p_ifsc_code,'')) !~* '^[A-Z]{4}0[A-Z0-9]{6}$' or length(trim(coalesce(p_bank_name,''))) not between 2 and 120 then raise exception 'Enter a valid IFSC code and bank name'; end if;
   insert into public.payout_accounts(user_id,method,account_holder_name,upi_id,account_number,ifsc_code,bank_name,verification_status,verified_by,verified_at)
   values(v_user,'bank',trim(p_account_holder_name),null,trim(p_account_number),upper(trim(p_ifsc_code)),trim(p_bank_name),'unverified',null,null)
   on conflict(user_id,method) do update set account_holder_name=excluded.account_holder_name,upi_id=null,account_number=excluded.account_number,ifsc_code=excluded.ifsc_code,bank_name=excluded.bank_name,verification_status='unverified',verified_by=null,verified_at=null,updated_at=now() returning id into v_id;
 else raise exception 'Choose UPI or bank account'; end if;
 return v_id;
end $$;
revoke all on function public.save_worker_payout_account(text,text,text,text,text,text,text) from public,anon;
grant execute on function public.save_worker_payout_account(text,text,text,text,text,text,text) to authenticated;
revoke insert,update,delete on public.payout_accounts from authenticated;
alter table public.worker_payouts drop constraint if exists worker_payouts_amount_check;
alter table public.worker_payouts add constraint worker_payouts_amount_check check(amount>0);
revoke all on function public.admin_record_writer_payout(uuid,uuid,numeric,boolean) from public,anon,authenticated;

-- A failed transfer stays attached to its original payout, allowing safe retry with the same earning IDs.
create or replace function public.admin_mark_worker_payout_failed(p_payout_id uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare v public.worker_payouts%rowtype;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.worker_payouts where id=p_payout_id for update;
 if not found or v.status not in ('approved','processing') or nullif(trim(p_reason),'') is null then raise exception 'Provide a failure reason for an approved payout'; end if;
 update public.worker_payouts set status='failed',failure_reason=trim(p_reason) where id=p_payout_id;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'transfer_failed','worker_payout',p_payout_id,jsonb_build_object('reason',trim(p_reason),'amount',v.amount));
end $$;
revoke all on function public.admin_mark_worker_payout_failed(uuid,text) from public,anon;
grant execute on function public.admin_mark_worker_payout_failed(uuid,text) to authenticated;
