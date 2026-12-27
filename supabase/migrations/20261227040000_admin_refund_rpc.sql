-- =============================================================================
-- ECHO SCRIBE — ATOMIC ADMIN REFUND RPC & SERVICE_ROLE GRANTS
-- Supports instant idempotent refunds to Echo Wallet + Cashfree refund records
-- =============================================================================

BEGIN;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.refunds TO service_role;
GRANT SELECT, UPDATE ON TABLE public.payments TO service_role;
GRANT SELECT, UPDATE ON TABLE public.mentorship_bookings TO service_role;
GRANT SELECT, INSERT ON TABLE public.financial_audit_logs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.echo_wallets TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.echo_wallet_transactions TO service_role;

CREATE OR REPLACE FUNCTION public.admin_credit_wallet_refund(
  p_user_id UUID,
  p_amount_paise BIGINT,
  p_description TEXT,
  p_reference_id TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance BIGINT;
BEGIN
  IF p_user_id IS NULL OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Invalid refund parameters';
  END IF;
  IF COALESCE(TRIM(p_reference_id), '') = '' THEN
    RAISE EXCEPTION 'Refund reference_id is required';
  END IF;

  -- Idempotency guard: if this exact refund reference was already credited, return current balance
  IF EXISTS (
    SELECT 1 FROM public.echo_wallet_transactions
    WHERE user_id = p_user_id
      AND txn_type = 'refund'
      AND reference_id = TRIM(p_reference_id)
      AND status = 'success'
  ) THEN
    SELECT COALESCE(balance_paise, 0) INTO v_balance FROM public.echo_wallets WHERE user_id = p_user_id;
    RETURN COALESCE(v_balance, 0);
  END IF;

  INSERT INTO public.echo_wallets(user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.echo_wallets
  SET balance_paise = balance_paise + p_amount_paise,
      total_credited_paise = total_credited_paise + p_amount_paise,
      updated_at = now()
  WHERE user_id = p_user_id
  RETURNING balance_paise INTO v_balance;

  INSERT INTO public.echo_wallet_transactions(
    user_id, direction, txn_type, amount_paise, status, description, reference_id, payment_method, paid_at
  ) VALUES (
    p_user_id,
    'credit',
    'refund',
    p_amount_paise,
    'success',
    LEFT(COALESCE(NULLIF(TRIM(p_description), ''), 'Admin refund credited'), 240),
    TRIM(p_reference_id),
    'admin_refund',
    now()
  );

  RETURN COALESCE(v_balance, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_credit_wallet_refund(UUID, BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_credit_wallet_refund(UUID, BIGINT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
