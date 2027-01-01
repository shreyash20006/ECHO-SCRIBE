import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { Network, type ConnectionStatus } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { supabase } from './supabase';
import {
  NATIVE_OAUTH_REDIRECT,
  parseNativeDeepLink,
  parseOAuthCallbackParams,
  resolveNativeBackDecision,
} from './nativeRouting.js';
import { triggerNativeHaptic } from './nativeCapabilities';
import { getSystemBarConfig, type ResolvedTheme } from './themeCore.js';

export { NATIVE_OAUTH_REDIRECT } from './nativeRouting.js';

const CANONICAL_WEB_ORIGIN = 'https://www.echoscribe.shop';

type EchoSystemUiPluginInterface = {
  setSystemBars(options: {
    statusBarColor: string;
    navigationBarColor: string;
    backgroundColor: string;
    isDark: boolean;
  }): Promise<void>;
};

const EchoSystemUi = registerPlugin<EchoSystemUiPluginInterface>('EchoSystemUi');

let shellInitialized = false;
let splashHidden = false;
let activeWorkflowProtected = false;
const overlayHandlers = new Set<() => boolean>();

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  const href = String(url || '').trim();
  if (!href) return;
  if (!isNativeApp()) {
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    await Browser.open({ url: href, presentationStyle: 'popover' });
  } catch {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
}

export function isAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

if (typeof document !== 'undefined' && isNativeApp()) {
  document.documentElement.dataset.platform = Capacitor.getPlatform();
  document.documentElement.classList.add('native-android-shell');
}

export function getAuthEmailRedirectUrl(nextPath: string): string {
  const cleanNext = nextPath.startsWith('/') ? nextPath : '/app';
  if (isNativeApp()) {
    return `${CANONICAL_WEB_ORIGIN}${cleanNext}`;
  }
  return `${location.origin}${cleanNext}`;
}

export function setActiveWorkflowGuard(active: boolean): void {
  activeWorkflowProtected = active;
}

export function registerBackOverlayHandler(handler: () => boolean): () => void {
  overlayHandlers.add(handler);
  return () => {
    overlayHandlers.delete(handler);
  };
}

export function tryConsumeBackOverlay(): boolean {
  for (const handler of [...overlayHandlers].reverse()) {
    if (handler()) {
      return true;
    }
  }
  return false;
}

export async function hideNativeSplash(): Promise<void> {
  if (splashHidden || !isNativeApp()) return;
  splashHidden = true;
  try {
    await SplashScreen.hide({ fadeOutDuration: 220 });
  } catch {
    // Ignore if splash screen plugin is unavailable or already dismissed.
  }
}

export async function applyNativeSystemBars(resolvedTheme: ResolvedTheme): Promise<void> {
  if (!isNativeApp()) return;
  const barConfig = getSystemBarConfig(resolvedTheme);

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: barConfig.statusBarColor });
    await StatusBar.setStyle({ style: barConfig.isDark ? Style.Light : Style.Dark });
  } catch {
    // StatusBar may not be supported on older webviews.
  }

  if (isAndroidApp()) {
    try {
      await EchoSystemUi.setSystemBars({
        statusBarColor: barConfig.statusBarColor,
        navigationBarColor: barConfig.navigationBarColor,
        backgroundColor: barConfig.backgroundColor,
        isDark: barConfig.isDark,
      });
    } catch {
      // Ignore if custom plugin is unavailable in browser/older build.
    }
  }
}

export async function initNativeShell(): Promise<() => void> {
  if (!isNativeApp() || shellInitialized) return () => {};
  shellInitialized = true;

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.platform = Capacitor.getPlatform();
    document.documentElement.classList.add('native-android-shell');
  }

  const initialTheme: ResolvedTheme =
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
      ? 'dark'
      : 'light';
  await applyNativeSystemBars(initialTheme);

  const handles: Array<Promise<{ remove: () => Promise<void> }>> = [];
  const scrollFocusedField = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  };

  if (isAndroidApp()) {
    const updateKeyboardVars = (heightPx: number) => {
      if (typeof document === 'undefined') return;
      document.documentElement.style.setProperty('--keyboard-height', `${Math.max(0, heightPx)}px`);
      document.body.classList.toggle('keyboard-open', heightPx > 0);
    };

    handles.push(
      Keyboard.addListener('keyboardWillShow', info => updateKeyboardVars(info.keyboardHeight)),
    );
    handles.push(
      Keyboard.addListener('keyboardDidShow', info => updateKeyboardVars(info.keyboardHeight)),
    );
    handles.push(
      Keyboard.addListener('keyboardWillHide', () => updateKeyboardVars(0)),
    );
    handles.push(
      Keyboard.addListener('keyboardDidHide', () => updateKeyboardVars(0)),
    );
    document.addEventListener('focusin', scrollFocusedField);
  }

  return () => {
    shellInitialized = false;
    document.removeEventListener('focusin', scrollFocusedField);
    for (const h of handles) {
      void h.then(listener => listener.remove());
    }
  };
}

