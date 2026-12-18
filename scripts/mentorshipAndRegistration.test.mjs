import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseNativeDeepLink } from '../src/lib/nativeRouting.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('1. Mentorship route /app/mentorship is allowed in deep links, navigation, and protected routes', () => {
  const linkRes = parseNativeDeepLink('https://www.echoscribe.shop/app/mentorship');
  assert.deepEqual(linkRes, { kind: 'route', to: '/app/mentorship' });

  const appTsx = read('src/App.tsx');
  assert.match(appTsx, /path="app\/mentorship"\s+element=\{<Protected><MentorshipPage\s*\/><\/Protected>\}/);

  const shellTsx = read('src/components/StudentConsoleShell.tsx');
  assert.match(shellTsx, /to:\s*'\/app\/mentorship'/);

  const pagesTsx = read('src/pages/Pages.tsx');
  assert.match(pagesTsx, /const landingTarget = nextPath === '\/app' \? getRoleLandingPath\(roles\) : nextPath/);
  assert.match(pagesTsx, /ensureUserProfile\(supabase,\s*result\.session\.user\)/);
  assert.match(pagesTsx, /ensureUserProfile\(supabase,\s*data\.session\.user\)/);
});

test('2. StudentMentorshipHub uses StudentConsoleShell, handles unprovisioned schema gracefully, and enforces server payment gate', () => {
  const hub = read('src/components/StudentMentorshipHub.tsx');
  assert.match(hub, /<StudentConsoleShell/);
  assert.match(hub, /isMissingMentorshipSchemaError/);
  assert.match(hub, /Mentorship Coming Soon/);
  assert.match(hub, /submit_mentorship_payment_reference/);
  assert.doesNotMatch(hub, /rpc\('verify_mentorship_payment'/);
  assert.match(hub, /session\.external_booking_approved/);
  assert.match(hub, /session\.external_provider === 'superprofile'/);
});

test('3. AdminMentorshipManagement handles unprovisioned schema gracefully and includes cover, duration, platform, and SuperProfile approval', () => {
  const admin = read('src/components/AdminMentorshipManagement.tsx');
  assert.match(admin, /isMissingMentorshipSchemaError/);
  assert.match(admin, /cover_image_url/);
  assert.match(admin, /duration_minutes/);
  assert.match(admin, /meeting_platform/);
  assert.match(admin, /external_booking_url/);
  assert.match(admin, /external_booking_approved/);
  assert.match(admin, /verify_mentorship_payment/);
  assert.match(admin, /Private Meeting URL \(Required Before Publishing\)/);
  assert.doesNotMatch(admin, /generateGoogleMeetUrl/);
  assert.doesNotMatch(admin, /admin-verified-/);
});

test('4. profileBootstrap prevents duplicate inserts and surfaces real database failures', () => {
  const bootstrap = read('src/lib/profileBootstrap.ts');
  assert.match(bootstrap, /\.eq\('id',\s*user\.id\)\s*\.maybeSingle\(\)/);
  assert.match(bootstrap, /onConflict:\s*'id'/);
  assert.match(bootstrap, /ignoreDuplicates:\s*true/);
  assert.match(bootstrap, /ok:\s*false/);
});

test('5. ProfileWorkspace uses idempotent upsert instead of blind update', () => {
  const workflows = read('src/pages/Workflows.tsx');
  assert.match(workflows, /\.from\('profiles'\)\s*\.upsert\(/);
});

test('6. SQL hardening migration adds owner profile repair access and locks verify_mentorship_payment to Admin/server', () => {
  const sql = read('supabase/migrations/20261219010000_mentorship_and_profile_hardening.sql');
  assert.match(sql, /profiles_insert_owner/i);
  assert.match(sql, /on conflict \(id\) do nothing/i);
  assert.match(sql, /submit_mentorship_payment_reference/i);
  assert.match(sql, /verify_mentorship_payment/i);
  assert.match(sql, /not private\.is_admin\(\)/i);
  assert.match(sql, /external_booking_approved/i);
});
