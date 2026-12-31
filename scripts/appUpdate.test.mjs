import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  EXPECTED_PACKAGE_ID,
  OPTIONAL_SNOOZE_MS,
  UPDATE_MANIFEST_URL,
  buildUpdateCheckErrorMessage,
  createManualCheckStateTracker,
  fetchUpdateManifest,
  formatApkBytes,
  isAllowedApkUrl,
  isValidSha256,
  isVersionSnoozed,
  normalizeReleaseChannel,
  resolveUpdateDecision,
  validateUpdateManifest,
} from '../src/lib/appUpdateCore.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const VALID_SHA = 'a'.repeat(64);
const BASE_MANIFEST = {
  schemaVersion: 1,
  packageId: EXPECTED_PACKAGE_ID,
  channel: 'stable',
  versionCode: 5,
  versionName: '1.2.0',
  minSupportedVersionCode: 3,
  minSupportedVersionName: '1.1.0',
  downloadUrl: 'https://www.echoscribe.shop/android/releases/echo-scribe-1.2.0-b5.apk',
  sha256: VALID_SHA,
  fileSizeBytes: 12_582_912,
  mandatory: false,
  publishedAt: '2026-12-11T00:00:00Z',
  releaseNotes: ['Improved OTP flow', 'Faster order updates'],
  play: {
    minSupportedVersionCode: 2,
    latestVersionCode: 5,
    mandatory: false,
  },
};

test('1. Manifest URL, APK URL allowlist, and SHA-256 validation block untrusted sources', () => {
  assert.equal(UPDATE_MANIFEST_URL, 'https://www.echoscribe.shop/android/version.json');
  assert.equal(isAllowedApkUrl('https://www.echoscribe.shop/android/releases/echo-scribe-1.2.0-b5.apk'), true);
  assert.equal(isAllowedApkUrl('https://echoscribe.shop/android/releases/app.apk'), true);

  assert.equal(isAllowedApkUrl('http://www.echoscribe.shop/android/releases/app.apk'), false);
  assert.equal(isAllowedApkUrl('https://evil.example/android/releases/app.apk'), false);
  assert.equal(isAllowedApkUrl('https://www.echoscribe.shop/other/app.apk'), false);
  assert.equal(isAllowedApkUrl('https://www.echoscribe.shop/android/releases/app.zip'), false);
  assert.equal(isAllowedApkUrl('https://www.echoscribe.shop/android/../secret.apk'), false);
  assert.equal(isAllowedApkUrl('https://user:pass@www.echoscribe.shop/android/app.apk'), false);

  assert.equal(isValidSha256(VALID_SHA), true);
  assert.equal(isValidSha256('A'.repeat(64)), true);
  assert.equal(isValidSha256('a'.repeat(63)), false);
  assert.equal(isValidSha256('g'.repeat(64)), false);
});

test('2. Valid and invalid manifest validation covers unified schema, channels, mandatory flag, and legacy compatibility', () => {
  const okStable = validateUpdateManifest(BASE_MANIFEST);
  assert.equal(okStable.ok, true);
  assert.equal(okStable.manifest.channel, 'stable');
  assert.equal(okStable.manifest.versionCode, 5);
  assert.equal(okStable.manifest.downloadUrl, BASE_MANIFEST.downloadUrl);
  assert.equal(okStable.manifest.mandatory, false);

  const okInternal = validateUpdateManifest({ ...BASE_MANIFEST, channel: 'internal', mandatory: true });
  assert.equal(okInternal.ok, true);
  assert.equal(okInternal.manifest.channel, 'internal');
  assert.equal(okInternal.manifest.mandatory, true);

  assert.equal(normalizeReleaseChannel('direct'), 'stable');
  assert.equal(normalizeReleaseChannel('beta'), '');

  assert.equal(validateUpdateManifest(null).ok, false);
  assert.equal(validateUpdateManifest([]).ok, false);
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, schemaVersion: 2 }).ok, false);
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, packageId: 'com.fake.app' }).ok, false);
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, channel: 'beta' }).reason, 'invalid_release_channel');
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, channel: 'play' }).reason, 'invalid_release_channel');
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, minSupportedVersionCode: 6 }).ok, false);
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, downloadUrl: 'https://evil.com/a.apk' }).ok, false);
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, sha256: 'bad' }).ok, false);
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, mandatory: 'yes' }).reason, 'invalid_mandatory_flag');
  assert.equal(validateUpdateManifest({ ...BASE_MANIFEST, publishedAt: 'not-a-date' }).reason, 'invalid_published_at');
});

