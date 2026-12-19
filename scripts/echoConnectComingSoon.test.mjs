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
    'Medical Coding', 'Career Guidance', 'LIVE NOW', 'TOTAL VISITS',
  ]) assert.ok(page.includes(copy), `Missing expected design copy: ${copy}`);
  assert.match(page, /hasMetrics/);
  assert.match(page, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(css, /\.echo-connect-live\{[^}]*background:#000/);
  assert.match(css, /\.echo-connect-number\{[^}]*color:var\(--ec-lime\)/);
  assert.match(css, /width:200%/);
  assert.match(css, /translateX\(-50%\)/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /@media\(max-width:767px\)\{\.echo-connect\{padding-bottom:clamp\(35px,10vw,45px\)\}\.echo-connect-live\{margin-top:clamp\(28px,8vw,36px\)\}\.echo-connect-wave\{margin-top:clamp\(55px,16vw,75px\)\}\}/);
});

test('presence loads only for the public mentorship page and uses isolated Supabase telemetry', () => {
  const page = read('src/pages/MentorshipComingSoonPage.tsx');
  const presence = read('src/lib/mentorshipPresence.ts');
  const presenceCore = read('src/lib/mentorshipPresenceCore.js');
  const migration = read('supabase/migrations/20261219210000_echo_connect_mentorship_telemetry.sql');
  assert.match(page, /import\('\.\.\/lib\/mentorshipPresence'\)/);
  assert.match(presence, /startMentorshipPresenceCore/);
  assert.match(presenceCore, /functions\/v1\/echo-connect/);
  assert.match(presenceCore, /echo_connect_presence/);
  assert.match(migration, /page_key = 'echo-connect'/);
  assert.match(migration, /revoke all on public\.echo_connect_visits from public, anon, authenticated/i);
  assert.match(migration, /revoke all on public\.echo_connect_presence from public, anon, authenticated/i);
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
