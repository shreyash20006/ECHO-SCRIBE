-- Cashfree Checkout integration for ECHO SCRIBE Guest Mentorship bookings.
-- Keeps mentorship payments isolated from manual orders while reusing the same Cashfree secrets.
-- Payment confirmation is strictly server-side (service_role only after verifying with Cashfree API).

alter table public.mentorship_bookings
  add column if not exists cashfree_order_id text,
  add column if not exists cashfree_payment_session_id text,
  add column if not exists cf_payment_id text,
  add column if not exists payment_method text,
  add column if not exists paid_at timestamptz;

create unique index if not exists idx_mentorship_bookings_cashfree_order_id
  on public.mentorship_bookings(cashfree_order_id)
  where cashfree_order_id is not null;

create or replace function public.attach_mentorship_cashfree_order(
  p_booking_id uuid,
  p_cashfree_order_id text,
  p_payment_session_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_booking_id is null
     or nullif(btrim(coalesce(p_cashfree_order_id, '')), '') is null
     or nullif(btrim(coalesce(p_payment_session_id, '')), '') is null then
    raise exception 'Invalid Cashfree order metadata';
  end if;

  update public.mentorship_bookings
  set cashfree_order_id = btrim(p_cashfree_order_id),
      cashfree_payment_session_id = btrim(p_payment_session_id),
      updated_at = now()
  where id = p_booking_id
    and booking_status in ('pending_payment', 'payment_verification_pending');

  return found;
end
$$;
revoke all on function public.attach_mentorship_cashfree_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.attach_mentorship_cashfree_order(uuid, text, text) to service_role;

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

  if v_booking.booking_status = 'confirmed' and v_booking.payment_status = 'success' then
    return false;
  end if;

  if v_booking.cashfree_order_id is distinct from btrim(p_cashfree_order_id) then
    raise exception 'Cashfree order reference mismatch';
  end if;

  if v_booking.amount_paise <> p_amount_paise then
    raise exception 'Captured payment amount mismatch';
  end if;

  update public.mentorship_bookings
  set booking_status = 'confirmed',
      payment_status = 'success',
      payment_reference = btrim(p_cf_payment_id),
      cf_payment_id = btrim(p_cf_payment_id),
      payment_method = left(coalesce(nullif(btrim(p_method), ''), 'cashfree'), 64),
      paid_at = now(),
      updated_at = now()
  where id = p_booking_id;

  return true;
end
$$;
revoke all on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) to service_role;
