import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_GLOBAL_THEME_CONFIG,
  DEFAULT_THEME_PREFERENCE,
  THEME_STORAGE_KEY,
  THEME_SYSTEM_BARS,
  VALID_THEME_MODES,
  buildThemeCssVariables,
  getContrastingInk,
  getSystemBarConfig,
  readGlobalThemeSync,
  sanitizeGlobalThemeConfig,
  sanitizeHexColor,
  sanitizePortalTagline,
  writeGlobalThemeSync,
} from '../src/lib/themeCore.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function createMockWebStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    _dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

test('1. Centralized themeCore defaults to Premium Dark and rejects unsafe inputs', () => {
  assert.equal(THEME_STORAGE_KEY, 'echo_global_theme_v1');
  assert.equal(DEFAULT_THEME_PREFERENCE, 'dark');
  assert.deepEqual(VALID_THEME_MODES, ['dark', 'light']);

  assert.equal(DEFAULT_GLOBAL_THEME_CONFIG.mode, 'dark');
  assert.equal(DEFAULT_GLOBAL_THEME_CONFIG.accentColor, '#B6F20D');
  assert.equal(DEFAULT_GLOBAL_THEME_CONFIG.backgroundColor, '#0A0A0A');
  assert.equal(DEFAULT_GLOBAL_THEME_CONFIG.surfaceColor, '#171817');
  assert.equal(DEFAULT_GLOBAL_THEME_CONFIG.cardColor, '#222522');

  // Strict hex sanitization blocks CSS injection / invalid colors
  assert.equal(sanitizeHexColor('red; background:url(x)', '#B6F20D'), '#B6F20D');
  assert.equal(sanitizeHexColor('#38bdf8', '#B6F20D'), '#38BDF8');
  assert.equal(sanitizeHexColor('#XYZ123', '#B6F20D'), '#B6F20D');

  // Portal tagline sanitization strips markup/CSS tokens
  assert.equal(sanitizePortalTagline('<script>alert(1)</script>'), 'scriptalert(1)/script');
  assert.equal(sanitizePortalTagline('  Built by students.  '), 'Built by students.');
  assert.equal(sanitizePortalTagline('ab'), DEFAULT_GLOBAL_THEME_CONFIG.portalTagline);

  const sanitized = sanitizeGlobalThemeConfig({
    mode: 'LIGHT',
    accent_color: '#22c55e',
    border_radius: 'invalid-radius',
    typography_scale: 'comfortable',
    layout_density: 'spacious',
    nav_style: 'high-contrast',
    mobile_nav_style: 'floating-pill',
  });
  assert.equal(sanitized.mode, 'light');
  assert.equal(sanitized.accentColor, '#22C55E');
  assert.equal(sanitized.borderRadius, 'standard');
  assert.equal(sanitized.typographyScale, 'comfortable');
  assert.equal(sanitized.layoutDensity, 'spacious');
  assert.equal(sanitized.navStyle, 'high-contrast');
  assert.equal(sanitized.mobileNavStyle, 'floating-pill');
});

test('2. buildThemeCssVariables maps tokens consistently across portals and computes contrasting ink', () => {
  const darkVars = buildThemeCssVariables(DEFAULT_GLOBAL_THEME_CONFIG);
  assert.equal(darkVars['--echo-accent'], '#B6F20D');
  assert.equal(darkVars['--echo-on-accent'], '#141F00');
  assert.equal(darkVars['--echo-bg'], '#0A0A0A');
  assert.equal(darkVars['--paper'], '#0A0A0A');
  assert.equal(darkVars['--adm-primary'], '#B6F20D');
  assert.equal(darkVars['--stu-primary'], '#B6F20D');
  assert.equal(darkVars['--echo-radius-card'], '16px');
  assert.equal(darkVars['--echo-density-pad'], '20px');

  // Dark accent gets white ink for accessibility
  assert.equal(getContrastingInk('#1D4ED8'), '#FFFFFF');
  assert.equal(getContrastingInk('#B6F20D'), '#141F00');
});

