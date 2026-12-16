-- ECHO SCRIBE — DAY 4 NOTIFICATION SECURITY & ON-CONFLICT DB VERIFICATION HARNESS
-- IMPORTANT: Run ONLY on STAGING (never production) AFTER applying
-- supabase/migrations/20261210180000_day4_complete_notifications.sql.
-- Wrapped in BEGIN ... ROLLBACK so zero test records persist.

begin;

do $$
declare
  v_student uuid := '00000000-0000-4000-8000-000000000401';
  v_writer uuid := '00000000-0000-4000-8000-000000000402';
  v_runner uuid := '00000000-0000-4000-8000-000000000403';
  v_admin uuid := '00000000-0000-4000-8000-000000000404';
  v_attacker uuid := '00000000-0000-4000-8000-000000000405';
  v_payout_id uuid := gen_random_uuid();
  v_broadcast_id uuid;
  v_token_id uuid;
  v_notif_id uuid;
  v_outbox_count integer;
  v_claimed_count integer;
  v_run1 jsonb;
  v_run2 jsonb;
  v_anon_exec boolean;
  v_auth_exec boolean;
  v_token_col_priv boolean;
begin
  -- 1. Verify privilege boundaries on service-only RPCs and user_push_tokens.token column
  select bool_or(has_function_privilege('anon', p.oid, 'EXECUTE'))
    into v_anon_exec
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.proname in (
      'upsert_push_token',
      'deactivate_push_token',
      'mark_push_token_invalid',
      'claim_pending_push_outbox',
      'complete_push_outbox_item',
      'begin_admin_broadcast_run',
      'finalize_admin_broadcast',
      'resolve_broadcast_audience'
    );
  if coalesce(v_anon_exec, false) then
    raise exception 'TEST 1 FAILED: anon has EXECUTE privilege on protected notification RPCs';
  end if;

  select bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    into v_auth_exec
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.proname in (
      'mark_push_token_invalid',
      'claim_pending_push_outbox',
      'complete_push_outbox_item',
      'begin_admin_broadcast_run',
      'finalize_admin_broadcast',
      'resolve_broadcast_audience'
    );
  if coalesce(v_auth_exec, false) then
    raise exception 'TEST 1 FAILED: authenticated has EXECUTE privilege on service-only RPCs';
  end if;

  select has_column_privilege('authenticated', 'public.user_push_tokens', 'token', 'SELECT')
    into v_token_col_priv;
  if coalesce(v_token_col_priv, false) then
    raise exception 'TEST 1 FAILED: authenticated can SELECT raw user_push_tokens.token';
  end if;

  -- Seed synthetic isolated test users
  insert into auth.users (id, email)
  values
    (v_student, 'qa-d4-student@echoscribe.test'),
    (v_writer, 'qa-d4-writer@echoscribe.test'),
    (v_runner, 'qa-d4-runner@echoscribe.test'),
    (v_admin, 'qa-d4-admin@echoscribe.test'),
    (v_attacker, 'qa-d4-attacker@echoscribe.test')
  on conflict (id) do nothing;

  insert into private.user_roles (user_id, role)
  values
    (v_student, 'customer'),
    (v_writer, 'writer'),
    (v_runner, 'runner'),
    (v_admin, 'admin')
  on conflict do nothing;

  -- 2. Verify non-partial ON CONFLICT for worker_payouts (paid + failed transitions without 42P10)
  insert into public.worker_payouts (id, worker_id, worker_role, cycle_monday, amount, status)
  values (v_payout_id, v_writer, 'writer', date '2026-12-07', 250.00, 'failed');

  insert into public.marketplace_notifications (
    user_id, payout_id, payout_status, title, body, category, source_type, is_essential, action_url
  )
  values (
    v_writer, v_payout_id, 'failed', 'Duplicate check', 'Should ignore duplicate', 'payments', 'worker_payout', true, '/app/writer'
  )
  on conflict (payout_id, user_id, payout_status) do nothing;

  update public.worker_payouts set status = 'paid' where id = v_payout_id;

  select count(*) into v_outbox_count
  from public.marketplace_notifications
  where payout_id = v_payout_id and user_id = v_writer;
  if v_outbox_count <> 2 then
    raise exception 'TEST 2 FAILED: Expected 2 payout notifications (failed + paid), got %', v_outbox_count;
  end if;

  -- 3. Verify non-partial ON CONFLICT for notification_push_outbox (triggered automatically, no 42P10)
  select id into v_notif_id
  from public.marketplace_notifications
  where payout_id = v_payout_id
  limit 1;

  insert into public.notification_push_outbox (
    notification_id, user_id, category, channel_id, title, body, action_url, is_essential
  )
  values (
    v_notif_id, v_writer, 'payments', 'echo_payments', 'Dup', 'Dup', '/app/writer', true
  )
  on conflict (notification_id) do nothing;

  -- 4. Verify FCM token ownership protection & rotation
  perform set_config('request.jwt.claim.sub', v_student::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  v_token_id := public.upsert_push_token('fcm_test_token_owner_0123456789abcdef', 'android', 'device-1', 'Vivo V2225', '1.0');

  perform set_config('request.jwt.claim.sub', v_attacker::text, true);
  begin
    perform public.upsert_push_token('fcm_test_token_owner_0123456789abcdef', 'android', 'device-2', 'Attacker', '1.0');
    raise exception 'TEST 4 FAILED: Cross-user active token takeover succeeded';
  exception when others then
    if sqlerrm not ilike '%another active account%' then
      raise exception 'TEST 4 unexpected error: %', sqlerrm;
    end if;
  end;

  -- 5. Verify service-only mark_push_token_invalid ownership check & outbox claim/backoff
  perform set_config('request.jwt.claim.role', 'service_role', true);
  if public.mark_push_token_invalid(v_token_id, v_attacker, 'unregistered') then
    raise exception 'TEST 5 FAILED: mark_push_token_invalid accepted mismatched user_id';
  end if;
  if not public.mark_push_token_invalid(v_token_id, v_student, 'unregistered') then
    raise exception 'TEST 5 FAILED: mark_push_token_invalid failed for true owner';
  end if;

  select count(*) into v_claimed_count
  from public.claim_pending_push_outbox(50, 180) c
  where c.user_id = v_writer;
  if v_claimed_count < 1 then
    raise exception 'TEST 5 FAILED: Expected claimed outbox items for writer payout';
  end if;

  -- 6. Verify atomic begin_admin_broadcast_run idempotency & payload mismatch
  v_run1 := public.begin_admin_broadcast_run(
    v_admin, 'qa_bc_key_0001', 'students', '{}'::jsonb, 'in_app', 'QA Broadcast', 'QA Body', '/app', 120
  );
  if v_run1->>'action' <> 'execute' then
    raise exception 'TEST 6 FAILED: Expected execute on first broadcast run, got %', v_run1->>'action';
  end if;

  v_run2 := public.begin_admin_broadcast_run(
    v_admin, 'qa_bc_key_0001', 'students', '{}'::jsonb, 'in_app', 'QA Broadcast', 'QA Body', '/app', 120
  );
  if v_run2->>'action' <> 'in_progress' then
    raise exception 'TEST 6 FAILED: Expected in_progress on concurrent duplicate, got %', v_run2->>'action';
  end if;

  v_run2 := public.begin_admin_broadcast_run(
    v_admin, 'qa_bc_key_0001', 'writers', '{}'::jsonb, 'in_app', 'QA Broadcast', 'QA Body', '/app', 120
  );
  if v_run2->>'action' <> 'payload_mismatch' then
    raise exception 'TEST 6 FAILED: Expected payload_mismatch on altered audience, got %', v_run2->>'action';
  end if;

  v_broadcast_id := (v_run1->'broadcast'->>'id')::uuid;
  insert into public.marketplace_notifications (
    user_id, title, body, category, source_type, is_essential, action_url, broadcast_id
  )
  values (
    v_student, 'QA Broadcast', 'QA Body', 'announcements', 'admin_broadcast', false, '/app', v_broadcast_id
  )
  on conflict (broadcast_id, user_id) do nothing;

  perform public.finalize_admin_broadcast(v_broadcast_id, 1, null, false);
end $$;

rollback;
