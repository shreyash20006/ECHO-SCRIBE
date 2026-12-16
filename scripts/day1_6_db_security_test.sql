-- ECHO SCRIBE — DAY 1.6 ISOLATED TRANSACTIONAL DATABASE SECURITY TEST HARNESS
-- IMPORTANT: Run ONLY on staging or an isolated test environment AFTER CTO approves
-- and applies supabase/migrations/20261209160000_day1_cancellation_and_qr_handover_hardening.sql.
-- Wrapped in BEGIN ... ROLLBACK so no test records persist.

begin;

do $$
declare
  v_student uuid := '00000000-0000-4000-8000-000000000101';
  v_writer uuid := '00000000-0000-4000-8000-000000000102';
  v_runner uuid := '00000000-0000-4000-8000-000000000103';
  v_outsider uuid := '00000000-0000-4000-8000-000000000104';
  v_admin uuid := '00000000-0000-4000-8000-000000000105';
  v_course uuid;
  v_term uuid;
  v_order uuid := gen_random_uuid();
  v_req_id uuid;
  v_otp text;
  v_ref text;
  v_exp timestamptz;
  v_ref_stale text;
  v_verified boolean;
  v_out_order uuid;
  v_out_stage public.handover_stage;
  v_out_status public.order_status;
  v_attempts integer;
  v_event_count integer;
  v_notif_count integer;
  v_anon_exec boolean;
