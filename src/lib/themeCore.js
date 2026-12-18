export const THEME_STORAGE_KEY = 'echo_global_theme_v1';
export const DEFAULT_THEME_PREFERENCE = 'dark';
export const VALID_THEME_MODES = ['dark', 'light'];
export const VALID_BORDER_RADII = ['compact', 'standard', 'rounded'];
export const VALID_TYPOGRAPHY_SCALES = ['compact', 'default', 'comfortable'];
export const VALID_LAYOUT_DENSITIES = ['compact', 'comfortable', 'spacious'];
export const VALID_NAV_STYLES = ['sidebar-pill', 'minimal-border', 'high-contrast'];
export const VALID_MOBILE_NAV_STYLES = ['bottom-bar', 'floating-pill'];

export const DARK_THEME_PRESET = {
  mode: 'dark',
  accentColor: '#B6F20D',
  backgroundColor: '#0A0A0A',
  surfaceColor: '#171817',
  cardColor: '#222522',
  textPrimary: '#F5F5F0',
  textSecondary: '#92978F',
  borderColor: '#343834',
};

export const LIGHT_THEME_PRESET = {
  mode: 'light',
  accentColor: '#B6F20D',
  backgroundColor: '#F5F5F0',
  surfaceColor: '#FFFFFF',
  cardColor: '#EFEFE8',
  textPrimary: '#0A0A0A',
  textSecondary: '#545750',
  borderColor: '#D4D6CE',
};

export const DEFAULT_GLOBAL_THEME_CONFIG = {
  version: 1,
  ...DARK_THEME_PRESET,
  borderRadius: 'standard',
  typographyScale: 'default',
  layoutDensity: 'comfortable',
  navStyle: 'sidebar-pill',
  mobileNavStyle: 'bottom-bar',
  portalTagline: 'Student to student. On campus.',
  updatedAt: null,
};

export const ACCENT_SWATCHES = ['#B6F20D', '#A3E635', '#22C55E', '#38BDF8', '#F59E0B'];

export const THEME_SYSTEM_BARS = {
  light: {
    statusBarColor: '#F5F5F0',
    navigationBarColor: '#FFFFFF',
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

export function sanitizeHexColor(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(cleaned) ? cleaned : fallback;
}

export function sanitizePortalTagline(raw, fallback = DEFAULT_GLOBAL_THEME_CONFIG.portalTagline) {
  if (typeof raw !== 'string') return fallback;
  const stripped = raw.replace(/[<>{};]/g, '').trim().slice(0, 80);
  return stripped.length >= 3 ? stripped : fallback;
}

function getRelativeLuminance(hex) {
  const clean = sanitizeHexColor(hex, '#B6F20D').slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastingInk(hexColor) {
  return getRelativeLuminance(hexColor) > 0.38 ? '#141F00' : '#FFFFFF';
}

export function sanitizeGlobalThemeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const mode = VALID_THEME_MODES.includes(String(source.mode || '').trim().toLowerCase())
    ? String(source.mode).trim().toLowerCase()
    : DEFAULT_GLOBAL_THEME_CONFIG.mode;
  const preset = mode === 'light' ? LIGHT_THEME_PRESET : DARK_THEME_PRESET;

  const versionNum = Number(source.version);
  return {
    version: Number.isInteger(versionNum) && versionNum >= 1 ? versionNum : 1,
    mode,
    accentColor: sanitizeHexColor(source.accentColor ?? source.accent_color, preset.accentColor),
    backgroundColor: sanitizeHexColor(source.backgroundColor ?? source.background_color, preset.backgroundColor),
    surfaceColor: sanitizeHexColor(source.surfaceColor ?? source.surface_color, preset.surfaceColor),
    cardColor: sanitizeHexColor(source.cardColor ?? source.card_color, preset.cardColor),
    textPrimary: sanitizeHexColor(source.textPrimary ?? source.text_primary, preset.textPrimary),
    textSecondary: sanitizeHexColor(source.textSecondary ?? source.text_secondary, preset.textSecondary),
    borderColor: sanitizeHexColor(source.borderColor ?? source.border_color, preset.borderColor),
    borderRadius: VALID_BORDER_RADII.includes(source.borderRadius ?? source.border_radius)
      ? (source.borderRadius ?? source.border_radius)
      : DEFAULT_GLOBAL_THEME_CONFIG.borderRadius,
    typographyScale: VALID_TYPOGRAPHY_SCALES.includes(source.typographyScale ?? source.typography_scale)
      ? (source.typographyScale ?? source.typography_scale)
      : DEFAULT_GLOBAL_THEME_CONFIG.typographyScale,
    layoutDensity: VALID_LAYOUT_DENSITIES.includes(source.layoutDensity ?? source.layout_density)
      ? (source.layoutDensity ?? source.layout_density)
      : DEFAULT_GLOBAL_THEME_CONFIG.layoutDensity,
    navStyle: VALID_NAV_STYLES.includes(source.navStyle ?? source.nav_style)
      ? (source.navStyle ?? source.nav_style)
      : DEFAULT_GLOBAL_THEME_CONFIG.navStyle,
    mobileNavStyle: VALID_MOBILE_NAV_STYLES.includes(source.mobileNavStyle ?? source.mobile_nav_style)
      ? (source.mobileNavStyle ?? source.mobile_nav_style)
      : DEFAULT_GLOBAL_THEME_CONFIG.mobileNavStyle,
    portalTagline: sanitizePortalTagline(source.portalTagline ?? source.portal_tagline),
    updatedAt: typeof (source.updatedAt ?? source.updated_at) === 'string'
      ? (source.updatedAt ?? source.updated_at)
      : null,
  };
}

export function getSystemBarConfig(resolvedTheme, customBg) {
  const base = resolvedTheme === 'light' ? THEME_SYSTEM_BARS.light : THEME_SYSTEM_BARS.dark;
  const bg = sanitizeHexColor(customBg, base.backgroundColor);
  return {
    ...base,
    statusBarColor: bg,
    backgroundColor: bg,
    themeColor: bg,
  };
}

export function readGlobalThemeSync(webStorage) {
  if (!webStorage) return { ...DEFAULT_GLOBAL_THEME_CONFIG };
  try {
    const raw = webStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GLOBAL_THEME_CONFIG };
    return sanitizeGlobalThemeConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_GLOBAL_THEME_CONFIG };
  }
}

