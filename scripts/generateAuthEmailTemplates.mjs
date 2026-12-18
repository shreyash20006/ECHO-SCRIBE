import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const templateDir = resolve(root, 'supabase/templates');
const logoUrl = 'https://www.echoscribe.shop/brand/echo-scribe-logo.png';
const website = 'https://www.echoscribe.shop';
const support = 'support@echoscribe.shop';

const authTemplates = {
  confirmation: {
    subject: 'Confirm your ECHO SCRIBE account',
    event: 'Account verification',
    heading: 'Welcome to ECHO SCRIBE',
    intro: 'Student to student. On campus. Confirm your email address to activate your ECHO SCRIBE account.',
    action: { label: 'Confirm Email Address', url: '{{ .ConfirmationURL }}' },
    note: 'This single-use confirmation link expires in 60 minutes. If you did not create an account, you can ignore this email.',
    plain: 'Welcome to ECHO SCRIBE. Student to student. On campus. Confirm your email address to activate your account:\n{{ .ConfirmationURL }}\nThis single-use link expires in 60 minutes. If you did not create an account, ignore this email.',
  },
  invite: {
    subject: "You're invited to join ECHO SCRIBE",
    event: 'You’re invited',
    heading: 'Join ECHO SCRIBE',
    intro: 'You have been invited to join ECHO SCRIBE. Accept the invitation to continue.',
    action: { label: 'Accept Invitation', url: '{{ .ConfirmationURL }}' },
    note: 'Only accept this invitation if you expected it. If it was unexpected, ignore this email.',
    plain: 'You have been invited to join ECHO SCRIBE. Accept the invitation here:\n{{ .ConfirmationURL }}\nIf you were not expecting this invitation, ignore this email.',
  },
  magic_link: {
    subject: 'Your ECHO SCRIBE verification code',
    event: 'Sign-in verification',
    heading: 'Your verification code is here.',
    intro: 'Use this secure one-time password to sign in to your ECHO SCRIBE account.',
    token: '{{ .Token }}',
    action: { label: 'Sign in with a secure link', url: '{{ .ConfirmationURL }}' },
    note: 'Enter this 8-digit code on the ECHO SCRIBE website to continue. This code is single-use and expires in 60 minutes. Never share it. If you did not request it, ignore this email.',
    plain: 'Your verification code is here.\n{{ .Token }}\nUse this secure one-time password to sign in to your ECHO SCRIBE account. Enter the code on the ECHO SCRIBE website. It is single-use and expires in 60 minutes. Never share it. If you did not request it, ignore this email.\nOptional sign-in link: {{ .ConfirmationURL }}',
  },
  email_change: {
    subject: 'Confirm your new email address – ECHO SCRIBE',
    event: 'Email address change',
    heading: 'Confirm your new email address',
    intro: 'You requested to change the email address on your ECHO SCRIBE account to <strong>{{ .NewEmail }}</strong>. Confirm the change below.',
    action: { label: 'Confirm New Email Address', url: '{{ .ConfirmationURL }}' },
    note: 'This single-use confirmation link expires in 60 minutes. If you did not request this change, do not confirm it and contact support.',
    plain: 'You requested to change your ECHO SCRIBE account email to {{ .NewEmail }}. Confirm the change here:\n{{ .ConfirmationURL }}\nThis single-use link expires in 60 minutes. If you did not request this change, do not confirm it and contact support@echoscribe.shop.',
  },
  recovery: {
    subject: 'Reset your ECHO SCRIBE password',
    event: 'Password reset',
    heading: 'Reset your password',
    intro: 'A password reset was requested for your ECHO SCRIBE account. Use the button below to choose a new password.',
    action: { label: 'Reset Password', url: '{{ .ConfirmationURL }}' },
    note: 'This single-use reset link expires in 60 minutes. If you did not request a password reset, ignore this email. Your password will not change unless you use the link.',
    plain: 'A password reset was requested for your ECHO SCRIBE account. Set a new password here:\n{{ .ConfirmationURL }}\nThis single-use link expires in 60 minutes. If you did not request it, ignore this email. Your password will not change unless you use the link.',
  },
  reauthentication: {
    subject: 'Confirm your identity – ECHO SCRIBE',
    event: 'Identity verification',
    heading: 'Confirm your identity',
    intro: 'Enter this one-time verification code in ECHO SCRIBE to continue with your sensitive account action.',
    token: '{{ .Token }}',
    note: 'This code is single-use. Never share it with anyone, including ECHO SCRIBE support. If you did not request it, secure your account and contact support.',
    plain: 'Confirm your identity in ECHO SCRIBE with this one-time code:\n{{ .Token }}\nThis code is single-use. Never share it. If you did not request it, contact support@echoscribe.shop.',
  },
};

