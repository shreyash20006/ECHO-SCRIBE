-- =============================================================================
-- ECHO SCRIBE — Secure Username Sign-In Support
-- Migration: 20270101234000_username_signin.sql
--
-- SAFETY:
--   - Additive nullable column on public.profiles (zero impact on existing users).
--   - Case-insensitive uniqueness (lower(username)).
--   - NO anon SELECT grant on profiles (emails remain strictly private).
--   - Server Edge Function `username-signin` resolves username -> email via
--     service_role so unauthenticated clients can NEVER enumerate emails.
--   - NO phone number login added.
-- =============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username TEXT;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_username_format_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_format_check
  CHECK (username IS NULL OR username ~ '^[a-z0-9][a-z0-9._]{2,23}$');

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_unique_idx
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;

-- Ensure service_role can resolve username -> user id safely
GRANT SELECT ON TABLE public.profiles TO service_role;

-- Authenticated user RPC to claim/update their own unique @username
CREATE OR REPLACE FUNCTION public.claim_username(p_username TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := lower(regexp_replace(btrim(coalesce(p_username, '')), '^@+', ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_clean = '' THEN
    UPDATE public.profiles
    SET username = NULL, updated_at = now()
    WHERE id = v_uid;
    RETURN NULL;
  END IF;

  IF v_clean !~ '^[a-z0-9][a-z0-9._]{2,23}$' THEN
    RAISE EXCEPTION 'Username must be 3–24 characters using lowercase letters, numbers, dots, or underscores (no spaces).';
  END IF;

  -- Block reserved system handles
  IF v_clean IN ('admin', 'administrator', 'root', 'support', 'echoscribe', 'echo', 'system', 'official', 'security', 'billing', 'help') THEN
    RAISE EXCEPTION 'That username is reserved. Please choose another one.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE lower(username) = v_clean AND id <> v_uid
  ) THEN
    RAISE EXCEPTION 'That username is already taken. Try another one.';
  END IF;

  INSERT INTO public.profiles(id, username, updated_at)
  VALUES (v_uid, v_clean, now())
  ON CONFLICT (id) DO UPDATE
    SET username = EXCLUDED.username,
        updated_at = now();

  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_username(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_username(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
