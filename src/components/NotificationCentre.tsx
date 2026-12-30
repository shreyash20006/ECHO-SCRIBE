import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCheck, ChevronRight, RefreshCw, Settings2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { registerBackOverlayHandler } from '../lib/nativeBridge';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import { createRealtimeTopic } from '../lib/workspaceSync';
import {
  computeUnreadCount,
  markAllReadInList,
  markReadInList,
  resolveNotificationTargetRoute,
  type NotificationItem,
} from '../lib/notificationsCore.js';

const PAGE_SIZE = 12;

function formatNotificationTime(iso: string): string {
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

export function NotificationCentre() {
  const { user, roles, refreshRoles } = useAuth();
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [open, setOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 767 : false,
  );
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [error, setError] = useState('');
  const [usesLegacyRpc, setUsesLegacyRpc] = useState(false);

  const loadPage = useCallback(async (offset = 0, append = false, filterUnread = unreadOnly) => {
    if (!user || !supabase) return;
    if (append) setLoadingMore(true);
    else setLoading(true);

    try {
      if (!usesLegacyRpc) {
        const { data, error: pageErr } = await supabase.rpc('my_marketplace_notifications_page', {
          p_limit: PAGE_SIZE,
          p_offset: offset,
          p_unread_only: filterUnread,
        });

        if (!pageErr) {
          const rows = (data ?? []) as NotificationItem[];
          setItems(prev => (append ? [...prev, ...rows.filter(r => !prev.some(p => p.notification_id === r.notification_id))] : rows));
          if (rows.length > 0) {
            setUnreadTotal(Number(rows[0].unread_count ?? 0));
            setTotalCount(Number(rows[0].total_count ?? rows.length));
          } else if (!append) {
            if (filterUnread) {
              setUnreadTotal(0);
              setTotalCount(0);
            } else {
              setUnreadTotal(0);
              setTotalCount(0);
            }
          }
          setError('');
          return;
        }

        const errMsg = `${pageErr.code || ''} ${pageErr.message || ''}`;
        if (!/42883|PGRST202|could not find the function/i.test(errMsg)) {
          setError('Notifications could not be loaded.');
          return;
        }
        setUsesLegacyRpc(true);
      }

      // Graceful backward compatibility before Day 4 migration is applied
      const { data: legacyData, error: legacyErr } = await supabase.rpc('my_marketplace_notifications');
      if (legacyErr) {
        setError('Notifications could not be loaded.');
        return;
      }
      const allLegacy = (legacyData ?? []) as NotificationItem[];
      const filtered = filterUnread ? allLegacy.filter(item => !item.read_at) : allLegacy;
      setUnreadTotal(computeUnreadCount(allLegacy));
      setTotalCount(filtered.length);
      setItems(filtered.slice(0, offset + PAGE_SIZE));
      setError('');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [user?.id, unreadOnly, usesLegacyRpc]);

  useEffect(() => {
    if (!user) {
      setItems([]);
      setUnreadTotal(0);
      setTotalCount(0);
      return;
    }
    void loadPage(0, false, unreadOnly);
    const refreshTimer = window.setInterval(() => {
      void loadPage(0, false, unreadOnly);
    }, 30000);

    const client = supabase;
    const channel = client
      ?.channel(createRealtimeTopic(`marketplace-notifications-${user.id}`))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'marketplace_notifications', filter: `user_id=eq.${user.id}` },
        () => {
          void loadPage(0, false, unreadOnly);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('echo:marketplace-refresh'));
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'application_review_events', filter: `user_id=eq.${user.id}` },
        () => {
          void refreshRoles();
          void loadPage(0, false, unreadOnly);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('echo:marketplace-refresh'));
          }
        },
      )
      .subscribe();

    const onNativePushUpdate = () => {
      void loadPage(0, false, unreadOnly);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('echo:marketplace-refresh'));
      }
    };
    window.addEventListener('echo:notifications-updated', onNativePushUpdate);

    return () => {
      window.clearInterval(refreshTimer);
      window.removeEventListener('echo:notifications-updated', onNativePushUpdate);
      if (channel && client) void client.removeChannel(channel);
    };
  }, [user?.id, unreadOnly, loadPage, refreshRoles]);

  const updatePanelPosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw <= 767;
    setIsMobileViewport(mobile);

    const trigger = triggerRef.current;
    const triggerRect = trigger?.getBoundingClientRect();

    if (mobile) {
      const headerEl = trigger?.closest('header');
      const headerBottom = headerEl ? Math.round(headerEl.getBoundingClientRect().bottom) : (triggerRect ? Math.round(triggerRect.bottom + 8) : 64);
      const clampedTop = Math.max(0, Math.min(headerBottom, Math.round(vh * 0.32)));
      setPanelStyle({
        top: `${clampedTop}px`,
        right: '0px',
        left: 'auto',
        bottom: '0px',
        width: 'min(100vw, 420px)',
        maxWidth: '100vw',
        height: `calc(100dvh - ${clampedTop}px)`,
        maxHeight: `calc(100dvh - ${clampedTop}px)`,
      });
      return;
    }

    const gutter = 12;
    const desiredWidth = Math.min(400, Math.max(280, vw - gutter * 2));
    const anchorTop = triggerRect ? Math.round(triggerRect.bottom + 10) : 72;
    const top = Math.max(gutter, Math.min(anchorTop, vh - 220));
    const rawRight = triggerRect ? Math.round(vw - triggerRect.right) : gutter;
    const maxRight = Math.max(gutter, vw - desiredWidth - gutter);
    const right = Math.max(gutter, Math.min(rawRight, maxRight));
    const availableHeight = Math.max(240, Math.min(580, vh - top - gutter));

    setPanelStyle({
      top: `${top}px`,
      right: `${right}px`,
      left: 'auto',
      bottom: 'auto',
      width: `${desiredWidth}px`,
      maxWidth: `calc(100vw - ${gutter * 2}px)`,
      maxHeight: `${availableHeight}px`,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePanelPosition();
    const onViewportChange = () => updatePanelPosition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePanelPosition]);

  useEffect(() => {
    if (!open || !isMobileViewport || typeof document === 'undefined') return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevDocOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevDocOverflow;
    };
  }, [open, isMobileViewport]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    const unregisterBack = registerBackOverlayHandler(() => {
      setOpen(false);
      return true;
    });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
      unregisterBack();
    };
  }, [open]);

  const markSingleRead = async (item: NotificationItem) => {
    if (!supabase || item.read_at) return;
    const { error: readError } = await supabase.rpc('mark_marketplace_notification_read', {
      p_notification_id: item.notification_id,
    });
    if (!readError) {
      setItems(current => markReadInList(current, item.notification_id) as NotificationItem[]);
      setUnreadTotal(count => Math.max(0, count - 1));
    }
  };

  const openNotification = async (item: NotificationItem) => {
    void triggerNativeHaptic('light');
    await markSingleRead(item);
    if (!item.order_id) void refreshRoles();
    setOpen(false);
    navigate(resolveNotificationTargetRoute(item, roles));
  };

  const handleMarkAllRead = async () => {
    if (!supabase || markingAll || unreadTotal === 0) return;
    setMarkingAll(true);
    try {
      const { error: markErr } = await supabase.rpc('mark_all_marketplace_notifications_read');
      if (markErr) {
        const unreadItems = items.filter(i => !i.read_at);
        await Promise.all(
          unreadItems.map(entry =>
            supabase!.rpc('mark_marketplace_notification_read', { p_notification_id: entry.notification_id }),
          ),
        );
      }
      setItems(current => markAllReadInList(current) as NotificationItem[]);
      setUnreadTotal(0);
      if (unreadOnly) {
        setItems([]);
        setTotalCount(0);
      }
      void triggerNativeHaptic('success');
    } finally {
      setMarkingAll(false);
    }
  };

  if (!user) return null;

  const badgeCount = Math.max(unreadTotal, computeUnreadCount(items));
  const hasMore = items.length < totalCount;

  return (
    <div className="notification-center" ref={rootRef}>
      <button
        ref={triggerRef}
        className="notification-trigger relative inline-flex items-center justify-center w-11 h-11 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
        type="button"
        aria-label={`Notifications${badgeCount ? `, ${badgeCount} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          void triggerNativeHaptic('light');
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) void loadPage(0, false, unreadOnly);
        }}
      >
        <Bell size={19} />
        {badgeCount > 0 && (
          <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-[var(--lime)] border border-[var(--lime-ink)]" />
        )}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <>
          {isMobileViewport && (
            <div
              className="notification-backdrop"
              aria-hidden="true"
              onClick={() => setOpen(false)}
            />
          )}
          <div
            ref={panelRef}
            className={`notification-popover${isMobileViewport ? ' is-mobile-drawer' : ' is-desktop-popover'}`}
            style={panelStyle}
            role={isMobileViewport ? 'dialog' : 'region'}
            aria-modal={isMobileViewport ? true : undefined}
            aria-label="Notifications"
          >
            <div className="notification-popover-head">
              <div className="notification-head-title">
                <b>Notifications</b>
                <span>{badgeCount} unread</span>
              </div>
              <div className="notification-head-actions">
                <button
                  type="button"
                  className="notification-icon-btn"
                  title="Notification preferences"
                  aria-label="Notification preferences"
                  onClick={() => {
                    setOpen(false);
                    navigate('/app/profile#notification-preferences');
                  }}
                >
                  <Settings2 size={17} />
                </button>
                <button
                  type="button"
                  className="notification-icon-btn"
                  title="Refresh notifications"
                  aria-label="Refresh notifications"
                  onClick={() => void loadPage(0, false, unreadOnly)}
                >
                  <RefreshCw size={16} className={loading ? 'spin' : undefined} />
                </button>
                <button
                  type="button"
                  className="notification-icon-btn notification-close-btn"
                  title="Close notifications"
                  aria-label="Close notifications"
                  onClick={() => setOpen(false)}
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="notification-toolbar">
              <div className="notification-filter-group" role="tablist" aria-label="Filter notifications">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!unreadOnly}
                  className={!unreadOnly ? 'notification-filter active' : 'notification-filter'}
                  onClick={() => setUnreadOnly(false)}
                >
                  All
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={unreadOnly}
                  className={unreadOnly ? 'notification-filter active' : 'notification-filter'}
                  onClick={() => setUnreadOnly(true)}
                >
                  Unread ({badgeCount})
                </button>
              </div>
              <button
                type="button"
                className="notification-mark-all"
                disabled={markingAll || badgeCount === 0}
                onClick={() => void handleMarkAllRead()}
              >
                <CheckCheck size={14} />
                <span>{markingAll ? 'Marking…' : 'Mark all read'}</span>
              </button>
            </div>

            <div className="notification-list">
              {loading && items.length === 0 ? (
                <p className="notification-empty" role="status">Loading notifications…</p>
              ) : error ? (
                <div className="notification-empty" role="status">
                  <p>{error}</p>
                  <button type="button" className="subtle-button" onClick={() => void loadPage(0, false, unreadOnly)}>
                    Retry
                  </button>
                </div>
              ) : items.length ? (
                items.map(item => (
                  <button
                    className={`notification-item${item.read_at ? ' read' : ''}`}
                    type="button"
                    key={item.notification_id}
                    onClick={() => void openNotification(item)}
                  >
                    <div className="notification-item-top">
                      <span className="notification-cat-tag">
                        {(item.category || (item.order_id ? 'orders' : 'applications')).toUpperCase()}
                      </span>
                      {!item.read_at && <span className="notification-unread-dot" aria-label="Unread" />}
                    </div>
                    <b>{item.title}</b>
                    <span>{item.body}</span>
                    <small>
                      {item.order_id ? `Order ${String(item.order_id).slice(0, 8)}` : item.source_type === 'admin_broadcast' ? 'Announcement' : 'Account update'} ·{' '}
                      {formatNotificationTime(item.created_at)}
                      <ChevronRight size={12} style={{ display: 'inline', verticalAlign: '-2px', marginLeft: 4 }} />
                    </small>
                  </button>
                ))
              ) : (
                <p className="notification-empty">
                  {unreadOnly ? 'No unread notifications. You are caught up.' : 'No notifications yet.'}
                </p>
              )}
            </div>

            {hasMore && !loading && !error && (
              <div className="notification-pagination">
                <button
                  type="button"
                  className="subtle-button"
                  disabled={loadingMore}
                  onClick={() => void loadPage(items.length, true, unreadOnly)}
                >
                  {loadingMore ? 'Loading more…' : `Load more (${items.length} of ${totalCount})`}
                </button>
              </div>
            )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