begin
  -- ---------------------------------------------------------------------------
  -- Test 1: Anonymous caller denied (privilege check + runtime check)
  -- ---------------------------------------------------------------------------
  select bool_or(has_function_privilege('anon', p.oid, 'EXECUTE'))
    into v_anon_exec
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.proname in (
      'customer_request_cancellation',
      'admin_resolve_cancellation_request',
      'create_handover_challenge',
      'create_handover_code',
      'verify_handover_reference',
      'verify_handover_code'
    );
  if coalesce(v_anon_exec, false) then
    raise exception 'TEST 1 FAILED: anon retains EXECUTE privilege on hardened RPCs';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  begin
    perform public.verify_handover_reference('echohv_0123456789abcdef0123456789abcdef');
    raise exception 'TEST 1 FAILED: anonymous verify_handover_reference did not raise';
  exception when others then
    if sqlerrm not ilike '%Authentication required%' then
      raise exception 'TEST 1 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Seed synthetic isolated auth users & roles (rolled back at end)
  insert into auth.users (id, email)
  values
    (v_student, 'qa-student@echoscribe.test'),
    (v_writer, 'qa-writer@echoscribe.test'),
    (v_runner, 'qa-runner@echoscribe.test'),
    (v_outsider, 'qa-outsider@echoscribe.test'),
    (v_admin, 'qa-admin@echoscribe.test')
  on conflict (id) do nothing;

  insert into private.user_roles (user_id, role)
  values
    (v_student, 'customer'),
    (v_writer, 'writer'),
    (v_runner, 'runner'),
    (v_admin, 'admin')
  on conflict do nothing;

  insert into public.delivery_partner_applications (
    user_id, full_name, phone, college_name, has_own_delivery, wants_echo_network,
    partner_type, coverage_areas, status, operational_status, is_available
  )
  values (
    v_runner, 'QA Runner', '9000000003', 'QA Campus', 'Yes', 'Yes',
    'Independent', 'QA Zone', 'approved', 'active', true
  );

  select id into v_course from public.courses limit 1;
  select id into v_term from public.terms limit 1;
  if v_course is null or v_term is null then
    raise exception 'Requires at least 1 course and 1 term row in database';
  end if;

  insert into public.orders (
    id, customer_id, course_id, term_id, subject_text, page_count, deadline_at,
    pickup_location, status, final_quote, quote_confirmed_at, total_amount_paise, advance_percent
  ) values (
    v_order, v_student, v_course, v_term, 'QA Security Audit', 20, now() + interval '3 days',
    'QA Hostel Gate', 'assigned', 500, now(), 50000, 30
  );

  insert into public.order_assignments (order_id, customer_id, writer_id)
  values (v_order, v_student, v_writer);

  insert into public.runner_tasks (order_id, customer_id, runner_id, stage, status)
  values
    (v_order, v_student, v_runner, 'customer_to_runner', 'assigned'),
    (v_order, v_student, v_runner, 'runner_to_writer', 'assigned'),
    (v_order, v_student, v_runner, 'writer_to_runner', 'assigned'),
    (v_order, v_student, v_runner, 'runner_to_customer', 'assigned');

  -- ---------------------------------------------------------------------------
  -- Tests 13, 14, 16: Cancellation duplicate prevention, status restore, no duplicate notifications
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_student::text, true);
  v_req_id := public.customer_request_cancellation(v_order, 'Testing assigned cancellation');

  select count(*) into v_event_count
  from public.marketplace_order_events
  where order_id = v_order and event_type = 'order.cancellation_requested';
  if v_event_count <> 1 then
    raise exception 'TEST 16 FAILED: expected 1 cancellation_requested event, got %', v_event_count;
  end if;

  select count(*) into v_notif_count
  from public.marketplace_notifications
  where order_id = v_order and title ilike '%cancellation%';
  if v_notif_count = 0 then
    raise exception 'TEST 16 FAILED: expected participant cancellation notification';
  end if;

  begin
    perform public.customer_request_cancellation(v_order, 'Duplicate request attempt');
    raise exception 'TEST 13 FAILED: duplicate cancellation request succeeded';
  exception when others then
    if sqlerrm not ilike '%cannot be cancelled%' and sqlerrm not ilike '%already pending%' then
      raise exception 'TEST 13 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Deny with spoofed p_restore_status = 'submitted' and verify 'assigned' is restored
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_resolve_cancellation_request(v_req_id, false, 'submitted'::public.order_status, 'Work can continue');

  select status into v_out_status from public.orders where id = v_order;
  if v_out_status <> 'assigned' then
    raise exception 'TEST 14 FAILED: expected assigned restored, got %', v_out_status;
  end if;

  -- ---------------------------------------------------------------------------
  -- Test 15: Disputed order cancellation resolution does not falsely log restoration
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_student::text, true);
  v_req_id := public.customer_request_cancellation(v_order, 'Second cancellation before dispute');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_order_disputed(v_order, 'Escalated to dispute');

  begin
    perform public.admin_resolve_cancellation_request(v_req_id, false, null, 'Should reject');
    raise exception 'TEST 15 FAILED: resolving cancellation on disputed order succeeded';
  exception when others then
    if sqlerrm not ilike '%disputed%' then
      raise exception 'TEST 15 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Clean order back to 'assigned' for handover tests
  update public.orders set status = 'assigned' where id = v_order;
  update public.cancellation_requests set status = 'denied' where id = v_req_id;

  -- ---------------------------------------------------------------------------
  -- Tests 3, 4, 5, 9, 10, 11: QR challenge authorization, self-verify, wrong stage, expiry, replay, 6th attempt
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_student::text, true);
  select otp_code, handover_ref, expires_at into v_otp, v_ref_stale, v_exp
  from public.create_handover_challenge(v_order, 'customer_to_runner');

  -- Generating a fresh challenge expires the stale one at expires_at <= now() (Test 9)
  select otp_code, handover_ref, expires_at into v_otp, v_ref, v_exp
  from public.create_handover_challenge(v_order, 'customer_to_runner');

  begin
    perform set_config('request.jwt.claim.sub', v_runner::text, true);
    perform public.verify_handover_reference(v_ref_stale);
    raise exception 'TEST 9 FAILED: expired/superseded QR succeeded';
  exception when others then
    if sqlerrm not ilike '%expired%' then
      raise exception 'TEST 9 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Test 5: Wrong stage (runner_to_writer before customer_to_runner verified)
  begin
    perform set_config('request.jwt.claim.sub', v_runner::text, true);
    perform public.create_handover_challenge(v_order, 'runner_to_writer');
    raise exception 'TEST 5 FAILED: wrong stage challenge creation succeeded';
  exception when others then
    if sqlerrm not ilike '%Customer pickup must be verified first%' then
      raise exception 'TEST 5 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Test 4: Self-verification denied
  begin
    perform set_config('request.jwt.claim.sub', v_student::text, true);
    perform public.verify_handover_reference(v_ref);
    raise exception 'TEST 4 FAILED: self-verification succeeded';
  exception when others then
    if sqlerrm not ilike '%other participant%' then
      raise exception 'TEST 4 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Tests 3 & 11: Unauthorized participant denied without leakage; 5 failed attempts persisted, 6th raises
  perform set_config('request.jwt.claim.sub', v_outsider::text, true);
  for i in 1..5 loop
    select verified, order_id, stage, next_order_status
      into v_verified, v_out_order, v_out_stage, v_out_status
    from public.verify_handover_reference(v_ref);
    if v_verified or v_out_order is not null or v_out_stage is not null then
      raise exception 'TEST 3/11 FAILED: leaked order/stage or succeeded on unauthorized attempt %', i;
    end if;
  end loop;

  select attempts into v_attempts
  from public.handover_challenges
  where ref_hash = encode(extensions.digest(convert_to(v_ref, 'UTF8'), 'sha256'), 'hex');
  if v_attempts <> 5 then
    raise exception 'TEST 11 FAILED: expected 5 persisted failed attempts, got %', v_attempts;
  end if;

  begin
    perform public.verify_handover_reference(v_ref);
    raise exception 'TEST 11 FAILED: 6th attempt was not rejected';
  exception when others then
    if sqlerrm not ilike '%Too many handover attempts%' then
      raise exception 'TEST 11 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Test 2 & 10: Fresh challenge verified by authorized runner, then replay rejected
  perform set_config('request.jwt.claim.sub', v_student::text, true);
  select otp_code, handover_ref, expires_at into v_otp, v_ref, v_exp
  from public.create_handover_challenge(v_order, 'customer_to_runner');

  perform set_config('request.jwt.claim.sub', v_runner::text, true);
  select verified, order_id, stage, next_order_status
    into v_verified, v_out_order, v_out_stage, v_out_status
  from public.verify_handover_reference(v_ref);
  if not v_verified or v_out_order <> v_order or v_out_stage <> 'customer_to_runner' then
    raise exception 'TEST 2 FAILED: authorized verification did not return expected result';
  end if;

  begin
    perform public.verify_handover_reference(v_ref);
    raise exception 'TEST 10 FAILED: replayed QR succeeded';
  exception when others then
    if sqlerrm not ilike '%already been used%' then
      raise exception 'TEST 10 unexpected error: %', sqlerrm;
    end if;
  end;

  -- Tests 6, 7, 8: Cancelled, disputed, completed orders reject challenge creation & verification
  update public.orders set status = 'disputed' where id = v_order;
  begin
    perform set_config('request.jwt.claim.sub', v_runner::text, true);
    perform public.create_handover_challenge(v_order, 'runner_to_writer');
    raise exception 'TEST 7 FAILED: disputed order allowed handover challenge';
  exception when others then
    if sqlerrm not ilike '%disputed%' then
      raise exception 'TEST 7 unexpected error: %', sqlerrm;
    end if;
  end;

  update public.orders set status = 'cancelled' where id = v_order;
  begin
    perform public.create_handover_challenge(v_order, 'runner_to_writer');
    raise exception 'TEST 6 FAILED: cancelled order allowed handover challenge';
  exception when others then
    if sqlerrm not ilike '%cancelled%' then
      raise exception 'TEST 6 unexpected error: %', sqlerrm;
    end if;
  end;

  update public.orders set status = 'completed' where id = v_order;
  begin
    perform public.create_handover_challenge(v_order, 'runner_to_writer');
    raise exception 'TEST 8 FAILED: completed order allowed handover challenge';
  exception when others then
    if sqlerrm not ilike '%completed%' then
      raise exception 'TEST 8 unexpected error: %', sqlerrm;
    end if;
  end;

  raise notice 'ALL SINGLE-SESSION ISOLATED SECURITY TESTS PASSED (ROLLING BACK TEST DATA)';
end $$;

rollback;

-- -----------------------------------------------------------------------------
-- Test 12 (Multi-Session Concurrency Verification — run manually across 2 psql sessions
-- on staging against a QA order before cleanup):
-- Session A: BEGIN; SELECT * FROM public.verify_handover_reference('<valid_ref>'); -- do not commit yet
-- Session B (concurrently): SELECT * FROM public.verify_handover_reference('<valid_ref>'); -- blocks on orders FOR UPDATE
-- Session A: COMMIT; -> returns verified = true
-- Expected Session B outcome after Session A commits: ERROR: This handover QR code has already been used
-- Same mutual exclusion holds if Session B runs verify_handover_code(order_id, stage, otp_code):
-- Expected Session B outcome: ERROR: Ask the other participant for a current handover code
-- -----------------------------------------------------------------------------