test('3. Stable/internal channel mismatch, debug-build blocking, mandatory updates, and downgrade rejection', () => {
  const stableManifest = validateUpdateManifest(BASE_MANIFEST).manifest;
  const internalManifest = validateUpdateManifest({ ...BASE_MANIFEST, channel: 'internal' }).manifest;
  const mandatoryStableManifest = validateUpdateManifest({ ...BASE_MANIFEST, mandatory: true }).manifest;

  const releaseDirectCtx = {
    packageName: EXPECTED_PACKAGE_ID,
    versionCode: 4,
    versionName: '1.1.5',
    buildChannel: 'direct',
    isDebugBuild: false,
    releaseTrack: 'stable',
    installerPackage: '',
    isPlayManaged: false,
    canRequestPackageInstalls: true,
    sdkInt: 35,
  };

  // Debug build must block stable updates
  const debugBlocked = resolveUpdateDecision({
    installContext: { ...releaseDirectCtx, isDebugBuild: true, releaseTrack: 'internal' },
    manifest: stableManifest,
  });
  assert.equal(debugBlocked.kind, 'none');
  assert.equal(debugBlocked.blockedReason, 'debug_build_stable_blocked');

  // Debug build may receive matching internal manifest
  const debugInternalAllowed = resolveUpdateDecision({
    installContext: { ...releaseDirectCtx, isDebugBuild: true, releaseTrack: 'internal' },
    manifest: internalManifest,
  });
  assert.equal(debugInternalAllowed.kind, 'direct_optional');
  assert.equal(debugInternalAllowed.releaseTrack, 'internal');

  // Production release build must reject internal channel manifest
  const trackMismatch = resolveUpdateDecision({
    installContext: releaseDirectCtx,
    manifest: internalManifest,
  });
  assert.equal(trackMismatch.kind, 'none');
  assert.equal(trackMismatch.blockedReason, 'release_track_mismatch');

  // Explicit mandatory flag forces direct_mandatory even above minSupportedVersionCode
  const now = 1_700_000_000_000;
  const explicitMandatory = resolveUpdateDecision({
    installContext: releaseDirectCtx,
    manifest: mandatoryStableManifest,
    dismissedVersionCode: 5,
    dismissedAtMs: now - 1000,
    nowMs: now,
  });
  assert.equal(explicitMandatory.kind, 'direct_mandatory');
  assert.equal(explicitMandatory.mandatory, true);

  // Below minSupportedVersionCode also forces mandatory update and ignores snooze
  const minSupportedMandatory = resolveUpdateDecision({
    installContext: { ...releaseDirectCtx, versionCode: 2, versionName: '1.0.1' },
    manifest: stableManifest,
    dismissedVersionCode: 5,
    dismissedAtMs: now - 1000,
    nowMs: now,
  });
  assert.equal(minSupportedMandatory.kind, 'direct_mandatory');
  assert.equal(minSupportedMandatory.mandatory, true);

  // Snooze and manual recheck
  assert.equal(isVersionSnoozed(5, 5, now - 1000, now), true);
  assert.equal(isVersionSnoozed(5, 5, now - OPTIONAL_SNOOZE_MS - 1, now), false);

  const snoozed = resolveUpdateDecision({
    installContext: releaseDirectCtx,
    manifest: stableManifest,
    dismissedVersionCode: 5,
    dismissedAtMs: now - 1000,
    nowMs: now,
  });
  assert.equal(snoozed.kind, 'snoozed');

  const manualBypass = resolveUpdateDecision({
    installContext: releaseDirectCtx,
    manifest: stableManifest,
    dismissedVersionCode: 5,
    dismissedAtMs: now - 1000,
    ignoreSnooze: true,
    nowMs: now,
  });
  assert.equal(manualBypass.kind, 'direct_optional');

  // Downgrade and same-version rejection
  const sameVersion = resolveUpdateDecision({
    installContext: { ...releaseDirectCtx, versionCode: 5, versionName: '1.2.0' },
    manifest: stableManifest,
  });
  assert.equal(sameVersion.kind, 'none');

  const downgrade = resolveUpdateDecision({
    installContext: { ...releaseDirectCtx, versionCode: 8, versionName: '2.0.0' },
    manifest: stableManifest,
  });
  assert.equal(downgrade.kind, 'none');
  assert.equal(downgrade.blockedReason, 'downgrade_blocked');
});

