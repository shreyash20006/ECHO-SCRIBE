import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications';
import { supabase } from './supabase';
import {
  NOTIFICATION_CHANNELS,
  resolveNotificationTargetRoute,
} from './notificationsCore.js';

export interface AndroidChannelStatus {
  id: string;
  name: string;
  importance: number;
  blocked: boolean;
}

export interface EchoPushReadiness {
  firebaseConfigured: boolean;
  notificationsEnabled: boolean;
  postNotificationsGranted: boolean;
  deviceLabel?: string;
  sdkInt?: number;
  channels?: AndroidChannelStatus[];
}

interface PendingTapResponse {
  hasPending: boolean;
  payload?: {
    messageId?: string;
    notificationId?: string;
    actionUrl?: string;
    orderId?: string;
    category?: string;
    channelId?: string;
  };
}

interface EchoPushConfigPlugin {
  getReadiness(): Promise<EchoPushReadiness>;
  consumePendingTapAction(): Promise<PendingTapResponse>;
  openNotificationSettings(): Promise<void>;
}

const EchoPushConfig = registerPlugin<EchoPushConfigPlugin>('EchoPushConfig');

const DEVICE_ID_STORAGE_KEY = 'echo_push_device_id';
const ACTIVE_TOKEN_STORAGE_KEY = 'echo_push_active_token';
const MAX_HANDLED_TAP_KEYS = 50;

let activeTokenMemory: string | null = null;
let listeners: PluginListenerHandle[] = [];
let initializedForUserId: string | null = null;
let latestRoles: string[] = [];
let latestOnNavigate: ((to: string) => void) | null = null;
let lastTokenSyncState: 'idle' | 'generated_only' | 'synced' | 'migration_pending' | 'error' = 'idle';
let lastPushError: string | null = null;
const handledTapKeys = new Set<string>();

export function getAndroidPushDiagnostics() {
  return {
    tokenGeneratedOnDevice: Boolean(activeTokenMemory),
    tokenSyncState: lastTokenSyncState,
    lastError: lastPushError,
  };
}

function rememberHandledTap(key: string): boolean {
  const normalized = key.trim();
  if (!normalized) return true;
  if (handledTapKeys.has(normalized)) return false;
  if (handledTapKeys.size >= MAX_HANDLED_TAP_KEYS) {
    const oldest = handledTapKeys.values().next().value;
    if (oldest) handledTapKeys.delete(oldest);
  }
  handledTapKeys.add(normalized);
  return true;
}

