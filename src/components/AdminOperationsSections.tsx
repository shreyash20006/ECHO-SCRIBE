import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatMoneyInr } from '../lib/workflowState';

const PAGE_SIZE = 10;

function Pager({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (next: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  return (
    <div className="admin-pagination">
      <button type="button" className="subtle-button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="subtle-button" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

export function AdminWriterApplicationsPanel({
  applications,
  loading,
  error,
  onRetry,
  onChanged,
  onMessage,
}: {
  applications: any[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onChanged: () => void;
  onMessage: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter(app => {
      const pending = app.status === 'pending_verification' || app.status === 'pending_review';
      if (filter === 'pending' && !pending) return false;
      if (filter === 'approved' && app.status !== 'approved') return false;
      if (filter === 'rejected' && app.status !== 'rejected') return false;
      if (!q) return true;
      return [app.full_name, app.email, app.phone, app.college_name, app.course, app.department]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q));
    });
  }, [applications, filter, search]);

  useEffect(() => { setPage(1); }, [filter, search]);

  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const review = async (id: string, approve: boolean) => {
    if (!supabase) return;
    const reason = (reasons[id] || '').trim();
    if (!approve && !reason) {
      onMessage('Add a reason before rejecting a writer application.');
      return;
    }
    setBusyId(id);
    const { error: rpcError } = await supabase.rpc('admin_review_writer_application', {
      p_application_id: id,
      p_approve: approve,
      p_reason: reason || null,
    });
    setBusyId(null);
    if (rpcError) {
      onMessage(`Writer review failed: ${rpcError.message}`);
      return;
    }
    setReasons(prev => ({ ...prev, [id]: '' }));
    onMessage(`Writer application ${approve ? 'approved' : 'rejected'}.`);
    onChanged();
  };

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">APPLICATIONS / WRITERS</span>
          <h2>Writer applications</h2>
        </div>
        <button className="subtle-button" type="button" onClick={onRetry} disabled={loading}>
          <RefreshCw size={15} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-filter-bar">
        <div className="finance-tabs">
          {([
            ['all', `All (${applications.length})`],
            ['pending', `Pending (${applications.filter(a => ['pending_verification', 'pending_review'].includes(a.status)).length})`],
            ['approved', `Approved (${applications.filter(a => a.status === 'approved').length})`],
            ['rejected', `Rejected (${applications.filter(a => a.status === 'rejected').length})`],
          ] as const).map(([key, label]) => (
            <button type="button" key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search writer applications"
          placeholder="Search writer name, email, course, college"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {error ? (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={onRetry}>Retry</button>
        </div>
      ) : loading && applications.length === 0 ? (
        <p className="finance-empty">Loading writer applications…</p>
      ) : visible.length === 0 ? (
        <p className="finance-empty">No writer applications match this filter.</p>
      ) : (
        visible.map(app => {
          const isPending = app.status === 'pending_verification' || app.status === 'pending_review';
          return (
            <article className="review-row" key={app.id}>
              <div>
                <span className="pill">{String(app.status).replaceAll('_', ' ')}</span>
                <b>{app.full_name}</b>
                <small>{app.email} · {app.phone} · submitted {new Date(app.created_at).toLocaleString('en-IN')}</small>
                <small>{app.college_name || 'Outside campus'} · {app.course} · {app.department} · {app.weekly_page_capacity || 0} pages/week</small>
                {app.review_reason && <small>Review note: {app.review_reason}</small>}
                {isPending && (
                  <label className="field">
                    <span>Decision reason (required for reject)</span>
                    <textarea
                      value={reasons[app.id] || ''}
                      onChange={e => setReasons(prev => ({ ...prev, [app.id]: e.target.value }))}
                    />
                  </label>
                )}
              </div>
              {isPending && (
                <div className="handover-controls">
                  <button type="button" disabled={busyId === app.id} onClick={() => void review(app.id, true)}>Approve</button>
                  <button type="button" disabled={busyId === app.id} onClick={() => void review(app.id, false)}>Reject</button>
                </div>
              )}
            </article>
          );
        })
      )}
      <Pager page={currentPage} total={filtered.length} onPage={setPage} />
    </section>
  );
}

export function AdminStudentsPanel() {
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('admin_list_students', { p_limit: 300, p_offset: 0 });
    setLoading(false);
    if (rpcError) {
      setError(`Students could not be loaded: ${rpcError.message}`);
      return;
    }
    setStudents(data ?? []);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(s =>
      [s.full_name, s.email, s.phone, s.institution_name, s.student_course, s.campus_name, s.city]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q)),
    );
  }, [students, search]);

  useEffect(() => { setPage(1); }, [search]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">PEOPLE / STUDENTS</span>
          <h2>Students</h2>
        </div>
        <button className="subtle-button" type="button" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-filter-bar">
        <span className="pill">{students.length} ACCOUNTS</span>
        <input
          type="search"
          aria-label="Search students"
          placeholder="Search student name, email, phone, course"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {error ? (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      ) : loading && students.length === 0 ? (
        <p className="finance-empty">Loading students…</p>
      ) : visible.length === 0 ? (
        <p className="finance-empty">No student accounts match this query.</p>
      ) : (
        visible.map(student => (
          <article className="activity-row" key={student.user_id}>
            <div>
              <b>{student.full_name || student.email || student.user_id.slice(0, 8)}</b>
              <small>
                {student.email || 'No email'} · {student.phone || 'Phone not added'} · {student.student_course || 'Course not set'}
                {student.student_branch ? ` (${student.student_branch})` : ''}
              </small>
              <small>
                {student.institution_name || student.campus_name || 'Campus not added'} · {Number(student.order_count || 0)} order(s)
                {student.last_order_at ? ` · last order ${new Date(student.last_order_at).toLocaleDateString('en-IN')}` : ''}
              </small>
            </div>
            <span className="pill">{Number(student.order_count || 0)} ORDERS</span>
          </article>
        ))
      )}
      <Pager page={currentPage} total={filtered.length} onPage={setPage} />
    </section>
  );
}

