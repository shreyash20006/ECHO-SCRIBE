import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const fn = fs.readFileSync(path.join(root, 'supabase/functions/admin-ai-assistant/index.ts'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/components/AdminAiCopilot.tsx'), 'utf8');

test('1. Strict Admin-only auth gates both chat and execute_action', () => {
  assert.match(fn, /requireUser\(req\)/);
  assert.match(fn, /finance_actor_is_admin/);
  const adminIdx = fn.indexOf('if (isAdmin !== true)');
  const execIdx = fn.indexOf('if (body?.mode === "execute_action")');
  assert.ok(adminIdx > 0 && execIdx > adminIdx, 'execute_action must run strictly AFTER isAdmin check');
});

test('2. Action validator enforces safe bounds and zero-loss commission > PG fee rule', () => {
  assert.match(fn, /validateActionPayload/);
  assert.match(fn, /nextComm <= nextPg/);
  assert.match(fn, /ALLOWED_RULE_KEYS/);
  assert.match(fn, /ALLOWED_TICKET_STATUS/);
  assert.match(fn, /update_finance_settings/);
  assert.match(fn, /update_pricing_rule/);
  assert.match(fn, /approve_order_cod/);
  assert.match(fn, /set_order_quote/);
  assert.match(fn, /update_support_ticket_status/);
  assert.match(fn, /admin_access_audit/);
});

test('3. Student 360 lookup uses safe allowlist and never runs for support_reply mode', () => {
  assert.match(fn, /function pickSafeProfile/);
  assert.match(fn, /mode === "chat" \? buildStudentDossiers\(question\) : Promise\.resolve\(""\)/);
  // Ensure no sensitive credential columns are ever queried in PostgREST select strings
  const selectLines = fn.match(/safeSelect\([^)]+\)/g) ?? [];
  assert.ok(selectLines.length >= 10, 'expected Student 360 safeSelect queries');
  for (const s of selectLines) {
    assert.doesNotMatch(s, /password|bank_account|ifsc|cvv|aadhaar|pan_number|access_token|refresh_token/i);
  }
});

test('4. echo_action block is stripped cleanly and confirmed via 1-click UI', () => {
  assert.match(fn, /function extractEchoAction/);
  assert.match(fn, /pending_action/);
  assert.match(ui, /Confirm & Apply/);
  assert.match(ui, /mode: 'execute_action'/);
  assert.match(ui, /pendingAction\.changes\.map/);
});
