-- ============================================================================
-- ECHO SCRIBE — Pay Order 30% Advance / Full / Balance Using Echo Wallet
--
-- SAFETY:
--   - Additive, idempotent, zero data loss.
--   - Server-side atomic SECURITY DEFINER RPC (FOR UPDATE locks on order + wallet).
--   - Preserves all existing Cashfree & Razorpay rows, triggers, and ledger rules.
--   - Inserts a genuine status='captured' row into public.payments so existing
--     writer auto-broadcast & runner dispatch triggers fire automatically!
--   - Run on STAGING first, then production Supabase SQL Editor after review.
-- ============================================================================

-- 1. Extend public.echo_wallet_transactions txn_type check to include 'order_payment'
do $$
declare
  v_name text;
begin
  if to_regclass('public.echo_wallet_transactions') is null then
    raise exception 'echo_wallet_transactions table not found. Run wallet migration first.';
  end if;

  for v_name in
    select conname
    from pg_constraint
    where conrelid = 'public.echo_wallet_transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%txn_type%'
  loop
    execute format('alter table public.echo_wallet_transactions drop constraint %I', v_name);
  end loop;

  alter table public.echo_wallet_transactions
    add constraint echo_wallet_transactions_txn_type_check
    check (txn_type in (
      'topup',
      'referral_bonus',
      'referral_welcome',
      'note_purchase',
      'note_earning',
      'mini_service_payment',
      'mentorship_payment',
      'order_payment',
      'admin_adjustment',
      'refund'
    ));
end $$;

-- 2. Extend public.payments constraints to support 'echo_wallet' gateway captures
alter table public.payments drop constraint if exists payments_payment_gateway_check;
alter table public.payments add constraint payments_payment_gateway_check
  check (payment_gateway in ('cashfree', 'razorpay', 'echo_wallet'));

alter table public.payments drop constraint if exists payments_captured_provider_check;
alter table public.payments add constraint payments_captured_provider_check
  check (
    status <> 'captured'
    or (
      captured_at is not null
      and (
        (cashfree_order_id is not null and cf_payment_id is not null)
        or (razorpay_order_id is not null and razorpay_payment_id is not null)
        or (payment_gateway = 'echo_wallet' and receipt is not null)
      )
    )
  );

