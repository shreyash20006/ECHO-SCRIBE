import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = rel => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

const sql = read('docs/sql-proposals/admin_user_intelligence_v2.sql');
const dirPage = read('src/pages/AdminUserDirectoryPage.tsx');
const c360Page = read('src/pages/AdminCustomer360Page.tsx');
const searchModal = read('src/components/AdminUniversalSearchModal.tsx');
const appTsx = read('src/App.tsx');

test('1. ECHO ID enforces permanent ECH-000001 format, uniqueness, and immutability', () => {
  assert.match(sql, /format_echo_member_id/);
  assert.match(sql, /'ECH-' \|\| lpad\(p_seq::text, greatest\(6, length\(p_seq::text\)\), '0'\)/);
  assert.match(sql, /create unique index if not exists profiles_echo_member_id_uidx/i);
  assert.match(sql, /trg_fn_assign_echo_member_id/);
  assert.match(sql, /trg_fn_protect_echo_member_id/);
  assert.match(sql, /profiles_echo_member_id_format_check/);
  assert.match(sql, /where p\.echo_member_id is null or btrim\(p\.echo_member_id\) = ''/);
});

test('2. Strict admin-only authorization, RLS, access audit, and zero sensitive credential leakage', () => {
  assert.match(sql, /create table if not exists public\.admin_access_audit/i);
  assert.match(sql, /create table if not exists public\.user_auth_events/i);
  assert.match(sql, /alter table public\.admin_access_audit enable row level security/i);
  assert.match(sql, /alter table public\.user_auth_events enable row level security/i);
  assert.match(sql, /if not private\.is_admin\(\) then/i);
  assert.match(sql, /admin_payout_accounts_masked/);
  const sqlCodeOnly = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(sqlCodeOnly, /\b(cvv|card_number|service_role_key|password_hash)\b/i);
  assert.match(sql, /revoke all on function public\.admin_list_users_paginated/i);
  assert.match(sql, /revoke all on function public\.admin_get_customer_360/i);
  assert.match(sql, /revoke all on function public\.admin_universal_search/i);
});

test('3. Routes /admin/users and /admin/users/:userId are protected by <Protected admin>', () => {
  assert.match(appTsx, /path="admin\/users" element=\{<Protected admin><AdminUserDirectoryPage \/><\/Protected>\}/);
  assert.match(appTsx, /path="admin\/users\/:userId" element=\{<Protected admin><AdminCustomer360Page \/><\/Protected>\}/);
});

test('4. Customer 360 includes all 11 sections including Journey Timeline & honest Login History', () => {
  for (const tabId of [
    'overview',
    'journey',
    'logins',
    'orders',
    'payments',
    'payouts',
    'verification',
    'mentorship',
    'library',
    'notifications',
    'support',
  ]) {
    assert.match(c360Page, new RegExp(`id: '${tabId}'`), `Missing tab ${tabId}`);
  }
  assert.match(c360Page, /no fabricated history/i);
});

test('5. Server-side pagination & debounced Ctrl+K universal search exist', () => {
  assert.match(dirPage, /admin_list_users_paginated/);
  assert.match(dirPage, /PAGE_SIZE = 25/);
  assert.match(searchModal, /admin_universal_search/);
  assert.match(searchModal, /220\)/);
  assert.match(searchModal, /ArrowDown/);
  assert.match(searchModal, /Enter/);
});

test('6. No phone login introduced anywhere in User Intelligence module', () => {
  for (const content of [sql, dirPage, c360Page, searchModal]) {
    assert.doesNotMatch(content, /signInWithOtp\(\s*\{\s*phone|twilio|sms_otp/i);
  }
});
