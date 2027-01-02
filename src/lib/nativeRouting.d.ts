export const NATIVE_OAUTH_REDIRECT: string;

export type NativeDeepLinkResult =
  | { kind: 'ignored' }
  | { kind: 'oauth'; url: string }
  | { kind: 'route'; to: string };

export function parseNativeDeepLink(rawUrl: string): NativeDeepLinkResult;

export type OAuthCallbackResult =
  | { ok: true; mode: 'pkce'; code: string }
  | { ok: true; mode: 'tokens'; accessToken: string; refreshToken: string }
  | { ok: false; reason: string };

export function parseOAuthCallbackParams(rawUrl: string): OAuthCallbackResult;

export type NativeBackDecision =
  | { action: 'close_overlay' }
  | { action: 'confirm_leave_workflow'; nextTimestamp: number }
  | { action: 'history_back' }
  | { action: 'navigate'; to: string }
  | { action: 'prompt_exit'; nextTimestamp: number }
  | { action: 'exit_app' };

export function resolveNativeBackDecision(params: {
  pathname: string;
  hasOpenOverlay?: boolean;
  hasUnsavedWorkflow?: boolean;
  canGoBack?: boolean;
  lastBackAttemptAt?: number;
  now?: number;
}): NativeBackDecision;

export type MobileNavItem = {
  id: 'home' | 'orders' | 'new_order' | 'library' | 'writer' | 'runner' | 'alerts' | 'admin' | 'profile';
  label: string;
  to: string;
};

export function getAuthorizedMobileNavItems(roles?: string[]): MobileNavItem[];

export function getRoleLandingPath(roles?: string[]): string;
