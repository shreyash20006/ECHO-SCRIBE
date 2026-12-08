-- Finance admins only need to compare the final four account digits in the
-- payout list. Do not send full bank account numbers to the admin UI.
create or replace view public.admin_payout_accounts_masked
with (security_invoker=true) as
select id,user_id,method,account_holder_name,upi_id,bank_name,ifsc_code,
  case when account_number is null then null
       else repeat('•',greatest(length(account_number)-4,0))||right(account_number,4)
  end as account_number_masked,
  verification_status,verified_by,verified_at,created_at,updated_at
from public.payout_accounts
where private.is_admin();
revoke all on public.admin_payout_accounts_masked from public,anon;
grant select on public.admin_payout_accounts_masked to authenticated;
