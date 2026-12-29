-- Paid mentorship availability slots, booking holds, Meet metadata, and wallet checkout.
-- Reuses guest_speakers, mentorship_sessions, and mentorship_bookings.

alter table public.guest_speakers
  add column if not exists mentor_email text,
  add column if not exists mentor_phone text;

alter table public.mentorship_bookings
  add column if not exists slot_id uuid,
  add column if not exists student_questions text,
  add column if not exists session_type text,
  add column if not exists hold_expires_at timestamptz,
  add column if not exists google_meet_url text,
  add column if not exists google_calendar_event_id text,
  add column if not exists meet_status text not null default 'unconfigured',
  add column if not exists meet_error text,
  add column if not exists payment_provider text;

alter table public.mentorship_bookings
  drop constraint if exists mentorship_bookings_booking_status_check;

alter table public.mentorship_bookings
  add constraint mentorship_bookings_booking_status_check
  check (booking_status in (
    'pending_payment',
    'payment_verification_pending',
    'paid',
    'confirmed',
    'cancelled',
    'failed',
    'refunded'
  ));

alter table public.mentorship_bookings
  drop constraint if exists mentorship_bookings_meet_status_check;

alter table public.mentorship_bookings
  add constraint mentorship_bookings_meet_status_check
  check (meet_status in ('unconfigured', 'pending', 'ready', 'failed', 'manual'));