export function subscribeNetworkStatus(
  onStatus: (status: ConnectionStatus) => void,
): () => void {
  if (!isNativeApp()) {
    const syncWeb = () => {
      onStatus({
        connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
        connectionType: navigator?.onLine ? 'unknown' : 'none',
      });
    };
    syncWeb();
    window.addEventListener('online', syncWeb);
    window.addEventListener('offline', syncWeb);
    return () => {
      window.removeEventListener('online', syncWeb);
      window.removeEventListener('offline', syncWeb);
    };
  }

  let active = true;
  void Network.getStatus()
    .then(status => {
      if (active) onStatus(status);
    })
    .catch(() => {});

  const handlePromise = Network.addListener('networkStatusChange', status => {
    if (active) onStatus(status);
  });

  return () => {
    active = false;
    void handlePromise.then(handle => handle.remove());
  };
}

export async function startGoogleOAuth(nextPath: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error('Sign-in is temporarily unavailable. Please try again later.') };

  if (!isNativeApp()) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}${nextPath}` },
    });
    return { error: error ? new Error(error.message) : null };
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: NATIVE_OAUTH_REDIRECT,
      skipBrowserRedirect: true,
    },
  });
  if (error) return { error: new Error(error.message) };
  if (data?.url) {
    await Browser.open({ url: data.url, presentationStyle: 'popover' });
  }
  return { error: null };
}

export async function startMicrosoftOAuth(nextPath: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error('Sign-in is temporarily unavailable. Please try again later.') };

  if (!isNativeApp()) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: {
        scopes: 'email',
        redirectTo: `${location.origin}${nextPath}`,
      },
    });
    return { error: error ? new Error(error.message) : null };
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'azure',
    options: {
      scopes: 'email',
      redirectTo: NATIVE_OAUTH_REDIRECT,
      skipBrowserRedirect: true,
    },
  });
  if (error) return { error: new Error(error.message) };
  if (data?.url) {
    await Browser.open({ url: data.url, presentationStyle: 'popover' });
  }
  return { error: null };
}

export function initNativeAppListeners(options: {
  navigate: (to: string, navOptions?: { state?: unknown }) => void;
  getPathname: () => string;
  onResume?: () => Promise<void> | void;
  onBackNotice?: (message: string) => void;
}): () => void {
  if (!isNativeApp()) return () => {};

  const handles: Array<Promise<{ remove: () => Promise<void> }>> = [];
  let lastBackAttemptAt = 0;

  handles.push(
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (supabase) {
        if (isActive) {
          void supabase.auth.startAutoRefresh();
          void options.onResume?.();
        } else {
          void supabase.auth.stopAutoRefresh();
        }
      }
    }),
  );

  handles.push(
    CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url) return;

      const parsed = parseNativeDeepLink(url);
      if (parsed.kind === 'route') {
        options.navigate(parsed.to);
        return;
      }

      if (parsed.kind !== 'oauth' || !supabase) return;

      try {
        await Browser.close();
      } catch {
        // Browser may already be closed.
      }
      try {
        const callback = parseOAuthCallbackParams(parsed.url);
        if (!callback.ok) {
          void triggerNativeHaptic('error');
          options.navigate('/login?oauth_error=1');
          return;
        }
        if (callback.mode === 'pkce') {
          const { data, error } = await supabase.auth.exchangeCodeForSession(callback.code);
          if (error || !data?.session) {
            void triggerNativeHaptic('error');
            options.navigate('/login?oauth_error=1');
            return;
          }
          void triggerNativeHaptic('success');
          options.navigate('/login');
          return;
        }
        const { data, error } = await supabase.auth.setSession({
          access_token: callback.accessToken,
          refresh_token: callback.refreshToken,
        });
        if (error || !data?.session) {
          void triggerNativeHaptic('error');
          options.navigate('/login?oauth_error=1');
          return;
        }
        void triggerNativeHaptic('success');
        options.navigate('/login');
      } catch {
        void triggerNativeHaptic('error');
        options.navigate('/login?oauth_error=1');
      }
    }),
  );

  handles.push(
    CapApp.addListener('backButton', ({ canGoBack }) => {
      const closedOverlay = tryConsumeBackOverlay();

      const decision = resolveNativeBackDecision({
        pathname: options.getPathname(),
        hasOpenOverlay: closedOverlay,
        hasUnsavedWorkflow: activeWorkflowProtected,
        canGoBack,
        lastBackAttemptAt,
        now: Date.now(),
      });

      if (decision.action === 'close_overlay') {
        return;
      }
      if (decision.action === 'confirm_leave_workflow') {
        lastBackAttemptAt = decision.nextTimestamp;
        void triggerNativeHaptic('warning');
        options.onBackNotice?.('Press back again to leave this active form.');
        return;
      }
      if (decision.action === 'history_back') {
        window.history.back();
        return;
      }
      if (decision.action === 'navigate') {
        options.navigate(decision.to, decision.to === '/app' ? { state: { fromBack: true } } : undefined);
        return;
      }
      if (decision.action === 'prompt_exit') {
        lastBackAttemptAt = decision.nextTimestamp;
        options.onBackNotice?.('Press back again to exit ECHO SCRIBE.');
        return;
      }
      void CapApp.exitApp();
    }),
  );

  return () => {
    for (const h of handles) {
      void h.then(listener => listener.remove());
    }
  };
}
