-- ECHO SCRIBE — End-to-End Notification & Task Workflow DB Verification Harness
-- IMPORTANT: Run ONLY on STAGING (never production) AFTER applying:
--   20261210180000_day4_complete_notifications.sql
--   20261212100000_notification_and_task_workflow_repair.sql
-- Wrapped in BEGIN ... ROLLBACK so zero test records persist.

begin;

do $$
declare
  v_student uuid := '00000000-0000-4000-8000-000000000901';
  v_writer_match uuid := '00000000-0000-4000-8000-000000000902';
  v_writer_unavail uuid := '00000000-0000-4000-8000-000000000903';
  v_writer_pending uuid := '00000000-0000-4000-8000-000000000904';
  v_runner_active uuid := '00000000-0000-4000-8000-000000000905';
  v_runner_pending uuid := '00000000-0000-4000-8000-000000000906';
  v_admin uuid := '00000000-0000-4000-8000-000000000907';
  v_course_id uuid;
  v_term_id uuid;
  v_manual_type_id uuid;
  v_order_id uuid;
  v_quote_id uuid;
  v_offer_id uuid;
  v_cnt integer;
  v_outbox_id uuid;
  v_claimed_runner_fail boolean := false;
  v_double_claim_fail boolean := false;
begin
  select id into v_course_id from public.courses where code = 'BTECH' and active limit 1;
  select id into v_term_id from public.terms where course_id = v_course_id and active limit 1;
  select id into v_manual_type_id from public.manual_types where active limit 1;

  if v_course_id is null or v_term_id is null or v_manual_type_id is null then
    raise exception 'Missing catalogue prerequisites (courses/terms/manual_types)';
  end if;

  insert into auth.users (id, email) values
    (v_student, 'qa-notif-student@echoscribe.test'),
    (v_writer_match, 'qa-notif-writer-ok@echoscribe.test'),
    (v_writer_unavail, 'qa-notif-writer-unavail@echoscribe.test'),
    (v_writer_pending, 'qa-notif-writer-pending@echoscribe.test'),
    (v_runner_active, 'qa-notif-runner-ok@echoscribe.test'),
    (v_runner_pending, 'qa-notif-runner-pending@echoscribe.test'),
    (v_admin, 'qa-notif-admin@echoscribe.test')
  on conflict (id) do nothing;

  insert into private.user_roles (user_id, role) values
    (v_student, 'customer'),
    (v_writer_match, 'writer'),
    (v_writer_unavail, 'writer'),
    (v_runner_active, 'runner'),
    (v_admin, 'admin')
  on conflict do nothing;

  insert into public.writer_applications (
    user_id, full_name, phone, college_name, course, course_names, subject_names,
    weekly_page_capacity, availability, status
  ) values
    (v_writer_match, 'Match Writer', '9000000002', 'IITH', 'B.Tech CSE', array['B.Tech CSE'], array['All Subjects'], 200, null, 'approved'),
    (v_writer_unavail, 'Unavailable Writer', '9000000003', 'IITH', 'B.Tech', array['B.Tech'], array['All'], 200, 'unavailable', 'approved'),
    (v_writer_pending, 'Pending Writer', '9000000004', 'IITH', 'B.Tech', array['B.Tech'], array['All'], 200, 'available', 'pending_verification');

  insert into public.delivery_partner_applications (
    user_id, full_name, phone, college_name, has_own_delivery, wants_echo_network,
    partner_type, coverage_areas, status, operational_status, is_available
  ) values
    (v_runner_active, 'Active Runner', '9000000005', 'IITH', 'No', 'Yes', 'ECHO-appointed', 'Campus', 'approved', 'active', true),
    (v_runner_pending, 'Pending Runner', '9000000006', 'IITH', 'No', 'Yes', 'ECHO-appointed', 'Campus', 'pending_review', 'pending', false);

  -- 1. Student places order -> approved matching writer notified, ineligible writers get 0
  perform set_config('request.jwt.claims', json_build_object('sub', v_student::text, 'role', 'authenticated')::text, true);
  v_order_id := public.create_order_request(
    v_course_id, null, null, v_term_id, null, 'Computer Networks',
    v_manual_type_id, 25, now() + interval '3 days', null, 'Main Gate', 'Clean ink', '[]'::jsonb
  );

  select count(*) into v_cnt
  from public.marketplace_notifications
  where order_id = v_order_id and user_id = v_writer_match and title = 'New eligible work available';
  if v_cnt <> 1 then
    raise exception 'TEST A1 FAILED: Expected 1 notification for matching approved writer, got %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.marketplace_notifications
  where order_id = v_order_id and user_id in (v_writer_unavail, v_writer_pending);
  if v_cnt <> 0 then
    raise exception 'TEST A2 FAILED: Unavailable or pending writer received notification';
  end if;

  select count(*) into v_cnt
  from public.notification_push_outbox
  where order_id = v_order_id and user_id = v_writer_match;
  if v_cnt <> 1 then
    raise exception 'TEST A3 FAILED: Expected 1 push outbox item with order_id for writer, got %', v_cnt;
  end if;

  -- 2. Writer views request & submits quote; Student selects quote; Admin approves COD -> runner offer created
  perform set_config('request.jwt.claims', json_build_object('sub', v_writer_match::text, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.writer_available_requests() r where r.order_id = v_order_id) then
    raise exception 'TEST A4 FAILED: Approved writer with B.Tech CSE and null availability should see request';
  end if;
  v_quote_id := public.writer_submit_quote(v_order_id, 500, 24);

  perform set_config('request.jwt.claims', json_build_object('sub', v_student::text, 'role', 'authenticated')::text, true);
  perform public.customer_select_writer_quote(v_quote_id);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  perform public.admin_approve_order_cod(v_order_id);

  -- Repeated runner_ensure_job_offer must stay idempotent (still 1 offer, 1 notification)
  perform public.runner_ensure_job_offer(v_order_id);

  select count(*) into v_cnt
  from public.runner_job_offers
  where order_id = v_order_id and job_phase = 'first_pickup' and status = 'available';
  if v_cnt <> 1 then
    raise exception 'TEST B1 FAILED: Expected 1 available first_pickup runner job offer after COD approval, got %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.marketplace_notifications
  where order_id = v_order_id and user_id = v_runner_active and title = 'Runner task created';
  if v_cnt <> 1 then
    raise exception 'TEST B2 FAILED: Expected 1 runner task notification for active runner, got %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.marketplace_notifications
  where order_id = v_order_id and user_id = v_runner_pending;
  if v_cnt <> 0 then
    raise exception 'TEST B3 FAILED: Pending runner received runner task notification';
  end if;

  -- 3. Active runner claims job; duplicate/pending claim fails
  select id into v_offer_id from public.runner_job_offers where order_id = v_order_id and job_phase = 'first_pickup';

  perform set_config('request.jwt.claims', json_build_object('sub', v_runner_pending::text, 'role', 'authenticated')::text, true);
  begin
    perform public.runner_claim_job(v_offer_id);
  exception when others then
    v_claimed_runner_fail := true;
  end;
  if not v_claimed_runner_fail then
    raise exception 'TEST B4 FAILED: Pending runner was allowed to claim task';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_runner_active::text, 'role', 'authenticated')::text, true);
  perform public.runner_claim_job(v_offer_id);

  begin
    perform public.runner_claim_job(v_offer_id);
  exception when others then
    v_double_claim_fail := true;
  end;
  if not v_double_claim_fail then
    raise exception 'TEST B5 FAILED: Duplicate claim on claimed job succeeded';
  end if;

  -- 4. Push outbox dead_letter & admin summary
  select id into v_outbox_id from public.notification_push_outbox where order_id = v_order_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform public.complete_push_outbox_item(v_outbox_id, 'dead_letter', 'Permanent test failure');

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.admin_push_outbox_summary() s where s.dead_letter_count >= 1) then
    raise exception 'TEST C1 FAILED: Dead-letter count missing in admin_push_outbox_summary';
  end if;

  raise notice 'ALL NOTIFICATION & TASK REPAIR SQL TESTS PASSED';
end $$;

rollback;
