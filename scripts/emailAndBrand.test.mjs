import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const configToml = read('supabase/config.toml');
const confirmationHtml = read('supabase/templates/confirmation.html');
const magicLinkHtml = read('supabase/templates/magic_link.html');
const recoveryHtml = read('supabase/templates/recovery.html');
const emailChangeHtml = read('supabase/templates/email_change.html');

const confirmationTxt = read('supabase/templates/confirmation.txt');
const magicLinkTxt = read('supabase/templates/magic_link.txt');
const recoveryTxt = read('supabase/templates/recovery.txt');
const emailChangeTxt = read('supabase/templates/email_change.txt');

const siteLayoutTsx = read('src/components/SiteLayout.tsx');
const instagramTsx = read('src/components/InstagramFollowSection.tsx');
const founderTsx = read('src/components/FounderSection.tsx');
const pagesTsx = read('src/pages/Pages.tsx');
const authOtpCore = read('src/lib/authOtpCore.js');
const appTsx = read('src/App.tsx');
const indexHtml = read('index.html');
const indexCss = read('src/index.css');

test('Supabase config.toml configures distinct subjects and paths for all 4 auth templates', () => {
  assert.match(configToml, /\[auth\.email\.template\.confirmation\][\s\S]*subject = "Verify your ECHO SCRIBE account"/);
  assert.match(configToml, /content_path = "\.\/supabase\/templates\/confirmation\.html"/);
  assert.match(configToml, /\[auth\.email\.template\.magic_link\][\s\S]*subject = "Your ECHO SCRIBE login code"/);
  assert.match(configToml, /content_path = "\.\/supabase\/templates\/magic_link\.html"/);
  assert.match(configToml, /\[auth\.email\.template\.recovery\][\s\S]*subject = "Reset your ECHO SCRIBE password"/);
  assert.match(configToml, /content_path = "\.\/supabase\/templates\/recovery\.html"/);
  assert.match(configToml, /\[auth\.email\.template\.email_change\][\s\S]*subject = "Confirm your new email address"/);
  assert.match(configToml, /content_path = "\.\/supabase\/templates\/email_change\.html"/);
  assert.doesNotMatch(configToml, /smtp.*pass/i);
});

