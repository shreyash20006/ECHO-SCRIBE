-- Grant only SELECT; row access remains constrained by the participant/admin RLS policy.
grant select on public.marketplace_order_events to authenticated;
