import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('ECHO CONNECT page preserves the supplied copy, chips, black badge and looping reduced-motion-safe wave', () => {
  const page = read('src/pages/MentorshipComingSoonPage.tsx');
  const css = read('src/pages/mentorship-coming-soon.css');
  for (const copy of [
    'ECHO SCRIBE', 'ECHO CONNECT', 'Coming', 'Soon.', 'Your next chapter starts here.',
    'Expert-led sessions, ranker talks and career guidance.', 'GATE', 'GPAT', 'Higher Studies',
    'Medical Coding', 'Career Guidance', 'log abhi is page par hain',
  ]) assert.ok(page.includes(copy), `Missing expected design copy: ${copy}`);
  assert.match(page, /visitorCount !== null/);
  assert.match(page, /role="status" aria-live="polite"/);
  assert.match(css, /background:#000;color:var\(--ec-lime\)/);
  assert.match(css, /width:200%/);
  assert.match(css, /translateX\(-50%\)/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});

test('presence loads only for the public mentorship page and uses an ephemeral private Supabase channel', () => {
  const page = read('src/pages/MentorshipComingSoonPage.tsx');
  const presence = read('src/lib/mentorshipPresence.ts');
  const migration = read('supabase/migrations/20261219121500_echo_connect_presence_authorization.sql');
  assert.match(page, /import\('\.\.\/lib\/mentorshipPresence'\)/);
  assert.match(presence, /persistSession:\s*false/);
  assert.match(presence, /signInAnonymously\(\)/);
  assert.match(presence, /crypto\.randomUUID\(\)/);
  assert.match(presence, /private:\s*true/);
  assert.match(presence, /active:\s*true/);
  assert.match(presence, /Object\.keys\(entry\)\.length === 1/);
  assert.match(migration, /realtime\.topic\(\)\) = 'echo-connect:live-visitors'/);
  assert.match(migration, /extension = 'presence'/);
  assert.match(migration, /auth\.jwt\(\) ->> 'is_anonymous'/);
});

test('public navigation points to the standalone page while the signed-in mentorship workspace stays protected', () => {
  const app = read('src/App.tsx');
  const layout = read('src/components/SiteLayout.tsx');
  const metadata = JSON.parse(read('src/seo-pages.json'));
  assert.match(app, /path="mentorship" element=\{<MentorshipComingSoonPage \/>\}/);
  assert.match(app, /path="app\/mentorship" element=\{<Protected><MentorshipPage \/><\/Protected>\}/);
  assert.match(layout, /\['Mentorship', '\/mentorship'\]/);
  assert.equal(metadata['/mentorship'].title, 'ECHO CONNECT — Mentorship Coming Soon | ECHO SCRIBE');
});
