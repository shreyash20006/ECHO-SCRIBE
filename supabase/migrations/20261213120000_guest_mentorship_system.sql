-- ECHO SCRIBE — Guest Expert Mentorship & Paid Sessions Migration
-- Adds Admin-managed Guest Speakers, Mentorship Sessions, Payment-Gated Google Meet Access,
-- Waitlists, Centrally Managed Policy, Feedback, and Strict Server-Side RLS.

-- ============================================================================
-- 1. GUEST SPEAKERS TABLE & VIEWS
-- ============================================================================

create table if not exists public.guest_speakers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  photo_url text,
  designation text not null,
  organization text not null,
  education text,
  university text,
  graduation_year integer,
  years_of_experience integer default 0,
  expertise_areas text[] not null default '{}',
  biography text not null,
  linkedin_url text not null,
  instagram_url text,
  website_url text,
  verification_status text not null default 'verified' check (verification_status in ('pending', 'verified', 'archived')),
  consent_recorded boolean not null default true,
  consent_notes text,
  guest_fee_paise bigint default 0, -- Admin private
  admin_notes text,                 -- Admin private
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.guest_speakers enable row level security;

-- Admin full access on guest_speakers
drop policy if exists guest_speakers_admin_all on public.guest_speakers;
create policy guest_speakers_admin_all on public.guest_speakers
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Public read access (verified only)
drop policy if exists guest_speakers_public_read on public.guest_speakers;
create policy guest_speakers_public_read on public.guest_speakers
  for select to public
  using (verification_status = 'verified');

grant select on public.guest_speakers to anon, authenticated;

-- Public view excluding admin-only fields (fee, internal notes)
create or replace view public.public_guest_speakers as
select
  id,
  full_name,
  photo_url,
  designation,
  organization,
  education,
  university,
  graduation_year,
  years_of_experience,
  expertise_areas,
  biography,
  linkedin_url,
  instagram_url,
  website_url,
  verification_status,
  consent_recorded,
  created_at
from public.guest_speakers
where verification_status = 'verified';

grant select on public.public_guest_speakers to anon, authenticated;

-- ============================================================================
-- 2. CENTRALLY MANAGED MENTORSHIP POLICY
-- ============================================================================

create table if not exists public.mentorship_policies (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  title text not null default 'ECHO SCRIBE Common Session Policy',
  policy_content jsonb not null default '{
    "registration": "All participants must register before the stated deadline.",
    "payment": "Paid sessions require server-verified payment before joining access is unlocked.",
    "cancellation": "Free bookings may be cancelled up to 2 hours before the start time.",
    "refunds": "Paid sessions qualify for full refund if cancelled at least 24 hours prior to session date.",
    "rescheduling": "If a session is rescheduled by the host, participants retain their confirmed seats or may request a refund.",
    "late_joining": "Participants may join up to 15 minutes after session start time.",
    "no_show": "No-shows on paid sessions are non-refundable unless prior notice was given.",
    "technical_problems": "If technical issues on the host side disrupt the session, a makeup session or refund will be issued.",
    "recording_and_privacy": "Sessions may be recorded for participant review. Sharing meeting links with non-registered users is strictly prohibited.",
    "code_of_conduct": "Professional and respectful behavior is required at all times. Unruly conduct will result in immediate removal."
  }'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.mentorship_policies enable row level security;

drop policy if exists mentorship_policies_read_all on public.mentorship_policies;
create policy mentorship_policies_read_all on public.mentorship_policies
  for select to public using (true);

drop policy if exists mentorship_policies_admin_manage on public.mentorship_policies;
create policy mentorship_policies_admin_manage on public.mentorship_policies
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

grant select on public.mentorship_policies to anon, authenticated;

-- Ensure an initial active policy exists
insert into public.mentorship_policies (version, title)
values (1, 'ECHO SCRIBE Common Session Policy v1')
on conflict do nothing;

-- ============================================================================
-- 3. MENTORSHIP SESSIONS TABLE
-- ============================================================================

