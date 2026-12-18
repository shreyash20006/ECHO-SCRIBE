-- ============================================================================
-- ECHO SCRIBE — Cashfree Payment Gateway Integration (Additive & Safe)
-- Preserves all existing Razorpay historical payments, webhook logs, refunds,
-- settlement records, and immutable financial_ledger rows without deletion.
-- ============================================================================

-- 1. Extend public.payments cleanly for Cashfree PG v3
alter table public.payments
  add column if not exists payment_gateway text not null default 'cashfree',
  add column if not exists cashfree_order_id text unique,
  add column if not exists cf_payment_id text unique,
  add column if not exists payment_session_id text;

update public.payments
set payment_gateway = 'razorpay'
where razorpay_order_id is not null and payment_gateway = 'cashfree' and cashfree_order_id is null;

alter table public.payments drop constraint if exists payments_payment_gateway_check;
alter table public.payments add constraint payments_payment_gateway_check
  check (payment_gateway in ('cashfree', 'razorpay'));

-- Replace the Razorpay-only capture check constraint dynamically so both
-- Cashfree captures and historical Razorpay captures pass integrity checks.
do $$
declare
  v_con record;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.payments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%captured%'
      and conname <> 'payments_status_check'
  loop
    execute format('alter table public.payments drop constraint if exists %I', v_con.conname);
  end loop;
end $$;

alter table public.payments drop constraint if exists payments_captured_provider_check;
alter table public.payments add constraint payments_captured_provider_check
  check (
    status <> 'captured'
    or (
      captured_at is not null
      and (
        (cashfree_order_id is not null and cf_payment_id is not null)
        or (razorpay_order_id is not null and razorpay_payment_id is not null)
      )
    )
  );

create index if not exists payments_cashfree_order_idx on public.payments(cashfree_order_id) where cashfree_order_id is not null;
create index if not exists payments_cf_payment_idx on public.payments(cf_payment_id) where cf_payment_id is not null;

-- 2. Extend webhook, refund, and settlement tables additively
alter table public.payment_webhook_events
  add column if not exists payment_gateway text not null default 'cashfree',
  add column if not exists cashfree_order_id text,
  add column if not exists cf_payment_id text;

update public.payment_webhook_events
set payment_gateway = 'razorpay'
where (razorpay_order_id is not null or razorpay_payment_id is not null)
  and payment_gateway = 'cashfree'
  and cashfree_order_id is null;

alter table public.refunds
  add column if not exists cashfree_refund_id text unique;

alter table public.settlement_records
  add column if not exists cashfree_settlement_id text unique;

-- Allow razorpay_settlement_id to be nullable going forward when Cashfree settlements are recorded
alter table public.settlement_records
  alter column razorpay_settlement_id drop not null;