const securityNotifications = {
  password_changed: {
    subject: 'Your ECHO SCRIBE password was changed',
    event: 'Password changed',
    heading: 'Your password was changed',
    intro: 'The password for your ECHO SCRIBE account was changed.',
    note: 'If you did not make this change, reset your password immediately and contact support.',
    plain: 'The password for your ECHO SCRIBE account was changed. If you did not make this change, reset your password immediately and contact support@echoscribe.shop.',
  },
  email_changed: {
    subject: 'Your ECHO SCRIBE email address was changed',
    event: 'Email address changed',
    heading: 'Your email address was changed',
    intro: 'The email address on your ECHO SCRIBE account changed from <strong>{{ .OldEmail }}</strong> to <strong>{{ .Email }}</strong>.',
    note: 'If you did not make this change, secure your account immediately and contact support.',
    plain: 'The email address on your ECHO SCRIBE account changed from {{ .OldEmail }} to {{ .Email }}. If you did not make this change, secure your account and contact support@echoscribe.shop.',
  },
  phone_changed: {
    subject: 'Your ECHO SCRIBE phone number was changed',
    event: 'Phone number changed',
    heading: 'Your phone number was changed',
    intro: 'The phone number on your ECHO SCRIBE account changed from <strong>{{ .OldPhone }}</strong> to <strong>{{ .Phone }}</strong>.',
    note: 'If you did not make this change, secure your account immediately and contact support.',
    plain: 'The phone number on your ECHO SCRIBE account changed from {{ .OldPhone }} to {{ .Phone }}. If you did not make this change, secure your account and contact support@echoscribe.shop.',
  },
  identity_linked: {
    subject: 'A sign-in method was linked to your ECHO SCRIBE account',
    event: 'Sign-in method linked',
    heading: 'A sign-in method was linked',
    intro: 'The <strong>{{ .Provider }}</strong> sign-in method was linked to your ECHO SCRIBE account.',
    note: 'If you did not make this change, secure your account immediately and contact support.',
    plain: 'The {{ .Provider }} sign-in method was linked to your ECHO SCRIBE account. If you did not make this change, secure your account and contact support@echoscribe.shop.',
  },
  identity_unlinked: {
    subject: 'A sign-in method was removed from your ECHO SCRIBE account',
    event: 'Sign-in method removed',
    heading: 'A sign-in method was removed',
    intro: 'The <strong>{{ .Provider }}</strong> sign-in method was removed from your ECHO SCRIBE account.',
    note: 'If you did not make this change, secure your account immediately and contact support.',
    plain: 'The {{ .Provider }} sign-in method was removed from your ECHO SCRIBE account. If you did not make this change, secure your account and contact support@echoscribe.shop.',
  },
  mfa_factor_enrolled: {
    subject: 'A verification method was added to your ECHO SCRIBE account',
    event: 'MFA method added',
    heading: 'A verification method was added',
    intro: 'The <strong>{{ .FactorType }}</strong> verification method was added to your ECHO SCRIBE account.',
    note: 'If you did not make this change, secure your account immediately and contact support.',
    plain: 'The {{ .FactorType }} verification method was added to your ECHO SCRIBE account. If you did not make this change, secure your account and contact support@echoscribe.shop.',
  },
  mfa_factor_unenrolled: {
    subject: 'A verification method was removed from your ECHO SCRIBE account',
    event: 'MFA method removed',
    heading: 'A verification method was removed',
    intro: 'The <strong>{{ .FactorType }}</strong> verification method was removed from your ECHO SCRIBE account.',
    note: 'If you did not make this change, secure your account immediately and contact support.',
    plain: 'The {{ .FactorType }} verification method was removed from your ECHO SCRIBE account. If you did not make this change, secure your account and contact support@echoscribe.shop.',
  },
};

