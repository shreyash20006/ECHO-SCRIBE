import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

export type NativeCapabilityReadiness = {
  id: string;
  label: string;
  status: 'active' | 'ready_for_credentials' | 'pending_plugin_and_sdk';
  details: string;
  missingRequirement?: string;
};

export type HapticIntent = 'light' | 'medium' | 'success' | 'warning' | 'error';

export async function triggerNativeHaptic(intent: HapticIntent = 'light'): Promise<void> {
  try {
    if (!Capacitor.isNativePlatform()) return;
    if (intent === 'success') {
      await Haptics.notification({ type: NotificationType.Success });
      return;
    }
    if (intent === 'warning') {
      await Haptics.notification({ type: NotificationType.Warning });
      return;
    }
    if (intent === 'error') {
      await Haptics.notification({ type: NotificationType.Error });
      return;
    }
    await Haptics.impact({
      style: intent === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
    });
  } catch {
    // Haptics must never fail user actions on devices without a vibrator.
  }
}

/**
 * Honest runtime & architecture readiness inventory for Capacitor 7 native modules.
 * External credential/SDK blockers are surfaced explicitly instead of mocked.
 */
export function getNativeCapabilitiesReadiness(): NativeCapabilityReadiness[] {
  return [
    {
      id: 'session_storage',
      label: 'Android Session Storage',
      status: 'active',
      details: '@aparajita/capacitor-secure-storage@7.1.6 encrypts Supabase PKCE auth tokens via AndroidKeyStore AES/GCM/NoPadding, migrates any Day 2 Preferences or WebView localStorage entries, and scrubs plaintext copies.',
    },
    {
      id: 'haptics',
      label: 'Haptic Feedback',
      status: 'active',
      details: '@capacitor/haptics wired for navigation, order confirmation, and handover verification feedback.',
    },
    {
      id: 'google_signin',
      label: 'Native Google Sign-In',
      status: 'ready_for_credentials',
      details: 'System Chrome Custom Tab PKCE OAuth fallback is active; native Credential Manager + signInWithIdToken architecture is prepared.',
      missingRequirement: 'Android OAuth client ID + SHA-1/SHA-256 signing fingerprints + Google Web Client ID + @capgo/capacitor-social-login setup.',
    },
    {
      id: 'qr_scanner',
      label: 'Camera QR Scanner',
      status: 'pending_plugin_and_sdk',
      details: 'Opaque echohv_* QR parsing and verification RPCs are active; manual QR link + 6-digit OTP entry work offline-from-camera.',
      missingRequirement: '@capacitor-mlkit/barcode-scanning@^7.5.0 + CAMERA permission + Android SDK build verification.',
    },
    {
      id: 'file_picker_preview',
      label: 'File Picker & PDF/Image Preview',
      status: 'active',
      details: 'StudentReferenceUploader + FilePreviewModal support multi-file selection, resumable TUS uploads, signed previews, zoom/fit, and PDF pagination inside Android WebView.',
    },
    {
      id: 'push_notifications',
      label: 'Firebase Cloud Messaging Push',
      status: 'ready_for_credentials',
      details: '@capacitor/push-notifications@7.0.5, google-services.json (echo-scribe-c43d2 / shop.echoscribe.app), Android 13+ POST_NOTIFICATIONS permission, 4 notification channels (Orders, Payments, Delivery & Handovers, Announcements), device token sync, logout cleanup, and cold/warm deep-link routing are wired.',
      missingRequirement: 'Server-side FCM_SERVICE_ACCOUNT_JSON + PUSH_DISPATCH_SECRET Edge Function secrets and applying the Day 4 SQL migration.',
    },
    {
      id: 'app_links',
      label: 'Android App Links',
      status: 'ready_for_credentials',
      details: 'AndroidManifest.xml declares verified HTTPS intent-filters for https://www.echoscribe.shop and native deep-link router handles all allowed paths.',
      missingRequirement: 'Hosting /.well-known/assetlinks.json on https://www.echoscribe.shop with release keystore SHA-256 fingerprint.',
    },
  ];
}
