import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createSupabaseAuthStorage } from '../src/lib/supabaseStorageCore.js';
import {
  getAuthorizedMobileNavItems,
  parseNativeDeepLink,
  parseOAuthCallbackParams,
} from '../src/lib/nativeRouting.js';
import { signOutAndRedirect } from '../src/auth/signOut.js';

function createMockWebStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

function createMockNativeDrivers() {
  const keystore = new Map();
  const prefs = new Map();
  let prefix = 'capacitor-storage_';
  let throwOnRead = false;

  const secureStore = {
    async setKeyPrefix(nextPrefix) {
      prefix = nextPrefix;
    },
    async getItem(k) {
      if (throwOnRead) throw new Error('invalidData');
      const full = `${prefix}${k}`;
      return keystore.has(full) ? keystore.get(full) : null;
    },
    async setItem(k, v) {
      keystore.set(`${prefix}${k}`, String(v));
    },
    async removeItem(k) {
      keystore.delete(`${prefix}${k}`);
    },
    async clear() {
      for (const full of [...keystore.keys()]) {
        if (full.startsWith(prefix)) keystore.delete(full);
      }
    },
    setCorruptRead(val) {
      throwOnRead = val;
    },
    dump() {
      return Object.fromEntries(keystore.entries());
    },
  };

  const legacyPreferences = {
    async get({ key }) {
      return { value: prefs.has(key) ? prefs.get(key) : null };
    },
    async set({ key, value }) {
      prefs.set(key, String(value));
    },
    async remove({ key }) {
      prefs.delete(key);
    },
    async keys() {
      return { keys: [...prefs.keys()] };
    },
    seed(k, v) {
      prefs.set(k, v);
    },
    dump() {
      return Object.fromEntries(prefs.entries());
    },
  };

  return { secureStore, legacyPreferences };
}

test('Native Android Keystore storage restores sessions, isolates from localStorage, and clears all stores on logout', async () => {
  const { secureStore, legacyPreferences } = createMockNativeDrivers();
  const webStorage = createMockWebStorage({
    'sb-proj-auth-token-code-verifier': 'stale-verifier',
  });

  const adapter = createSupabaseAuthStorage({
    isNative: () => true,
    secureStore,
    legacyPreferences,
    webStorage,
  });

  const sessionPayload = JSON.stringify({
    access_token: 'jwt-access',
    refresh_token: 'rt-refresh',
    expires_at: 9999999999,
  });

  await adapter.setItem('sb-proj-auth-token', sessionPayload);
  assert.equal(secureStore.dump()['echo_auth:sb-proj-auth-token'], sessionPayload);
  assert.deepEqual(webStorage.dump(), {});

  const restored = await adapter.getItem('sb-proj-auth-token');
  assert.equal(restored, sessionPayload);

  await adapter.clearAllNativeAuth();
  assert.deepEqual(secureStore.dump(), {});
  assert.deepEqual(legacyPreferences.dump(), {});
  assert.deepEqual(webStorage.dump(), {});
});

test('Migrates Day 2 Preferences and legacy WebView localStorage sessions into Keystore and deletes plaintext copies', async () => {
  const { secureStore, legacyPreferences } = createMockNativeDrivers();
  legacyPreferences.seed('echo_auth:sb-proj-auth-token', '{"access_token":"from-prefs","refresh_token":"rt-1"}');
  const webStorage = createMockWebStorage({
    'sb-proj-auth-token': '{"access_token":"from-webview","refresh_token":"rt-2"}',
    'sb-proj-auth-token-user': '{"id":"u1"}',
    'unrelated-theme': 'lime',
  });

  const adapter = createSupabaseAuthStorage({
    isNative: () => true,
    secureStore,
    legacyPreferences,
    webStorage,
  });

  const migratedFromPrefs = await adapter.getItem('sb-proj-auth-token');
  assert.equal(migratedFromPrefs, '{"access_token":"from-prefs","refresh_token":"rt-1"}');
  assert.equal(secureStore.dump()['echo_auth:sb-proj-auth-token'], migratedFromPrefs);
  assert.deepEqual(legacyPreferences.dump(), {});
  assert.equal(webStorage.getItem('sb-proj-auth-token'), null);
  assert.equal(webStorage.getItem('sb-proj-auth-token-user'), null);
  assert.equal(webStorage.getItem('unrelated-theme'), 'lime');

  // Also test fallback migration directly from WebView localStorage when Keystore and Preferences are empty
  const freshDrivers = createMockNativeDrivers();
  const webOnlyStorage = createMockWebStorage({
    'sb-proj-auth-token': '{"access_token":"from-web-only","refresh_token":"rt-3"}',
  });
  const freshAdapter = createSupabaseAuthStorage({
    isNative: () => true,
    secureStore: freshDrivers.secureStore,
    legacyPreferences: freshDrivers.legacyPreferences,
    webStorage: webOnlyStorage,
  });
  const migratedFromWeb = await freshAdapter.getItem('sb-proj-auth-token');
  assert.equal(migratedFromWeb, '{"access_token":"from-web-only","refresh_token":"rt-3"}');
  assert.equal(freshDrivers.secureStore.dump()['echo_auth:sb-proj-auth-token'], migratedFromWeb);
  assert.deepEqual(webOnlyStorage.dump(), {});
});

