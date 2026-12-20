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

const escapeHtml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function buildSeoFallbackHtml(path, page) {
  if (page.indexable === false) return '';
  const navLinks = [
    ['/', 'Home'],
    ['/how-it-works', 'How it works'],
    ['/pricing', 'Pricing'],
    ['/mentorship', 'ECHO CONNECT'],
    ['/about', 'About ECHO SCRIBE'],
    ['/join/writer', 'Become a writer'],
    ['/join/delivery-partner', 'Become a runner'],
    ['/terms', 'Terms'],
    ['/privacy', 'Privacy'],
  ]
    .map(([href, label]) => `<a href="${href}" style="color:#B6F20D;margin-right:14px;text-decoration:none;font-weight:600;">${escapeHtml(label)}</a>`)
    .join('');

  const homeExtra =
    path === '/'
      ? `<section aria-label="Service overview" style="margin-top:24px;">
          <h2 style="font-size:20px;margin:0 0 8px;">Handwritten academic manuals, transparent quotes &amp; 4-stage campus delivery</h2>
          <p style="color:#D6DAD0;line-height:1.6;">ECHO SCRIBE connects students who need handwritten lab manuals and practical files with verified campus writers and delivery runners across India. Confirm your quote before work begins, pay safely with Cashfree verified checkout, and track every handover via QR &amp; OTP.</p>
          <h3 style="font-size:16px;margin:20px 0 8px;">Frequently asked questions</h3>
          <dl style="color:#D6DAD0;line-height:1.6;">
            <dt style="font-weight:700;color:#F5F5F0;">Do I send my blank manual?</dt>
            <dd style="margin:0 0 10px;">No. Upload reference material and instructions only. A campus runner coordinates collection of the blank physical manual separately.</dd>
            <dt style="font-weight:700;color:#F5F5F0;">When does work begin?</dt>
            <dd style="margin:0 0 10px;">After we review your request and you confirm the final quote. Submitting an estimate request does not start work.</dd>
            <dt style="font-weight:700;color:#F5F5F0;">Can I apply from another college?</dt>
            <dd style="margin:0;">Yes. Writer and delivery partner applications are open to people from other colleges and outside campus, subject to review.</dd>
          </dl>
        </section>`
      : '';

  return `<main data-seo-prerender="true" style="max-width:860px;margin:0 auto;padding:40px 20px;background:#0A0A0A;color:#F5F5F0;font-family:Inter,system-ui,sans-serif;">
      <p style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#B6F20D;font-weight:700;margin:0 0 10px;">ECHO SCRIBE · STUDENT TO STUDENT. ON CAMPUS.</p>
      <h1 style="font-size:32px;line-height:1.15;margin:0 0 12px;">${escapeHtml(page.title)}</h1>
      <p style="font-size:16px;line-height:1.6;color:#D6DAD0;margin:0 0 20px;">${escapeHtml(page.description)}</p>
      ${homeExtra}
      <nav aria-label="Public site links" style="margin-top:24px;padding-top:16px;border-top:1px solid #292D28;font-size:14px;line-height:1.9;">${navLinks}</nav>
    </main>`;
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

  const fallbackHtml = buildSeoFallbackHtml(path, page);
  if (fallbackHtml) {
    html = html.replace('<div id="root"></div>', `<div id="root">${fallbackHtml}</div>`);
  }

  const relative = path === '/' ? 'index.html' : `${path.slice(1)}/index.html`;
  const output = resolve(dist, relative);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, 'utf8');
  console.log(`Generated route metadata: ${path}`);
}
