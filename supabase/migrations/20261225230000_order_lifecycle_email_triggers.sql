-- Real-time server-side Brevo transactional email triggers for ECHO SCRIBE order lifecycle.
-- Uses pg_net + Supabase Vault secrets (`echo_supabase_url`, `echo_order_email_secret`
-- or fallback `echo_push_dispatch_secret`). Never rolls back orders or handovers if unconfigured.

create extension if not exists pg_net with schema extensions;

create or replace function private.invoke_order_lifecycle_email(
  p_order_id uuid,
  p_event text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supabase_url text;
  v_secret text;
begin
  if p_order_id is null or nullif(btrim(coalesce(p_event, '')), '') is null then
    return;
  end if;

  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  select decrypted_secret into v_supabase_url
  from vault.decrypted_secrets
  where name = 'echo_supabase_url'
  limit 1;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name in ('echo_order_email_secret', 'echo_push_dispatch_secret')
  order by case when name = 'echo_order_email_secret' then 0 else 1 end
  limit 1;

  if nullif(btrim(coalesce(v_supabase_url, '')), '') is null
     or nullif(btrim(coalesce(v_secret, '')), '') is null then
    return;
  end if;

  perform net.http_post(
    url := rtrim(btrim(v_supabase_url), '/') || '/functions/v1/order-lifecycle-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-echo-internal-secret', btrim(v_secret)
    ),
    body := jsonb_build_object(
      'order_id', p_order_id::text,
      'event', btrim(p_event),
      'source', 'pg_trigger'
    ),
    timeout_milliseconds := 5000
  );
exception when others then
  -- Asynchronous email dispatch failure must never block or roll back transactions.
  return;
end
$$;
revoke all on function private.invoke_order_lifecycle_email(uuid, text) from public, anon, authenticated;

-- 1. Orders table: submitted, quote ready/confirmed, writing started, ready for collection, cancellation
create or replace function private.trg_order_email_on_orders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
begin
  if tg_op = 'INSERT' then
    perform private.invoke_order_lifecycle_email(new.id, 'order_submitted');
    return null;
  end if;

  if tg_op = 'UPDATE' and old.status is distinct from new.status then
    v_event := case new.status::text
      when 'quoted' then 'quote_ready'
      when 'quote_confirmed' then 'quote_confirmed'
      when 'in_progress' then 'writer_in_progress'
      when 'ready_for_collection' then 'ready_for_collection'
      when 'cancellation_requested' then 'cancellation_requested'
      else null
    end;

    if v_event is not null then
      perform private.invoke_order_lifecycle_email(new.id, v_event);
    end if;
  end if;

  return null;
exception when others then
  return null;
end
$$;
revoke all on function private.trg_order_email_on_orders() from public, anon, authenticated;

drop trigger if exists order_lifecycle_email_on_orders on public.orders;
create trigger order_lifecycle_email_on_orders
  after insert or update of status on public.orders
  for each row execute function private.trg_order_email_on_orders();

-- 2. Order assignments: writer assigned
create or replace function private.trg_order_email_on_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.invoke_order_lifecycle_email(new.order_id, 'writer_assigned');
  return null;
exception when others then
  return null;
end
$$;
revoke all on function private.trg_order_email_on_assignment() from public, anon, authenticated;

drop trigger if exists order_lifecycle_email_on_assignment on public.order_assignments;
create trigger order_lifecycle_email_on_assignment
  after insert on public.order_assignments
  for each row execute function private.trg_order_email_on_assignment();

-- 3. Runner tasks: runner assigned for Stage 1 pickup
create or replace function private.trg_order_email_on_runner_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.runner_id is not null and new.stage::text = 'customer_to_runner' and new.status::text <> 'cancelled' then
    perform private.invoke_order_lifecycle_email(new.order_id, 'runner_assigned');
  end if;
  return null;
exception when others then
  return null;
end
$$;
revoke all on function private.trg_order_email_on_runner_task() from public, anon, authenticated;

drop trigger if exists order_lifecycle_email_on_runner_task on public.runner_tasks;
create trigger order_lifecycle_email_on_runner_task
  after insert on public.runner_tasks
  for each row execute function private.trg_order_email_on_runner_task();

-- 4. Handover events: all 4 verified campus handovers (pickup, drop to writer, return pickup, delivered)
create or replace function private.trg_order_email_on_handover()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
begin
  v_event := case new.stage::text
    when 'customer_to_runner' then 'handover_customer_to_runner'
    when 'runner_to_writer' then 'handover_runner_to_writer'
    when 'writer_to_runner' then 'handover_writer_to_runner'
    when 'runner_to_customer' then 'handover_runner_to_customer'
    else null
  end;

  if v_event is not null then
    perform private.invoke_order_lifecycle_email(new.order_id, v_event);
  end if;
  return null;
exception when others then
  return null;
end
$$;
revoke all on function private.trg_order_email_on_handover() from public, anon, authenticated;

drop trigger if exists order_lifecycle_email_on_handover on public.handover_events;
create trigger order_lifecycle_email_on_handover
  after insert on public.handover_events
  for each row execute function private.trg_order_email_on_handover();