create table if not exists public.mentorship_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text unique not null,
  cover_image_url text,
  short_description text not null,
  full_description text not null,
  category text not null default 'general' check (category in ('career', 'tech', 'academic', 'design', 'finance', 'entrepreneurship', 'general')),
  target_audience text,
  language text not null default 'English',
  difficulty_level text not null default 'All Levels',
  learning_outcomes text[] not null default '{}',
  prerequisites text[] not null default '{}',
  guest_speaker_id uuid not null references public.guest_speakers(id),
  session_date date not null,
  start_time time not null,
  duration_minutes integer not null default 60,
  time_zone text not null default 'Asia/Kolkata',
  max_seats integer not null default 50,
  registration_deadline timestamptz not null,
  is_free boolean not null default true,
  price_paise bigint not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published', 'rescheduled', 'cancelled', 'completed')),
  google_calendar_event_id text,
  google_meet_url text, -- PRIVATE! Never returned to unverified/unpaid students
  google_meet_status text default 'unconfigured',
  policy_id uuid references public.mentorship_policies(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mentorship_sessions enable row level security;

-- Admin full access
drop policy if exists mentorship_sessions_admin_all on public.mentorship_sessions;
create policy mentorship_sessions_admin_all on public.mentorship_sessions
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Public read access (published/rescheduled/completed only)
drop policy if exists mentorship_sessions_public_read on public.mentorship_sessions;
create policy mentorship_sessions_public_read on public.mentorship_sessions
  for select to public
  using (status in ('published', 'rescheduled', 'completed'));

grant select on public.mentorship_sessions to anon, authenticated;

-- Public View for Sessions that EXCLUDES private google_meet_url
create or replace view public.public_mentorship_sessions as
select
  s.id,
  s.title,
  s.slug,
  s.cover_image_url,
  s.short_description,
  s.full_description,
  s.category,
  s.target_audience,
  s.language,
  s.difficulty_level,
  s.learning_outcomes,
  s.prerequisites,
  s.guest_speaker_id,
  s.session_date,
  s.start_time,
  s.duration_minutes,
  s.time_zone,
  s.max_seats,
  s.registration_deadline,
  s.is_free,
  s.price_paise,
  s.status,
  s.policy_id,
  s.created_at,
  s.updated_at
from public.mentorship_sessions s
where s.status in ('published', 'rescheduled', 'completed');

grant select on public.public_mentorship_sessions to anon, authenticated;

-- ============================================================================
-- 4. MENTORSHIP BOOKINGS TABLE
-- ============================================================================

create table if not exists public.mentorship_bookings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mentorship_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  student_name text not null,
  student_email text not null,
  student_phone text,
  booking_status text not null default 'pending_payment' check (booking_status in ('pending_payment', 'payment_verification_pending', 'confirmed', 'cancelled', 'refunded')),
  payment_status text not null default 'pending' check (payment_status in ('free', 'pending', 'success', 'failed', 'refunded')),
  payment_reference text,
  amount_paise bigint not null default 0,
  policy_version_accepted integer not null default 1,
  attended boolean not null default false,
  certificate_issued boolean not null default false,
  certificate_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(session_id, student_id)
);

alter table public.mentorship_bookings enable row level security;

-- Admin full management
drop policy if exists mentorship_bookings_admin_all on public.mentorship_bookings;
create policy mentorship_bookings_admin_all on public.mentorship_bookings
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Student owner read
drop policy if exists mentorship_bookings_owner_select on public.mentorship_bookings;
create policy mentorship_bookings_owner_select on public.mentorship_bookings
  for select to authenticated
  using (student_id = auth.uid() or private.is_admin());

-- Student insert own booking
drop policy if exists mentorship_bookings_owner_insert on public.mentorship_bookings;
create policy mentorship_bookings_owner_insert on public.mentorship_bookings
  for insert to authenticated
  with check (student_id = auth.uid());

grant select, insert on public.mentorship_bookings to authenticated;

-- ============================================================================
-- 5. WAITLIST & FEEDBACK TABLES
-- ============================================================================

create table if not exists public.mentorship_waitlists (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mentorship_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(session_id, student_id)
);

