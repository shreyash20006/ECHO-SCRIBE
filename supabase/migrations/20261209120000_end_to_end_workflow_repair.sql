-- Comprehensive end-to-end marketplace workflow repair:
-- 1. Runner application states, duplicate guard, document storage, and resubmission
-- 2. Admin runner/writer review, operational status, and runner reassignment hardening
-- 3. Automatic two-phase Runner task generation (first_pickup & return_pickup) + split/full earnings
-- 4. Order lifecycle state machine & controlled cancellation/dispute transitions
-- 5. Cross-portal RLS, Admin read RPCs (students, OTP events, audit logs), notifications, and Realtime

-- ============================================================================
-- 1. RUNNER APPLICATIONS, DOCUMENTS, AND STATE MACHINE
-- ============================================================================

alter table public.delivery_partner_applications
  add column if not exists document_path text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.delivery_partner_applications
  drop constraint if exists delivery_partner_applications_status_check;
alter table public.delivery_partner_applications
  add constraint delivery_partner_applications_status_check
  check (status in ('draft','submitted','pending_verification','pending_review','changes_requested','approved','rejected'));

alter table public.delivery_partner_applications
  drop constraint if exists delivery_partner_applications_operational_status_check;
do $$
declare v_con text;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.delivery_partner_applications'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%operational_status%'
  loop
    execute format('alter table public.delivery_partner_applications drop constraint if exists %I', v_con);
  end loop;
end $$;
alter table public.delivery_partner_applications
  add constraint delivery_partner_applications_operational_status_check
  check (operational_status in ('pending','active','inactive','suspended'));

update public.delivery_partner_applications
set operational_status = case
      when status = 'approved' and operational_status in ('pending','inactive') then 'active'
      when status <> 'approved' and operational_status = 'active' then 'pending'
      else operational_status
    end,
    is_available = case
      when status = 'approved' and operational_status = 'active' then true
      else false
    end;

-- Private storage bucket for runner verification documents (optional or required uploads)
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('runner-documents', 'runner-documents', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists runner_document_upload_own on storage.objects;
create policy runner_document_upload_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'runner-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists runner_document_read_participants on storage.objects;
create policy runner_document_read_participants on storage.objects
  for select to authenticated
  using (bucket_id = 'runner-documents' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_admin()));

drop policy if exists runner_document_update_own on storage.objects;
create policy runner_document_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'runner-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'runner-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists runner_document_delete_own on storage.objects;
create policy runner_document_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'runner-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Prevent duplicate active/pending applications at the database level
create or replace function private.prevent_duplicate_runner_application()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if exists (
    select 1 from public.delivery_partner_applications a
    where a.user_id = new.user_id
      and a.status in ('draft','submitted','pending_verification','pending_review','changes_requested','approved')
  ) then
    raise exception 'An active or pending Runner application already exists for this account';
  end if;
  if new.status <> 'approved' then
    new.operational_status := coalesce(nullif(new.operational_status, ''), 'pending');
    if new.operational_status = 'active' then
      new.operational_status := 'pending';
    end if;
    new.is_available := false;
  end if;
  return new;
end
$function$;

drop trigger if exists prevent_duplicate_runner_application on public.delivery_partner_applications;
create trigger prevent_duplicate_runner_application
  before insert on public.delivery_partner_applications
  for each row execute function private.prevent_duplicate_runner_application();

-- Enforce valid Runner application & operational status state transitions
create or replace function private.enforce_runner_application_transitions()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.status is distinct from new.status then
    if not (
      (old.status = 'draft' and new.status in ('submitted','pending_review'))
      or (old.status = 'submitted' and new.status in ('pending_review','approved','rejected','changes_requested'))
      or (old.status = 'pending_verification' and new.status in ('pending_review','approved','rejected','changes_requested'))
      or (old.status = 'pending_review' and new.status in ('approved','rejected','changes_requested'))
      or (old.status = 'changes_requested' and new.status in ('pending_review','approved','rejected'))
    ) then
      raise exception 'Invalid runner application status transition from % to %', old.status, new.status;
    end if;
  end if;

  if new.status <> 'approved' and new.operational_status = 'active' then
    raise exception 'Only approved runners can hold active operational status';
  end if;

  if new.operational_status <> 'active' then
    new.is_available := false;
  end if;

  new.updated_at := now();
  return new;
end
$function$;

drop trigger if exists enforce_runner_application_transitions on public.delivery_partner_applications;
create trigger enforce_runner_application_transitions
  before update on public.delivery_partner_applications
  for each row execute function private.enforce_runner_application_transitions();

-- Harden RLS and privileges on delivery_partner_applications (never delete records)
drop policy if exists delivery_applications_read_owner_admin on public.delivery_partner_applications;
create policy delivery_applications_read_owner_admin on public.delivery_partner_applications
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

drop policy if exists delivery_applications_insert_owner on public.delivery_partner_applications;
create policy delivery_applications_insert_owner on public.delivery_partner_applications
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status in ('draft','submitted','pending_verification','pending_review')
    and operational_status in ('pending','inactive')
    and is_available = false
    and reviewed_by is null
    and reviewed_at is null
  );

drop policy if exists delivery_applications_admin_manage on public.delivery_partner_applications;
create policy delivery_applications_admin_manage on public.delivery_partner_applications
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

revoke delete on public.delivery_partner_applications from anon, authenticated;
grant select, insert on public.delivery_partner_applications to authenticated;

drop function if exists public.runner_resubmit_application(uuid,text,text,text,text,text,text,text,text,boolean);
create or replace function public.runner_resubmit_application(
  p_application_id uuid,
  p_full_name text,
  p_phone text,
  p_college_name text,
  p_college_id text,
  p_has_own_delivery text,
  p_wants_echo_network text,
  p_partner_type text,
  p_coverage_areas text,
  p_can_visit_campus boolean,
  p_document_path text default null
) returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_app public.delivery_partner_applications%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(p_full_name),'') is null or nullif(btrim(p_phone),'') is null
     or length(btrim(p_phone)) < 8 or length(btrim(p_phone)) > 20
     or nullif(btrim(p_college_name),'') is null or nullif(btrim(p_coverage_areas),'') is null then
    raise exception 'Name, valid phone, college and service areas are required';
  end if;
  if p_has_own_delivery not in ('Yes','No') or p_wants_echo_network not in ('Yes','No')
     or p_partner_type not in ('Independent','ECHO-appointed') then
    raise exception 'Choose valid delivery network and partner options';
  end if;
  if nullif(btrim(p_document_path),'') is not null and split_part(btrim(p_document_path), '/', 1) <> auth.uid()::text then
    raise exception 'Invalid verification document reference';
  end if;
  select * into v_app from public.delivery_partner_applications
    where id = p_application_id and user_id = auth.uid() for update;
  if not found then raise exception 'Runner application not found'; end if;
  if v_app.status <> 'changes_requested' then raise exception 'Only applications with requested changes can be resubmitted'; end if;

  update public.delivery_partner_applications set
    full_name = btrim(p_full_name),
    phone = btrim(p_phone),
    college_name = btrim(p_college_name),
    college_id = nullif(btrim(p_college_id),''),
    has_own_delivery = p_has_own_delivery,
    wants_echo_network = p_wants_echo_network,
    partner_type = p_partner_type,
    coverage_areas = btrim(p_coverage_areas),
    can_visit_campus = coalesce(p_can_visit_campus, false),
    document_path = coalesce(nullif(btrim(p_document_path),''), document_path),
    status = 'pending_review',
    reviewed_by = null,
    reviewed_at = null,
    operational_status = 'pending',
    is_available = false,
    updated_at = now()
  where id = v_app.id;

  insert into public.application_review_events(application_id, user_id, admin_id, previous_status, new_status, reason)
    values (v_app.id, v_app.user_id, null, v_app.status, 'pending_review', null);

  return v_app.id;
