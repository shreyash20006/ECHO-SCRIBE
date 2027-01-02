-- =============================================================================
-- ECHO SCRIBE — Protect Premium Library Resources & Backfill storage_path
-- Migration: 20270102050000_protect_premium_library_resources.sql
--
-- DO NOT RUN AUTOMATICALLY. Review on STAGING first.
--
-- CHANGES:
--   1. Revokes table-level SELECT on public.library_resources from PUBLIC,
--      anon, and authenticated, then grants column-level SELECT on safe
--      metadata columns ONLY (excludes file_url and storage_path).
--   2. Backfills storage_path ONLY for existing admin uploads whose file_url
--      references the private order-references bucket under the "library/" prefix.
--   3. Skips creating any public view (direct column grants protect the table).
--   4. Keeps service_role full access for Edge Function signing/authorization.
--   5. Includes read-only audit SELECTs (commented) to inspect affected
--      already-approved submissions and previously exposed paid Drive links.
-- =============================================================================

BEGIN;

-- 1. Enforce private flag on order-references bucket (if storage schema exists)
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    UPDATE storage.buckets
    SET public = false
    WHERE id = 'order-references';
  END IF;
END $$;

-- 2. Backfill storage_path for existing admin uploads inside order-references/library/
UPDATE public.library_resources
SET
  storage_path = substring(file_url FROM '(library/[^?#]+)'),
  hosting_provider = 'supabase_storage',
  updated_at = now()
WHERE storage_path IS NULL
  AND file_url ~ '/order-references/library/[^?#]+'
  AND substring(file_url FROM '(library/[^?#]+)') IS NOT NULL;

-- 3. Remove table-level SELECT from PUBLIC, anon, authenticated
REVOKE SELECT ON TABLE public.library_resources FROM PUBLIC, anon, authenticated;

-- 4. Grant column-level SELECT on safe metadata columns ONLY (NO file_url, NO storage_path)
GRANT SELECT (
  id,
  title,
  description,
  stream_slug,
  course_slug,
  branch_slug,
  university_name,
  academic_year,
  semester,
  subject_name,
  unit_name,
  resource_type,
  language,
  author_name,
  hosting_provider,
  file_size_bytes,
  is_premium,
  price_paise,
  thumbnail_url,
  is_published,
  download_count,
  created_by,
  created_at,
  updated_at
) ON TABLE public.library_resources TO anon, authenticated;

-- 5. Keep service_role full access (Edge Functions verify buyer/uploader/admin before signing)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.library_resources TO service_role;

-- Ensure Admins still have RLS write policies without leaking file_url to non-admin SELECT
GRANT INSERT, UPDATE, DELETE ON TABLE public.library_resources TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- READ-ONLY DIAGNOSTIC REPORTS (Run manually — do NOT auto-update!)
-- =============================================================================
-- A) Already-approved contributor submissions that may have missing
--    is_premium, price_paise, or created_by on public.library_resources:
--
-- SELECT
--   s.id AS submission_id,
--   s.user_id AS submitter_id,
--   s.title,
--   s.suggested_price_paise,
--   s.file_url,
--   r.id AS resource_id,
--   r.is_premium,
--   r.price_paise,
--   r.created_by
-- FROM public.library_contributor_submissions s
-- LEFT JOIN public.library_resources r
--   ON r.file_url = s.file_url
-- WHERE s.status = 'approved'
--   AND (
--     r.id IS NULL
--     OR r.created_by IS DISTINCT FROM s.user_id
--     OR (COALESCE(s.suggested_price_paise, 0) > 0 AND (r.is_premium IS NOT TRUE OR COALESCE(r.price_paise, 0) <> s.suggested_price_paise))
--   )
-- ORDER BY s.created_at DESC;
--
-- B) Paid external Google Drive links previously exposed directly via SELECT *:
--    (Admin should review & migrate these to private order-references/library/ storage
--     or revoke public Drive link sharing.)
--
-- SELECT
--   id,
--   title,
--   subject_name,
--   price_paise,
--   hosting_provider,
--   file_url,
--   created_at
-- FROM public.library_resources
-- WHERE is_premium = true
--   AND hosting_provider = 'google_drive'
-- ORDER BY created_at DESC;
