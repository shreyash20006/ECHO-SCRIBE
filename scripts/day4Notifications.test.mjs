import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  chunkArray,
  computeUnreadCount,
  deactivateDeviceTokensForUser,
  executeWithRetry,
  mapOrderEventToNotificationSpec,
  markAllReadInList,
  markReadInList,
  NOTIFICATION_CHANNELS,
  paginateNotifications,
  resolveBroadcastAudienceTargets,
  resolveNotificationChannelId,
  resolveNotificationTargetRoute,
  sanitizeInternalActionUrl,
  shouldDeliverChannelForPreference,
  upsertDeviceTokenRecord,
  validateBroadcastInput,
} from '../src/lib/notificationsCore.js';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const migrationSql = read('supabase/migrations/20261210180000_day4_complete_notifications.sql');
const sharedEdgeTs = read('supabase/functions/_shared/notifications.ts');
const broadcastEdgeTs = read('supabase/functions/admin-broadcast/index.ts');
const dispatchEdgeTs = read('supabase/functions/dispatch-push-notifications/index.ts');
const dispatcherSetupMd = read('supabase/DAY4_PUSH_DISPATCHER_SETUP.md');
const siteLayoutTsx = read('src/components/SiteLayout.tsx');
const notifCentreTsx = read('src/components/NotificationCentre.tsx');
const prefsPanelTsx = read('src/components/NotificationPreferencesPanel.tsx');
const broadcastPanelTsx = read('src/components/AdminBroadcastCentre.tsx');
const pushTs = read('src/lib/pushNotifications.ts');
const manifestXml = read('android/app/src/main/AndroidManifest.xml');
const mainActivityJava = read('android/app/src/main/java/shop/echoscribe/app/MainActivity.java');
const echoPushPluginJava = read('android/app/src/main/java/shop/echoscribe/app/EchoPushConfigPlugin.java');

