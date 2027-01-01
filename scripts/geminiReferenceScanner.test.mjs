import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const fn = fs.readFileSync(path.join(root, 'supabase/functions/gemini-scan-reference/index.ts'), 'utf8');
const card = fs.readFileSync(path.join(root, 'src/components/GeminiReferenceScannerCard.tsx'), 'utf8');
const pages = fs.readFileSync(path.join(root, 'src/pages/Pages.tsx'), 'utf8');
const adminAi = fs.readFileSync(path.join(root, 'supabase/functions/admin-ai-assistant/index.ts'), 'utf8');

test('1. Uses current Gemini API (v1/interactions + gemini-helium + unified response_format)', () => {
  assert.match(fn, /https:\/\/generativelanguage\.googleapis\.com\/v1\/interactions/);
  assert.match(fn, /"gemini-helium"/);
  assert.match(fn, /store:\s*false/);
  assert.match(fn, /response_format:\s*\{\s*type:\s*"text",\s*mime_type:\s*"application\/json"/);
  assert.doesNotMatch(fn, /response_mime_type/);
  assert.doesNotMatch(fn, /gemini-2\.|gemini-1\.5|gemini-4-hydrogen/);
  assert.match(adminAi, /"gemini-helium"/);
  assert.doesNotMatch(adminAi, /gemini-4-hydrogen/);
});

test('2. Enforces auth, ownership prefix, and path traversal protection on private bucket', () => {
  assert.match(fn, /requireUser\(req\)/);
  assert.match(fn, /objectPath\.startsWith\(userPrefix\)/);
  assert.match(fn, /objectPath\.includes\("\.\."\)/);
  assert.match(fn, /BUCKET = "order-references"/);
  assert.match(fn, /MAX_TOTAL_BYTES/);
});

test('3. Computes pricing deterministically server-side using live rates (₹5/₹10/₹15 fallback)', () => {
  assert.match(fn, /textRateRupees:\s*5/);
  assert.match(fn, /diagramRateRupees:\s*10/);
  assert.match(fn, /deliveryRupees:\s*15/);
  assert.match(fn, /Math\.ceil\(\(estimatedTotalRupees \* rates\.advancePct\) \/ 100\)/);
});

test('4. GeminiReferenceScannerCard is mounted inside OrderPage step 4 (References)', () => {
  assert.match(card, /gemini-scan-reference/);
  assert.match(card, /Auto-Scan with Gemini/);
  assert.match(card, /Apply \{result\.estimated_handwritten_pages\} Pages to Order/);
  assert.match(pages, /GeminiReferenceScannerCard/);
});
