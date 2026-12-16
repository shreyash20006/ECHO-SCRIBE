export const THEME_STORAGE_KEY = 'echo_theme_preference';
export const DEFAULT_THEME_PREFERENCE = 'system';
export const VALID_THEME_PREFERENCES = ['light', 'dark', 'system'];

export const THEME_SYSTEM_BARS = {
  light: {
    statusBarColor: '#F5F5F0',
    navigationBarColor: '#F5F5F0',
    backgroundColor: '#F5F5F0',
    themeColor: '#F5F5F0',
    isDark: false,
  },
  dark: {
    statusBarColor: '#0A0A0A',
    navigationBarColor: '#171817',
    backgroundColor: '#0A0A0A',
    themeColor: '#0A0A0A',
    isDark: true,
  },
};

/**
 * Normalizes any persisted or user-supplied value into a valid theme preference.
 * Defaults to 'system' when unset or invalid.
 */
export function normalizeThemePreference(raw) {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_THEME_PREFERENCES.includes(normalized) ? normalized : DEFAULT_THEME_PREFERENCE;
}

/**
 * Resolves the effective rendered theme ('light' | 'dark') from user preference and OS setting.
 */
export function resolveEffectiveTheme(preference, systemPrefersDark) {
  const normalized = normalizeThemePreference(preference);
  if (normalized === 'light' || normalized === 'dark') {
    return normalized;
  }
  return systemPrefersDark ? 'dark' : 'light';
}

export function getSystemBarConfig(resolvedTheme) {
  return resolvedTheme === 'dark' ? THEME_SYSTEM_BARS.dark : THEME_SYSTEM_BARS.light;
}

export function readThemePreferenceSync(webStorage) {
  if (!webStorage) return DEFAULT_THEME_PREFERENCE;
  try {
    return normalizeThemePreference(webStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function writeThemePreferenceSync(webStorage, preference) {
  const normalized = normalizeThemePreference(preference);
  if (!webStorage) return normalized;
  try {
    webStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  return normalized;
}

export async function loadThemePreference({ preferencesPlugin, webStorage }) {
  const syncFallback = readThemePreferenceSync(webStorage);
  if (!preferencesPlugin || typeof preferencesPlugin.get !== 'function') {
    return syncFallback;
  }
  try {
    const result = await preferencesPlugin.get({ key: THEME_STORAGE_KEY });
    if (result && typeof result.value === 'string' && VALID_THEME_PREFERENCES.includes(result.value.trim().toLowerCase())) {
      const normalized = normalizeThemePreference(result.value);
      writeThemePreferenceSync(webStorage, normalized);
      return normalized;
    }
  } catch {
    // Fall back to synchronous mirror when Capacitor Preferences fails.
  }
  return syncFallback;
}

export async function persistThemePreference({ preference, preferencesPlugin, webStorage }) {
  const normalized = writeThemePreferenceSync(webStorage, preference);
  if (preferencesPlugin && typeof preferencesPlugin.set === 'function') {
    try {
      await preferencesPlugin.set({ key: THEME_STORAGE_KEY, value: normalized });
    } catch {
      // Keep synchronous mirror intact even if native plugin write rejects.
    }
  }
  return normalized;
}
