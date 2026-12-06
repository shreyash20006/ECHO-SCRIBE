-- Shared, auditable manual payout workflow for writers and runners.
-- Earnings remain manually rated by an admin; no rate or automatic transfer is invented.

create table if not exists public.payout_settings (
  id boolean primary key default true check (id),
  payout_frequency text not null default 'weekly' check (payout_frequency = 'weekly'),
  payout_day text not null default 'Monday' check (payout_day = 'Monday'),
  minimum_payout_amount numeric(12,2) not null default 100 check (minimum_payout_amount >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  payout_mode text not null default 'manual' check (payout_mode = 'manual'),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.payout_settings(id) values(true) on conflict(id) do nothing;
alter table public.payout_settings enable row level security;
drop policy if exists payout_settings_read_admin on public.payout_settings;
create policy payout_settings_read_admin on public.payout_settings for select to authenticated using (private.is_admin());
drop policy if exists payout_settings_manage_admin on public.payout_settings;
create policy payout_settings_manage_admin on public.payout_settings for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select,insert,update,delete on public.payout_settings to authenticated;

create table if not exists public.payout_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  method text not null check (method in ('upi','bank')),
  account_holder_name text not null check (length(trim(account_holder_name)) between 2 and 120),
  upi_id text,
  account_number text,
  ifsc_code text,
  bank_name text,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','rejected')),
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((method='upi' and upi_id is not null and upi_id ~* '^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$' and account_number is null and ifsc_code is null)
      or (method='bank' and account_number is not null and length(account_number) between 6 and 34 and ifsc_code ~* '^[A-Z]{4}0[A-Z0-9]{6}$' and bank_name is not null and upi_id is null))
);
create unique index if not exists payout_accounts_one_per_method on public.payout_accounts(user_id,method);
alter table public.payout_accounts enable row level security;
drop policy if exists payout_accounts_read_owner_admin on public.payout_accounts;
create policy payout_accounts_read_owner_admin on public.payout_accounts for select to authenticated using (user_id=auth.uid() or private.is_admin());
drop policy if exists payout_accounts_owner_insert on public.payout_accounts;
create policy payout_accounts_owner_insert on public.payout_accounts for insert to authenticated with check (user_id=auth.uid() and verification_status='unverified' and verified_by is null and verified_at is null and exists(select 1 from private.user_roles r where r.user_id=auth.uid() and r.role in ('writer','runner')));
drop policy if exists payout_accounts_owner_update on public.payout_accounts;
create policy payout_accounts_owner_update on public.payout_accounts for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid() and verification_status='unverified' and verified_by is null and verified_at is null);
drop policy if exists payout_accounts_admin_manage on public.payout_accounts;
create policy payout_accounts_admin_manage on public.payout_accounts for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select,insert,update,delete on public.payout_accounts to authenticated;

create table if not exists public.worker_earnings (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references auth.users(id),
  worker_role text not null check (worker_role in ('writer','runner')),
  order_id uuid not null references public.orders(id),
  gross_amount numeric(12,2) not null check (gross_amount > 0),
  adjustments numeric(12,2) not null default 0,
  net_amount numeric(12,2) generated always as (gross_amount + adjustments) stored,
  status text not null default 'pending' check (status in ('pending','available','on_hold','disputed','paid','reversed')),
  hold_reason text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  payout_id uuid,
  unique(worker_id,worker_role,order_id),
  check (gross_amount + adjustments > 0)
);
create index if not exists worker_earnings_owner_status on public.worker_earnings(worker_id,status,created_at desc);
alter table public.worker_earnings enable row level security;
drop policy if exists worker_earnings_read_owner_admin on public.worker_earnings;
create policy worker_earnings_read_owner_admin on public.worker_earnings for select to authenticated using (worker_id=auth.uid() or private.is_admin());
grant select on public.worker_earnings to authenticated;

