export const EXPECTED_PACKAGE_ID = 'shop.echoscribe.app';
export const UPDATE_MANIFEST_URL = 'https://www.echoscribe.shop/android/version.json';
export const ALLOWED_APK_ORIGINS = new Set([
  'https://www.echoscribe.shop',
  'https://echoscribe.shop',
]);
export const ALLOWED_RELEASE_CHANNELS = new Set(['stable', 'internal']);
export const MANIFEST_FETCH_TIMEOUT_MS = 8000;
export const MANIFEST_FETCH_MAX_RETRIES = 2;
export const MANIFEST_FETCH_RETRY_DELAY_MS = 400;
export const OPTIONAL_SNOOZE_MS = 24 * 60 * 60 * 1000;

export function isValidSha256(value) {
  return /^[0-9a-f]{64}$/i.test(String(value ?? '').trim());
}

export function isAllowedApkUrl(rawUrl) {
  const input = String(rawUrl ?? '').trim();
  if (!input) return false;
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (!ALLOWED_APK_ORIGINS.has(parsed.origin.toLowerCase())) return false;
    const cleanPath = parsed.pathname || '';
    if (!cleanPath.startsWith('/android/') || cleanPath.includes('..') || !cleanPath.toLowerCase().endsWith('.apk')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeReleaseChannel(rawChannel) {
  const value = String(rawChannel ?? '').trim().toLowerCase();
  if (value === 'direct') {
    // Legacy manifest compatibility: historical direct manifests represent the stable track.
    return 'stable';
  }
  if (ALLOWED_RELEASE_CHANNELS.has(value)) {
    return value;
  }
  return '';
}

export function resolveInstallReleaseTrack(installContext) {
  if (!installContext || typeof installContext !== 'object') {
    return 'stable';
  }
  const explicitTrack = String(installContext.releaseTrack || '').trim().toLowerCase();
  if (ALLOWED_RELEASE_CHANNELS.has(explicitTrack)) {
    return explicitTrack;
  }
  return installContext.isDebugBuild ? 'internal' : 'stable';
}

export function validateUpdateManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'invalid_manifest_shape' };
  }
  if (raw.schemaVersion !== undefined && Number(raw.schemaVersion) !== 1) {
    return { ok: false, reason: 'unsupported_schema_version' };
  }
  if (String(raw.packageId || '').trim() !== EXPECTED_PACKAGE_ID) {
    return { ok: false, reason: 'package_id_mismatch' };
  }

  const channel = normalizeReleaseChannel(raw.channel);
  if (!channel) {
    return { ok: false, reason: 'invalid_release_channel' };
  }

  const versionCode = Number(raw.versionCode ?? raw.latestVersionCode);
  const minSupportedVersionCode = Number(raw.minSupportedVersionCode);
  if (!Number.isInteger(versionCode) || versionCode <= 0) {
    return { ok: false, reason: 'invalid_version_code' };
  }
  if (
    !Number.isInteger(minSupportedVersionCode)
    || minSupportedVersionCode <= 0
    || minSupportedVersionCode > versionCode
  ) {
    return { ok: false, reason: 'invalid_min_supported_version_code' };
  }

  const versionName = String(raw.versionName ?? raw.latestVersionName ?? '').trim();
  if (!versionName || versionName.length > 40) {
    return { ok: false, reason: 'invalid_version_name' };
  }

  const downloadUrl = String(raw.downloadUrl ?? raw.apkUrl ?? '').trim();
  if (!isAllowedApkUrl(downloadUrl)) {
    return { ok: false, reason: 'untrusted_apk_url' };
  }

  const sha256 = String(raw.sha256 || '').trim().toLowerCase();
  if (!isValidSha256(sha256)) {
    return { ok: false, reason: 'invalid_sha256' };
  }

  if (raw.mandatory !== undefined && typeof raw.mandatory !== 'boolean') {
    return { ok: false, reason: 'invalid_mandatory_flag' };
  }
  const mandatory = Boolean(raw.mandatory);

  const publishedAt = String(raw.publishedAt || '').trim();
  if (publishedAt && Number.isNaN(Date.parse(publishedAt))) {
    return { ok: false, reason: 'invalid_published_at' };
  }

  const rawSize = Number(raw.fileSizeBytes ?? 0);
  const fileSizeBytes = Number.isFinite(rawSize) && rawSize >= 0 ? Math.floor(rawSize) : 0;

  let releaseNotes = [];
  if (Array.isArray(raw.releaseNotes)) {
    releaseNotes = raw.releaseNotes
      .map(item => String(item ?? '').trim())
      .filter(Boolean)
      .slice(0, 8);
  } else if (typeof raw.releaseNotes === 'string') {
    releaseNotes = raw.releaseNotes
      .split(/\r?\n|\|/)
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, 8);
  } else if (raw.releaseNotes !== undefined && raw.releaseNotes !== null) {
    return { ok: false, reason: 'invalid_release_notes' };
  }

  let playPolicy = null;
  if (raw.play && typeof raw.play === 'object' && !Array.isArray(raw.play)) {
    const playMin = Number(raw.play.minSupportedVersionCode ?? 0);
    const playLatest = Number(raw.play.latestVersionCode ?? 0);
    if (Number.isInteger(playMin) && playMin > 0) {
      playPolicy = {
        minSupportedVersionCode: playMin,
        latestVersionCode: Number.isInteger(playLatest) && playLatest > 0 ? playLatest : playMin,
        mandatory: Boolean(raw.play.mandatory),
      };
    }
  }

  return {
    ok: true,
    manifest: {
      schemaVersion: 1,
      packageId: EXPECTED_PACKAGE_ID,
      channel,
      versionCode,
      versionName,
      minSupportedVersionCode,
      minSupportedVersionName: String(raw.minSupportedVersionName || '').trim(),
      downloadUrl,
      sha256,
      fileSizeBytes,
      mandatory,
      publishedAt,
      releaseNotes,
      play: playPolicy,
    },
  };
}

