-- Append-only chronological events for Admin and order participants.
create table if not exists public.marketplace_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  event_details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists marketplace_order_events_order_created_idx
  on public.marketplace_order_events(order_id, created_at);
alter table public.marketplace_order_events enable row level security;
drop policy if exists marketplace_order_events_read_participants on public.marketplace_order_events;
create policy marketplace_order_events_read_participants on public.marketplace_order_events
  for select to authenticated
  using (
    private.is_admin()
    or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid()))
    or exists (select 1 from public.order_assignments a where a.order_id = order_id and a.writer_id = (select auth.uid()))
    or exists (select 1 from public.runner_tasks t where t.order_id = order_id and t.runner_id = (select auth.uid()))
  );

create or replace function public.log_marketplace_order_event()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_order_id uuid;
  v_actor_id uuid;
  v_type text;
  v_details jsonb;
begin
  v_order_id := coalesce(nullif(v_new->>'order_id','')::uuid, nullif(v_new->>'id','')::uuid,
                         nullif(v_old->>'order_id','')::uuid, nullif(v_old->>'id','')::uuid);
  if v_order_id is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  v_actor_id := coalesce(auth.uid(), nullif(coalesce(v_new->>'actor_id',v_old->>'actor_id'),'')::uuid);
  v_type := case tg_table_name
    when 'orders' then 'order.' || coalesce(v_new->>'status',v_old->>'status','updated')
    when 'payments' then 'payment.' || coalesce(v_new->>'status',v_old->>'status','updated')
    when 'order_offers' then 'writer_offer.' || coalesce(v_new->>'status',v_old->>'status','updated')
    when 'writer_quotes' then 'writer_quote.' || coalesce(v_new->>'status',v_old->>'status','updated')
    when 'runner_tasks' then 'runner_handover.' || coalesce(v_new->>'stage',v_old->>'stage','updated')
    when 'handover_events' then 'handover.verified'
    else tg_table_name || '.' || lower(tg_op)
  end;
  v_details := jsonb_strip_nulls(jsonb_build_object(
    'operation', lower(tg_op),
    'old_status', v_old->>'status',
    'new_status', v_new->>'status',
    'stage', coalesce(v_new->>'stage',v_old->>'stage'),
    'payment_type', v_new->>'payment_type',
    'amount_paise', v_new->>'amount_paise',
    'quote_paise', v_new->>'quote_paise',
    'expected_completion_hours', v_new->>'expected_completion_hours',
    'verification_method', v_new->>'verification_method'
  ));
  insert into public.marketplace_order_events(order_id,actor_id,event_type,event_details)
  values(v_order_id,v_actor_id,v_type,v_details);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$function$;

revoke all on function public.log_marketplace_order_event() from public,anon,authenticated;

drop trigger if exists marketplace_event_orders on public.orders;
create trigger marketplace_event_orders after insert or update of status on public.orders
for each row execute function public.log_marketplace_order_event();
drop trigger if exists marketplace_event_payments on public.payments;
create trigger marketplace_event_payments after insert or update of status on public.payments
for each row execute function public.log_marketplace_order_event();
drop trigger if exists marketplace_event_order_offers on public.order_offers;
create trigger marketplace_event_order_offers after insert or update of status on public.order_offers
for each row execute function public.log_marketplace_order_event();
drop trigger if exists marketplace_event_writer_quotes on public.writer_quotes;
create trigger marketplace_event_writer_quotes after insert or update of status on public.writer_quotes
for each row execute function public.log_marketplace_order_event();
drop trigger if exists marketplace_event_runner_tasks on public.runner_tasks;
create trigger marketplace_event_runner_tasks after insert or update of status on public.runner_tasks
for each row execute function public.log_marketplace_order_event();
drop trigger if exists marketplace_event_handovers on public.handover_events;
create trigger marketplace_event_handovers after insert on public.handover_events
for each row execute function public.log_marketplace_order_event();
