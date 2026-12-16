import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  deactivateDeviceTokensForUser,
  executeWithRetry,
  resolveNotificationTargetRoute,
  upsertDeviceTokenRecord,
} from '../src/lib/notificationsCore.js';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const repairSql = read('supabase/migrations/20261212100000_notification_and_task_workflow_repair.sql');
const sharedEdgeTs = read('supabase/functions/_shared/notifications.ts');
const dispatchEdgeTs = read('supabase/functions/dispatch-push-notifications/index.ts');
const pushTs = read('src/lib/pushNotifications.ts');
const siteLayoutTsx = read('src/components/SiteLayout.tsx');
const notifCentreTsx = read('src/components/NotificationCentre.tsx');
const workflowsTsx = read('src/pages/Workflows.tsx');
const repairDbTestSql = read('scripts/notification_workflow_repair_db_test.sql');

test('Workflow A (Student -> Writer): unified matching, null-safe availability, course/subject normalization, and idempotency', () => {
  assert.match(repairSql, /create or replace function private\.normalize_course_alias/i);
  assert.match(repairSql, /create or replace function private\.writer_matches_order/i);
  assert.match(repairSql, /coalesce\(nullif\(lower\(btrim\(v_writer\.availability\)\), ''\), 'available'\) = 'unavailable'/i);
  assert.match(repairSql, /position\(v_course_code in norm\.tok\) > 0/i);
  assert.match(repairSql, /position\(v_subject_name in norm\.tok\) > 0/i);
  assert.match(repairSql, /if p_writer_id = v_order\.customer_id then\s+return false;/i);

  // Both writer_available_requests and create_marketplace_event_notifications reuse private.writer_matches_order
  assert.match(repairSql, /writer_available_requests\(\)[\s\S]*private\.writer_matches_order\(auth\.uid\(\), o\.id\)/i);
  assert.match(repairSql, /new\.event_type = 'order\.submitted'[\s\S]*private\.writer_matches_order\(r\.user_id, new\.order_id\)/i);
  assert.match(repairSql, /'\/app\/writer\?order=' \|\| new\.order_id/i);
  assert.match(repairSql, /on conflict \(event_id, user_id\) do nothing/i);
});

test('Workflow B (Writer -> Runner): COD & advance-paid task generation, atomic claim, Realtime RLS, and duplicate prevention', () => {
  assert.match(repairSql, /create or replace function private\.order_cleared_for_runner_dispatch/i);
  assert.match(repairSql, /v_order\.payment_mode = 'cod' and v_order\.cod_approved = true/i);
  assert.match(repairSql, /after update of status, cod_approved, payment_mode on public\.orders/i);
  assert.match(repairSql, /admin_approve_order_cod[\s\S]*perform public\.runner_ensure_job_offer\(p_order_id\)/i);
  assert.match(repairSql, /runner_claim_job[\s\S]*from public\.runner_job_offers\s+where id = p_offer_id and status = 'available'\s+for update/i);
  assert.match(repairSql, /runner_claim_job[\s\S]*private\.order_cleared_for_runner_dispatch\(v_order\.id\)/i);

  // Runner job offers RLS enables Realtime without exposing PII, and offer trigger prevents duplicate events
  assert.match(repairSql, /create policy runner_job_offers_active_runner_read on public\.runner_job_offers[\s\S]*status = 'available'[\s\S]*d\.operational_status = 'active'/i);
  assert.match(repairSql, /after insert or update of status on public\.runner_job_offers/i);
  assert.match(repairSql, /e\.event_type = 'runner_job\.available'[\s\S]*e\.event_details->>'offer_id' = new\.id::text/i);
  assert.match(repairSql, /'\/app\/runner\?order=' \|\| new\.order_id/i);
});

