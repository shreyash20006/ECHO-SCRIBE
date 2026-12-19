import { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import { AdminBrevoStudio } from './AdminBrevoStudio';
import {
  BROADCAST_AUDIENCE_OPTIONS,
  BROADCAST_CHANNEL_OPTIONS,
  validateBroadcastInput,
  type BroadcastAudienceType,
  type BroadcastChannel,
} from '../lib/notificationsCore.js';

function newIdempotencyKey() {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14);
  return `bc_${Date.now()}_${rand}`;
}

export function AdminBroadcastCentre() {
  const [audienceType, setAudienceType] = useState<BroadcastAudienceType>('all_users');
  const [filterRole, setFilterRole] = useState('');
  const [filterCourse, setFilterCourse] = useState('');
  const [filterCity, setFilterCity] = useState('');
  const [channel, setChannel] = useState<BroadcastChannel>('in_app');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [actionUrl, setActionUrl] = useState('/app');
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');

  const loadHistory = useCallback(async () => {
    if (!supabase) {
      setHistoryLoading(false);
      return;
    }
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data, error } = await supabase
        .from('admin_broadcasts')
        .select('id,audience_type,audience_filter,channel,title,body,action_url,status,total_targets,sent_count,delivered_count,failed_count,skipped_count,notes,created_at,completed_at')
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) {
        const msg = `${error.code || ''} ${error.message || ''}`;
        if (/42P01|does not exist|schema cache/i.test(msg)) {
          setHistory([]);
          setHistoryError('Broadcast audit history activates once the Day 4 SQL migration is applied.');
        } else {
          setHistoryError(`Could not load broadcast history: ${error.message}`);
        }
        return;
      }
      setHistory(data ?? []);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const resetIdempotency = () => {
    setConfirming(false);
    setFormError('');
    setStatusMessage('');
    setIdempotencyKey(newIdempotencyKey());
  };

  const handleReviewBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setStatusMessage('');
    const audienceFilter: Record<string, string> = {};
    if (audienceType === 'custom_filter') {
      if (filterRole.trim()) audienceFilter.role = filterRole.trim();
      if (filterCourse.trim()) audienceFilter.course = filterCourse.trim();
      if (filterCity.trim()) audienceFilter.city = filterCity.trim();
    }
    const err = validateBroadcastInput({
      title,
      body,
      audienceType,
      channel,
      audienceFilter,
      actionUrl,
      idempotencyKey,
    });
    if (err) {
      setFormError(err);
      void triggerNativeHaptic('warning');
      return;
    }
    setConfirming(true);
    void triggerNativeHaptic('light');
  };

  const dispatchBroadcast = async () => {
    if (!supabase || sending) return;
    setSending(true);
    setFormError('');
    setStatusMessage('');

    try {
      const audienceFilter: Record<string, string> = {};
      if (audienceType === 'custom_filter') {
        if (filterRole.trim()) audienceFilter.role = filterRole.trim();
        if (filterCourse.trim()) audienceFilter.course = filterCourse.trim();
        if (filterCity.trim()) audienceFilter.city = filterCity.trim();
      }

      const { data, error } = await supabase.functions.invoke('admin-broadcast', {
        body: {
          idempotency_key: idempotencyKey,
          audience_type: audienceType,
          audience_filter: audienceFilter,
          channel,
          title: title.trim(),
          body: body.trim(),
          action_url: actionUrl.trim() || null,
        },
      });

      if (error) {
        let serverMessage = error.message || 'Broadcast dispatch failed.';
        try {
          const ctx = (error as { context?: Response }).context;
          if (ctx && typeof ctx.json === 'function') {
            const parsed = await ctx.json().catch(() => null);
            if (parsed?.error) serverMessage = String(parsed.error);
          }
        } catch {
          // Keep original error message
        }
        setFormError(serverMessage);
        void triggerNativeHaptic('error');
        return;
      }

      const summary = data as any;
      setConfirming(false);
      setTitle('');
      setBody('');
      setIdempotencyKey(newIdempotencyKey());
      setStatusMessage(
        `Broadcast ${summary?.status || 'completed'}: ${summary?.delivered_count ?? 0} delivered, ${summary?.skipped_count ?? 0} skipped, ${summary?.failed_count ?? 0} failed across ${summary?.total_targets ?? 0} target account(s).${summary?.notes ? ` Note: ${summary.notes}` : ''}`,
      );
      void triggerNativeHaptic('success');
      void loadHistory();
    } finally {
      setSending(false);
    }
  };

  const audienceLabel = BROADCAST_AUDIENCE_OPTIONS.find(o => o.value === audienceType)?.label || audienceType;
  const channelLabel = BROADCAST_CHANNEL_OPTIONS.find(o => o.value === channel)?.label || channel;

  return (
    <>
      <AdminBrevoStudio />
      <section className="dashboard-list admin-broadcast-section">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">ADMIN / BROADCAST CENTRE</span>
          <h2>Broadcast &amp; announcements</h2>
        </div>
        <Megaphone size={22} />
      </div>
      <p>
        Send verified, preference-aware announcements to targeted user groups with duplicate protection and delivery audit counts.
      </p>

      <form className="form-grid broadcast-composer" onSubmit={handleReviewBroadcast} noValidate>
        <label className="field">
          <span>Target audience</span>
          <select
            value={audienceType}
            onChange={e => {
              setAudienceType(e.target.value as BroadcastAudienceType);
              resetIdempotency();
            }}
          >
            {BROADCAST_AUDIENCE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Delivery channel</span>
          <select
            value={channel}
            onChange={e => {
              setChannel(e.target.value as BroadcastChannel);
              resetIdempotency();
            }}
          >
            {BROADCAST_CHANNEL_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>

        {audienceType === 'custom_filter' && (
          <>
            <label className="field">
              <span>Role filter (optional)</span>
              <select value={filterRole} onChange={e => { setFilterRole(e.target.value); resetIdempotency(); }}>
                <option value="">Any role</option>
                <option value="student">Student</option>
                <option value="writer">Writer</option>
                <option value="runner">Runner</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label className="field">
              <span>Course filter (optional)</span>
              <input
                maxLength={60}
                placeholder="e.g. B.Pharm, B.Tech"
                value={filterCourse}
                onChange={e => { setFilterCourse(e.target.value); resetIdempotency(); }}
              />
            </label>
            <label className="field">
              <span>City filter (optional)</span>
              <input
                maxLength={60}
                placeholder="e.g. Pune"
                value={filterCity}
                onChange={e => { setFilterCity(e.target.value); resetIdempotency(); }}
              />
            </label>
          </>
        )}

        <label className="field">
          <span>Destination route (optional)</span>
          <select value={actionUrl} onChange={e => { setActionUrl(e.target.value); resetIdempotency(); }}>
            <option value="/app">Dashboard Home (/app)</option>
            <option value="/app/orders">My Orders (/app/orders)</option>
            <option value="/app/orders/new">New Order (/app/orders/new)</option>
            <option value="/app/writer">Writer Workspace (/app/writer)</option>
            <option value="/app/runner">Runner Workspace (/app/runner)</option>
            <option value="/app/profile">Profile &amp; Preferences (/app/profile)</option>
          </select>
        </label>

        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Announcement title</span>
          <input
            maxLength={140}
            placeholder="Concise title (2-140 characters)"
            value={title}
            onChange={e => { setTitle(e.target.value); resetIdempotency(); }}
          />
        </label>

        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Message</span>
          <textarea
            rows={3}
            maxLength={1000}
            placeholder="Write a clear announcement without sensitive personal data (2-1000 characters)"
            value={body}
            onChange={e => { setBody(e.target.value); resetIdempotency(); }}
          />
        </label>

        <div className="broadcast-preview" style={{ gridColumn: '1 / -1' }}>
          <span className="eyebrow">PREVIEW</span>
          <div className="broadcast-preview-card">
            <div className="notification-item-top">
              <span className="notification-cat-tag">ANNOUNCEMENTS</span>
              <small>{channelLabel} · {audienceLabel}</small>
            </div>
            <b>{title.trim() || 'Announcement title preview'}</b>
            <p>{body.trim() || 'Your broadcast message preview appears here before confirmation.'}</p>
            <small>Opens: {actionUrl || '/app'}</small>
          </div>
        </div>

        {formError && (
          <div className="profile-alert-error" role="alert" style={{ gridColumn: '1 / -1' }}>
            {formError}
          </div>
        )}
        {statusMessage && (
          <div className="inline-message" role="status" style={{ gridColumn: '1 / -1' }}>
            {statusMessage}
          </div>
        )}

        {confirming ? (
          <div className="broadcast-confirm-box" style={{ gridColumn: '1 / -1' }}>
            <b><ShieldCheck size={16} style={{ display: 'inline', verticalAlign: '-3px' }} /> Confirm broadcast dispatch</b>
            <p>
              Target: <b>{audienceLabel}</b> · Channel: <b>{channelLabel}</b> · Destination: <code>{actionUrl || '/app'}</code>
            </p>
            <div className="handover-controls">
              <button
                type="button"
                className="button button-small"
                disabled={sending}
                onClick={() => void dispatchBroadcast()}
              >
                <Send size={15} /> {sending ? 'Dispatching…' : 'Confirm & send broadcast'}
              </button>
              <button
                type="button"
                className="subtle-button"
                disabled={sending}
                onClick={() => setConfirming(false)}
              >
                Edit message
              </button>
            </div>
          </div>
        ) : (
          <div className="handover-controls" style={{ gridColumn: '1 / -1' }}>
            <button type="submit" className="button button-small" disabled={sending}>
              <Send size={15} /> Review &amp; send broadcast
            </button>
          </div>
        )}
      </form>

      <div className="profile-section">
        <div className="admin-section-heading">
          <div className="eyebrow">BROADCAST HISTORY &amp; AUDIT</div>
          <button type="button" className="subtle-button" onClick={() => void loadHistory()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {historyLoading ? (
          <p>Loading broadcast logs…</p>
        ) : historyError ? (
          <p role="status">{historyError}</p>
        ) : history.length ? (
          history.map(item => (
            <article className="activity-row" key={item.id}>
              <div>
                <b>{item.title} · {String(item.status).toUpperCase()}</b>
                <small>
                  {String(item.audience_type).replaceAll('_', ' ')} · {String(item.channel).replaceAll('_', ' ')} ·{' '}
                  {new Date(item.created_at).toLocaleString('en-IN')}
                </small>
                <small>
                  Targets: {item.total_targets} · Sent: {item.sent_count} · Delivered: {item.delivered_count} · Skipped: {item.skipped_count} · Failed: {item.failed_count}
                  {item.notes ? ` · ${item.notes}` : ''}
                </small>
              </div>
            </article>
          ))
        ) : (
          <p>No admin broadcasts sent yet.</p>
        )}
      </div>
    </section>
    </>
  );
}
