-- =============================================================================
-- ECHO SCRIBE — ECHO WALLET (CASHFREE), REFERRALS & AMBASSADORS,
-- MINI-SERVICES HUB & PAID NOTES STORE (70/30 CREATOR SPLIT)
-- =============================================================================

BEGIN;

-- 1. ECHO WALLETS (server-only balance mutations via SECURITY DEFINER RPCs)
CREATE TABLE IF NOT EXISTS public.echo_wallets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (balance_paise >= 0),
  total_credited_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_credited_paise >= 0),
  total_debited_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_debited_paise >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.echo_wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  txn_type TEXT NOT NULL CHECK (
    txn_type IN (
      'topup',
      'referral_bonus',
      'referral_welcome',
      'note_purchase',
      'note_earning',
      'mini_service_payment',
      'admin_adjustment',
      'refund'
    )
  ),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  description TEXT NOT NULL,
  reference_id TEXT,
  cashfree_order_id TEXT UNIQUE,
  cashfree_payment_session_id TEXT,
  cf_payment_id TEXT UNIQUE,
  payment_method TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_echo_wallet_txns_user ON public.echo_wallet_transactions(user_id, created_at DESC);

ALTER TABLE public.echo_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.echo_wallet_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own echo wallet" ON public.echo_wallets;
CREATE POLICY "Users view own echo wallet" ON public.echo_wallets
  FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

DROP POLICY IF EXISTS "Users view own echo wallet txns" ON public.echo_wallet_transactions;
CREATE POLICY "Users view own echo wallet txns" ON public.echo_wallet_transactions
  FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

GRANT SELECT ON public.echo_wallets, public.echo_wallet_transactions TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.echo_wallets, public.echo_wallet_transactions FROM authenticated, anon;

