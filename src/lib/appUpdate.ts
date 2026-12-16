import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { Preferences } from '@capacitor/preferences';
import {
  buildUpdateCheckErrorMessage,
  createManualCheckStateTracker,
  fetchUpdateManifest,
  resolveUpdateDecision,
  type AppInstallContext,
  type PlayUpdateInfo,
  type ReleaseTrack,
  type UpdateDecision,
} from './appUpdateCore.js';

export type PlayUpdateProgressEvent = {
  status: string;
  statusCode?: number;
  bytesDownloaded?: number;
  totalBytesToDownload?: number;
  percent?: number;
  errorCode?: number;
};

export type PlayUpdateResultEvent = {
  mode: string;
  resultCode: number;
  outcome: 'accepted' | 'cancelled' | 'failed' | 'unknown';
};

export type ApkDownloadProgressEvent = {
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
  phase: 'downloading' | 'verifying' | 'ready';
};

interface EchoAppUpdateNativePlugin {
  getInstallContext(): Promise<AppInstallContext>;
  checkPlayUpdate(): Promise<PlayUpdateInfo>;
  startPlayUpdate(options: { mode: 'flexible' | 'immediate' }): Promise<{ started: boolean; mode: string }>;
  completePlayUpdate(): Promise<{ completing: boolean }>;
  downloadAndVerifyApk(options: {
    url: string;
    sha256: string;
    expectedVersionCode: number;
    releaseTrack?: ReleaseTrack;
  }): Promise<{ verified: boolean; versionCode: number; fileName: string; bytes: number; sha256: string }>;
  installDownloadedApk(options: {
    expectedVersionCode: number;
    sha256: string;
    releaseTrack?: ReleaseTrack;
  }): Promise<{
    outcome: 'completed' | 'cancelled' | 'failed' | 'needs_permission';
    resultCode?: number;
    canRequestPackageInstalls?: boolean;
  }>;
  openUnknownSourcesSettings(): Promise<{ canRequestPackageInstalls: boolean }>;
  cleanupStaleUpdates(): Promise<{ removedCount: number }>;
  addListener(
    eventName: 'playUpdateProgress',
    listenerFunc: (event: PlayUpdateProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'playUpdateResult',
    listenerFunc: (event: PlayUpdateResultEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'playUpdateResumeRequired',
    listenerFunc: (event: PlayUpdateInfo) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'apkDownloadProgress',
    listenerFunc: (event: ApkDownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const EchoAppUpdatePlugin = registerPlugin<EchoAppUpdateNativePlugin>('EchoAppUpdate');

const SNOOZE_VERSION_KEY = 'echo_update_snoozed_version';
const SNOOZE_AT_KEY = 'echo_update_snoozed_at';

export function isNativeAndroidUpdaterSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function getAndroidInstallContext(): Promise<AppInstallContext | null> {
  if (!isNativeAndroidUpdaterSupported()) return null;
  try {
    return await EchoAppUpdatePlugin.getInstallContext();
  } catch {
    return null;
  }
}

export async function cleanupStaleApkUpdates(): Promise<void> {
  if (!isNativeAndroidUpdaterSupported()) return;
  try {
    await EchoAppUpdatePlugin.cleanupStaleUpdates();
  } catch {
    // Ignore cleanup errors on startup.
  }
}

export async function snoozeOptionalUpdate(versionCode: number): Promise<void> {
  if (!isNativeAndroidUpdaterSupported() || !versionCode) return;
  try {
    await Preferences.set({ key: SNOOZE_VERSION_KEY, value: String(versionCode) });
    await Preferences.set({ key: SNOOZE_AT_KEY, value: String(Date.now()) });
  } catch {
    // Ignore preference storage failures.
  }
}

async function readSnoozeState(): Promise<{ versionCode: number; atMs: number }> {
  try {
    const [v, at] = await Promise.all([
      Preferences.get({ key: SNOOZE_VERSION_KEY }),
      Preferences.get({ key: SNOOZE_AT_KEY }),
    ]);
    return {
      versionCode: Number(v.value || 0) || 0,
      atMs: Number(at.value || 0) || 0,
    };
  } catch {
    return { versionCode: 0, atMs: 0 };
  }
}

export async function checkForAndroidAppUpdate(options: {
  ignoreSnooze?: boolean;
  installContextOverride?: AppInstallContext | null;
  fetchImpl?: typeof fetch;
  networkStatusImpl?: () => Promise<{ connected: boolean }>;
  checkPlayUpdateImpl?: () => Promise<PlayUpdateInfo>;
  readSnoozeImpl?: () => Promise<{ versionCode: number; atMs: number }>;
} = {}): Promise<{
  decision: UpdateDecision;
  installContext: AppInstallContext | null;
  offline: boolean;
  errorMessage?: string;
}> {
  if (options.installContextOverride === undefined && !isNativeAndroidUpdaterSupported()) {
    return { decision: { kind: 'none', channel: 'unknown' }, installContext: null, offline: false };
  }

  const installContext =
    options.installContextOverride !== undefined
      ? options.installContextOverride
      : await getAndroidInstallContext();
  if (!installContext) {
    return { decision: { kind: 'none', channel: 'unknown' }, installContext: null, offline: false };
  }

  try {
    const net = options.networkStatusImpl
      ? await options.networkStatusImpl()
      : await Network.getStatus();
    if (!net.connected) {
      return {
        decision: { kind: 'none', channel: installContext.isPlayManaged ? 'play' : 'direct' },
        installContext,
        offline: true,
        errorMessage: 'You are offline. Reconnect to the internet to check for ECHO SCRIBE updates.',
      };
    }
  } catch {
    // Continue if network status plugin cannot determine state.
  }

  let playCheckError = false;
  const checkPlay = options.checkPlayUpdateImpl ?? (() => EchoAppUpdatePlugin.checkPlayUpdate());
  const readSnooze = options.readSnoozeImpl ?? readSnoozeState;

  const [snooze, manifestRes, playInfo] = await Promise.all([
    readSnooze(),
    fetchUpdateManifest({ fetchImpl: options.fetchImpl }),
    installContext.isPlayManaged
      ? checkPlay().catch(() => {
          playCheckError = true;
          return null;
        })
      : Promise.resolve(null),
  ]);

  const manifest = manifestRes.ok ? manifestRes.manifest : null;
  const decision = resolveUpdateDecision({
    installContext,
    manifest,
    playUpdateInfo: playInfo,
    dismissedVersionCode: snooze.versionCode,
    dismissedAtMs: snooze.atMs,
    ignoreSnooze: Boolean(options.ignoreSnooze),
  });

  const errorMessage = buildUpdateCheckErrorMessage({
    isPlayManaged: installContext.isPlayManaged,
    playCheckError,
    manifestRes,
    decision,
    ignoreSnooze: Boolean(options.ignoreSnooze),
  });

  return {
    decision,
    installContext,
    offline: false,
    errorMessage,
  };
}

export async function startPlayStoreUpdate(mode: 'flexible' | 'immediate') {
  return EchoAppUpdatePlugin.startPlayUpdate({ mode });
}

export async function completePlayStoreUpdate() {
  return EchoAppUpdatePlugin.completePlayUpdate();
}

export async function downloadAndVerifyDirectApk(options: {
  url: string;
  sha256: string;
  expectedVersionCode: number;
  releaseTrack?: ReleaseTrack;
}) {
  return EchoAppUpdatePlugin.downloadAndVerifyApk(options);
}

export async function installVerifiedDirectApk(options: {
  expectedVersionCode: number;
  sha256: string;
  releaseTrack?: ReleaseTrack;
}) {
  return EchoAppUpdatePlugin.installDownloadedApk(options);
}

export async function openDirectUnknownSourcesSettings() {
  return EchoAppUpdatePlugin.openUnknownSourcesSettings();
}

export function subscribeAndroidUpdateEvents(handlers: {
  onPlayProgress?: (event: PlayUpdateProgressEvent) => void;
  onPlayResult?: (event: PlayUpdateResultEvent) => void;
  onPlayResumeRequired?: (event: PlayUpdateInfo) => void;
  onApkProgress?: (event: ApkDownloadProgressEvent) => void;
}): () => void {
  if (!isNativeAndroidUpdaterSupported()) return () => {};

  const handles: Array<Promise<PluginListenerHandle>> = [];
  if (handlers.onPlayProgress) {
    handles.push(EchoAppUpdatePlugin.addListener('playUpdateProgress', handlers.onPlayProgress));
  }
  if (handlers.onPlayResult) {
    handles.push(EchoAppUpdatePlugin.addListener('playUpdateResult', handlers.onPlayResult));
  }
  if (handlers.onPlayResumeRequired) {
    handles.push(EchoAppUpdatePlugin.addListener('playUpdateResumeRequired', handlers.onPlayResumeRequired));
  }
  if (handlers.onApkProgress) {
    handles.push(EchoAppUpdatePlugin.addListener('apkDownloadProgress', handlers.onApkProgress));
  }

  return () => {
    for (const h of handles) {
      void h.then(listener => listener.remove()).catch(() => {});
    }
  };
}

const manualCheckTracker = createManualCheckStateTracker();

export function isManualAndroidUpdateCheckRunning(): boolean {
  return manualCheckTracker.isRunning();
}

export function setManualAndroidUpdateCheckState(checking: boolean): void {
  manualCheckTracker.setRunning(checking);
}

export function subscribeManualAndroidUpdateCheckState(listener: (checking: boolean) => void): () => void {
  return manualCheckTracker.subscribeState(listener);
}

export function requestManualAndroidUpdateCheck(): void {
  manualCheckTracker.requestCheck();
}

export function subscribeManualAndroidUpdateCheck(listener: () => void): () => void {
  return manualCheckTracker.subscribeRequest(listener);
}
