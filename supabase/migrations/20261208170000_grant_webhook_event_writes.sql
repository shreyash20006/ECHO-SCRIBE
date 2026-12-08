-- Verified Razorpay webhooks are persisted and marked by the server function.
-- Keep RLS enabled and restrict writes to the server-side service_role only.
grant insert, update on public.payment_webhook_events to service_role;