test('4. Google Play decision routes flexible, immediate, mandatory, downloaded, and downgrade guards', () => {
  const manifest = validateUpdateManifest(BASE_MANIFEST).manifest;
  const mandatoryManifest = validateUpdateManifest({ ...BASE_MANIFEST, mandatory: true }).manifest;
  const playCtx = {
    packageName: EXPECTED_PACKAGE_ID,
    versionCode: 3,
    versionName: '1.1.0',
    buildChannel: 'play',
    isDebugBuild: false,
    releaseTrack: 'stable',
    installerPackage: 'com.android.vending',
    isPlayManaged: true,
    canRequestPackageInstalls: false,
    sdkInt: 35,
  };

  const flexible = resolveUpdateDecision({
    installContext: playCtx,
    manifest,
    playUpdateInfo: {
      available: true,
      immediateAllowed: true,
      flexibleAllowed: true,
      availableVersionCode: 5,
      updatePriority: 2,
      installStatus: 'unknown',
    },
  });
  assert.equal(flexible.kind, 'play_flexible');
  assert.equal(flexible.mandatory, false);

  const immediateByMandatoryFlag = resolveUpdateDecision({
    installContext: playCtx,
    manifest: mandatoryManifest,
    playUpdateInfo: {
      available: true,
      immediateAllowed: true,
      flexibleAllowed: true,
      availableVersionCode: 5,
      updatePriority: 1,
      installStatus: 'unknown',
    },
  });
  assert.equal(immediateByMandatoryFlag.kind, 'play_immediate');
  assert.equal(immediateByMandatoryFlag.mandatory, true);

  const immediateByMinSupport = resolveUpdateDecision({
    installContext: { ...playCtx, versionCode: 1 },
    manifest,
    playUpdateInfo: {
      available: true,
      immediateAllowed: true,
      flexibleAllowed: true,
      availableVersionCode: 5,
      updatePriority: 1,
      installStatus: 'unknown',
    },
  });
  assert.equal(immediateByMinSupport.kind, 'play_immediate');
  assert.equal(immediateByMinSupport.mandatory, true);

  const playDowngradeRejected = resolveUpdateDecision({
    installContext: { ...playCtx, versionCode: 6 },
    manifest,
    playUpdateInfo: {
      available: true,
      immediateAllowed: true,
      flexibleAllowed: true,
      availableVersionCode: 5,
      updatePriority: 5,
      installStatus: 'unknown',
    },
  });
  assert.equal(playDowngradeRejected.kind, 'none');
  assert.equal(playDowngradeRejected.blockedReason, 'downgrade_or_same_version');

  const readyToComplete = resolveUpdateDecision({
    installContext: playCtx,
    manifest,
    playUpdateInfo: {
      available: true,
      immediateAllowed: true,
      flexibleAllowed: true,
      availableVersionCode: 5,
      updatePriority: 2,
      installStatus: 'downloaded',
    },
  });
  assert.equal(readyToComplete.kind, 'play_ready_to_complete');

  // Even if buildChannel were mislabeled, Play installer forces Play channel
  const installerOverride = resolveUpdateDecision({
    installContext: { ...playCtx, buildChannel: 'direct', isPlayManaged: false },
    manifest,
    playUpdateInfo: null,
  });
  assert.equal(installerOverride.channel, 'play');
  assert.equal(installerOverride.kind, 'none');
});

