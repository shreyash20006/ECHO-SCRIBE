export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export interface SystemBarConfig {
  statusBarColor: string;
  navigationBarColor: string;
  backgroundColor: string;
  themeColor: string;
  isDark: boolean;
}

export interface PreferencesPluginLike {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
}

export const THEME_STORAGE_KEY: string;
export const DEFAULT_THEME_PREFERENCE: ThemePreference;
export const VALID_THEME_PREFERENCES: readonly ThemePreference[];
export const THEME_SYSTEM_BARS: Record<ResolvedTheme, SystemBarConfig>;

export function normalizeThemePreference(raw: unknown): ThemePreference;
export function resolveEffectiveTheme(
  preference: ThemePreference | string | null | undefined,
  systemPrefersDark: boolean,
): ResolvedTheme;
export function getSystemBarConfig(resolvedTheme: ResolvedTheme): SystemBarConfig;
export function readThemePreferenceSync(webStorage: Storage | null | undefined): ThemePreference;
export function writeThemePreferenceSync(
  webStorage: Storage | null | undefined,
  preference: ThemePreference | string,
): ThemePreference;
export function loadThemePreference(options: {
  preferencesPlugin?: PreferencesPluginLike | null;
  webStorage?: Storage | null;
}): Promise<ThemePreference>;
export function persistThemePreference(options: {
  preference: ThemePreference | string;
  preferencesPlugin?: PreferencesPluginLike | null;
  webStorage?: Storage | null;
}): Promise<ThemePreference>;
