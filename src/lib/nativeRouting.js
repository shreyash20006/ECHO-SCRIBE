import { extractOpaqueHandoverRef, isOpaqueHandoverRef } from './handoverQr.js';

export const NATIVE_OAUTH_REDIRECT = 'shop.echoscribe.app://auth-callback';
const SUPPORTED_WEB_HOSTS = new Set(['www.echoscribe.shop', 'echoscribe.shop']);

const ALLOWED_DEEP_LINK_PATTERNS = [
  /^\/$/,
  /^\/how-it-works$/,
  /^\/about$/,
  /^\/about-founder$/,
  /^\/pricing$/,
  /^\/services$/,
  /^\/ambassador$/,
  /^\/library$/,
  /^\/library\/store$/,
  /^\/login$/,
  /^\/terms$/,
  /^\/privacy$/,
  /^\/roadmap$/,
  /^\/roadmap\/(bpharm|btech)$/,
  /^\/join\/(writer|delivery-partner)$/,
  /^\/app$/,
  /^\/app\/explore$/,
  /^\/app\/explore\/[a-z0-9-]+$/i,
  /^\/app\/mentorship$/,
  /^\/app\/orders$/,
  /^\/app\/orders\/new$/,
  /^\/app\/pricing$/,
  /^\/app\/wallet$/,
  /^\/app\/services$/,
  /^\/app\/refer$/,
  /^\/app\/writer$/,
  /^\/app\/runner$/,
  /^\/app\/profile$/,
  /^\/app\/alerts$/,
  /^\/app\/handover$/,
  /^\/app\/application\/[a-z0-9-]+$/i,
  /^\/admin$/,
  /^\/admin\/runner-applications\/[a-z0-9-]+$/i,
];

function isAllowedAppPath(pathname) {
  return ALLOWED_DEEP_LINK_PATTERNS.some(pattern => pattern.test(pathname));
}

function isStrictNativeOAuthUrl(parsed) {
  return (
    parsed.protocol === 'shop.echoscribe.app:'
    && parsed.hostname.toLowerCase() === 'auth-callback'
    && (parsed.pathname === '' || parsed.pathname === '/')
  );
}

/**
 * Parses incoming Capacitor appUrlOpen links (custom OAuth scheme, handover QR links,
 * and verified HTTPS App Links) into safe internal route actions.
 * Rejects untrusted origins (even if they carry ?ref=echohv_...) and never trusts raw ?code= OTPs.
 */
export function parseNativeDeepLink(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return { kind: 'ignored' };

  if (isOpaqueHandoverRef(input)) {
    return { kind: 'route', to: `/app/handover?ref=${encodeURIComponent(input.toLowerCase())}` };
  }

  try {
    const parsed = new URL(input);

    if (isStrictNativeOAuthUrl(parsed)) {
      return { kind: 'oauth', url: input };
    }

    const isCustomAppScheme = parsed.protocol === 'shop.echoscribe.app:';
    const isVerifiedHttps = parsed.protocol === 'https:' && SUPPORTED_WEB_HOSTS.has(parsed.hostname.toLowerCase());

    if (!isCustomAppScheme && !isVerifiedHttps) {
      return { kind: 'ignored' };
    }

    let pathname = parsed.pathname || '/';
    if (isCustomAppScheme && parsed.host) {
      if (parsed.host === 'auth-callback') {
        return { kind: 'ignored' };
      }
      pathname = `/${parsed.host}${pathname === '/' ? '' : pathname}`;
    }
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }

    if (pathname === '/app/handover') {
      const opaqueRef = extractOpaqueHandoverRef(input);
      if (opaqueRef) {
        return { kind: 'route', to: `/app/handover?ref=${encodeURIComponent(opaqueRef)}` };
      }
    }

    if (!isAllowedAppPath(pathname)) {
      return { kind: 'ignored' };
    }

    // Never forward ?code= on handover links; preserve safe query/hash elsewhere.
    const params = new URLSearchParams(parsed.search);
    if (pathname === '/app/handover') {
      params.delete('code');
    }
    const query = params.toString();
    const hash = pathname === '/app/profile' ? parsed.hash : '';
    return {
      kind: 'route',
      to: `${pathname}${query ? `?${query}` : ''}${hash}`,
    };
  } catch {
    return { kind: 'ignored' };
  }
}

export function parseOAuthCallbackParams(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (!isStrictNativeOAuthUrl(parsed)) {
      return { ok: false, reason: 'unexpected_callback_origin' };
    }

    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const oauthError = parsed.searchParams.get('error') || hashParams.get('error');
    if (oauthError) {
      return { ok: false, reason: 'provider_error' };
    }

    const code = (parsed.searchParams.get('code') || '').trim();
    if (code) {
      if (code.length < 8 || code.length > 512) {
        return { ok: false, reason: 'malformed_code' };
      }
      return { ok: true, mode: 'pkce', code };
    }

    const accessToken = (hashParams.get('access_token') || '').trim();
    const refreshToken = (hashParams.get('refresh_token') || '').trim();
    if (accessToken && refreshToken) {
      return { ok: true, mode: 'tokens', accessToken, refreshToken };
    }

    return { ok: false, reason: 'missing_credentials' };
  } catch {
    return { ok: false, reason: 'malformed_url' };
  }
}

