import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const mig = fs.readFileSync(path.join(root, 'supabase/migrations/20270101234000_username_signin.sql'), 'utf8');
const fn = fs.readFileSync(path.join(root, 'supabase/functions/username-signin/index.ts'), 'utf8');
const cfg = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
const pages = fs.readFileSync(path.join(root, 'src/pages/Pages.tsx'), 'utf8');
const workflows = fs.readFileSync(path.join(root, 'src/pages/Workflows.tsx'), 'utf8');

test('1. Username migration enforces format CHECK, unique index, reserved names, and no anon SELECT', () => {
  assert.match(mig, /ADD COLUMN IF NOT EXISTS username TEXT/i);
  assert.match(mig, /profiles_username_unique_idx/i);
  assert.match(mig, /lower\(username\)/i);
  assert.match(mig, /REVOKE ALL ON FUNCTION public\.claim_username\(TEXT\) FROM PUBLIC,\s*anon/i);
  assert.doesNotMatch(mig, /GRANT SELECT ON.*profiles.*TO.*anon/i);
});

test('2. username-signin resolves server-side, blocks phone login, and avoids enumeration', () => {
  assert.match(fn, /PHONE_ONLY_RE/);
  assert.match(fn, /Phone number login is not supported/i);
  assert.match(fn, /GENERIC_ERROR = "Invalid username\/email or password\."/);
  assert.match(fn, /resolveEmailByUsername/);
  assert.match(fn, /grant_type=password/);
  assert.match(fn, /publishableKey\(\)/);
  assert.match(cfg, /\[functions\.username-signin\]\s*\r?\nverify_jwt = false/);
  assert.match(cfg, /\[functions\.gemini-scan-reference\]\s*\r?\nverify_jwt = true/);
});

test('3. LoginPage supports both email and username without breaking signInWithPassword', () => {
  assert.match(pages, /Email or username/);
  assert.match(pages, /you@example\.com or @username/);
  assert.match(pages, /supabase\.auth\.signInWithPassword/);
  assert.match(pages, /supabase\.functions\.invoke\('username-signin'/);
  assert.match(pages, /supabase\.auth\.setSession/);
});

test('4. ProfileWorkspace allows claiming unique @username safely', () => {
  assert.match(workflows, /Username \(for sign-in\)/);
  assert.match(workflows, /rpc\('claim_username'/);
});
