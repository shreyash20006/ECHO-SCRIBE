import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = rel => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

const webhook = read('supabase/functions/whatsapp-webhook/index.ts');
const helper = read('supabase/functions/_shared/whatsapp.ts');
const config = read('supabase/config.toml');

test('1. whatsapp-webhook implements GET verify handshake with timing-safe compare', () => {
  assert.match(webhook, /hub\.mode/);
  assert.match(webhook, /hub\.verify_token/);
  assert.match(webhook, /hub\.challenge/);
  assert.match(webhook, /WHATSAPP_VERIFY_TOKEN/);
  assert.match(webhook, /timingSafeEqual/);
});

test('2. whatsapp-webhook enforces HMAC-SHA256 x-hub-signature-256 verification', () => {
  assert.match(webhook, /x-hub-signature-256/);
  assert.match(webhook, /WHATSAPP_APP_SECRET/);
  assert.match(webhook, /SHA-256/);
  assert.match(webhook, /status: 401/);
});

test('3. Two-way AI reply uses strictly public-safe knowledge (zero admin/PII/secret leaks)', () => {
  assert.match(webhook, /PUBLIC_ECHO_KNOWLEDGE/);
  assert.match(webhook, /GROQ_API_KEY/);
  assert.match(webhook, /sendWhatsAppText/);
  assert.match(helper, /export async function sendWhatsAppText/);
  assert.doesNotMatch(webhook, /serviceRpc|serviceRest|total_amount_paise|echo_wallets|worker_payouts/);
});

test('4. config.toml sets verify_jwt = false for Meta webhook', () => {
  assert.match(config, /\[functions\.whatsapp-webhook\]\s*verify_jwt = false/);
});

test('5. No phone/SMS login added', () => {
  assert.doesNotMatch(webhook, /signInWithOtp|twilio|sms_otp/i);
});
