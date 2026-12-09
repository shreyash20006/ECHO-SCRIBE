-- Google Play Store compliance: in-app authenticated account deletion request workflow.
-- Preserves existing financial, order, and audit records while safely deactivating account access
-- once no active orders or pending payouts remain.

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  reason text,
  status text not null default 'requested' check (status in ('requested', 'completed', 'cancelled')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (user_id)
);

alter table public.account_deletion_requests enable row level security;

drop policy if exists "account_deletion_read_own_admin" on public.account_deletion_requests;
create policy "account_deletion_read_own_admin"
  on public.account_deletion_requests
  for select
  to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

revoke insert, update, delete on public.account_deletion_requests from anon, authenticated;
grant select on public.account_deletion_requests to authenticated;

create or replace function public.request_account_deletion(p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req_id uuid;
  v_active_orders integer := 0;
  v_active_tasks integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select count(*) into v_active_orders
  from public.orders o
  left join public.order_assignments a on a.order_id = o.id
  where (o.customer_id = v_uid or a.writer_id = v_uid)
    and o.status not in ('completed', 'cancelled', 'expired');

  if v_active_orders > 0 then
    raise exception 'Complete or cancel active orders before requesting account deletion';
  end if;

  select count(*) into v_active_tasks
  from public.runner_tasks t
  where t.runner_id = v_uid
    and t.status not in ('completed', 'cancelled');

  if v_active_tasks > 0 then
    raise exception 'Complete active runner tasks before requesting account deletion';
  end if;

  update public.delivery_partner_applications
  set is_available = false,
      operational_status = case when operational_status = 'active' then 'inactive' else operational_status end,
      updated_at = now()
  where user_id = v_uid;

  update public.writer_applications
  set availability = 'unavailable',
      updated_at = now()
  where user_id = v_uid;

  insert into public.account_deletion_requests(user_id, reason, status, requested_at)
  values (v_uid, nullif(btrim(coalesce(p_reason, '')), ''), 'requested', now())
  on conflict (user_id) do update
    set reason = coalesce(excluded.reason, public.account_deletion_requests.reason),
        status = 'requested',
        requested_at = now()
  returning id into v_req_id;

  insert into public.financial_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (v_uid, 'account_deletion_requested', 'user', v_uid::text, jsonb_build_object('reason', nullif(btrim(coalesce(p_reason, '')), '')));

  return v_req_id;
end
$$;

grant execute on function public.request_account_deletion(text) to authenticated;