export function AdminTasksOperationsPanel({
  runnerJobs,
  runnerTasks,
  handovers,
  loading,
  error,
  onRetry,
}: {
  runnerJobs: any[];
  runnerTasks: any[];
  handovers: any[];
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const [tab, setTab] = useState<'available' | 'active' | 'completed' | 'handovers' | 'otp'>('available');
  const [otpEvents, setOtpEvents] = useState<any[]>([]);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [page, setPage] = useState(1);

  const loadOtp = useCallback(async () => {
    if (!supabase) return;
    setOtpLoading(true);
    setOtpError('');
    const { data, error: rpcError } = await supabase.rpc('admin_otp_verification_events', { p_limit: 200, p_offset: 0 });
    setOtpLoading(false);
    if (rpcError) {
      setOtpError(`OTP verification events could not be loaded: ${rpcError.message}`);
      return;
    }
    setOtpEvents(data ?? []);
  }, []);

  useEffect(() => { void loadOtp(); }, [loadOtp]);
  useEffect(() => { setPage(1); }, [tab]);

  const availableOffers = useMemo(() => runnerJobs.filter(j => j.status === 'available'), [runnerJobs]);
  const activeTasks = useMemo(() => runnerTasks.filter(t => t.status !== 'completed' && t.status !== 'cancelled'), [runnerTasks]);
  const completedTasks = useMemo(() => runnerTasks.filter(t => t.status === 'completed'), [runnerTasks]);

  const currentList =
    tab === 'available' ? availableOffers
    : tab === 'active' ? activeTasks
    : tab === 'completed' ? completedTasks
    : tab === 'handovers' ? handovers
    : otpEvents;

  const currentPage = Math.min(page, Math.max(1, Math.ceil(currentList.length / PAGE_SIZE)));
  const visible = currentList.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">DISPATCH &amp; HANDOVERS</span>
          <h2>Tasks, QR handovers &amp; OTP events</h2>
        </div>
        <button className="subtle-button" type="button" onClick={() => { onRetry(); void loadOtp(); }} disabled={loading || otpLoading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <nav className="finance-tabs" aria-label="Task and handover views">
        <button type="button" className={tab === 'available' ? 'active' : ''} onClick={() => setTab('available')}>
          Available tasks ({availableOffers.length})
        </button>
        <button type="button" className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>
          Active tasks ({activeTasks.length})
        </button>
        <button type="button" className={tab === 'completed' ? 'active' : ''} onClick={() => setTab('completed')}>
          Completed tasks ({completedTasks.length})
        </button>
        <button type="button" className={tab === 'handovers' ? 'active' : ''} onClick={() => setTab('handovers')}>
          QR handover records ({handovers.length})
        </button>
        <button type="button" className={tab === 'otp' ? 'active' : ''} onClick={() => setTab('otp')}>
          OTP verification events ({otpEvents.length})
        </button>
      </nav>

      {tab === 'otp' ? (
        otpError ? (
          <div className="inline-message" role="alert">
            {otpError} <button className="subtle-button" type="button" onClick={() => void loadOtp()}>Retry</button>
          </div>
        ) : otpLoading && otpEvents.length === 0 ? (
          <p className="finance-empty">Loading OTP verification events…</p>
        ) : visible.length === 0 ? (
          <p className="finance-empty">No OTP verification events recorded yet.</p>
        ) : (
          visible.map((ev: any) => (
            <article className="activity-row" key={ev.id}>
              <div>
                <b>Order {String(ev.order_id).slice(0, 8)} · {String(ev.stage).replaceAll('_', ' ')}</b>
                <small>
                  Created by {String(ev.created_by).slice(0, 8)} · {ev.attempts} attempt(s) · created {new Date(ev.created_at).toLocaleString('en-IN')}
                </small>
                <small>
                  {ev.verified_at ? `Verified ${new Date(ev.verified_at).toLocaleString('en-IN')}` : `Expires ${new Date(ev.expires_at).toLocaleString('en-IN')}`}
                </small>
              </div>
              <span className="pill">{ev.verified_at ? 'VERIFIED' : new Date(ev.expires_at) < new Date() ? 'EXPIRED' : 'ACTIVE'}</span>
            </article>
          ))
        )
      ) : error ? (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={onRetry}>Retry</button>
        </div>
      ) : loading && currentList.length === 0 ? (
        <p className="finance-empty">Loading dispatch records…</p>
      ) : visible.length === 0 ? (
        <p className="finance-empty">No records in this section yet.</p>
      ) : tab === 'available' ? (
        visible.map((job: any) => (
          <article className="activity-row" key={job.id}>
            <div>
              <b>Order {String(job.order_id).slice(0, 8)} · {String(job.job_phase || 'first_pickup').replaceAll('_', ' ')}</b>
              <small>Unclaimed · created {new Date(job.created_at).toLocaleString('en-IN')}</small>
            </div>
            <span className="pill">AVAILABLE</span>
          </article>
        ))
      ) : tab === 'active' || tab === 'completed' ? (
        visible.map((task: any) => (
          <article className="activity-row" key={task.id}>
            <div>
              <b>Order {String(task.order_id).slice(0, 8)} · {String(task.stage).replaceAll('_', ' ')}</b>
              <small>
                Runner {String(task.runner_id).slice(0, 8)} · assigned {new Date(task.assigned_at).toLocaleString('en-IN')}
                {task.completed_at ? ` · completed ${new Date(task.completed_at).toLocaleString('en-IN')}` : ''}
              </small>
            </div>
            <span className="pill">{String(task.status).toUpperCase()}</span>
          </article>
        ))
      ) : (
        visible.map((h: any) => (
          <article className="activity-row" key={h.id}>
            <div>
              <b>Order {String(h.order_id).slice(0, 8)} · {String(h.stage).replaceAll('_', ' ')}</b>
              <small>
                Actor {String(h.actor_id).slice(0, 8)} · method {h.verification_method || 'qr_otp'} · {new Date(h.verified_at || h.created_at).toLocaleString('en-IN')}
              </small>
            </div>
            <span className="pill">VERIFIED</span>
          </article>
        ))
      )}
      <Pager page={currentPage} total={currentList.length} onPage={setPage} />
    </section>
  );
}

export function AdminDisputesAndCancellationsPanel({
  orders,
  cancellations,
  onChanged,
  onMessage,
}: {
  orders: any[];
  cancellations: any[];
  onChanged: () => void;
  onMessage: (msg: string) => void;
}) {
  const [refunds, setRefunds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRefunds = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase
      .from('refunds')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    setLoading(false);
    if (queryError) {
      setError(`Refunds could not be loaded: ${queryError.message}`);
      return;
    }
    setRefunds(data ?? []);
  }, []);

  useEffect(() => { void loadRefunds(); }, [loadRefunds]);

  const disputedOrders = useMemo(() => orders.filter(o => o.status === 'disputed'), [orders]);

  const resolveCancellation = async (reqId: string, approve: boolean) => {
    if (!supabase) return;
    const note = window.prompt(approve ? 'Optional cancellation confirmation note:' : 'Reason for rejecting cancellation request:') || '';
    if (!approve && !note.trim()) return;
    setBusyId(reqId);
    const { error: rpcError } = await supabase.rpc('admin_resolve_cancellation_request', {
      p_request_id: reqId,
      p_approve: approve,
      p_note: note.trim() || null,
    });
    setBusyId(null);
    if (rpcError) {
      onMessage(`Cancellation decision failed: ${rpcError.message}`);
      return;
    }
    onMessage(approve ? 'Order cancellation approved.' : 'Cancellation rejected and order restored to its previous status.');
    onChanged();
  };

  const resolveDispute = async (orderId: string, newStatus: 'completed' | 'cancelled') => {
    if (!supabase) return;
    const note = window.prompt(`Resolution note for marking order ${newStatus}:`) || '';
    setBusyId(orderId);
    const { error: rpcError } = await supabase.rpc('admin_resolve_dispute', {
      p_order_id: orderId,
      p_new_status: newStatus,
      p_note: note.trim() || null,
    });
    setBusyId(null);
    if (rpcError) {
      onMessage(`Dispute resolution failed: ${rpcError.message}`);
      return;
    }
    onMessage(`Dispute resolved as ${newStatus}.`);
    onChanged();
  };

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">RISK / REFUNDS, CANCELLATIONS &amp; DISPUTES</span>
          <h2>Refunds, cancellations &amp; disputes</h2>
        </div>
        <button className="subtle-button" type="button" onClick={() => { void loadRefunds(); onChanged(); }} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error && (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={() => void loadRefunds()}>Retry</button>
        </div>
      )}

      <div className="profile-section">
        <div className="eyebrow">CANCELLATION REQUESTS ({cancellations.length})</div>
        {cancellations.length === 0 ? (
          <p className="finance-empty">No pending cancellation requests.</p>
        ) : (
          cancellations.map(req => (
            <article className="activity-row" key={req.id}>
              <div>
                <b>Order {String(req.order_id).slice(0, 8)} · {req.reason}</b>
                <small>Requested {new Date(req.requested_at).toLocaleString('en-IN')}</small>
              </div>
              <div className="handover-controls">
                <button type="button" className="subtle-button" disabled={busyId === req.id} onClick={() => void resolveCancellation(req.id, true)}>
                  Approve cancellation
                </button>
                <button type="button" className="subtle-button" disabled={busyId === req.id} onClick={() => void resolveCancellation(req.id, false)}>
                  Reject request
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      <div className="profile-section">
        <div className="eyebrow">DISPUTED ORDERS ({disputedOrders.length})</div>
        {disputedOrders.length === 0 ? (
          <p className="finance-empty">No disputed orders.</p>
        ) : (
          disputedOrders.map(order => (
            <article className="activity-row" key={order.id}>
              <div>
                <b>Order {String(order.id).slice(0, 8)} · {order.page_count} pages</b>
                <small>Total {formatMoneyInr(Number(order.total_amount_paise || 0))} · status disputed</small>
              </div>
              <div className="handover-controls">
                <button type="button" className="subtle-button" disabled={busyId === order.id} onClick={() => void resolveDispute(order.id, 'completed')}>
                  Resolve completed
                </button>
                <button type="button" className="subtle-button" disabled={busyId === order.id} onClick={() => void resolveDispute(order.id, 'cancelled')}>
                  Resolve cancelled
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      <div className="profile-section">
        <div className="eyebrow">REFUND RECORDS ({refunds.length})</div>
        {loading && refunds.length === 0 ? (
          <p className="finance-empty">Loading refund records…</p>
        ) : refunds.length === 0 ? (
          <p className="finance-empty">No refund records in the database.</p>
        ) : (
          refunds.map(ref => (
            <article className="activity-row" key={ref.id}>
              <div>
                <b>Order {String(ref.order_id).slice(0, 8)} · {formatMoneyInr(ref.amount_paise)} · {ref.status}</b>
                <small>{ref.reason} · provider {ref.cashfree_refund_id || ref.razorpay_refund_id || 'pending'} · {new Date(ref.created_at).toLocaleString('en-IN')}</small>
              </div>
              <span className="pill">{String(ref.status).toUpperCase()}</span>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

export function AdminAuditLogsPanel() {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('admin_system_audit_logs', { p_limit: 300 });
    setLoading(false);
    if (rpcError) {
      setError(`Audit logs could not be loaded: ${rpcError.message}`);
      return;
    }
    setLogs(data ?? []);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(
    () => (sourceFilter === 'all' ? logs : logs.filter(item => item.source === sourceFilter)),
    [logs, sourceFilter],
  );
  useEffect(() => { setPage(1); }, [sourceFilter]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">SECURITY &amp; GOVERNANCE / AUDIT LOGS</span>
          <h2>Platform audit logs</h2>
        </div>
        <button className="subtle-button" type="button" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="finance-tabs">
        {['all', 'runner_review', 'runner_operational', 'financial_audit', 'payout_audit', 'system_audit'].map(src => (
          <button type="button" key={src} className={sourceFilter === src ? 'active' : ''} onClick={() => setSourceFilter(src)}>
            {src.replaceAll('_', ' ')}
          </button>
        ))}
      </div>

      {error ? (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      ) : loading && logs.length === 0 ? (
        <p className="finance-empty">Loading audit logs…</p>
      ) : visible.length === 0 ? (
        <p className="finance-empty">No audit log events recorded yet.</p>
      ) : (
        visible.map((log, idx) => (
          <article className="activity-row" key={`${log.source}-${log.record_id}-${idx}`}>
            <div>
              <b>{log.action} · {log.entity_type} {String(log.entity_id || '').slice(0, 12)}</b>
              <small>
                Source: {log.source} · Actor {log.actor_id ? String(log.actor_id).slice(0, 8) : 'system'} · {new Date(log.created_at).toLocaleString('en-IN')}
              </small>
              {log.details && Object.keys(log.details).length > 0 && (
                <small>
                  {Object.entries(log.details)
                    .map(([k, v]) => `${k}: ${String(v)}`)
                    .join(' · ')}
                </small>
              )}
            </div>
          </article>
        ))
      )}
      <Pager page={currentPage} total={filtered.length} onPage={setPage} />
    </section>
  );
}

export function AdminSubAdminRoleManagementPanel({
  onMessage,
}: {
  onMessage: (msg: string) => void;
}) {
  const [profiles, setProfiles] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<Record<string, string>>({});

  const loadProfiles = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, role, created_at')
      .order('created_at', { ascending: false })
      .limit(500);

    setLoading(false);
    if (err) {
      setError(`Unable to load user profiles: ${err.message}`);
      return;
    }
    setProfiles(data ?? []);
  }, []);

  useEffect(() => { void loadProfiles(); }, [loadProfiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(p =>
      [p.full_name, p.email, p.phone, p.role]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q))
    );
  }, [profiles, search]);

  const handleRoleChange = async (userId: string) => {
    if (!supabase) return;
    const newRole = selectedRole[userId] || 'subadmin';
    setBusyId(userId);
    const { error: err } = await supabase.rpc('assign_user_role', {
      p_target_user_id: userId,
      p_role: newRole,
    });
    setBusyId(null);
    if (err) {
      onMessage(`Role assignment failed: ${err.message}`);
    } else {
      onMessage(`User assigned new role "${newRole.toUpperCase()}".`);
      void loadProfiles();
    }
  };

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">ADMINISTRATION &amp; SECURITY</span>
          <h2>Sub-Admin &amp; Role Management</h2>
        </div>
        <button className="subtle-button" type="button" onClick={() => void loadProfiles()} disabled={loading}>
          <RefreshCw size={15} /> Refresh Roster
        </button>
      </div>

      <div style={{ margin: '14px 0 20px', display: 'flex', gap: '12px' }}>
        <input
          type="text"
          className="input-field"
          placeholder="Search user by name, email, or role..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: '400px' }}
        />
      </div>

      {error ? (
        <div className="inline-message" role="alert">{error}</div>
      ) : loading && profiles.length === 0 ? (
        <p className="finance-empty">Loading user profiles...</p>
      ) : filtered.length === 0 ? (
        <p className="finance-empty">No matching users found.</p>
      ) : (
        filtered.map(user => (
          <article className="activity-row" key={user.id} style={{ flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
            <div style={{ flex: '1 1 260px' }}>
              <b>{user.full_name || 'Echo User'}</b>
              <small>{user.email || 'No email registered'} &middot; Role: <strong style={{ color: '#B6F20D' }}>{String(user.role || 'student').toUpperCase()}</strong></small>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <select
                className="input-field"
                value={selectedRole[user.id] || user.role || 'subadmin'}
                onChange={(e) => setSelectedRole(r => ({ ...r, [user.id]: e.target.value }))}
                style={{ padding: '6px 10px', fontSize: '12px', height: '38px' }}
              >
                <option value="subadmin">Sub-Admin</option>
                <option value="admin">Super Admin</option>
                <option value="writer_lead">Writer Lead</option>
                <option value="dispatch_manager">Dispatch Manager</option>
                <option value="writer">Manual Writer</option>
                <option value="runner">ECHO Runner</option>
                <option value="student">Student / Customer</option>
              </select>
              <button
                type="button"
                className="button button-small"
                disabled={busyId === user.id}
                onClick={() => void handleRoleChange(user.id)}
              >
                {busyId === user.id ? 'Updating...' : 'Assign Role'}
              </button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}