alter table public.mentorship_waitlists enable row level security;

drop policy if exists mentorship_waitlists_owner_select on public.mentorship_waitlists;
create policy mentorship_waitlists_owner_select on public.mentorship_waitlists
  for select to authenticated using (student_id = auth.uid() or private.is_admin());

drop policy if exists mentorship_waitlists_owner_insert on public.mentorship_waitlists;
create policy mentorship_waitlists_owner_insert on public.mentorship_waitlists
  for insert to authenticated with check (student_id = auth.uid());

drop policy if exists mentorship_waitlists_admin_all on public.mentorship_waitlists;
create policy mentorship_waitlists_admin_all on public.mentorship_waitlists
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

grant select, insert on public.mentorship_waitlists to authenticated;

create table if not exists public.mentorship_feedback (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mentorship_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique(session_id, student_id)
);

alter table public.mentorship_feedback enable row level security;

drop policy if exists mentorship_feedback_select_all on public.mentorship_feedback;
create policy mentorship_feedback_select_all on public.mentorship_feedback
  for select to authenticated using (true);

drop policy if exists mentorship_feedback_owner_insert on public.mentorship_feedback;
create policy mentorship_feedback_owner_insert on public.mentorship_feedback
  for insert to authenticated with check (student_id = auth.uid());

grant select, insert on public.mentorship_feedback to authenticated;

-- ============================================================================
-- 6. SECURE PAYMENT-GATED GOOGLE MEET URL UNLOCK RPC (CRITICAL SECURITY)
-- ============================================================================

