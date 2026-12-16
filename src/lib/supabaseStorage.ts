import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { createSupabaseAuthStorage, scrubWebViewAuthStorage } from './supabaseStorageCore.js';

function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function purgeLegacyWebViewAuthTokens(): void {
  if (!isNativePlatform() || typeof window === 'undefined') return;
  scrubWebViewAuthStorage(window.localStorage);
}

/**
 * Platform-aware Supabase Auth storage adapter:
 * - Native Android: encrypted Android Keystore (AES/GCM/NoPadding) via
 *   @aparajita/capacitor-secure-storage with safe migration from @capacitor/preferences
 *   and WebView localStorage, scrubbing plaintext copies immediately.
 * - Web: preserves standard window.localStorage behavior untouched.
 */
export const supabaseAuthStorage = createSupabaseAuthStorage({
  isNative: isNativePlatform,
  secureStore: SecureStorage,
  legacyPreferences: Preferences,
  webStorage: typeof window !== 'undefined' ? window.localStorage : null,
});

export async function clearAllNativeAuthStorage(): Promise<void> {
  await supabaseAuthStorage.clearAllNativeAuth();
}
