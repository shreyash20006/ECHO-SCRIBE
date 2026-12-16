import { useCallback, useEffect, useState } from 'react';
import { BellRing, Mail, Settings2, ShieldAlert, Smartphone } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import {
  getAndroidPushStatus,
  openAndroidNotificationSettings,
  type EchoPushReadiness,
} from '../lib/pushNotifications';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from '../lib/notificationsCore.js';

export function NotificationPreferencesPanel() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences>({ ...DEFAULT_NOTIFICATION_PREFERENCES });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [schemaPending, setSchemaPending] = useState(false);
  const [androidStatus, setAndroidStatus] = useState<EchoPushReadiness | null>(null);

  useEffect(() => {
    void getAndroidPushStatus().then(status => setAndroidStatus(status));
  }, []);

  const loadPreferences = useCallback(async () => {
    if (!supabase || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage('');
    try {
      const { data, error } = await supabase.rpc('get_my_notification_preferences');
      if (error) {
        const raw = `${error.code || ''} ${error.message || ''}`;
        if (/42883|PGRST202|could not find the function|does not exist/i.test(raw)) {
          setSchemaPending(true);
          setPrefs({ ...DEFAULT_NOTIFICATION_PREFERENCES });
        } else {
          setErrorMessage('Unable to load notification preferences right now.');
        }
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (row) {
        setPrefs({
          order_updates: Boolean(row.order_updates),
          delivery_updates: Boolean(row.delivery_updates),
          payment_payout_updates: Boolean(row.payment_payout_updates),
          announcements: Boolean(row.announcements),
          push_enabled: Boolean(row.push_enabled),
          email_enabled: Boolean(row.email_enabled),
          updated_at: row.updated_at,
        });
      }
      setSchemaPending(false);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadPreferences();
  }, [loadPreferences]);

  const toggle = (key: keyof NotificationPreferences) => {
    setStatusMessage('');
    setErrorMessage('');
    setPrefs(current => ({ ...current, [key]: !current[key] }));
  };

  const savePreferences = async () => {
    if (!supabase || !user || saving) return;
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const { data, error } = await supabase.rpc('update_my_notification_preferences', {
        p_order_updates: prefs.order_updates,
        p_delivery_updates: prefs.delivery_updates,
        p_payment_payout_updates: prefs.payment_payout_updates,
        p_announcements: prefs.announcements,
        p_push_enabled: prefs.push_enabled,
        p_email_enabled: prefs.email_enabled,
      });
      if (error) {
        const raw = `${error.code || ''} ${error.message || ''}`;
        if (/42883|PGRST202|could not find the function|does not exist/i.test(raw)) {
          setSchemaPending(true);
          setErrorMessage('Notification preference sync awaits database migration deployment.');
        } else {
          setErrorMessage(error.message || 'Unable to save notification preferences.');
        }
        void triggerNativeHaptic('error');
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (row) {
        setPrefs({
          order_updates: Boolean(row.order_updates),
          delivery_updates: Boolean(row.delivery_updates),
          payment_payout_updates: Boolean(row.payment_payout_updates),
          announcements: Boolean(row.announcements),
          push_enabled: Boolean(row.push_enabled),
          email_enabled: Boolean(row.email_enabled),
          updated_at: row.updated_at,
        });
      }
      setStatusMessage('Notification preferences saved.');
      void triggerNativeHaptic('success');
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <section id="notification-preferences" className="dashboard-list notification-prefs-section">
      <div className="list-heading">
        <div>
          <span className="eyebrow">PREFERENCES / NOTIFICATIONS</span>
          <h2>Notification preferences</h2>
        </div>
        <BellRing size={22} />
      </div>

      <p>
        Choose how ECHO SCRIBE reaches you for order milestones, handovers, payouts, and campus announcements.
      </p>

      {schemaPending && (
        <div className="inline-message" role="status">
          Notification preferences UI is ready and defaults to enabled. Server persistence activates once the Day 4 SQL migration is applied.
        </div>
      )}

      {androidStatus && !androidStatus.firebaseConfigured && (
        <div className="inline-message" role="status">
          Android channels are active on {androidStatus.deviceLabel || 'this device'}, and system push registration awaits Firebase <code>google-services.json</code>.
        </div>
      )}

      {androidStatus && androidStatus.firebaseConfigured && (!androidStatus.notificationsEnabled || !androidStatus.postNotificationsGranted || (androidStatus.channels || []).some(c => c.blocked)) && (
        <div className="profile-alert-error" role="status">
          <span>
            Android system notifications or one of the ECHO SCRIBE channels are currently disabled on this device.
          </span>
          <button
            type="button"
            className="subtle-button"
            style={{ marginLeft: 10 }}
            onClick={() => void openAndroidNotificationSettings()}
          >
            <Settings2 size={14} /> Open Android notification settings
          </button>
        </div>
      )}

      {loading ? (
        <p>Loading preferences…</p>
      ) : (
        <div className="notification-prefs-grid">
          <label className="notification-pref-row">
            <span>
              <b>Order updates</b>
              <small>New eligible work alerts, quote updates, and order lifecycle progress</small>
            </span>
            <input
              type="checkbox"
              checked={prefs.order_updates}
              onChange={() => toggle('order_updates')}
            />
          </label>

          <label className="notification-pref-row">
            <span>
              <b>Delivery updates</b>
              <small>Runner task availability, pickup confirmations, and delivery alerts</small>
            </span>
            <input
              type="checkbox"
              checked={prefs.delivery_updates}
              onChange={() => toggle('delivery_updates')}
            />
          </label>

          <label className="notification-pref-row">
            <span>
              <b>Payment &amp; payout updates</b>
              <small>Payment confirmations and writer/runner payout status notifications</small>
            </span>
            <input
              type="checkbox"
              checked={prefs.payment_payout_updates}
              onChange={() => toggle('payment_payout_updates')}
            />
          </label>

          <label className="notification-pref-row">
            <span>
              <b>Announcements</b>
              <small>Campus broadcasts, schedule updates, and general platform notices</small>
            </span>
            <input
              type="checkbox"
              checked={prefs.announcements}
              onChange={() => toggle('announcements')}
            />
          </label>

          <label className="notification-pref-row">
            <span>
              <b><Smartphone size={15} style={{ display: 'inline', verticalAlign: '-2px' }} /> Android push notifications</b>
              <small>Receive alerts on your registered Android devices via Firebase FCM</small>
            </span>
            <input
              type="checkbox"
              checked={prefs.push_enabled}
              onChange={() => toggle('push_enabled')}
            />
          </label>

          <label className="notification-pref-row">
            <span>
              <b><Mail size={15} style={{ display: 'inline', verticalAlign: '-2px' }} /> Email notifications</b>
              <small>Receive Admin announcements via email when email delivery is enabled</small>
            </span>
            <input
              type="checkbox"
              checked={prefs.email_enabled}
              onChange={() => toggle('email_enabled')}
            />
          </label>
        </div>
      )}

      <p className="fine-print">
        <ShieldAlert size={15} /> Essential transactional notifications (placed orders, verified payments, verified handovers, and processed payouts) remain recorded in your in-app Notification Centre for audit and order safety.
      </p>

      {errorMessage && <div className="profile-alert-error" role="alert">{errorMessage}</div>}
      {statusMessage && <div className="inline-message" role="status">{statusMessage}</div>}

      <div className="handover-controls">
        <button
          type="button"
          className="button button-small"
          disabled={loading || saving}
          onClick={() => void savePreferences()}
        >
          {saving ? 'Saving preferences…' : 'Save notification preferences'}
        </button>
      </div>
    </section>
  );
}
