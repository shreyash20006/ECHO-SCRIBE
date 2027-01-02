import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  getAuthorizedMobileNavItems,
  getRoleLandingPath,
  parseNativeDeepLink,
  resolveNativeBackDecision,
} from '../src/lib/nativeRouting.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const manifestXml = read('android/app/src/main/AndroidManifest.xml');
const stylesXml = read('android/app/src/main/res/values/styles.xml');
const colorsXml = read('android/app/src/main/res/values/colors.xml');
const capConfigTs = read('capacitor.config.ts');
const supabaseTs = read('src/lib/supabase.ts');
const storageTs = read('src/lib/supabaseStorage.ts');
const bridgeTs = read('src/lib/nativeBridge.ts');

test('parseNativeDeepLink handles OAuth, opaque handover refs, and allowed App Links while blocking untrusted/legacy OTP URLs', () => {
  assert.deepEqual(
    parseNativeDeepLink('shop.echoscribe.app://auth-callback?code=abc123'),
    { kind: 'oauth', url: 'shop.echoscribe.app://auth-callback?code=abc123' },
  );

  const ref = 'echohv_0123456789abcdef0123456789abcdef';
  assert.deepEqual(
    parseNativeDeepLink(`https://www.echoscribe.shop/app/handover?ref=${ref}`),
    { kind: 'route', to: `/app/handover?ref=${ref}` },
  );

  // Strips raw ?code= from handover URLs
  assert.deepEqual(
    parseNativeDeepLink('https://www.echoscribe.shop/app/handover?order=o1&stage=runner_to_customer&code=123456'),
    { kind: 'route', to: '/app/handover?order=o1&stage=runner_to_customer' },
  );

  assert.deepEqual(
    parseNativeDeepLink('https://echoscribe.shop/app/orders/'),
    { kind: 'route', to: '/app/orders' },
  );

  assert.deepEqual(
    parseNativeDeepLink('https://www.echoscribe.shop/app/alerts'),
    { kind: 'route', to: '/app/alerts' },
  );

  assert.deepEqual(parseNativeDeepLink('https://evil.example/app/orders'), { kind: 'ignored' });
  assert.deepEqual(parseNativeDeepLink('javascript:alert(1)'), { kind: 'ignored' });
});

test('resolveNativeBackDecision protects overlays, unsaved workflows, sub-routes, and root exit confirmation', () => {
  assert.deepEqual(
    resolveNativeBackDecision({ pathname: '/app/orders/new', hasOpenOverlay: true, hasUnsavedWorkflow: true }),
    { action: 'close_overlay' },
  );

  const firstWorkflowBack = resolveNativeBackDecision({
    pathname: '/app/orders/new',
    hasUnsavedWorkflow: true,
    canGoBack: true,
    lastBackAttemptAt: 0,
    now: 5000,
  });
  assert.equal(firstWorkflowBack.action, 'confirm_leave_workflow');

  assert.deepEqual(
    resolveNativeBackDecision({
      pathname: '/app/orders/new',
      hasUnsavedWorkflow: true,
      canGoBack: true,
      lastBackAttemptAt: 4500,
      now: 5000,
    }),
    { action: 'history_back' },
  );

  assert.deepEqual(
    resolveNativeBackDecision({ pathname: '/app/orders', canGoBack: true, now: 5000 }),
    { action: 'navigate', to: '/app' },
  );

  const promptExit = resolveNativeBackDecision({ pathname: '/app', lastBackAttemptAt: 0, now: 5000 });
  assert.equal(promptExit.action, 'prompt_exit');

  const exitApp = resolveNativeBackDecision({ pathname: '/app', lastBackAttemptAt: 4000, now: 5000 });
  assert.deepEqual(exitApp, { action: 'exit_app' });
});

test('getAuthorizedMobileNavItems enforces role-scoped portal navigation without exposing unauthorized tabs', () => {
  const studentTabs = getAuthorizedMobileNavItems(['customer']).map(t => t.id);
  assert.deepEqual(studentTabs, ['home', 'orders', 'new_order', 'library', 'profile']);
  assert.equal(studentTabs.includes('admin'), false);
  assert.equal(studentTabs.includes('writer'), false);
  assert.equal(studentTabs.includes('runner'), false);
  assert.equal(studentTabs.includes('alerts'), false);

  assert.deepEqual(
    getAuthorizedMobileNavItems(['writer']).map(t => t.id),
    ['home', 'writer', 'orders', 'alerts', 'profile'],
  );
  assert.deepEqual(
    getAuthorizedMobileNavItems(['runner']).map(t => t.id),
    ['home', 'runner', 'orders', 'alerts', 'profile'],
  );
  assert.deepEqual(
    getAuthorizedMobileNavItems(['writer', 'runner']).map(t => t.id),
    ['home', 'writer', 'orders', 'alerts', 'profile'],
  );
  assert.deepEqual(
    getAuthorizedMobileNavItems(['admin']).map(t => t.id),
    ['admin', 'orders', 'profile'],
  );

  assert.equal(getRoleLandingPath(['customer']), '/app');
  assert.equal(getRoleLandingPath(['writer']), '/app/writer');
  assert.equal(getRoleLandingPath(['runner']), '/app/runner');
  assert.equal(getRoleLandingPath(['admin', 'runner']), '/admin');
});

test('Android manifest, themes, Capacitor config, and native auth storage meet Day 2 security requirements', () => {
  assert.match(manifestXml, /android:allowBackup="false"/);
  assert.match(manifestXml, /android:windowSoftInputMode="adjustResize"/);
  assert.match(manifestXml, /android\.permission\.ACCESS_NETWORK_STATE/);
  assert.match(manifestXml, /android:autoVerify="true"/);
  assert.match(manifestXml, /android:host="www\.echoscribe\.shop"/);
  assert.doesNotMatch(manifestXml, /<data\s+android:name=/);

  assert.match(colorsXml, /#B6F20D/);
  assert.match(colorsXml, /#0A0A0A/);
  assert.match(stylesXml, /Theme\.SplashScreen/);
  assert.match(stylesXml, /postSplashScreenTheme/);

  assert.match(capConfigTs, /appId:\s*'shop\.echoscribe\.app'/);
  assert.match(capConfigTs, /sdk\.cashfree\.com/);
  assert.match(capConfigTs, /SplashScreen:/);
  assert.match(capConfigTs, /StatusBar:/);
  assert.match(capConfigTs, /Keyboard:/);

  assert.match(supabaseTs, /storage:\s*supabaseAuthStorage/);
  assert.match(supabaseTs, /flowType:\s*'pkce'/);
  assert.match(storageTs, /@capacitor\/preferences/);
  assert.match(storageTs, /purgeLegacyWebViewAuthTokens/);
  assert.match(bridgeTs, /https:\/\/www\.echoscribe\.shop/);
});
