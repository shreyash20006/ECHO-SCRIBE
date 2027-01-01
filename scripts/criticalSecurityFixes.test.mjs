import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const mig = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261231130000_critical_security_and_payment_fixes.sql'),
  'utf8',
);
const walletFn = fs.readFileSync(path.join(root, 'supabase/functions/wallet-cashfree/index.ts'), 'utf8');
const refundFn = fs.readFileSync(path.join(root, 'supabase/functions/admin-refund/index.ts'), 'utf8');
const waFn = fs.readFileSync(path.join(root, 'supabase/functions/whatsapp-webhook/index.ts'), 'utf8');
const trackingUi = fs.readFileSync(path.join(root, 'src/components/EchoOrderTrackingView.tsx'), 'utf8');
const workflowsUi = fs.readFileSync(path.join(root, 'src/pages/Workflows.tsx'), 'utf8');

test('1. Rogue verify_handover_code(uuid, text, text) overload is dropped and enum overload locked', () => {
  assert.match(mig, /DROP FUNCTION IF EXISTS public\.verify_handover_code\(uuid,\s*text,\s*text\)/i);
  assert.match(mig, /REVOKE ALL ON FUNCTION public\.verify_handover_code\(uuid,\s*public\.handover_stage,\s*text\) FROM PUBLIC,\s*anon/i);
  assert.doesNotMatch(mig, /742910|079732/);
});

test('2. Wallet capture prevents double-credit and verify guards failed PATCH with status=eq.pending', () => {
  assert.match(mig, /v_txn\.status = 'success' OR v_txn\.cf_payment_id IS NOT NULL OR v_txn\.paid_at IS NOT NULL/i);
  assert.match(mig, /WHERE cf_payment_id = btrim\(p_cf_payment_id\) AND id <> p_txn_id/i);
  assert.match(walletFn, /status=eq\.pending/);
});

test('3. Mentorship capture rejects refunded/cancelled/expired bookings and rechecks capacity', () => {
  assert.match(mig, /booking_status in \('refunded', 'cancelled', 'expired', 'completed', 'failed'\)/i);
  assert.match(mig, /v_taken >= coalesce\(v_slot\.capacity, 1\)/i);
  assert.match(mig, /'refund_processing'/);
});

test('4. Admin refunds reserve atomically before Cashfree/wallet credit', () => {
  assert.match(mig, /CREATE OR REPLACE FUNCTION public\.admin_reserve_order_refund/i);
  assert.match(mig, /CREATE OR REPLACE FUNCTION public\.admin_finalize_order_refund/i);
  assert.match(mig, /CREATE OR REPLACE FUNCTION public\.admin_release_order_refund/i);
  const reserveIdx = refundFn.indexOf('admin_reserve_order_refund');
  const cfRefundIdx = refundFn.indexOf('/orders/${encodeURIComponent(cfOrderId)}/refunds');
  assert.ok(reserveIdx > 0 && cfRefundIdx > reserveIdx, 'order refund must reserve BEFORE calling Cashfree');
  assert.match(refundFn, /payment_status=eq\.success/);
  assert.match(refundFn, /payment_status:\s*"refund_processing"/);
});

test('5. Advance rounding uses CEIL and partially_refunded is included in paid totals', () => {
  assert.match(mig, /ceil\(v_total::numeric \* v_adv \/ 100\)::bigint/i);
  assert.match(mig, /status in \('captured', 'partially_refunded'\)/i);
  assert.match(mig, /v_net_paid := greatest\(v_paid - v_refunded, 0\)/i);
  assert.match(mig, /o\.status in \('quote_confirmed', 'matching'\)/i);
});

test('6. WhatsApp webhook fails closed without WHATSAPP_APP_SECRET', () => {
  assert.match(waFn, /if \(!appSecret\) return false;/);
});

test('7. Pay Advance and Pay Full are hidden after advance is captured', () => {
  assert.match(trackingUi, /capturedCount === 0 \?/);
  assert.match(workflowsUi, /captured === 0 \?/);
});
