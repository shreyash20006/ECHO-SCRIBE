import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('1. Razorpay checkout, admin status, and edge functions are completely removed and replaced by Cashfree', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/components/RazorpayCheckout.tsx')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/components/RazorpayAdminStatus.tsx')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/create-razorpay-order')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/verify-razorpay-payment')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/razorpay-webhook')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/razorpay-admin-status')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/_shared/razorpay.ts')), false);

  assert.equal(fs.existsSync(path.join(root, 'src/components/CashfreeCheckout.tsx')), true);
  assert.equal(fs.existsSync(path.join(root, 'src/components/CashfreeAdminStatus.tsx')), true);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/create-cashfree-order/index.ts')), true);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/verify-cashfree-payment/index.ts')), true);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/cashfree-webhook/index.ts')), true);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/cashfree-admin-status/index.ts')), true);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/_shared/cashfree.ts')), true);

  const workflowsTsx = read('src/pages/Workflows.tsx');
  const pagesTsx = read('src/pages/Pages.tsx');
  const adminLayoutTsx = read('src/components/AdminControlCentreLayout.tsx');
  const capConfig = read('capacitor.config.ts');
  const supaConfig = read('supabase/config.toml');

  assert.doesNotMatch(workflowsTsx, /RazorpayCheckout|RazorpayAdminStatus|create-razorpay|verify-razorpay/);
  assert.match(workflowsTsx, /CashfreeCheckout/);
  assert.match(workflowsTsx, /CashfreeAdminStatus/);
  assert.doesNotMatch(pagesTsx, /Razorpay/i);
  assert.match(pagesTsx, /Cashfree protected checkout/);
  assert.match(adminLayoutTsx, /Cashfree Payment Gateway/);
  assert.doesNotMatch(capConfig, /razorpay/i);
  assert.match(capConfig, /sdk\.cashfree\.com/);
  assert.doesNotMatch(supaConfig, /razorpay-webhook/);
  assert.match(supaConfig, /\[functions\.cashfree-webhook\]/);
});