export function isVersionSnoozed(
  targetVersionCode,
  dismissedVersionCode,
  dismissedAtMs,
  nowMs = Date.now(),
) {
  const target = Number(targetVersionCode || 0);
  const dismissed = Number(dismissedVersionCode || 0);
  const at = Number(dismissedAtMs || 0);
  if (!target || !dismissed || dismissed < target || !at) {
    return false;
  }
  return nowMs - at >= 0 && nowMs - at < OPTIONAL_SNOOZE_MS;
}

export function resolveUpdateDecision({
  installContext,
  manifest = null,
  playUpdateInfo = null,
  dismissedVersionCode = 0,
  dismissedAtMs = 0,
  ignoreSnooze = false,
  nowMs = Date.now(),
}) {
  if (!installContext || typeof installContext !== 'object') {
    return { kind: 'none', channel: 'unknown' };
  }

  const installedPackage = String(installContext.packageName || EXPECTED_PACKAGE_ID).trim();
  if (installedPackage !== EXPECTED_PACKAGE_ID) {
    return { kind: 'none', channel: 'unknown', blockedReason: 'package_id_mismatch' };
  }

  const currentVersionCode = Number(installContext.versionCode || 0);
  const currentVersionName = String(installContext.versionName || '1.0');
  const isDebugBuild = Boolean(installContext.isDebugBuild);
  const expectedTrack = resolveInstallReleaseTrack(installContext);

  const isPlayManaged = Boolean(
    installContext.isPlayManaged
    || String(installContext.installerPackage || '').toLowerCase() === 'com.android.vending'
    || String(installContext.buildChannel || '').toLowerCase() === 'play',
  );

  if (isPlayManaged) {
    if (!playUpdateInfo) {
      return { kind: 'none', channel: 'play' };
    }

    const availableVersionCode = Number(playUpdateInfo.availableVersionCode || 0);
    const releaseNotes = manifest?.releaseNotes ?? [];

    if (playUpdateInfo.installStatus === 'downloaded') {
      return {
        kind: 'play_ready_to_complete',
        channel: 'play',
        mandatory: false,
        currentVersionCode,
        currentVersionName,
        versionCode: availableVersionCode,
        releaseNotes,
      };
    }

    if (!playUpdateInfo.available) {
      return { kind: 'none', channel: 'play' };
    }

    // Reject same-version or downgrade payloads unless Play reports an interrupted update already in progress.
    if (
      !playUpdateInfo.developerTriggeredInProgress
      && (currentVersionCode <= 0 || availableVersionCode <= currentVersionCode)
    ) {
      return { kind: 'none', channel: 'play', blockedReason: 'downgrade_or_same_version' };
    }

    const playMinSupported = Number(manifest?.play?.minSupportedVersionCode || 0);
    const manifestTrackMatches = Boolean(
      manifest
      && manifest.packageId === EXPECTED_PACKAGE_ID
      && !(isDebugBuild && manifest.channel === 'stable')
      && manifest.channel === expectedTrack,
    );
    const manifestMandatory = Boolean(
      manifestTrackMatches
      && (manifest.mandatory || manifest.play?.mandatory)
      && manifest.versionCode >= availableVersionCode,
    );
    const mandatory = Boolean(
      playUpdateInfo.developerTriggeredInProgress
      || manifestMandatory
      || (playMinSupported > 0 && currentVersionCode > 0 && currentVersionCode < playMinSupported)
      || Number(playUpdateInfo.updatePriority || 0) >= 4,
    );

    if (mandatory && playUpdateInfo.immediateAllowed) {
      return {
        kind: 'play_immediate',
        channel: 'play',
        mandatory: true,
        currentVersionCode,
        currentVersionName,
        versionCode: availableVersionCode,
        releaseNotes,
      };
    }

    if (playUpdateInfo.flexibleAllowed) {
      if (!mandatory && !ignoreSnooze && isVersionSnoozed(availableVersionCode, dismissedVersionCode, dismissedAtMs, nowMs)) {
        return { kind: 'snoozed', channel: 'play', versionCode: availableVersionCode };
      }
      return {
        kind: 'play_flexible',
        channel: 'play',
        mandatory: false,
        currentVersionCode,
        currentVersionName,
        versionCode: availableVersionCode,
        releaseNotes,
      };
    }

    if (playUpdateInfo.immediateAllowed) {
      return {
        kind: 'play_immediate',
        channel: 'play',
        mandatory,
        currentVersionCode,
        currentVersionName,
        versionCode: availableVersionCode,
        releaseNotes,
      };
    }

    return { kind: 'none', channel: 'play' };
  }

  // Direct APK channel
  if (!manifest) {
    return { kind: 'none', channel: 'direct' };
  }

  if (manifest.packageId !== EXPECTED_PACKAGE_ID) {
    return { kind: 'none', channel: 'direct', blockedReason: 'package_id_mismatch' };
  }

  // Prevent debug/internal builds from consuming stable production releases accidentally.
  if (isDebugBuild && manifest.channel === 'stable') {
    return { kind: 'none', channel: 'direct', blockedReason: 'debug_build_stable_blocked' };
  }

  // Enforce strict track isolation between stable and internal manifests.
  if (manifest.channel !== expectedTrack) {
    return { kind: 'none', channel: 'direct', blockedReason: 'release_track_mismatch' };
  }

  // Never permit same-version or downgrade updates.
  if (currentVersionCode <= 0 || manifest.versionCode <= currentVersionCode) {
    return {
      kind: 'none',
      channel: 'direct',
      ...(currentVersionCode > 0 && manifest.versionCode < currentVersionCode
        ? { blockedReason: 'downgrade_blocked' }
        : {}),
    };
  }

  const mandatory = Boolean(manifest.mandatory) || currentVersionCode < manifest.minSupportedVersionCode;
  if (!mandatory && !ignoreSnooze && isVersionSnoozed(manifest.versionCode, dismissedVersionCode, dismissedAtMs, nowMs)) {
    return { kind: 'snoozed', channel: 'direct', versionCode: manifest.versionCode };
  }

  return {
    kind: mandatory ? 'direct_mandatory' : 'direct_optional',
    channel: 'direct',
    releaseTrack: manifest.channel,
    mandatory,
    currentVersionCode,
    currentVersionName,
    versionCode: manifest.versionCode,
    versionName: manifest.versionName,
    minSupportedVersionCode: manifest.minSupportedVersionCode,
    downloadUrl: manifest.downloadUrl,
    sha256: manifest.sha256,
    fileSizeBytes: manifest.fileSizeBytes,
    releaseNotes: manifest.releaseNotes,
  };
}

