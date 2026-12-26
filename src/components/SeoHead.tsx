import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import pageMetadata from '../seo-pages.json';

const SITE_ORIGIN = 'https://echoscribe.shop';
const SOCIAL_IMAGE = `${SITE_ORIGIN}/brand/echo-scribe-og.png`;

type PageMetadata = {
  title: string;
  description: string;
  path: string;
  indexable?: boolean;
};

const PUBLIC_PAGES = pageMetadata as Record<string, PageMetadata>;

function setMeta(selector: string, attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function setCanonical(href: string | null) {
  let element = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) {
    element?.remove();
    return;
  }
  if (!element) {
    element = document.createElement('link');
    element.rel = 'canonical';
    document.head.appendChild(element);
  }
  element.href = href;
}

function metadataFor(pathname: string): PageMetadata {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '/';
  const known = PUBLIC_PAGES[path];
  if (known) return known;
  if (path === '/library/my-library') {
    return {
      title: 'My Saved Library — ECHO SCRIBE',
      description: 'Your saved academic notes and resources on ECHO SCRIBE.',
      path,
      indexable: false,
    };
  }
  if (path.startsWith('/library/stream/') || path.startsWith('/library/course/')) {
    const slug = path.split('/').filter(Boolean).pop() || 'subjects';
    const label = slug.replace(/-/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
    return {
      title: `${label} Syllabus, Notes & PYQs — Digital Library | ECHO SCRIBE`,
      description: `Semester-wise ${label} subjects, university notes, PYQs and lab manual links on ECHO SCRIBE Digital Library.`,
      path,
      indexable: true,
    };
  }
  if (path.startsWith('/library/resource/')) {
    return {
      title: 'Study Resource — Digital Library | ECHO SCRIBE',
      description: 'Academic notes and study material on ECHO SCRIBE Digital Library.',
      path,
      indexable: true,
    };
  }
  if (path.startsWith('/app') || path === '/admin' || path.startsWith('/admin/')) {
    return { title: 'Private workspace — ECHO SCRIBE', description: 'Private ECHO SCRIBE account workspace.', path, indexable: false };
  }
  if (path.startsWith('/auth')) {
    return { title: 'Account verification — ECHO SCRIBE', description: 'ECHO SCRIBE account verification.', path, indexable: false };
  }
  return { title: 'Page not found — ECHO SCRIBE', description: 'This ECHO SCRIBE page could not be found.', path, indexable: false };
}

export function SeoHead() {
  const { pathname } = useLocation();

  useEffect(() => {
    const page = metadataFor(pathname);
    const url = `${SITE_ORIGIN}${page.path}`;
    const indexable = page.indexable !== false;

    document.title = page.title;
    setMeta('meta[name="description"]', 'name', 'description', page.description);
    setMeta('meta[name="robots"]', 'name', 'robots', indexable ? 'index, follow' : 'noindex, nofollow');
    setCanonical(indexable ? url : null);
    setMeta('meta[property="og:type"]', 'property', 'og:type', 'website');
    setMeta('meta[property="og:site_name"]', 'property', 'og:site_name', 'ECHO SCRIBE');
    setMeta('meta[property="og:title"]', 'property', 'og:title', page.title);
    setMeta('meta[property="og:description"]', 'property', 'og:description', page.description);
    setMeta('meta[property="og:url"]', 'property', 'og:url', url);
    setMeta('meta[property="og:image"]', 'property', 'og:image', SOCIAL_IMAGE);
    setMeta('meta[property="og:image:type"]', 'property', 'og:image:type', 'image/png');
    setMeta('meta[property="og:image:width"]', 'property', 'og:image:width', '1200');
    setMeta('meta[property="og:image:height"]', 'property', 'og:image:height', '630');
    setMeta('meta[property="og:image:alt"]', 'property', 'og:image:alt', 'ECHO SCRIBE — handwritten academic manuals and campus delivery');
    setMeta('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', page.title);
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', page.description);
    setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', SOCIAL_IMAGE);
    setMeta('meta[name="twitter:image:alt"]', 'name', 'twitter:image:alt', 'ECHO SCRIBE — handwritten academic manuals and campus delivery');
  }, [pathname]);

  return null;
}
