-- Realtime notifications are still restricted by the owner/admin RLS policy.
grant select on public.marketplace_notifications to authenticated;
alter publication supabase_realtime add table public.marketplace_notifications;