end
$function$;
revoke all on function public.runner_resubmit_application(uuid,text,text,text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.runner_resubmit_application(uuid,text,text,text,text,text,text,text,text,boolean,text) to authenticated;

-- ============================================================================
-- 2. ADMIN RUNNER & WRITER REVIEW + OPERATIONAL STATUS + REASSIGNMENT
-- ============================================================================

create or replace function public.admin_review_delivery_application(
  p_application_id uuid, p_decision text, p_reason text default null
) returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_app public.delivery_partner_applications%rowtype;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_decision not in ('approved','rejected','changes_requested') then raise exception 'Invalid application decision'; end if;
  if p_decision in ('rejected','changes_requested') and nullif(btrim(p_reason),'') is null then
    raise exception 'A reason is required for this decision';
  end if;
  select * into v_app from public.delivery_partner_applications where id = p_application_id for update;
  if not found then raise exception 'Runner application not found'; end if;
  if v_app.status not in ('submitted','pending_review','pending_verification','changes_requested') then
    raise exception 'Runner application is not awaiting review';
  end if;

  insert into public.application_review_events(application_id, user_id, admin_id, previous_status, new_status, reason)
  values (v_app.id, v_app.user_id, auth.uid(), v_app.status, p_decision, nullif(btrim(p_reason),''));

  update public.delivery_partner_applications
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      operational_status = case when p_decision = 'approved' then 'active' else 'pending' end,
      is_available = case when p_decision = 'approved' then true else false end,
      updated_at = now()
  where id = v_app.id;

  if p_decision = 'approved' then
    insert into private.user_roles(user_id, role)
    values (v_app.user_id, 'runner'::public.app_role)
    on conflict do nothing;
  else
    delete from private.user_roles where user_id = v_app.user_id and role = 'runner'::public.app_role;
  end if;
end
$function$;
revoke all on function public.admin_review_delivery_application(uuid,text,text) from public,anon;
grant execute on function public.admin_review_delivery_application(uuid,text,text) to authenticated;

-- Writer application review reason column & policies
alter table public.writer_applications
  add column if not exists review_reason text,
  add column if not exists updated_at timestamptz not null default now();

drop policy if exists writer_applications_read_owner_admin on public.writer_applications;
create policy writer_applications_read_owner_admin on public.writer_applications
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

grant select on public.writer_applications to authenticated;

create or replace function public.admin_review_writer_application(
  p_application_id uuid, p_approve boolean, p_reason text default null
) returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_user uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not p_approve and nullif(btrim(p_reason),'') is null then
    raise exception 'Provide a reason before rejecting a writer application';
  end if;
  update public.writer_applications
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_reason = nullif(btrim(p_reason),''),
      updated_at = now()
  where id = p_application_id
  returning user_id into v_user;
  if not found then raise exception 'Writer application not found'; end if;

  if p_approve then
    insert into private.user_roles(user_id, role) values (v_user, 'writer'::public.app_role) on conflict do nothing;
  else
    delete from private.user_roles where user_id = v_user and role = 'writer'::public.app_role;
  end if;
end
$function$;
revoke all on function public.admin_review_writer_application(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_writer_application(uuid,boolean,text) to authenticated;

-- Harden admin_assign_runner: require active operational status & invalidate stale OTP challenges
create or replace function public.admin_assign_runner(
  p_order_id uuid, p_runner_id uuid, p_stage public.handover_stage
) returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_task uuid; v_customer uuid; v_status public.order_status;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists (select 1 from private.user_roles where user_id = p_runner_id and role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications
       where user_id = p_runner_id and status = 'approved' and operational_status = 'active'
     ) then
    raise exception 'Runner must be approved and operationally active';
  end if;
  select customer_id, status into v_customer, v_status from public.orders where id = p_order_id for update;
  if v_customer is null then raise exception 'Order not found'; end if;
  if p_stage = 'customer_to_runner' and (v_status not in ('assigned','in_progress') or not exists (select 1 from public.order_assignments where order_id = p_order_id)) then
    raise exception 'Writer assignment must be accepted before customer pickup';
  end if;
  if p_stage = 'runner_to_writer' and not exists (select 1 from public.handover_events where order_id = p_order_id and stage = 'customer_to_runner') then
    raise exception 'Customer-to-runner pickup must be verified first';
  end if;
  if p_stage = 'writer_to_runner' and v_status <> 'ready_for_collection' then
    raise exception 'Writer must mark the manual ready first';
  end if;
  if p_stage = 'runner_to_customer' and not exists (select 1 from public.handover_events where order_id = p_order_id and stage = 'writer_to_runner') then
    raise exception 'Writer-to-runner handover must be verified first';
  end if;

  update public.handover_challenges
  set expires_at = now()
  where order_id = p_order_id and stage = p_stage and verified_at is null and expires_at > now();

  insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
  values (p_order_id, v_customer, p_runner_id, p_stage)
  on conflict (order_id, stage) do update
    set runner_id = excluded.runner_id,
        status = 'assigned',
        assigned_at = now(),
        completed_at = null
  returning id into v_task;

  if p_stage = 'customer_to_runner' then
    update public.runner_job_offers
    set status = 'claimed', runner_id = p_runner_id, claimed_at = now()
    where order_id = p_order_id and job_phase in ('first_pickup','full_order') and status = 'available';
  elsif p_stage = 'writer_to_runner' then
    update public.runner_job_offers
    set status = 'claimed', runner_id = p_runner_id, claimed_at = now()
    where order_id = p_order_id and job_phase = 'return_pickup' and status = 'available';
  end if;

  return v_task;
end
$function$;
revoke all on function public.admin_assign_runner(uuid,uuid,public.handover_stage) from public,anon;
grant execute on function public.admin_assign_runner(uuid,uuid,public.handover_stage) to authenticated;

-- Block suspended runners from creating or verifying handover codes
create or replace function public.create_handover_code(p_order_id uuid, p_stage public.handover_stage)
returns text language plpgsql security definer set search_path = ''
as $function$
declare v_code text; v_writer uuid; v_customer uuid; v_runner uuid; v_challenge uuid; v_bytes bytea; v_number bigint;
begin
  select customer_id into v_customer from public.orders where id = p_order_id;
  select writer_id into v_writer from public.order_assignments where order_id = p_order_id;
  select runner_id into v_runner from public.runner_tasks where order_id = p_order_id and stage = p_stage;
  if v_customer is null or v_writer is null or v_runner is null then raise exception 'This handover has not been assigned'; end if;
  if (p_stage = 'customer_to_runner' and auth.uid() not in (v_customer, v_runner))
     or (p_stage in ('runner_to_writer','writer_to_runner') and auth.uid() not in (v_writer, v_runner))
     or (p_stage = 'runner_to_customer' and auth.uid() not in (v_customer, v_runner)) then
    raise exception 'You are not part of this handover';
  end if;
  if auth.uid() = v_runner and exists (
    select 1 from public.delivery_partner_applications d
    where d.user_id = auth.uid() and (d.status <> 'approved' or d.operational_status = 'suspended')
  ) then
    raise exception 'Suspended or unapproved runners cannot issue handover codes';
  end if;
  if not exists (select 1 from public.runner_tasks where order_id = p_order_id and stage = p_stage and runner_id = v_runner and status <> 'cancelled') then
    raise exception 'Runner task is inactive';
  end if;
  if p_stage = 'runner_to_writer' and not exists (select 1 from public.handover_events where order_id = p_order_id and stage = 'customer_to_runner') then
    raise exception 'Customer pickup must be verified first';
  end if;
  if p_stage = 'writer_to_runner' and not exists (select 1 from public.orders where id = p_order_id and status = 'ready_for_collection') then
    raise exception 'Writer must mark the work ready first';
  end if;
  if p_stage = 'runner_to_customer' and not exists (select 1 from public.handover_events where order_id = p_order_id and stage = 'writer_to_runner') then
    raise exception 'Writer handover must be verified first';
  end if;

  v_bytes := extensions.gen_random_bytes(4);
  v_number := (get_byte(v_bytes,0)::bigint * 16777216) + (get_byte(v_bytes,1)::bigint * 65536) + (get_byte(v_bytes,2)::bigint * 256) + get_byte(v_bytes,3)::bigint;
  v_code := lpad((v_number % 1000000)::text, 6, '0');

  update public.handover_challenges
  set expires_at = now()
  where order_id = p_order_id and stage = p_stage and verified_at is null and expires_at > now();

  insert into public.handover_challenges(order_id, stage, created_by, code_hash, expires_at)
  values (p_order_id, p_stage, auth.uid(), encode(extensions.digest(convert_to(v_code,'UTF8'),'sha256'),'hex'), now() + interval '10 minutes')
  returning id into v_challenge;

  return v_code;
end
$function$;
revoke all on function public.create_handover_code(uuid,public.handover_stage) from public,anon;
grant execute on function public.create_handover_code(uuid,public.handover_stage) to authenticated;

create or replace function public.verify_handover_code(p_order_id uuid, p_stage public.handover_stage, p_code text)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_challenge public.handover_challenges%rowtype; v_customer uuid; v_writer uuid; v_runner uuid;
begin
  select customer_id into v_customer from public.orders where id = p_order_id;
  select writer_id into v_writer from public.order_assignments where order_id = p_order_id;
  select runner_id into v_runner from public.runner_tasks where order_id = p_order_id and stage = p_stage and status <> 'cancelled';
  if v_customer is null or v_writer is null or v_runner is null then raise exception 'This handover has not been assigned'; end if;
  if (p_stage = 'customer_to_runner' and auth.uid() not in (v_customer, v_runner))
     or (p_stage in ('runner_to_writer','writer_to_runner') and auth.uid() not in (v_writer, v_runner))
     or (p_stage = 'runner_to_customer' and auth.uid() not in (v_customer, v_runner)) then
    raise exception 'You are not part of this handover';
  end if;
  if auth.uid() = v_runner and exists (
    select 1 from public.delivery_partner_applications d
    where d.user_id = auth.uid() and (d.status <> 'approved' or d.operational_status = 'suspended')
  ) then
    raise exception 'Suspended or unapproved runners cannot verify handovers';
  end if;
  if p_stage = 'runner_to_customer' and not exists (select 1 from public.orders where id = p_order_id and financially_cleared_at is not null) then
    raise exception 'Complete the outstanding customer payment before final handover';
  end if;

  select * into v_challenge
  from public.handover_challenges
  where order_id = p_order_id and stage = p_stage and verified_at is null
  order by created_at desc limit 1 for update;

  if not found or v_challenge.expires_at < now() or v_challenge.created_by = auth.uid() then
    raise exception 'Ask the other participant for a current handover code';
  end if;
  if v_challenge.attempts >= 5 then
    raise exception 'Too many code attempts; request a new code';
  end if;
  if v_challenge.code_hash <> encode(extensions.digest(convert_to(coalesce(p_code,''),'UTF8'),'sha256'),'hex') then
    update public.handover_challenges set attempts = attempts + 1 where id = v_challenge.id;
    return false;
  end if;

  update public.handover_challenges set verified_at = now() where id = v_challenge.id;
  insert into public.handover_events(order_id, customer_id, stage, actor_id, verification_method)
  values (p_order_id, v_customer, p_stage, auth.uid(), 'qr_otp');
  update public.runner_tasks set status = 'completed', completed_at = now()
  where order_id = p_order_id and stage = p_stage;

  if p_stage = 'writer_to_runner' then
    update public.orders set status = 'out_for_delivery', updated_at = now() where id = p_order_id and status = 'ready_for_collection';
  end if;
  if p_stage = 'runner_to_customer' then
    update public.orders set status = 'completed', updated_at = now() where id = p_order_id and status = 'out_for_delivery';
  end if;

  return true;
end
$function$;
revoke all on function public.verify_handover_code(uuid,public.handover_stage,text) from public,anon;
grant execute on function public.verify_handover_code(uuid,public.handover_stage,text) to authenticated;

-- ============================================================================
-- 3. TWO-PHASE AUTOMATIC RUNNER TASK GENERATION & ATOMIC CLAIMING
-- ============================================================================

alter table public.runner_job_offers
  add column if not exists job_phase text not null default 'first_pickup';

alter table public.runner_job_offers
  drop constraint if exists runner_job_offers_job_phase_check;
alter table public.runner_job_offers
  add constraint runner_job_offers_job_phase_check
  check (job_phase in ('first_pickup','return_pickup','full_order'));

-- Backfill existing legacy rows that already created all 4 tasks as 'full_order'
update public.runner_job_offers f
set job_phase = 'full_order'
where f.status = 'claimed'
  and exists (
    select 1 from public.runner_tasks t
    where t.order_id = f.order_id and t.stage = 'writer_to_runner' and t.runner_id = f.runner_id
  );

-- Drop single-column unique constraint on runner_job_offers(order_id) so first_pickup + return_pickup can coexist
do $$
declare v_con text;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.runner_job_offers'::regclass
      and c.contype = 'u'
      and array_length(c.conkey, 1) = 1
      and (select a.attname from pg_attribute a where a.attrelid = c.conrelid and a.attnum = c.conkey[1]) = 'order_id'
  loop
    execute format('alter table public.runner_job_offers drop constraint if exists %I', v_con);
  end loop;
end $$;

alter table public.runner_job_offers
  drop constraint if exists runner_job_offers_order_phase_key;
alter table public.runner_job_offers
  add constraint runner_job_offers_order_phase_key unique (order_id, job_phase);

create or replace function public.runner_ensure_job_offer(p_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_order public.orders%rowtype; v_required bigint; v_paid bigint; v_cod bigint;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return; end if;

  if v_order.status in ('cancelled','expired','completed','disputed') then
    update public.runner_job_offers
    set status = 'cancelled'
    where order_id = p_order_id and status = 'available';
    return;
  end if;

  if v_order.status not in ('assigned','in_progress','ready_for_collection','out_for_delivery') then return; end if;
  if not exists (select 1 from public.order_assignments a where a.order_id = p_order_id) then return; end if;
  if coalesce(v_order.total_amount_paise, 0) <= 0 or coalesce(v_order.advance_percent, 0) <= 0 then return; end if;

  v_required := ceil(v_order.total_amount_paise::numeric * v_order.advance_percent / 100)::bigint;
  select coalesce(sum(p.amount_paise), 0)::bigint into v_paid from public.payments p
    where p.order_id = p_order_id and p.status = 'captured';
  select coalesce(sum(c.amount_paise), 0)::bigint into v_cod from public.cod_collections c
    where c.order_id = p_order_id;

  if (v_paid + v_cod) < v_required then return; end if;

  -- Skip separate phase generation if a legacy full_order offer exists
  if exists (select 1 from public.runner_job_offers f where f.order_id = p_order_id and f.job_phase = 'full_order') then
    return;
  end if;

  -- Phase 1: First Pickup (Student -> Runner -> Writer)
  if v_order.status = 'assigned'
     and not exists (
       select 1 from public.runner_tasks t
       where t.order_id = p_order_id and t.stage = 'customer_to_runner' and t.status <> 'cancelled'
     ) then
    insert into public.runner_job_offers(order_id, job_phase, status)
    values (p_order_id, 'first_pickup', 'available')
    on conflict (order_id, job_phase) do nothing;
  end if;

  -- Phase 2: Return Pickup (Writer -> Runner -> Student)
  if v_order.status = 'ready_for_collection'
     and exists (
       select 1 from public.handover_events h
       where h.order_id = p_order_id and h.stage = 'runner_to_writer'
     )
     and not exists (
       select 1 from public.runner_tasks t
       where t.order_id = p_order_id and t.stage = 'writer_to_runner' and t.status <> 'cancelled'
     ) then
    insert into public.runner_job_offers(order_id, job_phase, status)
    values (p_order_id, 'return_pickup', 'available')
    on conflict (order_id, job_phase) do nothing;
  end if;
exception when others then
  raise warning 'Runner job offer was not created for order %: %', p_order_id, sqlerrm;
end
$function$;
revoke all on function public.runner_ensure_job_offer(uuid) from public,anon,authenticated;

create or replace function public.runner_offer_after_payment_change()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status = 'captured' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform public.runner_ensure_job_offer(new.order_id);
  end if;
  return new;
end
$function$;
revoke all on function public.runner_offer_after_payment_change() from public,anon,authenticated;

drop trigger if exists runner_offer_on_payment_capture on public.payments;
create trigger runner_offer_on_payment_capture after insert or update of status on public.payments
  for each row execute function public.runner_offer_after_payment_change();

create or replace function public.runner_offer_after_cod_insert()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.runner_ensure_job_offer(new.order_id);
  return new;
end
$function$;
revoke all on function public.runner_offer_after_cod_insert() from public,anon,authenticated;

drop trigger if exists runner_offer_on_cod_insert on public.cod_collections;
create trigger runner_offer_on_cod_insert after insert on public.cod_collections
  for each row execute function public.runner_offer_after_cod_insert();

drop function if exists public.runner_available_jobs();
create or replace function public.runner_available_jobs()
returns table (
  offer_id uuid,
  order_id uuid,
  job_phase text,
  course_name text,
  term_name text,
  subject_name text,
  page_count integer,
  deadline_at timestamptz,
  pickup_location text,
  writer_location text,
  runner_fee_paise bigint
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications a
       where a.user_id = auth.uid() and a.status = 'approved' and a.operational_status = 'active'
     ) then
    raise exception 'Approved, active runner access required';
  end if;

  return query
  select f.id,
         o.id,
         f.job_phase,
         c.name,
         t.name,
         coalesce(s.name, o.subject_text, 'Subject not listed'),
         o.page_count,
         o.deadline_at,
         o.pickup_location,
         coalesce(wa.college_name, 'Campus'),
         coalesce(o.runner_fee_paise, 0)
  from public.runner_job_offers f
  join public.orders o on o.id = f.order_id
  join public.order_assignments a on a.order_id = o.id
  left join lateral (
    select w.college_name
    from public.writer_applications w
    where w.user_id = a.writer_id
    order by (w.status = 'approved') desc, w.created_at desc
    limit 1
  ) wa on true
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  where f.status = 'available'
    and (
      (f.job_phase = 'first_pickup' and o.status = 'assigned' and o.deadline_at > now())
      or (f.job_phase = 'return_pickup' and o.status = 'ready_for_collection')
      or (f.job_phase = 'full_order' and o.status in ('assigned','in_progress','ready_for_collection','out_for_delivery') and o.deadline_at > now())
    );
end
$function$;
revoke all on function public.runner_available_jobs() from public,anon;
grant execute on function public.runner_available_jobs() to authenticated;

create or replace function public.runner_claim_job(p_offer_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_offer public.runner_job_offers%rowtype;
  v_order public.orders%rowtype;
  v_required bigint;
  v_paid bigint;
  v_cod bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'runner')
     or not exists (
       select 1 from public.delivery_partner_applications a
       where a.user_id = auth.uid() and a.status = 'approved'
         and a.operational_status = 'active' and a.is_available
     ) then
    raise exception 'Approved, active and available runner access required';
  end if;

  select * into v_offer from public.runner_job_offers where id = p_offer_id and status = 'available' for update;
  if not found then raise exception 'This runner job was already claimed or is no longer available'; end if;

  select * into v_order from public.orders where id = v_offer.order_id for update;
  if v_offer.job_phase = 'first_pickup' and v_order.status <> 'assigned' then
    raise exception 'Order is no longer awaiting first pickup';
  elsif v_offer.job_phase = 'return_pickup' and v_order.status <> 'ready_for_collection' then
    raise exception 'Order is not ready for return pickup';
  elsif v_order.status not in ('assigned','in_progress','ready_for_collection','out_for_delivery') then
    raise exception 'Order is not eligible for delivery';
  end if;

  v_required := ceil(v_order.total_amount_paise::numeric * v_order.advance_percent / 100)::bigint;
  select coalesce(sum(p.amount_paise), 0)::bigint into v_paid from public.payments p where p.order_id = v_order.id and p.status = 'captured';
  select coalesce(sum(c.amount_paise), 0)::bigint into v_cod from public.cod_collections c where c.order_id = v_order.id;
  if v_required <= 0 or (v_paid + v_cod) < v_required then
    raise exception 'Required advance payment is not verified';
  end if;

  if v_offer.job_phase = 'first_pickup' then
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id and t.stage in ('customer_to_runner','runner_to_writer')
        and t.runner_id <> auth.uid() and t.status <> 'cancelled'
    ) then
      raise exception 'Another runner is already assigned to first pickup';
    end if;
    update public.runner_job_offers set status = 'claimed', runner_id = auth.uid(), claimed_at = now() where id = v_offer.id;
    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, auth.uid(), 'customer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_writer')
    on conflict (order_id, stage) do nothing;
  elsif v_offer.job_phase = 'return_pickup' then
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id and t.stage in ('writer_to_runner','runner_to_customer')
        and t.runner_id <> auth.uid() and t.status <> 'cancelled'
    ) then
      raise exception 'Another runner is already assigned to return delivery';
    end if;
    update public.runner_job_offers set status = 'claimed', runner_id = auth.uid(), claimed_at = now() where id = v_offer.id;
    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, auth.uid(), 'writer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_customer')
    on conflict (order_id, stage) do nothing;
  else
    if exists (
      select 1 from public.runner_tasks t
      where t.order_id = v_order.id and t.runner_id <> auth.uid() and t.status <> 'cancelled'
    ) then
      raise exception 'Admin has already assigned a different runner to this order';
    end if;
    update public.runner_job_offers set status = 'claimed', runner_id = auth.uid(), claimed_at = now() where id = v_offer.id;
    insert into public.runner_tasks(order_id, customer_id, runner_id, stage)
    values (v_order.id, v_order.customer_id, auth.uid(), 'customer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_writer'),
           (v_order.id, v_order.customer_id, auth.uid(), 'writer_to_runner'),
           (v_order.id, v_order.customer_id, auth.uid(), 'runner_to_customer')
    on conflict (order_id, stage) do nothing;
  end if;

  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (v_order.id, auth.uid(), 'runner_job.claimed', jsonb_build_object('offer_id', v_offer.id, 'job_phase', v_offer.job_phase));

  return v_offer.order_id;
