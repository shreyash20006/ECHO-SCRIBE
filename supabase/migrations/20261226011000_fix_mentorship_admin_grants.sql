-- Fix missing DML grants on mentorship tables so Admin accounts (verified by RLS private.is_admin())
-- can create/edit guest speakers, sessions, policies, and manage booking attendance/waitlists.
-- Non-admin users remain strictly blocked by existing Row Level Security policies.

grant insert, update, delete on public.guest_speakers to authenticated;
grant insert, update, delete on public.mentorship_sessions to authenticated;
grant insert, update, delete on public.mentorship_policies to authenticated;
grant update, delete on public.mentorship_bookings to authenticated;
grant update, delete on public.mentorship_waitlists to authenticated;
