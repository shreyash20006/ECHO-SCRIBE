-- =============================================================================
-- ECHO SCRIBE — PHASE 4 STAGING SQL PROPOSAL (ORGANISATIONS / B2B BULK ORDERS)
-- DO NOT AUTO-RUN ON PRODUCTION. Review and apply in staging SQL Editor first.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  org_type TEXT NOT NULL DEFAULT 'college_dept' CHECK (org_type IN ('college_dept', 'student_club', 'coaching', 'startup', 'other')),
  city TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  gstin TEXT,
  billing_address TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id)
);

CREATE TABLE IF NOT EXISTS public.organisation_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  member_email TEXT NOT NULL,
  member_role TEXT NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner', 'manager', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, member_email)
);

CREATE TABLE IF NOT EXISTS public.org_bulk_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  service_type TEXT NOT NULL CHECK (service_type IN ('bulk_manuals', 'report_formatting', 'study_material', 'mentorship_cohort', 'custom')),
  quantity INTEGER NOT NULL CHECK (quantity >= 2 AND quantity <= 5000),
  target_date DATE,
  notes TEXT NOT NULL,
  quoted_amount_paise BIGINT,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'quoted', 'approved', 'in_progress', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.org_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  bulk_order_id UUID REFERENCES public.org_bulk_orders(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL UNIQUE,
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'void')),
  pdf_url TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organisation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_bulk_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orgs_owner_admin ON public.organisations;
CREATE POLICY orgs_owner_admin ON public.organisations
  FOR ALL TO authenticated
  USING (auth.uid() = owner_user_id OR private.is_admin())
  WITH CHECK (auth.uid() = owner_user_id OR private.is_admin());

DROP POLICY IF EXISTS org_members_owner_admin ON public.organisation_members;
CREATE POLICY org_members_owner_admin ON public.organisation_members
  FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.organisations o WHERE o.id = organisation_id AND o.owner_user_id = auth.uid())
    OR private.is_admin()
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.organisations o WHERE o.id = organisation_id AND o.owner_user_id = auth.uid())
    OR private.is_admin()
  );

DROP POLICY IF EXISTS org_bulk_owner_admin ON public.org_bulk_orders;
CREATE POLICY org_bulk_owner_admin ON public.org_bulk_orders
  FOR ALL TO authenticated
  USING (auth.uid() = owner_user_id OR private.is_admin())
  WITH CHECK (auth.uid() = owner_user_id OR private.is_admin());

DROP POLICY IF EXISTS org_invoices_owner_read ON public.org_invoices;
CREATE POLICY org_invoices_owner_read ON public.org_invoices
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.organisations o WHERE o.id = organisation_id AND o.owner_user_id = auth.uid())
    OR private.is_admin()
  );

DROP POLICY IF EXISTS org_invoices_admin_write ON public.org_invoices;
CREATE POLICY org_invoices_admin_write ON public.org_invoices
  FOR ALL TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organisations, public.organisation_members, public.org_bulk_orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_invoices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organisations, public.organisation_members, public.org_bulk_orders, public.org_invoices TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
