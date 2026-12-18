import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { OTP_LENGTH } from '../src/lib/authOtpCore.js';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');
const config = read('supabase/config.toml');

const authTemplates = {
  confirmation: ['Confirm your ECHO SCRIBE account', ['{{ .ConfirmationURL }}']],
  invite: ["You're invited to join ECHO SCRIBE", ['{{ .ConfirmationURL }}']],
  magic_link: ['Your ECHO SCRIBE verification code', ['{{ .Token }}', '{{ .ConfirmationURL }}']],
  email_change: ['Confirm your new email address – ECHO SCRIBE', ['{{ .NewEmail }}', '{{ .ConfirmationURL }}']],
  recovery: ['Reset your ECHO SCRIBE password', ['{{ .ConfirmationURL }}']],
  reauthentication: ['Confirm your identity – ECHO SCRIBE', ['{{ .Token }}']],
};

const notifications = {
  password_changed: ['Your ECHO SCRIBE password was changed', []],
  email_changed: ['Your ECHO SCRIBE email address was changed', ['{{ .OldEmail }}', '{{ .Email }}']],
  phone_changed: ['Your ECHO SCRIBE phone number was changed', ['{{ .OldPhone }}', '{{ .Phone }}']],
  identity_linked: ['A sign-in method was linked to your ECHO SCRIBE account', ['{{ .Provider }}']],
  identity_unlinked: ['A sign-in method was removed from your ECHO SCRIBE account', ['{{ .Provider }}']],
  mfa_factor_enrolled: ['A verification method was added to your ECHO SCRIBE account', ['{{ .FactorType }}']],
  mfa_factor_unenrolled: ['A verification method was removed from your ECHO SCRIBE account', ['{{ .FactorType }}']],
};

test('the live OTP length is aligned across the project config and login input', () => {
  assert.equal(OTP_LENGTH, 8);
  assert.match(config, /^otp_length\s*=\s*8$/m);
  assert.match(config, /^otp_expiry\s*=\s*3600$/m);
  assert.match(read('src/pages/Pages.tsx'), /maxLength=\{OTP_LENGTH\}/);
});

test('all six authentication templates are configured with correct subjects and Supabase flow variables', () => {
  for (const [name, [subject, variables]] of Object.entries(authTemplates)) {
    const block = config.split(`[auth.email.template.${name}]`)[1]?.split('\n[')[0] ?? '';
    assert.ok(block, `Missing config block for ${name}`);
    assert.ok(block.includes(`subject = "${subject}"`), `Wrong subject for ${name}`);
    assert.ok(block.includes(`./supabase/templates/${name}.html`), `Missing HTML path for ${name}`);

    const html = read(`supabase/templates/${name}.html`);
    const text = read(`supabase/templates/${name}.txt`);
    for (const variable of variables) {
      assert.ok(html.includes(variable), `${name} HTML is missing ${variable}`);
      assert.ok(text.includes(variable), `${name} text fallback is missing ${variable}`);
    }
    assert.ok(html.includes('https://www.echoscribe.shop/brand/echo-scribe-logo.png'));
    assert.ok(html.includes('support@echoscribe.shop'));
    assert.ok(html.includes('Student to student. On campus.'));
    assert.match(html, /<table role="presentation"/);
  }
});

test('all seven security notifications are configured, enabled, and contain no authentication secrets', () => {
  for (const [name, [subject, variables]] of Object.entries(notifications)) {
    const block = config.split(`[auth.email.notification.${name}]`)[1]?.split('\n[' )[0] ?? '';
    assert.ok(block, `Missing config block for ${name}`);
    assert.match(block, /^enabled\s*=\s*true$/m, `${name} is not enabled`);
    assert.ok(block.includes(`subject = "${subject}"`), `Wrong subject for ${name}`);

    const html = read(`supabase/templates/${name}.html`);
    const text = read(`supabase/templates/${name}.txt`);
    for (const variable of variables) {
      assert.ok(html.includes(variable), `${name} HTML is missing ${variable}`);
      assert.ok(text.includes(variable), `${name} text fallback is missing ${variable}`);
    }
    assert.ok(html.includes('support@echoscribe.shop'));
    assert.ok(html.includes('https://www.echoscribe.shop/brand/echo-scribe-logo.png'));
    assert.ok(html.includes('Student to student. On campus.'));
    assert.ok(html.includes('https://www.echoscribe.shop'));
    assert.ok(html.includes('{{ .SiteURL }}'));
    assert.doesNotMatch(`${html}\n${text}`, /\{\{\s*\.Token\s*\}\}|password\s*[:=]\s*[^<\s]+|access[_ -]?token/i);
  }
});