-- 3. Atomic RPC: Pay order 30% advance / cod_advance / full / balance via Echo Wallet
create or replace function public.pay_order_with_wallet(
  p_order_id uuid,
  p_payment_type text default 'advance'
)
returns table(
  payment_id uuid,
  receipt text,
  amount_paise bigint,
  remaining_balance_paise bigint,
  payment_type text,
  paid_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_total bigint;
  v_paid bigint;
  v_cod bigint;
  v_adv integer;
  v_amount bigint;
  v_balance bigint;
  v_remaining bigint;
  v_receipt text;
  v_idem text;
  v_payment_id uuid;
  v_now timestamptz := now();
  v_label text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_payment_type not in ('advance', 'cod_advance', 'full', 'balance') then
    raise exception 'Invalid payment type';
  end if;

  -- Lock order row first to prevent duplicate advance/full payments
  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id and o.customer_id = v_uid
  for update;

  if not found or v_order.quote_confirmed_at is null or coalesce(v_order.total_amount_paise, 0) <= 0 then
    raise exception 'A confirmed final quote is required before payment';
  end if;

  if v_order.status not in ('quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery') then
    raise exception 'Order is not eligible for payment';
  end if;

  -- Guard against paying twice while a recent online Cashfree attempt is active
  if exists (
    select 1 from public.payments as p
    where p.order_id = p_order_id
      and (
        p.status = 'authorized'
        or (p.status in ('created', 'pending') and p.created_at > now() - interval '15 minutes')
      )
  ) then
    raise exception 'An online Cashfree payment is currently in progress. Wait or verify it before paying from Echo Wallet.';
  end if;

  v_total := v_order.total_amount_paise;
  select coalesce(sum(p.amount_paise), 0)::bigint into v_paid
  from public.payments as p
  where p.order_id = p_order_id and p.status = 'captured';

  select coalesce(sum(c.amount_paise), 0)::bigint into v_cod
  from public.cod_collections as c
  where c.order_id = p_order_id;

  if p_payment_type in ('advance', 'cod_advance') then
    if v_paid > 0 then
      raise exception 'An advance payment has already been captured for this order';
    end if;
    if p_payment_type = 'cod_advance' and not (v_order.cod_approved and v_order.payment_mode = 'cod') then
      raise exception 'Pay on delivery has not been approved for this order';
    end if;
    if p_payment_type = 'advance' and v_order.payment_mode = 'cod' then
      raise exception 'Choose the approved COD advance option';
    end if;
    v_adv := coalesce(nullif(v_order.advance_percent, 0), 30);
    v_amount := least(ceil(v_total::numeric * v_adv / 100)::bigint, v_total);
    v_label := format('Order #%s (%s%% advance)', upper(left(p_order_id::text, 8)), v_adv);
  elsif p_payment_type = 'balance' then
    if v_order.status not in ('ready_for_collection', 'out_for_delivery') then
      raise exception 'Remaining balance payment is available at final handover';
    end if;
    if v_paid <= 0 then
      raise exception 'No captured advance payment exists yet';
    end if;
    v_amount := greatest(v_total - v_paid - v_cod, 0);
    v_label := format('Order #%s (final balance)', upper(left(p_order_id::text, 8)));
  else
    if v_order.payment_mode = 'cod' and not v_order.cod_approved then
      raise exception 'Pay on delivery has not been approved for this order';
    end if;
    v_amount := greatest(v_total - v_paid - v_cod, 0);
    v_label := format('Order #%s (full payment)', upper(left(p_order_id::text, 8)));
  end if;

  if v_amount <= 0 then
    raise exception 'This order has no balance due';
  end if;

  -- Lock wallet row and verify full balance (atomic debit, never goes negative)
  insert into public.echo_wallets(user_id) values (v_uid) on conflict (user_id) do nothing;
  select w.balance_paise into v_balance
  from public.echo_wallets as w
  where w.user_id = v_uid
  for update;

  if coalesce(v_balance, 0) < v_amount then
    raise exception 'Insufficient Echo Wallet balance. Please top up your wallet or pay with Cashfree.';
  end if;

  v_remaining := v_balance - v_amount;
  v_receipt := 'wl_' || replace(gen_random_uuid()::text, '-', '');
  v_idem := 'wallet_' || replace(gen_random_uuid()::text, '-', '');

  -- 1) Debit Echo Wallet
  update public.echo_wallets
  set balance_paise = balance_paise - v_amount,
      total_debited_paise = total_debited_paise + v_amount,
      updated_at = v_now
  where user_id = v_uid;

  -- 2) Insert genuine captured payment row (fires writer auto-offer + runner triggers)
  insert into public.payments(
    order_id,
    customer_id,
    payment_type,
    payment_gateway,
    amount_paise,
    currency,
    status,
    idempotency_key,
    receipt,
    payment_method,
    captured_at,
    created_at,
    updated_at
  ) values (
    p_order_id,
    v_uid,
    p_payment_type,
    'echo_wallet',
    v_amount,
    'INR',
    'captured',
    v_idem,
    v_receipt,
    'echo_wallet',
    v_now,
    v_now,
    v_now
  )
  returning id into v_payment_id;

  -- 3) Record wallet debit transaction history
  insert into public.echo_wallet_transactions(
    user_id,
    direction,
    txn_type,
    amount_paise,
    status,
    description,
    reference_id,
    payment_method,
    paid_at,
    created_at
  ) values (
    v_uid,
    'debit',
    'order_payment',
    v_amount,
    'success',
    v_label,
    v_payment_id::text,
    'echo_wallet',
    v_now,
    v_now
  );

  -- 4) Record immutable financial_ledger entry
  insert into public.financial_ledger(
    account_user_id,
    account_type,
    order_id,
    payment_id,
    entry_type,
    direction,
    amount_paise,
    reference_key,
    description,
    source
  ) values (
    v_uid,
    'customer_collection',
    p_order_id,
    v_payment_id,
    case when p_payment_type = 'balance' then 'remaining_payment_captured' else 'customer_payment_captured' end,
    'credit',
    v_amount,
    'wallet-capture:' || v_payment_id::text,
    'Verified Echo Wallet payment captured',
    'checkout'
  )
  on conflict (reference_key) do nothing;

  -- 5) Update order financial clearance when paid in full
  update public.orders
  set financially_cleared_at = case
        when (v_paid + v_amount + v_cod) >= v_total then coalesce(financially_cleared_at, v_now)
        else financially_cleared_at
      end,
      updated_at = v_now
  where id = p_order_id;

  -- 6) Guarantee writer offers auto-broadcast if helper exists (idempotent)
  if to_regprocedure('public.auto_broadcast_writer_offers(uuid)') is not null then
    perform public.auto_broadcast_writer_offers(p_order_id);
  end if;

  return query
  select v_payment_id, v_receipt, v_amount, v_remaining, p_payment_type, v_now;
end;
$$;

revoke all on function public.pay_order_with_wallet(uuid, text) from public, anon;
grant execute on function public.pay_order_with_wallet(uuid, text) to authenticated, service_role;
