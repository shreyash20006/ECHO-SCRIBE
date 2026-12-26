-- =============================================================================
-- Fix service_role table GRANTs and replace direct private.user_roles subqueries
-- with SECURITY DEFINER private.is_admin() across Echo Wallet, Referrals,
-- Ambassadors, Mini-Services, and Paid Notes Store tables.
-- =============================================================================

BEGIN;

-- Explicit service_role grants (prevents SQLSTATE 42501 in Edge Functions like wallet-cashfree)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.echo_wallets TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.echo_wallet_transactions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.referral_codes TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.referral_redemptions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.campus_ambassadors TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mini_service_orders TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.library_resource_purchases TO service_role;

GRANT EXECUTE ON FUNCTION public.attach_wallet_cashfree_order(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_wallet_cashfree_capture(UUID, TEXT, TEXT, BIGINT, TEXT) TO service_role;

-- Replace direct private.user_roles checks with private.is_admin()
DROP POLICY IF EXISTS "Users view own echo wallet" ON public.echo_wallets;
CREATE POLICY "Users view own echo wallet" ON public.echo_wallets
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS "Users view own echo wallet txns" ON public.echo_wallet_transactions;
CREATE POLICY "Users view own echo wallet txns" ON public.echo_wallet_transactions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS "Users view own referral code" ON public.referral_codes;
CREATE POLICY "Users view own referral code" ON public.referral_codes
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS "Users view own referral redemptions" ON public.referral_redemptions;
CREATE POLICY "Users view own referral redemptions" ON public.referral_redemptions
  FOR SELECT TO authenticated
  USING (auth.uid() = referred_user_id OR auth.uid() = referrer_user_id OR private.is_admin());

DROP POLICY IF EXISTS "Users manage own ambassador application" ON public.campus_ambassadors;
CREATE POLICY "Users manage own ambassador application" ON public.campus_ambassadors
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS "Admins update ambassador applications" ON public.campus_ambassadors;
CREATE POLICY "Admins update ambassador applications" ON public.campus_ambassadors
  FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS "Users view own mini service orders" ON public.mini_service_orders;
CREATE POLICY "Users view own mini service orders" ON public.mini_service_orders
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS "Admins update mini service orders" ON public.mini_service_orders;
CREATE POLICY "Admins update mini service orders" ON public.mini_service_orders
  FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS "Users view own library purchases" ON public.library_resource_purchases;
CREATE POLICY "Users view own library purchases" ON public.library_resource_purchases
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

NOTIFY pgrst, 'reload schema';

COMMIT;