async function getOrCreateStableDeviceId(): Promise<string> {
  try {
    const existing = await Preferences.get({ key: DEVICE_ID_STORAGE_KEY });
    if (existing.value && existing.value.length >= 8) {
      return existing.value;
    }
    const generated = typeof crypto !== 'undefined' && crypto.randomUUID
      ? `android-${crypto.randomUUID()}`
      : `android-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await Preferences.set({ key: DEVICE_ID_STORAGE_KEY, value: generated });
    return generated;
  } catch {
    return 'android-device-fallback';
  }
}

export async function getAndroidPushStatus(): Promise<EchoPushReadiness | null> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return null;
  }
  try {
    return await EchoPushConfig.getReadiness();
  } catch {
    return null;
  }
}

export async function openAndroidNotificationSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    await EchoPushConfig.openNotificationSettings();
    return true;
  } catch {
    return false;
  }
}

export async function ensureAndroidNotificationChannels(): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  for (const ch of NOTIFICATION_CHANNELS) {
    try {
      await PushNotifications.createChannel({
        id: ch.id,
        name: ch.name,
        description: ch.description,
        importance: ch.importance as 1 | 2 | 3 | 4 | 5,
        visibility: 1,
        lights: true,
        vibration: true,
      });
    } catch {
      // Channels may already be created natively in MainActivity.
    }
  }
}

export type PushInitResult = {
  status: 'registered' | 'permission_denied' | 'missing_google_services' | 'unsupported' | 'error';
  reason?: string;
};

async function handleNotificationTapPayload(
  payload: {
    dedupeKey?: string;
    notificationId?: string | null;
    actionUrl?: string | null;
    orderId?: string | null;
    title?: string | null;
    body?: string | null;
    category?: string | null;
  },
  roles: string[],
  onNavigate: (to: string) => void,
) {
  const dedupeKey = payload.dedupeKey || payload.notificationId || '';
  if (dedupeKey && !rememberHandledTap(dedupeKey)) {
    return;
  }
  if (payload.notificationId && supabase) {
    await supabase.rpc('mark_marketplace_notification_read', {
      p_notification_id: payload.notificationId,
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('echo:notifications-updated'));
    }
  }
  const targetRoute = resolveNotificationTargetRoute(
    {
      action_url: payload.actionUrl ?? null,
      order_id: payload.orderId ?? null,
      title: payload.title ?? '',
      body: payload.body ?? '',
      category: (payload.category as any) || undefined,
    },
    roles,
  );
  onNavigate(targetRoute);
}

export async function drainPendingPushTapAction(): Promise<void> {
  if (!Capacitor.isNativePlatform() || !latestOnNavigate) return;
  try {
    const pending = await EchoPushConfig.consumePendingTapAction();
    if (pending?.hasPending && pending.payload) {
      await handleNotificationTapPayload(
        {
          dedupeKey: pending.payload.messageId || pending.payload.notificationId || '',
          notificationId: pending.payload.notificationId || null,
          actionUrl: pending.payload.actionUrl || null,
          orderId: pending.payload.orderId || null,
          category: pending.payload.category || null,
        },
        latestRoles,
        latestOnNavigate,
      );
    }
  } catch {
    // Ignore cold-start or resume tap inspection errors
  }
}

export async function initPushNotificationsForUser(options: {
  userId: string;
  roles: string[];
  onNavigate: (to: string) => void;
}): Promise<PushInitResult> {
  latestRoles = Array.isArray(options.roles) ? [...options.roles] : [];
  latestOnNavigate = options.onNavigate;

  if (!Capacitor.isNativePlatform()) {
    return { status: 'unsupported' };
  }
  if (!options.userId || !supabase) {
    return { status: 'error', reason: 'Missing authenticated session' };
  }
  if (initializedForUserId === options.userId && listeners.length > 0) {
    if (lastTokenSyncState === 'error' || lastTokenSyncState === 'generated_only') {
      void PushNotifications.register().catch(() => undefined);
    }
    await drainPendingPushTapAction();
    return { status: 'registered' };
  }

  await removePushListeners();
  await ensureAndroidNotificationChannels();

  let deviceLabel = 'Android device';
  if (Capacitor.getPlatform() === 'android') {
    try {
      const readiness = await EchoPushConfig.getReadiness();
      if (readiness.deviceLabel) deviceLabel = readiness.deviceLabel;
      if (!readiness.firebaseConfigured) {
        return {
          status: 'missing_google_services',
          reason: 'android/app/google-services.json is not bundled in this build.',
        };
      }
    } catch {
      return { status: 'missing_google_services', reason: 'Native Firebase readiness check unavailable.' };
    }
  }

  try {
    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
      permStatus = await PushNotifications.requestPermissions();
    }
    if (permStatus.receive !== 'granted') {
      return { status: 'permission_denied', reason: 'Notification permission was not granted.' };
    }

    const deviceId = await getOrCreateStableDeviceId();

    const regListener = await PushNotifications.addListener('registration', async (token: Token) => {
      if (!token?.value || !supabase) return;
      activeTokenMemory = token.value;
      lastTokenSyncState = 'generated_only';
      lastPushError = null;
      try {
        await Preferences.set({ key: ACTIVE_TOKEN_STORAGE_KEY, value: token.value });
      } catch {
        // Ignore preference cache errors
      }
      const { error: rpcError } = await supabase.rpc('upsert_push_token', {
        p_token: token.value,
        p_platform: Capacitor.getPlatform(),
        p_device_id: deviceId,
        p_device_label: deviceLabel,
        p_app_version: '1.0',
      });
      if (!rpcError) {
        lastTokenSyncState = 'synced';
      } else {
        const raw = `${rpcError.code || ''} ${rpcError.message || ''}`;
        lastTokenSyncState = /42883|PGRST202|could not find the function|does not exist/i.test(raw)
          ? 'migration_pending'
          : 'error';
        lastPushError = rpcError.message || 'Unable to sync device push token';
      }
    });

    const errListener = await PushNotifications.addListener('registrationError', err => {
      lastTokenSyncState = 'error';
      lastPushError = err?.error ? String(err.error) : 'FCM registration failed';
      if (import.meta.env.DEV) {
        console.warn('[ECHO Push] registration error:', lastPushError);
      }
    });

    const fgListener = await PushNotifications.addListener(
      'pushNotificationReceived',
      (_notification: PushNotificationSchema) => {
        // Native Android system shade / heads-up notification is displayed by PushNotificationsPlugin
        // via presentationOptions: ["badge", "sound", "alert"]. Refresh the in-app bell without creating
        // a duplicate foreground toast.
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('echo:notifications-updated'));
        }
      },
    );

    const actionListener = await PushNotifications.addListener(
      'pushNotificationActionPerformed',
      async (action: ActionPerformed) => {
        const data = (action.notification?.data ?? {}) as Record<string, unknown>;
        const messageId = typeof action.notification?.id === 'string'
          ? action.notification.id
          : typeof data['google.message_id'] === 'string'
            ? data['google.message_id']
            : '';
        const notificationId = typeof data.notification_id === 'string' ? data.notification_id : '';
        await handleNotificationTapPayload(
          {
            dedupeKey: messageId || notificationId,
            notificationId,
            actionUrl: typeof data.action_url === 'string' ? data.action_url : null,
            orderId: typeof data.order_id === 'string' ? data.order_id : null,
            title: action.notification?.title ?? '',
            body: action.notification?.body ?? '',
            category: typeof data.category === 'string' ? data.category : null,
          },
          options.roles && latestRoles.length ? latestRoles : options.roles,
          latestOnNavigate ?? options.onNavigate,
        );
      },
    );

    listeners = [regListener, errListener, fgListener, actionListener];
    initializedForUserId = options.userId;
    await PushNotifications.register();

    // Handle cold-start notification tap when the app was closed/removed from recent apps.
    await drainPendingPushTapAction();

    return { status: 'registered' };
  } catch (err) {
    return {
      status: 'error',
      reason: err instanceof Error ? err.message : 'Unable to register push notifications.',
    };
  }
}

export async function removePushListeners(): Promise<void> {
  for (const handle of listeners) {
    try {
      await handle.remove();
    } catch {
      // Ignore cleanup errors
    }
  }
  listeners = [];
  initializedForUserId = null;
}

/**
 * Deactivates the device's FCM token while the auth session is still active,
 * ensuring the logged-out user stops receiving push notifications on this phone.
 */
export async function deactivatePushTokenOnLogout(): Promise<void> {
  await removePushListeners();
  latestRoles = [];
  latestOnNavigate = null;
  if (!Capacitor.isNativePlatform() || !supabase) return;

  try {
    const cachedToken = activeTokenMemory || (await Preferences.get({ key: ACTIVE_TOKEN_STORAGE_KEY })).value || null;
    const deviceId = (await Preferences.get({ key: DEVICE_ID_STORAGE_KEY })).value || null;

    if (cachedToken || deviceId) {
      await supabase.rpc('deactivate_push_token', {
        p_token: cachedToken,
        p_device_id: deviceId,
      });
    }
    await PushNotifications.unregister().catch(() => undefined);
    activeTokenMemory = null;
    lastTokenSyncState = 'idle';
    await Preferences.remove({ key: ACTIVE_TOKEN_STORAGE_KEY });
  } catch {
    // Logout must still succeed cleanly even if push token cleanup fails offline.
  }
}