test('Push outbox & dispatcher: order_id payload, invalid token cleanup, 401 OAuth refresh, retry backoff, and dead_letter', async () => {
  assert.match(repairSql, /add column if not exists order_id uuid/i);
  assert.match(repairSql, /add column if not exists dead_lettered_at timestamptz/i);
  assert.match(repairSql, /'pending', 'processing', 'sent', 'skipped', 'failed', 'dead_letter'/i);
  assert.match(repairSql, /create or replace function public\.admin_push_outbox_summary/i);
  assert.match(repairSql, /create or replace function public\.admin_requeue_dead_letter_push/i);

  // Strict SQL security
  assert.equal(/disable\s+row\s+level\s+security/i.test(repairSql), false);
  for (const fnSig of [
    'private.writer_matches_order(uuid, uuid)',
    'private.order_cleared_for_runner_dispatch(uuid)',
    'public.runner_ensure_job_offer(uuid)',
    'public.log_runner_job_offer_event()',
    'public.create_marketplace_event_notifications()',
    'public.enqueue_push_for_marketplace_notification()',
  ]) {
    const esc = fnSig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(repairSql, new RegExp(`revoke all on function ${esc} from public, anon, authenticated;`, 'i'));
  }

  // Dispatcher & shared FCM checks
  assert.match(sharedEdgeTs, /export function clearFcmAccessTokenCache/);
  assert.match(sharedEdgeTs, /order_id: String\(params\.orderId \|\| ""\)/);
  assert.match(sharedEdgeTs, /const authExpired = resp\.status === 401/);
  assert.match(sharedEdgeTs, /const permanentFailure =/);
  assert.match(dispatchEdgeTs, /orderId: row\.order_id/);
  assert.match(dispatchEdgeTs, /attemptRes\.authExpired[\s\S]*clearFcmAccessTokenCache\(\)[\s\S]*getFcmAccessToken\(sa, true\)/);
  assert.match(dispatchEdgeTs, /else if \(allInvalidTokens\)/);
  assert.match(dispatchEdgeTs, /anyPermanentFailure \? "dead_letter" : "failed"/);

  // Simulated retry & token ownership lifecycle
  let attempts = 0;
  const retryRes = await executeWithRetry(
    async n => {
      attempts = n;
      if (n < 3) return { ok: false, retryable: true, error: 'FCM 503' };
      return { ok: true, retryable: false, messageId: 'projects/echo-scribe-c43d2/messages/ok' };
    },
    { maxAttempts: 4, baseDelayMs: 1, sleep: async () => {} },
  );
  assert.equal(retryRes.ok, true);
  assert.equal(attempts, 3);

  let tokens = upsertDeviceTokenRecord([], { userId: 'u-writer', token: 'fcm-token-writer-1234567890', deviceId: 'dev-1' });
  tokens = deactivateDeviceTokensForUser(tokens, { userId: 'u-writer', deviceId: 'dev-1' });
  assert.equal(tokens[0].is_active, false);
});

test('Android & Frontend push lifecycle: live role updates, resume tap drain, logout unregister, and COD UI state', () => {
  assert.match(pushTs, /let latestRoles:\s*string\[\] = \[\]/);
  assert.match(pushTs, /let latestOnNavigate:/);
  assert.match(pushTs, /export async function drainPendingPushTapAction/);
  assert.match(pushTs, /PushNotifications\.unregister\(\)/);
  assert.match(siteLayoutTsx, /drainPendingPushTapAction/);
  assert.match(notifCentreTsx, /echo:marketplace-refresh/);
  assert.match(workflowsTsx, /echo:marketplace-refresh/);
  assert.match(workflowsTsx, /Pay on delivery approved/);

  // Verify notification routes resolve cleanly for Writer & Runner after roles load
  assert.equal(
    resolveNotificationTargetRoute({ action_url: '/app/writer?order=ord-1', order_id: 'ord-1' }, ['writer']),
    '/app/writer?order=ord-1',
  );
  assert.equal(
    resolveNotificationTargetRoute({ action_url: '/app/runner?order=ord-2', order_id: 'ord-2' }, ['runner']),
    '/app/runner?order=ord-2',
  );
  // Unauthorized user cannot follow /app/writer notification
  assert.equal(
    resolveNotificationTargetRoute({ action_url: '/app/writer?order=ord-1', order_id: 'ord-1' }, ['customer']),
    '/app/orders',
  );
});

test('SQL DB integration rollback test script covers writer notifications, COD runner tasks, concurrency, and RLS', () => {
  assert.match(repairDbTestSql, /begin;/i);
  assert.match(repairDbTestSql, /rollback;/i);
  assert.match(repairDbTestSql, /writer_available_requests/i);
  assert.match(repairDbTestSql, /admin_approve_order_cod/i);
  assert.match(repairDbTestSql, /runner_claim_job/i);
  assert.match(repairDbTestSql, /dead_letter/i);
  assert.match(repairDbTestSql, /admin_push_outbox_summary/i);
});