test('Corrupted Android Keystore ciphertext recovers gracefully to null and cleans up entry', async () => {
  const { secureStore, legacyPreferences } = createMockNativeDrivers();
  const webStorage = createMockWebStorage();
  const adapter = createSupabaseAuthStorage({
    isNative: () => true,
    secureStore,
    legacyPreferences,
    webStorage,
  });

  await adapter.setItem('sb-proj-auth-token', '{"access_token":"ok"}');
  secureStore.setCorruptRead(true);

  const recovered = await adapter.getItem('sb-proj-auth-token');
  assert.equal(recovered, null);
  assert.deepEqual(secureStore.dump(), {});
});

test('Web browser authentication storage remains completely unchanged', async () => {
  const { secureStore, legacyPreferences } = createMockNativeDrivers();
  const webStorage = createMockWebStorage();
  const webAdapter = createSupabaseAuthStorage({
    isNative: () => false,
    secureStore,
    legacyPreferences,
    webStorage,
  });

  await webAdapter.setItem('sb-proj-auth-token', '{"access_token":"web-jwt"}');
  assert.equal(webStorage.getItem('sb-proj-auth-token'), '{"access_token":"web-jwt"}');
  assert.deepEqual(secureStore.dump(), {});
  assert.deepEqual(legacyPreferences.dump(), {});
  assert.equal(await webAdapter.getItem('sb-proj-auth-token'), '{"access_token":"web-jwt"}');

  await webAdapter.removeItem('sb-proj-auth-token');
  assert.equal(await webAdapter.getItem('sb-proj-auth-token'), null);
});

test('Rejects spoofed OAuth callbacks, malicious deep links, and malformed auth params', () => {
  assert.deepEqual(
    parseNativeDeepLink('shop.echoscribe.app://auth-callback.evil.com?code=12345678'),
    { kind: 'ignored' },
  );
  assert.deepEqual(
    parseNativeDeepLink('shop.echoscribe.app://auth-callback/evil?code=12345678'),
    { kind: 'ignored' },
  );
  assert.deepEqual(
    parseNativeDeepLink('https://evil.com/app/handover?ref=echohv_0123456789abcdef0123456789abcdef'),
    { kind: 'ignored' },
  );

  assert.deepEqual(
    parseOAuthCallbackParams('shop.echoscribe.app://auth-callback?error=access_denied'),
    { ok: false, reason: 'provider_error' },
  );
  assert.deepEqual(
    parseOAuthCallbackParams('shop.echoscribe.app://auth-callback?code=short'),
    { ok: false, reason: 'malformed_code' },
  );
  assert.deepEqual(
    parseOAuthCallbackParams('shop.echoscribe.app://auth-callback.attacker.tld?code=validlookingcode123'),
    { ok: false, reason: 'unexpected_callback_origin' },
  );
  assert.deepEqual(
    parseOAuthCallbackParams('shop.echoscribe.app://auth-callback?code=pkce_valid_code_12345'),
    { ok: true, mode: 'pkce', code: 'pkce_valid_code_12345' },
  );
});

test('Logout failure does not redirect, and role/auth/secret boundaries hold across codebase', async () => {
  const navigations = [];
  await assert.rejects(
    signOutAndRedirect({ signOut: async () => ({ error: new Error('network error') }) }, (...args) => navigations.push(args)),
    /network error/,
  );
  assert.deepEqual(navigations, []);

  assert.equal(getAuthorizedMobileNavItems(['customer']).some(t => t.id === 'admin'), false);

  const root = process.cwd();
  const bridge = fs.readFileSync(path.join(root, 'src', 'lib', 'nativeBridge.ts'), 'utf8');
  const authProvider = fs.readFileSync(path.join(root, 'src', 'auth', 'AuthProvider.tsx'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const pages = fs.readFileSync(path.join(root, 'src', 'pages', 'Pages.tsx'), 'utf8');

  assert.match(bridge, /exchangeCodeForSession\(callback\.code\)/);
  assert.match(bridge, /if \(error \|\| !data\?\.session\)/);
  assert.match(bridge, /startAutoRefresh/);
  assert.match(bridge, /subscribeNetworkStatus/);
  assert.match(authProvider, /clearAllNativeAuthStorage/);
  assert.match(authProvider, /refreshSession/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.doesNotMatch(pages, /service_role|Client Secret/i);
});
