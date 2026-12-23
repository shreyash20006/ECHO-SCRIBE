-- =============================================================================
-- ECHO SCRIBE — MULTI-DISCIPLINARY DIGITAL LIBRARY MIGRATION
-- Hybrid File Storage (Supabase Storage + Google Drive / Approved External Links)
-- Academic Hierarchy: Stream -> Course -> Branch -> Subject -> Unit -> Resource
-- =============================================================================

BEGIN;

-- 1. STREAMS TABLE
CREATE TABLE IF NOT EXISTS public.library_streams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    icon_name TEXT DEFAULT 'BookOpen',
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. COURSES TABLE
CREATE TABLE IF NOT EXISTS public.library_courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id UUID NOT NULL REFERENCES public.library_streams(id) ON DELETE CASCADE,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    code TEXT,
    duration_years INTEGER DEFAULT 4,
    has_branches BOOLEAN DEFAULT false,
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. BRANCHES TABLE
CREATE TABLE IF NOT EXISTS public.library_branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.library_courses(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    code TEXT,
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_course_branch_slug UNIQUE (course_id, slug)
);

-- 4. RESOURCES TABLE (HYBRID STORAGE & METADATA)
CREATE TABLE IF NOT EXISTS public.library_resources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    description TEXT,
    stream_slug TEXT NOT NULL,
    course_slug TEXT NOT NULL,
    branch_slug TEXT,
    university_name TEXT DEFAULT 'All Universities / Boards',
    academic_year INTEGER DEFAULT 1,
    semester INTEGER DEFAULT 1,
    subject_name TEXT NOT NULL,
    unit_name TEXT,
    resource_type TEXT NOT NULL DEFAULT 'handwritten_notes', -- handwritten_notes, typed_notes, pyq, lab_record, mcq_bank, revision_notes, formula_sheet
    language TEXT DEFAULT 'English',
    author_name TEXT DEFAULT 'ECHO SCRIBE Academic Team',

    -- Hybrid hosting provider details
    hosting_provider TEXT NOT NULL DEFAULT 'google_drive', -- google_drive, supabase_storage, external_link
    file_url TEXT NOT NULL,
    storage_path TEXT,
    file_size_bytes BIGINT DEFAULT 0,

    -- Commercial & Status
    is_premium BOOLEAN DEFAULT false,
    price_paise BIGINT DEFAULT 0,
    thumbnail_url TEXT,
    is_published BOOLEAN DEFAULT true,
    download_count INTEGER DEFAULT 0,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 5. BOOKMARKS TABLE
CREATE TABLE IF NOT EXISTS public.library_bookmarks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    resource_id UUID NOT NULL REFERENCES public.library_resources(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_user_resource_bookmark UNIQUE (user_id, resource_id)
);

-- 6. CONTRIBUTOR SUBMISSIONS TABLE
CREATE TABLE IF NOT EXISTS public.library_contributor_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    stream_slug TEXT NOT NULL,
    course_slug TEXT NOT NULL,
    branch_slug TEXT,
    semester INTEGER DEFAULT 1,
    subject_name TEXT NOT NULL,
    description TEXT,
    file_url TEXT NOT NULL,
    author_name TEXT NOT NULL,
    originality_declared BOOLEAN DEFAULT true,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    rejection_reason TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. ENABLE ROW LEVEL SECURITY
ALTER TABLE public.library_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_contributor_submissions ENABLE ROW LEVEL SECURITY;

-- 8. RLS POLICIES
-- Streams, Courses, Branches: Public Select
DROP POLICY IF EXISTS "Public view active streams" ON public.library_streams;
CREATE POLICY "Public view active streams" ON public.library_streams FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public view active courses" ON public.library_courses;
CREATE POLICY "Public view active courses" ON public.library_courses FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public view active branches" ON public.library_branches;
CREATE POLICY "Public view active branches" ON public.library_branches FOR SELECT USING (is_active = true);

-- Resources: Public select published resources
DROP POLICY IF EXISTS "Public view published resources" ON public.library_resources;
CREATE POLICY "Public view published resources" ON public.library_resources FOR SELECT USING (is_published = true);

-- Admins full access on resources
DROP POLICY IF EXISTS "Admins manage resources" ON public.library_resources;
CREATE POLICY "Admins manage resources" ON public.library_resources FOR ALL USING (
    EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
);

-- Bookmarks: Users manage own bookmarks
DROP POLICY IF EXISTS "Users view own bookmarks" ON public.library_bookmarks;
CREATE POLICY "Users view own bookmarks" ON public.library_bookmarks FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own bookmarks" ON public.library_bookmarks;
CREATE POLICY "Users insert own bookmarks" ON public.library_bookmarks FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own bookmarks" ON public.library_bookmarks;
CREATE POLICY "Users delete own bookmarks" ON public.library_bookmarks FOR DELETE USING (auth.uid() = user_id);

-- Contributor Submissions: Users manage own submissions, admins review all
DROP POLICY IF EXISTS "Users view own submissions" ON public.library_contributor_submissions;
CREATE POLICY "Users view own submissions" ON public.library_contributor_submissions FOR SELECT USING (
    auth.uid() = user_id OR EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
);

DROP POLICY IF EXISTS "Users insert submissions" ON public.library_contributor_submissions;
CREATE POLICY "Users insert submissions" ON public.library_contributor_submissions FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins update submissions" ON public.library_contributor_submissions;
CREATE POLICY "Admins update submissions" ON public.library_contributor_submissions FOR UPDATE USING (
    EXISTS (SELECT 1 FROM private.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'subadmin'))
);

-- 9. INITIAL DEFAULT STREAMS SEED
INSERT INTO public.library_streams (slug, title, description, icon_name, display_order)
VALUES
    ('pharmacy', 'Pharmacy', 'B.Pharm, D.Pharm & M.Pharm notes, PCI syllabus manuals & GPAT prep', 'Pill', 1),
    ('engineering', 'Engineering', 'B.Tech, B.E., Diploma & M.Tech across CS, IT, AI-DS, EXTC, Civil & Mech', 'Cpu', 2),
    ('medical', 'Medical & Allied Health', 'MBBS, BDS, BAMS, BHMS, Nursing & Physiotherapy academic records', 'Stethoscope', 3),
    ('management', 'Management & Commerce', 'BBA, MBA, B.Com & M.Com case studies, accounting & finance notes', 'Briefcase', 4),
    ('law', 'Law', 'LLB, BA LLB & BBA LLB legal case files, bare acts & subject summaries', 'Scale', 5),
    ('competitive', 'Competitive Exams', 'GATE, GPAT, NEET, CAT & UPSC strategy guides & PYQs', 'GraduationCap', 6)
ON CONFLICT (slug) DO NOTHING;

-- Initial Courses Seed
INSERT INTO public.library_courses (stream_id, slug, title, code, duration_years, has_branches, display_order)
SELECT id, 'bpharm', 'Bachelor of Pharmacy (B.Pharm)', 'BPHARM', 4, false, 1 FROM public.library_streams WHERE slug = 'pharmacy'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.library_courses (stream_id, slug, title, code, duration_years, has_branches, display_order)
SELECT id, 'btech', 'Bachelor of Technology (B.Tech)', 'BTECH', 4, true, 1 FROM public.library_streams WHERE slug = 'engineering'
ON CONFLICT (slug) DO NOTHING;

COMMIT;
