-- =============================================================================
-- ECHO SCRIBE — Mentorship Hold Safety & Idempotent Late Cashfree Capture
-- Migration: 20270102050100_mentorship_hold_and_late_capture.sql
--
-- DO NOT RUN AUTOMATICALLY. Review on STAGING first.
--
-- CHANGES:
--   1. Adds failure_reason column on public.mentorship_bookings to distinguish
--      'hold_timeout' from terminal cancels/refunds/provider expiries.
--   2. Updates payment_status CHECK constraint to allow 'refund_pending'.
--   3. Adds partial unique index on cf_payment_id for idempotent captures.
--   4. Updates release_expired_mentorship_holds() to stamp 'hold_timeout'.
--   5. Restricts client release_mentorship_hold() so bookings with an attached
--      cashfree_order_id cannot be released from the browser.
--   6. Adds service_role-only release_mentorship_hold_server(uuid, text).
--   7. Adds record_mentorship_cashfree_capture_v2(...) returning structured status:
--        'captured' | 'already_captured' | 'slot_full_refund_needed' |
--        'terminal_refund_needed' | 'mismatch'
--      Revives ONLY bookings that failed with failure_reason = 'hold_timeout'
--      when slot capacity is still open. NEVER revives cancelled or refunded rows.
-- =============================================================================

BEGIN;

ALTER TABLE public.mentorship_bookings
  ADD COLUMN IF NOT EXISTS failure_reason TEXT;