-- Create a pending Cashfree wallet top-up transaction (authenticated user)
CREATE OR REPLACE FUNCTION public.create_wallet_topup_intent(p_amount_paise BIGINT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_txn_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise < 1000 OR p_amount_paise > 500000 THEN
    RAISE EXCEPTION 'Top-up amount must be between ₹10 and ₹5,000.';
  END IF;

  INSERT INTO public.echo_wallets(user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.echo_wallet_transactions(user_id, direction, txn_type, amount_paise, status, description)
  VALUES (v_uid, 'credit', 'topup', p_amount_paise, 'pending', 'Cashfree Echo Wallet Top-Up')
  RETURNING id INTO v_txn_id;

  RETURN v_txn_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_wallet_topup_intent(BIGINT) TO authenticated;

-- Service-role RPC: attach Cashfree order ID & session ID
CREATE OR REPLACE FUNCTION public.attach_wallet_cashfree_order(
  p_txn_id UUID,
  p_cashfree_order_id TEXT,
  p_payment_session_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.echo_wallet_transactions
  SET cashfree_order_id = p_cashfree_order_id,
      cashfree_payment_session_id = p_payment_session_id
  WHERE id = p_txn_id AND status = 'pending';
END;
$$;

REVOKE ALL ON FUNCTION public.attach_wallet_cashfree_order(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_wallet_cashfree_order(UUID, TEXT, TEXT) TO service_role;

-- Service-role RPC: idempotent credit after Cashfree server verification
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
SET search_path = public
AS $$
DECLARE
  v_txn public.echo_wallet_transactions%ROWTYPE;
BEGIN
  SELECT * INTO v_txn
  FROM public.echo_wallet_transactions
  WHERE id = p_txn_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet transaction not found';
  END IF;
  IF v_txn.status = 'success' THEN
    RETURN FALSE;
  END IF;
  IF v_txn.cashfree_order_id IS DISTINCT FROM p_cashfree_order_id THEN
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
      cf_payment_id = p_cf_payment_id,
      payment_method = COALESCE(p_method, 'cashfree'),
      paid_at = now()
  WHERE id = p_txn_id;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.record_wallet_cashfree_capture(UUID, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_wallet_cashfree_capture(UUID, TEXT, TEXT, BIGINT, TEXT) TO service_role;

-- 2. REFERRALS & CAMPUS AMBASSADORS (Give ₹25 / Get ₹25 Echo Credits)
CREATE TABLE IF NOT EXISTS public.referral_codes (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  uses_count INTEGER NOT NULL DEFAULT 0,
  total_earned_paise BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.referral_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referred_user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  referrer_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  bonus_paise BIGINT NOT NULL DEFAULT 2500,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.campus_ambassadors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  college_name TEXT NOT NULL,
  city TEXT NOT NULL,
  course_semester TEXT NOT NULL,
  whatsapp_or_instagram TEXT NOT NULL,
  why_join TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campus_ambassadors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own referral code" ON public.referral_codes;
CREATE POLICY "Users view own referral code" ON public.referral_codes
  FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

DROP POLICY IF EXISTS "Users view own referral redemptions" ON public.referral_redemptions;
CREATE POLICY "Users view own referral redemptions" ON public.referral_redemptions
  FOR SELECT USING (
    auth.uid() = referred_user_id OR auth.uid() = referrer_user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

DROP POLICY IF EXISTS "Users manage own ambassador application" ON public.campus_ambassadors;
CREATE POLICY "Users manage own ambassador application" ON public.campus_ambassadors
  FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

DROP POLICY IF EXISTS "Users insert own ambassador application" ON public.campus_ambassadors;
CREATE POLICY "Users insert own ambassador application" ON public.campus_ambassadors
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins update ambassador applications" ON public.campus_ambassadors;
CREATE POLICY "Admins update ambassador applications" ON public.campus_ambassadors
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

GRANT SELECT ON public.referral_codes, public.referral_redemptions TO authenticated;
GRANT SELECT, INSERT ON public.campus_ambassadors TO authenticated;
GRANT UPDATE ON public.campus_ambassadors TO authenticated;

CREATE OR REPLACE FUNCTION public.get_or_create_referral_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT;
  v_try INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT code INTO v_code FROM public.referral_codes WHERE user_id = v_uid;
  IF v_code IS NOT NULL THEN
    RETURN v_code;
  END IF;

  LOOP
    v_try := v_try + 1;
    v_code := 'ECHO' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));
    BEGIN
      INSERT INTO public.referral_codes(user_id, code) VALUES (v_uid, v_code);
      RETURN v_code;
    EXCEPTION WHEN unique_violation THEN
      IF v_try > 10 THEN
        RAISE EXCEPTION 'Could not generate unique referral code';
      END IF;
    END;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_or_create_referral_code() TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := UPPER(TRIM(COALESCE(p_code, '')));
  v_ref public.referral_codes%ROWTYPE;
  v_bonus BIGINT := 2500; -- ₹25 each
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF LENGTH(v_clean) < 4 THEN
    RAISE EXCEPTION 'Enter a valid referral code.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.referral_redemptions WHERE referred_user_id = v_uid) THEN
    RAISE EXCEPTION 'You have already redeemed a referral code.';
  END IF;

  SELECT * INTO v_ref FROM public.referral_codes WHERE UPPER(code) = v_clean FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referral code not found.';
  END IF;
  IF v_ref.user_id = v_uid THEN
    RAISE EXCEPTION 'You cannot use your own referral code.';
  END IF;

  INSERT INTO public.referral_redemptions(referred_user_id, referrer_user_id, code, bonus_paise)
  VALUES (v_uid, v_ref.user_id, v_ref.code, v_bonus);

  UPDATE public.referral_codes
  SET uses_count = uses_count + 1,
      total_earned_paise = total_earned_paise + v_bonus
  WHERE user_id = v_ref.user_id;

  -- Credit referred user
  INSERT INTO public.echo_wallets(user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.echo_wallets
  SET balance_paise = balance_paise + v_bonus,
      total_credited_paise = total_credited_paise + v_bonus,
      updated_at = now()
  WHERE user_id = v_uid;

  INSERT INTO public.echo_wallet_transactions(user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at)
  VALUES (v_uid, 'credit', 'referral_welcome', v_bonus, 'success', 'Welcome bonus from referral ' || v_ref.code, v_ref.code, now());

  -- Credit referrer
  INSERT INTO public.echo_wallets(user_id) VALUES (v_ref.user_id) ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.echo_wallets
  SET balance_paise = balance_paise + v_bonus,
      total_credited_paise = total_credited_paise + v_bonus,
      updated_at = now()
  WHERE user_id = v_ref.user_id;

  INSERT INTO public.echo_wallet_transactions(user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at)
  VALUES (v_ref.user_id, 'credit', 'referral_bonus', v_bonus, 'success', 'Referral reward for inviting a classmate (' || v_ref.code || ')', v_uid::TEXT, now());

  RETURN '₹25 Echo Credits added to both you and your friend!';
END;
$$;

GRANT EXECUTE ON FUNCTION public.apply_referral_code(TEXT) TO authenticated;

-- 3. MINI-SERVICES HUB (fixed server-side pricing)
CREATE TABLE IF NOT EXISTS public.mini_service_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service_key TEXT NOT NULL CHECK (
    service_key IN ('viva_qa_pack', 'ats_resume_review', 'project_report_formatting', 'sop_lor_review', 'mock_interview_call')
  ),
  service_title TEXT NOT NULL,
  price_paise BIGINT NOT NULL CHECK (price_paise > 0),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid_wallet', 'refunded')),
  order_status TEXT NOT NULL DEFAULT 'submitted' CHECK (order_status IN ('submitted', 'in_progress', 'completed', 'cancelled')),
  target_deadline TEXT,
  reference_url TEXT,
  instructions TEXT NOT NULL,
  deliverable_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.mini_service_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own mini service orders" ON public.mini_service_orders;
CREATE POLICY "Users view own mini service orders" ON public.mini_service_orders
  FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

DROP POLICY IF EXISTS "Admins update mini service orders" ON public.mini_service_orders;
CREATE POLICY "Admins update mini service orders" ON public.mini_service_orders
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

GRANT SELECT ON public.mini_service_orders TO authenticated;
GRANT UPDATE ON public.mini_service_orders TO authenticated;

CREATE OR REPLACE FUNCTION public.create_mini_service_order(
  p_service_key TEXT,
  p_instructions TEXT,
  p_reference_url TEXT DEFAULT NULL,
  p_target_deadline TEXT DEFAULT NULL,
  p_pay_with_wallet BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_title TEXT;
  v_price BIGINT;
  v_order_id UUID;
  v_wallet_balance BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF LENGTH(TRIM(COALESCE(p_instructions, ''))) < 10 THEN
    RAISE EXCEPTION 'Please share at least 10 characters of instructions.';
  END IF;

  CASE p_service_key
    WHEN 'viva_qa_pack' THEN v_title := 'Viva Q&A Revision Pack'; v_price := 9900;
    WHEN 'ats_resume_review' THEN v_title := 'ATS Resume Review & Rewrite'; v_price := 14900;
    WHEN 'project_report_formatting' THEN v_title := 'Project Report Formatting (IEEE / College)'; v_price := 19900;
    WHEN 'sop_lor_review' THEN v_title := 'SOP / LOR Polish (MS & Higher Studies)'; v_price := 29900;
    WHEN 'mock_interview_call' THEN v_title := '1:1 Mock Interview Call (45 min)'; v_price := 39900;
    ELSE RAISE EXCEPTION 'Invalid mini-service selected.';
  END CASE;

  IF p_pay_with_wallet THEN
    INSERT INTO public.echo_wallets(user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
    SELECT balance_paise INTO v_wallet_balance FROM public.echo_wallets WHERE user_id = v_uid FOR UPDATE;
    IF COALESCE(v_wallet_balance, 0) < v_price THEN
      RAISE EXCEPTION 'Insufficient Echo Wallet balance. Top up your wallet first.';
    END IF;

    UPDATE public.echo_wallets
    SET balance_paise = balance_paise - v_price,
        total_debited_paise = total_debited_paise + v_price,
        updated_at = now()
    WHERE user_id = v_uid;
  END IF;

  INSERT INTO public.mini_service_orders(
    user_id, service_key, service_title, price_paise, payment_status, target_deadline, reference_url, instructions
  ) VALUES (
    v_uid,
    p_service_key,
    v_title,
    v_price,
    CASE WHEN p_pay_with_wallet THEN 'paid_wallet' ELSE 'pending' END,
    NULLIF(TRIM(COALESCE(p_target_deadline, '')), ''),
    NULLIF(TRIM(COALESCE(p_reference_url, '')), ''),
    TRIM(p_instructions)
  ) RETURNING id INTO v_order_id;

  IF p_pay_with_wallet THEN
    INSERT INTO public.echo_wallet_transactions(user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at)
    VALUES (v_uid, 'debit', 'mini_service_payment', v_price, 'success', 'Mini-service: ' || v_title, v_order_id::TEXT, now());
  END IF;

  RETURN v_order_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_mini_service_order(TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- 4. PAID NOTES & SOLVED PYQ STORE (70% creator / 30% platform split)
ALTER TABLE public.library_contributor_submissions
  ADD COLUMN IF NOT EXISTS suggested_price_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS resource_type TEXT NOT NULL DEFAULT 'handwritten_notes',
  ADD COLUMN IF NOT EXISTS university_name TEXT DEFAULT 'RTMNU / DBATU';

CREATE TABLE IF NOT EXISTS public.library_resource_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.library_resources(id) ON DELETE CASCADE,
  price_paise BIGINT NOT NULL CHECK (price_paise >= 0),
  creator_share_paise BIGINT NOT NULL DEFAULT 0,
  platform_share_paise BIGINT NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'echo_wallet',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_user_resource_purchase UNIQUE (user_id, resource_id)
);

ALTER TABLE public.library_resource_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own library purchases" ON public.library_resource_purchases;
CREATE POLICY "Users view own library purchases" ON public.library_resource_purchases
  FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
  );

GRANT SELECT ON public.library_resource_purchases TO authenticated;

CREATE OR REPLACE FUNCTION public.purchase_library_resource_with_wallet(p_resource_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_res public.library_resources%ROWTYPE;
  v_existing UUID;
  v_balance BIGINT;
  v_creator_share BIGINT := 0;
  v_platform_share BIGINT := 0;
  v_purchase_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_res FROM public.library_resources WHERE id = p_resource_id AND is_published = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resource not found or unpublished.';
  END IF;

  SELECT id INTO v_existing FROM public.library_resource_purchases WHERE user_id = v_uid AND resource_id = p_resource_id;
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  IF NOT COALESCE(v_res.is_premium, false) OR COALESCE(v_res.price_paise, 0) <= 0 THEN
    INSERT INTO public.library_resource_purchases(user_id, resource_id, price_paise, payment_method)
    VALUES (v_uid, p_resource_id, 0, 'free')
    RETURNING id INTO v_purchase_id;
    RETURN v_purchase_id;
  END IF;

  INSERT INTO public.echo_wallets(user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  SELECT balance_paise INTO v_balance FROM public.echo_wallets WHERE user_id = v_uid FOR UPDATE;
  IF COALESCE(v_balance, 0) < v_res.price_paise THEN
    RAISE EXCEPTION 'Insufficient Echo Wallet balance. Please top up your wallet first.';
  END IF;

  -- 70% creator / 30% platform split
  v_creator_share := ROUND(v_res.price_paise * 0.70)::BIGINT;
  v_platform_share := v_res.price_paise - v_creator_share;

  UPDATE public.echo_wallets
  SET balance_paise = balance_paise - v_res.price_paise,
      total_debited_paise = total_debited_paise + v_res.price_paise,
      updated_at = now()
  WHERE user_id = v_uid;

  INSERT INTO public.echo_wallet_transactions(user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at)
  VALUES (v_uid, 'debit', 'note_purchase', v_res.price_paise, 'success', 'Unlocked note: ' || v_res.title, p_resource_id::TEXT, now());

  IF v_res.created_by IS NOT NULL AND v_res.created_by <> v_uid AND v_creator_share > 0 THEN
    INSERT INTO public.echo_wallets(user_id) VALUES (v_res.created_by) ON CONFLICT (user_id) DO NOTHING;
    UPDATE public.echo_wallets
    SET balance_paise = balance_paise + v_creator_share,
        total_credited_paise = total_credited_paise + v_creator_share,
        updated_at = now()
    WHERE user_id = v_res.created_by;

    INSERT INTO public.echo_wallet_transactions(user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at)
    VALUES (v_res.created_by, 'credit', 'note_earning', v_creator_share, 'success', '70% creator earning: ' || v_res.title, p_resource_id::TEXT, now());
  END IF;

  INSERT INTO public.library_resource_purchases(user_id, resource_id, price_paise, creator_share_paise, platform_share_paise, payment_method)
  VALUES (v_uid, p_resource_id, v_res.price_paise, v_creator_share, v_platform_share, 'echo_wallet')
  RETURNING id INTO v_purchase_id;

  UPDATE public.library_resources SET download_count = COALESCE(download_count, 0) + 1 WHERE id = p_resource_id;

  RETURN v_purchase_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.purchase_library_resource_with_wallet(UUID) TO authenticated;

COMMIT;
