import { getRoleLandingPath } from './nativeRouting.js';

export type PostLoginLandingOption = 'A' | 'B' | 'C';

export const POST_LOGIN_LANDING_STORAGE_KEY = 'echo-post-login-landing';

const DEFAULT_LANDING: PostLoginLandingOption = 'C';

export function normalizeLandingOption(raw: string | null | undefined): PostLoginLandingOption | null {
  const value = String(raw || '').trim().toUpperCase();
  if (value === 'A' || value === 'B' || value === 'C') return value;
  return null;
}

function readEnvLanding(): PostLoginLandingOption {
  return normalizeLandingOption(import.meta.env.VITE_POST_LOGIN_LANDING) ?? DEFAULT_LANDING;
}

function readStoredDevLanding(): PostLoginLandingOption | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  try {
    return normalizeLandingOption(window.localStorage.getItem(POST_LOGIN_LANDING_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function persistDevLandingOverride(option: PostLoginLandingOption): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POST_LOGIN_LANDING_STORAGE_KEY, option);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function consumeDevLandingQuery(): PostLoginLandingOption | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = normalizeLandingOption(params.get('landing'));
    if (!fromQuery) return readStoredDevLanding();
    persistDevLandingOverride(fromQuery);
    params.delete('landing');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
    return fromQuery;
  } catch {
    return readStoredDevLanding();
  }
}

export function getPostLoginLandingOption(): PostLoginLandingOption {
  if (import.meta.env.DEV) {
    const override = consumeDevLandingQuery() ?? readStoredDevLanding();
    if (override) return override;
  }
  return readEnvLanding();
}

export function getStaffConsoleLinks(roles: string[] = []): Array<{ label: string; to: string }> {
  const roleSet = new Set(Array.isArray(roles) ? roles : []);
  const links: Array<{ label: string; to: string }> = [];
  if (roleSet.has('admin')) links.push({ label: 'Switch to Admin', to: '/admin' });
  if (roleSet.has('writer')) links.push({ label: 'Switch to Writer', to: '/app/writer' });
  if (roleSet.has('runner')) links.push({ label: 'Switch to Runner', to: '/app/runner' });
  return links;
}

export function getPostLoginLandingPath(roles: string[] = []): string {
  const option = getPostLoginLandingOption();
  if (option === 'A') return '/app';
  if (option === 'B') return '/';
  return getRoleLandingPath(roles);
}

export function resolveCampusSearchPath(rawQuery: string): string {
  const query = rawQuery.trim();
  if (!query) return '/app/explore';
  const lowered = query.toLowerCase();
  if (/\b(notes?|pyqs?|library)\b/.test(lowered)) {
    return `/library/browse?q=${encodeURIComponent(query)}`;
  }
  if (/\b(mentor|mentorship|1:1|session)s?\b/.test(lowered)) {
    return '/mentorship';
  }
  if (/\b(service|resume|viva|sop|interview)s?\b/.test(lowered)) {
    return '/app/services';
  }
  if (/\bwallet\b/.test(lowered)) {
    return '/app/wallet';
  }
  return `/app/explore?q=${encodeURIComponent(query)}`;
}