test('All HTML and text templates enforce ECHO SCRIBE Neo Brutalist palette, logo URL, links, and responsive styles', () => {
  for (const [name, html] of [
    ['confirmation.html', confirmationHtml],
    ['magic_link.html', magicLinkHtml],
    ['recovery.html', recoveryHtml],
    ['email_change.html', emailChangeHtml],
  ]) {
    assert.match(html, /#f3f3ed/i, `${name} background color`);
    assert.match(html, /#ffffff/i, `${name} card color`);
    assert.match(html, /#b6f20d/i, `${name} lime color`);
    assert.match(html, /#0a0a0a/i, `${name} ink color`);
    assert.match(html, /class="echo-logo"[^>]*aria-label="Echo Scribe"/, `${name} HTML/CSS ECHO SCRIBE logo`);
    assert.match(html, /data-t="Echo"[\s\S]*data-t="Scribe"/, `${name} ECHO SCRIBE 3D wordmark layers`);
    assert.match(html, /STUDENT TO STUDENT\. ON CAMPUS\./i, `${name} tagline`);
    assert.match(html, /https:\/\/www\.echoscribe\.shop/, `${name} website URL`);
    assert.match(html, /https:\/\/www\.instagram\.com\/echoscribe\.shop\?utm_source=ig_web_button_share_sheet&amp;evlk=ZDNlZDc0MzIxNw==/, `${name} Instagram URL`);
    assert.match(html, /support@echoscribe\.shop/, `${name} support email`);
    assert.match(html, /ECHO SCRIBE\. All rights reserved\./, `${name} copyright`);
    assert.match(html, /@media only screen and \(max-width:\s*620px\)/, `${name} mobile responsive rules`);
    assert.match(html, /single-use/i, `${name} single-use notice`);
    assert.match(html, /1 hour \(60 minutes\)/, `${name} 1-hour expiry matching otp_expiry=3600`);
  }

  for (const txt of [confirmationTxt, magicLinkTxt, recoveryTxt, emailChangeTxt]) {
    assert.match(txt, /ECHO SCRIBE/);
    assert.match(txt, /Student to student\. On campus\./i);
    assert.match(txt, /https:\/\/www\.echoscribe\.shop/);
    assert.match(txt, /https:\/\/www\.instagram\.com\/echoscribe\.shop\?utm_source=ig_web_button_share_sheet&evlk=ZDNlZDc0MzIxNw==/);
  }
});

test('Auth templates use correct Supabase Go template placeholders per flow without breaking recovery or email change', () => {
  assert.match(confirmationHtml, /Your verification code is here\./);
  assert.match(confirmationHtml, /Use the secure one-time password below to verify your ECHO SCRIBE account\./);
  assert.match(confirmationHtml, /\{\{\s*\.Token\s*\}\}/);
  assert.match(confirmationTxt, /\{\{\s*\.Token\s*\}\}/);

  assert.match(magicLinkHtml, /\{\{\s*\.Token\s*\}\}/);
  assert.match(magicLinkHtml, /\{\{\s*\.ConfirmationURL\s*\}\}/);
  assert.match(magicLinkTxt, /\{\{\s*\.Token\s*\}\}/);

  assert.match(recoveryHtml, /Reset your ECHO SCRIBE password\./);
  assert.match(recoveryHtml, /\{\{\s*\.ConfirmationURL\s*\}\}/);
  assert.doesNotMatch(recoveryHtml, /\{\{\s*\.Token\s*\}\}/);

  assert.match(emailChangeHtml, /Confirm your new email address\./);
  assert.match(emailChangeHtml, /\{\{\s*\.NewEmail\s*\}\}/);
  assert.match(emailChangeHtml, /\{\{\s*\.ConfirmationURL\s*\}\}/);
});

test('Website integrates Instagram CTA section, expanded footer links, and OTP resend/error handling', () => {
  assert.match(instagramTsx, /STAY CONNECTED WITH ECHO/);
  assert.match(instagramTsx, /Follow our journey\./);
  assert.match(instagramTsx, /Campus stories, updates, student opportunities and everything happening at ECHO SCRIBE\.\s+Join our Instagram community\./);
  assert.match(instagramTsx, /FOLLOW US ON INSTAGRAM/);
  assert.match(instagramTsx, /https:\/\/www\.instagram\.com\/echoscribe\.shop\?utm_source=ig_web_button_share_sheet&evlk=ZDNlZDc0MzIxNw==/);
  assert.match(instagramTsx, /target="_blank"/);
  assert.match(instagramTsx, /rel="noopener noreferrer"/);

  assert.match(siteLayoutTsx, /<InstagramFollowSection \/>/);
  assert.match(siteLayoutTsx, /Student to student\. On campus\./);
  assert.match(siteLayoutTsx, /to="\/">Home<\/Link>/);
  assert.match(siteLayoutTsx, /to="\/how-it-works">How it works<\/Link>/);
  assert.match(siteLayoutTsx, /to="\/join\/writer">Become a Writer/);
  assert.match(siteLayoutTsx, /to="\/join\/delivery-partner">Become a Runner/);
  assert.match(siteLayoutTsx, /mailto:support@echoscribe\.shop/);
  assert.match(siteLayoutTsx, /INSTAGRAM_URL/);

  assert.match(indexCss, /\.instagram-cta:hover/);
  assert.match(indexCss, /\.instagram-cta:active/);
  assert.match(indexCss, /prefers-reduced-motion:\s*reduce/);

  assert.match(pagesTsx, /resendCooldown/);
  assert.match(pagesTsx, /Resend code/);
  assert.match(authOtpCore, /The verification code is incorrect\. Please try again\./);
  assert.doesNotMatch(pagesTsx, /console\.log\([^)]*(otp|token)/i);
});

test('Founder & About compliance section displays legal name, portrait, and verified contact info', () => {
  assert.ok(fs.existsSync(path.join(root, 'public', 'brand', 'founder-shreyash-borkar.jpg')));
  assert.match(founderTsx, /SHREYASH UMEDKUMAR BORKAR/);
  assert.match(founderTsx, /\/brand\/founder-shreyash-borkar\.jpg/);
  assert.match(founderTsx, /support@echoscribe\.shop/);
  assert.match(founderTsx, /https:\/\/www\.echoscribe\.shop/);
  assert.match(pagesTsx, /<FounderSection/);
  assert.match(pagesTsx, /export function AboutPage/);
  assert.match(appTsx, /path="about"/);
  assert.match(siteLayoutTsx, /to="\/about"/);
  assert.doesNotMatch(siteLayoutTsx, /FOUNDER_LEGAL_NAME/);
  assert.match(indexHtml, /"name":\s*"SHREYASH UMEDKUMAR BORKAR"/);
});