create table if not exists public.worker_payouts (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references auth.users(id),
  worker_role text not null check (worker_role in ('writer','runner')),
  cycle_monday date not null,
  amount numeric(12,2) not null check (amount >= 100),
  status text not null default 'pending_review' check (status in ('pending_review','approved','processing','paid','failed','rejected')),
  payout_account_id uuid references public.payout_accounts(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  rejection_reason text,
  failure_reason text,
  utr_reference text,
  transfer_date date,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique(worker_id,worker_role,cycle_monday),
  check (extract(isodow from cycle_monday)=1),
  check (status<>'paid' or (utr_reference is not null and transfer_date is not null and paid_at is not null))
);
alter table public.worker_earnings drop constraint if exists worker_earnings_payout_id_fkey;
alter table public.worker_earnings add constraint worker_earnings_payout_id_fkey foreign key(payout_id) references public.worker_payouts(id);
create index if not exists worker_payouts_worker_created on public.worker_payouts(worker_id,created_at desc);
alter table public.worker_payouts enable row level security;
drop policy if exists worker_payouts_read_owner_admin on public.worker_payouts;
create policy worker_payouts_read_owner_admin on public.worker_payouts for select to authenticated using (worker_id=auth.uid() or private.is_admin());
grant select on public.worker_payouts to authenticated;

create table if not exists public.worker_payout_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.worker_payout_audit enable row level security;
drop policy if exists worker_payout_audit_admin_read on public.worker_payout_audit;
create policy worker_payout_audit_admin_read on public.worker_payout_audit for select to authenticated using(private.is_admin());
grant select on public.worker_payout_audit to authenticated;

-- Migrate the old writer-only records without losing or fabricating historical amounts.
insert into public.worker_earnings(worker_id,worker_role,order_id,gross_amount,status,created_by,created_at,released_at)
select writer_id,'writer',order_id,amount,case when status='paid' then 'paid' else 'pending' end,recorded_by,recorded_at,case when status='paid' then paid_at else null end
from public.writer_payouts on conflict(worker_id,worker_role,order_id) do nothing;

create or replace function public.admin_record_worker_earning(p_worker_id uuid,p_worker_role text,p_order_id uuid,p_amount numeric,p_adjustments numeric default 0,p_on_hold boolean default false,p_hold_reason text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_account boolean;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if p_worker_role not in ('writer','runner') or p_amount<=0 or p_amount>1000000 or coalesce(p_adjustments,0)< -p_amount then raise exception 'Enter a valid earning amount'; end if;
 if not exists(select 1 from public.orders o where o.id=p_order_id and o.status='completed') then raise exception 'Earnings can only be recorded after order completion'; end if;
 if (select count(distinct h.stage) from public.handover_events h where h.order_id=p_order_id)<>4 then raise exception 'All four QR + OTP handovers must be verified before earning is recorded'; end if;
 if p_worker_role='writer' then
   select exists(select 1 from public.order_assignments a where a.order_id=p_order_id and a.writer_id=p_worker_id) into v_account;
 else
   select exists(select 1 from public.runner_tasks t where t.order_id=p_order_id and t.runner_id=p_worker_id) into v_account;
 end if;
 if not v_account then raise exception 'Worker is not assigned to this order'; end if;
 insert into public.worker_earnings(worker_id,worker_role,order_id,gross_amount,adjustments,status,hold_reason,created_by)
 values(p_worker_id,p_worker_role,p_order_id,p_amount,coalesce(p_adjustments,0),case when p_on_hold then 'on_hold' else 'pending' end,case when p_on_hold then nullif(trim(p_hold_reason),'') else null end,auth.uid())
 on conflict(worker_id,worker_role,order_id) do nothing returning id into v_id;
 if v_id is null then raise exception 'An earning already exists for this worker and order'; end if;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'earning_recorded','worker_earning',v_id,jsonb_build_object('worker_role',p_worker_role,'order_id',p_order_id,'amount',p_amount,'adjustments',coalesce(p_adjustments,0),'on_hold',p_on_hold));
 return v_id;
end $$;
revoke all on function public.admin_record_worker_earning(uuid,text,uuid,numeric,numeric,boolean,text) from public,anon;
grant execute on function public.admin_record_worker_earning(uuid,text,uuid,numeric,numeric,boolean,text) to authenticated;

create or replace function public.admin_release_worker_earning(p_earning_id uuid,p_release boolean,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v public.worker_earnings%rowtype;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.worker_earnings where id=p_earning_id for update;
 if not found or v.status not in ('pending','on_hold') then raise exception 'Earning is not awaiting review'; end if;
 if exists(select 1 from public.orders where id=v.order_id and status='disputed') then raise exception 'Disputed earnings remain on hold'; end if;
 update public.worker_earnings set status=case when p_release then 'available' else 'on_hold' end,hold_reason=case when p_release then null else nullif(trim(p_reason),'') end,released_at=case when p_release then now() else released_at end where id=p_earning_id;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),case when p_release then 'earning_released' else 'earning_held' end,'worker_earning',p_earning_id,jsonb_build_object('reason',p_reason));
