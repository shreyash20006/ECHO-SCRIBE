import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { applyNativeSystemBars, isNativeApp } from '../lib/nativeBridge';
import {
  DEFAULT_THEME_PREFERENCE,
  getSystemBarConfig,
  loadThemePreference,
  normalizeThemePreference,
  persistThemePreference,
  readThemePreferenceSync,
  resolveEffectiveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from '../lib/themeCore.js';

type ThemeContextValue = {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  systemPrefersDark: boolean;
  setPreference: (next: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  preference: DEFAULT_THEME_PREFERENCE,
  resolvedTheme: 'light',
  systemPrefersDark: false,
  setPreference: () => {},
});

function getSystemDarkPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function applyDocumentTheme(preference: ThemePreference, resolvedTheme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const barConfig = getSystemBarConfig(resolvedTheme);
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme;
  root.dataset.themePreference = preference;
  root.classList.toggle('dark', resolvedTheme === 'dark');
  root.style.colorScheme = resolvedTheme;
  root.style.backgroundColor = barConfig.backgroundColor;

  if (document.body) {
    document.body.style.backgroundColor = barConfig.backgroundColor;
  }

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', barConfig.themeColor);
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    readThemePreferenceSync(typeof window !== 'undefined' ? window.localStorage : null),
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => getSystemDarkPreference());

  const resolvedTheme = useMemo(
    () => resolveEffectiveTheme(preference, systemPrefersDark),
    [preference, systemPrefersDark],
  );

  // Sync from Capacitor Preferences on startup so native store and localStorage agree.
  useEffect(() => {
    let active = true;
    const webStorage = typeof window !== 'undefined' ? window.localStorage : null;
    const nativePrefs = isNativeApp() ? Preferences : null;
    void loadThemePreference({ preferencesPlugin: nativePrefs, webStorage }).then(loaded => {
      if (active) {
        setPreferenceState(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Listen to OS dark/light mode changes automatically when System Default is active.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const syncSystem = (matches?: boolean) => {
      setSystemPrefersDark(typeof matches === 'boolean' ? matches : media.matches);
    };
    const handleMediaChange = (event: MediaQueryListEvent) => syncSystem(event.matches);

    syncSystem(media.matches);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', handleMediaChange);
    } else if (typeof media.addListener === 'function') {
      media.addListener(handleMediaChange);
    }

    let appStateHandle: Promise<{ remove: () => Promise<void> }> | null = null;
    if (isNativeApp()) {
      appStateHandle = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          syncSystem(getSystemDarkPreference());
        }
      });
    }

    return () => {
      if (typeof media.removeEventListener === 'function') {
        media.removeEventListener('change', handleMediaChange);
      } else if (typeof media.removeListener === 'function') {
        media.removeListener(handleMediaChange);
      }
      if (appStateHandle) {
        void appStateHandle.then(handle => handle.remove());
      }
    };
  }, []);

  // Apply DOM tokens and Android system bars immediately whenever theme changes.
  useEffect(() => {
    applyDocumentTheme(preference, resolvedTheme);
    void applyNativeSystemBars(resolvedTheme);
  }, [preference, resolvedTheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    const normalized = normalizeThemePreference(next);
    setPreferenceState(normalized);
    const webStorage = typeof window !== 'undefined' ? window.localStorage : null;
    const nativePrefs = isNativeApp() ? Preferences : null;
    void persistThemePreference({
      preference: normalized,
      preferencesPlugin: nativePrefs,
      webStorage,
    });
  }, []);

  const value = useMemo(
    () => ({
      preference,
      resolvedTheme,
      systemPrefersDark,
      setPreference,
    }),
    [preference, resolvedTheme, systemPrefersDark, setPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