end
$function$;
revoke all on function public.runner_claim_job(uuid) from public,anon;
grant execute on function public.runner_claim_job(uuid) to authenticated;

-- Support both single-runner and two-runner completion in automatic order earnings
create or replace function public.record_automatic_order_earnings(p_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_writer uuid;
  v_first_runner uuid;
  v_return_runner uuid;
  v_first_share bigint;
  v_return_share bigint;
  v_actor uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'completed' or v_order.financially_cleared_at is null then
    raise exception 'Earnings require a completed, fully paid order';
  end if;
  if (select count(distinct h.stage) from public.handover_events h where h.order_id = p_order_id) <> 4 then
    raise exception 'All four verified handovers are required';
  end if;
  select writer_id into v_writer from public.order_assignments where order_id = p_order_id;
  select runner_id into v_first_runner from public.runner_tasks where order_id = p_order_id and stage = 'runner_to_writer' and status = 'completed';
  select runner_id into v_return_runner from public.runner_tasks where order_id = p_order_id and stage = 'runner_to_customer' and status = 'completed';
  if v_writer is null or v_return_runner is null then
    raise exception 'Assigned writer and completing runner are required';
  end if;
  if v_order.service_subtotal_paise is null or v_order.platform_commission_paise is null or v_order.writer_earning_paise is null or v_order.runner_fee_paise is null then
    raise exception 'Commercial terms must be set on the order before earnings are created';
  end if;

  select coalesce(auth.uid(), v_order.customer_id) into v_actor;

  insert into public.worker_earnings(worker_id, worker_role, order_id, gross_amount, adjustments, status, created_by)
  values (v_writer, 'writer', p_order_id, v_order.writer_earning_paise::numeric / 100, 0, 'pending', v_actor)
  on conflict (worker_id, worker_role, order_id) do nothing;

  if v_order.platform_commission_paise > 0 then
    insert into public.financial_ledger(account_user_id, account_type, order_id, entry_type, direction, amount_paise, reference_key, description, source, actor_id)
    values (null, 'platform', p_order_id, 'platform_commission', 'credit', v_order.platform_commission_paise, 'platform-commission:' || p_order_id, 'Platform commission on eligible service subtotal', 'system', v_actor)
    on conflict (reference_key) do nothing;
  end if;

  insert into public.financial_ledger(account_user_id, account_type, order_id, entry_type, direction, amount_paise, reference_key, description, source, actor_id)
  values (v_writer, 'writer', p_order_id, 'worker_allocation', 'credit', v_order.writer_earning_paise, 'writer-allocation:' || p_order_id, 'Writer share after platform commission', 'system', v_actor)
  on conflict (reference_key) do nothing;

  if v_order.runner_fee_paise > 0 then
    if v_first_runner is not null and v_first_runner <> v_return_runner then
      v_first_share := v_order.runner_fee_paise / 2;
      v_return_share := v_order.runner_fee_paise - v_first_share;
      if v_first_share > 0 then
        insert into public.worker_earnings(worker_id, worker_role, order_id, gross_amount, adjustments, status, created_by)
        values (v_first_runner, 'runner', p_order_id, v_first_share::numeric / 100, 0, 'pending', v_actor)
        on conflict (worker_id, worker_role, order_id) do nothing;
        insert into public.financial_ledger(account_user_id, account_type, order_id, entry_type, direction, amount_paise, reference_key, description, source, actor_id)
        values (v_first_runner, 'runner', p_order_id, 'worker_allocation', 'credit', v_first_share, 'runner-first-allocation:' || p_order_id, 'Runner first-pickup allocation for completed order', 'system', v_actor)
        on conflict (reference_key) do nothing;
      end if;
      if v_return_share > 0 then
        insert into public.worker_earnings(worker_id, worker_role, order_id, gross_amount, adjustments, status, created_by)
        values (v_return_runner, 'runner', p_order_id, v_return_share::numeric / 100, 0, 'pending', v_actor)
        on conflict (worker_id, worker_role, order_id) do nothing;
        insert into public.financial_ledger(account_user_id, account_type, order_id, entry_type, direction, amount_paise, reference_key, description, source, actor_id)
        values (v_return_runner, 'runner', p_order_id, 'worker_allocation', 'credit', v_return_share, 'runner-return-allocation:' || p_order_id, 'Runner return-delivery allocation for completed order', 'system', v_actor)
        on conflict (reference_key) do nothing;
      end if;
    else
      insert into public.worker_earnings(worker_id, worker_role, order_id, gross_amount, adjustments, status, created_by)
      values (v_return_runner, 'runner', p_order_id, v_order.runner_fee_paise::numeric / 100, 0, 'pending', v_actor)
      on conflict (worker_id, worker_role, order_id) do nothing;
      insert into public.financial_ledger(account_user_id, account_type, order_id, entry_type, direction, amount_paise, reference_key, description, source, actor_id)
      values (v_return_runner, 'runner', p_order_id, 'worker_allocation', 'credit', v_order.runner_fee_paise, 'runner-allocation:' || p_order_id, 'Fixed runner allocation for completed order', 'system', v_actor)
      on conflict (reference_key) do nothing;
    end if;
  end if;

  insert into public.financial_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (v_actor, 'order_earnings_created', 'order', p_order_id::text, jsonb_build_object(
    'service_subtotal_paise', v_order.service_subtotal_paise,
    'commission_paise', v_order.platform_commission_paise,
    'writer_earning_paise', v_order.writer_earning_paise,
    'runner_fee_paise', v_order.runner_fee_paise
  ));
end
$function$;
revoke all on function public.record_automatic_order_earnings(uuid) from public,anon,authenticated;
grant execute on function public.record_automatic_order_earnings(uuid) to service_role;

-- ============================================================================
-- 4. ORDER STATE MACHINE + CONTROLLED CANCELLATION & DISPUTE RPCS
-- ============================================================================

create or replace function private.enforce_order_status_transition()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.status is not distinct from new.status then
    return new;
  end if;

  if not (
    (old.status = 'submitted' and new.status in ('quoted','matching','assigned','cancellation_requested','cancelled','expired'))
    or (old.status = 'quoted' and new.status in ('quote_confirmed','cancellation_requested','cancelled','expired'))
    or (old.status = 'quote_confirmed' and new.status in ('matching','assigned','cancellation_requested','cancelled','expired'))
    or (old.status = 'matching' and new.status in ('assigned','cancellation_requested','cancelled','expired'))
    or (old.status = 'assigned' and new.status in ('in_progress','ready_for_collection','cancellation_requested','disputed','cancelled'))
    or (old.status = 'in_progress' and new.status in ('ready_for_collection','cancellation_requested','disputed','cancelled'))
    or (old.status = 'ready_for_collection' and new.status in ('out_for_delivery','cancellation_requested','disputed','cancelled'))
    or (old.status = 'out_for_delivery' and new.status in ('completed','cancellation_requested','disputed'))
    or (old.status = 'completed' and new.status in ('disputed'))
    or (old.status = 'cancellation_requested' and new.status in ('cancelled','disputed','submitted','quoted','quote_confirmed','matching','assigned','in_progress','ready_for_collection'))
    or (old.status = 'disputed' and new.status in ('completed','cancelled'))
  ) then
    raise exception 'Invalid order status transition from % to %', old.status, new.status;
  end if;

  return new;
end
$function$;

drop trigger if exists enforce_order_status_transition on public.orders;
create trigger enforce_order_status_transition
  before update of status on public.orders
  for each row execute function private.enforce_order_status_transition();

create or replace function public.customer_request_cancellation(p_order_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_order public.orders%rowtype; v_req_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(btrim(coalesce(p_reason,''))) < 4 then raise exception 'Provide a brief cancellation reason'; end if;
  select * into v_order from public.orders where id = p_order_id and customer_id = auth.uid() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('submitted','quoted','quote_confirmed','matching','assigned') then
    raise exception 'This order cannot be cancelled directly after work has begun';
  end if;
  if exists (select 1 from public.handover_events where order_id = p_order_id) then
    raise exception 'Physical handover has already begun; contact Admin for dispute/cancellation review';
  end if;
  if exists (select 1 from public.cancellation_requests where order_id = p_order_id and status = 'requested') then
    raise exception 'A cancellation request is already pending for this order';
  end if;

  insert into public.cancellation_requests(order_id, customer_id, reason, status)
  values (p_order_id, auth.uid(), btrim(p_reason), 'requested')
  returning id into v_req_id;

  update public.orders set status = 'cancellation_requested', updated_at = now() where id = p_order_id;
  return v_req_id;
end
$function$;
revoke all on function public.customer_request_cancellation(uuid,text) from public,anon;
grant execute on function public.customer_request_cancellation(uuid,text) to authenticated;

create or replace function public.admin_resolve_cancellation_request(
  p_request_id uuid, p_approve boolean, p_restore_status public.order_status default 'submitted', p_note text default null
) returns void language plpgsql security definer set search_path = ''
as $function$
declare v_req public.cancellation_requests%rowtype;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select * into v_req from public.cancellation_requests where id = p_request_id for update;
  if not found or v_req.status <> 'requested' then raise exception 'Pending cancellation request not found'; end if;

  update public.cancellation_requests
  set status = case when p_approve then 'approved'::public.cancellation_status else 'denied'::public.cancellation_status end,
      reviewed_by = auth.uid(),
      decided_at = now()
  where id = p_request_id;

  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (
    v_req.order_id,
    auth.uid(),
    case when p_approve then 'order.cancellation_approved' else 'order.cancellation_denied' end,
    jsonb_strip_nulls(jsonb_build_object('request_id', p_request_id, 'note', nullif(btrim(p_note),'')))
  );

  if p_approve then
    update public.orders set status = 'cancelled', updated_at = now() where id = v_req.order_id;
    update public.runner_job_offers set status = 'cancelled' where order_id = v_req.order_id and status = 'available';
    update public.runner_tasks set status = 'cancelled' where order_id = v_req.order_id and status <> 'completed';
  else
    update public.orders set status = coalesce(p_restore_status, 'submitted'), updated_at = now()
    where id = v_req.order_id and status = 'cancellation_requested';
  end if;
end
$function$;
revoke all on function public.admin_resolve_cancellation_request(uuid,boolean,public.order_status,text) from public,anon;
grant execute on function public.admin_resolve_cancellation_request(uuid,boolean,public.order_status,text) to authenticated;

create or replace function public.admin_set_order_disputed(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $function$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'Enter the dispute reason'; end if;
  update public.orders set status = 'disputed', updated_at = now()
  where id = p_order_id and status in ('assigned','in_progress','ready_for_collection','out_for_delivery','completed','cancellation_requested');
  if not found then raise exception 'Order cannot be marked disputed in its current status'; end if;
  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (p_order_id, auth.uid(), 'order.disputed', jsonb_build_object('reason', btrim(p_reason)));
end
$function$;
revoke all on function public.admin_set_order_disputed(uuid,text) from public,anon;
grant execute on function public.admin_set_order_disputed(uuid,text) to authenticated;

create or replace function public.admin_resolve_dispute(p_order_id uuid, p_new_status public.order_status, p_note text default null)
returns void language plpgsql security definer set search_path = ''
as $function$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_new_status not in ('completed','cancelled') then raise exception 'Disputes resolve to completed or cancelled'; end if;
  update public.orders set status = p_new_status, updated_at = now()
  where id = p_order_id and status = 'disputed';
  if not found then raise exception 'Order is not currently disputed'; end if;
  insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
  values (p_order_id, auth.uid(), 'order.dispute_resolved', jsonb_build_object('new_status', p_new_status, 'note', nullif(btrim(p_note),'')));
end
$function$;
revoke all on function public.admin_resolve_dispute(uuid,public.order_status,text) from public,anon;
grant execute on function public.admin_resolve_dispute(uuid,public.order_status,text) to authenticated;

-- ============================================================================
-- 5. WRITER MATCHING & NOTIFICATIONS REPAIR
-- ============================================================================

create or replace function private.normalize_match_token(p_text text)
returns text language sql immutable set search_path = ''
as $function$
  select lower(regexp_replace(btrim(coalesce(p_text, '')), '[^a-zA-Z0-9]+', '', 'g'))
$function$;

create or replace function public.writer_available_requests()
returns table (
  order_id uuid,
  course_name text,
  term_name text,
  subject_name text,
  page_count integer,
  deadline_at timestamptz,
  instructions text,
  pickup_location text
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'writer')
     or not exists (select 1 from public.writer_applications a where a.user_id = auth.uid() and a.status = 'approved' and a.availability <> 'unavailable') then
    raise exception 'Approved, available writer access required';
  end if;

  return query
  select o.id,
         c.name,
         t.name,
         coalesce(s.name, o.subject_text, 'Subject not listed'),
         o.page_count,
         o.deadline_at,
         o.instructions,
         o.pickup_location
  from public.orders o
  join public.courses c on c.id = o.course_id
  join public.terms t on t.id = o.term_id
  left join public.subjects s on s.id = o.subject_id
  join public.writer_applications a on a.user_id = auth.uid() and a.status = 'approved'
  where o.status = 'submitted'
    and o.deadline_at > now()
    and a.availability <> 'unavailable'
    and o.page_count <= coalesce(nullif(a.weekly_page_capacity, 0), 1000)
    and (
      coalesce(cardinality(a.course_names), 0) = 0
      or exists (
        select 1 from unnest(a.course_names) cn
        where private.normalize_match_token(cn) in (
          private.normalize_match_token(c.name),
          private.normalize_match_token(c.code),
          'all', 'any'
        )
      )
    )
    and (
      coalesce(cardinality(a.subject_names), 0) = 0
      or exists (
        select 1 from unnest(a.subject_names) sn
        where private.normalize_match_token(sn) in (
          private.normalize_match_token(coalesce(s.name, o.subject_text, 'Subject not listed')),
          'all', 'any'
        )
        or position(private.normalize_match_token(sn) in private.normalize_match_token(coalesce(s.name, o.subject_text, ''))) > 0
      )
    );
end
$function$;
revoke all on function public.writer_available_requests() from public,anon;
grant execute on function public.writer_available_requests() to authenticated;

create or replace function public.log_runner_job_offer_event()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status = 'available' then
    insert into public.marketplace_order_events(order_id, actor_id, event_type, event_details)
    values (new.order_id, null, 'runner_job.available', jsonb_build_object('offer_id', new.id, 'job_phase', new.job_phase));
  end if;
  return new;
end
$function$;
revoke all on function public.log_runner_job_offer_event() from public,anon,authenticated;

create or replace function public.create_marketplace_event_notifications()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_customer_id uuid;
  v_title text;
  v_body text;
  v_phase text;
begin
  select customer_id into v_customer_id from public.orders where id = new.order_id;
  v_phase := coalesce(new.event_details->>'job_phase', 'first_pickup');

  if new.event_type = 'runner_job.available' then
    if v_phase = 'return_pickup' then
      v_title := 'Return pickup task available';
      v_body := 'Order ' || left(new.order_id::text, 8) || ' is ready for return pickup (Writer -> Runner -> Student).';
    else
      v_title := 'Pickup task available';
      v_body := 'Order ' || left(new.order_id::text, 8) || ' is ready for pickup (Student -> Runner -> Writer).';
    end if;
  elsif new.event_type = 'runner_job.claimed' then
    v_title := 'Runner assigned';
    v_body := 'A verified runner accepted ' || replace(v_phase, '_', ' ') || ' for order ' || left(new.order_id::text, 8) || '.';
  elsif new.event_type = 'order.submitted' then
    v_title := 'New order request';
    v_body := 'Order ' || left(new.order_id::text, 8) || ' has been submitted.';
  else
    v_title := replace(initcap(replace(new.event_type, '.', ' ')), '_', ' ');
    v_body := 'Order ' || left(new.order_id::text, 8) || ' has a new update.';
  end if;

  insert into public.marketplace_notifications(event_id, user_id, order_id, title, body)
  select distinct new.id, recipients.user_id, new.order_id, v_title, v_body
  from (
    select v_customer_id as user_id
    union all
    select a.writer_id from public.order_assignments a where a.order_id = new.order_id
    union all
    select t.runner_id from public.runner_tasks t where t.order_id = new.order_id and t.status <> 'cancelled'
    union all
    select r.user_id from private.user_roles r where r.role = 'admin'
    union all
    select r.user_id
    from private.user_roles r
    join public.delivery_partner_applications d on d.user_id = r.user_id
    where new.event_type = 'runner_job.available'
      and r.role = 'runner'
      and d.status = 'approved'
      and d.operational_status = 'active'
      and d.is_available
    union all
    select r.user_id
    from private.user_roles r
    join public.writer_applications w on w.user_id = r.user_id
    join public.orders o on o.id = new.order_id
    join public.courses c on c.id = o.course_id
    left join public.subjects s on s.id = o.subject_id
    where new.event_type = 'order.submitted'
      and r.role = 'writer'
      and w.status = 'approved'
      and w.availability <> 'unavailable'
      and o.page_count <= coalesce(nullif(w.weekly_page_capacity, 0), 1000)
      and (
        coalesce(cardinality(w.course_names), 0) = 0
        or exists (
          select 1 from unnest(w.course_names) cn
          where private.normalize_match_token(cn) in (
            private.normalize_match_token(c.name),
            private.normalize_match_token(c.code),
            'all', 'any'
          )
        )
      )
      and (
        coalesce(cardinality(w.subject_names), 0) = 0
        or exists (
          select 1 from unnest(w.subject_names) sn
          where private.normalize_match_token(sn) in (
            private.normalize_match_token(coalesce(s.name, o.subject_text, 'Subject not listed')),
            'all', 'any'
          )
          or position(private.normalize_match_token(sn) in private.normalize_match_token(coalesce(s.name, o.subject_text, ''))) > 0
        )
      )
  ) recipients
  where recipients.user_id is not null
    and recipients.user_id is distinct from new.actor_id
  on conflict (event_id, user_id) do nothing;

  return new;
end
$function$;
revoke all on function public.create_marketplace_event_notifications() from public,anon,authenticated;

create or replace function public.my_marketplace_notifications()
returns table(notification_id uuid, order_id uuid, title text, body text, created_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = ''
as $function$
  select n.id, n.order_id, n.title, n.body, n.created_at, n.read_at
  from public.marketplace_notifications n where n.user_id = auth.uid()
  union all
  select e.id, null::uuid,
    case e.new_status
      when 'approved' then 'Runner application approved'
      when 'rejected' then 'Runner application update'
      when 'pending_review' then 'Runner application resubmitted'
      else 'Changes requested for runner application'
    end,
    case
      when e.new_status = 'approved' then
        'Congratulations! Your ECHO SCRIBE Runner application has been approved. Your account is now active. You can complete your profile, set your availability and start accepting eligible tasks.'
        || case when e.reason is not null then ' Note: ' || e.reason else '' end
      when e.reason is not null then e.reason
      when e.new_status = 'pending_review' then 'Your updated application is back under Admin review.'
      else 'Your application status is now ' || replace(e.new_status, '_', ' ') || '.'
    end,
    e.created_at, e.read_at
  from public.application_review_events e where e.user_id = auth.uid()
  order by created_at desc
  limit 50
$function$;
revoke all on function public.my_marketplace_notifications() from public,anon;
grant execute on function public.my_marketplace_notifications() to authenticated;

-- ============================================================================
-- 6. CROSS-PORTAL RLS, GRANTS & ADMIN DATA ACCESS RPCS
-- ============================================================================

-- Ensure all core portal tables grant SELECT to authenticated with proper RLS
grant select on public.orders to authenticated;
grant select on public.order_assignments to authenticated;
grant select on public.order_offers to authenticated;
grant select on public.runner_tasks to authenticated;
grant select on public.runner_job_offers to authenticated;
grant select on public.handover_events to authenticated;
grant select on public.cancellation_requests to authenticated;
grant select on public.profiles to authenticated;
grant select on public.writer_quotes to authenticated;

-- Ensure Admin & participants can read orders across all statuses
drop policy if exists orders_read_participants_admin on public.orders;
create policy orders_read_participants_admin on public.orders
  for select to authenticated
  using (
    private.is_admin()
    or customer_id = (select auth.uid())
    or exists (select 1 from public.order_assignments a where a.order_id = orders.id and a.writer_id = (select auth.uid()))
    or exists (select 1 from public.order_offers f where f.order_id = orders.id and f.writer_id = (select auth.uid()))
    or exists (select 1 from public.runner_tasks t where t.order_id = orders.id and t.runner_id = (select auth.uid()))
  );

-- Ensure Admin & participants can read runner_tasks
drop policy if exists runner_tasks_read_participants_admin on public.runner_tasks;
create policy runner_tasks_read_participants_admin on public.runner_tasks
  for select to authenticated
  using (
    private.is_admin()
    or runner_id = (select auth.uid())
    or customer_id = (select auth.uid())
    or exists (select 1 from public.order_assignments a where a.order_id = runner_tasks.order_id and a.writer_id = (select auth.uid()))
  );

-- Ensure Admin & participants can read handover_events
drop policy if exists handover_events_read_participants_admin on public.handover_events;
create policy handover_events_read_participants_admin on public.handover_events
  for select to authenticated
  using (
    private.is_admin()
    or customer_id = (select auth.uid())
    or actor_id = (select auth.uid())
    or exists (select 1 from public.order_assignments a where a.order_id = handover_events.order_id and a.writer_id = (select auth.uid()))
    or exists (select 1 from public.runner_tasks t where t.order_id = handover_events.order_id and t.runner_id = (select auth.uid()))
  );

-- Ensure Admin can read profiles & cancellation_requests & order_assignments & order_offers
drop policy if exists profiles_read_owner_admin on public.profiles;
create policy profiles_read_owner_admin on public.profiles
  for select to authenticated using (id = (select auth.uid()) or private.is_admin());

drop policy if exists cancellation_requests_read_owner_admin on public.cancellation_requests;
create policy cancellation_requests_read_owner_admin on public.cancellation_requests
  for select to authenticated using (customer_id = (select auth.uid()) or private.is_admin());

drop policy if exists order_assignments_read_participants_admin on public.order_assignments;
create policy order_assignments_read_participants_admin on public.order_assignments
  for select to authenticated
  using (private.is_admin() or customer_id = (select auth.uid()) or writer_id = (select auth.uid()));

drop policy if exists order_offers_read_participants_admin on public.order_offers;
create policy order_offers_read_participants_admin on public.order_offers
  for select to authenticated
  using (private.is_admin() or writer_id = (select auth.uid()));

-- Admin RPC: List students with auth email, profile details, and order counts
create or replace function public.admin_list_students(p_limit integer default 200, p_offset integer default 0)
returns table (
  user_id uuid,
  full_name text,
  email text,
  phone text,
  institution_name text,
  student_course text,
  student_branch text,
  study_term text,
  campus_name text,
  city text,
  order_count bigint,
  last_order_at timestamptz,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return query
  select p.id as user_id,
         coalesce(nullif(btrim(p.full_name),''), nullif(btrim(u.raw_user_meta_data->>'full_name'),''), split_part(u.email, '@', 1)) as full_name,
         u.email::text,
         p.phone,
         d.institution_name,
         d.student_course,
         d.student_branch,
         d.study_term,
         d.campus_name,
         d.city,
         coalesce(ord.order_count, 0)::bigint,
         ord.last_order_at,
         u.created_at
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.account_profile_details d on d.user_id = u.id
  left join lateral (
    select count(*)::bigint as order_count, max(o.created_at) as last_order_at
    from public.orders o
    where o.customer_id = u.id
  ) ord on true
  where coalesce(ord.order_count, 0) > 0
     or d.student_course is not null
     or exists (select 1 from private.user_roles r where r.user_id = u.id and r.role = 'customer')
     or not exists (select 1 from private.user_roles r where r.user_id = u.id and r.role in ('admin','writer','runner'))
  order by coalesce(ord.last_order_at, u.created_at) desc
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(0, coalesce(p_offset, 0));
end
$function$;
revoke all on function public.admin_list_students(integer,integer) from public,anon;
grant execute on function public.admin_list_students(integer,integer) to authenticated;

-- Admin RPC: Safe masked read of OTP verification events (never exposes code_hash)
create or replace function public.admin_otp_verification_events(p_limit integer default 200, p_offset integer default 0)
returns table (
  id uuid,
  order_id uuid,
  stage public.handover_stage,
  created_by uuid,
  expires_at timestamptz,
  verified_at timestamptz,
  attempts integer,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return query
  select h.id, h.order_id, h.stage, h.created_by, h.expires_at, h.verified_at, h.attempts, h.created_at
  from public.handover_challenges h
  order by h.created_at desc
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(0, coalesce(p_offset, 0));
end
$function$;
revoke all on function public.admin_otp_verification_events(integer,integer) from public,anon;
grant execute on function public.admin_otp_verification_events(integer,integer) to authenticated;

-- Admin RPC: Unified system audit logs reader (covers audit_logs if present)
create or replace function public.admin_system_audit_logs(p_limit integer default 200)
returns table (
  source text,
  record_id text,
  actor_id text,
  action text,
  entity_type text,
  entity_id text,
  details jsonb,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_has_audit_logs boolean;
  v_limit integer := greatest(1, least(coalesce(p_limit, 200), 500));
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select to_regclass('public.audit_logs') is not null into v_has_audit_logs;

  if v_has_audit_logs then
    return query execute $q$
      with combined as (
        select 'system_audit'::text as source,
               coalesce(j->>'id', '')::text as record_id,
               coalesce(j->>'actor_id', j->>'actor', '')::text as actor_id,
               coalesce(j->>'action', 'event')::text as action,
               coalesce(j->>'entity_type', j->>'entity', 'system')::text as entity_type,
               coalesce(j->>'entity_id', '')::text as entity_id,
               coalesce((j->'details'), (j->'metadata'), '{}'::jsonb) as details,
               coalesce((j->>'created_at')::timestamptz, (j->>'time')::timestamptz, now()) as created_at
        from (select to_jsonb(a) as j from public.audit_logs a order by coalesce(to_jsonb(a)->>'created_at', to_jsonb(a)->>'time', '') desc limit $1) raw_audit
        union all
        select 'financial_audit'::text, f.id::text, f.actor_id::text, f.action, f.entity_type, f.entity_id, f.details, f.created_at
        from public.financial_audit_logs f
        union all
        select 'payout_audit'::text, w.id::text, w.actor_id::text, w.action, w.entity_type, w.entity_id::text, w.details, w.created_at
        from public.worker_payout_audit w
        union all
        select 'runner_review'::text, e.id::text, e.admin_id::text, 'runner_application.' || e.new_status, 'delivery_partner_application'::text, e.application_id::text,
               jsonb_strip_nulls(jsonb_build_object('previous_status', e.previous_status, 'new_status', e.new_status, 'reason', e.reason)), e.created_at
        from public.application_review_events e
        union all
        select 'runner_operational'::text, o.id::text, o.admin_id::text, 'runner_status.' || o.new_status, 'runner'::text, o.runner_id::text,
               jsonb_strip_nulls(jsonb_build_object('previous_status', o.previous_status, 'new_status', o.new_status, 'reason', o.reason)), o.created_at
        from public.runner_operational_events o
      )
      select * from combined order by created_at desc limit $1
    $q$ using v_limit;
    return;
  end if;

  return query
  with combined as (
    select 'financial_audit'::text as source, f.id::text as record_id, f.actor_id::text, f.action, f.entity_type, f.entity_id, f.details, f.created_at
    from public.financial_audit_logs f
    union all
    select 'payout_audit'::text, w.id::text, w.actor_id::text, w.action, w.entity_type, w.entity_id::text, w.details, w.created_at
    from public.worker_payout_audit w
    union all
    select 'runner_review'::text, e.id::text, e.admin_id::text, 'runner_application.' || e.new_status, 'delivery_partner_application'::text, e.application_id::text,
           jsonb_strip_nulls(jsonb_build_object('previous_status', e.previous_status, 'new_status', e.new_status, 'reason', e.reason)), e.created_at
    from public.application_review_events e
    union all
    select 'runner_operational'::text, o.id::text, o.admin_id::text, 'runner_status.' || o.new_status, 'runner'::text, o.runner_id::text,
           jsonb_strip_nulls(jsonb_build_object('previous_status', o.previous_status, 'new_status', o.new_status, 'reason', o.reason)), o.created_at
    from public.runner_operational_events o
  )
  select * from combined
  order by created_at desc
  limit v_limit;
end
$function$;
revoke all on function public.admin_system_audit_logs(integer) from public,anon;
grant execute on function public.admin_system_audit_logs(integer) to authenticated;

-- ============================================================================
-- 7. REALTIME PUBLICATION & BACKFILL ELIGIBLE OFFERS
-- ============================================================================

do $$
declare v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'delivery_partner_applications',
      'writer_applications',
      'orders',
      'order_offers',
      'writer_quotes',
      'order_assignments',
      'runner_job_offers',
      'runner_tasks',
      'handover_events',
      'payments',
      'cancellation_requests',
      'refunds',
      'application_review_events',
      'marketplace_notifications'
    ]
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;

-- Backfill any eligible first_pickup or return_pickup job offers
do $$
declare v_order_id uuid;
begin
  for v_order_id in
    select o.id from public.orders o
    where o.status in ('assigned','in_progress','ready_for_collection','out_for_delivery')
      and exists (select 1 from public.order_assignments a where a.order_id = o.id)
      and coalesce(o.total_amount_paise, 0) > 0
      and coalesce(o.advance_percent, 0) > 0
  loop
    perform public.runner_ensure_job_offer(v_order_id);
  end loop;
end $$;
