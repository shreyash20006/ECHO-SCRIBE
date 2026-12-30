-- =============================================================================
-- ECHO SCRIBE — PHASE 3 STAGING SQL PROPOSAL (DO NOT AUTO-RUN ON PRODUCTION)
-- Covers:
--   1. Opportunities & Student Application Tracking
--   2. Unified Saved Items (subjects, library resources, mentors, opportunities)
--   3. Support Tickets & Messages
--   4. Self-Serve Mentor Onboarding Applications
-- Includes strict RLS, private.is_admin() checks, and explicit GRANTs.
-- =============================================================================

BEGIN;

-- 1. OPPORTUNITIES
CREATE TABLE IF NOT EXISTS public.opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  organization TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('internship', 'hackathon', 'scholarship', 'fellowship', 'workshop', 'campus_role')),
  mode TEXT NOT NULL DEFAULT 'online' CHECK (mode IN ('online', 'campus', 'hybrid')),
  location TEXT,
  stipend_or_reward TEXT,
  eligibility TEXT,
  summary TEXT NOT NULL,
  apply_url TEXT,
  deadline_date DATE,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.opportunity_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('saved', 'applied', 'shortlisted', 'selected', 'rejected', 'withdrawn')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, user_id)
);

ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS opportunities_public_read ON public.opportunities;
CREATE POLICY opportunities_public_read ON public.opportunities
  FOR SELECT TO anon, authenticated
  USING (status = 'published' OR private.is_admin());

DROP POLICY IF EXISTS opportunities_admin_all ON public.opportunities;
CREATE POLICY opportunities_admin_all ON public.opportunities
  FOR ALL TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS opp_apps_owner_all ON public.opportunity_applications;
CREATE POLICY opp_apps_owner_all ON public.opportunity_applications
  FOR ALL TO authenticated
  USING (auth.uid() = user_id OR private.is_admin())
  WITH CHECK (auth.uid() = user_id OR private.is_admin());

GRANT SELECT ON public.opportunities TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.opportunities TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_applications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunities, public.opportunity_applications TO service_role;

-- 2. UNIFIED SAVED ITEMS
CREATE TABLE IF NOT EXISTS public.saved_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('subject', 'library_resource', 'mentor', 'opportunity')),
  item_id TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  target_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_items_user ON public.saved_items (user_id, created_at DESC);

ALTER TABLE public.saved_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS saved_items_owner_all ON public.saved_items;
CREATE POLICY saved_items_owner_all ON public.saved_items
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, DELETE ON public.saved_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_items TO service_role;

-- 3. SUPPORT TICKETS
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('order', 'payment', 'wallet', 'mentorship', 'account', 'other')),
  subject TEXT NOT NULL,
  order_reference TEXT,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'closed')),
  admin_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON public.support_tickets (user_id, created_at DESC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_tickets_owner_read ON public.support_tickets;
CREATE POLICY support_tickets_owner_read ON public.support_tickets
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS support_tickets_owner_insert ON public.support_tickets;
CREATE POLICY support_tickets_owner_insert ON public.support_tickets
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS support_tickets_admin_update ON public.support_tickets;
CREATE POLICY support_tickets_admin_update ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

GRANT SELECT, INSERT, UPDATE ON public.support_tickets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_tickets TO service_role;

-- 4. SELF-SERVE MENTOR APPLICATIONS
CREATE TABLE IF NOT EXISTS public.mentor_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  mentor_email TEXT NOT NULL,
  designation TEXT NOT NULL,
  organization TEXT NOT NULL,
  expertise TEXT NOT NULL,
  linkedin_url TEXT NOT NULL,
  biography TEXT NOT NULL,
  suggested_fee_inr INTEGER NOT NULL DEFAULT 299 CHECK (suggested_fee_inr >= 0 AND suggested_fee_inr <= 25000),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'approved', 'rejected', 'more_info_required')),
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

ALTER TABLE public.mentor_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mentor_apps_owner_select ON public.mentor_applications;
CREATE POLICY mentor_apps_owner_select ON public.mentor_applications
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR private.is_admin());

DROP POLICY IF EXISTS mentor_apps_owner_insert ON public.mentor_applications;
CREATE POLICY mentor_apps_owner_insert ON public.mentor_applications
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS mentor_apps_owner_update ON public.mentor_applications;
CREATE POLICY mentor_apps_owner_update ON public.mentor_applications
  FOR UPDATE TO authenticated
  USING ((auth.uid() = user_id AND status IN ('submitted', 'more_info_required')) OR private.is_admin())
  WITH CHECK ((auth.uid() = user_id AND status IN ('submitted', 'more_info_required')) OR private.is_admin());

GRANT SELECT, INSERT, UPDATE ON public.mentor_applications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mentor_applications TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