function renderHtml({ event, heading, intro, action, token, note }) {
  const tokenPanel = token
    ? `<tr><td align="center" bgcolor="#0a0a0a" style="padding:22px 16px;border:2px solid #0a0a0a;"><div style="font-family:Arial,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#f3f3ed;text-transform:uppercase;margin-bottom:8px;">One-time verification code</div><div style="font-family:Consolas,'Courier New',monospace;font-size:32px;line-height:1.25;font-weight:bold;letter-spacing:6px;color:#b6f20d;">${token}</div></td></tr>`
    : '';
  const actionBlock = action
    ? `<tr><td align="center" style="padding:24px 0 8px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#b6f20d" style="border:2px solid #0a0a0a;padding:0;"><a href="${action.url}" style="display:inline-block;padding:14px 22px;color:#0a0a0a;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;line-height:20px;text-decoration:none;">${action.label}</a></td></tr></table></td></tr>`
    : '';
  const linkFallback = action
    ? `<tr><td style="padding-top:16px;font-family:Arial,sans-serif;font-size:12px;line-height:1.6;color:#333333;word-break:break-word;">If the button does not work, copy and paste this link:<br /><a href="${action.url}" style="color:#0a0a0a;word-break:break-all;">${action.url}</a></td></tr>`
    : '';
  const openSite = !action && !token
    ? `<tr><td align="center" style="padding:20px 0 4px;"><a href="{{ .SiteURL }}" style="color:#0a0a0a;font-family:Arial,sans-serif;font-size:13px;font-weight:bold;">Open ECHO SCRIBE</a></td></tr>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${heading}</title>
  <style>
    @media only screen and (max-width:620px) {
      .es-container { width:100% !important; }
      .es-pad { padding:22px 18px !important; }
      .es-title { font-size:26px !important; line-height:1.2 !important; }
    }
    @media (prefers-color-scheme:dark) {
      .es-card { background-color:#ffffff !important; color:#0a0a0a !important; }
      .es-footer { background-color:#f3f3ed !important; color:#0a0a0a !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f3f3ed;color:#0a0a0a;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
  <div style="display:none;font-size:1px;color:#f3f3ed;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${event} from ECHO SCRIBE</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f3ed" style="width:100%;background-color:#f3f3ed;">
    <tr><td align="center" style="padding:28px 12px;">
      <table role="presentation" class="es-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
        <tr><td align="center" bgcolor="#b6f20d" style="padding:18px 20px;border:2px solid #0a0a0a;border-bottom:0;background-color:#b6f20d;">
          <a href="${website}" style="display:inline-block;color:#0a0a0a;text-decoration:none;">
            <img src="${logoUrl}" width="66" height="66" alt="ECHO SCRIBE" style="display:block;width:66px;height:66px;border:0;outline:none;text-decoration:none;margin:0 auto 8px;" />
            <span style="font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:900;letter-spacing:1.5px;color:#0a0a0a;">ECHO SCRIBE</span>
          </a>
          <div style="padding-top:5px;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#0a0a0a;">Student to student. On campus.</div>
        </td></tr>
        <tr><td class="es-card es-pad" bgcolor="#ffffff" style="padding:32px 30px;background-color:#ffffff;border:2px solid #0a0a0a;color:#0a0a0a;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td style="padding-bottom:12px;font-family:Arial,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1.4px;text-transform:uppercase;color:#4b4b4b;">${event}</td></tr>
            <tr><td><h1 class="es-title" style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:30px;line-height:1.2;font-weight:800;color:#0a0a0a;">${heading}</h1></td></tr>
            <tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#202020;">${intro}</td></tr>
            ${tokenPanel}
            ${actionBlock}
            ${linkFallback}
            ${openSite}
            <tr><td style="padding-top:22px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.65;color:#333333;">${note}</td></tr>
            <tr><td style="padding-top:20px;border-top:1px solid #d8d8d0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.65;color:#444444;">For your security, ECHO SCRIBE will never ask you to send us your password, verification code, or sign-in link.</td></tr>
          </table>
        </td></tr>
        <tr><td class="es-footer" bgcolor="#f3f3ed" align="center" style="padding:20px 16px;background-color:#f3f3ed;color:#0a0a0a;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.8;">
          <strong style="font-size:13px;letter-spacing:.5px;">ECHO SCRIBE</strong><br />
          Student to student. On campus.<br />
          <a href="mailto:${support}" style="color:#0a0a0a;font-weight:bold;">${support}</a><br />
          <a href="${website}" style="color:#0a0a0a;">${website}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`.replace(/[ \t]+$/gm, '');
}

async function writeTemplate(name, value) {
  await writeFile(resolve(templateDir, `${name}.html`), renderHtml(value).trimEnd() + '\n', 'utf8');
  await writeFile(resolve(templateDir, `${name}.txt`), `${value.plain}\n\nECHO SCRIBE\nStudent to student. On campus.\n${website}\nSupport: ${support}\n`, 'utf8');
}

await mkdir(templateDir, { recursive: true });
for (const [name, template] of Object.entries(authTemplates)) await writeTemplate(name, template);
for (const [name, template] of Object.entries(securityNotifications)) await writeTemplate(name, { ...template, action: { label: 'Open ECHO SCRIBE', url: '{{ .SiteURL }}' } });
console.log(`Generated ${Object.keys(authTemplates).length} auth templates and ${Object.keys(securityNotifications).length} security notification templates.`);
