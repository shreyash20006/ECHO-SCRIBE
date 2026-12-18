-- ECHO SCRIBE — Mentorship Security, Optional SuperProfile Fields & Profile Bootstrap Hardening

-- 1. Preserve the existing auth.users profile trigger and make its owner row repairable.
do $$
begin
  if to_regclass('public.profiles') is not null then
    alter table public.profiles enable row level security;

    drop policy if exists profiles_insert_owner on public.profiles;
    create policy profiles_insert_owner on public.profiles
      for insert to authenticated
      with check (id = (select auth.uid()));

    drop policy if exists profiles_update_owner on public.profiles;
    create policy profiles_update_owner on public.profiles
      for update to authenticated
      using (id = (select auth.uid()))
      with check (id = (select auth.uid()));

    grant select, insert, update on public.profiles to authenticated;
  end if;
end $$;

-- Backfill any existing authenticated accounts missing a profiles row safely
do $$
begin
  if to_regclass('public.profiles') is not null then
    insert into public.profiles (id, full_name, phone, updated_at)
    select
      u.id,
      coalesce(
        nullif(btrim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), ''),
        nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
        'ECHO Student'
      ),
      nullif(left(btrim(coalesce(u.raw_user_meta_data->>'phone', u.phone, '')), 20), ''),
      now()
    from auth.users u
    where u.deleted_at is null
      and not exists (select 1 from public.profiles p where p.id = u.id)
    on conflict (id) do nothing;
  end if;
end $$;

-- 2. Harden Mentorship Sessions (Cover 1280x720, Meeting Platform, Optional Admin-Approved SuperProfile)
--    and tighten server-side payment verification (students submit ref -> Admin/server verifies).
do $$
begin
  if to_regclass('public.mentorship_sessions') is not null then
    alter table public.mentorship_sessions
      add column if not exists meeting_platform text not null default 'Google Meet',
      add column if not exists external_provider text,
      add column if not exists external_booking_url text,
      add column if not exists external_booking_approved boolean not null default false;

    execute $view$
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
        s.updated_at,
        s.meeting_platform,
        case when s.external_booking_approved then s.external_provider else null end as external_provider,
        case when s.external_booking_approved then s.external_booking_url else null end as external_booking_url,
        s.external_booking_approved
      from public.mentorship_sessions s
      where s.status in ('published', 'rescheduled', 'completed');
    $view$;

    grant select on public.public_mentorship_sessions to anon, authenticated;
  end if;
end $$;

create or replace function public.submit_mentorship_payment_reference(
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
  v_ref text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_ref := nullif(btrim(coalesce(p_payment_reference, '')), '');
  if v_ref is null or length(v_ref) < 4 then
    raise exception 'Enter a valid payment reference (minimum 4 characters)';
  end if;

  select * into v_booking from public.mentorship_bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.student_id <> v_uid then
    raise exception 'Unauthorized to update this booking';
  end if;

  if v_booking.booking_status = 'confirmed' and v_booking.payment_status in ('free', 'success') then
    return true;
  end if;

  update public.mentorship_bookings
  set booking_status = 'payment_verification_pending',
      payment_reference = v_ref,
      updated_at = now()
  where id = p_booking_id;

  return true;
end
$$;

revoke all on function public.submit_mentorship_payment_reference(uuid, text) from public, anon;
grant execute on function public.submit_mentorship_payment_reference(uuid, text) to authenticated;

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
  v_ref text;
begin
  if v_uid is null or not private.is_admin() then
    raise exception 'Administrator or server verification required to confirm paid mentorship bookings';
  end if;

  v_ref := nullif(btrim(coalesce(p_payment_reference, '')), '');
  if v_ref is null then
    raise exception 'Payment reference is required';
  end if;

  select * into v_booking from public.mentorship_bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;

  update public.mentorship_bookings
  set booking_status = 'confirmed',
      payment_status = 'success',
      payment_reference = v_ref,
      updated_at = now()
  where id = p_booking_id;

  return true;
end
$$;

revoke all on function public.verify_mentorship_payment(uuid, text) from public, anon;
grant execute on function public.verify_mentorship_payment(uuid, text) to authenticated;
