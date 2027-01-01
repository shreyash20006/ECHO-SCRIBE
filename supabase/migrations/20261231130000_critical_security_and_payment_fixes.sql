-- =============================================================================
-- ECHO SCRIBE — Critical Security & Payment Integrity Fixes
-- Migration: 20261231130000_critical_security_and_payment_fixes.sql
--
-- FIXES:
--   1. Drops rogue public.verify_handover_code(uuid, text, text) overload
--      (anon-executable, participant bypass, hardcoded OTP literals, ambiguous RPC).
--   2. Hardens public.record_wallet_cashfree_capture against double-credit races.
--   3. Hardens public.record_mentorship_cashfree_capture so dead/refunded/expired
--      bookings can never be revived and slot capacity is re-checked under lock.
--   4. Adds atomic refund reservation RPCs (admin_reserve_order_refund,
--      admin_finalize_order_refund, admin_release_order_refund) + allows
--      'refund_processing' lock state on mentorship_bookings.payment_status.
--   5. Promotes accept_order_offer(uuid) fix (supports quote_confirmed + matching
--      and triggers runner_ensure_job_offer immediately).
--   6. Fixes advance rounding in create_cashfree_payment_attempt to CEIL
--      (matching private.order_cleared_for_runner_dispatch) and includes
--      partially_refunded payments minus processed refunds in paid totals.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. DROP ROGUE HANDOVER OTP OVERLOAD & RE-LOCK HARDENED ENUM FUNCTION
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.verify_handover_code(uuid, text, text);

