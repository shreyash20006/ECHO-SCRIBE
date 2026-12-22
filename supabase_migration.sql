-- =============================================================================
-- ECHO SCRIBE — SAFE SUPABASE MIGRATION SCRIPT (SAFE FOR EXISTING TABLES)
-- Paste and execute this script directly in the Supabase Dashboard -> SQL Editor
-- =============================================================================

BEGIN;

-- 1. EXTENSIONS & SCHEMAS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE SCHEMA IF NOT EXISTS private;

-- 2. USER ROLES TABLE
CREATE TABLE IF NOT EXISTS private.user_roles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('customer', 'student', 'writer', 'runner', 'admin')),
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. PROFILES TABLE & COLUMN MIGRATION
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL DEFAULT 'Echo Student',
    email TEXT,
    phone TEXT,
    role TEXT NOT NULL DEFAULT 'student',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Safely add any missing profile columns
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'student';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_available BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_paused BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS completed_today_count INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cooldown_ends_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_offered_at TIMESTAMPTZ;

-- 4. ORDERS TABLE & COLUMN MIGRATION
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Safely add any missing order columns
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS course_id UUID;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS term_id UUID;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS subject_text TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS page_count INTEGER DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS pickup_location TEXT DEFAULT 'Main Campus Desk';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS instructions TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'submitted';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS final_quote NUMERIC;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS quote_confirmed_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS total_amount_paise BIGINT DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS advance_percent INTEGER DEFAULT 30;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_mode TEXT DEFAULT 'cashfree';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS assigned_writer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS assigned_runner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS handover_code TEXT DEFAULT ('ES-' || upper(substring(md5(random()::text) from 1 for 6)));

-- 5. RUNNER JOB OFFERS TABLE (FAIR ROTATION)
CREATE TABLE IF NOT EXISTS public.runner_job_offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    runner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    task_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OFFERED' CHECK (status IN ('OFFERED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED')),
    offered_at TIMESTAMPTZ DEFAULT now(),
    expires_at TIMESTAMPTZ DEFAULT (now() + interval '60 seconds'),
    responded_at TIMESTAMPTZ
);

-- 6. HANDOVER EVENTS TABLE
CREATE TABLE IF NOT EXISTS public.handover_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. PAYMENTS TABLE (CASHFREE)
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    payment_type TEXT NOT NULL CHECK (payment_type IN ('advance', 'full', 'balance', 'cod_advance')),
    idempotency_key TEXT UNIQUE NOT NULL,
    cashfree_order_id TEXT,
    payment_session_id TEXT,
    amount_paise BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'captured', 'failed')),
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 8. ROW LEVEL SECURITY (RLS) POLICIES
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runner_job_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if present before recreating
DROP POLICY IF EXISTS "Users view own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Customers view own orders" ON public.orders;
DROP POLICY IF EXISTS "Customers insert own orders" ON public.orders;
DROP POLICY IF EXISTS "Runners view assigned offers" ON public.runner_job_offers;
DROP POLICY IF EXISTS "Runners update assigned offers" ON public.runner_job_offers;
DROP POLICY IF EXISTS "Participants view handover events" ON public.handover_events;
DROP POLICY IF EXISTS "Customers view own payments" ON public.payments;

-- Create RLS Policies
CREATE POLICY "Users view own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);

CREATE POLICY "Customers view own orders" ON public.orders FOR SELECT
    USING (auth.uid() = customer_id OR auth.uid() = assigned_writer_id OR auth.uid() = assigned_runner_id);
CREATE POLICY "Customers insert own orders" ON public.orders FOR INSERT WITH CHECK (auth.uid() = customer_id);

CREATE POLICY "Runners view assigned offers" ON public.runner_job_offers FOR SELECT USING (auth.uid() = runner_id);
CREATE POLICY "Runners update assigned offers" ON public.runner_job_offers FOR UPDATE USING (auth.uid() = runner_id);

CREATE POLICY "Participants view handover events" ON public.handover_events FOR SELECT USING (
    EXISTS (
        SELECT 1 FROM public.orders o
        WHERE o.id = handover_events.order_id
        AND (o.customer_id = auth.uid() OR o.assigned_writer_id = auth.uid() OR o.assigned_runner_id = auth.uid())
    )
);

CREATE POLICY "Customers view own payments" ON public.payments FOR SELECT USING (auth.uid() = customer_id);

-- 9. FAIR ROTATION SELECTION RPC FUNCTION
CREATE OR REPLACE FUNCTION public.select_next_fair_runner(p_order_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_selected_runner UUID;
BEGIN
    SELECT p.id INTO v_selected_runner
    FROM public.profiles p
    WHERE p.role = 'runner'
      AND p.is_available = true
      AND p.is_paused = false
      AND COALESCE(p.completed_today_count, 0) < 5
      AND (p.cooldown_ends_at IS NULL OR p.cooldown_ends_at <= now())
      AND p.id NOT IN (
          SELECT runner_id FROM public.runner_job_offers
          WHERE order_id = p_order_id AND status IN ('REJECTED', 'EXPIRED')
      )
    ORDER BY COALESCE(p.completed_today_count, 0) ASC, COALESCE(p.last_offered_at, '1970-01-01'::timestamptz) ASC
    LIMIT 1;

    RETURN v_selected_runner;
END;
$$;

COMMIT;
