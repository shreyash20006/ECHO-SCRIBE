import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('public mentorship page lists live filters, paid booking, and session discovery', () => {
  const page = read('src/pages/MentorshipComingSoonPage.tsx');
  for (const copy of ['GATE', 'GPAT', 'Higher Studies', 'Career Guidance', 'MentorshipPaidBooking']) {
    assert.ok(page.includes(copy), `Missing expected mentorship copy: ${copy}`);
  }
  assert.match(page, /MentorshipPaidBooking/);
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
  assert.equal(metadata['/mentorship'].title, 'ECHO CONNECT — 1:1 Mentorship & Live Sessions | ECHO SCRIBE');
});
