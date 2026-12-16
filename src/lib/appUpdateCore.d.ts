export const EXPECTED_PACKAGE_ID: string;
export const UPDATE_MANIFEST_URL: string;
export const MANIFEST_FETCH_TIMEOUT_MS: number;
export const MANIFEST_FETCH_MAX_RETRIES: number;
export const MANIFEST_FETCH_RETRY_DELAY_MS: number;
export const OPTIONAL_SNOOZE_MS: number;

export type ReleaseTrack = 'stable' | 'internal';

export interface AppInstallContext {
  packageName: string;
  versionCode: number;
  versionName: string;
  buildChannel: 'play' | 'direct' | string;
  isDebugBuild?: boolean;
  releaseTrack?: ReleaseTrack | string;
  installerPackage: string;
  isPlayManaged: boolean;
  canRequestPackageInstalls: boolean;
  sdkInt: number;
}

export interface PlayUpdateInfo {
  available: boolean;
  availabilityCode?: number;
  developerTriggeredInProgress?: boolean;
  immediateAllowed: boolean;
  flexibleAllowed: boolean;
  availableVersionCode: number;
  updatePriority: number;
  installStatus: string;
  installStatusCode?: number;
  clientVersionStalenessDays?: number;
}

export interface UpdateManifest {
  schemaVersion: 1;
  packageId: string;
  channel: ReleaseTrack;
  versionCode: number;
  versionName: string;
  minSupportedVersionCode: number;
  minSupportedVersionName: string;
  downloadUrl: string;
  sha256: string;
  fileSizeBytes: number;
  mandatory: boolean;
  publishedAt: string;
  releaseNotes: string[];
  play: {
    minSupportedVersionCode: number;
    latestVersionCode: number;
    mandatory?: boolean;
  } | null;
}

export type UpdateDecision =
  | { kind: 'none'; channel: 'play' | 'direct' | 'unknown'; blockedReason?: string }
  | { kind: 'snoozed'; channel: 'play' | 'direct'; versionCode: number }
  | {
      kind: 'play_immediate' | 'play_flexible' | 'play_ready_to_complete';
      channel: 'play';
      mandatory: boolean;
      currentVersionCode: number;
      currentVersionName: string;
      versionCode: number;
      releaseNotes: string[];
    }
  | {
      kind: 'direct_optional' | 'direct_mandatory';
      channel: 'direct';
      releaseTrack: ReleaseTrack;
      mandatory: boolean;
      currentVersionCode: number;
      currentVersionName: string;
      versionCode: number;
      versionName: string;
      minSupportedVersionCode: number;
      downloadUrl: string;
      sha256: string;
      fileSizeBytes: number;
      releaseNotes: string[];
    };

export function isValidSha256(value: unknown): boolean;
export function isAllowedApkUrl(rawUrl: unknown): boolean;
export function normalizeReleaseChannel(rawChannel: unknown): ReleaseTrack | '';
export function resolveInstallReleaseTrack(installContext: AppInstallContext | null | undefined): ReleaseTrack;
export function validateUpdateManifest(
  raw: unknown,
): { ok: true; manifest: UpdateManifest } | { ok: false; reason: string };
export function isVersionSnoozed(
  targetVersionCode: number,
  dismissedVersionCode: number,
  dismissedAtMs: number,
  nowMs?: number,
): boolean;
export function resolveUpdateDecision(options: {
  installContext: AppInstallContext | null | undefined;
  manifest?: UpdateManifest | null;
  playUpdateInfo?: PlayUpdateInfo | null;
  dismissedVersionCode?: number;
  dismissedAtMs?: number;
  ignoreSnooze?: boolean;
  nowMs?: number;
}): UpdateDecision;
export function formatApkBytes(bytes: number): string;
export function fetchUpdateManifest(options?: {
  fetchImpl?: typeof fetch;
  url?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  sleepImpl?: (ms: number) => Promise<void>;
}): Promise<
  | { ok: true; manifest: UpdateManifest; attempts: number }
  | { ok: false; reason: string; isNetworkError: boolean; attempts: number }
>;

export function buildUpdateCheckErrorMessage(options?: {
  isPlayManaged?: boolean;
  playCheckError?: boolean;
  manifestRes?: { ok: boolean; isNetworkError?: boolean } | null;
  decision?: UpdateDecision | null;
  ignoreSnooze?: boolean;
}): string | undefined;

export function createManualCheckStateTracker(): {
  isRunning(): boolean;
  setRunning(checking: boolean): void;
  subscribeState(listener: (checking: boolean) => void): () => void;
  requestCheck(): boolean;
  subscribeRequest(listener: () => void): () => void;
};
