-- Grant service_role table privileges on all mentorship tables so Edge Functions
-- (mentorship-cashfree, etc.) can read/update bookings cleanly without SQLSTATE 42501.

grant select, insert, update, delete on public.mentorship_bookings to service_role;
grant select, insert, update, delete on public.mentorship_sessions to service_role;
grant select, insert, update, delete on public.guest_speakers to service_role;
grant select, insert, update, delete on public.mentorship_policies to service_role;
grant select, insert, update, delete on public.mentorship_waitlists to service_role;
grant select, insert, update, delete on public.mentorship_feedback to service_role;
grant execute on function public.attach_mentorship_cashfree_order(uuid, text, text) to service_role;
grant execute on function public.record_mentorship_cashfree_capture(uuid, text, text, bigint, text) to service_role;