create table if not exists public.mentorship_slots (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references public.guest_speakers(id) on delete cascade,
  session_id uuid references public.mentorship_sessions(id) on delete set null,
  slot_date date not null,
  start_time time not null,
  duration_minutes integer not null default 45 check (duration_minutes between 15 and 240),
  session_type text not null default 'one_to_one'
    check (session_type in ('one_to_one', 'group', 'career', 'exam', 'research')),
  title text not null,
  price_paise bigint not null default 0 check (price_paise >= 0),
  is_free boolean not null default false,
  capacity integer not null default 1 check (capacity between 1 and 50),
  status text not null default 'published' check (status in ('draft', 'published', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (mentor_id, slot_date, start_time)
);

alter table public.mentorship_slots enable row level security;

drop policy if exists mentorship_slots_admin_all on public.mentorship_slots;
create policy mentorship_slots_admin_all on public.mentorship_slots
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists mentorship_slots_public_read on public.mentorship_slots;
create policy mentorship_slots_public_read on public.mentorship_slots
  for select to anon, authenticated
  using (status = 'published' and slot_date >= (timezone('Asia/Kolkata', now()))::date);

grant select on public.mentorship_slots to anon, authenticated;
grant insert, update, delete on public.mentorship_slots to authenticated;
grant select, insert, update, delete on public.mentorship_slots to service_role;
grant select, insert, update, delete on public.guest_speakers to service_role;
grant select, insert, update, delete on public.mentorship_sessions to service_role;
grant select, insert, update, delete on public.mentorship_bookings to service_role;

create index if not exists idx_mentorship_slots_date
  on public.mentorship_slots (slot_date, start_time)
  where status = 'published';

create index if not exists idx_mentorship_bookings_slot_hold
  on public.mentorship_bookings (slot_id, booking_status, hold_expires_at);

alter table public.mentorship_bookings
  drop constraint if exists mentorship_bookings_slot_id_fkey;

alter table public.mentorship_bookings
  add constraint mentorship_bookings_slot_id_fkey
  foreign key (slot_id) references public.mentorship_slots(id) on delete set null;

create or replace view public.public_mentorship_slots
with (security_invoker = true) as
select
  s.id,
  s.mentor_id,
  s.session_id,
  s.slot_date,
  s.start_time,
  s.duration_minutes,
  s.session_type,
  s.title,
  s.price_paise,
  s.is_free,
  s.capacity,
  s.status,
  g.full_name as mentor_name,
  g.designation as mentor_designation,
  g.organization as mentor_organization,
  g.photo_url as mentor_photo_url
from public.mentorship_slots s
join public.guest_speakers g on g.id = s.mentor_id
where s.status = 'published'
  and g.verification_status = 'verified'
  and s.slot_date >= (timezone('Asia/Kolkata', now()))::date;

grant select on public.public_mentorship_slots to anon, authenticated;

create or replace function public.release_expired_mentorship_holds()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  update public.mentorship_bookings
  set booking_status = 'failed',
      payment_status = case when payment_status = 'pending' then 'failed' else payment_status end,
      hold_expires_at = null,
      updated_at = now()
  where booking_status in ('pending_payment', 'payment_verification_pending')
    and hold_expires_at is not null
    and hold_expires_at < now();
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

revoke all on function public.release_expired_mentorship_holds() from public, anon;
grant execute on function public.release_expired_mentorship_holds() to authenticated, service_role;

create or replace function public.admin_publish_mentorship_slot(
  p_mentor_id uuid,
  p_slot_date date,
  p_start_time time,
  p_duration_minutes integer,
  p_session_type text,
  p_title text,
  p_price_paise bigint,
  p_capacity integer default 1
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot_id uuid;
  v_session_id uuid;
  v_slug text;
  v_is_free boolean := coalesce(p_price_paise, 0) <= 0;
  v_category text;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_mentor_id is null or p_slot_date is null or p_start_time is null then
    raise exception 'Mentor, date, and start time are required';
  end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null then
    raise exception 'Slot title is required';
  end if;

  v_category := case p_session_type
    when 'career' then 'career'
    when 'research' then 'academic'
    when 'exam' then 'academic'
    else 'general'
  end;

  v_slug := 'slot-' || replace(gen_random_uuid()::text, '-', '');

  insert into public.mentorship_sessions (
    title, slug, short_description, full_description, category,
    guest_speaker_id, session_date, start_time, duration_minutes,
    registration_deadline, is_free, price_paise, max_seats, status, meeting_platform
  ) values (
    btrim(p_title),
    v_slug,
    btrim(p_title),
    btrim(p_title) || ' mentorship session published from availability slots.',
    v_category,
    p_mentor_id,
    p_slot_date,
    p_start_time,
    greatest(15, least(coalesce(p_duration_minutes, 45), 240)),
    ((p_slot_date + p_start_time) at time zone 'Asia/Kolkata'),
    v_is_free,
    greatest(coalesce(p_price_paise, 0), 0),
    greatest(1, least(coalesce(p_capacity, 1), 50)),
    'published',
    'Google Meet'
  )
  returning id into v_session_id;

  insert into public.mentorship_slots (
    mentor_id, session_id, slot_date, start_time, duration_minutes,
    session_type, title, price_paise, is_free, capacity, status
  ) values (
    p_mentor_id,
    v_session_id,
    p_slot_date,
    p_start_time,
    greatest(15, least(coalesce(p_duration_minutes, 45), 240)),
    coalesce(nullif(btrim(p_session_type), ''), 'one_to_one'),
    btrim(p_title),
    greatest(coalesce(p_price_paise, 0), 0),
    v_is_free,
    greatest(1, least(coalesce(p_capacity, 1), 50)),
    'published'
  )
  returning id into v_slot_id;

  return v_slot_id;
end
$$;

revoke all on function public.admin_publish_mentorship_slot(uuid, date, time, integer, text, text, bigint, integer) from public, anon;
grant execute on function public.admin_publish_mentorship_slot(uuid, date, time, integer, text, text, bigint, integer) to authenticated;

create or replace function public.hold_mentorship_slot(
  p_slot_id uuid,
  p_student_name text,
  p_student_email text,
  p_student_phone text default null,
  p_questions text default null,
  p_session_type text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_slot public.mentorship_slots%rowtype;
  v_taken integer;
  v_booking_id uuid;
  v_session_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required to book a mentorship session';
  end if;

  perform public.release_expired_mentorship_holds();

  select * into v_slot
  from public.mentorship_slots
  where id = p_slot_id
  for update;

  if not found or v_slot.status <> 'published' then
    raise exception 'This mentorship slot is not available';
  end if;

  if ((v_slot.slot_date + v_slot.start_time) at time zone 'Asia/Kolkata') <= now() then
    raise exception 'This mentorship slot has already started';
  end if;

  select count(*) into v_taken
  from public.mentorship_bookings
  where slot_id = p_slot_id
    and (
      booking_status in ('paid', 'confirmed')
      or (
        booking_status in ('pending_payment', 'payment_verification_pending')
        and (hold_expires_at is null or hold_expires_at > now())
      )
    )
    and student_id <> v_uid;

  if v_taken >= v_slot.capacity then
    raise exception 'This time slot is already booked or held';
  end if;

  v_session_id := v_slot.session_id;
  if v_session_id is null then
    raise exception 'This slot is missing its session record';
  end if;

  insert into public.mentorship_bookings (
    session_id, slot_id, student_id, student_name, student_email, student_phone,
    booking_status, payment_status, amount_paise, student_questions, session_type,
    hold_expires_at, payment_provider
  ) values (
    v_session_id,
    v_slot.id,
    v_uid,
    btrim(p_student_name),
    btrim(p_student_email),
    nullif(btrim(coalesce(p_student_phone, '')), ''),
    case when v_slot.is_free then 'confirmed' else 'pending_payment' end,
    case when v_slot.is_free then 'free' else 'pending' end,
    v_slot.price_paise,
    nullif(btrim(coalesce(p_questions, '')), ''),
    coalesce(nullif(btrim(coalesce(p_session_type, '')), ''), v_slot.session_type),
    case when v_slot.is_free then null else now() + interval '15 minutes' end,
    case when v_slot.is_free then 'free' else null end
  )
  on conflict (session_id, student_id) do update set
    slot_id = excluded.slot_id,
    student_name = excluded.student_name,
    student_email = excluded.student_email,
    student_phone = excluded.student_phone,
    student_questions = excluded.student_questions,
    session_type = excluded.session_type,
    booking_status = case
      when public.mentorship_bookings.booking_status in ('paid', 'confirmed') then public.mentorship_bookings.booking_status
      else excluded.booking_status
    end,
    payment_status = case
      when public.mentorship_bookings.payment_status in ('success', 'free') then public.mentorship_bookings.payment_status
      else excluded.payment_status
    end,
    hold_expires_at = case
      when public.mentorship_bookings.booking_status in ('paid', 'confirmed') then public.mentorship_bookings.hold_expires_at
      else excluded.hold_expires_at
    end,
    updated_at = now()
  returning id into v_booking_id;

  return v_booking_id;
end
$$;

revoke all on function public.hold_mentorship_slot(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.hold_mentorship_slot(uuid, text, text, text, text, text) to authenticated;

create or replace function public.release_mentorship_hold(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.mentorship_bookings
  set booking_status = 'failed',
      payment_status = 'failed',
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id
    and student_id = v_uid
    and booking_status in ('pending_payment', 'payment_verification_pending');

  return found;
end
$$;

revoke all on function public.release_mentorship_hold(uuid) from public, anon;
grant execute on function public.release_mentorship_hold(uuid) to authenticated;

create or replace function public.record_mentorship_cashfree_capture(
  p_booking_id uuid,
  p_cashfree_order_id text,
  p_cf_payment_id text,
  p_amount_paise bigint,
  p_method text default 'cashfree'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.mentorship_bookings%rowtype;
begin
  select * into v_booking
  from public.mentorship_bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'Mentorship booking not found';
  end if;

  if v_booking.payment_status = 'success' and v_booking.booking_status in ('paid', 'confirmed') then
    return false;
  end if;

  if v_booking.cashfree_order_id is distinct from btrim(p_cashfree_order_id) then
    raise exception 'Cashfree order reference mismatch';
  end if;

  if v_booking.amount_paise <> p_amount_paise then
    raise exception 'Captured payment amount mismatch';
  end if;

  update public.mentorship_bookings
  set booking_status = 'paid',
      payment_status = 'success',
      payment_reference = btrim(p_cf_payment_id),
      cf_payment_id = btrim(p_cf_payment_id),
      payment_method = left(coalesce(nullif(btrim(p_method), ''), 'cashfree'), 64),
      payment_provider = 'cashfree',
      paid_at = now(),
      hold_expires_at = null,
      meet_status = case when meet_status = 'ready' then meet_status else 'pending' end,
      updated_at = now()
  where id = p_booking_id;

  return true;
end
$$;

revoke all on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) to service_role;

do $$
declare
  v_name text;
begin
  if to_regclass('public.echo_wallet_transactions') is null then
    return;
  end if;
  for v_name in
    select conname
    from pg_constraint
    where conrelid = 'public.echo_wallet_transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%txn_type%'
  loop
    execute format('alter table public.echo_wallet_transactions drop constraint %I', v_name);
  end loop;
  alter table public.echo_wallet_transactions
    add constraint echo_wallet_transactions_txn_type_check
    check (txn_type in (
      'topup',
      'referral_bonus',
      'referral_welcome',
      'note_purchase',
      'note_earning',
      'mini_service_payment',
      'mentorship_payment',
      'admin_adjustment',
      'refund'
    ));
end $$;

create or replace function public.pay_mentorship_booking_with_wallet(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.mentorship_bookings%rowtype;
  v_balance bigint;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  perform public.release_expired_mentorship_holds();

  select * into v_booking
  from public.mentorship_bookings
  where id = p_booking_id
  for update;

  if not found or v_booking.student_id <> v_uid then
    raise exception 'Booking not found';
  end if;

  if v_booking.payment_status = 'success' and v_booking.booking_status in ('paid', 'confirmed') then
    return false;
  end if;

  if v_booking.booking_status not in ('pending_payment', 'payment_verification_pending') then
    raise exception 'This booking is not eligible for wallet payment';
  end if;

  if v_booking.hold_expires_at is not null and v_booking.hold_expires_at < now() then
    raise exception 'This booking hold has expired. Please choose the slot again.';
  end if;

  if v_booking.amount_paise < 100 then
    raise exception 'Invalid booking payment amount';
  end if;

  insert into public.echo_wallets(user_id) values (v_uid) on conflict (user_id) do nothing;
  select balance_paise into v_balance from public.echo_wallets where user_id = v_uid for update;
  if coalesce(v_balance, 0) < v_booking.amount_paise then
    raise exception 'Insufficient Echo Wallet balance. Please top up your wallet first.';
  end if;

  update public.echo_wallets
  set balance_paise = balance_paise - v_booking.amount_paise,
      total_debited_paise = total_debited_paise + v_booking.amount_paise,
      updated_at = now()
  where user_id = v_uid;

  insert into public.echo_wallet_transactions(
    user_id, direction, txn_type, amount_paise, status, description, reference_id, paid_at
  ) values (
    v_uid, 'debit', 'mentorship_payment', v_booking.amount_paise, 'success',
    'Mentorship session booking', v_booking.id::text, now()
  );

  update public.mentorship_bookings
  set booking_status = 'paid',
      payment_status = 'success',
      payment_method = 'echo_wallet',
      payment_provider = 'echo_wallet',
      payment_reference = 'WALLET_' || replace(v_booking.id::text, '-', ''),
      paid_at = now(),
      hold_expires_at = null,
      meet_status = 'pending',
      updated_at = now()
  where id = v_booking.id;

  return true;
end
$$;

revoke all on function public.pay_mentorship_booking_with_wallet(uuid) from public, anon;
grant execute on function public.pay_mentorship_booking_with_wallet(uuid) to authenticated;

create or replace function public.mark_mentorship_booking_meet(
  p_booking_id uuid,
  p_meet_url text,
  p_event_id text,
  p_meet_status text,
  p_meet_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.mentorship_bookings
  set google_meet_url = nullif(btrim(coalesce(p_meet_url, '')), ''),
      google_calendar_event_id = nullif(btrim(coalesce(p_event_id, '')), ''),
      meet_status = coalesce(nullif(btrim(p_meet_status), ''), 'failed'),
      meet_error = nullif(btrim(coalesce(p_meet_error, '')), ''),
      booking_status = case
        when booking_status in ('paid', 'confirmed') then 'confirmed'
        else booking_status
      end,
      updated_at = now()
  where id = p_booking_id
    and payment_status in ('success', 'free');

  update public.mentorship_sessions s
  set google_meet_url = coalesce(nullif(btrim(coalesce(p_meet_url, '')), ''), s.google_meet_url),
      google_calendar_event_id = coalesce(nullif(btrim(coalesce(p_event_id, '')), ''), s.google_calendar_event_id),
      google_meet_status = case
        when nullif(btrim(coalesce(p_meet_url, '')), '') is not null then 'ready'
        else coalesce(s.google_meet_status, 'unconfigured')
      end,
      updated_at = now()
  from public.mentorship_bookings b
  where b.id = p_booking_id
    and s.id = b.session_id
    and s.max_seats <= 1;

  return found;
end
$$;

revoke all on function public.mark_mentorship_booking_meet(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.mark_mentorship_booking_meet(uuid, text, text, text, text) to service_role;

create or replace function public.admin_set_mentorship_booking_meet(
  p_booking_id uuid,
  p_meet_url text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if nullif(btrim(coalesce(p_meet_url, '')), '') is null then
    raise exception 'A Google Meet URL is required';
  end if;

  update public.mentorship_bookings
  set google_meet_url = btrim(p_meet_url),
      meet_status = 'manual',
      meet_error = null,
      booking_status = case when payment_status in ('success', 'free') then 'confirmed' else booking_status end,
      updated_at = now()
  where id = p_booking_id;

  return found;
end
$$;

revoke all on function public.admin_set_mentorship_booking_meet(uuid, text) from public, anon;
grant execute on function public.admin_set_mentorship_booking_meet(uuid, text) to authenticated;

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
  v_meet text;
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

  if v_booking.student_id <> auth.uid() and not private.is_admin() then
    raise exception 'Unauthorized to access this meeting booking';
  end if;

  if v_booking.booking_status not in ('paid', 'confirmed') or v_booking.payment_status not in ('free', 'success') then
    raise exception 'Google Meet URL is locked until booking is confirmed and payment is server-verified';
  end if;

  select * into v_session
  from public.mentorship_sessions
  where id = v_booking.session_id;

  v_meet := coalesce(nullif(btrim(coalesce(v_booking.google_meet_url, '')), ''), nullif(btrim(coalesce(v_session.google_meet_url, '')), ''));
  if v_meet is null then
    raise exception 'Meeting URL is not yet published for this session';
  end if;

  return query
  select
    v_booking.id,
    v_session.id,
    coalesce(v_session.title, 'Mentorship Session'),
    v_meet,
    v_booking.booking_status,
    v_booking.payment_status;
end
$$;

revoke all on function public.get_student_meet_access(uuid) from public, anon;
grant execute on function public.get_student_meet_access(uuid) to authenticated;

create or replace function public.get_my_mentorship_booking(p_booking_id uuid)
returns table (
  booking_id uuid,
  session_id uuid,
  slot_id uuid,
  booking_status text,
  payment_status text,
  amount_paise bigint,
  student_questions text,
  session_type text,
  session_title text,
  session_date date,
  start_time time,
  duration_minutes integer,
  mentor_name text,
  google_meet_url text,
  meet_status text,
  hold_expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    b.id,
    b.session_id,
    b.slot_id,
    b.booking_status,
    b.payment_status,
    b.amount_paise,
    b.student_questions,
    b.session_type,
    s.title,
    s.session_date,
    s.start_time,
    s.duration_minutes,
    g.full_name,
    case
      when b.booking_status in ('paid', 'confirmed') and b.payment_status in ('free', 'success')
        then coalesce(nullif(btrim(coalesce(b.google_meet_url, '')), ''), nullif(btrim(coalesce(s.google_meet_url, '')), ''))
      else null
    end,
    b.meet_status,
    b.hold_expires_at
  from public.mentorship_bookings b
  join public.mentorship_sessions s on s.id = b.session_id
  left join public.guest_speakers g on g.id = s.guest_speaker_id
  where b.id = p_booking_id
    and (b.student_id = auth.uid() or private.is_admin());
end
$$;

revoke all on function public.get_my_mentorship_booking(uuid) from public, anon;
grant execute on function public.get_my_mentorship_booking(uuid) to authenticated;

grant execute on function public.attach_mentorship_cashfree_order(uuid, text, text) to service_role;
grant execute on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) to service_role;
grant execute on function public.mark_mentorship_booking_meet(uuid, text, text, text, text) to service_role;
grant execute on function public.release_expired_mentorship_holds() to service_role;

notify pgrst, 'reload schema';
