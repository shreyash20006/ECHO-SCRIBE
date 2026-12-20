import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const read = (path) => readFile(resolve(root, path), 'utf8');
const expectedPaths = [
  '/',
  '/how-it-works',
  '/about',
  '/pricing',
  '/mentorship',
  '/join/writer',
  '/join/delivery-partner',
  '/terms',
  '/privacy',
];
const sitemap = await read('public/sitemap.xml');
const robots = await read('public/robots.txt');
const html = await read('index.html');
const vercel = JSON.parse(await read('vercel.json'));
const pageMetadata = JSON.parse(await read('src/seo-pages.json'));
const seoSource = await read('src/components/SeoHead.tsx');

assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
const stack = [];
for (const token of sitemap.match(/<\/?[A-Za-z][^>]*>/g) ?? []) {
  const close = token.startsWith('</');
  const tag = token.match(/^<\/?([A-Za-z][\w:-]*)/)?.[1];
  assert.ok(tag, `Invalid sitemap XML tag: ${token}`);
  if (close) assert.equal(stack.pop(), tag, `Unbalanced sitemap XML closing tag: ${tag}`);
  else if (!token.endsWith('/>')) stack.push(tag);
}
assert.deepEqual(stack, [], 'Sitemap XML has unclosed tags');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
assert.deepEqual(urls.map((url) => new URL(url).pathname), expectedPaths);
assert.equal(new Set(urls).size, urls.length, 'Sitemap contains duplicate URLs');
for (const url of urls) {
  const parsed = new URL(url);
  assert.equal(parsed.protocol, 'https:');
  assert.equal(parsed.hostname, 'echoscribe.shop');
  assert.equal(parsed.search, '', 'Sitemap URL must not include query parameters');
  assert.doesNotMatch(parsed.pathname, /^\/(?:app|admin|login|auth)(?:\/|$)/);
}
assert.match(robots, /Sitemap: https:\/\/echoscribe\.shop\/sitemap\.xml/);
for (const privatePath of ['/admin', '/app', '/login', '/auth', '/api']) {
  assert.match(robots, new RegExp(`Disallow: ${privatePath.replace('/', '\\/')}(?:\\r?\\n|$)`));
}

const schemaText = html.match(/<script type="application\/ld\+json" id="organization-schema">([\s\S]*?)<\/script>/)?.[1];
assert.ok(schemaText, 'Organization JSON-LD is missing');
const schema = JSON.parse(schemaText.trim());
assert.equal(schema['@type'], 'Organization');
assert.equal(schema.name, 'ECHO SCRIBE');
assert.equal(schema.url, 'https://echoscribe.shop/');
assert.equal(schema.logo, 'https://echoscribe.shop/brand/echo-scribe-logo.png');
assert.equal(schema.founder?.name, 'SHREYASH UMEDKUMAR BORKAR');

