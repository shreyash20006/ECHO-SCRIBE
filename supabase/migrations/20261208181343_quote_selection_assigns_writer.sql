-- Selecting a writer quote is the customer's confirmation of that writer and quote.
-- The order is assigned immediately, then normal verified payment gates apply.
create or replace function public.customer_select_writer_quote(p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_quote public.writer_quotes%rowtype;
  v_settings public.marketplace_finance_settings%rowtype;
  v_subtotal bigint;
  v_commission bigint;
  v_runner bigint;
  v_writer bigint;
  v_total bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select o.* into v_order
  from public.orders o join public.writer_quotes q on q.order_id = o.id
  where q.id = p_quote_id and o.customer_id = auth.uid()
  for update of o;
  if not found or v_order.status <> 'submitted' then raise exception 'This order can no longer select a writer'; end if;

  select q.* into v_quote from public.writer_quotes q
  where q.id = p_quote_id and q.order_id = v_order.id and q.status = 'pending' and q.expires_at > now()
  for update;
  if not found then raise exception 'This writer quote has expired or was already used'; end if;

  select * into v_settings from public.marketplace_finance_settings where id = true;
  if not found then raise exception 'Marketplace finance settings are missing'; end if;
  v_subtotal := v_quote.quote_paise;
  v_commission := (v_subtotal * v_settings.platform_commission_bps + 5000) / 10000;
  v_writer := v_subtotal - v_commission;
  if v_writer <= 0 then raise exception 'Quote is too small for the configured commission'; end if;
  v_runner := v_settings.runner_fee_paise;
  v_total := v_subtotal + v_runner;

  insert into public.order_assignments(order_id, customer_id, writer_id)
  values (v_order.id, v_order.customer_id, v_quote.writer_id);
  update public.writer_quotes set status = 'selected', updated_at = now() where id = v_quote.id;
  update public.writer_quotes set status = 'rejected', updated_at = now()
    where order_id = v_order.id and id <> v_quote.id and status = 'pending';
  update public.orders set
    estimated_quote = v_subtotal::numeric / 100,
    final_quote = v_subtotal::numeric / 100,
    quote_confirmed_at = now(),
    service_subtotal_paise = v_subtotal,
    platform_commission_paise = v_commission,
    platform_commission_bps = v_settings.platform_commission_bps,
    runner_fee_paise = v_runner,
    writer_earning_paise = v_writer,
    advance_percent = v_settings.advance_percent,
    total_amount_paise = v_total,
    commercial_terms_snapshot = jsonb_build_object(
      'version', 1, 'currency', 'INR', 'service_subtotal_paise', v_subtotal,
      'platform_commission_bps', v_settings.platform_commission_bps,
      'platform_commission_paise', v_commission, 'writer_earning_paise', v_writer,
      'runner_fee_paise', v_runner, 'advance_percent', v_settings.advance_percent,
      'writer_quote_id', v_quote.id, 'captured_at', now()
    ),
    financially_cleared_at = null,
    status = 'assigned',
    updated_at = now()
  where id = v_order.id;
  return v_order.id;
end
$function$;
