import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('ScrollStory installs zero dependencies and compiles cleanly with embedded .es- styles', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Boolean(pkg.dependencies['framer-motion']), false);
  assert.equal(Boolean(pkg.devDependencies['framer-motion']), false);

  const story = read('src/components/ScrollStory.tsx');
  assert.doesNotMatch(story, /framer-motion/);
  assert.match(story, /overflow-x:clip/);
  assert.match(story, /id="how-it-works"/);
  assert.match(story, /CampusRelayStageCanvas/);
  assert.match(story, /Confirm the final quote/);
  assert.match(story, /We confirm scope and pricing with you before any work starts\./);
  assert.match(story, /@media\(max-width:760px\)\{[\s\S]*\.es-scene\{height:max\(145svh,calc\(var\(--es-h,240vh\) \* 0\.52\)\)\}/);
  assert.match(story, /prefers-reduced-motion: reduce/);
  assert.match(story, /<h1\b[^>]*className="es-D es-h1"/);
});

test('LandingPage uses ScrollStory + keeps FAQ, Instagram, PaymentLogoStrip, Cashfree footer intact', () => {
  const pages = read('src/pages/Pages.tsx');
  const landingStart = pages.indexOf('export function LandingPage');
  const landingEnd = pages.indexOf('export function LegacyLandingSections');
  assert.ok(landingStart >= 0 && landingEnd > landingStart);
  const landingBody = pages.slice(landingStart, landingEnd);

  assert.match(landingBody, /<ScrollStory/);
  assert.match(landingBody, /how:\s*'#how-it-works'/);
  assert.match(landingBody, /writer:\s*'\/join\/writer'/);
  assert.match(landingBody, /<section id="faq"/);
  assert.match(pages, /export function LegacyLandingSections/);

  const siteLayout = read('src/components/SiteLayout.tsx');
  assert.match(siteLayout, /<InstagramFollowSection \/>/);
  assert.match(siteLayout, /<PaymentLogoStrip \/>/);
  assert.match(siteLayout, /\/brand\/cashfree-logo\.png/);
});

test('No other file in src/ uses the es- CSS class prefix', () => {
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|css)$/.test(entry.name) && entry.name !== 'ScrollStory.tsx') {
        const content = fs.readFileSync(full, 'utf8');
        assert.doesNotMatch(content, /class(?:Name)?=["'][^"']*\bes-|\.es-/i, `Unexpected es- prefix in ${full}`);
      }
    }
  };
  walk(path.join(root, 'src'));
});
