import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = process.cwd();
const dist = resolve(root, 'dist');
const pages = JSON.parse(await readFile(resolve(root, 'src/seo-pages.json'), 'utf8'));
const template = await readFile(resolve(dist, 'index.html'), 'utf8');
const image = 'https://echoscribe.shop/brand/echo-scribe-og.png';

const escapeAttribute = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

function setMeta(html, attribute, key, value) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`<meta(?=[^>]*\\b${attribute}="${escapedKey}")[^>]*>`, 'i');
  const replacement = `<meta ${attribute}="${key}" content="${escapeAttribute(value)}" />`;
  return matcher.test(html) ? html.replace(matcher, replacement) : html.replace('</head>', `    ${replacement}\n  </head>`);
}

function setCanonical(html, href) {
  const matcher = /<link\s+rel="canonical"[^>]*>/i;
  if (!href) return html.replace(matcher, '');
  const replacement = `<link rel="canonical" href="${escapeAttribute(href)}" />`;
  return matcher.test(html) ? html.replace(matcher, replacement) : html.replace('</head>', `    ${replacement}\n  </head>`);
}

for (const [path, page] of Object.entries(pages)) {
  const url = `https://echoscribe.shop${page.path}`;
  const indexable = page.indexable !== false;
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeAttribute(page.title)}</title>`);
  html = setMeta(html, 'name', 'description', page.description);
  html = setMeta(html, 'name', 'robots', indexable ? 'index, follow' : 'noindex, nofollow');
  html = setCanonical(html, indexable ? url : null);

  for (const [attribute, key, value] of [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', 'ECHO SCRIBE'],
    ['property', 'og:title', page.title],
    ['property', 'og:description', page.description],
    ['property', 'og:url', url],
    ['property', 'og:image', image],
    ['property', 'og:image:type', 'image/png'],
    ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'],
    ['property', 'og:image:alt', 'ECHO SCRIBE — handwritten academic manuals and campus delivery'],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', page.title],
    ['name', 'twitter:description', page.description],
    ['name', 'twitter:image', image],
    ['name', 'twitter:image:alt', 'ECHO SCRIBE — handwritten academic manuals and campus delivery'],
  ]) html = setMeta(html, attribute, key, value);

  const relative = path === '/' ? 'index.html' : `${path.slice(1)}/index.html`;
  const output = resolve(dist, relative);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, 'utf8');
  console.log(`Generated route metadata: ${path}`);
}
