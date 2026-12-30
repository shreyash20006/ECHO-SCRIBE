import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, FileText, RefreshCw, ShieldCheck } from 'lucide-react';
import '../admin-console.css';
import { supabase } from '../lib/supabase';
import { createRealtimeTopic } from '../lib/workspaceSync';
import { isRunnerPendingStatus } from '../lib/workflowState';

type FilterKind = 'all' | 'pending' | 'changes_requested' | 'approved' | 'rejected';

const PAGE_SIZE = 10;

export function AdminRunnerApplicationsPanel({
  applications,
  reviewHistory,
  loading,
  error,
  onRetry,
  onChanged,
  onMessage,
}: {
  applications: any[];
  reviewHistory: any[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onChanged: () => void;
  onMessage: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<FilterKind>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const pending = applications.filter(a => isRunnerPendingStatus(a.status)).length;
    const approved = applications.filter(a => a.status === 'approved').length;
    const rejected = applications.filter(a => a.status === 'rejected').length;
    const changes = applications.filter(a => a.status === 'changes_requested').length;
    return { pending, approved, rejected, changes };
  }, [applications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter(app => {
      if (filter === 'pending' && !isRunnerPendingStatus(app.status)) return false;
      if (filter === 'changes_requested' && app.status !== 'changes_requested') return false;
      if (filter === 'approved' && app.status !== 'approved') return false;
      if (filter === 'rejected' && app.status !== 'rejected') return false;
      if (!q) return true;
      return [app.id, app.full_name, app.email, app.phone, app.college_name, app.coverage_areas, app.status]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(q));
    });
  }, [applications, filter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const review = async (id: string, decision: 'approved' | 'rejected' | 'changes_requested') => {
    if (!supabase) return;
    const reason = (reasons[id] || '').trim();
    if (decision !== 'approved' && !reason) {
      onMessage('Add a decision reason before rejecting or requesting changes.');
      return;
    }
    setBusyId(id);
    const { error: rpcError } = await supabase.rpc('admin_review_delivery_application', {
      p_application_id: id,
      p_decision: decision,
      p_reason: reason || null,
    });
    setBusyId(null);
    if (rpcError) {
      onMessage(`Runner review failed: ${rpcError.message}`);
      return;
    }
    setReasons(prev => ({ ...prev, [id]: '' }));
    onMessage(`Runner application ${decision.replaceAll('_', ' ')}.`);
    onChanged();
  };

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">APPLICATIONS / RUNNERS</span>
          <h2>Runner applications</h2>
        </div>
        <button className="subtle-button" type="button" onClick={onRetry} disabled={loading}>
          <RefreshCw size={15} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="metric-grid">
        <article className="metric"><span>Pending Applications</span><b>{counts.pending}</b></article>
        <article className="metric"><span>Approved Applications</span><b>{counts.approved}</b></article>
        <article className="metric"><span>Rejected Applications</span><b>{counts.rejected}</b></article>
        <article className="metric"><span>Request Changes</span><b>{counts.changes}</b></article>
      </div>

      <div className="admin-filter-bar">
        <div className="finance-tabs" role="tablist" aria-label="Filter runner applications">
          {([
            ['all', `All (${applications.length})`],
            ['pending', `Pending (${counts.pending})`],
            ['changes_requested', `Request Changes (${counts.changes})`],
            ['approved', `Approved (${counts.approved})`],
            ['rejected', `Rejected (${counts.rejected})`],
          ] as [FilterKind, string][]).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={filter === key ? 'active' : ''}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search runner applications"
          placeholder="Search name, phone, college, area, or ID"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {error ? (
        <div className="inline-message" role="alert">
          {error}{' '}
          <button className="subtle-button" type="button" onClick={onRetry}>Retry</button>
        </div>
      ) : loading && applications.length === 0 ? (
        <p className="finance-empty">Loading runner applications…</p>
      ) : visible.length === 0 ? (
        <p className="finance-empty">No runner applications match this filter.</p>
      ) : (
        visible.map(app => {
          const canReview = ['submitted', 'pending_review', 'pending_verification', 'changes_requested'].includes(app.status);
          const history = reviewHistory.filter(event => event.application_id === app.id);
          return (
            <article className="review-row" key={app.id}>
              <div>
                <span className="pill">{String(app.status).replaceAll('_', ' ')}</span>
                <b>{app.full_name}</b>
                <small>
                  {app.email || 'Email not recorded'} · {app.phone} · submitted {new Date(app.created_at).toLocaleString('en-IN')}
                </small>
                <small>
                  {app.college_name || 'Outside campus'} · Area: {app.coverage_areas} · Partner: {app.partner_type} · Operational: {app.operational_status || 'pending'}
                </small>
                {history[0] && (
                  <small>
                    Latest decision: {history[0].previous_status.replaceAll('_', ' ')} → {history[0].new_status.replaceAll('_', ' ')}
                    {history[0].reason ? ` · "${history[0].reason}"` : ''}
                  </small>
                )}
                {canReview && (
                  <label className="field">
                    <span>Decision reason (required for reject / request changes)</span>
                    <textarea
                      value={reasons[app.id] || ''}
                      onChange={e => setReasons(prev => ({ ...prev, [app.id]: e.target.value }))}
                    />
                  </label>
                )}
              </div>
              <div className="handover-controls">
                <Link className="subtle-button" to={`/admin/runner-applications/${app.id}`}>
                  View details <ArrowUpRight size={14} />
                </Link>
                {canReview && (
                  <>
                    <button type="button" disabled={busyId === app.id} onClick={() => void review(app.id, 'approved')}>
                      Approve
                    </button>
                    <button type="button" disabled={busyId === app.id} onClick={() => void review(app.id, 'changes_requested')}>
                      Request changes
                    </button>
                    <button type="button" disabled={busyId === app.id} onClick={() => void review(app.id, 'rejected')}>
                      Reject
                    </button>
                  </>
                )}
              </div>
            </article>
          );
        })
      )}

      {totalPages > 1 && (
        <div className="admin-pagination">
          <button type="button" className="subtle-button" disabled={currentPage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
            Previous
          </button>
          <span>Page {currentPage} of {totalPages}</span>
          <button type="button" className="subtle-button" disabled={currentPage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
            Next
          </button>
        </div>
      )}
    </section>
  );
}

export function AdminRunnerApplicationDetailPage() {
  const { applicationId = '' } = useParams();
  const [app, setApp] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [docUrl, setDocUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [history, setHistory] = useState<any[]>([]);
  const [opEvents, setOpEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [opReason, setOpReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase || !applicationId) return;
    setLoading(true);
    setError('');
    const appRes = await supabase
      .from('delivery_partner_applications')
      .select('*')
      .eq('id', applicationId)
      .maybeSingle();

    if (appRes.error) {
      setError(`Could not load application: ${appRes.error.message}`);
      setLoading(false);
      return;
    }
    if (!appRes.data) {
      setError('Runner application not found.');
      setLoading(false);
      return;
    }

    const row = appRes.data;
    setApp(row);

    const [histRes, opRes, profRes] = await Promise.all([
      supabase
        .from('application_review_events')
        .select('id,application_id,admin_id,previous_status,new_status,reason,created_at')
        .eq('application_id', row.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('runner_operational_events')
        .select('id,runner_id,admin_id,previous_status,new_status,reason,created_at')
        .eq('runner_id', row.user_id)
        .order('created_at', { ascending: false }),
      supabase
        .from('profiles')
        .select('id,full_name,phone,avatar_path')
        .eq('id', row.user_id)
        .maybeSingle(),
    ]);

    if (histRes.error || opRes.error || profRes.error) {
      setError(histRes.error?.message || opRes.error?.message || profRes.error?.message || 'Failed to load full history.');
    }

    setHistory(histRes.data ?? []);
    setOpEvents(opRes.data ?? []);
    setProfile(profRes.data ?? null);

    if (row.document_path) {
      const signed = await supabase.storage.from('runner-documents').createSignedUrl(row.document_path, 300);
      setDocUrl(signed.data?.signedUrl || '');
    } else {
      setDocUrl('');
    }
    if (profRes.data?.avatar_path) {
      const signedAvatar = await supabase.storage.from('profile-photos').createSignedUrl(profRes.data.avatar_path, 300);
      setAvatarUrl(signedAvatar.data?.signedUrl || '');
    } else {
      setAvatarUrl('');
    }
    setLoading(false);
  }, [applicationId]);

  useEffect(() => {
    void load();
    if (!supabase || !applicationId) return;
    const client = supabase;
    const channel = client
      .channel(createRealtimeTopic(`admin-runner-detail-${applicationId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_partner_applications', filter: `id=eq.${applicationId}` }, () => void load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'application_review_events', filter: `application_id=eq.${applicationId}` }, () => void load())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [load, applicationId]);

  const decide = async (decision: 'approved' | 'rejected' | 'changes_requested') => {
    if (!supabase || !app) return;
    const trimmed = reason.trim();
    if (decision !== 'approved' && !trimmed) {
      setMessage('A decision reason is required before rejecting or requesting changes.');
      return;
    }
    setBusy(true);
    setMessage('');
    const { error: rpcError } = await supabase.rpc('admin_review_delivery_application', {
      p_application_id: app.id,
      p_decision: decision,
      p_reason: trimmed || null,
    });
    setBusy(false);
    if (rpcError) {
      setMessage(`Could not update application: ${rpcError.message}`);
      return;
    }
    setReason('');
    setMessage(`Application marked ${decision.replaceAll('_', ' ')}.`);
    await load();
  };

  const setOperational = async (status: 'active' | 'suspended' | 'inactive') => {
    if (!supabase || !app) return;
    const trimmed = opReason.trim();
    if (status === 'suspended' && !trimmed) {
      setMessage('Enter a suspension reason.');
      return;
    }
    setBusy(true);
    setMessage('');
    const { error: rpcError } = await supabase.rpc('admin_set_runner_operational_status', {
      p_runner_id: app.user_id,
      p_status: status,
      p_reason: trimmed || null,
    });
    setBusy(false);
    if (rpcError) {
      setMessage(`Could not change operational status: ${rpcError.message}`);
      return;
    }
    setOpReason('');
    setMessage(`Runner operational status updated to ${status}.`);
    await load();
  };

  const canReview = app && ['submitted', 'pending_review', 'pending_verification', 'changes_requested'].includes(app.status);

  return (
    <div className="echo-admin-console min-h-screen bg-[#0A0A0A] text-[#F5F5F0] p-4 md:p-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <header className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link className="subtle-button" to="/admin">
              <ArrowLeft size={16} /> Back to Admin console
            </Link>
            <div>
              <span className="eyebrow block">ADMIN / RUNNER APPLICATION DETAIL</span>
              <h1 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0">Runner Dossier</h1>
              <p className="font-mono-code text-[12px] text-[#92978F] m-0">Ref: {applicationId}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className="subtle-button" type="button" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
            <span className="w-10 h-10 rounded-[12px] bg-[#263500] border border-[#B6F20D]/30 flex items-center justify-center text-[#B6F20D]">
              <ShieldCheck size={18} />
            </span>
          </div>
        </header>

      {error && (
        <div className="inline-message" role="alert">
          {error}{' '}
          <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {loading && !app ? (
        <p className="page-intro">Loading application dossier…</p>
      ) : app && (
        <>
          <section className="dashboard-list">
            <div className="admin-section-heading">
              <div>
                <span className="eyebrow">APPLICANT IDENTITY &amp; CONTACT</span>
                <h2>{app.full_name}</h2>
              </div>
              <span className="pill">{String(app.status).replaceAll('_', ' ').toUpperCase()}</span>
            </div>

            {avatarUrl && (
              <div className="profile-avatar" style={{ marginBottom: 16 }}>
                <img src={avatarUrl} alt={app.full_name} />
              </div>
            )}

            <div className="profile-readonly-grid">
              <div className="profile-value"><small>User ID</small><b>{app.user_id}</b></div>
              <div className="profile-value"><small>Email</small><b>{app.email || 'Not recorded'}</b></div>
              <div className="profile-value"><small>Phone</small><b>{app.phone || profile?.phone || 'Not provided'}</b></div>
              <div className="profile-value"><small>College / Institution</small><b>{app.college_name || 'Outside campus'}</b></div>
              <div className="profile-value"><small>College ID / PRN</small><b>{app.college_id || 'Not provided'}</b></div>
              <div className="profile-value"><small>Service Areas</small><b>{app.coverage_areas}</b></div>
              <div className="profile-value"><small>Partner Arrangement</small><b>{app.partner_type}</b></div>
              <div className="profile-value"><small>Own Delivery Team</small><b>{app.has_own_delivery}</b></div>
              <div className="profile-value"><small>Uses ECHO Network</small><b>{app.wants_echo_network}</b></div>
              <div className="profile-value"><small>Campus Visits</small><b>{app.can_visit_campus ? 'Yes' : 'No'}</b></div>
              <div className="profile-value"><small>Application Date</small><b>{new Date(app.created_at).toLocaleString('en-IN')}</b></div>
              <div className="profile-value"><small>Operational Status</small><b>{app.operational_status} · {app.is_available ? 'Available' : 'Unavailable'}</b></div>
            </div>
          </section>

          <section className="dashboard-list">
            <div className="admin-section-heading">
              <div>
                <span className="eyebrow">DOCUMENTS</span>
                <h2>Uploaded verification documents</h2>
              </div>
            </div>
            {docUrl ? (
              <a className="button button-small" href={docUrl} target="_blank" rel="noreferrer">
                <FileText size={16} /> View uploaded document <ArrowUpRight size={15} />
              </a>
            ) : (
              <p>No verification document uploaded with this application.</p>
            )}
          </section>

          <section className="dashboard-list">
            <div className="admin-section-heading">
              <div>
                <span className="eyebrow">ADMIN DECISION</span>
                <h2>Review &amp; operational controls</h2>
              </div>
            </div>

            {canReview ? (
              <div className="form-card" style={{ maxWidth: 680 }}>
                <label className="field">
                  <span>Decision reason (required for Reject or Request Changes; optional note for Approval)</span>
                  <textarea
                    rows={3}
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    placeholder="Enter clear decision reason or requested corrections…"
                  />
                </label>
                <div className="handover-controls" style={{ justifyContent: 'flex-start' }}>
                  <button className="button button-small" type="button" disabled={busy} onClick={() => void decide('approved')}>
                    Approve application
                  </button>
                  <button className="subtle-button" type="button" disabled={busy} onClick={() => void decide('changes_requested')}>
                    Request changes
                  </button>
                  <button className="subtle-button" type="button" disabled={busy} onClick={() => void decide('rejected')}>
                    Reject application
                  </button>
                </div>
              </div>
            ) : app.status === 'approved' ? (
              <div className="form-card" style={{ maxWidth: 680 }}>
                <p>This runner application is approved. Current operational status: <b>{app.operational_status}</b>.</p>
                <label className="field">
                  <span>Operational note / suspension reason</span>
                  <textarea
                    rows={2}
                    value={opReason}
                    onChange={e => setOpReason(e.target.value)}
                    placeholder="Required when suspending a runner…"
                  />
                </label>
                <div className="handover-controls" style={{ justifyContent: 'flex-start' }}>
                  {app.operational_status !== 'active' && (
                    <button className="button button-small" type="button" disabled={busy} onClick={() => void setOperational('active')}>
                      Activate runner
                    </button>
                  )}
                  {app.operational_status !== 'suspended' && (
                    <button className="subtle-button" type="button" disabled={busy} onClick={() => void setOperational('suspended')}>
                      Suspend runner
                    </button>
                  )}
                  {app.operational_status !== 'inactive' && (
                    <button className="subtle-button" type="button" disabled={busy} onClick={() => void setOperational('inactive')}>
                      Set inactive
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p>Application is in terminal status <b>{String(app.status).replaceAll('_', ' ')}</b>. No further review transition is allowed.</p>
            )}
            {message && <div className="inline-message" role="status">{message}</div>}
          </section>

          <section className="dashboard-list">
            <div className="admin-section-heading">
              <div>
                <span className="eyebrow">HISTORY</span>
                <h2>Review &amp; operational history</h2>
              </div>
              <span className="pill">{history.length + opEvents.length} EVENTS</span>
            </div>
            {history.length === 0 && opEvents.length === 0 ? (
              <p>No review decisions recorded yet.</p>
            ) : (
              <>
                {history.map(item => (
                  <article className="activity-row" key={item.id}>
                    <div>
                      <b>Review: {item.previous_status.replaceAll('_', ' ')} → {item.new_status.replaceAll('_', ' ')}</b>
                      <small>
                        Admin {item.admin_id ? String(item.admin_id).slice(0, 8) : 'Applicant resubmission'} · {new Date(item.created_at).toLocaleString('en-IN')}
                      </small>
                      {item.reason && <small>Reason: {item.reason}</small>}
                    </div>
                  </article>
                ))}
                {opEvents.map(item => (
                  <article className="activity-row" key={item.id}>
                    <div>
                      <b>Operational: {item.previous_status} → {item.new_status}</b>
                      <small>Admin {String(item.admin_id).slice(0, 8)} · {new Date(item.created_at).toLocaleString('en-IN')}</small>
                      {item.reason && <small>Reason: {item.reason}</small>}
                    </div>
                  </article>
                ))}
              </>
            )}
          </section>
        </>
      )}
      </div>
    </div>
  );
}
