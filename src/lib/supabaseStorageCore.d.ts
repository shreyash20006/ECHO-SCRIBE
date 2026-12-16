export const NATIVE_AUTH_PREFIX: string;

export function scrubWebViewAuthStorage(webStorage: Storage | null | undefined): void;

export type SupabaseAuthStorageAdapter = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
  clearAllNativeAuth: () => Promise<void>;
};

export function createSupabaseAuthStorage(deps: {
  isNative: () => boolean;
  secureStore: {
    setKeyPrefix?: (prefix: string) => Promise<void>;
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<void>;
    removeItem: (key: string) => Promise<void>;
    clear?: () => Promise<void>;
  } | null;
  legacyPreferences: {
    get: (opts: { key: string }) => Promise<{ value: string | null }>;
    set: (opts: { key: string; value: string }) => Promise<void>;
    remove: (opts: { key: string }) => Promise<void>;
    keys?: () => Promise<{ keys: string[] }>;
  } | null;
  webStorage: Storage | null | undefined;
}): SupabaseAuthStorageAdapter;
