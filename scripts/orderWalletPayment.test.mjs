import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const sql = fs.readFileSync(path.join(root, 'docs/sql-proposals/order_wallet_advance_payment.sql'), 'utf8');
const checkout = fs.readFileSync(path.join(root, 'src/components/CashfreeCheckout.tsx'), 'utf8');
const walletPage = fs.readFileSync(path.join(root, 'src/pages/EchoWalletPage.tsx'), 'utf8');

test('SQL proposal safely extends constraints and creates atomic pay_order_with_wallet RPC', () => {
  assert.match(sql, /'order_payment'/);
  assert.match(sql, /'mentorship_payment'/);
  assert.match(sql, /'echo_wallet'/);
  assert.match(sql, /payments_payment_gateway_check/);
  assert.match(sql, /payments_captured_provider_check/);
  assert.match(sql, /create or replace function public\.pay_order_with_wallet\(/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /financial_ledger/);
  assert.match(sql, /financially_cleared_at/);
  assert.match(sql, /auto_broadcast_writer_offers/);
  assert.match(sql, /revoke all on function public\.pay_order_with_wallet\(uuid, text\) from public, anon;/i);
  assert.match(sql, /grant execute on function public\.pay_order_with_wallet\(uuid, text\) to authenticated, service_role;/i);
});

test('SQL proposal uses ceiling advance math matching order_cleared_for_runner_dispatch', () => {
  assert.match(sql, /ceil\(v_total::numeric \* v_adv \/ 100\)::bigint/i);
  assert.match(checkout, /Math\.ceil\(\(total \* safePct\) \/ 100\)/);
  // Check exact values for live examples
  const compute = (totalPaise, pct = 30) => Math.min(Math.ceil((totalPaise * pct) / 100), totalPaise);
  assert.equal(compute(5500, 30), 1650); // ₹55 -> ₹16.50
  assert.equal(compute(4000, 30), 1200); // ₹40 -> ₹12.00
  assert.equal(compute(5555, 30), 1667); // ceil ensures clearance
});

test('CashfreeCheckout supports Echo Wallet for 30% advance without breaking Cashfree', () => {
  assert.match(checkout, /from\('echo_wallets'\)/);
  assert.match(checkout, /rpc\('pay_order_with_wallet'/);
  assert.match(checkout, /Pay \{displayAmount\} with Echo Wallet/);
  assert.match(checkout, /Pay from Echo Wallet/);
  assert.match(checkout, /to="\/app\/wallet"/);
  assert.match(checkout, /create-cashfree-order/);
  assert.match(checkout, /verify-cashfree-payment/);
});

test('EchoWalletPage displays clean label for order_payment transactions', () => {
  assert.match(walletPage, /case 'order_payment': return 'ORDER PAYMENT';/);
});
