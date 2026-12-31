-- =============================================================================
-- ECHO SCRIBE — confirmed platform bug fixes
-- Idempotent. Aligns git with live payment/handover guards and closes remaining
-- wallet, refund, library, mentorship, and notification races.
-- Do not reintroduce hardcoded handover OTP literals.
-- =============================================================================

-- 1. Drop the weak text-stage handover verifier if a replay ever recreates it.
do $$
begin
  if to_regprocedure('public.verify_handover_code(uuid, text, text)') is not null then
    execute 'revoke all on function public.verify_handover_code(uuid, text, text) from public, anon, authenticated';
    execute 'drop function public.verify_handover_code(uuid, text, text)';
  end if;
end $$;

-- 2. Net online paid amount: captured + partially_refunded, minus non-failed refunds.
create or replace function private.order_net_online_paid_paise(p_order_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    coalesce((
      select sum(p.amount_paise)
      from public.payments p
      where p.order_id = p_order_id
        and p.status in ('captured', 'partially_refunded')
    ), 0)
    - coalesce((
      select sum(r.amount_paise)
      from public.refunds r
      where r.order_id = p_order_id
        and r.status not in ('failed', 'rejected')
    ), 0),
    0
  )::bigint;
$$;

revoke all on function private.order_net_online_paid_paise(uuid) from public, anon, authenticated;