/**
 * Determines safe hardware back-button behavior on Android so modals close cleanly,
 * active workflows are not lost accidentally, and root routes require double-back to exit.
 */
export function resolveNativeBackDecision({
  pathname,
  hasOpenOverlay = false,
  hasUnsavedWorkflow = false,
  canGoBack = false,
  lastBackAttemptAt = 0,
  now = Date.now(),
}) {
  if (hasOpenOverlay) {
    return { action: 'close_overlay' };
  }

  const cleanPath = String(pathname || '/');
  const isProtectedSubRoute =
    cleanPath === '/app/orders/new'
    || cleanPath === '/app/handover'
    || cleanPath.startsWith('/app/application/')
    || cleanPath.startsWith('/admin/runner-applications/');

  if (hasUnsavedWorkflow && (now - lastBackAttemptAt > 2000)) {
    return { action: 'confirm_leave_workflow', nextTimestamp: now };
  }

  if (isProtectedSubRoute) {
    if (canGoBack) return { action: 'history_back' };
    return { action: 'navigate', to: cleanPath.startsWith('/admin') ? '/admin' : '/app' };
  }

  if (
    cleanPath === '/app/orders'
    || cleanPath === '/app/writer'
    || cleanPath === '/app/runner'
    || cleanPath === '/app/profile'
    || cleanPath === '/app/alerts'
    || cleanPath === '/library'
  ) {
    return { action: 'navigate', to: '/app' };
  }

  if (cleanPath !== '/' && cleanPath !== '/app' && cleanPath !== '/admin' && canGoBack) {
    return { action: 'history_back' };
  }

  if (now - lastBackAttemptAt <= 2000) {
    return { action: 'exit_app' };
  }
  return { action: 'prompt_exit', nextTimestamp: now };
}

/**
 * Builds role-scoped bottom navigation items for authenticated native Android portals.
 * Never exposes Admin, Writer, or Runner tabs unless the backend role is present.
 */
export function getAuthorizedMobileNavItems(roles = []) {
  const roleSet = new Set(Array.isArray(roles) ? roles : []);
  const items = [];

  if (roleSet.has('admin')) {
    items.push({ id: 'admin', label: 'Admin', to: '/admin' });
    items.push({ id: 'orders', label: 'Orders', to: '/app/orders' });
    if (roleSet.has('writer')) items.push({ id: 'writer', label: 'Work', to: '/app/writer' });
    if (roleSet.has('runner')) items.push({ id: 'runner', label: 'Runner', to: '/app/runner' });
    items.push({ id: 'profile', label: 'Profile', to: '/app/profile' });
    return items;
  }

  if (roleSet.has('writer')) {
    items.push({ id: 'home', label: 'Home', to: '/app?home=1' });
    items.push({ id: 'writer', label: 'Work', to: '/app/writer' });
    items.push({ id: 'orders', label: 'Orders', to: '/app/orders' });
    items.push({ id: 'alerts', label: 'Alerts', to: '/app/alerts' });
    items.push({ id: 'profile', label: 'Profile', to: '/app/profile' });
    return items;
  }

  if (roleSet.has('runner')) {
    items.push({ id: 'home', label: 'Home', to: '/app?home=1' });
    items.push({ id: 'runner', label: 'Runner', to: '/app/runner' });
    items.push({ id: 'orders', label: 'Orders', to: '/app/orders' });
    items.push({ id: 'alerts', label: 'Alerts', to: '/app/alerts' });
    items.push({ id: 'profile', label: 'Profile', to: '/app/profile' });
    return items;
  }

  // Student / Customer portal
  items.push({ id: 'home', label: 'Home', to: '/app' });
  items.push({ id: 'orders', label: 'Orders', to: '/app/orders' });
  items.push({ id: 'new_order', label: '+ New', to: '/app/orders/new' });
  items.push({ id: 'library', label: 'Library', to: '/library' });
  items.push({ id: 'profile', label: 'Profile', to: '/app/profile' });
  return items;
}

/**
 * Resolves the primary landing dashboard path for an authenticated user's roles.
 */
export function getRoleLandingPath(roles = []) {
  const roleSet = new Set(Array.isArray(roles) ? roles : []);
  if (roleSet.has('admin')) return '/admin';
  if (roleSet.has('writer')) return '/app/writer';
  if (roleSet.has('runner')) return '/app/runner';
  return '/app';
}
