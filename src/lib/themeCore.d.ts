export type ThemeMode = 'dark' | 'light';
export type ResolvedTheme = ThemeMode;
export type BorderRadiusPreset = 'compact' | 'standard' | 'rounded';
export type TypographyScalePreset = 'compact' | 'default' | 'comfortable';
export type LayoutDensityPreset = 'compact' | 'comfortable' | 'spacious';
export type NavStylePreset = 'sidebar-pill' | 'minimal-border' | 'high-contrast';
export type MobileNavStylePreset = 'bottom-bar' | 'floating-pill';

export interface GlobalThemeConfig {
  version: number;
  mode: ThemeMode;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  cardColor: string;
  textPrimary: string;
  textSecondary: string;
  borderColor: string;
  borderRadius: BorderRadiusPreset;
  typographyScale: TypographyScalePreset;
  layoutDensity: LayoutDensityPreset;
  navStyle: NavStylePreset;
  mobileNavStyle: MobileNavStylePreset;
  portalTagline: string;
  updatedAt: string | null;
}

export interface SystemBarConfig {
  statusBarColor: string;
  navigationBarColor: string;
  backgroundColor: string;
  themeColor: string;
  isDark: boolean;
}

export const THEME_STORAGE_KEY: string;
export const DEFAULT_THEME_PREFERENCE: ThemeMode;
export const VALID_THEME_MODES: readonly ThemeMode[];
export const VALID_BORDER_RADII: readonly BorderRadiusPreset[];
export const VALID_TYPOGRAPHY_SCALES: readonly TypographyScalePreset[];
export const VALID_LAYOUT_DENSITIES: readonly LayoutDensityPreset[];
export const VALID_NAV_STYLES: readonly NavStylePreset[];
export const VALID_MOBILE_NAV_STYLES: readonly MobileNavStylePreset[];
export const DARK_THEME_PRESET: Pick<
  GlobalThemeConfig,
  'mode' | 'accentColor' | 'backgroundColor' | 'surfaceColor' | 'cardColor' | 'textPrimary' | 'textSecondary' | 'borderColor'
>;
export const LIGHT_THEME_PRESET: Pick<
  GlobalThemeConfig,
  'mode' | 'accentColor' | 'backgroundColor' | 'surfaceColor' | 'cardColor' | 'textPrimary' | 'textSecondary' | 'borderColor'
>;
export const DEFAULT_GLOBAL_THEME_CONFIG: GlobalThemeConfig;
export const ACCENT_SWATCHES: readonly string[];
export const THEME_SYSTEM_BARS: Record<ThemeMode, SystemBarConfig>;

export function sanitizeHexColor(raw: unknown, fallback: string): string;
export function sanitizePortalTagline(raw: unknown, fallback?: string): string;
export function getContrastingInk(hexColor: string): string;
export function sanitizeGlobalThemeConfig(raw?: Record<string, unknown> | Partial<GlobalThemeConfig> | null): GlobalThemeConfig;
export function getSystemBarConfig(resolvedTheme: ThemeMode, customBg?: string): SystemBarConfig;
export function readGlobalThemeSync(webStorage: Storage | null | undefined): GlobalThemeConfig;
export function writeGlobalThemeSync(
  webStorage: Storage | null | undefined,
  config: Partial<GlobalThemeConfig>,
): GlobalThemeConfig;
export function buildThemeCssVariables(rawConfig: Partial<GlobalThemeConfig>): Record<string, string>;