-- 3. Cashfree attempt math: order advance_percent, ceil, net paid.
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
  v_net_paid bigint;
  v_adv integer;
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
  v_net_paid := private.order_net_online_paid_paise(p_order_id);

  if p_payment_type in ('advance', 'cod_advance') then
    if v_net_paid > 0 or exists(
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
    v_adv := coalesce(nullif(v_order.advance_percent, 0), 30);
    v_amount := least(ceil(v_total::numeric * v_adv / 100)::bigint, v_total);
  elsif p_payment_type = 'balance' then
    if v_order.status not in ('ready_for_collection', 'out_for_delivery') then
      raise exception 'Remaining payment is available at final handover';
    end if;
    if v_net_paid <= 0 then
      raise exception 'No captured advance payment exists';
    end if;
    v_amount := greatest(v_total - v_net_paid, 0);
  else
    if v_order.payment_mode = 'cod' and not v_order.cod_approved then
      raise exception 'Cash on delivery has not been approved';
    end if;
    v_amount := greatest(v_total - v_net_paid, 0);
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

-- 4. Writer accept after auto-broadcast (quote_confirmed or matching).
create or replace function public.accept_order_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order uuid;
  v_customer uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles where user_id = auth.uid() and role = 'writer')
     or not exists (select 1 from public.writer_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'Approved writer access required';
  end if;

  select o.id, o.customer_id
  into v_order, v_customer
  from public.order_offers f
  join public.orders o on o.id = f.order_id
  where f.id = p_offer_id
    and f.writer_id = auth.uid()
    and f.status = 'offered'
    and f.expires_at > now()
    and o.status in ('quote_confirmed', 'matching')
    and not exists (select 1 from public.order_assignments oa where oa.order_id = o.id)
  for update of f, o;

  if v_order is null then
    raise exception 'Offer expired or already accepted by another writer';
  end if;

  update public.order_offers
  set status = 'accepted', accepted_at = now()
  where id = p_offer_id;

  begin
    update public.order_offers
    set status = 'expired', expires_at = now()
    where order_id = v_order and id <> p_offer_id and status = 'offered';
  exception when check_violation or invalid_text_representation then
    update public.order_offers
    set expires_at = now()
    where order_id = v_order and id <> p_offer_id and status = 'offered';
  end;

  insert into public.order_assignments(order_id, customer_id, writer_id)
  values (v_order, v_customer, auth.uid())
  on conflict (order_id) do nothing;

  update public.orders
  set status = 'assigned', updated_at = now()
  where id = v_order;

  if to_regprocedure('public.runner_ensure_job_offer(uuid)') is not null then
    perform public.runner_ensure_job_offer(v_order);
  end if;

  return v_order;
end;
$$;

revoke all on function public.accept_order_offer(uuid) from public, anon;
grant execute on function public.accept_order_offer(uuid) to authenticated;

-- 5. Wallet top-up capture only from pending.
create or replace function public.record_wallet_cashfree_capture(
  p_txn_id uuid,
  p_cashfree_order_id text,
  p_cf_payment_id text,
  p_amount_paise bigint,
  p_method text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_txn public.echo_wallet_transactions%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  select * into v_txn
  from public.echo_wallet_transactions
  where id = p_txn_id
  for update;

  if not found then
    raise exception 'Wallet transaction not found';
  end if;
  if coalesce(btrim(p_cf_payment_id), '') = '' then
    raise exception 'cf_payment_id is required';
  end if;
  if v_txn.status = 'success' or v_txn.cf_payment_id is not null or v_txn.paid_at is not null then
    return false;
  end if;
  if v_txn.status <> 'pending' then
    raise exception 'Wallet top-up is not pending';
  end if;
  if exists (
    select 1 from public.echo_wallet_transactions
    where cf_payment_id = btrim(p_cf_payment_id) and id <> p_txn_id
  ) then
    return false;
  end if;
  if v_txn.cashfree_order_id is distinct from btrim(p_cashfree_order_id) then
    raise exception 'Cashfree order mismatch';
  end if;
  if v_txn.amount_paise <> p_amount_paise then
    raise exception 'Top-up amount mismatch';
  end if;

  insert into public.echo_wallets(user_id) values (v_txn.user_id) on conflict (user_id) do nothing;

  update public.echo_wallets
  set balance_paise = balance_paise + p_amount_paise,
      total_credited_paise = total_credited_paise + p_amount_paise,
      updated_at = now()
  where user_id = v_txn.user_id;

  update public.echo_wallet_transactions
  set status = 'success',
      cf_payment_id = btrim(p_cf_payment_id),
      payment_method = coalesce(nullif(btrim(p_method), ''), 'cashfree'),
      paid_at = now()
  where id = p_txn_id
    and status = 'pending';

  if not found then
    raise exception 'Wallet top-up is not pending';
  end if;

  return true;
end;
$$;

revoke all on function public.record_wallet_cashfree_capture(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_wallet_cashfree_capture(uuid, text, text, bigint, text) to service_role;

-- 6. Runner dispatch uses net paid, including partial refunds.
create or replace function private.order_cleared_for_runner_dispatch(p_order_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_required bigint;
  v_paid bigint;
  v_cod bigint;
  v_adv integer;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return false; end if;

  if v_order.payment_mode = 'cod' and v_order.cod_approved = true then
    return true;
  end if;

  if coalesce(v_order.total_amount_paise, 0) <= 0 then
    return false;
  end if;

  v_adv := coalesce(nullif(v_order.advance_percent, 0), 30);
  v_required := ceil(v_order.total_amount_paise::numeric * v_adv / 100)::bigint;
  v_paid := private.order_net_online_paid_paise(p_order_id);

  select coalesce(sum(c.amount_paise), 0)::bigint into v_cod
  from public.cod_collections c
  where c.order_id = p_order_id;

  return (v_paid + v_cod) >= v_required;
end;
$$;

-- 7. Wallet order payment uses the same net-paid math.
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
  v_paid := private.order_net_online_paid_paise(p_order_id);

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

  update public.echo_wallets
  set balance_paise = balance_paise - v_amount,
      total_debited_paise = total_debited_paise + v_amount,
      updated_at = v_now
  where user_id = v_uid;

  insert into public.payments(
    order_id, customer_id, payment_type, payment_gateway, amount_paise, currency, status,
    idempotency_key, receipt, payment_method, captured_at, created_at, updated_at
  ) values (
    p_order_id, v_uid, p_payment_type, 'echo_wallet', v_amount, 'INR', 'captured',
    v_idem, v_receipt, 'echo_wallet', v_now, v_now, v_now
  )
  returning id into v_payment_id;

  insert into public.echo_wallet_transactions(
    user_id, direction, txn_type, amount_paise, status, description, reference_id, payment_method, paid_at, created_at
  ) values (
    v_uid, 'debit', 'order_payment', v_amount, 'success', v_label, v_payment_id::text, 'echo_wallet', v_now, v_now
  );

  insert into public.financial_ledger(
    account_user_id, account_type, order_id, payment_id, entry_type, direction, amount_paise, reference_key, description, source
  ) values (
    v_uid, 'customer_collection', p_order_id, v_payment_id,
    case when p_payment_type = 'balance' then 'remaining_payment_captured' else 'customer_payment_captured' end,
    'credit', v_amount, 'wallet-capture:' || v_payment_id::text, 'Verified Echo Wallet payment captured', 'checkout'
  )
  on conflict (reference_key) do nothing;

  update public.orders
  set financially_cleared_at = case
        when (v_paid + v_amount + v_cod) >= v_total then coalesce(financially_cleared_at, v_now)
        else financially_cleared_at
      end,
      updated_at = v_now
  where id = p_order_id;

  if to_regprocedure('public.auto_broadcast_writer_offers(uuid)') is not null then
    perform public.auto_broadcast_writer_offers(p_order_id);
  end if;

  return query
  select v_payment_id, v_receipt, v_amount, v_remaining, p_payment_type, v_now;
end;
$$;

revoke all on function public.pay_order_with_wallet(uuid, text) from public, anon;
grant execute on function public.pay_order_with_wallet(uuid, text) to authenticated;

-- 7b. Capture clearance uses net paid, including partial refunds.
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
  v_paid := private.order_net_online_paid_paise(v.order_id);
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

-- 8. Mentorship capture guards (already live; keep git in sync).
create or replace function public.record_mentorship_cashfree_capture(
  p_booking_id uuid,
  p_cashfree_order_id text,
  p_cf_payment_id text,
  p_amount_paise bigint,
  p_method text default 'cashfree'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.mentorship_bookings%rowtype;
  v_slot public.mentorship_slots%rowtype;
  v_taken integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  select * into v_booking
  from public.mentorship_bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'Mentorship booking not found';
  end if;

  if v_booking.payment_status = 'success' and v_booking.booking_status in ('paid', 'confirmed') then
    return false;
  end if;

  if v_booking.booking_status in ('refunded', 'cancelled', 'expired', 'completed', 'failed')
     or v_booking.payment_status in ('refunded', 'refund_processing') then
    raise exception 'Booking is no longer eligible for capture (status: % / %)',
      v_booking.booking_status, v_booking.payment_status;
  end if;

  if v_booking.booking_status not in ('pending_payment', 'payment_verification_pending') then
    raise exception 'Booking is not awaiting payment capture (status: %)', v_booking.booking_status;
  end if;

  if v_booking.cashfree_order_id is distinct from btrim(p_cashfree_order_id) then
    raise exception 'Cashfree order reference mismatch';
  end if;

  if v_booking.amount_paise <> p_amount_paise then
    raise exception 'Captured payment amount mismatch';
  end if;

  if v_booking.slot_id is not null then
    select * into v_slot
    from public.mentorship_slots
    where id = v_booking.slot_id
    for update;

    if found then
      select count(*) into v_taken
      from public.mentorship_bookings
      where slot_id = v_booking.slot_id
        and id <> v_booking.id
        and (
          booking_status in ('paid', 'confirmed')
          or (
            booking_status in ('pending_payment', 'payment_verification_pending')
            and (hold_expires_at is null or hold_expires_at > now())
          )
        );

      if v_taken >= coalesce(v_slot.capacity, 1) then
        raise exception 'Mentorship slot capacity is already full; manual refund required for payment %', btrim(p_cf_payment_id);
      end if;
    end if;
  end if;

  update public.mentorship_bookings
  set booking_status = 'paid',
      payment_status = 'success',
      payment_reference = btrim(p_cf_payment_id),
      cf_payment_id = btrim(p_cf_payment_id),
      payment_method = left(coalesce(nullif(btrim(p_method), ''), 'cashfree'), 64),
      payment_provider = 'cashfree',
      paid_at = now(),
      hold_expires_at = null,
      meet_status = case when meet_status = 'ready' then meet_status else 'pending' end,
      updated_at = now()
  where id = p_booking_id;

  return true;
end;
$$;

revoke all on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) to service_role;

-- 9. Attach Cashfree ids only when the booking is still unpaid and ids are free or identical.
create or replace function public.attach_mentorship_cashfree_order(
  p_booking_id uuid,
  p_cashfree_order_id text,
  p_payment_session_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  if p_booking_id is null
     or nullif(btrim(coalesce(p_cashfree_order_id, '')), '') is null
     or nullif(btrim(coalesce(p_payment_session_id, '')), '') is null then
    raise exception 'Invalid Cashfree order metadata';
  end if;

  update public.mentorship_bookings
  set cashfree_order_id = btrim(p_cashfree_order_id),
      cashfree_payment_session_id = btrim(p_payment_session_id),
      payment_provider = 'cashfree',
      updated_at = now()
  where id = p_booking_id
    and booking_status in ('pending_payment', 'payment_verification_pending')
    and payment_status not in ('success', 'refunded', 'refund_processing')
    and (
      cashfree_order_id is null
      or cashfree_order_id = btrim(p_cashfree_order_id)
    );

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.attach_mentorship_cashfree_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.attach_mentorship_cashfree_order(uuid, text, text) to service_role;

-- 10. Wallet payment cannot race an open Cashfree mentorship checkout.
create or replace function public.pay_mentorship_booking_with_wallet(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.mentorship_bookings%rowtype;
  v_balance bigint;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  perform public.release_expired_mentorship_holds();

  select * into v_booking
  from public.mentorship_bookings
  where id = p_booking_id
  for update;

  if not found or v_booking.student_id <> v_uid then
    raise exception 'Booking not found';
  end if;

  if v_booking.payment_status = 'success' and v_booking.booking_status in ('paid', 'confirmed') then
    return false;
  end if;

  if v_booking.booking_status not in ('pending_payment', 'payment_verification_pending') then
    raise exception 'This booking is not eligible for wallet payment';
  end if;

  if v_booking.cashfree_order_id is not null then
    raise exception 'A Cashfree checkout is already open for this booking. Finish or wait for it to expire before paying with Echo Wallet.';
  end if;

  if v_booking.hold_expires_at is not null and v_booking.hold_expires_at < now() then
    raise exception 'This booking hold has expired. Please choose the slot again.';
  end if;

  if v_booking.amount_paise < 100 then
    raise exception 'Invalid booking payment amount';
  end if;

  insert into public.echo_wallets(user_id) values (v_uid) on conflict (user_id) do nothing;
  select balance_paise into v_balance from public.echo_wallets where user_id = v_uid for update;
  if coalesce(v_balance, 0) < v_booking.amount_paise then
    raise exception 'Insufficient Echo Wallet balance. Please top up your wallet first.';
  end if;

  update public.echo_wallets
  set balance_paise = balance_paise - v_booking.amount_paise,
      total_debited_paise = total_debited_paise + v_booking.amount_paise,
      updated_at = now()
  where user_id = v_uid;

  insert into public.echo_wallet_transactions(
    user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at
  ) values (
    v_uid, 'debit', 'mentorship_payment', v_booking.amount_paise, 'success',
    'Mentorship session booking', v_booking.id::text, now()
  );

  update public.mentorship_bookings
  set booking_status = 'paid',
      payment_status = 'success',
      payment_method = 'echo_wallet',
      payment_provider = 'echo_wallet',
      payment_reference = 'WALLET_' || replace(v_booking.id::text, '-', ''),
      paid_at = now(),
      hold_expires_at = null,
      meet_status = 'pending',
      updated_at = now()
  where id = v_booking.id;

  return true;
end;
$$;

revoke all on function public.pay_mentorship_booking_with_wallet(uuid) from public, anon;
grant execute on function public.pay_mentorship_booking_with_wallet(uuid) to authenticated;

-- 11. Reopening an unpaid hold clears a previous Cashfree session.
create or replace function public.clear_mentorship_cashfree_on_hold_reuse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.booking_status in ('pending_payment', 'payment_verification_pending')
     and new.payment_status not in ('success', 'free')
     and (
       old.booking_status is distinct from new.booking_status
       or old.hold_expires_at is distinct from new.hold_expires_at
       or old.slot_id is distinct from new.slot_id
     )
     and (old.hold_expires_at is null or old.hold_expires_at < now() or old.booking_status in ('failed', 'expired', 'cancelled'))
  then
    new.cashfree_order_id := null;
    new.cashfree_payment_session_id := null;
    new.cf_payment_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_clear_mentorship_cashfree_on_hold_reuse on public.mentorship_bookings;
create trigger trg_clear_mentorship_cashfree_on_hold_reuse
before update on public.mentorship_bookings
for each row
execute function public.clear_mentorship_cashfree_on_hold_reuse();

-- 12. Notification claim: pending first, retry failed.
alter table public.growth_notification_logs
  drop constraint if exists growth_notification_logs_status_check;
alter table public.growth_notification_logs
  add constraint growth_notification_logs_status_check
  check (status in ('pending', 'sent', 'skipped', 'failed'));

-- 13. Library catalog hides paid file URLs from students who have not purchased.
drop policy if exists "Public view published resources" on public.library_resources;
create policy "Admins and owners read library resources"
  on public.library_resources
  for select
  to authenticated
  using (
    private.is_admin()
    or created_by = auth.uid()
    or exists (
      select 1 from private.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('admin', 'subadmin')
    )
  );

create or replace view public.library_catalog
with (security_invoker = false)
as
select
  r.id,
  r.title,
  r.description,
  r.stream_slug,
  r.course_slug,
  r.branch_slug,
  r.university_name,
  r.academic_year,
  r.semester,
  r.subject_name,
  r.unit_name,
  r.resource_type,
  r.language,
  r.author_name,
  r.hosting_provider,
  case
    when coalesce(r.is_premium, false) = false or coalesce(r.price_paise, 0) <= 0 then r.file_url
    when auth.uid() is not null and (
      private.is_admin()
      or r.created_by = auth.uid()
      or exists (
        select 1 from public.library_resource_purchases p
        where p.resource_id = r.id and p.user_id = auth.uid()
      )
    ) then r.file_url
    else null
  end as file_url,
  case
    when coalesce(r.is_premium, false) = false or coalesce(r.price_paise, 0) <= 0 then r.storage_path
    when auth.uid() is not null and (
      private.is_admin()
      or r.created_by = auth.uid()
      or exists (
        select 1 from public.library_resource_purchases p
        where p.resource_id = r.id and p.user_id = auth.uid()
      )
    ) then r.storage_path
    else null
  end as storage_path,
  r.file_size_bytes,
  r.is_premium,
  r.price_paise,
  r.thumbnail_url,
  r.is_published,
  r.download_count,
  r.created_at,
  r.updated_at
from public.library_resources r
where r.is_published = true;

revoke all on public.library_catalog from public;
grant select on public.library_catalog to anon, authenticated;
revoke select on public.library_resources from anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'library-files',
  'library-files',
  false,
  52428800,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false;

drop policy if exists "Admins upload library files" on storage.objects;
create policy "Admins upload library files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'library-files'
    and private.is_admin()
  );

drop policy if exists "Admins manage library files" on storage.objects;
create policy "Admins manage library files"
  on storage.objects for all to authenticated
  using (bucket_id = 'library-files' and private.is_admin())
  with check (bucket_id = 'library-files' and private.is_admin());

drop policy if exists "Entitled readers download library files" on storage.objects;
create policy "Entitled readers download library files"
  on storage.objects for select
  using (
    bucket_id = 'library-files'
    and exists (
      select 1
      from public.library_resources r
      where r.storage_path = storage.objects.name
        and r.is_published = true
        and (
          coalesce(r.is_premium, false) = false
          or coalesce(r.price_paise, 0) <= 0
          or private.is_admin()
          or r.created_by = auth.uid()
          or exists (
            select 1 from public.library_resource_purchases p
            where p.resource_id = r.id and p.user_id = auth.uid()
          )
        )
    )
  );

-- 14. Atomic refund reservation.
do $$
declare
  v_name text;
begin
  for v_name in
    select conname
    from pg_constraint
    where conrelid = 'public.mentorship_bookings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%payment_status%'
  loop
    execute format('alter table public.mentorship_bookings drop constraint %I', v_name);
  end loop;
end $$;
alter table public.mentorship_bookings
  add constraint mentorship_bookings_payment_status_check
  check (payment_status in ('free', 'pending', 'success', 'failed', 'refunded', 'refund_processing'));

create table if not exists public.mentorship_booking_refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.mentorship_bookings(id),
  student_id uuid not null references auth.users(id),
  amount_paise bigint not null check (amount_paise > 0),
  reason text not null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'failed')),
  refund_ref text not null unique,
  provider_refund_id text,
  provider_status text,
  refund_mode text not null check (refund_mode in ('cashfree_source', 'echo_wallet')),
  reviewed_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mentorship_booking_refunds enable row level security;
drop policy if exists mentorship_booking_refunds_admin_read on public.mentorship_booking_refunds;
create policy mentorship_booking_refunds_admin_read
  on public.mentorship_booking_refunds for select to authenticated
  using (private.is_admin() or student_id = auth.uid());
grant select on public.mentorship_booking_refunds to authenticated;
grant select, insert, update on public.mentorship_booking_refunds to service_role;

create or replace function public.admin_reserve_order_refund(
  p_payment_id uuid,
  p_amount_paise bigint,
  p_reason text,
  p_actor_id uuid,
  p_refund_ref text,
  p_refund_mode text
)
returns table(
  refund_id uuid,
  payment_id uuid,
  order_id uuid,
  customer_id uuid,
  already_refunded bigint,
  payment_amount bigint,
  cashfree_order_id text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
  v_already bigint;
  v_refund_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if p_amount_paise is null or p_amount_paise < 100 then
    raise exception 'Refund amount must be at least 100 paise';
  end if;
  if p_refund_mode not in ('cashfree_source', 'echo_wallet') then
    raise exception 'Unsupported refund destination';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Refund reason is required';
  end if;

  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment record not found';
  end if;
  if v_payment.status not in ('captured', 'partially_refunded') then
    raise exception 'Cannot refund a payment with status %', v_payment.status;
  end if;
  if exists (select 1 from public.refunds where cashfree_refund_id = btrim(p_refund_ref)) then
    raise exception 'A refund with this reference is already in progress or processed';
  end if;

  select coalesce(sum(r.amount_paise), 0) into v_already
  from public.refunds r
  where r.payment_id = p_payment_id
    and r.status not in ('failed', 'rejected');

  if v_already + p_amount_paise > v_payment.amount_paise then
    raise exception 'Refund exceeds remaining refundable amount';
  end if;

  insert into public.refunds(
    payment_id, order_id, customer_id, cashfree_refund_id, amount_paise, reason, status, reviewed_by, reviewed_at, provider_status
  ) values (
    v_payment.id, v_payment.order_id, v_payment.customer_id, p_refund_ref, p_amount_paise, trim(p_reason),
    'processing', p_actor_id, now(), 'reserved'
  )
  returning id into v_refund_id;

  return query select v_refund_id, v_payment.id, v_payment.order_id, v_payment.customer_id, v_already, v_payment.amount_paise, v_payment.cashfree_order_id;
end;
$$;

create or replace function public.admin_finalize_order_refund(
  p_refund_id uuid,
  p_provider_refund_id text,
  p_provider_status text,
  p_refund_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.refunds%rowtype;
  v_payment public.payments%rowtype;
  v_refunded bigint;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  if p_refund_status not in ('processed', 'processing', 'partially_refunded') then
    raise exception 'Invalid refund status';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'Refund reservation not found';
  end if;

  select * into v_payment from public.payments where id = v_refund.payment_id for update;

  update public.refunds
  set cashfree_refund_id = coalesce(nullif(p_provider_refund_id, ''), cashfree_refund_id),
      provider_status = left(coalesce(p_provider_status, provider_status), 80),
      status = p_refund_status,
      updated_at = now()
  where id = p_refund_id;

  select coalesce(sum(r.amount_paise), 0) into v_refunded
  from public.refunds r
  where r.payment_id = v_payment.id
    and r.status not in ('failed', 'rejected');

  update public.payments
  set status = case when v_refunded >= v_payment.amount_paise then 'refunded' else 'partially_refunded' end,
      updated_at = now()
  where id = v_payment.id;
end;
$$;

create or replace function public.admin_fail_order_refund(p_refund_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  update public.refunds
  set status = 'failed',
      provider_status = left(coalesce(p_reason, 'failed'), 80),
      updated_at = now()
  where id = p_refund_id
    and status = 'processing';
end;
$$;

create or replace function public.admin_reserve_mentorship_refund(
  p_booking_id uuid,
  p_amount_paise bigint,
  p_reason text,
  p_actor_id uuid,
  p_refund_ref text,
  p_refund_mode text
)
returns table(
  refund_id uuid,
  booking_id uuid,
  student_id uuid,
  already_refunded bigint,
  booking_amount bigint,
  cashfree_order_id text,
  session_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.mentorship_bookings%rowtype;
  v_already bigint;
  v_refund_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  select * into v_booking from public.mentorship_bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Mentorship booking not found';
  end if;
  if v_booking.payment_status <> 'success' or coalesce(v_booking.amount_paise, 0) <= 0 then
    raise exception 'Only paid mentorship bookings can be refunded';
  end if;

  select coalesce(sum(r.amount_paise), 0) into v_already
  from public.mentorship_booking_refunds r
  where r.booking_id = p_booking_id
    and r.status <> 'failed';

  if p_amount_paise < 100 or v_already + p_amount_paise > v_booking.amount_paise then
    raise exception 'Refund exceeds remaining refundable amount';
  end if;

  insert into public.mentorship_booking_refunds(
    booking_id, student_id, amount_paise, reason, status, refund_ref, refund_mode, reviewed_by
  ) values (
    v_booking.id, v_booking.student_id, p_amount_paise, trim(p_reason), 'processing', p_refund_ref, p_refund_mode, p_actor_id
  )
  returning id into v_refund_id;

  update public.mentorship_bookings
  set payment_status = 'refund_processing',
      updated_at = now()
  where id = v_booking.id;

  return query select v_refund_id, v_booking.id, v_booking.student_id, v_already, v_booking.amount_paise, v_booking.cashfree_order_id, v_booking.session_id;
end;
$$;

create or replace function public.admin_finalize_mentorship_refund(
  p_refund_id uuid,
  p_provider_refund_id text,
  p_provider_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.mentorship_booking_refunds%rowtype;
  v_booking public.mentorship_bookings%rowtype;
  v_refunded bigint;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;

  select * into v_refund from public.mentorship_booking_refunds where id = p_refund_id for update;
  if not found then
    raise exception 'Refund reservation not found';
  end if;
  select * into v_booking from public.mentorship_bookings where id = v_refund.booking_id for update;

  update public.mentorship_booking_refunds
  set status = 'processed',
      provider_refund_id = p_provider_refund_id,
      provider_status = left(coalesce(p_provider_status, 'processed'), 80),
      updated_at = now()
  where id = p_refund_id;

  select coalesce(sum(r.amount_paise), 0) into v_refunded
  from public.mentorship_booking_refunds r
  where r.booking_id = v_booking.id and r.status = 'processed';

  if v_refunded >= v_booking.amount_paise then
    update public.mentorship_bookings
    set booking_status = 'refunded',
        payment_status = 'refunded',
        updated_at = now()
    where id = v_booking.id;
  else
    update public.mentorship_bookings
    set payment_status = 'success',
        updated_at = now()
    where id = v_booking.id;
  end if;
end;
$$;

create or replace function public.admin_fail_mentorship_refund(p_refund_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.mentorship_booking_refunds%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Server authorization required';
  end if;
  select * into v_refund from public.mentorship_booking_refunds where id = p_refund_id for update;
  if not found then
    return;
  end if;
  update public.mentorship_booking_refunds
  set status = 'failed',
      provider_status = left(coalesce(p_reason, 'failed'), 80),
      updated_at = now()
  where id = p_refund_id and status = 'processing';

  update public.mentorship_bookings
  set payment_status = 'success',
      updated_at = now()
  where id = v_refund.booking_id
    and payment_status = 'refund_processing';
end;
$$;

revoke all on function public.admin_reserve_order_refund(uuid, bigint, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_finalize_order_refund(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_fail_order_refund(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_reserve_mentorship_refund(uuid, bigint, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_finalize_mentorship_refund(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_fail_mentorship_refund(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reserve_order_refund(uuid, bigint, text, uuid, text, text) to service_role;
grant execute on function public.admin_finalize_order_refund(uuid, text, text, text) to service_role;
grant execute on function public.admin_fail_order_refund(uuid, text) to service_role;
grant execute on function public.admin_reserve_mentorship_refund(uuid, bigint, text, uuid, text, text) to service_role;
grant execute on function public.admin_finalize_mentorship_refund(uuid, text, text) to service_role;
grant execute on function public.admin_fail_mentorship_refund(uuid, text) to service_role;

notify pgrst, 'reload schema';