test('5. fetchUpdateManifest retry/backoff recovers on transient errors and stops immediately on permanent errors', async () => {
  const sleepCalls = [];
  const sleepImpl = async (ms) => {
    sleepCalls.push(ms);
  };

  let transientAttempts = 0;
  const recovered = await fetchUpdateManifest({
    maxRetries: 2,
    retryDelayMs: 50,
    sleepImpl,
    fetchImpl: async () => {
      transientAttempts += 1;
      if (transientAttempts === 1) {
        return { ok: false, status: 503 };
      }
      if (transientAttempts === 2) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return BASE_MANIFEST;
        },
      };
    },
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.attempts, 3);
  assert.deepEqual(sleepCalls, [50, 100]);

  let permanentAttempts = 0;
  const http404 = await fetchUpdateManifest({
    maxRetries: 2,
    retryDelayMs: 50,
    sleepImpl,
    fetchImpl: async () => {
      permanentAttempts += 1;
      return { ok: false, status: 404 };
    },
  });
  assert.equal(http404.ok, false);
  assert.equal(http404.reason, 'http_404');
  assert.equal(http404.attempts, 1);
  assert.equal(permanentAttempts, 1);

  const exhaustedTimeout = await fetchUpdateManifest({
    maxRetries: 1,
    retryDelayMs: 10,
    sleepImpl,
    fetchImpl: async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    },
  });
  assert.equal(exhaustedTimeout.ok, false);
  assert.equal(exhaustedTimeout.reason, 'timeout');
  assert.equal(exhaustedTimeout.isNetworkError, true);
  assert.equal(exhaustedTimeout.attempts, 2);

  assert.equal(formatApkBytes(12_582_912), '12.0 MB');
});

test('6. Offline, Play API error, channel block messages, and manual check loading state behave properly', () => {
  assert.match(
    buildUpdateCheckErrorMessage({
      isPlayManaged: true,
      playCheckError: true,
      decision: { kind: 'none', channel: 'play' },
      ignoreSnooze: true,
    }) || '',
    /Google Play Store/,
  );

  assert.match(
    buildUpdateCheckErrorMessage({
      isPlayManaged: false,
      manifestRes: { ok: false, isNetworkError: true },
      decision: { kind: 'none', channel: 'direct' },
      ignoreSnooze: true,
    }) || '',
    /update servers/,
  );

  assert.match(
    buildUpdateCheckErrorMessage({
      isPlayManaged: false,
      manifestRes: { ok: true },
      decision: { kind: 'none', channel: 'direct', blockedReason: 'debug_build_stable_blocked' },
      ignoreSnooze: true,
    }) || '',
    /debug builds/i,
  );

  assert.equal(
    buildUpdateCheckErrorMessage({
      isPlayManaged: true,
      playCheckError: true,
      decision: { kind: 'none', channel: 'play' },
      ignoreSnooze: false,
    }),
    undefined,
  );

  // Manual check loading state tracker prevents duplicate checks while running
  const tracker = createManualCheckStateTracker();
  const states = [];
  let triggered = 0;
  const unsubState = tracker.subscribeState(s => states.push(s));
  const unsubReq = tracker.subscribeRequest(() => {
    triggered += 1;
  });

  assert.equal(tracker.isRunning(), false);
  assert.equal(tracker.requestCheck(), true);
  tracker.setRunning(true);
  assert.equal(tracker.requestCheck(), false);
  tracker.setRunning(false);
  assert.equal(tracker.requestCheck(), true);

  assert.equal(triggered, 2);
  assert.deepEqual(states, [false, true, false]);
  unsubState();
  unsubReq();
});

