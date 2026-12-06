-- PostgreSQL rejects repetition bounds above 255. Keep the complete UPI value
-- limited to 256 characters while using a valid bound for the local part.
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
   if length(trim(coalesce(p_upi_id,'')))>256 or trim(coalesce(p_upi_id,'')) !~* '^[a-z0-9._-]{2,255}@[a-z][a-z0-9.-]{1,63}$' then raise exception 'Enter a valid UPI ID'; end if;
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