-- Extend payment_status CHECK to support refund_processing & refund_pending safely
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
      CHECK (payment_status IN ('pending', 'success', 'failed', 'free', 'refund_processing', 'refund_pending', 'refunded'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS mentorship_bookings_cf_payment_id_unique_idx
  ON public.mentorship_bookings (cf_payment_id)
  WHERE cf_payment_id IS NOT NULL;

-- 1. Stamp failure_reason = 'hold_timeout' when a pending hold expires
CREATE OR REPLACE FUNCTION public.release_expired_mentorship_holds()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  UPDATE public.mentorship_bookings
  SET booking_status = 'failed',
      payment_status = CASE WHEN payment_status = 'success' THEN payment_status ELSE 'failed' END,
      failure_reason = COALESCE(failure_reason, 'hold_timeout'),
      hold_expires_at = NULL,
      updated_at = now()
  WHERE booking_status IN ('pending_payment', 'payment_verification_pending')
    AND payment_status NOT IN ('success', 'refunded', 'refund_processing', 'refund_pending')
    AND hold_expires_at IS NOT NULL
    AND hold_expires_at <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 2. Authenticated client RPC may ONLY release holds with NO cashfree_order_id attached
CREATE OR REPLACE FUNCTION public.release_mentorship_hold(p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.mentorship_bookings
  SET booking_status = 'failed',
      payment_status = 'failed',
      failure_reason = 'client_cancelled_before_checkout',
      hold_expires_at = NULL,
      updated_at = now()
  WHERE id = p_booking_id
    AND student_id = v_uid
    AND cashfree_order_id IS NULL
    AND booking_status IN ('pending_payment', 'payment_verification_pending');

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_mentorship_hold(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_mentorship_hold(uuid) TO authenticated;

-- 3. Server-only hold release (called only when Cashfree confirms EXPIRED/TERMINATED/CANCELLED)
CREATE OR REPLACE FUNCTION public.release_mentorship_hold_server(
  p_booking_id uuid,
  p_reason text DEFAULT 'cashfree_order_expired'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server authorization required';
  END IF;

  UPDATE public.mentorship_bookings
  SET booking_status = 'failed',
      payment_status = 'failed',
      failure_reason = LEFT(COALESCE(NULLIF(btrim(p_reason), ''), 'cashfree_order_expired'), 80),
      hold_expires_at = NULL,
      updated_at = now()
  WHERE id = p_booking_id
    AND booking_status IN ('pending_payment', 'payment_verification_pending')
    AND payment_status NOT IN ('success', 'refunded', 'refund_processing', 'refund_pending');

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_mentorship_hold_server(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_mentorship_hold_server(uuid, text) TO service_role;

-- 4. Idempotent late-aware mentorship capture RPC (service_role only)
CREATE OR REPLACE FUNCTION public.record_mentorship_cashfree_capture_v2(
  p_booking_id uuid,
  p_cashfree_order_id text,
  p_cf_payment_id text,
  p_amount_paise bigint,
  p_method text DEFAULT 'cashfree'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.mentorship_bookings%ROWTYPE;
  v_slot public.mentorship_slots%ROWTYPE;
  v_taken integer := 0;
  v_clean_cf_pid text := btrim(coalesce(p_cf_payment_id, ''));
  v_clean_cf_oid text := btrim(coalesce(p_cashfree_order_id, ''));
  v_can_revive boolean := false;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server authorization required';
  END IF;

  IF v_clean_cf_pid = '' OR v_clean_cf_oid = '' THEN
    RETURN 'mismatch';
  END IF;

  SELECT * INTO v_booking
  FROM public.mentorship_bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'mismatch';
  END IF;

  -- Idempotency: already captured with this exact payment or already paid/refunded
  IF v_booking.cf_payment_id = v_clean_cf_pid THEN
    RETURN 'already_captured';
  END IF;
  IF v_booking.payment_status = 'success' AND v_booking.booking_status IN ('paid', 'confirmed') THEN
    RETURN 'already_captured';
  END IF;

  IF v_booking.cashfree_order_id IS DISTINCT FROM v_clean_cf_oid
     OR v_booking.amount_paise <> p_amount_paise THEN
    RETURN 'mismatch';
  END IF;

  -- NEVER revive cancelled, refunded, refund_processing, refund_pending, or completed bookings
  IF v_booking.booking_status IN ('cancelled', 'refunded', 'completed')
     OR v_booking.payment_status IN ('refunded', 'refund_processing', 'refund_pending') THEN
    RETURN 'terminal_refund_needed';
  END IF;

  -- Determine whether this booking is eligible for capture/revival
  v_can_revive := (
    v_booking.booking_status IN ('pending_payment', 'payment_verification_pending')
    OR (v_booking.booking_status = 'failed' AND v_booking.failure_reason = 'hold_timeout')
  );

  IF NOT v_can_revive THEN
    RETURN 'terminal_refund_needed';
  END IF;

  -- Always verify slot capacity under row lock before confirming
  IF v_booking.slot_id IS NOT NULL THEN
    SELECT * INTO v_slot
    FROM public.mentorship_slots
    WHERE id = v_booking.slot_id
    FOR UPDATE;

    IF FOUND THEN
      SELECT count(*) INTO v_taken
      FROM public.mentorship_bookings
      WHERE slot_id = v_booking.slot_id
        AND id <> v_booking.id
        AND (
          booking_status IN ('paid', 'confirmed')
          OR (
            booking_status IN ('pending_payment', 'payment_verification_pending')
            AND (hold_expires_at IS NULL OR hold_expires_at > now())
          )
        );

      IF v_taken >= COALESCE(v_slot.capacity, 1) THEN
        RETURN 'slot_full_refund_needed';
      END IF;
    END IF;
  END IF;

  UPDATE public.mentorship_bookings
  SET booking_status = 'paid',
      payment_status = 'success',
      payment_reference = v_clean_cf_pid,
      cf_payment_id = v_clean_cf_pid,
      payment_method = left(coalesce(nullif(btrim(p_method), ''), 'cashfree'), 64),
      payment_provider = 'cashfree',
      failure_reason = NULL,
      paid_at = now(),
      hold_expires_at = NULL,
      meet_status = CASE WHEN meet_status = 'ready' THEN meet_status ELSE 'pending' END,
      updated_at = now()
  WHERE id = p_booking_id;

  RETURN 'captured';
END;
$$;

REVOKE ALL ON FUNCTION public.record_mentorship_cashfree_capture_v2(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_mentorship_cashfree_capture_v2(uuid, text, text, bigint, text) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