test('7. Native Android builds enforce channel isolation, SHA-256, package ID, downgrade, and SigningInfo verification', () => {
  const mainManifest = read('android/app/src/main/AndroidManifest.xml');
  const directManifest = read('android/app/src/direct/AndroidManifest.xml');
  const filePaths = read('android/app/src/main/res/xml/file_paths.xml');
  const appBuildGradle = read('android/app/build.gradle');
  const playDelegate = read('android/app/src/play/java/shop/echoscribe/app/ChannelUpdateDelegate.java');
  const directDelegate = read('android/app/src/direct/java/shop/echoscribe/app/ChannelUpdateDelegate.java');
  const pluginJava = read('android/app/src/main/java/shop/echoscribe/app/EchoAppUpdatePlugin.java');
  const mainActivity = read('android/app/src/main/java/shop/echoscribe/app/MainActivity.java');

  // Play main manifest must never declare REQUEST_INSTALL_PACKAGES
  assert.doesNotMatch(mainManifest, /REQUEST_INSTALL_PACKAGES/);
  assert.match(directManifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  assert.match(filePaths, /<files-path name="apk_updates" path="updates\/"\s*\/>/);

  const rootGitignore = read('.gitignore');

  assert.match(appBuildGradle, /flavorDimensions\s+"distribution"/);
  assert.match(appBuildGradle, /playImplementation\s+'com\.google\.android\.play:app-update:2\.1\.0'/);
  assert.match(appBuildGradle, /direct-keystore\.properties/);
  assert.match(appBuildGradle, /play-keystore\.properties/);
  assert.match(appBuildGradle, /ECHO_DIRECT/);
  assert.match(appBuildGradle, /ECHO_PLAY/);
  assert.match(appBuildGradle, /directRelease/);
  assert.match(appBuildGradle, /playRelease/);
  assert.match(appBuildGradle, /signingConfig null/);
  assert.match(rootGitignore, /\*\*\/keystore\.properties/);
  assert.match(rootGitignore, /\*\*\/direct-keystore\.properties/);
  assert.match(rootGitignore, /\*\*\/play-keystore\.properties/);
  assert.match(rootGitignore, /\*\.jks/);
  assert.match(rootGitignore, /\*\.keystore/);
  assert.match(rootGitignore, /\*\.p12/);
  assert.match(rootGitignore, /\*\.pfx/);
  assert.match(rootGitignore, /\*\.pepk/);
  assert.match(rootGitignore, /\*\.pk8/);
  assert.match(rootGitignore, /\*\.pem/);
  assert.match(mainActivity, /registerPlugin\(EchoAppUpdatePlugin\.class\)/);

  // Plugin exposes BuildConfig.DEBUG and releaseTrack
  assert.match(pluginJava, /getInstallSourceInfo/);
  assert.match(pluginJava, /BuildConfig\.DEBUG/);
  assert.match(pluginJava, /releaseTrack/);

  // Play delegate blocks direct APK calls; Direct delegate verifies host, redirects, SHA-256, downgrade, SigningInfo/rotation, and FileProvider
  assert.match(playDelegate, /AppUpdateManagerFactory\.create/);
  assert.match(playDelegate, /Direct APK downloads are disabled in Google Play Store builds/);
  assert.match(directDelegate, /setInstanceFollowRedirects\(false\)/);
  assert.match(directDelegate, /MessageDigest\.getInstance\("SHA-256"\)/);
  assert.match(directDelegate, /constantTimeHexEquals/);
  assert.match(directDelegate, /archiveVersionCode <= currentVersionCode/);
  assert.match(directDelegate, /GET_SIGNING_CERTIFICATES/);
  assert.match(directDelegate, /getSigningCertificateHistory/);
  assert.match(directDelegate, /hasPastSigningCertificates/);
  assert.match(directDelegate, /verifyMatchingSigningCertificates/);
  assert.match(directDelegate, /FileProvider\.getUriForFile/);
});

test('8. AppUpdateSheet, About App settings, Vercel hosting config, robots.txt, and placeholder version.json are consistent', () => {
  const sheetSrc = read('src/components/AppUpdateSheet.tsx');
  const workflowsSrc = read('src/pages/Workflows.tsx');
  const vercel = JSON.parse(read('vercel.json'));
  const robots = read('public/robots.txt');
  const versionManifest = JSON.parse(read('public/android/version.json'));

  // UX checks: installed -> available version, progress reset, About App, loading state
  assert.match(sheetSrc, /echo-update-version-row/);
  assert.match(sheetSrc, /resetProgressState/);
  assert.match(sheetSrc, /setManualAndroidUpdateCheckState/);
  assert.match(workflowsSrc, /<h2>About App<\/h2>/);
  assert.match(workflowsSrc, /Distribution channel/);
  assert.match(workflowsSrc, /Checking for updates/);

  // Placeholder manifest remains valid and untouched
  assert.equal(validateUpdateManifest(versionManifest).ok, true);
  assert.match(robots, /Disallow: \/android/);

  const manifestHeader = vercel.headers.find(h => h.source === '/android/version.json');
  const apkHeader = vercel.headers.find(h => h.source === '/android/releases/:path*');
  assert.ok(manifestHeader);
  assert.ok(apkHeader);
  assert.ok(apkHeader.headers.some(h => h.key === 'Content-Type' && h.value === 'application/vnd.android.package-archive'));
  assert.ok(vercel.rewrites.some(r => r.source === '/((?!android/|roadmaps/).*)' && r.destination === '/'));
});