-- 3. Cashfree payment attempt creation RPC (server-only via service_role)
create or replace function public.create_cashfree_payment_attempt(
  p_customer_id uuid,
  p_order_id uuid,
  p_payment_type text,
  p_idempotency_key text
)
returns table(
  id uuid,
  amount_paise bigint,
  currency text,
  payment_type text,
  cashfree_order_id text,
  payment_session_id text,
  status text,
  receipt text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_total bigint;
  v_paid bigint;
  v_amount bigint;
  v_receipt text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  if p_payment_type not in ('advance', 'full', 'balance', 'cod_advance')
     or length(coalesce(p_idempotency_key, '')) not between 12 and 128 then
    raise exception 'Invalid payment request';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id and o.customer_id = p_customer_id
  for update;

  if not found or v_order.quote_confirmed_at is null or v_order.total_amount_paise is null then
    raise exception 'A confirmed final quote is required before payment';
  end if;

  if v_order.status not in ('quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery') then
    raise exception 'Order is not eligible for payment';
  end if;

  v_total := v_order.total_amount_paise;
  select coalesce(sum(p.amount_paise), 0)::bigint
  into v_paid
  from public.payments as p
  where p.order_id = p_order_id and p.status = 'captured';

  if p_payment_type in ('advance', 'cod_advance') then
    if v_paid > 0 or exists(
      select 1 from public.payments as p
      where p.order_id = p_order_id and p.status in ('created', 'pending', 'authorized')
    ) then
      raise exception 'An advance or payment attempt already exists';
    end if;
    if p_payment_type = 'cod_advance' and not (v_order.cod_approved and v_order.payment_mode = 'cod') then
      raise exception 'Cash on delivery has not been approved';
    end if;
    if p_payment_type = 'advance' and v_order.payment_mode = 'cod' then
      raise exception 'Choose the approved COD advance option';
    end if;
    v_amount := (v_total * 30 + 50) / 100;
  elsif p_payment_type = 'balance' then
    if v_order.status not in ('ready_for_collection', 'out_for_delivery') then
      raise exception 'Remaining payment is available at final handover';
    end if;
    if v_paid <= 0 then
      raise exception 'No captured advance payment exists';
    end if;
    v_amount := greatest(v_total - v_paid, 0);
  else
    if v_order.payment_mode = 'cod' and not v_order.cod_approved then
      raise exception 'Cash on delivery has not been approved';
    end if;
    v_amount := greatest(v_total - v_paid, 0);
  end if;

  if v_amount <= 0 then
    raise exception 'This order has no online balance due';
  end if;

  select p.* into v_payment
  from public.payments as p
  where p.idempotency_key = p_idempotency_key;

  if found then
    if v_payment.order_id <> p_order_id or v_payment.customer_id <> p_customer_id or v_payment.payment_type <> p_payment_type then
      raise exception 'Idempotency key was already used for another payment';
    end if;
    return query
    select v_payment.id, v_payment.amount_paise, v_payment.currency, v_payment.payment_type,
           v_payment.cashfree_order_id, v_payment.payment_session_id, v_payment.status, v_payment.receipt;
    return;
  end if;

  if exists(
    select 1 from public.payments as p
    where p.order_id = p_order_id and p.status in ('created', 'pending', 'authorized')
  ) then
    raise exception 'A payment attempt is already in progress';
  end if;

  v_receipt := 'cf_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.payments(order_id, customer_id, payment_type, payment_gateway, amount_paise, idempotency_key, receipt)
  values(p_order_id, p_customer_id, p_payment_type, 'cashfree', v_amount, p_idempotency_key, v_receipt)
  returning * into v_payment;

  return query
  select v_payment.id, v_payment.amount_paise, v_payment.currency, v_payment.payment_type,
         v_payment.cashfree_order_id, v_payment.payment_session_id, v_payment.status, v_payment.receipt;
end;
$$;

revoke all on function public.create_cashfree_payment_attempt(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_cashfree_payment_attempt(uuid, uuid, text, text) to service_role;

-- 4. Attach Cashfree order & session token
create or replace function public.attach_cashfree_order(
  p_payment_id uuid,
  p_cashfree_order_id text,
  p_payment_session_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if nullif(trim(p_cashfree_order_id), '') is null or nullif(trim(p_payment_session_id), '') is null then
    raise exception 'Cashfree order ID and payment session ID are required';
  end if;

  update public.payments
  set cashfree_order_id = trim(p_cashfree_order_id),
      payment_session_id = trim(p_payment_session_id),
      payment_gateway = 'cashfree',
      status = 'pending',
      updated_at = now()
  where id = p_payment_id
    and status = 'created'
    and cashfree_order_id is null;

  if not found and not exists(
    select 1 from public.payments
    where id = p_payment_id and cashfree_order_id = trim(p_cashfree_order_id)
  ) then
    raise exception 'Payment attempt could not be linked';
  end if;
end;
$$;

revoke all on function public.attach_cashfree_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.attach_cashfree_order(uuid, text, text) to service_role;

-- 5. Mark Cashfree attempt failed
create or replace function public.mark_cashfree_attempt_failed(
  p_payment_id uuid,
  p_failure_code text,
  p_failure_description text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  update public.payments
  set status = 'failed',
      failure_code = left(nullif(p_failure_code, ''), 120),
      failure_description = left(nullif(p_failure_description, ''), 500),
      updated_at = now()
  where id = p_payment_id
    and status in ('created', 'pending', 'authorized');
end;
$$;

revoke all on function public.mark_cashfree_attempt_failed(uuid, text, text) from public, anon, authenticated;
grant execute on function public.mark_cashfree_attempt_failed(uuid, text, text) to service_role;

-- 6. Atomic Cashfree payment capture + ledger posting + order financial clearance
create or replace function public.record_cashfree_capture(
  p_payment_id uuid,
  p_cashfree_order_id text,
  p_cf_payment_id text,
  p_amount_paise bigint,
  p_currency text,
  p_method text,
  p_source text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments%rowtype;
  v_total bigint;
  v_paid bigint;
  v_cod bigint;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if p_source not in ('checkout', 'webhook') then
    raise exception 'Invalid payment verification source';
  end if;

  select * into v from public.payments where id = p_payment_id for update;
  if not found
     or v.cashfree_order_id is distinct from p_cashfree_order_id
     or v.amount_paise <> p_amount_paise
     or v.currency <> p_currency then
    raise exception 'Provider payment does not match the internal payment';
  end if;

  if v.status = 'captured' then
    if v.cf_payment_id = p_cf_payment_id then
      return false;
    end if;
    raise exception 'Payment was already captured with another provider transaction';
  end if;

  if v.status in ('refunded', 'partially_refunded') then
    raise exception 'A refunded payment cannot be recaptured';
  end if;

  update public.payments
  set status = 'captured',
      payment_gateway = 'cashfree',
      cf_payment_id = p_cf_payment_id,
      payment_method = nullif(p_method, ''),
      captured_at = coalesce(captured_at, now()),
      updated_at = now()
  where id = p_payment_id;

  insert into public.financial_ledger(
    account_user_id, account_type, order_id, payment_id, entry_type,
    direction, amount_paise, reference_key, description, source
  )
  values(
    v.customer_id,
    'customer_collection',
    v.order_id,
    v.id,
    case when v.payment_type = 'balance' then 'remaining_payment_captured' else 'customer_payment_captured' end,
    'credit',
    v.amount_paise,
    'cashfree-capture:' || v.id,
    'Verified Cashfree payment captured',
    p_source
  )
  on conflict(reference_key) do nothing;

  select total_amount_paise into v_total from public.orders where id = v.order_id;
  select coalesce(sum(amount_paise), 0)::bigint into v_paid from public.payments where order_id = v.order_id and status = 'captured';
  select coalesce(sum(amount_paise), 0)::bigint into v_cod from public.cod_collections where order_id = v.order_id;

  update public.orders
  set financially_cleared_at = case
        when v_paid + v_cod >= v_total then coalesce(financially_cleared_at, now())
        else null
      end,
      updated_at = now()
  where id = v.order_id;

  return true;
end;
$$;

revoke all on function public.record_cashfree_capture(uuid, text, text, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.record_cashfree_capture(uuid, text, text, bigint, text, text, text) to service_role;
