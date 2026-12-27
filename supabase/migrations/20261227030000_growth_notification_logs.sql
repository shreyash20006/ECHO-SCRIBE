-- =============================================================================
-- ECHO SCRIBE — IDEMPOTENT GROWTH EMAIL & WHATSAPP NOTIFICATION LOGS
-- Follows project convention: explicit service_role GRANTs + private.is_admin()
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.growth_notification_logs (
  event_key TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  event_type TEXT NOT NULL,
  recipient TEXT,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'skipped', 'failed')),
  safe_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_growth_notif_logs_created_at
  ON public.growth_notification_logs(created_at DESC);

ALTER TABLE public.growth_notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins view growth notification logs" ON public.growth_notification_logs;
CREATE POLICY "Admins view growth notification logs" ON public.growth_notification_logs
  FOR SELECT TO authenticated
  USING (private.is_admin());

REVOKE ALL ON TABLE public.growth_notification_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.growth_notification_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.growth_notification_logs TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
