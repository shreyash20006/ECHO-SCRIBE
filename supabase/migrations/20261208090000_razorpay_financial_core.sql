-- Additive Razorpay and financial records. Existing order, handover and payout data is retained.
alter table public.orders
  add column if not exists total_amount_paise bigint,
  add column if not exists payment_mode text not null default 'online',
  add column if not exists cod_approved boolean not null default false,
  add column if not exists cod_approved_by uuid references auth.users(id),
  add column if not exists cod_approved_at timestamptz,
  add column if not exists financially_cleared_at timestamptz;

alter table public.orders drop constraint if exists orders_payment_mode_check;
alter table public.orders add constraint orders_payment_mode_check check (payment_mode in ('online','cod'));
alter table public.orders drop constraint if exists orders_total_amount_paise_check;
alter table public.orders add constraint orders_total_amount_paise_check check (total_amount_paise is null or total_amount_paise > 0);

update public.orders
set total_amount_paise = round(final_quote * 100)::bigint
where total_amount_paise is null and final_quote is not null and final_quote > 0;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  customer_id uuid not null references auth.users(id),
  payment_type text not null check (payment_type in ('advance','full','balance','cod_advance')),
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'created' check (status in ('created','pending','authorized','captured','failed','refunded','partially_refunded')),
  idempotency_key text not null unique check (length(idempotency_key) between 12 and 128),
  receipt text not null unique check (length(receipt) <= 40),
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  payment_method text,
  failure_code text,
  failure_description text,
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'captured' or (razorpay_order_id is not null and razorpay_payment_id is not null and captured_at is not null))
);
create index if not exists payments_customer_created on public.payments(customer_id,created_at desc);
create index if not exists payments_order_created on public.payments(order_id,created_at desc);
create index if not exists payments_status_created on public.payments(status,created_at desc);
create unique index if not exists payments_one_open_attempt_per_type on public.payments(order_id,payment_type)
  where status in ('created','pending','authorized');
alter table public.payments enable row level security;
drop policy if exists payments_read_owner_admin on public.payments;
create policy payments_read_owner_admin on public.payments for select to authenticated
  using (customer_id=auth.uid() or private.is_admin());
grant select on public.payments to authenticated;
revoke insert,update,delete on public.payments from anon,authenticated;