DO $$
BEGIN
  IF to_regprocedure('public.verify_handover_code(uuid,public.handover_stage,text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.verify_handover_code(uuid, public.handover_stage, text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.verify_handover_code(uuid, public.handover_stage, text) TO authenticated;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. HARDEN WALLET CAPTURE (NO DOUBLE-CREDIT EVEN AFTER RACE / FAILED PATCH)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_wallet_cashfree_capture(
  p_txn_id UUID,
  p_cashfree_order_id TEXT,
  p_cf_payment_id TEXT,
  p_amount_paise BIGINT,
  p_method TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_txn public.echo_wallet_transactions%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server authorization required';
  END IF;

  IF COALESCE(btrim(p_cf_payment_id), '') = '' THEN
    RAISE EXCEPTION 'cf_payment_id is required';
  END IF;

  SELECT * INTO v_txn
  FROM public.echo_wallet_transactions
  WHERE id = p_txn_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet transaction not found';
  END IF;

  -- Idempotency guard: already credited / captured
  IF v_txn.status = 'success' OR v_txn.cf_payment_id IS NOT NULL OR v_txn.paid_at IS NOT NULL THEN
    RETURN FALSE;
  END IF;

  -- Prevent the same Cashfree payment ID from crediting two different rows
  IF EXISTS (
    SELECT 1 FROM public.echo_wallet_transactions
    WHERE cf_payment_id = btrim(p_cf_payment_id) AND id <> p_txn_id
  ) THEN
    RETURN FALSE;
  END IF;

  IF v_txn.cashfree_order_id IS DISTINCT FROM btrim(p_cashfree_order_id) THEN
    RAISE EXCEPTION 'Cashfree order mismatch';
  END IF;

  IF v_txn.amount_paise <> p_amount_paise THEN
    RAISE EXCEPTION 'Top-up amount mismatch';
  END IF;

  INSERT INTO public.echo_wallets(user_id) VALUES (v_txn.user_id) ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.echo_wallets
  SET balance_paise = balance_paise + p_amount_paise,
      total_credited_paise = total_credited_paise + p_amount_paise,
      updated_at = now()
  WHERE user_id = v_txn.user_id;

  UPDATE public.echo_wallet_transactions
  SET status = 'success',
      cf_payment_id = btrim(p_cf_payment_id),
      payment_method = COALESCE(NULLIF(btrim(p_method), ''), 'cashfree'),
      paid_at = now()
  WHERE id = p_txn_id;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.record_wallet_cashfree_capture(UUID, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_wallet_cashfree_capture(UUID, TEXT, TEXT, BIGINT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. HARDEN MENTORSHIP CAPTURE (NO REVIVING DEAD/REFUNDED + CAPACITY CHECK)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_con TEXT;
BEGIN
  IF to_regclass('public.mentorship_bookings') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.mentorship_bookings'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%payment_status%'
    LOOP
      EXECUTE format('ALTER TABLE public.mentorship_bookings DROP CONSTRAINT %I', v_con);
    END LOOP;

    ALTER TABLE public.mentorship_bookings
      ADD CONSTRAINT mentorship_bookings_payment_status_check
      CHECK (payment_status IN ('pending', 'success', 'failed', 'free', 'refund_processing', 'refunded'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.record_mentorship_cashfree_capture(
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

  -- Never revive refunded, cancelled, expired, or refund-in-progress bookings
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

  -- Re-check slot capacity under lock before confirming capture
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
end
$$;

revoke all on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) to service_role;

-- -----------------------------------------------------------------------------
-- 4. ATOMIC ORDER REFUND RESERVATION / FINALIZE / RELEASE RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reserve_order_refund(
  p_payment_id UUID,
  p_amount_paise BIGINT,
  p_refund_ref TEXT,
  p_reason TEXT,
  p_admin_id UUID
)
RETURNS TABLE(refund_row_id UUID, is_full_refund BOOLEAN, remaining_after_paise BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_already BIGINT := 0;
  v_max BIGINT := 0;
  v_refund_id UUID;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server authorization required';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise < 100 THEN
    RAISE EXCEPTION 'Refund amount must be at least ₹1';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found';
  END IF;

  IF v_payment.status NOT IN ('captured', 'partially_refunded') THEN
    RAISE EXCEPTION 'Cannot refund a payment with status %', v_payment.status;
  END IF;

  -- Check idempotent duplicate refund reference first
  IF EXISTS (SELECT 1 FROM public.refunds WHERE cashfree_refund_id = btrim(p_refund_ref)) THEN
    RAISE EXCEPTION 'A refund with this reference is already in progress or processed';
  END IF;

  SELECT COALESCE(SUM(r.amount_paise), 0)::BIGINT INTO v_already
  FROM public.refunds r
  WHERE r.payment_id = p_payment_id
    AND r.status NOT IN ('failed', 'rejected');

  v_max := v_payment.amount_paise - v_already;
  IF v_max <= 0 THEN
    RAISE EXCEPTION 'This payment has already been fully refunded';
  END IF;

  IF p_amount_paise > v_max THEN
    RAISE EXCEPTION 'Maximum refundable amount remaining is ₹%', ROUND(v_max / 100.0, 2);
  END IF;

  -- Reserve atomically BEFORE contacting Cashfree or crediting wallet
  INSERT INTO public.refunds(
    payment_id,
    order_id,
    customer_id,
    cashfree_refund_id,
    amount_paise,
    reason,
    status,
    reviewed_by,
    reviewed_at,
    provider_status
  ) VALUES (
    v_payment.id,
    v_payment.order_id,
    v_payment.customer_id,
    btrim(p_refund_ref),
    p_amount_paise,
    LEFT(btrim(p_reason), 500),
    'processing',
    p_admin_id,
    now(),
    'RESERVED'
  )
  RETURNING id INTO v_refund_id;

  RETURN QUERY
  SELECT v_refund_id, (v_already + p_amount_paise >= v_payment.amount_paise), (v_max - p_amount_paise);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_finalize_order_refund(
  p_refund_row_id UUID,
  p_provider_refund_id TEXT,
  p_refund_status TEXT,
  p_provider_status TEXT,
  p_payment_id UUID,
  p_payment_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server authorization required';
  END IF;

  UPDATE public.refunds
  SET cashfree_refund_id = btrim(p_provider_refund_id),
      status = p_refund_status,
      provider_status = p_provider_status,
      updated_at = now()
  WHERE id = p_refund_row_id;

  UPDATE public.payments
  SET status = p_payment_status,
      updated_at = now()
  WHERE id = p_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_release_order_refund(
  p_refund_row_id UUID,
  p_provider_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server authorization required';
  END IF;

  UPDATE public.refunds
  SET status = 'failed',
      provider_status = COALESCE(NULLIF(btrim(p_provider_status), ''), 'FAILED'),
      updated_at = now()
  WHERE id = p_refund_row_id
    AND status = 'processing';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reserve_order_refund(UUID, BIGINT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_finalize_order_refund(UUID, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_release_order_refund(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reserve_order_refund(UUID, BIGINT, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_finalize_order_refund(UUID, TEXT, TEXT, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_release_order_refund(UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. PROMOTE accept_order_offer FIX (quote_confirmed + matching + auto runner job)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_order_offer(p_offer_id uuid)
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
end
$$;

revoke all on function public.accept_order_offer(uuid) from public, anon;
grant execute on function public.accept_order_offer(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. FIX ADVANCE ROUNDING (CEIL) + PARTIAL REFUNDS IN PAID TOTALS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_cashfree_payment_attempt(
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
  v_refunded bigint;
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
  select coalesce(sum(p.amount_paise), 0)::bigint into v_paid
  from public.payments as p
  where p.order_id = p_order_id and p.status in ('captured', 'partially_refunded');

  select coalesce(sum(r.amount_paise), 0)::bigint into v_refunded
  from public.refunds as r
  where r.order_id = p_order_id and r.status not in ('failed', 'rejected');

  v_net_paid := greatest(v_paid - v_refunded, 0);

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

NOTIFY pgrst, 'reload schema';

COMMIT;