test('1. Recipient authorization, strict RLS, ACLs, and zero PII leakage in notification SQL', () => {
  assert.equal(/disable\s+row\s+level\s+security/i.test(migrationSql), false);
  assert.match(migrationSql, /alter table public\.notification_preferences enable row level security/i);
  assert.match(migrationSql, /alter table public\.user_push_tokens enable row level security/i);
  assert.match(migrationSql, /alter table public\.admin_broadcasts enable row level security/i);
  assert.match(migrationSql, /alter table public\.admin_broadcast_deliveries enable row level security/i);
  assert.match(migrationSql, /alter table public\.notification_push_outbox enable row level security/i);
  assert.match(migrationSql, /revoke all on public\.notification_push_outbox from public, anon, authenticated/i);

  assert.match(migrationSql, /admin_broadcasts_read_admin[\s\S]*private\.is_admin\(\)/i);
  assert.match(migrationSql, /user_push_tokens_owner_select[\s\S]*user_id\s*=\s*\(select auth\.uid\(\)\)/i);
  assert.match(migrationSql, /notification_preferences_owner_select[\s\S]*user_id\s*=\s*\(select auth\.uid\(\)\)/i);

  // Direct client writes and raw FCM token column reads are revoked on user_push_tokens
  assert.match(migrationSql, /revoke all on public\.user_push_tokens from public, anon, authenticated;/i);
  assert.match(migrationSql, /drop policy if exists user_push_tokens_owner_insert on public\.user_push_tokens;/i);
  assert.match(migrationSql, /drop policy if exists user_push_tokens_owner_update on public\.user_push_tokens;/i);
  assert.match(migrationSql, /drop policy if exists user_push_tokens_owner_delete on public\.user_push_tokens;/i);
  const tokenGrantMatch = migrationSql.match(/grant select \(([\s\S]*?)\) on public\.user_push_tokens to authenticated;/i);
  assert.ok(tokenGrantMatch, 'Expected column-level SELECT grant on user_push_tokens');
  assert.equal(/\btoken\b/i.test(tokenGrantMatch[1]), false, 'Raw FCM token column must not be selectable by authenticated users');

  for (const fnSig of [
    'public.get_my_notification_preferences()',
    'public.update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean)',
    'public.upsert_push_token(text, text, text, text, text)',
    'public.deactivate_push_token(text, text)',
    'public.my_marketplace_notifications_page(integer, integer, boolean)',
    'public.mark_marketplace_notification_read(uuid)',
    'public.mark_all_marketplace_notifications_read()',
  ]) {
    const escaped = fnSig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(migrationSql, new RegExp(`revoke all on function ${escaped} from public, anon;`, 'i'));
    assert.match(migrationSql, new RegExp(`grant execute on function ${escaped} to authenticated;`, 'i'));
  }

  for (const srvSig of [
    'public.mark_push_token_invalid(uuid, uuid, text)',
    'public.notification_actor_is_admin(uuid)',
    'public.claim_pending_push_outbox(integer, integer)',
    'public.complete_push_outbox_item(uuid, text, text)',
    'public.begin_admin_broadcast_run(uuid, text, text, jsonb, text, text, text, text, integer)',
    'public.finalize_admin_broadcast(uuid, integer, text, boolean)',
    'public.resolve_broadcast_audience(text, jsonb)',
  ]) {
    const escaped = srvSig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(migrationSql, new RegExp(`revoke all on function ${escaped} from public, anon, authenticated;`, 'i'));
    assert.match(migrationSql, new RegExp(`grant execute on function ${escaped} to service_role;`, 'i'));
  }

  // Payout notifications must never include UTR or bank account details in notification text
  const payoutFn = migrationSql.slice(
    migrationSql.indexOf('create or replace function public.notify_worker_payout_processed'),
    migrationSql.indexOf('drop trigger if exists worker_payout_paid_notification'),
  );
  assert.doesNotMatch(payoutFn, /utr_reference|account_number|ifsc_code|upi_id/i);
  assert.match(payoutFn, /Payout processed/);
  assert.match(payoutFn, /Payout transfer failed/);
  assert.match(payoutFn, /Payout request rejected/);
});

test('2. Broadcast audience targeting accurately filters roles, approval status, and custom criteria', () => {
  const users = [
    { user_id: 'u-stu-1', roles: ['customer'], student_course: 'B.Pharm', city: 'Pune' },
    { user_id: 'u-stu-2', roles: [], student_course: 'B.Tech', city: 'Mumbai' },
    { user_id: 'u-wri-app', roles: ['writer'], is_approved_writer: true, city: 'Pune' },
    { user_id: 'u-wri-pen', roles: ['writer'], is_approved_writer: false, city: 'Pune' },
    { user_id: 'u-run-app', roles: ['runner'], is_approved_runner: true, city: 'Pune' },
    { user_id: 'u-run-sus', roles: ['runner'], is_approved_runner: false, city: 'Delhi' },
    { user_id: 'u-adm-1', roles: ['admin'], city: 'Pune' },
    { user_id: 'u-del-1', roles: ['customer'], deleted: true, city: 'Pune' },
  ];

  assert.deepEqual(
    resolveBroadcastAudienceTargets({ audienceType: 'all_users', users }).map(u => u.user_id),
    ['u-stu-1', 'u-stu-2', 'u-wri-app', 'u-wri-pen', 'u-run-app', 'u-run-sus', 'u-adm-1'],
  );
  assert.deepEqual(
    resolveBroadcastAudienceTargets({ audienceType: 'students', users }).map(u => u.user_id),
    ['u-stu-1', 'u-stu-2'],
  );
  assert.deepEqual(
    resolveBroadcastAudienceTargets({ audienceType: 'approved_writers', users }).map(u => u.user_id),
    ['u-wri-app'],
  );
  assert.deepEqual(
    resolveBroadcastAudienceTargets({ audienceType: 'approved_runners', users }).map(u => u.user_id),
    ['u-run-app'],
  );
  assert.deepEqual(
    resolveBroadcastAudienceTargets({ audienceType: 'admins', users }).map(u => u.user_id),
    ['u-adm-1'],
  );
  assert.deepEqual(
    resolveBroadcastAudienceTargets({
      audienceType: 'custom_filter',
      audienceFilter: { role: 'student', course: 'b.pharm', city: 'pune' },
      users,
    }).map(u => u.user_id),
    ['u-stu-1'],
  );
});

