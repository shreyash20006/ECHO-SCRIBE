import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { subscribeNetworkStatus } from '../lib/nativeBridge';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import {
  computeUnreadCount,
  markAllReadInList,
  markReadInList,
  resolveNotificationTargetRoute,
  type NotificationItem,
} from '../lib/notificationsCore.js';

const PAGE_SIZE = 20;

function formatAlertTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AlertsPage() {
  const { user, roles, refreshRoles } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [markingAll, setMarkingAll] = useState(false);
  const [usesLegacyRpc, setUsesLegacyRpc] = useState(false);

  const loadAlerts = useCallback(async (filterUnread = unreadOnly) => {
    if (!user || !supabase) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setOffline(true);
      setLoading(false);
      setError('You are offline. Reconnect to load alerts.');
      return;
    }
    setOffline(false);
    setLoading(true);
    try {
      if (!usesLegacyRpc) {
        const { data, error: pageErr } = await supabase.rpc('my_marketplace_notifications_page', {
          p_limit: PAGE_SIZE,
          p_offset: 0,
          p_unread_only: filterUnread,
        });
        if (!pageErr) {
          const rows = (data ?? []) as NotificationItem[];
          setItems(rows);
          setUnreadTotal(rows.length > 0 ? Number(rows[0].unread_count ?? 0) : 0);
          setError('');
          return;
        }
        const errMsg = `${pageErr.code || ''} ${pageErr.message || ''}`;
        if (!/42883|PGRST202|could not find the function/i.test(errMsg)) {
          setError('Alerts could not be loaded.');
          return;
        }
        setUsesLegacyRpc(true);
      }

      const { data: legacyData, error: legacyErr } = await supabase.rpc('my_marketplace_notifications');
      if (legacyErr) {
        setError('Alerts could not be loaded.');
        return;
      }
      const allLegacy = (legacyData ?? []) as NotificationItem[];
      const filtered = filterUnread ? allLegacy.filter(item => !item.read_at) : allLegacy;
      setUnreadTotal(computeUnreadCount(allLegacy));
      setItems(filtered.slice(0, PAGE_SIZE));
      setError('');
    } finally {
      setLoading(false);
    }
  }, [unreadOnly, usesLegacyRpc, user]);

  useEffect(() => {
    void loadAlerts(unreadOnly);
  }, [loadAlerts, unreadOnly]);

  useEffect(() => subscribeNetworkStatus(status => {
    setOffline(!status.connected);
    if (status.connected) void loadAlerts(unreadOnly);
  }), [loadAlerts, unreadOnly]);

  const openAlert = async (item: NotificationItem) => {
    void triggerNativeHaptic('light');
    if (supabase && !item.read_at) {
      const { error: readError } = await supabase.rpc('mark_marketplace_notification_read', {
        p_notification_id: item.notification_id,
      });
      if (!readError) {
        setItems(current => markReadInList(current, item.notification_id) as NotificationItem[]);
        setUnreadTotal(count => Math.max(0, count - 1));
      }
    }
    if (!item.order_id) void refreshRoles();
    navigate(resolveNotificationTargetRoute(item, roles));
  };

  const markAllRead = async () => {
    if (!supabase || markingAll || unreadTotal === 0) return;
    setMarkingAll(true);
    try {
      const client = supabase;
      const { error: markErr } = await client.rpc('mark_all_marketplace_notifications_read');
      if (markErr) {
        const unreadItems = items.filter(item => !item.read_at);
        await Promise.all(
          unreadItems.map(entry =>
            client.rpc('mark_marketplace_notification_read', { p_notification_id: entry.notification_id }),
          ),
        );
      }
      setItems(current => markAllReadInList(current) as NotificationItem[]);
      setUnreadTotal(0);
      if (unreadOnly) setItems([]);
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <section className="section-wrap echo-alerts-page">
      <div className="echo-alerts-head">
        <div>
          <p className="eyebrow">Inbox</p>
          <h1>Alerts</h1>
          <p>{unreadTotal > 0 ? `${unreadTotal} unread` : 'You are up to date.'}</p>
        </div>
        <div className="echo-alerts-actions">
          <button type="button" className="subtle-button" onClick={() => void loadAlerts(unreadOnly)} disabled={loading}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
          <button type="button" className="subtle-button" onClick={() => void markAllRead()} disabled={markingAll || unreadTotal === 0}>
            <CheckCheck size={16} aria-hidden="true" /> Mark all read
          </button>
        </div>
      </div>

      <div className="echo-alerts-filters" role="tablist" aria-label="Alert filters">
        <button type="button" role="tab" aria-selected={!unreadOnly} className={!unreadOnly ? 'active' : ''} onClick={() => setUnreadOnly(false)}>
          All
        </button>
        <button type="button" role="tab" aria-selected={unreadOnly} className={unreadOnly ? 'active' : ''} onClick={() => setUnreadOnly(true)}>
          Unread
        </button>
      </div>

      {loading && (
        <div className="echo-alerts-skeleton" role="status" aria-label="Loading alerts">
          <i /><i /><i />
        </div>
      )}

      {!loading && offline && (
        <div className="echo-alerts-state" role="status">
          <Bell size={22} aria-hidden="true" />
          <p>You are offline. Reconnect to load alerts.</p>
        </div>
      )}

      {!loading && !offline && error && (
        <div className="echo-alerts-state" role="alert">
          <p>{error}</p>
          <button type="button" className="button" onClick={() => void loadAlerts(unreadOnly)}>Try again</button>
        </div>
      )}

      {!loading && !offline && !error && items.length === 0 && (
        <div className="echo-alerts-state">
          <Bell size={22} aria-hidden="true" />
          <p>{unreadOnly ? 'No unread alerts.' : 'No alerts yet.'}</p>
        </div>
      )}

      {!loading && !offline && !error && items.length > 0 && (
        <ul className="echo-alerts-list">
          {items.map(item => (
            <li key={item.notification_id}>
              <button type="button" className={item.read_at ? 'echo-alert-card' : 'echo-alert-card unread'} onClick={() => void openAlert(item)}>
                <span className="echo-alert-title">{item.title}</span>
                <span className="echo-alert-body">{item.body}</span>
                <span className="echo-alert-time">{formatAlertTime(item.created_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