end $$;
revoke all on function public.admin_release_worker_earning(uuid,boolean,text) from public,anon;
grant execute on function public.admin_release_worker_earning(uuid,boolean,text) to authenticated;

create or replace function public.admin_generate_worker_payouts(p_cycle_monday date)
returns integer language plpgsql security definer set search_path='' as $$
declare v_min numeric(12,2); v_count integer;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if extract(isodow from p_cycle_monday)<>1 or p_cycle_monday>current_date or p_cycle_monday<current_date-6 then raise exception 'Generate payouts for this week’s Monday cycle'; end if;
 select minimum_payout_amount into v_min from public.payout_settings where id=true;
 with eligible as (
  select e.worker_id,e.worker_role,sum(e.net_amount)::numeric(12,2) amount,
    (select a.id from public.payout_accounts a where a.user_id=e.worker_id and a.verification_status='verified' order by a.updated_at desc limit 1) account_id,
    array_agg(e.id) earning_ids
  from public.worker_earnings e join public.orders o on o.id=e.order_id
  where e.status='available' and e.payout_id is null and o.status='completed'
  group by e.worker_id,e.worker_role having sum(e.net_amount)>=v_min
 ), created as (
  insert into public.worker_payouts(worker_id,worker_role,cycle_monday,amount,payout_account_id)
  select worker_id,worker_role,p_cycle_monday,amount,account_id from eligible
  where account_id is not null on conflict(worker_id,worker_role,cycle_monday) do nothing returning id,worker_id,worker_role
 ), attached as (
  update public.worker_earnings e set payout_id=c.id,status='available'
  from created c join eligible x using(worker_id,worker_role)
  where e.id=any(x.earning_ids) and e.payout_id is null returning e.id
 ) select count(*)::int into v_count from created;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details)
 select auth.uid(),'payout_batch_created','worker_payout',p.id,jsonb_build_object('cycle_monday',p.cycle_monday,'amount',p.amount,'worker_role',p.worker_role)
 from public.worker_payouts p where p.cycle_monday=p_cycle_monday and p.created_at>=now()-interval '1 minute' and p.status='pending_review';
 return coalesce(v_count,0);
end $$;
revoke all on function public.admin_generate_worker_payouts(date) from public,anon;
grant execute on function public.admin_generate_worker_payouts(date) to authenticated;

