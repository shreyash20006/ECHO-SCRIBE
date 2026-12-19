import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BREVO_EMAIL_PRESETS,
  BREVO_REGISTERED_AUDIENCE_OPTIONS,
  sanitizeBrevoActionLink,
  validateBrevoMailerPayload,
} from '../src/lib/brevoEmailCore.js';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('AdminBrevoStudio presets include ECHO SCRIBE domain, Instagram, and valid URLs', () => {
  assert.ok(BREVO_EMAIL_PRESETS.length >= 2);
  for (const preset of BREVO_EMAIL_PRESETS) {
    assert.ok(preset.subject.length >= 10);
    assert.match(preset.ctaUrl, /^https:\/\/echoscribe\.shop\//);
  }
  assert.equal(sanitizeBrevoActionLink('/login'), 'https://echoscribe.shop/login');
  assert.equal(sanitizeBrevoActionLink('javascript:alert(1)', ''), '');
  assert.ok(BREVO_REGISTERED_AUDIENCE_OPTIONS.some(o => o.value === 'all_users'));
});

test('validateBrevoMailerPayload blocks invalid test emails, missing lists, and unsafe URLs', () => {
  assert.match(
    validateBrevoMailerPayload({
      targetMode: 'brevo_lists',
      composeMode: 'custom',
      testEmail: 'not-an-email',
      subject: 'Hello',
      headline: 'World',
      message: 'Welcome students',
      isTest: true,
    }),
    /valid test email/i,
  );
  assert.match(
    validateBrevoMailerPayload({
      targetMode: 'brevo_lists',
      composeMode: 'custom',
      listIds: [],
      subject: 'Hello',
      headline: 'World',
      message: 'Welcome students',
      isTest: false,
    }),
    /at least one Brevo contact list/i,
  );
  assert.match(
    validateBrevoMailerPayload({
      targetMode: 'brevo_lists',
      composeMode: 'custom',
      listIds: [2],
      subject: 'Hello',
      headline: 'World',
      message: 'Welcome students',
      ctaUrl: 'javascript:alert(1)',
      isTest: false,
    }),
    /must start with https:\/\/ or \//i,
  );
  assert.equal(
    validateBrevoMailerPayload({
      targetMode: 'brevo_lists',
      composeMode: 'template',
      listIds: [2],
      templateId: 15,
      isTest: false,
    }),
    '',
  );
});

test('brevo-admin-mailer Edge Function enforces Admin auth, origin allowlist, and keeps secrets server-side', () => {
  const fn = read('supabase/functions/brevo-admin-mailer/index.ts');
  const studio = read('src/components/AdminBrevoStudio.tsx');
  const broadcastCentre = read('src/components/AdminBroadcastCentre.tsx');
  const shared = read('supabase/functions/_shared/notifications.ts');

  assert.match(fn, /requireUser\(req\)/);
  assert.match(fn, /user_roles\?user_id=eq\./);
  assert.match(fn, /Administrator access required\./);
  assert.match(fn, /ALLOWED_ORIGINS/);
  assert.match(fn, /BREVO_API_KEY/);
  assert.match(fn, /emailCampaigns/);
  assert.match(fn, /sendNow/);

  assert.match(shared, /buildEchoBrandedEmailHtml/);
  assert.match(shared, /escapeEmailHtml/);
  assert.match(shared, /sanitizeEmailLink/);

  assert.doesNotMatch(studio, /xkeysib-/i);
  assert.match(studio, /brevo-admin-mailer/);
  assert.match(broadcastCentre, /<AdminBrevoStudio \/>/);
});