for (const [schemaId, expectedType] of [
  ['website-schema', 'WebSite'],
  ['service-schema', 'Service'],
  ['faq-schema', 'FAQPage'],
]) {
  const raw = html.match(new RegExp(`<script type="application\\/ld\\+json" id="${schemaId}">([\\s\\S]*?)<\\/script>`))?.[1];
  assert.ok(raw, `${schemaId} JSON-LD is missing`);
  const parsed = JSON.parse(raw.trim());
  assert.equal(parsed['@type'], expectedType);
}
assert.equal((html.match(/rel="canonical"/g) ?? []).length, 1, 'Expected one default canonical link');
assert.match(html, /og:image:width" content="1200"/);
assert.match(html, /og:image:height" content="630"/);
assert.match(html, /twitter:card" content="summary_large_image"/);
assert.match(seoSource, /noindex, nofollow/);
for (const route of expectedPaths) assert.ok(pageMetadata[route], `Route metadata missing for ${route}`);

const titleValues = Object.values(pageMetadata).map((page) => page.title);
const descriptionValues = Object.values(pageMetadata).map((page) => page.description);
assert.equal(new Set(titleValues).size, titleValues.length, 'SEO titles must be unique');
assert.equal(new Set(descriptionValues).size, descriptionValues.length, 'SEO descriptions must be unique');
assert.ok(!vercel.redirects?.some((rule) => rule.source === '/:path*' && rule.has?.some((condition) => condition.type === 'host' && condition.value === 'www.echoscribe.shop')), 'A custom www redirect can conflict with Vercel’s primary-domain redirect');
assert.ok(vercel.rewrites.some((rule) => rule.destination === '/'), 'SPA route fallback is missing');

const assets = [
  ['public/favicon.ico', 'ico'],
  ['public/favicon.svg', 'svg'],
  ['public/favicon-16x16.png', 'png', 16, 16],
  ['public/favicon-32x32.png', 'png', 32, 32],
  ['public/favicon-48x48.png', 'png', 48, 48],
  ['public/apple-touch-icon.png', 'png', 180, 180],
  ['public/android-chrome-192x192.png', 'png', 192, 192],
  ['public/android-chrome-512x512.png', 'png', 512, 512],
  ['public/brand/echo-scribe-og.png', 'png', 1200, 630],
];
for (const [path, format, width, height] of assets) {
  const bytes = await readFile(resolve(root, path));
  assert.ok(bytes.length > 0, `${path} is empty`);
  if (format === 'ico') assert.deepEqual([...bytes.subarray(0, 4)], [0, 0, 1, 0], `${path} is not an ICO file`);
  if (format === 'svg') assert.match(bytes.toString('utf8'), /^<svg[\s\S]*<\/svg>$/);
  if (format === 'png') {
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${path} is not PNG`);
    assert.equal(bytes.readUInt32BE(16), width, `${path} width mismatch`);
    assert.equal(bytes.readUInt32BE(20), height, `${path} height mismatch`);
  }
  await stat(resolve(root, path));
}

const builtFiles = await Promise.all(['robots.txt', 'sitemap.xml', ...assets.map(([path]) => path.replace(/^public\//, ''))].map((path) => stat(resolve(root, 'dist', path))));
assert.equal(builtFiles.length, assets.length + 2);
for (const [path, page] of Object.entries(pageMetadata)) {
  const relative = path === '/' ? 'dist/index.html' : `dist${path}/index.html`;
  const html = await read(relative);
  const escapedTitle = page.title.replaceAll('&', '&amp;');
  assert.match(html, new RegExp(`<title>${escapedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</title>`));
  assert.match(html, new RegExp(`<meta name="description" content="${page.description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  if (page.indexable === false) {
    assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(html, /<link rel="canonical"/);
  } else {
    assert.match(html, new RegExp(`<link rel="canonical" href="https:\\/\\/echoscribe\\.shop${page.path === '/' ? '\\/' : page.path.replaceAll('/', '\\/')}"`));
    assert.match(html, /<h1[\s>]/);
  }
}
console.log(`SEO checks passed: ${urls.length} canonical public URLs; robots, sitemap, structured data, Vercel routing, prerendered route metadata, and ${assets.length} image assets verified.`);

if (process.argv.includes('--production')) {
  const checks = [
    ['homepage', 'https://echoscribe.shop/', 'text/html'],
    ['robots', 'https://echoscribe.shop/robots.txt', 'text/plain'],
    ['sitemap', 'https://echoscribe.shop/sitemap.xml', 'application/xml'],
    ['favicon', 'https://echoscribe.shop/favicon.ico', 'image/x-icon'],
    ['social image', 'https://echoscribe.shop/brand/echo-scribe-og.png', 'image/png'],
  ];
  for (const [label, url, expectedType] of checks) {
    const response = await fetch(url, { redirect: 'follow' });
    assert.equal(response.status, 200, `${label} returned HTTP ${response.status}`);
    const contentType = response.headers.get('content-type') ?? '';
    assert.ok(contentType.toLowerCase().includes(expectedType), `${label} returned Content-Type ${contentType}`);
    const body = await response.arrayBuffer();
    assert.ok(body.byteLength > 0, `${label} returned an empty body`);
    console.log(`${label}: HTTP ${response.status}, ${contentType}`);
  }
}
