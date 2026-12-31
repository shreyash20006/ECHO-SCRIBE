import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('Homepage has no founder card, content, image, or link to /about-founder', () => {
  const pages = read('src/pages/Pages.tsx');
  const landingStart = pages.indexOf('export function LandingPage');
  const landingEnd = pages.indexOf('export function AboutPage');
  assert.ok(landingStart >= 0 && landingEnd > landingStart);
  const landingBody = pages.slice(landingStart, landingEnd);

  assert.doesNotMatch(landingBody, /<FounderSection/);
  assert.doesNotMatch(landingBody, /founder-shreyash-borkar/);
  assert.doesNotMatch(landingBody, /SHREYASH UMEDKUMAR BORKAR/);
  assert.doesNotMatch(landingBody, /\/about-founder/);
  assert.doesNotMatch(landingBody, /About us &amp; Founder/);
});

test('Navigation and footer have zero links pointing to /about-founder', () => {
  const siteLayout = read('src/components/SiteLayout.tsx');
  assert.doesNotMatch(siteLayout, /to="\/about-founder"|href="\/about-founder"/);
  assert.doesNotMatch(siteLayout, /FOUNDER_LEGAL_NAME/);
});

test('AboutPage does not duplicate founder content outside /about-founder', () => {
  const pages = read('src/pages/Pages.tsx');
  const aboutStart = pages.indexOf('export function AboutPage');
  const aboutEnd = pages.indexOf('export function InfoPage');
  assert.ok(aboutStart >= 0 && aboutEnd > aboutStart);
  const aboutBody = pages.slice(aboutStart, aboutEnd);

  assert.doesNotMatch(aboutBody, /<FounderSection/);
  assert.doesNotMatch(aboutBody, /FOUNDER_LEGAL_NAME/);
  assert.doesNotMatch(aboutBody, /\/about-founder/);
});

test('/about-founder standalone page, route, SEO metadata, and portrait exist with required identity copy', () => {
  assert.equal(fs.existsSync(path.join(root, 'public/brand/founder-shreyash-borkar.jpg')), true);

  const page = read('src/pages/AboutFounderPage.tsx');
  const css = read('src/pages/about-founder.css');
  const app = read('src/App.tsx');
  const routing = read('src/lib/nativeRouting.js');
  const seo = JSON.parse(read('src/seo-pages.json'));

  assert.match(page, /\/brand\/founder-shreyash-borkar\.jpg/);
  assert.match(page, /FOUNDER · ECHO SCRIBE/);
  assert.match(page, /ABOUT US \/ FOUNDER IDENTITY/);
  assert.match(page, /STUDENT BUILT\./);
  assert.match(page, /TRANSPARENTLY LED\./);
  assert.match(page, /FOUNDER_LEGAL_NAME/);
  assert.match(page, /Founder, ECHO SCRIBE/);
  assert.match(page, /BUSINESS_CONTACT_EMAIL/);
  assert.match(page, /BUSINESS_WEBSITE_URL/);
  assert.match(page, /About ECHO SCRIBE &amp; Founder/);

  assert.match(css, /\.af-page/);
  assert.match(css, /#b6f20d/i);
  assert.match(css, /#0a0a0a/i);
  assert.match(css, /#f5f5f0/i);

  assert.match(app, /path="about-founder"\s+element=\{<AboutFounderPage \/>\}/);
  assert.match(routing, /\/\^\\\/about-founder\$\//);
  assert.equal(seo['/about-founder']?.path, '/about-founder');
  assert.match(seo['/about-founder']?.title, /Founder/i);
});