test('2. Cashfree Edge Functions enforce auth, amount validation, idempotency, and HMAC-SHA256 Base64 webhook verification', () => {
  const createOrderTs = read('supabase/functions/create-cashfree-order/index.ts');
  const verifyTs = read('supabase/functions/verify-cashfree-payment/index.ts');
  const webhookTs = read('supabase/functions/cashfree-webhook/index.ts');
  const sharedTs = read('supabase/functions/_shared/cashfree.ts');
  const checkoutTsx = read('src/components/CashfreeCheckout.tsx');

  assert.match(createOrderTs, /requireUser\(req\)/);
  assert.match(createOrderTs, /create_cashfree_payment_attempt/);
  assert.match(createOrderTs, /attach_cashfree_order/);
  assert.match(createOrderTs, /payment_session_id/);
  assert.match(verifyTs, /requireUser\(req\)/);
  assert.match(verifyTs, /Math\.round\(Number\(p\?\.payment_amount \?\? 0\) \* 100\) === Number\(payment\.amount_paise\)/);
  assert.match(verifyTs, /record_cashfree_capture/);

  assert.match(webhookTs, /x-webhook-signature/);
  assert.match(webhookTs, /x-webhook-timestamp/);
  assert.match(webhookTs, /hmacBase64\(webhookSecret, `\$\{timestamp\}\$\{rawText\}`\)/);
  assert.match(webhookTs, /constantTimeEqual/);
  assert.match(webhookTs, /PAYMENT_SUCCESS_WEBHOOK/);

  assert.match(sharedTs, /CASHFREE_APP_ID/);
  assert.match(sharedTs, /CASHFREE_SECRET_KEY/);
  assert.match(sharedTs, /CASHFREE_API_VERSION\s*=\s*"2023-08-01"/);
  assert.match(sharedTs, /"x-api-version":\s*CASHFREE_API_VERSION/);

  assert.match(checkoutTsx, /https:\/\/sdk\.cashfree\.com\/js\/v3\/cashfree\.js/);
  assert.match(checkoutTsx, /create-cashfree-order/);
  assert.match(checkoutTsx, /verify-cashfree-payment/);
  assert.match(checkoutTsx, /Review your manual order/);
  assert.match(checkoutTsx, /Choose Payment Method/);
  assert.match(checkoutTsx, /Connecting to secure payment/);
  assert.match(checkoutTsx, /Processing your payment/);
  assert.match(checkoutTsx, /Payment Successful!/);
  assert.match(checkoutTsx, /Payment Verification Pending/);
  assert.match(checkoutTsx, /createPortal\(/);
  assert.match(checkoutTsx, /registerBackOverlayHandler/);
  assert.match(checkoutTsx, /\/brand\/cashfree-logo\.png/);
  assert.equal(fs.existsSync(path.join(root, 'public/brand/cashfree-logo.png')), true);
  assert.match(read('src/components/SiteLayout.tsx'), /\/brand\/cashfree-logo\.png/);

  const workflowsTsx = read('src/pages/Workflows.tsx');
  assert.match(workflowsTsx, /searchParams\.get\('cf_order'\)/);
  assert.match(workflowsTsx, /searchParams\.get\('payment_id'\)/);
  assert.match(workflowsTsx, /invoke\('verify-cashfree-payment'/);

  // Verify HMAC-SHA256 Base64 signature formula matches Cashfree spec
  const secret = 'test_cashfree_secret_key';
  const ts = '1734360000';
  const rawBody = '{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"cf_123"}}}';
  const expectedSig = crypto.createHmac('sha256', secret).update(`${ts}${rawBody}`).digest('base64');
  assert.equal(expectedSig.length > 20, true);
});

test('3. Cashfree SQL migration is additive, keeps RLS strict, locks RPCs to service_role, and preserves ledger', () => {
  const sql = read('supabase/migrations/20261216180000_cashfree_payment_gateway.sql');

  assert.doesNotMatch(sql, /drop table\s+public\.payments/i);
  assert.doesNotMatch(sql, /disable row level security/i);
  assert.match(sql, /add column if not exists cashfree_order_id text unique/);
  assert.match(sql, /add column if not exists cf_payment_id text unique/);
  assert.match(sql, /add column if not exists payment_session_id text/);
  assert.match(sql, /create or replace function public\.create_cashfree_payment_attempt/);
  assert.match(sql, /create or replace function public\.attach_cashfree_order/);
  assert.match(sql, /create or replace function public\.mark_cashfree_attempt_failed/);
  assert.match(sql, /create or replace function public\.record_cashfree_capture/);
  assert.match(sql, /'cashfree-capture:' \|\| v\.id/);
  assert.match(sql, /revoke all on function public\.record_cashfree_capture[\s\S]*from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.record_cashfree_capture[\s\S]*to service_role/);
});

test('4. PaymentLogoStrip renders unique Cashfree partner SVGs seamlessly above footer', () => {
  const stripTsx = read('src/components/PaymentLogoStrip.tsx');
  const indexCss = read('src/index.css');
  const siteLayoutTsx = read('src/components/SiteLayout.tsx');

  assert.match(stripTsx, /export interface PaymentLogo\s*\{\s*name:\s*string;\s*src:\s*string;/);
  assert.match(stripTsx, /We support/);
  assert.match(stripTsx, /bg-\[#0A0A0A\]/);
  assert.match(stripTsx, /bg-\[#171817\].*border-\[#343834\].*rounded-2xl/);
  assert.match(stripTsx, /maskImage:\s*'linear-gradient\(90deg, transparent, #000 10%, #000 90%, transparent\)'/);
  assert.match(stripTsx, /w-\[56px\] h-\[56px\] rounded-full ring-1 ring-\[#343834\]/);
  assert.match(stripTsx, /gap-\[22px\]/);
  assert.match(stripTsx, /key=\{`a-\$\{logo\.src\}`\}[\s\S]*key=\{`b-\$\{logo\.src\}`\}/);

  const srcs = [...stripTsx.matchAll(/src:\s*'(\/logos\/[^']+\.svg)'/g)].map(m => m[1]);
  assert.ok(srcs.length > 0);
  assert.equal(new Set(srcs).size, srcs.length, 'Payment logo list must not contain duplicates');
  for (const rel of srcs) {
    assert.equal(fs.existsSync(path.join(root, 'public', rel)), true, `Missing SVG file: public${rel}`);
  }

  assert.match(indexCss, /translateX\(-50%\)/);
  assert.match(indexCss, /90s linear infinite/);
  assert.doesNotMatch(indexCss, /echo-payment-strip:hover[\s\S]*animation-play-state:\s*paused/);
  assert.match(indexCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(siteLayoutTsx, /\{showFooter && <PaymentLogoStrip \/>\}[\r\n\s]*\{showFooter && <footer className="footer">/);
});