test('3. System bar config enforces Light (#F5F5F0) and Dark (#0A0A0A / #171817) colors', () => {
  const lightBars = getSystemBarConfig('light');
  assert.equal(lightBars.statusBarColor.toUpperCase(), '#F5F5F0');
  assert.equal(lightBars.navigationBarColor.toUpperCase(), '#FFFFFF');
  assert.equal(lightBars.backgroundColor.toUpperCase(), '#F5F5F0');
  assert.equal(lightBars.isDark, false);

  const darkBars = getSystemBarConfig('dark');
  assert.equal(darkBars.statusBarColor.toUpperCase(), '#0A0A0A');
  assert.equal(darkBars.navigationBarColor.toUpperCase(), '#171817');
  assert.equal(darkBars.backgroundColor.toUpperCase(), '#0A0A0A');
  assert.equal(darkBars.isDark, true);
  assert.deepEqual(THEME_SYSTEM_BARS.dark, darkBars);
});

test('4. Synchronous web storage mirror reads and writes valid centralized configs safely', () => {
  const webStorage = createMockWebStorage();

  assert.deepEqual(readGlobalThemeSync(webStorage), DEFAULT_GLOBAL_THEME_CONFIG);
  assert.deepEqual(readGlobalThemeSync(null), DEFAULT_GLOBAL_THEME_CONFIG);

  const written = writeGlobalThemeSync(webStorage, {
    ...DEFAULT_GLOBAL_THEME_CONFIG,
    mode: 'light',
    accentColor: '#38BDF8',
    version: 3,
  });
  assert.equal(written.mode, 'light');
  assert.equal(written.accentColor, '#38BDF8');
  assert.equal(readGlobalThemeSync(webStorage).mode, 'light');
  assert.equal(readGlobalThemeSync(webStorage).version, 3);

  // Corrupt storage safely falls back to Premium Dark defaults.
  webStorage.setItem(THEME_STORAGE_KEY, '{corrupt-json');
  assert.deepEqual(readGlobalThemeSync(webStorage), DEFAULT_GLOBAL_THEME_CONFIG);
});