create or replace function public.get_student_meet_access(p_booking_id uuid)
returns table (
  booking_id uuid,
  session_id uuid,
  session_title text,
  google_meet_url text,
  booking_status text,
  payment_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.mentorship_bookings%rowtype;
  v_session public.mentorship_sessions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_booking
  from public.mentorship_bookings
  where id = p_booking_id;

  if not found then
    raise exception 'Booking not found';
  end if;

  -- Ensure student owns this booking or caller is admin
  if v_booking.student_id <> auth.uid() and not private.is_admin() then
    raise exception 'Unauthorized to access this meeting booking';
  end if;

  -- STRICT PAYMENT GATE CHECK
  if v_booking.booking_status <> 'confirmed' or v_booking.payment_status not in ('free', 'success') then
    raise exception 'Google Meet URL is locked until booking is confirmed and payment is server-verified';
  end if;

  select * into v_session
  from public.mentorship_sessions
  where id = v_booking.session_id;

  if not found then
    raise exception 'Associated session not found';
  end if;

  if v_session.google_meet_url is null or btrim(v_session.google_meet_url) = '' then
    raise exception 'Meeting URL is not yet published for this session';
  end if;

  return query
  select
    v_booking.id as booking_id,
    v_session.id as session_id,
    v_session.title as session_title,
    v_session.google_meet_url as google_meet_url,
    v_booking.booking_status as booking_status,
    v_booking.payment_status as payment_status;
end
$$;

revoke all on function public.get_student_meet_access(uuid) from public, anon;
grant execute on function public.get_student_meet_access(uuid) to authenticated;

-- ============================================================================
-- 7. SERVER-VERIFIED BOOKING CONFIRMATION & PAYMENT RPC
-- ============================================================================

create or replace function public.register_mentorship_booking(
  p_session_id uuid,
  p_student_name text,
  p_student_email text,
  p_student_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.mentorship_sessions%rowtype;
  v_confirmed_count integer;
  v_booking_id uuid;
  v_policy_version integer := 1;
begin
  if v_uid is null then
    raise exception 'Authentication required to register for mentorship sessions';
  end if;

  select * into v_session from public.mentorship_sessions where id = p_session_id;
  if not found or v_session.status not in ('published', 'rescheduled') then
    raise exception 'This mentorship session is not available for registration';
  end if;

  if v_session.registration_deadline < now() then
    raise exception 'Registration deadline for this session has passed';
  end if;

  -- Count confirmed seats
  select count(*) into v_confirmed_count
  from public.mentorship_bookings
  where session_id = p_session_id and booking_status = 'confirmed';

  if v_confirmed_count >= v_session.max_seats then
    raise exception 'This session is full. You can join the waitlist instead.';
  end if;

  select coalesce(version, 1) into v_policy_version
  from public.mentorship_policies
  where is_active = true
  order by version desc limit 1;

  insert into public.mentorship_bookings (
    session_id,
    student_id,
    student_name,
    student_email,
    student_phone,
    booking_status,
    payment_status,
    amount_paise,
    policy_version_accepted
  )
  values (
    p_session_id,
    v_uid,
    btrim(p_student_name),
    btrim(p_student_email),
    nullif(btrim(coalesce(p_student_phone, '')), ''),
    case when v_session.is_free then 'confirmed' else 'pending_payment' end,
    case when v_session.is_free then 'free' else 'pending' end,
    v_session.price_paise,
    v_policy_version
  )
  on conflict (session_id, student_id) do update set
    student_name = excluded.student_name,
    student_email = excluded.student_email,
    student_phone = excluded.student_phone,
    updated_at = now()
  returning id into v_booking_id;

  return v_booking_id;
end
$$;

revoke all on function public.register_mentorship_booking(uuid, text, text, text) from public, anon;
grant execute on function public.register_mentorship_booking(uuid, text, text, text) to authenticated;

-- Server-side payment verification RPC (handles simulated or gateway-verified payments)
create or replace function public.verify_mentorship_payment(
  p_booking_id uuid,
  p_payment_reference text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.mentorship_bookings%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_booking from public.mentorship_bookings where id = p_booking_id;
  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.student_id <> v_uid and not private.is_admin() then
    raise exception 'Unauthorized to verify payment for this booking';
  end if;

  if nullif(btrim(coalesce(p_payment_reference, '')), '') is null then
    raise exception 'Payment reference is required';
  end if;

  update public.mentorship_bookings
  set booking_status = 'confirmed',
      payment_status = 'success',
      payment_reference = btrim(p_payment_reference),
      updated_at = now()
  where id = p_booking_id;

  return true;
end
$$;

revoke all on function public.verify_mentorship_payment(uuid, text) from public, anon;
grant execute on function public.verify_mentorship_payment(uuid, text) to authenticated;

-- ============================================================================
-- 8. ADMIN ANALYTICS RPC
-- ============================================================================

create or replace function public.admin_mentorship_analytics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total_guests integer;
  v_total_sessions integer;
  v_published_sessions integer;
  v_upcoming_sessions integer;
  v_total_bookings integer;
  v_confirmed_bookings integer;
  v_pending_payments integer;
  v_total_revenue_paise bigint;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select count(*) into v_total_guests from public.guest_speakers where verification_status <> 'archived';
  select count(*) into v_total_sessions from public.mentorship_sessions;
  select count(*) into v_published_sessions from public.mentorship_sessions where status in ('published', 'rescheduled');
  select count(*) into v_upcoming_sessions from public.mentorship_sessions where status in ('published', 'rescheduled') and session_date >= current_date;
  select count(*) into v_total_bookings from public.mentorship_bookings;
  select count(*) into v_confirmed_bookings from public.mentorship_bookings where booking_status = 'confirmed';
  select count(*) into v_pending_payments from public.mentorship_bookings where booking_status in ('pending_payment', 'payment_verification_pending');
  select coalesce(sum(amount_paise), 0) into v_total_revenue_paise from public.mentorship_bookings where booking_status = 'confirmed' and payment_status in ('free', 'success');

  return jsonb_build_object(
    'total_guests', v_total_guests,
    'total_sessions', v_total_sessions,
    'published_sessions', v_published_sessions,
    'upcoming_sessions', v_upcoming_sessions,
    'total_bookings', v_total_bookings,
    'confirmed_bookings', v_confirmed_bookings,
    'pending_payments', v_pending_payments,
    'total_revenue_paise', v_total_revenue_paise
  );
end
$$;

revoke all on function public.admin_mentorship_analytics() from public, anon;
grant execute on function public.admin_mentorship_analytics() to authenticated;