test('3. Non-partial ON CONFLICT unique indexes & atomic idempotency prevent PostgreSQL 42P10 and duplicates', () => {
  const indexSpecs = [
    ['idx_marketplace_notifications_payout_user', /on public\.marketplace_notifications\(payout_id, user_id, payout_status\);/i],
    ['idx_marketplace_notifications_app_review_user', /on public\.marketplace_notifications\(application_review_event_id, user_id\);/i],
    ['idx_marketplace_notifications_broadcast_user', /on public\.marketplace_notifications\(broadcast_id, user_id\);/i],
    ['idx_notification_push_outbox_notification', /on public\.notification_push_outbox\(notification_id\);/i],
  ];

  for (const [idxName, expectedDef] of indexSpecs) {
    const start = migrationSql.indexOf(`create unique index if not exists ${idxName}`);
    assert.ok(start >= 0, `Missing unique index ${idxName}`);
    const stmt = migrationSql.slice(start, migrationSql.indexOf(';', start) + 1);
    assert.match(stmt, expectedDef, `Unexpected definition for ${idxName}`);
    assert.equal(/\bwhere\b/i.test(stmt), false, `Index ${idxName} must be non-partial for ON CONFLICT compatibility`);
  }

  assert.match(migrationSql, /idempotency_key text not null unique/i);
  assert.match(migrationSql, /on conflict \(event_id, user_id\) do nothing/i);
  assert.match(migrationSql, /on conflict \(payout_id, user_id, payout_status\) do nothing/i);
  assert.match(migrationSql, /on conflict \(application_review_event_id, user_id\) do nothing/i);
  assert.match(migrationSql, /on conflict \(notification_id\) do nothing/i);

  assert.match(broadcastEdgeTs, /begin_admin_broadcast_run/);
  assert.match(broadcastEdgeTs, /finalize_admin_broadcast/);
  assert.match(broadcastEdgeTs, /idempotent_replay: true/);
  assert.match(broadcastEdgeTs, /action === "payload_mismatch"/);
  assert.match(broadcastEdgeTs, /action === "in_progress"/);
  assert.match(broadcastEdgeTs, /marketplace_notifications\?on_conflict=broadcast_id,user_id/);
  assert.match(broadcastEdgeTs, /resolution=merge-duplicates,return=minimal/);
});

test('4. Failed payments, intermediate payment states, and rejected/expired artifacts never trigger notifications', () => {
  for (const blocked of [
    'payment.created',
    'payment.pending',
    'payment.authorized',
    'payment.failed',
    'writer_quote.rejected',
    'writer_offer.expired',
    'order.cancellation_approved',
  ]) {
    assert.deepEqual(mapOrderEventToNotificationSpec(blocked), { emit: false, recipients: [] });
    assert.match(migrationSql, new RegExp(blocked.replace('.', '\\.')));
  }
});

