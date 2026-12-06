-- Fix the same PostgreSQL-invalid repeat bound in the payout row constraint.
alter table public.payout_accounts
  drop constraint if exists payout_accounts_check;

alter table public.payout_accounts
  add constraint payout_accounts_check check (
    (
      method='upi'
      and upi_id is not null
      and length(upi_id)<=256
      and upi_id ~* '^[a-z0-9._-]{2,255}@[a-z][a-z0-9.-]{1,63}$'
      and account_number is null
      and ifsc_code is null
    )
    or
    (
      method='bank'
      and account_number is not null
      and length(account_number) between 6 and 34
      and ifsc_code ~* '^[A-Z]{4}0[A-Z0-9]{6}$'
      and bank_name is not null
      and upi_id is null
    )
  );
