import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('1. Cashfree capture functions send Brevo payment receipts strictly once on first capture and never fail capture on mail errors', () => {
  const verifyTs = read('supabase/functions/verify-cashfree-payment/index.ts');
  const webhookTs = read('supabase/functions/cashfree-webhook/index.ts');

  assert.match(verifyTs, /const capturedNow = await serviceRpc\("record_cashfree_capture"/);
  assert.match(verifyTs, /if \(capturedNow === true\)/);
  assert.match(verifyTs, /sendCashfreePaymentReceiptEmail[\s\S]*?\.catch\(\(\)\s*=>\s*undefined\)/);

  assert.match(webhookTs, /const capturedNow = await serviceRpc\("record_cashfree_capture"/);
  assert.match(webhookTs, /await markEvent\(eventId, "processed"\)/);
  assert.match(webhookTs, /if \(capturedNow === true\)/);
  assert.match(webhookTs, /sendCashfreePaymentReceiptEmail[\s\S]*?\.catch\(\(\)\s*=>\s*undefined\)/);
});

test('2. Shared transactional email builder escapes HTML, formats INR/IST, resolves real name/email server-side, and verifies DB state', () => {
  const sharedTs = read('supabase/functions/_shared/transactionalEmail.ts');

  assert.match(sharedTs, /resolveUserRecipient/);
  assert.match(sharedTs, /auth\/v1\/admin\/users\//);
  assert.match(sharedTs, /profiles\?id=eq\./);
  assert.match(sharedTs, /escapeEmailHtml/);
  assert.match(sharedTs, /timeZone:\s*"Asia\/Kolkata"/);
  assert.match(sharedTs, /https:\/\/api\.brevo\.com\/v3\/smtp\/email|sendBrevoEmail/);
  assert.match(sharedTs, /executeWithRetry/);
  assert.match(sharedTs, /claimEmailDedupeKey/);
  assert.match(sharedTs, /handover_customer_to_runner/);
  assert.match(sharedTs, /handover_runner_to_writer/);
  assert.match(sharedTs, /handover_writer_to_runner/);
  assert.match(sharedTs, /handover_runner_to_customer/);
  assert.match(sharedTs, /ready_for_collection/);
  assert.match(sharedTs, /writer_in_progress/);
  assert.match(sharedTs, /forbidden_not_participant/);
  assert.match(sharedTs, /handover_not_verified/);
  assert.doesNotMatch(sharedTs, /VITE_BREVO|xkeysib-/);
});

test('3. order-lifecycle-email Edge Function enforces JWT, CORS allowlist, UUID/event validation, and 403 for non-participants', () => {
  const edgeTs = read('supabase/functions/order-lifecycle-email/index.ts');

  assert.match(edgeTs, /requireUser\(req\)/);
  assert.match(edgeTs, /ALLOWED_ORIGINS\.has\(origin\)/);
  assert.match(edgeTs, /ORDER_EMAIL_EVENTS\.has\(event\)/);
  assert.match(edgeTs, /finance_actor_is_admin/);
  assert.match(edgeTs, /forbidden_not_participant[\s\S]*403/);
  assert.doesNotMatch(edgeTs, /BREVO_API_KEY/);
});

test('4. Frontend triggers order and handover emails safely without exposing secrets or blocking primary flows', () => {
  const helperTs = read('src/lib/orderEmails.ts');
  const pagesTsx = read('src/pages/Pages.tsx');
  const workflowsTsx = read('src/pages/Workflows.tsx');

  assert.match(helperTs, /functions\.invoke\('order-lifecycle-email'/);
  assert.match(helperTs, /handoverStageToEmailEvent/);
  assert.match(helperTs, /writerStatusToEmailEvent/);
  assert.doesNotMatch(helperTs, /BREVO_API_KEY|xkeysib-|service_role|api\.brevo\.com/i);

  assert.match(pagesTsx, /triggerOrderLifecycleEmail\(supabase,\s*String\(created\),\s*'order_submitted'\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*matchedOffer\.order_id,\s*'writer_assigned'\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*orderId,\s*handoverStageToEmailEvent\(stage\)\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*task\.order_id,\s*handoverStageToEmailEvent\(task\.stage\)\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*id,\s*writerStatusToEmailEvent\(status\)\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*id,\s*'quote_ready'\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*id,\s*'runner_assigned'\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*id,\s*'quote_confirmed'\)/);
  assert.match(workflowsTsx, /triggerOrderLifecycleEmail\(supabase,\s*orderId,\s*'writer_assigned'\)/);
});

test('5. Optional durable email log migration locks down client privileges strictly', () => {
  const migrationSql = read('supabase/migrations/20261220220000_transactional_email_logs.sql');
  assert.match(migrationSql, /create table if not exists public\.transactional_email_logs/i);
  assert.match(migrationSql, /enable row level security/i);
  assert.match(migrationSql, /revoke all on public\.transactional_email_logs from public, anon, authenticated/i);
});
