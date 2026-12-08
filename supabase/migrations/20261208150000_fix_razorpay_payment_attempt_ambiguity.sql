create or replace function public.create_razorpay_payment_attempt(p_customer_id uuid,p_order_id uuid,p_payment_type text,p_idempotency_key text)
returns table(id uuid,amount_paise bigint,currency text,payment_type text,razorpay_order_id text,status text,receipt text)
language plpgsql security definer set search_path='' as $$
declare v_order public.orders%rowtype; v_payment public.payments%rowtype; v_total bigint; v_paid bigint; v_amount bigint; v_receipt text;
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  if p_payment_type not in ('advance','full','balance','cod_advance') or length(coalesce(p_idempotency_key,'')) not between 12 and 128 then raise exception 'Invalid payment request'; end if;
  select o.* into v_order from public.orders as o where o.id=p_order_id and o.customer_id=p_customer_id for update;
  if not found or v_order.quote_confirmed_at is null or v_order.total_amount_paise is null then raise exception 'A confirmed final quote is required before payment'; end if;
  if v_order.status not in ('quote_confirmed','matching','assigned','in_progress','ready_for_collection','out_for_delivery') then raise exception 'Order is not eligible for payment'; end if;
  v_total:=v_order.total_amount_paise;
  select coalesce(sum(p.amount_paise),0)::bigint into v_paid from public.payments as p where p.order_id=p_order_id and p.status='captured';
  if p_payment_type in ('advance','cod_advance') then
    if v_paid>0 or exists(select 1 from public.payments as p where p.order_id=p_order_id and p.status in ('created','pending','authorized')) then raise exception 'An advance or payment attempt already exists'; end if;
    if p_payment_type='cod_advance' and not (v_order.cod_approved and v_order.payment_mode='cod') then raise exception 'Cash on delivery has not been approved'; end if;
    if p_payment_type='advance' and v_order.payment_mode='cod' then raise exception 'Choose the approved COD advance option'; end if;
    v_amount:=(v_total*30+50)/100;
  elsif p_payment_type='balance' then
    if v_order.status not in ('ready_for_collection','out_for_delivery') then raise exception 'Remaining payment is available at final handover'; end if;
    if v_paid<=0 then raise exception 'No captured advance payment exists'; end if;
    v_amount:=greatest(v_total-v_paid,0);
  else
    if v_order.payment_mode='cod' and not v_order.cod_approved then raise exception 'Cash on delivery has not been approved'; end if;
    v_amount:=greatest(v_total-v_paid,0);
  end if;
  if v_amount<=0 then raise exception 'This order has no online balance due'; end if;
  select p.* into v_payment from public.payments as p where p.idempotency_key=p_idempotency_key;
  if found then
    if v_payment.order_id<>p_order_id or v_payment.customer_id<>p_customer_id or v_payment.payment_type<>p_payment_type then raise exception 'Idempotency key was already used for another payment'; end if;
    return query select v_payment.id,v_payment.amount_paise,v_payment.currency,v_payment.payment_type,v_payment.razorpay_order_id,v_payment.status,v_payment.receipt; return;
  end if;
  if exists(select 1 from public.payments as p where p.order_id=p_order_id and p.status in ('created','pending','authorized')) then raise exception 'A payment attempt is already in progress'; end if;
  v_receipt:='echo_'||replace(gen_random_uuid()::text,'-','');
  insert into public.payments(order_id,customer_id,payment_type,amount_paise,idempotency_key,receipt)
    values(p_order_id,p_customer_id,p_payment_type,v_amount,p_idempotency_key,v_receipt) returning * into v_payment;
  return query select v_payment.id,v_payment.amount_paise,v_payment.currency,v_payment.payment_type,v_payment.razorpay_order_id,v_payment.status,v_payment.receipt;
end $$;
revoke all on function public.create_razorpay_payment_attempt(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_razorpay_payment_attempt(uuid,uuid,text,text) to service_role;
