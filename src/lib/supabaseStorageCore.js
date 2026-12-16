export const NATIVE_AUTH_PREFIX = 'echo_auth:';
const LEGACY_LOCAL_AUTH_PATTERN = /^sb-.*-auth-token/i;

export function scrubWebViewAuthStorage(webStorage) {
  if (!webStorage) return;
  try {
    const keysToRemove = [];
    for (let i = 0; i < webStorage.length; i += 1) {
      const k = webStorage.key(i);
      if (k && LEGACY_LOCAL_AUTH_PATTERN.test(k)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      webStorage.removeItem(k);
    }
  } catch {
    // Ignore storage read/delete restrictions in private WebView contexts.
  }
}

/**
 * Builds a platform-aware Supabase Auth storage adapter with safe migration:
 * - Web (!isNative): preserves standard window.localStorage untouched.
 * - Native Android (isNative): stores session payloads in Android Keystore
 *   AES/GCM/NoPadding storage (secureStore), migrates any legacy plaintext entries
 *   from @capacitor/preferences (legacyPreferences) or WebView localStorage, and
 *   scrubs plaintext copies immediately.
 */
export function createSupabaseAuthStorage({
  isNative,
  secureStore,
  legacyPreferences,
  webStorage,
}) {
  let prefixPromise = null;

  async function ensureSecureStoreReady() {
    if (!secureStore) return false;
    if (!prefixPromise && typeof secureStore.setKeyPrefix === 'function') {
      prefixPromise = Promise.resolve(secureStore.setKeyPrefix(NATIVE_AUTH_PREFIX)).catch(() => {
        prefixPromise = null;
      });
    }
    if (prefixPromise) await prefixPromise;
    return true;
  }

  async function safeRemoveLegacyPreference(key) {
    if (!legacyPreferences) return;
    try {
      await legacyPreferences.remove({ key: `${NATIVE_AUTH_PREFIX}${key}` });
    } catch {
      // Ignore cleanup errors.
    }
  }

  async function getItem(key) {
    if (!isNative()) {
      try {
        return webStorage ? webStorage.getItem(key) : null;
      } catch {
        return null;
      }
    }

    await ensureSecureStoreReady();

    if (secureStore) {
      try {
        const encryptedValue = await secureStore.getItem(key);
        if (encryptedValue !== null && encryptedValue !== undefined) {
          await safeRemoveLegacyPreference(key);
          scrubWebViewAuthStorage(webStorage);
          return encryptedValue;
        }
      } catch {
        // Corrupted or invalidated Keystore key (e.g., OS credential reset): purge entry safely.
        try {
          await secureStore.removeItem(key);
        } catch {
          // Ignore remove failures on corrupted key.
        }
      }
    }

    // Migrate Day 2 @capacitor/preferences plaintext session -> Android Keystore once.
    if (legacyPreferences) {
      try {
        const legacyRes = await legacyPreferences.get({ key: `${NATIVE_AUTH_PREFIX}${key}` });
        const legacyValue = legacyRes?.value ?? null;
        if (legacyValue !== null) {
          if (secureStore) {
            await secureStore.setItem(key, legacyValue);
            await safeRemoveLegacyPreference(key);
          }
          scrubWebViewAuthStorage(webStorage);
          return legacyValue;
        }
      } catch {
        // Ignore legacy migration read failure.
      }
    }

    // Migrate pre-Day-2 WebView localStorage session -> Android Keystore once.
    if (webStorage) {
      try {
        const webValue = webStorage.getItem(key);
        if (webValue) {
          if (secureStore) {
            await secureStore.setItem(key, webValue);
            webStorage.removeItem(key);
            scrubWebViewAuthStorage(webStorage);
          }
          return webValue;
        }
      } catch {
        // Ignore WebView localStorage read failure.
      }
    }

    return null;
  }

  async function setItem(key, value) {
    if (!isNative()) {
      try {
        if (webStorage) webStorage.setItem(key, value);
      } catch {
        // Ignore quota / privacy mode failures.
      }
      return;
    }

    await ensureSecureStoreReady();
    if (secureStore) {
      try {
        await secureStore.setItem(key, value);
      } catch {
        try {
          await secureStore.removeItem(key);
          await secureStore.setItem(key, value);
        } catch {
          throw new Error('Secure device storage is temporarily unavailable.');
        }
      }
      await safeRemoveLegacyPreference(key);
      scrubWebViewAuthStorage(webStorage);
      return;
    }

    if (legacyPreferences) {
      await legacyPreferences.set({ key: `${NATIVE_AUTH_PREFIX}${key}`, value });
      scrubWebViewAuthStorage(webStorage);
    }
  }

  async function removeItem(key) {
    if (!isNative()) {
      try {
        if (webStorage) webStorage.removeItem(key);
      } catch {
        // Ignore storage errors.
      }
      return;
    }

    await ensureSecureStoreReady();
    if (secureStore) {
      try {
        await secureStore.removeItem(key);
      } catch {
        // Ignore missing/corrupt entry during delete.
      }
    }
    await safeRemoveLegacyPreference(key);
    scrubWebViewAuthStorage(webStorage);
  }

  async function clearAllNativeAuth() {
    if (!isNative()) return;

    await ensureSecureStoreReady();
    if (secureStore && typeof secureStore.clear === 'function') {
      try {
        await secureStore.clear();
      } catch {
        // Ignore Keystore clear errors.
      }
    }

    if (legacyPreferences && typeof legacyPreferences.keys === 'function') {
      try {
        const { keys } = await legacyPreferences.keys();
        for (const fullKey of keys || []) {
          if (fullKey.startsWith(NATIVE_AUTH_PREFIX) || LEGACY_LOCAL_AUTH_PATTERN.test(fullKey)) {
            await legacyPreferences.remove({ key: fullKey });
          }
        }
      } catch {
        // Ignore legacy cleanup errors.
      }
    }

    scrubWebViewAuthStorage(webStorage);
  }

  return {
    getItem,
    setItem,
    removeItem,
    clearAllNativeAuth,
  };
}