export function writeGlobalThemeSync(webStorage, config) {
  const clean = sanitizeGlobalThemeConfig(config);
  if (!webStorage) return clean;
  try {
    webStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  return clean;
}

export function buildThemeCssVariables(rawConfig) {
  const cfg = sanitizeGlobalThemeConfig(rawConfig);
  const onAccent = getContrastingInk(cfg.accentColor);
  const radiusCardMap = { compact: '10px', standard: '16px', rounded: '24px' };
  const radiusControlMap = { compact: '8px', standard: '12px', rounded: '16px' };
  const fontScaleMap = { compact: '0.95', default: '1', comfortable: '1.05' };
  const densityPadMap = { compact: '14px', comfortable: '20px', spacious: '26px' };

  return {
    '--echo-accent': cfg.accentColor,
    '--echo-on-accent': onAccent,
    '--echo-bg': cfg.backgroundColor,
    '--echo-surface': cfg.surfaceColor,
    '--echo-card': cfg.cardColor,
    '--echo-text': cfg.textPrimary,
    '--echo-muted': cfg.textSecondary,
    '--echo-border': cfg.borderColor,
    '--paper': cfg.backgroundColor,
    '--surface': cfg.surfaceColor,
    '--surface-alt': cfg.cardColor,
    '--surface-tint': cfg.cardColor,
    '--surface-hover': cfg.mode === 'dark' ? '#292D28' : '#E7E9DF',
    '--surface-field': cfg.surfaceColor,
    '--text': cfg.textPrimary,
    '--text-secondary': cfg.textSecondary,
    '--muted': cfg.textSecondary,
    '--border': cfg.borderColor,
    '--line': cfg.borderColor,
    '--line-strong': cfg.borderColor,
    '--lime': cfg.accentColor,
    '--lime-ink': onAccent,
    '--accent-text': cfg.mode === 'dark' ? cfg.accentColor : '#3E5700',
    '--echo-radius-card': radiusCardMap[cfg.borderRadius],
    '--echo-radius-control': radiusControlMap[cfg.borderRadius],
    '--echo-font-scale': fontScaleMap[cfg.typographyScale],
    '--echo-density-pad': densityPadMap[cfg.layoutDensity],
    '--adm-primary': cfg.accentColor,
    '--adm-on-primary': onAccent,
    '--adm-surface': cfg.backgroundColor,
    '--adm-surface-low': cfg.surfaceColor,
    '--adm-surface-container': cfg.cardColor,
    '--adm-on-surface': cfg.textPrimary,
    '--adm-on-surface-variant': cfg.textSecondary,
    '--adm-outline': cfg.borderColor,
    '--stu-primary': cfg.accentColor,
    '--stu-on-primary': onAccent,
    '--stu-surface': cfg.backgroundColor,
    '--stu-surface-low': cfg.surfaceColor,
    '--stu-surface-container': cfg.cardColor,
    '--stu-on-surface': cfg.textPrimary,
    '--stu-on-surface-variant': cfg.textSecondary,
    '--stu-outline': cfg.borderColor,
  };
}