create table if not exists public.payment_webhook_events (
  event_id text primary key,
  event_type text not null,
  razorpay_order_id text,
  razorpay_payment_id text,
  payload_sha256 text not null,
  processing_status text not null default 'received' check (processing_status in ('received','processed','ignored','failed')),
  retry_count integer not null default 0 check (retry_count >= 0),
  safe_error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists payment_webhook_events_status on public.payment_webhook_events(processing_status,received_at);
alter table public.payment_webhook_events enable row level security;
drop policy if exists payment_webhook_events_admin_read on public.payment_webhook_events;
create policy payment_webhook_events_admin_read on public.payment_webhook_events for select to authenticated using (private.is_admin());
grant select on public.payment_webhook_events to authenticated;
revoke insert,update,delete on public.payment_webhook_events from anon,authenticated;

create table if not exists public.financial_ledger (
  id uuid primary key default gen_random_uuid(),
  account_user_id uuid references auth.users(id),
  account_type text not null check (account_type in ('customer_collection','platform','writer','runner','gateway','cod_collection','refund')),
  order_id uuid references public.orders(id),
  payment_id uuid references public.payments(id),
  entry_type text not null check (entry_type in ('customer_payment_captured','remaining_payment_captured','cod_collection','platform_commission','worker_allocation','refund','partial_refund','reversal','adjustment','gateway_fee','settlement')),
  direction text not null check (direction in ('credit','debit')),
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency='INR'),
  reference_key text not null unique,
  original_entry_id uuid references public.financial_ledger(id),
  description text not null,
  source text not null check (source in ('checkout','webhook','admin','reconciliation','system')),
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists financial_ledger_account_created on public.financial_ledger(account_user_id,created_at desc);
create index if not exists financial_ledger_order_created on public.financial_ledger(order_id,created_at desc);
alter table public.financial_ledger enable row level security;
drop policy if exists financial_ledger_read_owner_admin on public.financial_ledger;
create policy financial_ledger_read_owner_admin on public.financial_ledger for select to authenticated
  using (account_user_id=auth.uid() or private.is_admin());
grant select on public.financial_ledger to authenticated;
revoke insert,update,delete on public.financial_ledger from anon,authenticated;

create or replace function private.reject_financial_ledger_mutation()
returns trigger language plpgsql security definer set search_path='' as $$
begin raise exception 'Posted financial ledger entries are immutable'; end $$;
drop trigger if exists financial_ledger_immutable on public.financial_ledger;
create trigger financial_ledger_immutable before update or delete on public.financial_ledger
  for each row execute function private.reject_financial_ledger_mutation();

create table if not exists public.cod_collections (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  customer_id uuid not null references auth.users(id),
  collected_by uuid not null references auth.users(id),
  amount_paise bigint not null check (amount_paise > 0),
  method text not null check (method in ('cash','upi','bank')),
  reference text not null check (length(trim(reference)) between 2 and 120),
  collected_at timestamptz not null default now(),
  unique(order_id,reference)
);
alter table public.cod_collections enable row level security;
drop policy if exists cod_collections_read_customer_admin on public.cod_collections;
create policy cod_collections_read_customer_admin on public.cod_collections for select to authenticated
  using (customer_id=auth.uid() or private.is_admin());
grant select on public.cod_collections to authenticated;
revoke insert,update,delete on public.cod_collections from anon,authenticated;

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id),
  order_id uuid not null references public.orders(id),
  customer_id uuid not null references auth.users(id),
  razorpay_refund_id text unique,
  amount_paise bigint not null check (amount_paise > 0),
  reason text not null check (length(trim(reason)) between 2 and 1000),
  status text not null default 'requested' check (status in ('requested','under_review','approved','rejected','processing','processed','failed','partially_refunded')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  provider_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.refunds enable row level security;
drop policy if exists refunds_read_owner_admin on public.refunds;
create policy refunds_read_owner_admin on public.refunds for select to authenticated using (customer_id=auth.uid() or private.is_admin());
grant select on public.refunds to authenticated;
revoke insert,update,delete on public.refunds from anon,authenticated;

create table if not exists public.settlement_records (
  id uuid primary key default gen_random_uuid(),
  razorpay_settlement_id text unique not null,
  settlement_date date not null,
  gross_amount_paise bigint not null check (gross_amount_paise >= 0),
  fee_paise bigint not null default 0 check (fee_paise >= 0),
  fee_tax_paise bigint not null default 0 check (fee_tax_paise >= 0),
  net_amount_paise bigint not null check (net_amount_paise >= 0),
  bank_credited_at timestamptz,
  reconciliation_status text not null default 'unreconciled' check (reconciliation_status in ('unreconciled','matched','difference','bank_confirmed')),
  difference_paise bigint not null default 0,
  imported_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.settlement_records enable row level security;
drop policy if exists settlement_records_admin_only on public.settlement_records;
create policy settlement_records_admin_only on public.settlement_records for select to authenticated using (private.is_admin());
grant select on public.settlement_records to authenticated;
revoke insert,update,delete on public.settlement_records from anon,authenticated;

create table if not exists public.financial_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.financial_audit_logs enable row level security;
drop policy if exists financial_audit_logs_admin_read on public.financial_audit_logs;
create policy financial_audit_logs_admin_read on public.financial_audit_logs for select to authenticated using (private.is_admin());
grant select on public.financial_audit_logs to authenticated;
revoke insert,update,delete on public.financial_audit_logs from anon,authenticated;

create or replace function public.admin_quote_order(p_order_id uuid,p_quote numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_quote<=0 or p_quote>1000000 then raise exception 'Enter a valid quote'; end if;
  update public.orders set estimated_quote=p_quote,final_quote=p_quote,total_amount_paise=round(p_quote*100)::bigint,
    financially_cleared_at=null,status='quoted',updated_at=now()
  where id=p_order_id and status in ('submitted','quoted');
  if not found then raise exception 'Order cannot be quoted in its current state'; end if;
end $$;

create or replace function public.create_razorpay_payment_attempt(p_customer_id uuid,p_order_id uuid,p_payment_type text,p_idempotency_key text)
returns table(id uuid,amount_paise bigint,currency text,payment_type text,razorpay_order_id text,status text,receipt text)
language plpgsql security definer set search_path='' as $$
declare v_order public.orders%rowtype; v_payment public.payments%rowtype; v_total bigint; v_paid bigint; v_amount bigint; v_receipt text;
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  if p_payment_type not in ('advance','full','balance','cod_advance') or length(coalesce(p_idempotency_key,'')) not between 12 and 128 then raise exception 'Invalid payment request'; end if;
  select * into v_order from public.orders where orders.id=p_order_id and customer_id=p_customer_id for update;
  if not found or v_order.quote_confirmed_at is null or v_order.total_amount_paise is null then raise exception 'A confirmed final quote is required before payment'; end if;
  if v_order.status not in ('quote_confirmed','matching','assigned','in_progress','ready_for_collection','out_for_delivery') then raise exception 'Order is not eligible for payment'; end if;
  v_total:=v_order.total_amount_paise;
  select coalesce(sum(amount_paise),0)::bigint into v_paid from public.payments where order_id=p_order_id and status='captured';
  if p_payment_type in ('advance','cod_advance') then
    if v_paid>0 or exists(select 1 from public.payments where order_id=p_order_id and status in ('created','pending','authorized')) then raise exception 'An advance or payment attempt already exists'; end if;
    if p_payment_type='cod_advance' and not (v_order.cod_approved and v_order.payment_mode='cod') then raise exception 'Cash on delivery has not been approved'; end if;
    if p_payment_type='advance' and v_order.payment_mode='cod' then raise exception 'Choose the approved COD advance option'; end if;
    v_amount:=(v_total*30+50)/100;
  elsif p_payment_type='balance' then
    if v_order.status not in ('ready_for_collection','out_for_delivery') then raise exception 'Remaining payment is available at final handover'; end if;
    if v_paid<=0 then raise exception 'No captured advance payment exists'; end if;
    v_amount:=greatest(v_total-v_paid,0);
  else
    if v_order.payment_mode='cod' and not v_order.cod_approved then raise exception 'Cash on delivery has not been approved'; end if;
    v_amount:=greatest(v_total-v_paid,0);
  end if;
  if v_amount<=0 then raise exception 'This order has no online balance due'; end if;
  select * into v_payment from public.payments where idempotency_key=p_idempotency_key;
  if found then
    if v_payment.order_id<>p_order_id or v_payment.customer_id<>p_customer_id or v_payment.payment_type<>p_payment_type then raise exception 'Idempotency key was already used for another payment'; end if;
    return query select v_payment.id,v_payment.amount_paise,v_payment.currency,v_payment.payment_type,v_payment.razorpay_order_id,v_payment.status,v_payment.receipt; return;
  end if;
  if exists(select 1 from public.payments where order_id=p_order_id and status in ('created','pending','authorized')) then raise exception 'A payment attempt is already in progress'; end if;
  v_receipt:='echo_'||replace(gen_random_uuid()::text,'-','');
  insert into public.payments(order_id,customer_id,payment_type,amount_paise,idempotency_key,receipt)
    values(p_order_id,p_customer_id,p_payment_type,v_amount,p_idempotency_key,v_receipt) returning * into v_payment;
  return query select v_payment.id,v_payment.amount_paise,v_payment.currency,v_payment.payment_type,v_payment.razorpay_order_id,v_payment.status,v_payment.receipt;
end $$;
revoke all on function public.create_razorpay_payment_attempt(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_razorpay_payment_attempt(uuid,uuid,text,text) to service_role;

create or replace function public.attach_razorpay_order(p_payment_id uuid,p_razorpay_order_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  if nullif(trim(p_razorpay_order_id),'') is null then raise exception 'Provider order ID is required'; end if;
  update public.payments set razorpay_order_id=trim(p_razorpay_order_id),status='pending',updated_at=now()
    where id=p_payment_id and status='created' and razorpay_order_id is null;
  if not found and not exists(select 1 from public.payments where id=p_payment_id and razorpay_order_id=trim(p_razorpay_order_id)) then raise exception 'Payment attempt could not be linked'; end if;
end $$;
revoke all on function public.attach_razorpay_order(uuid,text) from public,anon,authenticated;
grant execute on function public.attach_razorpay_order(uuid,text) to service_role;

create or replace function public.mark_razorpay_payment_authorized(p_payment_id uuid,p_razorpay_order_id text,p_razorpay_payment_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  update public.payments set status='authorized',razorpay_payment_id=coalesce(razorpay_payment_id,p_razorpay_payment_id),updated_at=now()
    where id=p_payment_id and razorpay_order_id=p_razorpay_order_id and status in ('pending','authorized');
  if not found and not exists(select 1 from public.payments where id=p_payment_id and razorpay_order_id=p_razorpay_order_id and razorpay_payment_id=p_razorpay_payment_id and status='captured') then raise exception 'Payment authorization does not match'; end if;
end $$;
revoke all on function public.mark_razorpay_payment_authorized(uuid,text,text) from public,anon,authenticated;
grant execute on function public.mark_razorpay_payment_authorized(uuid,text,text) to service_role;

create or replace function public.mark_razorpay_attempt_failed(p_payment_id uuid,p_failure_code text,p_failure_description text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  update public.payments set status='failed',failure_code=left(nullif(p_failure_code,''),120),failure_description=left(nullif(p_failure_description,''),500),updated_at=now()
    where id=p_payment_id and status in ('created','pending','authorized');
end $$;
revoke all on function public.mark_razorpay_attempt_failed(uuid,text,text) from public,anon,authenticated;
grant execute on function public.mark_razorpay_attempt_failed(uuid,text,text) to service_role;

create or replace function public.record_razorpay_capture(p_payment_id uuid,p_razorpay_order_id text,p_razorpay_payment_id text,p_amount_paise bigint,p_currency text,p_method text,p_source text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v public.payments%rowtype; v_total bigint; v_paid bigint; v_cod bigint;
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  if p_source not in ('checkout','webhook') then raise exception 'Invalid payment verification source'; end if;
  select * into v from public.payments where id=p_payment_id for update;
  if not found or v.razorpay_order_id is distinct from p_razorpay_order_id or v.amount_paise<>p_amount_paise or v.currency<>p_currency then raise exception 'Provider payment does not match the internal payment'; end if;
  if v.status='captured' then
    if v.razorpay_payment_id=p_razorpay_payment_id then return false; end if;
    raise exception 'Payment was already captured with another provider transaction';
  end if;
  if v.status in ('refunded','partially_refunded') then raise exception 'A refunded payment cannot be recaptured'; end if;
  update public.payments set status='captured',razorpay_payment_id=p_razorpay_payment_id,payment_method=nullif(p_method,''),captured_at=coalesce(captured_at,now()),updated_at=now()
    where id=p_payment_id;
  insert into public.financial_ledger(account_user_id,account_type,order_id,payment_id,entry_type,direction,amount_paise,reference_key,description,source)
    values(v.customer_id,'customer_collection',v.order_id,v.id,case when v.payment_type='balance' then 'remaining_payment_captured' else 'customer_payment_captured' end,'credit',v.amount_paise,'razorpay-capture:'||v.id,'Verified Razorpay payment captured',p_source)
    on conflict(reference_key) do nothing;
  select total_amount_paise into v_total from public.orders where id=v.order_id;
  select coalesce(sum(amount_paise),0)::bigint into v_paid from public.payments where order_id=v.order_id and status='captured';
  select coalesce(sum(amount_paise),0)::bigint into v_cod from public.cod_collections where order_id=v.order_id;
  update public.orders set financially_cleared_at=case when v_paid+v_cod>=v_total then coalesce(financially_cleared_at,now()) else null end,updated_at=now() where id=v.order_id;
  return true;
end $$;
revoke all on function public.record_razorpay_capture(uuid,text,text,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.record_razorpay_capture(uuid,text,text,bigint,text,text,text) to service_role;

create or replace function public.admin_approve_order_cod(p_order_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  update public.orders set payment_mode='cod',cod_approved=true,cod_approved_by=auth.uid(),cod_approved_at=now(),updated_at=now()
    where id=p_order_id and quote_confirmed_at is not null and total_amount_paise is not null and status in ('quote_confirmed','matching');
  if not found then raise exception 'Only a confirmed and payable order can be approved for COD'; end if;
  insert into public.financial_audit_logs(actor_id,action,entity_type,entity_id) values(auth.uid(),'cod_approved','order',p_order_id::text);
end $$;
revoke all on function public.admin_approve_order_cod(uuid) from public,anon;
grant execute on function public.admin_approve_order_cod(uuid) to authenticated;

create or replace function public.admin_record_cod_collection(p_order_id uuid,p_amount_paise bigint,p_method text,p_reference text,p_collected_at timestamptz default now())
returns uuid language plpgsql security definer set search_path='' as $$
declare v_customer uuid; v_total bigint; v_payment_mode text; v_id uuid; v_paid bigint; v_cod bigint;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_amount_paise<=0 or p_method not in ('cash','upi','bank') or length(trim(coalesce(p_reference,''))) not between 2 and 120 or p_collected_at>now() then raise exception 'Enter valid COD collection details'; end if;
  select customer_id,total_amount_paise,payment_mode into v_customer,v_total,v_payment_mode from public.orders where id=p_order_id for update;
  if v_customer is null or v_total is null or v_payment_mode<>'cod' then raise exception 'This order is not approved for COD'; end if;
  select coalesce(sum(amount_paise),0)::bigint into v_paid from public.payments where order_id=p_order_id and status='captured';
  select coalesce(sum(amount_paise),0)::bigint into v_cod from public.cod_collections where order_id=p_order_id;
  if p_amount_paise>v_total-v_paid-v_cod then raise exception 'Collection exceeds the outstanding order balance'; end if;
  insert into public.cod_collections(order_id,customer_id,collected_by,amount_paise,method,reference,collected_at)
    values(p_order_id,v_customer,auth.uid(),p_amount_paise,p_method,trim(p_reference),p_collected_at) returning id into v_id;
  insert into public.financial_ledger(account_user_id,account_type,order_id,entry_type,direction,amount_paise,reference_key,description,source,actor_id)
    values(v_customer,'cod_collection',p_order_id,'cod_collection','credit',p_amount_paise,'cod-collection:'||v_id,'Admin-recorded COD collection','admin',auth.uid());
  update public.orders set financially_cleared_at=case when v_paid+v_cod+p_amount_paise>=v_total then coalesce(financially_cleared_at,now()) else null end,updated_at=now() where id=p_order_id;
  insert into public.financial_audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'cod_collection_recorded','cod_collection',v_id::text,jsonb_build_object('order_id',p_order_id,'amount_paise',p_amount_paise,'method',p_method,'reference',trim(p_reference)));
  return v_id;
end $$;
revoke all on function public.admin_record_cod_collection(uuid,bigint,text,text,timestamptz) from public,anon;
grant execute on function public.admin_record_cod_collection(uuid,bigint,text,text,timestamptz) to authenticated;

-- Preserve the existing QR + OTP flow, but do not let final delivery complete before the total is cleared.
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
  if p_stage='runner_to_customer' and not exists(select 1 from public.orders where id=p_order_id and financially_cleared_at is not null) then raise exception 'Complete the outstanding customer payment before final handover'; end if;
  select * into v_challenge from public.handover_challenges where order_id=p_order_id and stage=p_stage and verified_at is null order by created_at desc limit 1 for update;
  if not found or v_challenge.expires_at<now() or v_challenge.created_by=auth.uid() then raise exception 'Ask the other participant for a current handover code'; end if;
  if v_challenge.attempts>=5 then raise exception 'Too many code attempts; request a new code'; end if;
  if v_challenge.code_hash<>encode(extensions.digest(convert_to(coalesce(p_code,''),'UTF8'),'sha256'),'hex') then update public.handover_challenges set attempts=attempts+1 where id=v_challenge.id; return false; end if;
  update public.handover_challenges set verified_at=now() where id=v_challenge.id;
  insert into public.handover_events(order_id,customer_id,stage,actor_id,verification_method) values(p_order_id,v_customer,p_stage,auth.uid(),'qr_otp');
  update public.runner_tasks set status='completed',completed_at=now() where order_id=p_order_id and stage=p_stage;
  if p_stage='writer_to_runner' then update public.orders set status='out_for_delivery',updated_at=now() where id=p_order_id and status='ready_for_collection'; end if;
  if p_stage='runner_to_customer' then update public.orders set status='completed',updated_at=now() where id=p_order_id and status='out_for_delivery'; end if;
  return true;
end $$;
revoke all on function public.verify_handover_code(uuid,public.handover_stage,text) from public,anon;
grant execute on function public.verify_handover_code(uuid,public.handover_stage,text) to authenticated;

create or replace function public.admin_record_worker_earning(p_worker_id uuid,p_worker_role text,p_order_id uuid,p_amount numeric,p_adjustments numeric default 0,p_on_hold boolean default false,p_hold_reason text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_assigned boolean;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_worker_role not in ('writer','runner') or p_amount<=0 or p_amount>1000000 or coalesce(p_adjustments,0)<-p_amount then raise exception 'Enter a valid earning amount'; end if;
  if not exists(select 1 from public.orders o where o.id=p_order_id and o.status='completed' and o.financially_cleared_at is not null) then raise exception 'Worker earnings require a completed, financially cleared order'; end if;
  if (select count(distinct h.stage) from public.handover_events h where h.order_id=p_order_id)<>4 then raise exception 'All four QR + OTP handovers must be verified before earning is recorded'; end if;
  if p_worker_role='writer' then select exists(select 1 from public.order_assignments a where a.order_id=p_order_id and a.writer_id=p_worker_id) into v_assigned;
  else select exists(select 1 from public.runner_tasks t where t.order_id=p_order_id and t.runner_id=p_worker_id) into v_assigned; end if;
  if not v_assigned then raise exception 'Worker is not assigned to this order'; end if;
  insert into public.worker_earnings(worker_id,worker_role,order_id,gross_amount,adjustments,status,hold_reason,created_by)
    values(p_worker_id,p_worker_role,p_order_id,p_amount,coalesce(p_adjustments,0),case when p_on_hold then 'on_hold' else 'pending' end,case when p_on_hold then nullif(trim(p_hold_reason),'') else null end,auth.uid())
    on conflict(worker_id,worker_role,order_id) do nothing returning id into v_id;
  if v_id is null then raise exception 'An earning already exists for this worker and order'; end if;
  insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'earning_recorded','worker_earning',v_id,jsonb_build_object('worker_role',p_worker_role,'order_id',p_order_id,'amount',p_amount,'adjustments',coalesce(p_adjustments,0),'on_hold',p_on_hold));
  insert into public.financial_audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'worker_earning_recorded','worker_earning',v_id::text,jsonb_build_object('role',p_worker_role,'order_id',p_order_id,'amount',p_amount));
  return v_id;
end $$;
revoke all on function public.admin_record_worker_earning(uuid,text,uuid,numeric,numeric,boolean,text) from public,anon;
grant execute on function public.admin_record_worker_earning(uuid,text,uuid,numeric,numeric,boolean,text) to authenticated;

-- Edge-only admin assertion: callers must first validate the Supabase Auth JWT.
create or replace function public.finance_actor_is_admin(p_actor_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.user_roles where user_id=p_actor_id and role='admin')
$$;
revoke all on function public.finance_actor_is_admin(uuid) from public,anon,authenticated;
grant execute on function public.finance_actor_is_admin(uuid) to service_role;