test('5. All automatic order, payout, offer, runner reassignment & application notifications map accurately', () => {
  const placed = mapOrderEventToNotificationSpec('order.submitted');
  assert.equal(placed.emit, true);
  assert.deepEqual(placed.recipients.map(r => [r.role, r.title]), [
    ['student', 'Order placed'],
    ['eligible_writer', 'New eligible work available'],
    ['admin', 'New order request'],
  ]);

  assert.deepEqual(
    mapOrderEventToNotificationSpec('order.assigned').recipients.map(r => [r.role, r.title]),
    [
      ['student', 'Writer assigned'],
      ['assigned_writer', 'Writer assigned'],
      ['admin', 'Writer assigned'],
    ],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('payment.captured').recipients.map(r => [r.role, r.title]),
    [
      ['student', 'Payment confirmed'],
      ['admin', 'Payment confirmed'],
    ],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('runner_job.available', { job_phase: 'first_pickup' }).recipients.map(r => [r.role, r.title]),
    [['eligible_runner', 'Runner task created']],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('handover.verified', { stage: 'customer_to_runner' }).recipients.map(r => [r.role, r.title]),
    [
      ['student', 'Pickup completed'],
      ['assigned_writer', 'Pickup completed'],
    ],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('order.ready_for_collection').recipients.map(r => [r.role, r.title]),
    [
      ['student', 'Manual completed'],
      ['assigned_runner', 'Manual completed'],
    ],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('handover.verified', { stage: 'runner_to_customer' }).recipients.map(r => [r.role, r.title]),
    [
      ['student', 'Delivery completed'],
      ['assigned_writer', 'Delivery completed'],
    ],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('order.completed').recipients.map(r => [r.role, r.title]),
    [
      ['student', 'Order completed'],
      ['assigned_writer', 'Order completed'],
      ['assigned_runner', 'Order completed'],
    ],
  );

  assert.deepEqual(
    mapOrderEventToNotificationSpec('worker_payout.paid').recipients.map(r => [r.role, r.title]),
    [['paid_worker', 'Payout processed']],
  );

  for (const expectedTitle of [
    'Order placed',
    'New eligible work available',
    'Writer assigned',
    'Payment confirmed',
    'Runner task created',
    'Runner task assigned',
    'Pickup completed',
    'Manual completed',
    'Delivery completed',
    'Order completed',
    'Payout processed',
    'Payout transfer failed',
    'Payout request rejected',
    'Runner application approved',
    'Runner application resubmitted',
    'Writer application approved',
  ]) {
    assert.ok(migrationSql.includes(`'${expectedTitle}'`), `Missing SQL notification title: ${expectedTitle}`);
  }

  // Runner reassignment trigger & offer filtering
  assert.match(migrationSql, /after insert or update of status, runner_id on public\.runner_tasks/i);
  assert.match(migrationSql, /'runner_changed'/i);
  assert.match(migrationSql, /'offer_id'/i);
  assert.match(migrationSql, /f\.status = 'offered'[\s\S]*f\.expires_at > now\(\)[\s\S]*\(v_offer_id is null or f\.id = v_offer_id\)/i);

  // Payout trigger handles insert + status update across paid/failed/rejected
  assert.match(migrationSql, /after insert or update of status on public\.worker_payouts/i);
  assert.match(migrationSql, /if new\.status not in \('paid', 'failed', 'rejected'\)/i);

  // Application review transitions status & role BEFORE inserting notification/event rows
  const runnerReviewFn = migrationSql.slice(
    migrationSql.indexOf('create or replace function public.admin_review_delivery_application'),
    migrationSql.indexOf('create or replace function public.runner_resubmit_application'),
  );
  assert.ok(
    runnerReviewFn.indexOf('update public.delivery_partner_applications') < runnerReviewFn.indexOf('insert into public.application_review_events'),
    'Runner review must transition application state before inserting review event',
  );
  assert.ok(
    runnerReviewFn.indexOf('insert into private.user_roles') < runnerReviewFn.indexOf('insert into public.marketplace_notifications'),
    'Runner review must assign role before emitting notification',
  );

  const writerReviewFn = migrationSql.slice(
    migrationSql.indexOf('create or replace function public.admin_review_writer_application'),
    migrationSql.indexOf('-- 12. Account deletion lifecycle'),
  );
  assert.ok(
    writerReviewFn.indexOf('update public.writer_applications') < writerReviewFn.indexOf('insert into public.marketplace_notifications'),
    'Writer review must update application status before emitting notification',
  );

  // Runner resubmission notifies Admins, not the applicant, and fallback query excludes pending_review & dedupes
  const resubmitFn = migrationSql.slice(
    migrationSql.indexOf('create or replace function public.runner_resubmit_application'),
    migrationSql.indexOf('create or replace function public.admin_review_writer_application'),
  );
  assert.match(resubmitFn, /where r\.role = 'admin'[\s\S]*and r\.user_id is distinct from v_app\.user_id/i);
  assert.match(resubmitFn, /\/admin\/runner-applications\//);
  assert.match(migrationSql, /e\.new_status in \('approved', 'rejected', 'changes_requested', 'pending_review'\)/i);
  assert.match(migrationSql, /not exists \([\s\S]*mn\.application_review_event_id = e\.id/i);
});

test('6. Read/unread counts, single mark read, mark all read, and pagination work deterministically', () => {
  const sample = Array.from({ length: 25 }, (_, i) => ({
    notification_id: `n-${i + 1}`,
    order_id: `o-${i + 1}`,
    title: `Update ${i + 1}`,
    body: 'Body',
    created_at: new Date(Date.now() - i * 1000).toISOString(),
    read_at: i % 3 === 0 ? '2026-12-10T10:00:00.000Z' : null,
  }));

  assert.equal(computeUnreadCount(sample), 16);

  const afterOne = markReadInList(sample, 'n-2', '2026-12-10T11:00:00.000Z');
  assert.equal(computeUnreadCount(afterOne), 15);
  assert.equal(afterOne[1].read_at, '2026-12-10T11:00:00.000Z');

  const page2 = paginateNotifications(afterOne, 2, 10);
  assert.equal(page2.page, 2);
  assert.equal(page2.totalPages, 3);
  assert.equal(page2.items.length, 10);
  assert.equal(page2.items[0].notification_id, 'n-11');

  const afterAll = markAllReadInList(afterOne, '2026-12-10T12:00:00.000Z');
  assert.equal(computeUnreadCount(afterAll), 0);
  assert.match(notifCentreTsx, /mark_all_marketplace_notifications_read/);
  assert.match(notifCentreTsx, /my_marketplace_notifications_page/);
});

test('7 & 8. Multi-device FCM tokens, ownership protection, invalidation scoping, and deletion cleanup', () => {
  let tokens = [];
  tokens = upsertDeviceTokenRecord(tokens, {
    userId: 'user-a',
    token: 'fcm_token_device_one_abcdefghijklmnopqrstuvwxyz',
    deviceId: 'vivo-v2225-1',
  });
  tokens = upsertDeviceTokenRecord(tokens, {
    userId: 'user-a',
    token: 'fcm_token_device_two_abcdefghijklmnopqrstuvwxyz',
    deviceId: 'pixel-9-2',
  });
  assert.equal(tokens.filter(t => t.user_id === 'user-a' && t.is_active).length, 2);

  tokens = deactivateDeviceTokensForUser(tokens, {
    userId: 'user-a',
    token: 'fcm_token_device_one_abcdefghijklmnopqrstuvwxyz',
  });
  assert.equal(tokens.find(t => t.device_id === 'vivo-v2225-1')?.is_active, false);
  assert.equal(tokens.find(t => t.device_id === 'pixel-9-2')?.is_active, true);

  // SQL ownership check blocks cross-user takeover of active tokens seen recently
  assert.match(migrationSql, /Push token is currently registered to another active account/);
  assert.match(migrationSql, /invalid_reason = 'token_rotated'/);
  assert.match(migrationSql, /where id = p_token_id[\s\S]*and user_id = p_expected_user_id[\s\S]*and is_active = true/i);
  assert.match(migrationSql, /account_deletion_deactivate_push_tokens/);
  assert.match(migrationSql, /invalid_reason = 'account_deletion_requested'/);

  // Edge Functions pass p_token_id & p_expected_user_id (never raw token string)
  assert.match(dispatchEdgeTs, /mark_push_token_invalid[\s\S]*p_token_id[\s\S]*p_expected_user_id/);
  assert.match(broadcastEdgeTs, /mark_push_token_invalid[\s\S]*p_token_id[\s\S]*p_expected_user_id/);

  // Ensure FCM error inspection checks details[].errorCode and does NOT blanket-invalidate HTTP 404
  assert.match(sharedEdgeTs, /detailErrorCodes\.includes\("UNREGISTERED"\)/);
  assert.match(sharedEdgeTs, /detailErrorCodes\.includes\("SENDER_ID_MISMATCH"\)/);
  assert.equal(/\|\|\s*resp\.status\s*===\s*404/.test(sharedEdgeTs), false);

  // Ensure logout runs deactivatePushTokenOnLogout BEFORE signOutAndRedirect so JWT is valid
  const signOutFn = siteLayoutTsx.slice(siteLayoutTsx.indexOf('export async function signOut'));
  assert.ok(signOutFn.indexOf('deactivatePushTokenOnLogout') < signOutFn.indexOf('signOutAndRedirect'));
  assert.match(pushTs, /deactivate_push_token/);
});

test('9. Broadcast authorization, CORS, payload allowlist, filter validation & zero email leakage', () => {
  assert.match(sharedEdgeTs, /https:\/\/echo-scribe-seven\.vercel\.app/);
  assert.match(sharedEdgeTs, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(sharedEdgeTs, /export class ServiceHttpError/);
  assert.match(sharedEdgeTs, /export function redactEmails/);

  assert.match(broadcastEdgeTs, /notification_actor_is_admin/);
  assert.match(broadcastEdgeTs, /Administrator access required\./);
  assert.match(broadcastEdgeTs, /ALLOWED_PAYLOAD_KEYS/);
  assert.match(broadcastEdgeTs, /Unsupported payload field/);
  assert.match(broadcastEdgeTs, /validateAndNormalizeAudienceFilter/);
  assert.match(broadcastEdgeTs, /sanitizeBroadcastSummary/);
  assert.match(broadcastEdgeTs, /redactEmails/);
  assert.doesNotMatch(broadcastEdgeTs, /err\.message\s*,\s*500/);

  assert.match(dispatchEdgeTs, /isAuthorizedInternalCall/);
  assert.match(dispatchEdgeTs, /constantTimeEqual/);
  assert.match(dispatchEdgeTs, /Server authorization required/);
  assert.doesNotMatch(dispatchEdgeTs, /err instanceof Error \? err\.message/);

  // SQL filter sanitization in resolve_broadcast_audience
  assert.match(migrationSql, /Unsupported role filter/);
  assert.match(migrationSql, /strpos\(lower\(ub\.student_course\), v_filter_course\) > 0/);
  assert.match(migrationSql, /strpos\(lower\(ub\.user_city\), v_filter_city\) > 0/);

  assert.equal(
    validateBroadcastInput({ title: 'A', body: 'Hello', audienceType: 'students', channel: 'in_app' }),
    'Title must be between 2 and 140 characters.',
  );
  assert.equal(
    validateBroadcastInput({
      title: 'Maintenance',
      body: 'Scheduled tonight',
      audienceType: 'all_users',
      channel: 'in_app',
      actionUrl: 'https://evil.example/phish',
    }),
    'Destination route must be an allowed internal ECHO SCRIBE path (for example /app/orders or /app/runner).',
  );
  assert.equal(
    validateBroadcastInput({
      title: 'Exam Week Extended Hours',
      body: 'Runners are available until 10 PM across campus.',
      audienceType: 'custom_filter',
      audienceFilter: { role: 'student', course: 'B.Pharm%', city: 'Pune' },
      channel: 'push_and_in_app',
    }),
    'Course filter cannot contain wildcard (% _ \\) or control characters.',
  );
  assert.equal(
    validateBroadcastInput({
      title: 'Exam Week Extended Hours',
      body: 'Runners are available until 10 PM across campus.',
      audienceType: 'custom_filter',
      audienceFilter: { role: 'student', course: 'B.Pharm', city: 'Pune' },
      channel: 'push_and_in_app',
      actionUrl: '/app/orders',
      idempotencyKey: 'bc_1700000000_abcd1234',
    }),
    null,
  );
});

test('10. Automatic push dispatcher, outbox lease recovery, OAuth-before-claim, chunking & retry backoff', async () => {
  assert.equal(chunkArray([1, 2, 3, 4, 5], 2).length, 3);

  // Automatic pg_net + Vault + pg_cron dispatcher & setup documentation
  assert.match(migrationSql, /create or replace function private\.invoke_push_dispatcher/i);
  assert.match(migrationSql, /vault\.decrypted_secrets/);
  assert.match(migrationSql, /echo_supabase_url/);
  assert.match(migrationSql, /echo_push_dispatch_secret/);
  assert.match(migrationSql, /notification_push_outbox_async_dispatch/);
  assert.match(migrationSql, /echo-dispatch-push-outbox/);
  assert.match(dispatcherSetupMd, /Database.*Webhooks/i);
  assert.match(dispatcherSetupMd, /echo_push_dispatch_secret/);

  // Outbox lease & backoff SQL
  assert.match(migrationSql, /processing_started_at timestamptz/);
  assert.match(migrationSql, /next_attempt_at timestamptz/);
  assert.match(migrationSql, /max_attempts integer/);
  assert.match(migrationSql, /for update skip locked/i);
  assert.match(migrationSql, /complete_push_outbox_item/);
  assert.match(migrationSql, /30 \* power\(2,/i);

  // dispatch-push-notifications gets OAuth token BEFORE claiming outbox rows & chunks userIds <= 50
  assert.ok(
    dispatchEdgeTs.indexOf('getFcmAccessToken(sa)') < dispatchEdgeTs.indexOf('claim_pending_push_outbox'),
    'Must mint FCM OAuth token before claiming push outbox rows',
  );
  assert.match(dispatchEdgeTs, /chunkArray\(userIds,\s*50\)/);
  assert.match(dispatchEdgeTs, /complete_push_outbox_item/);
  assert.match(broadcastEdgeTs, /chunkArray\(userIds,\s*50\)/);

  let transientAttempts = 0;
  const recovered = await executeWithRetry(
    async () => {
      transientAttempts += 1;
      if (transientAttempts < 3) {
        return { ok: false, retryable: true, error: 'HTTP 503' };
      }
      return { ok: true, retryable: false, messageId: 'fcm-msg-123' };
    },
    { maxAttempts: 3, baseDelayMs: 1, sleep: async () => {} },
  );
  assert.equal(recovered.ok, true);
  assert.equal(recovered.attempts, 3);

  let permanentAttempts = 0;
  const aborted = await executeWithRetry(
    async () => {
      permanentAttempts += 1;
      return { ok: false, retryable: false, error: 'UNREGISTERED' };
    },
    { maxAttempts: 3, baseDelayMs: 1, sleep: async () => {} },
  );
  assert.equal(aborted.ok, false);
  assert.equal(aborted.attempts, 1);
});

test('11. Notification deep links, preference rules, Android channels, and UI panels are safely wired', () => {
  assert.equal(
    resolveNotificationTargetRoute({ action_url: '/app/orders?order=abc', category: 'orders' }, ['customer']),
    '/app/orders?order=abc',
  );
  // Non-admin cannot be routed to /admin via forged action_url
  assert.equal(
    resolveNotificationTargetRoute({ action_url: '/admin?order=abc', category: 'orders' }, ['customer']),
    '/app',
  );
  // External/script URLs are rejected cleanly
  assert.equal(sanitizeInternalActionUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeInternalActionUrl('https://attacker.tld/app/orders'), '');
  assert.equal(sanitizeInternalActionUrl('//attacker.tld/app/orders'), '');

  // Essential notifications are never silently suppressed in-app
  assert.equal(
    shouldDeliverChannelForPreference({
      category: 'orders',
      channel: 'in_app',
      isEssential: true,
      prefs: { order_updates: false, push_enabled: false },
    }),
    true,
  );
  // Non-essential announcements respect opt-outs
  assert.equal(
    shouldDeliverChannelForPreference({
      category: 'announcements',
      channel: 'in_app',
      isEssential: false,
      prefs: { announcements: false },
    }),
    false,
  );
  assert.equal(
    shouldDeliverChannelForPreference({
      category: 'orders',
      channel: 'push',
      isEssential: true,
      prefs: { push_enabled: false },
    }),
    false,
  );

  // Notification channels & Android 13+ permission
  assert.deepEqual(NOTIFICATION_CHANNELS.map(c => c.id), [
    'echo_orders',
    'echo_payments',
    'echo_delivery',
    'echo_announcements',
  ]);
  assert.deepEqual(NOTIFICATION_CHANNELS.map(c => c.name), [
    'Orders',
    'Payments',
    'Delivery & Handovers',
    'Announcements',
  ]);
  assert.equal(resolveNotificationChannelId('payments'), 'echo_payments');
  assert.equal(resolveNotificationChannelId('delivery'), 'echo_delivery');
  assert.equal(resolveNotificationChannelId('announcements'), 'echo_announcements');
  assert.match(manifestXml, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifestXml, /default_notification_icon[\s\S]*@drawable\/ic_stat_echo_scribe/);
  assert.match(manifestXml, /default_notification_color[\s\S]*@color\/echoNotificationAccent/);
  assert.match(manifestXml, /default_notification_channel_id[\s\S]*echo_orders/);
  const statIconXml = read('android/app/src/main/res/drawable/ic_stat_echo_scribe.xml');
  assert.match(statIconXml, /#FFFFFF/i);

  assert.match(mainActivityJava, /echo_orders/);
  assert.match(mainActivityJava, /echo_payments/);
  assert.match(mainActivityJava, /echo_delivery/);
  assert.match(mainActivityJava, /Delivery & Handovers/);
  assert.match(mainActivityJava, /echo_announcements/);
  assert.match(mainActivityJava, /captureNotificationIntent/);
  assert.match(echoPushPluginJava, /google_app_id/);
  assert.match(echoPushPluginJava, /consumePendingTapAction/);
  assert.match(echoPushPluginJava, /openNotificationSettings/);
  assert.match(pushTs, /missing_google_services/);
  assert.match(pushTs, /rememberHandledTap/);
  assert.match(pushTs, /echo:notifications-updated/);
  assert.doesNotMatch(siteLayoutTsx, /foregroundPushNotice/);
  assert.doesNotMatch(sharedEdgeTs, /FCM_PLUGIN_ACTIVITY/);
  assert.match(sharedEdgeTs, /PRIORITY_HIGH/);
  assert.match(sharedEdgeTs, /androidNotification\.tag/);

  // UI integration checks
  assert.match(prefsPanelTsx, /get_my_notification_preferences/);
  assert.match(prefsPanelTsx, /update_my_notification_preferences/);
  assert.match(broadcastPanelTsx, /Confirm & send broadcast/);
  assert.match(broadcastPanelTsx, /admin-broadcast/);

  // Firebase Android client config validation
  const googleServicesRaw = read('android/app/google-services.json');
  const googleServices = JSON.parse(googleServicesRaw);
  assert.equal(googleServices?.project_info?.project_id, 'echo-scribe-c43d2');
  assert.equal(
    googleServices?.client?.[0]?.client_info?.android_client_info?.package_name,
    'shop.echoscribe.app',
  );
  const appBuildGradle = read('android/app/build.gradle');
  assert.match(appBuildGradle, /com\.google\.gms\.google-services/);
});