export function formatApkBytes(bytes) {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num < 1024 * 1024) {
    return `${Math.max(1, Math.round(num / 1024))} KB`;
  }
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function defaultSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRetryableHttpStatus(status) {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export async function fetchUpdateManifest({
  fetchImpl = globalThis.fetch,
  url = UPDATE_MANIFEST_URL,
  timeoutMs = MANIFEST_FETCH_TIMEOUT_MS,
  maxRetries = MANIFEST_FETCH_MAX_RETRIES,
  retryDelayMs = MANIFEST_FETCH_RETRY_DELAY_MS,
  sleepImpl = defaultSleep,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    return { ok: false, reason: 'fetch_unavailable', isNetworkError: true, attempts: 0 };
  }

  const totalAttempts = Math.max(1, Number(maxRetries || 0) + 1);
  let lastError = { ok: false, reason: 'network_error', isNetworkError: true, attempts: 1 };

  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = null;
    let shouldRetry = false;

    try {
      if (controller) {
        timer = setTimeout(() => controller.abort(), Math.max(500, timeoutMs));
      }
      const resp = await fetchImpl(url, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!resp || !resp.ok) {
        const status = Number(resp?.status ?? 0);
        shouldRetry = isRetryableHttpStatus(status);
        lastError = {
          ok: false,
          reason: `http_${status}`,
          isNetworkError: status === 0,
          attempts: attempt + 1,
        };
        if (!shouldRetry) {
          return lastError;
        }
      } else {
        let rawJson;
        try {
          rawJson = await resp.json();
        } catch {
          return { ok: false, reason: 'invalid_json', isNetworkError: false, attempts: attempt + 1 };
        }
        const validated = validateUpdateManifest(rawJson);
        if (!validated.ok) {
          return {
            ok: false,
            reason: validated.reason,
            isNetworkError: false,
            attempts: attempt + 1,
          };
        }
        return { ok: true, manifest: validated.manifest, attempts: attempt + 1 };
      }
    } catch (err) {
      const isAbort = err?.name === 'AbortError';
      shouldRetry = true;
      lastError = {
        ok: false,
        reason: isAbort ? 'timeout' : 'network_error',
        isNetworkError: true,
        attempts: attempt + 1,
      };
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }

    if (shouldRetry && attempt < totalAttempts - 1) {
      const backoffMs = Math.max(0, Number(retryDelayMs || 0) * Math.pow(2, attempt));
      if (backoffMs > 0) {
        await sleepImpl(backoffMs);
      }
    }
  }

  return lastError;
}

