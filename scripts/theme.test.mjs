import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_STORAGE_KEY,
  THEME_SYSTEM_BARS,
  VALID_THEME_PREFERENCES,
  getSystemBarConfig,
  loadThemePreference,
  normalizeThemePreference,
  persistThemePreference,
  readThemePreferenceSync,
  resolveEffectiveTheme,
  writeThemePreferenceSync,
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

function createMockPreferences(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    async get({ key }) {
      return { value: store.has(key) ? store.get(key) : null };
    },
    async set({ key, value }) {
      store.set(key, String(value));
    },
    _dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

test('1. themeCore defaults to system and validates preference values', () => {
  assert.equal(THEME_STORAGE_KEY, 'echo_theme_preference');
  assert.equal(DEFAULT_THEME_PREFERENCE, 'system');
  assert.deepEqual(VALID_THEME_PREFERENCES, ['light', 'dark', 'system']);

  assert.equal(normalizeThemePreference(null), 'system');
  assert.equal(normalizeThemePreference(undefined), 'system');
  assert.equal(normalizeThemePreference(''), 'system');
  assert.equal(normalizeThemePreference('neon'), 'system');
  assert.equal(normalizeThemePreference(' LIGHT '), 'light');
  assert.equal(normalizeThemePreference('Dark'), 'dark');
  assert.equal(normalizeThemePreference('system'), 'system');
});

test('2. resolveEffectiveTheme resolves light, dark, and system OS state accurately', () => {
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('light', false), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('dark', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('invalid-value', true), 'dark');
  assert.equal(resolveEffectiveTheme('invalid-value', false), 'light');
});

test('3. System bar config enforces Light (#F5F5F0) and Dark (#0A0A0A / #171817) colors', () => {
  const lightBars = getSystemBarConfig('light');
  assert.equal(lightBars.statusBarColor.toUpperCase(), '#F5F5F0');
  assert.equal(lightBars.navigationBarColor.toUpperCase(), '#F5F5F0');
  assert.equal(lightBars.backgroundColor.toUpperCase(), '#F5F5F0');
  assert.equal(lightBars.isDark, false);

  const darkBars = getSystemBarConfig('dark');
  assert.equal(darkBars.statusBarColor.toUpperCase(), '#0A0A0A');
  assert.equal(darkBars.navigationBarColor.toUpperCase(), '#171817');
  assert.equal(darkBars.backgroundColor.toUpperCase(), '#0A0A0A');
  assert.equal(darkBars.isDark, true);
  assert.deepEqual(THEME_SYSTEM_BARS.dark, darkBars);
});

test('4. Synchronous web storage mirror and Capacitor Preferences persistence stay aligned', async () => {
  const webStorage = createMockWebStorage();
  const prefs = createMockPreferences();

  assert.equal(readThemePreferenceSync(webStorage), 'system');
  assert.equal(readThemePreferenceSync(null), 'system');

  const written = writeThemePreferenceSync(webStorage, 'dark');
  assert.equal(written, 'dark');
  assert.equal(readThemePreferenceSync(webStorage), 'dark');

  // Corrupt storage safely falls back to system default.
  webStorage.setItem(THEME_STORAGE_KEY, 'corrupt-value');
  assert.equal(readThemePreferenceSync(webStorage), 'system');

  // Persisting updates both Capacitor Preferences and synchronous localStorage mirror.
  await persistThemePreference({
    preference: 'light',
    preferencesPlugin: prefs,
    webStorage,
  });
  assert.equal(prefs._dump()[THEME_STORAGE_KEY], 'light');
  assert.equal(webStorage._dump()[THEME_STORAGE_KEY], 'light');

  // Native Preferences wins over stale webStorage mirror on startup load.
  await prefs.set({ key: THEME_STORAGE_KEY, value: 'dark' });
  const loaded = await loadThemePreference({
    preferencesPlugin: prefs,
    webStorage,
  });
  assert.equal(loaded, 'dark');
  assert.equal(webStorage._dump()[THEME_STORAGE_KEY], 'dark');

  // If Preferences throws, fallback to synchronous localStorage still succeeds.
  const failingPrefs = {
    async get() {
      throw new Error('storage unavailable');
    },
    async set() {
      throw new Error('storage write error');
    },
  };
  await persistThemePreference({
    preference: 'system',
    preferencesPlugin: failingPrefs,
    webStorage,
  });
  assert.equal(
    await loadThemePreference({ preferencesPlugin: failingPrefs, webStorage }),
    'system',
  );
});

test('5. index.html applies pre-paint theme initialization before stylesheets load', () => {
  const html = read('index.html');
  assert.match(html, /echo_theme_preference/);
  assert.match(html, /prefers-color-scheme:\s*dark/);
  assert.match(html, /dataset\.theme\s*=\s*resolved/);
  assert.match(html, /#0[ca]0[da]0[aa]/i);
  assert.match(html, /#f[57]f[57]f[02]/i);
  const scriptPos = html.indexOf('echo_theme_preference');
  const mainEntryPos = html.indexOf('/src/main.tsx');
  assert.ok(scriptPos > 0 && mainEntryPos > scriptPos, 'Pre-paint theme script must run before main.tsx');
});

test('6. ThemeProvider, ThemeSelector, ProfileWorkspace, and SiteLayout are wired across portals', () => {
  const mainTsx = read('src/main.tsx');
  assert.match(mainTsx, /ThemeProvider/);

  const provider = read('src/theme/ThemeProvider.tsx');
  assert.match(provider, /matchMedia\('\(prefers-color-scheme: dark\)'\)/);
  assert.match(provider, /appStateChange/);
  assert.match(provider, /applyNativeSystemBars/);

  const selector = read('src/components/ThemeSelector.tsx');
  assert.match(selector, /id="appearance"/);
  assert.match(selector, /Light/);
  assert.match(selector, /Dark/);
  assert.match(selector, /System Default/);
  assert.match(selector, /role="radiogroup"/);

  const workflows = read('src/pages/Workflows.tsx');
  assert.match(workflows, /<ThemeSelector\s*\/>/);
  assert.match(workflows, /handover-qr-box/);

  const layout = read('src/components/SiteLayout.tsx');
  assert.match(layout, /\/app\/profile#appearance/);
});

test('7. CSS token system preserves Neon Lime, dark tokens, QR quiet zone, and responsive layers', () => {
  const indexCss = read('src/index.css');
  assert.match(indexCss, /:root,:root\[data-theme="light"\]/);
  assert.match(indexCss, /:root\[data-theme="dark"\]/);
  assert.match(indexCss, /--lime:#b6f20d/);
  assert.match(indexCss, /--lime-ink:#0a0a0a/);
  assert.match(indexCss, /--paper:#(0c0d0a|0a0a0a)/);
  assert.match(indexCss, /--surface:#(151712|171817)/);
  assert.match(indexCss, /\.theme-options-grid/);

  const workflowsCss = read('src/workflows.css');
  assert.match(workflowsCss, /\.handover-qr-box/);
  assert.match(workflowsCss, /var\(--qr-bg,#ffffff\)/);
  assert.match(workflowsCss, /var\(--surface\)/);
  assert.match(workflowsCss, /var\(--border\)/);

  const androidCss = read('src/android-shell.css');
  assert.match(androidCss, /var\(--paper\)/);
  assert.match(androidCss, /var\(--surface\)/);
  assert.match(androidCss, /var\(--border\)/);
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
