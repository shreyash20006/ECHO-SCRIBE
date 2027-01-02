import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('1. Library migration revokes table SELECT, grants safe columns only, skips view, and backfills library/ paths', () => {
  const sql = read('supabase/migrations/20270102050000_protect_premium_library_resources.sql');
  assert.match(sql, /REVOKE\s+SELECT\s+ON\s+(?:TABLE\s+)?public\.library_resources\s+FROM/i);
  assert.match(sql, /GRANT\s+SELECT\s*\(/i);
  const grantBlock = sql.match(/GRANT\s+SELECT\s*\(([\s\S]*?)\)\s*ON/i)?.[1] || '';
  assert.ok(grantBlock.length > 0, 'column GRANT list must be present');
  assert.equal(/\bfile_url\b/i.test(grantBlock), false, 'file_url must NOT be granted');
  assert.equal(/\bstorage_path\b/i.test(grantBlock), false, 'storage_path must NOT be granted');
  assert.equal(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW/i.test(sql), false, 'public view must be skipped per spec');
  assert.match(sql, /library\//);
  assert.match(sql, /public\s*=\s*false/i);
});

test('2. library-resource-access signs only library/ paths and gates premium files server-side', () => {
  const fn = read('supabase/functions/library-resource-access/index.ts');
  assert.match(fn, /library\//);
  assert.match(fn, /createSignedLibraryUrl/);
  assert.match(fn, /300/);
  assert.match(fn, /list_admin_links/);
  assert.match(fn, /403/);
  const cfg = read('supabase/config.toml');
  assert.match(cfg, /\[functions\.library-resource-access\]/);
});

test('3. AdminLibraryManagement avoids select(*), removes getPublicUrl, and protects submission approval', () => {
  const src = read('src/components/AdminLibraryManagement.tsx');
  assert.match(src, /LIBRARY_RESOURCE_SAFE_COLUMNS/);
  assert.match(src, /fetchAdminLibraryLinks/);
  assert.equal(/\.from\(['"]library_resources['"]\)\.select\(['"]\*['"]\)/.test(src), false, 'no select(*) on library_resources');
  assert.equal(/getPublicUrl/.test(src), false, 'must not call getPublicUrl on private bucket');
  assert.match(src, /is_premium:\s*pricePaise\s*>\s*0/);
  assert.match(src, /price_paise:\s*pricePaise/);
  assert.match(src, /created_by:\s*sub\.user_id/);
  assert.match(src, /if\s*\(resInsertErr\)/);
});

test('4. DigitalLibrary client queries safe columns only', () => {
  const src = read('src/lib/digitalLibrary.ts');
  assert.match(src, /export const LIBRARY_RESOURCE_SAFE_COLUMNS/);
  const safeList = src.match(/LIBRARY_RESOURCE_SAFE_COLUMNS\s*=\s*\[([\s\S]*?)\]/i)?.[1] || '';
  assert.equal(/file_url/.test(safeList), false);
  assert.equal(/storage_path/.test(safeList), false);
  assert.match(src, /requestLibraryResourceAccess/);
  assert.match(src, /fetchAdminLibraryLinks/);
});

test('5. Mentorship migration, Edge Functions, and UI handle hold_timeout and late capture idempotently', () => {
  const sql = read('supabase/migrations/20270102050100_mentorship_hold_and_late_capture.sql');
  assert.match(sql, /failure_reason/);
  assert.match(sql, /hold_timeout/);
  assert.match(sql, /record_mentorship_cashfree_capture_v2/);
  assert.match(sql, /release_mentorship_hold_server/);

  const cashfreeFn = read('supabase/functions/mentorship-cashfree/index.ts');
  assert.match(cashfreeFn, /order_expiry_time/);
  assert.match(cashfreeFn, /record_mentorship_cashfree_capture_v2/);
  assert.match(cashfreeFn, /MREF_LATE_/);
  assert.match(cashfreeFn, /retryable_failed/);

  const webhookFn = read('supabase/functions/cashfree-webhook/index.ts');
  assert.match(webhookFn, /record_mentorship_cashfree_capture_v2/);
  assert.match(webhookFn, /MREF_LATE_/);

  const ui = read('src/components/MentorshipPaidBooking.tsx');
  assert.equal(/release_mentorship_hold/.test(ui), false, 'client must NOT release hold on failed verify');
  assert.match(ui, /retryable_failed/);
  assert.match(ui, /refunded/);
});

test('6. echo_pending_quote enforces 24h TTL, recalculates live DB rates, and clears only after order submit', () => {
  const helper = read('src/lib/pendingQuote.ts');
  assert.match(helper, /echo_pending_quote/);
  assert.match(helper, /24\s*\*\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.equal(/estimatedTotalPaise/.test(helper), false, 'must not return untrusted stored total');

  const pages = read('src/pages/Pages.tsx');
  assert.match(pages, /readPendingQuote/);
  assert.match(pages, /clearPendingQuote\(\)/);
  assert.match(pages, /marketplace_finance_settings/);
  assert.match(pages, /calculateAutoQuote/);
  const submitIdx = pages.indexOf('create_order_request');
  const clearIdx = pages.indexOf('clearPendingQuote()', submitIdx);
  assert.ok(submitIdx > -1 && clearIdx > submitIdx, 'clearPendingQuote must run after create_order_request succeeds');
});
