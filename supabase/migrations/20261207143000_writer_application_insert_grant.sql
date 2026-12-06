-- Allow signed-in users to submit their own pending writer application.
-- RLS still validates auth.uid() and the pending verification status.
grant insert on table public.writer_applications to authenticated;