test('5. index.html applies pre-paint centralized dark-first theme before stylesheets load', () => {
  const html = read('index.html');
  assert.match(html, /echo_global_theme_v1/);
  assert.match(html, /dataset\.theme\s*=\s*mode/);
  assert.match(html, /#0A0A0A/i);
  assert.match(html, /#F5F5F0/i);
  const scriptPos = html.indexOf('echo_global_theme_v1');
  const mainEntryPos = html.indexOf('/src/main.tsx');
  assert.ok(scriptPos > 0 && mainEntryPos > scriptPos, 'Pre-paint theme script must run before main.tsx');
});

test('6. Student theme controls are removed and AdminDesignControlPanel controls global appearance', () => {
  const mainTsx = read('src/main.tsx');
  assert.match(mainTsx, /ThemeProvider/);

  const provider = read('src/theme/ThemeProvider.tsx');
  assert.match(provider, /global_theme_settings/);
  assert.match(provider, /admin_publish_global_theme/);
  assert.match(provider, /admin_rollback_global_theme/);
  assert.match(provider, /appStateChange/);
  assert.match(provider, /applyNativeSystemBars/);

  assert.equal(fs.existsSync(path.join(root, 'src/components/ThemeSelector.tsx')), false);

  const adminPanel = read('src/components/AdminDesignControlPanel.tsx');
  assert.match(adminPanel, /GLOBAL APPEARANCE/i);
  assert.match(adminPanel, /Preview/i);
  assert.match(adminPanel, /Publish Global Theme/);
  assert.match(adminPanel, /global_theme_revisions/);

  const workflows = read('src/pages/Workflows.tsx');
  assert.doesNotMatch(workflows, /<ThemeSelector/);
  assert.match(workflows, /<AdminDesignControlPanel\s*\/>/);
  assert.match(workflows, /handover-qr-box/);

  const layout = read('src/components/SiteLayout.tsx');
  assert.doesNotMatch(layout, /ThemeQuickToggle/);
  assert.doesNotMatch(layout, /\/app\/profile#appearance/);
  assert.match(layout, /portalTagline/);
});

test('7. CSS token system wires global variables across consoles without mid-file @import warnings', () => {
  const indexCss = read('src/index.css');
  assert.doesNotMatch(indexCss.slice(200), /@import\s+url\(/);
  assert.match(indexCss, /:root\[data-theme="dark"\]/);
  assert.match(indexCss, /:root\[data-theme="light"\]/);
  assert.match(indexCss, /--lime:\s*#B6F20D/);
  assert.match(indexCss, /--echo-radius-card/);
  assert.match(indexCss, /\[data-mobile-nav-style="floating-pill"\]/);
  assert.match(indexCss, /overflow-x:\s*clip/);

  for (const cssRel of ['src/admin-console.css', 'src/student-console.css', 'src/writer-console.css', 'src/runner-console.css']) {
    const content = read(cssRel);
    assert.match(content, /var\(--echo-accent/, `${cssRel} must inherit --echo-accent`);
    assert.match(content, /var\(--echo-bg/, `${cssRel} must inherit --echo-bg`);
  }

  const workflowsCss = read('src/workflows.css');
  assert.match(workflowsCss, /\.handover-qr-box/);
  assert.match(workflowsCss, /var\(--qr-bg,#ffffff\)/);
});

test('8. Android native system bar plugin, DayNight resources, and MainActivity integration are present', () => {
  const nativeBridge = read('src/lib/nativeBridge.ts');
  assert.match(nativeBridge, /EchoSystemUi/);
  assert.match(nativeBridge, /applyNativeSystemBars/);
  assert.match(nativeBridge, /Style\.Light/);
  assert.match(nativeBridge, /Style\.Dark/);

  const plugin = read('android/app/src/main/java/shop/echoscribe/app/EchoSystemUiPlugin.java');
  assert.match(plugin, /@CapacitorPlugin\(name\s*=\s*"EchoSystemUi"\)/);
  assert.match(plugin, /echo_theme_preference/);
  assert.match(plugin, /WindowInsetsControllerCompat/);
  assert.match(plugin, /setAppearanceLightStatusBars/);
  assert.match(plugin, /setAppearanceLightNavigationBars/);

  const mainActivity = read('android/app/src/main/java/shop/echoscribe/app/MainActivity.java');
  assert.match(mainActivity, /EchoSystemUiPlugin\.class/);
  assert.match(mainActivity, /EchoSystemUiPlugin\.applyInitialTheme/);
  assert.match(mainActivity, /onConfigurationChanged/);

  const lightColors = read('android/app/src/main/res/values/colors.xml');
  const darkColors = read('android/app/src/main/res/values-night/colors.xml');
  const darkStyles = read('android/app/src/main/res/values-night/styles.xml');
  assert.match(lightColors, /#F7F7F2/);
  assert.match(darkColors, /#0C0D0A/);
  assert.match(darkColors, /#151712/);
  assert.match(darkStyles, /Theme\.AppCompat\.DayNight\.NoActionBar/);
});

test('9. Global theme SQL migration enforces Admin-only mutations, version locking, and performance indexes', () => {
  const sql = read('supabase/migrations/20261218210000_global_theme_and_performance_indexes.sql');
  assert.match(sql, /create table if not exists public\.global_theme_settings/i);
  assert.match(sql, /create table if not exists public\.global_theme_revisions/i);
  assert.match(sql, /private\.is_admin\(\)/);
  assert.match(sql, /admin_publish_global_theme/);
  assert.match(sql, /admin_rollback_global_theme/);
  assert.match(sql, /p_expected_version/);
  assert.match(sql, /create index if not exists orders_status_created_desc_idx/i);
  assert.match(sql, /create index if not exists marketplace_notifications_user_unread_created_idx/i);
});
