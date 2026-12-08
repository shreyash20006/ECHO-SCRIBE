-- Snapshot commercial terms on each newly quoted order and calculate earnings
-- from verified completion. Existing quoted order totals are preserved.

create table if not exists public.marketplace_finance_settings (
  id boolean primary key default true check (id),
  platform_commission_bps integer not null default 1500 check (platform_commission_bps between 0 and 9999),
  runner_fee_paise bigint not null default 2000 check (runner_fee_paise >= 0),
  advance_percent smallint not null default 30 check (advance_percent between 1 and 99),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.marketplace_finance_settings(id) values(true) on conflict(id) do nothing;
alter table public.marketplace_finance_settings enable row level security;
drop policy if exists marketplace_finance_settings_admin_only on public.marketplace_finance_settings;
create policy marketplace_finance_settings_admin_only on public.marketplace_finance_settings
  for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select,insert,update on public.marketplace_finance_settings to authenticated;
revoke delete on public.marketplace_finance_settings from authenticated;

alter table public.orders
  add column if not exists service_subtotal_paise bigint,
  add column if not exists platform_commission_paise bigint,
  add column if not exists platform_commission_bps integer,
  add column if not exists runner_fee_paise bigint,
  add column if not exists writer_earning_paise bigint,
  add column if not exists advance_percent smallint,
  add column if not exists commercial_terms_snapshot jsonb;

-- Legacy quotes already represented the entire agreed total. Preserve them
-- without adding a runner fee retroactively.
update public.orders set
  service_subtotal_paise=coalesce(service_subtotal_paise,total_amount_paise,round(final_quote*100)::bigint),
  platform_commission_paise=coalesce(platform_commission_paise,0),
  platform_commission_bps=coalesce(platform_commission_bps,0),
  runner_fee_paise=coalesce(runner_fee_paise,0),
  writer_earning_paise=coalesce(writer_earning_paise,total_amount_paise,round(final_quote*100)::bigint),
  advance_percent=coalesce(advance_percent,30)
where total_amount_paise is not null or final_quote is not null;

create or replace function public.admin_quote_order(p_order_id uuid,p_quote numeric)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_settings public.marketplace_finance_settings%rowtype;
  v_subtotal bigint;
  v_commission bigint;
  v_runner bigint;
  v_writer bigint;
  v_total bigint;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_quote<=0 or p_quote>1000000 then raise exception 'Enter a valid service quote'; end if;
  select * into v_settings from public.marketplace_finance_settings where id=true;
  if not found then raise exception 'Marketplace finance settings are missing'; end if;
  v_subtotal:=round(p_quote*100)::bigint;
  v_commission:=(v_subtotal*v_settings.platform_commission_bps+5000)/10000;
  v_writer:=v_subtotal-v_commission;
  if v_writer<=0 then raise exception 'Service subtotal is too small for the configured commission'; end if;
  v_runner:=v_settings.runner_fee_paise;
  v_total:=v_subtotal+v_runner;
  update public.orders set estimated_quote=p_quote,final_quote=p_quote,
    service_subtotal_paise=v_subtotal,platform_commission_paise=v_commission,
    platform_commission_bps=v_settings.platform_commission_bps,
    runner_fee_paise=v_runner,writer_earning_paise=v_writer,
    advance_percent=v_settings.advance_percent,
    total_amount_paise=v_total,
    commercial_terms_snapshot=jsonb_build_object(
      'version',1,'currency','INR','service_subtotal_paise',v_subtotal,
      'platform_commission_bps',v_settings.platform_commission_bps,
      'platform_commission_paise',v_commission,'writer_earning_paise',v_writer,
      'runner_fee_paise',v_runner,'advance_percent',v_settings.advance_percent,
      'captured_at',now()
    ),financially_cleared_at=null,status='quoted',updated_at=now()
  where id=p_order_id and status in ('submitted','quoted');
  if not found then raise exception 'Order cannot be quoted in its current state'; end if;
end $$;
revoke all on function public.admin_quote_order(uuid,numeric) from public,anon;
grant execute on function public.admin_quote_order(uuid,numeric) to authenticated;

drop function if exists public.writer_offer_summaries();
create or replace function public.writer_offer_summaries()
returns table(offer_id uuid,order_id uuid,expires_at timestamptz,page_count integer,deadline_at timestamptz,course_name text,term_name text,subject_name text,service_subtotal_paise bigint,platform_commission_paise bigint,writer_earning_paise bigint,runner_fee_paise bigint,total_amount_paise bigint)
language sql stable security definer set search_path='' as $$
 select f.id,o.id,f.expires_at,o.page_count,o.deadline_at,c.name,t.name,coalesce(s.name,o.subject_text),
   o.service_subtotal_paise,o.platform_commission_paise,o.writer_earning_paise,o.runner_fee_paise,o.total_amount_paise
 from public.order_offers f join public.orders o on o.id=f.order_id
 join public.courses c on c.id=o.course_id join public.terms t on t.id=o.term_id left join public.subjects s on s.id=o.subject_id
 where f.writer_id=auth.uid() and f.status='offered' and f.expires_at>now()
 and exists(select 1 from private.user_roles r where r.user_id=auth.uid() and r.role='writer')
 and exists(select 1 from public.writer_applications a where a.user_id=auth.uid() and a.status='approved');
$$;
revoke all on function public.writer_offer_summaries() from public,anon;
grant execute on function public.writer_offer_summaries() to authenticated;

create or replace function public.create_razorpay_payment_attempt(p_customer_id uuid,p_order_id uuid,p_payment_type text,p_idempotency_key text)
returns table(id uuid,amount_paise bigint,currency text,payment_type text,razorpay_order_id text,status text,receipt text)
language plpgsql security definer set search_path='' as $$
declare v_order public.orders%rowtype; v_payment public.payments%rowtype; v_total bigint; v_paid bigint; v_amount bigint; v_receipt text;
begin
  if auth.role()<>'service_role' then raise exception 'Server authorization required'; end if;
  if p_payment_type not in ('advance','full','balance','cod_advance') or length(coalesce(p_idempotency_key,'')) not between 12 and 128 then raise exception 'Invalid payment request'; end if;
  select * into v_order from public.orders where orders.id=p_order_id and customer_id=p_customer_id for update;
  if not found or v_order.quote_confirmed_at is null or v_order.total_amount_paise is null then raise exception 'A confirmed final quote is required before payment'; end if;
  if v_order.status not in ('quote_confirmed','matching','assigned','in_progress','ready_for_collection','out_for_delivery') then raise exception 'Order is not eligible for payment'; end if;
  v_total:=v_order.total_amount_paise;
  select coalesce(sum(amount_paise),0)::bigint into v_paid from public.payments where order_id=p_order_id and status='captured';
  if p_payment_type in ('advance','cod_advance') then
    if v_paid>0 or exists(select 1 from public.payments where order_id=p_order_id and status in ('created','pending','authorized')) then raise exception 'An advance or payment attempt already exists'; end if;
    if p_payment_type='cod_advance' and not (v_order.cod_approved and v_order.payment_mode='cod') then raise exception 'Cash on delivery has not been approved'; end if;
    if p_payment_type='advance' and v_order.payment_mode='cod' then raise exception 'Choose the approved COD advance option'; end if;
    v_amount:=(v_total*coalesce(v_order.advance_percent,30)+50)/100;
  elsif p_payment_type='balance' then
    if v_order.status not in ('ready_for_collection','out_for_delivery') then raise exception 'Remaining payment is available at final handover'; end if;
    if v_paid<=0 then raise exception 'No captured advance payment exists'; end if;
    v_amount:=greatest(v_total-v_paid,0);
  else
    if v_order.payment_mode='cod' and not v_order.cod_approved then raise exception 'Cash on delivery has not been approved'; end if;
    v_amount:=greatest(v_total-v_paid,0);
  end if;
  if v_amount<=0 then raise exception 'This order has no online balance due'; end if;
  select * into v_payment from public.payments where idempotency_key=p_idempotency_key;
  if found then
    if v_payment.order_id<>p_order_id or v_payment.customer_id<>p_customer_id or v_payment.payment_type<>p_payment_type then raise exception 'Idempotency key was already used for another payment'; end if;
    return query select v_payment.id,v_payment.amount_paise,v_payment.currency,v_payment.payment_type,v_payment.razorpay_order_id,v_payment.status,v_payment.receipt; return;
  end if;
  if exists(select 1 from public.payments where order_id=p_order_id and status in ('created','pending','authorized')) then raise exception 'A payment attempt is already in progress'; end if;
  v_receipt:='echo_'||replace(gen_random_uuid()::text,'-','');
  insert into public.payments(order_id,customer_id,payment_type,amount_paise,idempotency_key,receipt)
    values(p_order_id,p_customer_id,p_payment_type,v_amount,p_idempotency_key,v_receipt) returning * into v_payment;
  return query select v_payment.id,v_payment.amount_paise,v_payment.currency,v_payment.payment_type,v_payment.razorpay_order_id,v_payment.status,v_payment.receipt;
end $$;
revoke all on function public.create_razorpay_payment_attempt(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_razorpay_payment_attempt(uuid,uuid,text,text) to service_role;

create or replace function public.record_automatic_order_earnings(p_order_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_order public.orders%rowtype;
  v_writer uuid;
  v_runner uuid;
  v_actor uuid;
begin
  select * into v_order from public.orders where id=p_order_id for update;
  if not found or v_order.status<>'completed' or v_order.financially_cleared_at is null then
    raise exception 'Earnings require a completed, fully paid order';
  end if;
  if (select count(distinct h.stage) from public.handover_events h where h.order_id=p_order_id)<>4 then
    raise exception 'All four verified handovers are required';
  end if;
  select writer_id into v_writer from public.order_assignments where order_id=p_order_id;
  select runner_id into v_runner from public.runner_tasks where order_id=p_order_id and stage='runner_to_customer' and status='completed';
  if v_writer is null or v_runner is null then raise exception 'Assigned writer and completing runner are required'; end if;
  if v_order.service_subtotal_paise is null or v_order.platform_commission_paise is null or v_order.writer_earning_paise is null or v_order.runner_fee_paise is null then
    raise exception 'Commercial terms must be set on the order before earnings are created';
  end if;
  select coalesce(auth.uid(),v_order.customer_id) into v_actor;
  insert into public.worker_earnings(worker_id,worker_role,order_id,gross_amount,adjustments,status,created_by)
    values(v_writer,'writer',p_order_id,v_order.writer_earning_paise::numeric/100,0,'pending',v_actor)
    on conflict(worker_id,worker_role,order_id) do nothing;
  if v_order.runner_fee_paise>0 then
    insert into public.worker_earnings(worker_id,worker_role,order_id,gross_amount,adjustments,status,created_by)
      values(v_runner,'runner',p_order_id,v_order.runner_fee_paise::numeric/100,0,'pending',v_actor)
      on conflict(worker_id,worker_role,order_id) do nothing;
  end if;
  if v_order.platform_commission_paise>0 then
    insert into public.financial_ledger(account_user_id,account_type,order_id,entry_type,direction,amount_paise,reference_key,description,source,actor_id)
      values(null,'platform',p_order_id,'platform_commission','credit',v_order.platform_commission_paise,'platform-commission:'||p_order_id,'Platform commission on eligible service subtotal','system',v_actor)
      on conflict(reference_key) do nothing;
  end if;
  insert into public.financial_ledger(account_user_id,account_type,order_id,entry_type,direction,amount_paise,reference_key,description,source,actor_id)
    values(v_writer,'writer',p_order_id,'worker_allocation','credit',v_order.writer_earning_paise,'writer-allocation:'||p_order_id,'Writer share after platform commission','system',v_actor)
    on conflict(reference_key) do nothing;
  if v_order.runner_fee_paise>0 then
    insert into public.financial_ledger(account_user_id,account_type,order_id,entry_type,direction,amount_paise,reference_key,description,source,actor_id)
      values(v_runner,'runner',p_order_id,'worker_allocation','credit',v_order.runner_fee_paise,'runner-allocation:'||p_order_id,'Fixed runner allocation for completed order','system',v_actor)
      on conflict(reference_key) do nothing;
  end if;
  insert into public.financial_audit_logs(actor_id,action,entity_type,entity_id,details)
    values(v_actor,'order_earnings_created','order',p_order_id::text,jsonb_build_object('service_subtotal_paise',v_order.service_subtotal_paise,'commission_paise',v_order.platform_commission_paise,'writer_earning_paise',v_order.writer_earning_paise,'runner_fee_paise',v_order.runner_fee_paise));
end $$;
revoke all on function public.record_automatic_order_earnings(uuid) from public,anon,authenticated;
grant execute on function public.record_automatic_order_earnings(uuid) to service_role;

create or replace function private.create_order_earnings_after_completion()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='completed' and old.status is distinct from new.status and new.financially_cleared_at is not null then
    perform public.record_automatic_order_earnings(new.id);
  end if;
  return new;
end $$;
drop trigger if exists orders_create_automatic_earnings on public.orders;
create trigger orders_create_automatic_earnings after update of status on public.orders
  for each row execute function private.create_order_earnings_after_completion();

-- Remove the legacy arbitrary amount RPC: earnings now follow the order snapshot.
revoke all on function public.admin_record_worker_earning(uuid,text,uuid,numeric,numeric,boolean,text) from public,anon,authenticated;

