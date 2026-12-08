-- Finance Edge Functions perform server-side reads only after authentication
-- and role checks. Keep RLS enabled; these grants do not grant table access to
-- anon or authenticated clients.
grant select on public.payments to service_role;
grant select on public.payment_webhook_events to service_role;
grant select on public.settlement_records to service_role;