export function buildUpdateCheckErrorMessage({
  isPlayManaged = false,
  playCheckError = false,
  manifestRes = null,
  decision = null,
  ignoreSnooze = false,
} = {}) {
  if (!ignoreSnooze || !decision || decision.kind !== 'none') {
    return undefined;
  }
  if (isPlayManaged && playCheckError) {
    return 'Could not reach Google Play Store right now. Verify your Play Store connection and try again.';
  }
  if (!isPlayManaged && manifestRes && !manifestRes.ok) {
    return manifestRes.isNetworkError
      ? 'Could not reach ECHO SCRIBE update servers right now. Check your connection and try again.'
      : 'No published update manifest is available right now.';
  }
  if (!isPlayManaged && decision.blockedReason === 'debug_build_stable_blocked') {
    return 'Internal debug builds do not install stable public updates.';
  }
  if (!isPlayManaged && decision.blockedReason === 'release_track_mismatch') {
    return 'No update is available for this release channel.';
  }
  return undefined;
}

export function createManualCheckStateTracker() {
  const checkListeners = new Set();
  const stateListeners = new Set();
  let running = false;

  return {
    isRunning() {
      return running;
    },
    setRunning(checking) {
      running = Boolean(checking);
      for (const listener of stateListeners) {
        listener(running);
      }
    },
    subscribeState(listener) {
      stateListeners.add(listener);
      listener(running);
      return () => {
        stateListeners.delete(listener);
      };
    },
    requestCheck() {
      if (running) return false;
      for (const listener of checkListeners) {
        listener();
      }
      return true;
    },
    subscribeRequest(listener) {
      checkListeners.add(listener);
      return () => {
        checkListeners.delete(listener);
      };
    },
  };
}