create or replace function public.admin_review_worker_payout(p_payout_id uuid,p_approve boolean,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v public.worker_payouts%rowtype;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.worker_payouts where id=p_payout_id for update;
 if not found or v.status<>'pending_review' then raise exception 'Payout is not awaiting review'; end if;
 if v.payout_account_id is null then raise exception 'Worker needs an admin-verified payout method before approval'; end if;
 if not p_approve and nullif(trim(p_reason),'') is null then raise exception 'Provide a rejection reason'; end if;
 update public.worker_payouts set status=case when p_approve then 'approved' else 'rejected' end,reviewed_by=auth.uid(),reviewed_at=now(),rejection_reason=case when p_approve then null else trim(p_reason) end where id=p_payout_id;
 if not p_approve then update public.worker_earnings set status='available',payout_id=null where payout_id=p_payout_id; end if;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),case when p_approve then 'payout_approved' else 'payout_rejected' end,'worker_payout',p_payout_id,jsonb_build_object('reason',p_reason,'amount',v.amount));
end $$;
revoke all on function public.admin_review_worker_payout(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_worker_payout(uuid,boolean,text) to authenticated;

create or replace function public.admin_record_worker_transfer(p_payout_id uuid,p_utr_reference text,p_transfer_date date)
returns void language plpgsql security definer set search_path='' as $$
declare v public.worker_payouts%rowtype;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.worker_payouts where id=p_payout_id for update;
 if not found or v.status not in ('approved','processing','failed') then raise exception 'Only an approved or failed payout can be confirmed'; end if;
 if nullif(trim(p_utr_reference),'') is null or length(trim(p_utr_reference))>120 or p_transfer_date is null or p_transfer_date>current_date then raise exception 'Enter the actual transfer date and UTR/reference'; end if;
 update public.worker_payouts set status='paid',utr_reference=trim(p_utr_reference),transfer_date=p_transfer_date,paid_at=now(),failure_reason=null where id=p_payout_id;
 update public.worker_earnings set status='paid' where payout_id=p_payout_id;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'transfer_confirmed','worker_payout',p_payout_id,jsonb_build_object('amount',v.amount,'reference',trim(p_utr_reference),'transfer_date',p_transfer_date));
end $$;
revoke all on function public.admin_record_worker_transfer(uuid,text,date) from public,anon;
grant execute on function public.admin_record_worker_transfer(uuid,text,date) to authenticated;

create or replace function public.admin_mark_worker_payout_failed(p_payout_id uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare v public.worker_payouts%rowtype;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.worker_payouts where id=p_payout_id for update;
 if not found or v.status not in ('approved','processing') or nullif(trim(p_reason),'') is null then raise exception 'Provide a failure reason for an approved payout'; end if;
 update public.worker_payouts set status='failed',failure_reason=trim(p_reason) where id=p_payout_id;
 update public.worker_earnings set status='available',payout_id=null where payout_id=p_payout_id;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'transfer_failed','worker_payout',p_payout_id,jsonb_build_object('reason',trim(p_reason),'amount',v.amount));
end $$;
revoke all on function public.admin_mark_worker_payout_failed(uuid,text) from public,anon;
grant execute on function public.admin_mark_worker_payout_failed(uuid,text) to authenticated;

create or replace function public.admin_verify_payout_account(p_account_id uuid,p_approve boolean,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v public.payout_accounts%rowtype;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.payout_accounts where id=p_account_id for update;
 if not found or v.verification_status<>'unverified' then raise exception 'Payout method is not awaiting verification'; end if;
 if not p_approve and nullif(trim(p_reason),'') is null then raise exception 'Provide a rejection reason'; end if;
 update public.payout_accounts set verification_status=case when p_approve then 'verified' else 'rejected' end,verified_by=auth.uid(),verified_at=now(),updated_at=now() where id=p_account_id;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),case when p_approve then 'payout_account_verified' else 'payout_account_rejected' end,'payout_account',p_account_id,jsonb_build_object('user_id',v.user_id,'method',v.method,'reason',p_reason));
end $$;
revoke all on function public.admin_verify_payout_account(uuid,boolean,text) from public,anon;
grant execute on function public.admin_verify_payout_account(uuid,boolean,text) to authenticated;

-- The legacy writer table remains read-only to clients; all new financial transitions use RPCs.
revoke insert,update,delete on public.writer_payouts from authenticated;
