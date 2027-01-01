import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, Bell, BookOpen, Camera, Check, Clock3, Download, Eye, LogOut, ReceiptText, RefreshCw, ShieldCheck, Truck, UserRound } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import {
  ECHO_AVATAR_PRESETS,
  getEchoAvatarDataUrl,
  isEchoAvatarRef,
  makeEchoAvatarRef,
} from '../lib/echoAvatars';
import { createRealtimeTopic, startCoalescedWorkspaceSync } from '../lib/workspaceSync';
import '../workflows.css';
import '../admin-console.css';
import '../runner-console.css';
import '../writer-console.css';
import { isNativeApp } from '../lib/nativeBridge';
import { mapHandoverErrorMessage } from '../lib/handoverQr';
import { handoverStageToEmailEvent, triggerOrderLifecycleEmail, writerStatusToEmailEvent } from '../lib/orderEmails';
import { RunnerConsoleShell, type RunnerConsoleTab } from '../components/RunnerConsoleShell';
import { WriterConsoleShell, type WriterConsoleTab } from '../components/WriterConsoleShell';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { UserAvatar } from '../components/UserAvatar';
import { EchoOrderTrackingView } from '../components/EchoOrderTrackingView';
import { PayoutPanel } from '../components/PayoutPanel';
import { AdminPayoutManagement } from '../components/AdminPayoutManagement';
import { signOut } from '../components/SiteLayout';
import { CashfreeCheckout } from '../components/CashfreeCheckout';
import { AdminCodControls } from '../components/AdminCodControls';
import { CashfreeAdminStatus } from '../components/CashfreeAdminStatus';
import { AdminFinanceControlRoom } from '../components/AdminFinanceControlRoom';
import { AdminRunnerApplicationsPanel } from '../components/AdminRunnerApplications';
import { OrderReferenceFilesList } from '../components/StudentReferenceUploader';
import {
  AdminAuditLogsPanel,
  AdminDisputesAndCancellationsPanel,
  AdminSubAdminRoleManagementPanel,
  AdminTasksOperationsPanel,
  AdminWriterApplicationsPanel,
} from '../components/AdminOperationsSections';
import { AdminMentorshipManagement } from '../components/AdminMentorshipManagement';
import { AdminLibraryManagement } from '../components/AdminLibraryManagement';
import { AdminBroadcastCentre } from '../components/AdminBroadcastCentre';
import { AdminGrowthOpsPanel } from '../components/AdminGrowthOpsPanel';
import { AdminPhase3Panel } from '../components/AdminPhase3Panel';
import { AdminOrganisationsPanel } from '../components/AdminOrganisationsPanel';
import { AdminAutoQuotePanel } from '../components/AdminAutoQuotePanel';
import { AdminAgentConsole } from '../components/AdminAgentConsole';
import {
  AdminUserDirectoryPanel,
  AdminUserHistoryDrawer,
  type AdminDirectoryUser,
} from '../components/AdminUserDirectoryPanel';
import { AdminOrderDetailPanel, orderStatusBadgeClass } from '../components/AdminOrderDetailPanel';
import { AdminCataloguePage } from './Pages';
import { OrderTimeline, StatusBadge, SurfaceCard } from '../components/ui/AppStitchUIComponents';
import { AdminDesignControlPanel } from '../components/AdminDesignControlPanel';
import { pickProfilePhotoFromNativeAndroid } from '../lib/profilePhotoPicker';
import { requestManualAndroidUpdateCheck } from '../lib/appUpdate';
import {
  AdminConsoleShell,
  MetricCardsRow,
  OrderPipelinePanel,
  RevenueTrendChart,
  SystemHealthPanel,
  FutureServicesPanel,
  type AdminAnalyticsData,
  type AdminConsoleSection,
} from '../components/AdminControlCentreLayout';
import {
  formatMoneyInr,
  formatOrderLifecycleLabel,
  isRunnerActiveOperational,
  isRunnerPendingStatus,
  pickPreferredRunnerApplication,
  validateRunnerApplicationInput,
} from '../lib/workflowState';

type AppKind = 'writer' | 'delivery-partner';
const stages = ['customer_to_runner', 'runner_to_writer', 'writer_to_runner', 'runner_to_customer'];
const stageLabels: Record<string, string> = {
  customer_to_runner: 'Customer → Runner',
  runner_to_writer: 'Runner → Writer',
  writer_to_runner: 'Writer → Runner',
  runner_to_customer: 'Runner → Customer',
};

const latestApplicationsByUser = (rows: any[]) => {
  const latest = new Map<string, any>();
  rows.forEach(row => {
    if (!latest.has(row.user_id)) latest.set(row.user_id, row);
  });
  return [...latest.values()];
};

function TeamMemberCard({
  person,
  kind,
  onOperationalStatusChange,
}: {
  person: any;
  kind: 'writer' | 'runner';
  onOperationalStatusChange?: (userId: string, status: 'active' | 'suspended') => void;
}) {
  const fields =
    kind === 'writer'
      ? [
          ['Email', person.email],
          ['Phone', person.phone],
          ['College', person.college_name],
          ['Course', person.course],
          ['Year / semester', [person.current_year, person.semester].filter(Boolean).join(' · ')],
          ['Department', person.department],
          ['Languages', person.languages],
        ]
      : [
          ['Email', person.email],
          ['Phone', person.phone],
          ['College', person.college_name],
          ['Coverage area', person.coverage_areas],
          ['Partner type', person.partner_type],
          ['Operational status', person.operational_status],
          ['Availability', person.is_available ? 'Available' : 'Unavailable'],
        ];

  return (
    <article className="team-member-card">
      <div className="team-member-top">
        <div className="team-member-identity">
          <span className="team-role-tag">{kind === 'writer' ? 'WRITER' : 'DELIVERY PARTNER'}</span>
          <h3>{person.full_name || `${kind === 'writer' ? 'Writer' : 'Runner'} ${person.user_id.slice(0, 8)}`}</h3>
        </div>
        <span className="team-active-tag">
          <i /> Approved
        </span>
      </div>
      <div className="team-detail-grid">
        {fields
          .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '')
          .map(([label, value]: any) => (
            <div className="team-detail" key={label}>
              <small>{label}</small>
              {label === 'Email' ? (
                <a href={`mailto:${String(value).trim()}`}>{value}</a>
              ) : label === 'Phone' ? (
                <a href={`tel:${String(value).replace(/[^+\d]/g, '')}`}>{value}</a>
              ) : (
                <b>{String(value)}</b>
              )}
            </div>
          ))}
      </div>
      {kind === 'runner' && onOperationalStatusChange && (
        <div className="handover-controls">
          <button
            className="subtle-button"
            type="button"
            onClick={() => onOperationalStatusChange(person.user_id, person.operational_status === 'suspended' ? 'active' : 'suspended')}
          >
            {person.operational_status === 'suspended' ? 'Reactivate runner' : 'Suspend runner'}
          </button>
        </div>
      )}
    </article>
  );
}

function escapeReceiptText(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}

function openPaymentReceipt(payment: any, customer: any, order: any = {}) {
  const popup = window.open('', '_blank');
  if (!popup) {
    window.alert('Allow pop-ups to view and print the receipt.');
    return;
  }
  const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: payment.currency || 'INR' }).format(Number(payment.amount_paise || 0) / 100);
  const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: payment.currency || 'INR' }).format((paise || 0) / 100);
  const pageCount = Number(order?.page_count) || 0;
  const orderTotalPaise = Number(order?.total_amount_paise ?? Math.round(Number(order?.final_quote || 0) * 100));
  const paidToDatePaise = Number(order?.paid_amount_paise ?? Number(payment.amount_paise || 0));
  const balancePaise = Math.max(Number(order?.balance_paise ?? orderTotalPaise - paidToDatePaise), 0);
  const date = new Date(payment.captured_at || payment.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const payer = escapeReceiptText(customer?.full_name || `Customer ${String(payment.customer_id || '').slice(0, 8)}`);
  const phone = escapeReceiptText(customer?.phone || 'Not provided');
  const email = escapeReceiptText(customer?.email || '');
  const receipt = escapeReceiptText(payment.receipt || String(payment.id || '').slice(0, 8).toUpperCase());
  const paymentId = escapeReceiptText(payment.cf_payment_id || payment.razorpay_payment_id || '');
  const method = escapeReceiptText(payment.payment_method || (payment.cf_payment_id ? 'Cashfree' : 'Online Payment'));
  const kind = escapeReceiptText(String(payment.payment_type || 'payment').replaceAll('_', ' '));
  popup.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ECHO SCRIBE payment receipt</title><style>*{box-sizing:border-box}body{margin:0;padding:32px;background:#f5f5ef;color:#0a0a0a;font:15px/1.5 Arial,sans-serif}.receipt{max-width:720px;margin:auto;padding:36px;border:2px solid #0a0a0a;background:white;box-shadow:8px 8px 0 #b6f20d}.head{display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:2px solid #0a0a0a;padding-bottom:22px}.head img{width:112px;height:112px;object-fit:contain}.brand{font-weight:900;font-size:28px;letter-spacing:.03em}.tag{font-size:12px;letter-spacing:.15em;font-weight:700}.title{font-size:26px;margin:24px 0 4px}.muted{color:#666}.amount{font-size:34px;font-weight:900;margin:22px 0}.rows{border-top:1px solid #ddd}.row{display:flex;justify-content:space-between;gap:18px;padding:12px 0;border-bottom:1px solid #ddd}.row span:first-child{color:#666}.row strong{text-align:right;overflow-wrap:anywhere}.foot{margin-top:26px;padding-top:18px;border-top:1px solid #ddd;font-size:13px;color:#555}.actions{max-width:720px;margin:18px auto;display:flex;justify-content:flex-end}.actions button{padding:14px 20px;border:2px solid #0a0a0a;background:#b6f20d;font-weight:800;cursor:pointer}@media print{body{padding:0;background:#fff}.receipt{box-shadow:none;border:1px solid #000}.actions{display:none}}@media(max-width:520px){body{padding:14px}.receipt{padding:22px}.head img{width:80px;height:80px}.brand{font-size:21px}.row{font-size:14px}}</style></head><body><main class="receipt"><header class="head"><div><div class="tag">ECHO SCRIBE · PAYMENT CONFIRMED</div><div class="brand">Payment receipt</div></div><img src="${window.location.origin}/brand/echo-scribe-logo.png" alt="ECHO SCRIBE logo"></header><h1 class="title">Thank you for your payment</h1><div class="muted">This receipt confirms a successful payment recorded by ECHO SCRIBE.</div><div class="amount">${escapeReceiptText(amount)}</div><section class="rows"><div class="row"><span>Paid by</span><strong>${payer}</strong></div>${email ? `<div class="row"><span>Email</span><strong>${email}</strong></div>` : ''}<div class="row"><span>Phone</span><strong>${phone}</strong></div><div class="row"><span>Order</span><strong>${escapeReceiptText(String(payment.order_id || '').slice(0, 8).toUpperCase())}</strong></div>${pageCount > 0 ? `<div class="row"><span>Book / manual pages</span><strong>${pageCount} pages</strong></div>` : ''}${pageCount > 0 && orderTotalPaise > 0 ? `<div class="row"><span>Average per page</span><strong>${escapeReceiptText(money(Math.round(orderTotalPaise / pageCount)))}</strong></div>` : ''}${orderTotalPaise > 0 ? `<div class="row"><span>Full order total</span><strong>${escapeReceiptText(money(orderTotalPaise))}</strong></div>` : ''}<div class="row"><span>This payment</span><strong>${escapeReceiptText(amount)}</strong></div>${paidToDatePaise > 0 ? `<div class="row"><span>Total paid to date</span><strong>${escapeReceiptText(money(paidToDatePaise))}</strong></div>` : ''}${orderTotalPaise > 0 ? `<div class="row"><span>Remaining balance</span><strong>${escapeReceiptText(money(balancePaise))}</strong></div>` : ''}<div class="row"><span>Payment type</span><strong>${kind}</strong></div><div class="row"><span>Payment method</span><strong>${method}</strong></div><div class="row"><span>Payment date</span><strong>${escapeReceiptText(date)}</strong></div><div class="row"><span>Receipt number</span><strong>${receipt}</strong></div>${paymentId ? `<div class="row"><span>Payment gateway reference</span><strong>${paymentId}</strong></div>` : ''}<div className="row"><span>Status</span><strong>CAPTURED</strong></div></section><footer class="foot">ECHO SCRIBE · Student-powered campus services<br>Generated electronically from the verified payment record.</footer></main><div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div></body></html>`,
  );
  popup.document.close();
}

export function ApplicationPage() {
  const { kind: rawKind } = useParams();
  const kind: AppKind = rawKind === 'delivery-partner' ? 'delivery-partner' : 'writer';
  return <ApplicationForm kind={kind} />;
}

export function ApplicationConfirmationPage() {
  const { applicationId = '' } = useParams();
  const { user, refreshRoles } = useAuth();
  const [application, setApplication] = useState<any>(null);
  const [latestDecision, setLatestDecision] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!supabase || !user || !applicationId) return;
    setError('');
    const [app, decision] = await Promise.all([
      supabase
        .from('delivery_partner_applications')
        .select('id,status,created_at,updated_at,reviewed_at,operational_status')
        .eq('id', applicationId)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('application_review_events')
        .select('previous_status,new_status,reason,created_at')
        .eq('application_id', applicationId)
        .order('created_at', { ascending: false })
        .limit(1),
    ]);
    setLoading(false);
    if (app.error) {
      setError(`Application status could not be loaded: ${app.error.message}`);
      return;
    }
    if (!app.data) {
      setError('This application was not found for your account.');
      return;
    }
    setApplication(app.data);
    if (app.data.status === 'approved') void refreshRoles();
    if (decision.error) {
      setError(`Review update could not be loaded: ${decision.error.message}`);
    } else {
      setLatestDecision(decision.data?.[0] ?? null);
    }
  }, [applicationId, user?.id, refreshRoles]);

  useEffect(() => {
    void load();
    if (!supabase || !user || !applicationId) return;
    const client = supabase;
    const channel = client
      .channel(createRealtimeTopic(`runner-app-confirm-${applicationId}`))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'delivery_partner_applications', filter: `id=eq.${applicationId}` }, () => void load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'application_review_events', filter: `application_id=eq.${applicationId}` }, () => void load())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [load, user?.id, applicationId]);

  const pending = isRunnerPendingStatus(application?.status);
  const approved = application?.status === 'approved';
  const rejected = application?.status === 'rejected';
  const changesRequested = application?.status === 'changes_requested';

  return (
    <section className="section-wrap page-frame application-confirmation">
      <div className="eyebrow">ECHO RUNNER / APPLICATION</div>
      <h1>
        {pending ? (
          <>Application<br /><span>under review.</span></>
        ) : approved ? (
          <>You’re<br /><span>approved.</span></>
        ) : rejected ? (
          <>Application<br /><span>decision.</span></>
        ) : (
          <>Changes<br /><span>requested.</span></>
        )}
      </h1>

      {error ? (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      ) : loading && !application ? (
        <p className="page-intro">Loading your application…</p>
      ) : application && (
        <>
          {pending && (
            <div className="confirmation-banner">
              <p><strong>Application submitted successfully!</strong></p>
              <p>Thank you for applying to ECHO SCRIBE.</p>
              <p>Your application is now under Admin review. We will notify you once a decision is made.</p>
              <p>You cannot accept orders until your application is approved.</p>
            </div>
          )}
          {approved && (
            <div className="confirmation-banner confirmation-approved">
              <p><strong>Congratulations! Your ECHO SCRIBE Runner application has been approved.</strong></p>
              <p>Your account is now active. You can complete your profile, set your availability and start accepting eligible tasks.</p>
            </div>
          )}
          {changesRequested && (
            <p className="page-intro">Admin has requested changes to your application. Review the note below and update the requested information.</p>
          )}
          {rejected && (
            <p className="page-intro">Your Runner application was not approved. Review the decision details below or contact ECHO support.</p>
          )}

          <div className="dashboard-list">
            <p><b>Application reference ID:</b> <code>{application.id}</code></p>
            <p><b>Submission date and time:</b> {new Date(application.updated_at || application.created_at).toLocaleString('en-IN')}</p>
            <p><b>Current status:</b> {pending ? 'Under Review' : String(application.status).replaceAll('_', ' ')}</p>
            <p>
              <b>Expected next step:</b>{' '}
              {pending
                ? 'Admin reviews your application and notifies you once a decision is made. Order and task acceptance stays locked until approval.'
                : approved
                  ? 'Open your Runner dashboard, verify your availability, and start accepting eligible tasks.'
                  : changesRequested
                    ? 'Update the requested fields and resubmit for Admin review.'
                    : 'Contact ECHO campus support if you believe this decision needs review.'}
            </p>
            {latestDecision?.reason && <p><b>Admin note / reason:</b> {latestDecision.reason}</p>}
          </div>

          <div className="choice-row">
            {approved && (
              <Link className="button" to="/app/runner">
                Open Runner dashboard <ArrowUpRight />
              </Link>
            )}
            {changesRequested && (
              <Link className="button" to={`/join/delivery-partner?edit=${application.id}`}>
                Update requested information <ArrowUpRight />
              </Link>
            )}
            {rejected && (
              <Link className="subtle-button" to="/how-it-works">
                Support &amp; guidelines <ArrowUpRight />
              </Link>
            )}
          </div>
        </>
      )}

      <div className="choice-row" style={{ marginTop: 18 }}>
        <Link className="button" to="/app">Return to dashboard <ArrowUpRight /></Link>
        <Link className="subtle-button" to="/">Home</Link>
      </div>
    </section>
  );
}

function ApplicationForm({ kind }: { kind: AppKind }) {
  const { user } = useAuth();
  const writer = kind === 'writer';
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('edit') || '';
  const [form, setForm] = useState<any>({});
  const [sample, setSample] = useState<File | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [runnerDoc, setRunnerDoc] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failedError, setFailedError] = useState('');
  const [existing, setExisting] = useState<any>(null);
  const nav = useNavigate();

  useEffect(() => {
    let live = true;
    if (!user || !supabase || writer) return;
    let query = supabase.from('delivery_partner_applications').select('*').eq('user_id', user.id);
    if (editId) query = query.eq('id', editId);
    else query = query.order('created_at', { ascending: false }).limit(20);
    query.then(({ data }) => {
      const selected = editId ? (data?.[0] || null) : pickPreferredRunnerApplication(data);
      if (!live || !selected) return;
      setExisting(selected);
      if (editId && selected.status === 'changes_requested') {
        setForm({
          name: selected.full_name,
          phone: selected.phone,
          college: selected.college_name,
          college_id: selected.college_id,
          own: selected.has_own_delivery === 'Yes' ? 'yes' : 'no',
          echo: selected.wants_echo_network === 'Yes' ? 'yes' : 'no',
          partner: selected.partner_type,
          areas: selected.coverage_areas,
          campus: selected.can_visit_campus ? 'yes' : 'no',
        });
      }
    });
    return () => { live = false; };
  }, [user?.id, writer, editId]);

  const set = (key: string, value: any) => setForm((f: any) => ({ ...f, [key]: value }));

  const submitForm = async () => {
    if (!user || !supabase) return;
    setNotice('');
    setFailedError('');

    if (!writer) {
      const validationError = validateRunnerApplicationInput({
        name: form.name || user.user_metadata?.full_name || '',
        phone: form.phone,
        college: form.college,
        college_id: form.college_id,
        own: form.own,
        echo: form.echo,
        partner: form.partner,
        areas: form.areas,
        campus: form.campus,
      });
      if (validationError) {
        setFailedError(validationError);
        return;
      }
    }

    setBusy(true);
    let path: string | null = null;
    let photoPath: string | null = null;
    let runnerDocPath: string | null = null;

    if (writer && sample) {
      path = `${user.id}/${crypto.randomUUID()}-${sample.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const up = await supabase.storage.from('writer-samples').upload(path, sample, { upsert: false });
      if (up.error) {
        setBusy(false);
        setFailedError(`Sample upload failed: ${up.error.message}`);
        return;
      }
    }

    if (writer && photo) {
      photoPath = `${user.id}/${crypto.randomUUID()}-${photo.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const up = await supabase.storage.from('profile-photos').upload(photoPath, photo, { upsert: false });
      if (up.error) {
        if (path) await supabase.storage.from('writer-samples').remove([path]);
        setBusy(false);
        setFailedError(`Profile photo upload failed: ${up.error.message}`);
        return;
      }
      const saved = await supabase.from('profiles').update({ avatar_path: photoPath }).eq('id', user.id);
      if (saved.error) {
        if (path) await supabase.storage.from('writer-samples').remove([path]);
        await supabase.storage.from('profile-photos').remove([photoPath]);
        setBusy(false);
        setFailedError(`Profile photo could not be saved: ${saved.error.message}`);
        return;
      }
    }

    if (!writer && runnerDoc) {
      runnerDocPath = `${user.id}/${crypto.randomUUID()}-${runnerDoc.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const up = await supabase.storage.from('runner-documents').upload(runnerDocPath, runnerDoc, { upsert: false });
      if (up.error) {
        setBusy(false);
        setFailedError(`Verification document upload failed: ${up.error.message}. Your entered details are preserved.`);
        return;
      }
    }

    const common = {
      user_id: user.id,
      email: user.email,
      full_name: String(form.name || user.user_metadata?.full_name || '').trim(),
      phone: String(form.phone || '').trim(),
      college_name: String(form.college || '').trim(),
      college_id: String(form.college_id || '').trim() || null,
      can_visit_campus: form.campus === 'yes',
    };

    if (!writer && existing?.status === 'changes_requested' && editId === existing.id) {
      const { data, error } = await supabase.rpc('runner_resubmit_application', {
        p_application_id: existing.id,
        p_full_name: common.full_name,
        p_phone: common.phone,
        p_college_name: common.college_name,
        p_college_id: common.college_id || '',
        p_has_own_delivery: form.own === 'yes' ? 'Yes' : 'No',
        p_wants_echo_network: form.echo === 'yes' ? 'Yes' : 'No',
        p_partner_type: String(form.partner || ''),
        p_coverage_areas: String(form.areas || '').trim(),
        p_can_visit_campus: form.campus === 'yes',
        p_document_path: runnerDocPath,
      });
      setBusy(false);
      if (error || !data) {
        if (runnerDocPath) await supabase.storage.from('runner-documents').remove([runnerDocPath]);
        setFailedError(`We could not resubmit your application: ${error?.message || 'Database confirmation missing'}. Your entries are preserved.`);
        return;
      }
      setForm({});
      setRunnerDoc(null);
      nav(`/app/application/${data}`, { replace: true });
      return;
    }

    const payload = writer
      ? {
          ...common,
          course: String(form.course || '').trim(),
          current_year: String(form.year || '').trim(),
          semester: String(form.semester || '').trim(),
          department: String(form.department || '').trim(),
          course_names: String(form.course || '').split(',').map((x: string) => x.trim()).filter(Boolean),
          subject_names: String(form.subjects || '').split(',').map((x: string) => x.trim()).filter(Boolean),
          weekly_page_capacity: Number(form.pages),
          languages: String(form.languages || '').trim(),
          writing_experience: String(form.experience || '').trim(),
          availability: String(form.availability || '').trim(),
          sample_object_path: path,
          status: 'pending_verification',
        }
      : {
          ...common,
          has_own_delivery: form.own === 'yes' ? 'Yes' : 'No',
          wants_echo_network: form.echo === 'yes' ? 'Yes' : 'No',
          partner_type: form.partner,
          coverage_areas: String(form.areas || '').trim(),
          document_path: runnerDocPath,
          status: 'pending_review',
          operational_status: 'pending',
          is_available: false,
        };

    const { data, error } = await supabase
      .from(writer ? 'writer_applications' : 'delivery_partner_applications')
      .insert(payload as any)
      .select('id,status,created_at')
      .single();

    setBusy(false);

    if (error || !data?.id) {
      if (path) await supabase.storage.from('writer-samples').remove([path]);
      if (photoPath) await supabase.storage.from('profile-photos').remove([photoPath]);
      if (runnerDocPath) await supabase.storage.from('runner-documents').remove([runnerDocPath]);
      setFailedError(`We could not submit your application: ${error?.message || 'No database confirmation received'}. Your entries are preserved.`);
      return;
    }

    setForm({});
    setSample(null);
    setPhoto(null);
    setRunnerDoc(null);

    if (!writer) {
      nav(`/app/application/${data.id}`, { replace: true });
      return;
    }
    setNotice('Application submitted. Status: pending verification. Our team aims to review it within 24 hours.');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitForm();
  };

  if (!user) {
    return (
      <section className="section-wrap page-frame">
        <div className="eyebrow">ECHO NETWORK / SIGN IN REQUIRED</div>
        <h1>Start your<br /><span>application.</span></h1>
        <p className="page-intro">Sign in first so your application is tied to your account.</p>
        <Link className="button" to="/login">Sign in <ArrowUpRight /></Link>
      </section>
    );
  }

  if (existing && !writer && !(existing.status === 'changes_requested' && editId === existing.id)) {
    return (
      <section className="section-wrap page-frame">
        <div className="eyebrow">ECHO RUNNER / APPLICATION</div>
        <h1>Application<br /><span>already on file.</span></h1>
        <p className="page-intro">
          A submission already exists for this account. Reference <code>{existing.id}</code> · {String(existing.status).replaceAll('_', ' ')}.
        </p>
        <div className="choice-row">
          {existing.status === 'changes_requested' && (
            <Link className="button" to={`/join/delivery-partner?edit=${existing.id}`}>
              Update requested information <ArrowUpRight />
            </Link>
          )}
          <Link className="button" to={`/app/application/${existing.id}`}>
            View application status <ArrowUpRight />
          </Link>
          <Link className="subtle-button" to="/app/runner">
            Runner workspace
          </Link>
        </div>
      </section>
    );
  }

  const field = (label: string, name: string, required = false, type = 'text', hint?: string) => (
    <label className="field" key={name}>
      <span>{label}{required ? ' *' : ''}</span>
      <input
        type={type}
        min={name === 'pages' ? 1 : undefined}
        required={required}
        value={form[name] || ''}
        onChange={e => set(name, e.target.value)}
      />
      {hint && <small>{hint}</small>}
    </label>
  );

  return (
    <div className="section-wrap apply-layout">
      <div className="apply-intro">
        <div className="eyebrow">JOIN THE NETWORK / {writer ? 'WRITERS' : 'DELIVERY'}</div>
        <h1>
          {writer ? <>Make your<br />skills <span>count.</span></> : <>Keep campus<br /><span>moving.</span></>}
        </h1>
        <p>
          {writer
            ? 'Apply from our campus, another college, or outside campus. Approved writers can receive work when opportunities match.'
            : 'Join as an ECHO-appointed or independent delivery partner. Activation follows admin review.'}
        </p>
        <div className="application-promise">
          <Clock3 />
          <div>
            <b>Reviewed by a real person</b>
            <span>Your application will be reviewed within 24 hours. Approval is required before you can receive work.</span>
          </div>
        </div>
      </div>

      <form className="form-card profile-application-form" onSubmit={submit}>
        <div className="form-heading">
          <div>
            <span>APPLICATION FORM / 01</span>
            <h2>Your details</h2>
          </div>
          <span className="pill">{user.email}</span>
        </div>

        <div className="form-grid">
          {field('Full name', 'name', true)}
          <label className="field">
            <span>Account email</span>
            <div className="read-only">{user.email}</div>
          </label>
          {field('Phone number', 'phone', true, 'tel')}
          {field('College / institution', 'college', true)}
          {field('College ID / PRN / enrollment number', 'college_id')}

          {writer ? (
            <>
              {field('Course(s)', 'course', true, 'text', 'Comma-separate each course (e.g. B.Tech, B.Pharm).')}
              {field('Current year', 'year', true)}
              {field('Semester', 'semester', true)}
              {field('Branch / department', 'department', true)}
              {field('Subjects you can handle', 'subjects', true, 'text', 'Use commas between subjects.')}
              {field('Languages', 'languages', true)}
              {field('Writing experience', 'experience')}
              {field('Approximate pages per week', 'pages', true, 'number')}
              <label className="field">
                <span>Availability *</span>
                <select required value={form.availability || ''} onChange={e => set('availability', e.target.value)}>
                  <option value="">Choose availability</option>
                  <option value="available">Available</option>
                  <option value="limited">Limited</option>
                  <option value="unavailable">Unavailable</option>
                </select>
              </label>
              <label className="field">
                <span>Profile photo (optional)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setPhoto(e.target.files?.[0] || null)} />
                <small>Private upload, maximum 5 MB.</small>
              </label>
              <label className="field">
                <span>Handwriting sample (optional)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setSample(e.target.files?.[0] || null)} />
                <small>Private upload, maximum 10 MB.</small>
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span>Do you have your own delivery person/team? *</span>
                <select required value={form.own || ''} onChange={e => set('own', e.target.value)}>
                  <option value="">Choose</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label className="field">
                <span>Would you like to use ECHO’s delivery network? *</span>
                <select required value={form.echo || ''} onChange={e => set('echo', e.target.value)}>
                  <option value="">Choose</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label className="field">
                <span>Partner arrangement *</span>
                <select required value={form.partner || ''} onChange={e => set('partner', e.target.value)}>
                  <option value="">Choose</option>
                  <option value="Independent">Independent</option>
                  <option value="ECHO-appointed">ECHO-appointed</option>
                </select>
              </label>
              {field('Areas you can cover', 'areas', true)}
              <label className="field full-span">
                <span>College ID / verification document (optional)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setRunnerDoc(e.target.files?.[0] || null)} />
                <small>Private upload (JPEG, PNG, WebP, PDF, max 10 MB) for Admin review.</small>
              </label>
            </>
          )}

          <label className="field full-span">
            <span>Can you visit our campus when required? *</span>
            <select required value={form.campus || ''} onChange={e => set('campus', e.target.value)}>
              <option value="">Choose</option>
              <option value="yes">Yes, I can visit campus</option>
              <option value="no">No, I cannot visit campus regularly</option>
            </select>
            <small>Campus visits may be needed for physical manual handovers.</small>
          </label>
        </div>

        {!writer && (
          <p className="fine-print">
            Using ECHO’s delivery network may involve delivery charges or platform fees. Independent delivery arrangements may involve platform charges or commissions. Admin sets applicable fees; no amount is assumed here.
          </p>
        )}

        <button className="button" type="submit" disabled={busy}>
          {busy ? 'Submitting…' : 'Submit for review'} <ArrowUpRight />
        </button>

        {failedError && (
          <div className="inline-message" role="alert">
            {failedError}{' '}
            <button className="subtle-button" type="button" disabled={busy} onClick={() => void submitForm()}>
              Retry submission
            </button>
          </div>
        )}
        {notice && <div className="inline-message" role="status">{notice}</div>}
      </form>
    </div>
  );
}

export function WriterWorkspace() {
  const { user, refreshRoles } = useAuth();
  const navigate = useNavigate();
  const nativeApp = isNativeApp();
  const [writerTab, setWriterTab] = useState<WriterConsoleTab>('workspace');
  const [searchQuery, setSearchQuery] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [application, setApplication] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [offers, setOffers] = useState<any[]>([]);
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [earningsRows, setEarningsRows] = useState<any[]>([]);
  const [myQuotes, setMyQuotes] = useState<Record<string, any>>({});
  const [quoteInputs, setQuoteInputs] = useState<Record<string, { amount: string; hours: string }>>({});
  const [quoteBusy, setQuoteBusy] = useState<string | null>(null);
  const [verifiedHandovers, setVerifiedHandovers] = useState<string[]>([]);
  const [orderPaidTotals, setOrderPaidTotals] = useState<Record<string, number>>({});
  const [writerOrderFiles, setWriterOrderFiles] = useState<Record<string, any[]>>({});
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [offerNotice, setOfferNotice] = useState('');
  const seenOfferIds = useRef<Set<string> | null>(null);
  const [code, setCode] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const a = await supabase
      .from('writer_applications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (a.error) {
      setLoadError(`Writer application could not be loaded: ${a.error.message}`);
      return;
    }
    setApplication(a.data);

    if (a.data?.status === 'approved') {
      void refreshRoles();
      const [assigned, offered, available, quotesRes, earnRes] = await Promise.all([
        supabase
          .from('order_assignments')
          .select('order_id,orders(id,status,page_count,deadline_at,final_quote,service_subtotal_paise,platform_commission_paise,writer_earning_paise,runner_fee_paise,total_amount_paise,advance_percent,course_id,term_id,writer_started_at)')
          .eq('writer_id', user.id),
        supabase.rpc('writer_offer_summaries'),
        supabase.rpc('writer_available_requests'),
        supabase.from('writer_quotes').select('id,order_id,quote_paise,expected_completion_hours,status').eq('writer_id', user.id),
        supabase.from('worker_earnings').select('net_amount,status,payout_id').eq('worker_id', user.id).eq('worker_role', 'writer').limit(200),
      ]);
      const failed = assigned.error || offered.error || available.error || quotesRes.error;
      if (failed) {
        setLoadError(`Writer work could not be loaded: ${failed.message}`);
        return;
      }
      setLoadError('');
      setOrders(assigned.data ?? []);
      setMyQuotes(Object.fromEntries((quotesRes.data ?? []).map((q: any) => [q.order_id, q])));
      setEarningsRows(earnRes.data ?? []);

      const currentOffers: any[] = offered.data ?? [];
      const previousOfferIds = seenOfferIds.current;
      if (previousOfferIds) {
        const newOfferCount = currentOffers.filter((o: any) => !previousOfferIds.has(o.offer_id)).length;
        if (newOfferCount) setOfferNotice('New work is available. Review the offer below.');
      }
      seenOfferIds.current = new Set(currentOffers.map((o: any) => o.offer_id));
      setOffers(currentOffers);
      setOpportunities(available.data ?? []);

      const ids = (assigned.data ?? []).map(x => x.order_id);
      if (ids.length) {
        const [handovers, payRes, filesRes] = await Promise.all([
          supabase.from('handover_events').select('order_id,stage').in('order_id', ids),
          supabase.from('payments').select('order_id,amount_paise,status').in('order_id', ids).eq('status', 'captured'),
          supabase.from('order_files').select('id,order_id,object_path,original_name,mime_type,byte_size').in('order_id', ids),
        ]);
        if (handovers.error) {
          setLoadError(`Handover history could not be loaded: ${handovers.error.message}`);
          return;
        }
        setVerifiedHandovers((handovers.data ?? []).filter(x => x.stage === 'runner_to_writer').map(x => x.order_id));
        const totals: Record<string, number> = {};
        (payRes.data ?? []).forEach((p: any) => {
          totals[p.order_id] = (totals[p.order_id] ?? 0) + Number(p.amount_paise || 0);
        });
        setOrderPaidTotals(totals);
        setWriterOrderFiles((filesRes.data ?? []).reduce((acc: any, f: any) => ({ ...acc, [f.order_id]: [...(acc[f.order_id] ?? []), f] }), {}));
      } else {
        setVerifiedHandovers([]);
        setOrderPaidTotals({});
        setWriterOrderFiles({});
      }
    } else {
      setLoadError('');
      setOrders([]);
      setOffers([]);
      setOpportunities([]);
      setEarningsRows([]);
      setVerifiedHandovers([]);
    }
  }, [user?.id, refreshRoles]);

  useEffect(() => {
    seenOfferIds.current = null;
    void load();
    const sync = startCoalescedWorkspaceSync({ onSync: () => void load(), pollIntervalMs: 30000, debounceMs: 350 });
    if (!supabase || !user?.id) return () => sync.cleanup();
    const client = supabase;
    const channel = client
      .channel(createRealtimeTopic(`writer-marketplace-${user.id}`))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'marketplace_notifications', filter: `user_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'writer_applications', filter: `user_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_assignments', filter: `writer_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_offers', filter: `writer_id=eq.${user.id}` }, () => sync.schedule())
      .subscribe();
    return () => {
      sync.cleanup();
      void client.removeChannel(channel);
    };
  }, [load, user?.id]);

  const accept = async (id: string) => {
    if (!supabase) return;
    const matchedOffer = offers.find(o => o.offer_id === id);
    const { error } = await supabase.rpc('accept_order_offer', { p_offer_id: id });
    setMessage(error?.message || 'Offer accepted and assigned.');
    if (!error) {
      if (matchedOffer?.order_id) {
        void triggerOrderLifecycleEmail(supabase, matchedOffer.order_id, 'writer_assigned');
      }
      void load();
    }
  };

  const submitQuote = async (orderId: string) => {
    if (!supabase) return;
    const input = quoteInputs[orderId] || { amount: '', hours: '24' };
    const amount = Number(input.amount);
    const hours = Number(input.hours);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(hours) || hours < 1 || hours > 720) {
      setMessage('Enter a valid quote and completion time from 1 to 720 hours.');
      return;
    }
    setQuoteBusy(orderId);
    setMessage('');
    const { error } = await supabase.rpc('writer_submit_quote', {
      p_order_id: orderId,
      p_quote_rupees: amount,
      p_expected_completion_hours: hours,
    });
    setQuoteBusy(null);
    setMessage(error?.message || 'Your quote was sent to the student.');
    if (!error) {
      void triggerOrderLifecycleEmail(supabase, orderId, 'quote_ready');
      void load();
    }
  };

  const update = async (id: string, status: string) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('writer_update_order', { p_order_id: id, p_status: status });
    setMessage(error?.message || `Work marked ${status.replaceAll('_', ' ')}.`);
    if (!error) {
      void triggerOrderLifecycleEmail(supabase, id, writerStatusToEmailEvent(status));
      void load();
    }
  };

  const codeAction = async (orderId: string, stage: string) => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc('create_handover_code', { p_order_id: orderId, p_stage: stage });
    if (!error && data) setCodes(c => ({ ...c, [orderId + stage]: data }));
    setMessage(error?.message || 'Share the QR or one-time code with the runner.');
  };

  const verify = async (orderId: string, stage: string) => {
    if (!supabase) return;
    const typedCode = (code[orderId + stage] || '').trim();
    if (!typedCode) {
      setMessage('Please enter the 6-character verification OTP code.');
      return;
    }
    const { data, error } = await supabase.rpc('verify_handover_code', {
      p_order_id: orderId,
      p_stage: stage,
      p_code: typedCode,
    });
    setMessage(error ? mapHandoverErrorMessage(error.message) : (data ? 'Handover verified on the server.' : 'That code did not match. Check it and try again.'));
    if (data) {
      void triggerOrderLifecycleEmail(supabase, orderId, handoverStageToEmailEvent(stage));
      void load();
    }
  };

  const handleWriterSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(navigate);
    } finally {
      setSigningOut(false);
    }
  };

  const statusLabel =
    application?.status === 'pending_verification' || application?.status === 'pending_review'
      ? 'under review'
      : application?.status || 'not submitted';

  const isApproved = application?.status === 'approved';
  const writerName = String(application?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'ECHO Writer');

  const activeManualsCount = orders.filter(x => !['completed', 'cancelled', 'expired'].includes(x.orders?.status)).length;
  const pendingPayableRupees = earningsRows
    .filter(e => ['pending', 'available', 'on_hold', 'disputed'].includes(e.status))
    .reduce((sum, e) => sum + Number(e.net_amount || 0), 0);
  const paidOutRupees = earningsRows
    .filter(e => e.status === 'paid')
    .reduce((sum, e) => sum + Number(e.net_amount || 0), 0);

  const q = searchQuery.trim().toLowerCase();
  const filteredOpportunities = !q
    ? opportunities
    : opportunities.filter((o: any) =>
        [o.order_id, o.course_name, o.term_name, o.subject_name, o.pickup_location, o.instructions]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(q)),
      );
  const filteredOffers = !q
    ? offers
    : offers.filter((o: any) =>
        [o.order_id, o.course_name, o.term_name, o.subject_name]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(q)),
      );
  const filteredOrders = !q
    ? orders
    : orders.filter((x: any) =>
        [x.order_id, x.orders?.status, x.orders?.page_count]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(q)),
      );

  const renderQuoteRequestsCard = () => (
    <section className="dashboard-list">
      <div className="list-heading">
        <h2>Student requests to quote</h2>
        <span className="pill">{filteredOpportunities.length} OPEN</span>
      </div>
      {filteredOpportunities.length ? (
        filteredOpportunities.map((o: any) => {
          const existingQuote = myQuotes[o.order_id];
          return (
            <article className="activity-row writer-opportunity" key={o.order_id}>
              <div>
                <b>{o.course_name} · {o.term_name}</b>
                <small className="block">
                  {o.subject_name} · {o.page_count} pages · due {new Date(o.deadline_at).toLocaleString('en-IN')}
                </small>
                {o.instructions && <small className="block">Instructions: {o.instructions}</small>}
                <small className="block">Pickup: {o.pickup_location || 'Campus pickup location to be confirmed'}</small>
                {existingQuote && (
                  <small className="block text-[#B6F20D]">
                    Your current quote: {formatMoneyInr(existingQuote.quote_paise)} · {existingQuote.expected_completion_hours}h ({existingQuote.status})
                  </small>
                )}
              </div>
              <div className="writer-quote-form">
                <label>
                  Quote (₹)
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    inputMode="decimal"
                    value={quoteInputs[o.order_id]?.amount || ''}
                    onChange={e =>
                      setQuoteInputs(prev => ({
                        ...prev,
                        [o.order_id]: { amount: e.target.value, hours: prev[o.order_id]?.hours || '24' },
                      }))
                    }
                  />
                  {Number(quoteInputs[o.order_id]?.amount || 0) > 0 && (
                    <span className="font-mono-code text-[11px] text-[#B6F20D] tabular-nums block mt-1">
                      80% Writer Net: ₹{(Number(quoteInputs[o.order_id]?.amount || 0) * 0.80).toFixed(2)}
                    </span>
                  )}
                </label>
                <label>
                  Completion time (hours)
                  <input
                    type="number"
                    min="1"
                    max="720"
                    step="1"
                    value={quoteInputs[o.order_id]?.hours || '24'}
                    onChange={e =>
                      setQuoteInputs(prev => ({
                        ...prev,
                        [o.order_id]: { amount: prev[o.order_id]?.amount || '', hours: e.target.value },
                      }))
                    }
                  />
                </label>
                <button className="button button-small" disabled={quoteBusy === o.order_id} onClick={() => void submitQuote(o.order_id)}>
                  {quoteBusy === o.order_id ? 'Sending…' : existingQuote ? 'Update quote' : 'Send quote'} <Check size={15} />
                </button>
              </div>
            </article>
          );
        })
      ) : (
        <p className="text-[13px] text-[#92978F] m-0">No new matching student requests right now.</p>
      )}
    </section>
  );

  const renderAdminOffersCard = () => (
    <section className="dashboard-list">
      <div className="list-heading">
        <h2>Admin offers</h2>
        <span className="pill">{filteredOffers.length} NEW</span>
      </div>
      {filteredOffers.length ? (
        filteredOffers.map(o => (
          <article className="activity-row flex items-center justify-between gap-4 flex-wrap" key={o.offer_id}>
            <div>
              <b>{o.course_name} · {o.term_name}</b>
              <small className="block">
                {o.subject_name || 'Manual request'} · {o.page_count} pages · due {new Date(o.deadline_at).toLocaleString('en-IN')} · offer expires{' '}
                {new Date(o.expires_at).toLocaleString('en-IN')}
              </small>
              <small className="writer-offer-breakdown">
                Service: ₹{(Number(o.service_subtotal_paise || 0) / 100).toFixed(2)} · platform commission: ₹
                {(Number(o.platform_commission_paise || 0) / 100).toFixed(2)} · your earning: ₹
                {(Number(o.writer_earning_paise || 0) / 100).toFixed(2)} · delivery: ₹{(Number(o.runner_fee_paise || 0) / 100).toFixed(2)}
              </small>
            </div>
            <button className="button button-small" onClick={() => void accept(o.offer_id)}>
              Accept offer <Check size={15} />
            </button>
          </article>
        ))
      ) : (
        <p className="text-[13px] text-[#92978F] m-0">No current admin offers.</p>
      )}
    </section>
  );

  const renderAssignedWorkCard = () => (
    <section className="dashboard-list">
      <div className="list-heading">
        <h2>Assigned work</h2>
        <span className="pill">{filteredOrders.length} ASSIGNED</span>
      </div>
      {filteredOrders.length ? (
        filteredOrders.map(x => {
          const ord = x.orders;
          const total = Number(ord?.total_amount_paise ?? 0);
          const adv = Number(ord?.advance_percent ?? 30);
          const required = total > 0 ? Math.ceil((total * adv) / 100) : 0;
          const paid = orderPaidTotals[x.order_id] ?? 0;
          const advancePaid = required > 0 && paid >= required;
          return (
            <article className="activity-row flex flex-col gap-3" key={x.order_id}>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <b className="font-mono-code">Order #{x.order_id.slice(0, 8).toUpperCase()}</b>
                  <small className="block">
                    {ord?.page_count} pages · due {ord?.deadline_at ? new Date(ord.deadline_at).toLocaleString('en-IN') : '—'} ·{' '}
                    {formatOrderLifecycleLabel(ord || { status: 'assigned' }, paid, verifiedHandovers.includes(x.order_id) ? ['runner_to_writer'] : [], true)}
                  </small>
                </div>
                <div className="choice-row">
                  {ord?.status === 'assigned' && !ord?.writer_started_at && (
                    verifiedHandovers.includes(x.order_id) ? (
                      <button className="button button-small" onClick={() => void update(x.order_id, 'in_progress')}>
                        Start work
                      </button>
                    ) : (
                      <small className="text-[#92978F]">
                        {advancePaid
                          ? 'Advance paid · waiting for the runner to hand the manual to you.'
                          : 'Waiting for customer advance payment before runner pickup.'}
                      </small>
                    )
                  )}
                  {ord?.status === 'in_progress' && ord?.writer_started_at && (
                    <button className="button button-small" onClick={() => void update(x.order_id, 'ready_for_collection')}>
                      Ready for pickup
                    </button>
                  )}
                </div>
              </div>

              {ord?.status === 'ready_for_collection' && (
                <div className="handover-controls">
                  <b>Writer → Runner handover</b>
                  <button className="subtle-button" type="button" onClick={() => void codeAction(x.order_id, 'writer_to_runner')}>
                    Generate QR + code
                  </button>
                  {codes[x.order_id + 'writer_to_runner'] && (
                    <div className="handover-qr handover-qr-box">
                      <QRCodeSVG value={codes[x.order_id + 'writer_to_runner']} size={140} />
                      <code>{codes[x.order_id + 'writer_to_runner']}</code>
                    </div>
                  )}
                  <input
                    aria-label="Handover code"
                    placeholder="6-digit OTP"
                    inputMode="numeric"
                    maxLength={6}
                    value={code[x.order_id + 'writer_to_runner'] || ''}
                    onChange={e => setCode(c => ({ ...c, [x.order_id + 'writer_to_runner']: e.target.value }))}
                  />
                  <button className="button button-small" type="button" onClick={() => void verify(x.order_id, 'writer_to_runner')}>
                    Verify handover
                  </button>
                </div>
              )}

              <OrderReferenceFilesList files={writerOrderFiles[x.order_id] ?? []} />
            </article>
          );
        })
      ) : (
        <p className="text-[13px] text-[#92978F] m-0">No assigned orders yet.</p>
      )}
    </section>
  );

  return (
    <WriterConsoleShell
      activeTab={writerTab}
      onSelectTab={setWriterTab}
      writerName={writerName}
      writerEmail={user?.email || ''}
      isApproved={isApproved}
      statusBadgeLabel={statusLabel}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      onRefresh={() => void load()}
      onSignOut={() => void handleWriterSignOut()}
      signingOut={signingOut}
      nativeApp={nativeApp}
      badges={{
        available: isApproved ? opportunities.length + offers.length : undefined,
        assigned: isApproved ? activeManualsCount : undefined,
      }}
    >
      {loadError && (
        <div className="inline-message" role="alert">
          <span>{loadError}</span>
          <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {message && (
        <div className="inline-message" role="status">
          <span>{message}</span>
          <button type="button" className="subtle-button" onClick={() => setMessage('')}>Dismiss</button>
        </div>
      )}

      {offerNotice && (
        <div className="offer-notice" role="status" aria-live="polite">
          <span>{offerNotice}</span>
          <button type="button" onClick={() => setOfferNotice('')}>Dismiss</button>
        </div>
      )}

      {!isApproved ? (
        <section className="dashboard-list flex flex-col gap-4">
          <span className="eyebrow">WRITER APPLICATION / {statusLabel.toUpperCase()}</span>
          <h2>{application?.status === 'rejected' ? 'Application not approved' : 'Application review'}</h2>
          <p className="text-[14px] text-[#92978F] m-0">
            {application?.status === 'rejected'
              ? `Your writer application was not approved.${application.review_reason ? ` Reason: ${application.review_reason}` : ''}`
              : application
                ? 'Your application is awaiting review. Writer access opens after admin approval.'
                : 'You have not applied yet.'}
          </p>
          {!application && (
            <div>
              <Link className="button" to="/join/writer">
                Apply to write <ArrowUpRight size={15} />
              </Link>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* 3 Stitch KPI Cards (100% Live Supabase Numbers) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-[16px] bg-[#222522] border border-[#343834]">
              <span className="text-[12px] text-[#92978F]">Active Manuals</span>
              <p className="font-mono-code text-[28px] font-bold text-[#F5F5F0] mt-1 mb-0">{activeManualsCount}</p>
            </div>
            <div className="p-5 rounded-[16px] bg-[#222522] border border-[#343834]">
              <span className="text-[12px] text-[#92978F]">Pending Payable</span>
              <p className="font-mono-code text-[28px] font-bold text-[#F59E0B] mt-1 mb-0">
                ₹{pendingPayableRupees.toFixed(2)}
              </p>
            </div>
            <div className="p-5 rounded-[16px] bg-[#222522] border border-[#343834]">
              <span className="text-[12px] text-[#92978F]">Paid Out (UTR Verified)</span>
              <p className="font-mono-code text-[28px] font-bold text-[#86EFAC] mt-1 mb-0">
                ₹{paidOutRupees.toFixed(2)}
              </p>
            </div>
          </div>

          {/* Tab: Main Writer Workspace */}
          {writerTab === 'workspace' && (
            <>
              {/* Stitch Summary Queue Table */}
              <section className="p-6 rounded-[16px] bg-[#222522] border border-[#343834] flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
                    Available Requests &amp; Active Queue
                  </h2>
                  <div className="flex gap-2">
                    <button type="button" className="subtle-button" onClick={() => setWriterTab('available')}>
                      Quote Requests ({filteredOpportunities.length})
                    </button>
                    <button type="button" className="subtle-button" onClick={() => setWriterTab('assigned')}>
                      Assigned Work ({filteredOrders.length})
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#343834] text-[#92978F] text-[12px] font-semibold">
                        <th className="py-3 pr-4">Order</th>
                        <th className="py-3 pr-4">Subject &amp; Pages</th>
                        <th className="py-3 pr-4">Deadline</th>
                        <th className="py-3 pr-4">Writer Net (80%)</th>
                        <th className="py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#343834] text-[13px]">
                      {filteredOpportunities.slice(0, 5).map((o: any) => (
                        <tr key={`opp-${o.order_id}`}>
                          <td className="py-3.5 pr-4 font-mono-code text-[12px] text-[#B6F20D]">
                            #{String(o.order_id).slice(0, 8).toUpperCase()}
                          </td>
                          <td className="py-3.5 pr-4 text-[#F5F5F0]">
                            {o.subject_name || o.course_name} ({o.page_count}p)
                          </td>
                          <td className="py-3.5 pr-4 text-[#92978F]">
                            {new Date(o.deadline_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                          </td>
                          <td className="py-3.5 pr-4 font-mono-code text-[#B6F20D] tabular-nums">
                            {myQuotes[o.order_id]
                              ? formatMoneyInr(Math.round(Number(myQuotes[o.order_id].quote_paise) * 0.80))
                              : 'Open for quote'}
                          </td>
                          <td className="py-3.5 text-right">
                            <button type="button" className="button button-small" onClick={() => setWriterTab('available')}>
                              {myQuotes[o.order_id] ? 'Update Quote' : 'Submit Quote'}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {filteredOrders.slice(0, 5).map((x: any) => {
                        const ord = x.orders;
                        const statusVal = String(ord?.status || 'assigned');
                        const handedOver = ['ready_for_collection', 'out_for_delivery', 'completed'].includes(statusVal);
                        return (
                          <tr key={`ord-${x.order_id}`}>
                            <td className="py-3.5 pr-4 font-mono-code text-[12px] text-[#F5F5F0]">
                              #{String(x.order_id).slice(0, 8).toUpperCase()}
                            </td>
                            <td className="py-3.5 pr-4 text-[#F5F5F0]">Assigned Manual ({ord?.page_count || '—'}p)</td>
                            <td className="py-3.5 pr-4 text-[#92978F]">
                              {ord?.deadline_at
                                ? new Date(ord.deadline_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
                                : '—'}
                            </td>
                            <td className="py-3.5 pr-4 font-mono-code text-[#F5F5F0] tabular-nums">
                              {ord?.writer_earning_paise ? formatMoneyInr(Number(ord.writer_earning_paise)) : '—'}
                            </td>
                            <td className="py-3.5 text-right">
                              <button
                                type="button"
                                onClick={() => setWriterTab('assigned')}
                                className={
                                  handedOver
                                    ? 'px-3 py-1 rounded-full bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[12px] font-semibold cursor-pointer capitalize'
                                    : 'subtle-button capitalize'
                                }
                              >
                                {statusVal === 'completed' ? 'Handed Over' : statusVal.replaceAll('_', ' ')}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredOpportunities.length + filteredOrders.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-[#92978F]">
                            No open requests or assigned manuals right now.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {renderQuoteRequestsCard()}
              {renderAdminOffersCard()}
              {renderAssignedWorkCard()}
              <PayoutPanel userId={user ? user.id : ''} role="writer" />
            </>
          )}

          {writerTab === 'available' && (
            <>
              {renderQuoteRequestsCard()}
              {renderAdminOffersCard()}
            </>
          )}

          {writerTab === 'assigned' && renderAssignedWorkCard()}

          {writerTab === 'earnings' && <PayoutPanel userId={user ? user.id : ''} role="writer" />}
        </>
      )}
    </WriterConsoleShell>
  );
}

export function RunnerWorkspace() {
  const { user, refreshRoles } = useAuth();
  const navigate = useNavigate();
  const nativeApp = isNativeApp();
  const [runnerTab, setRunnerTab] = useState<RunnerConsoleTab>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [application, setApplication] = useState<any>(null);
  const [latestDecision, setLatestDecision] = useState<any>(null);
  const [latestOpEvent, setLatestOpEvent] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [verifiedStages, setVerifiedStages] = useState<Record<string, string[]>>({});
  const [availableJobs, setAvailableJobs] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [claimedConfirmation, setClaimedConfirmation] = useState<any>(null);
  const [deliveryCompletedReceipt, setDeliveryCompletedReceipt] = useState<any>(null);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const [appRes, notifRes] = await Promise.all([
      supabase
        .from('delivery_partner_applications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase.rpc('my_marketplace_notifications'),
    ]);

    if (appRes.error) {
      setLoadError(`Runner application could not be loaded: ${appRes.error.message}`);
      return;
    }
    const runnerApps = appRes.data ?? [];
    const activeApp = pickPreferredRunnerApplication(runnerApps);
    setApplication(activeApp);
    setNotifications(notifRes.error ? [] : notifRes.data ?? []);
    setLoadError('');

    if (activeApp?.id) {
      const [revRes, opRes] = await Promise.all([
        supabase
          .from('application_review_events')
          .select('previous_status,new_status,reason,created_at')
          .eq('application_id', activeApp.id)
          .order('created_at', { ascending: false })
          .limit(1),
        supabase
          .from('runner_operational_events')
          .select('previous_status,new_status,reason,created_at')
          .eq('runner_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1),
      ]);
      setLatestDecision(revRes.data?.[0] ?? null);
      setLatestOpEvent(opRes.data?.[0] ?? null);
    }

    if (isRunnerActiveOperational(activeApp)) {
      void refreshRoles();
      const [t, j] = await Promise.all([
        supabase
          .from('runner_tasks')
          .select('id,order_id,stage,status,assigned_at,completed_at,orders(id,status,pickup_location,deadline_at,page_count,runner_fee_paise)')
          .eq('runner_id', user.id)
          .order('assigned_at', { ascending: false }),
        supabase.rpc('runner_available_jobs'),
      ]);

      if (t.error || j.error) {
        setLoadError(`Runner work could not be loaded: ${t.error?.message || j.error?.message}`);
        return;
      }

      setTasks(t.data ?? []);
      setAvailableJobs(j.data ?? []);

      const ids = [...new Set((t.data ?? []).map((task: any) => task.order_id))];
      const handovers = ids.length
        ? await supabase.from('handover_events').select('order_id,stage').in('order_id', ids)
        : { data: [], error: null };

      if (handovers.error) {
        setLoadError(`Handover history could not be loaded: ${handovers.error.message}`);
        return;
      }
      setVerifiedStages(
        (handovers.data ?? []).reduce((map: any, event: any) => ({ ...map, [event.order_id]: [...(map[event.order_id] || []), event.stage] }), {}),
      );
    } else {
      setTasks([]);
      setAvailableJobs([]);
      setVerifiedStages({});
    }
  }, [user?.id, refreshRoles]);

  useEffect(() => {
    void load();
    const sync = startCoalescedWorkspaceSync({ onSync: () => void load(), pollIntervalMs: 30000, debounceMs: 350 });
    if (!supabase || !user?.id) return () => sync.cleanup();
    const client = supabase;
    const channel = client
      .channel(createRealtimeTopic(`runner-workspace-${user.id}`))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'delivery_partner_applications', filter: `user_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'application_review_events', filter: `user_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'runner_job_offers' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'runner_tasks', filter: `runner_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'marketplace_notifications', filter: `user_id=eq.${user.id}` }, () => sync.schedule())
      .subscribe();
    return () => {
      sync.cleanup();
      void client.removeChannel(channel);
    };
  }, [load, user?.id]);

  const toggleAvailability = async () => {
    if (!supabase || !application || !isRunnerActiveOperational(application)) return;
    setAvailabilityBusy(true);
    setMessage('');
    const { data, error } = await supabase.rpc('runner_set_availability', { p_available: !application.is_available });
    setAvailabilityBusy(false);
    if (error) {
      setMessage(`Availability was not changed: ${error.message}`);
      return;
    }
    setApplication((current: any) => ({ ...current, is_available: data }));
    await load();
  };

  const claim = async (job: any) => {
    if (!supabase) return;
    setClaiming(job.offer_id);
    setMessage('');
    const { data, error } = await supabase.rpc('runner_claim_job', { p_offer_id: job.offer_id });
    setClaiming(null);
    if (error) {
      setMessage(error.message);
      return;
    }
    setClaimedConfirmation({
      orderId: data || job.order_id,
      phase: job.job_phase || 'first_pickup',
      pickupLocation: job.pickup_location,
      writerLocation: job.writer_location,
      claimedAt: new Date().toISOString(),
    });
    setMessage('Task accepted and assigned to your account.');
    void triggerOrderLifecycleEmail(supabase, String(data || job.order_id), 'runner_assigned');
    void load();
  };

  const run = async (task: any, action: 'create' | 'verify') => {
    if (!supabase) return;
    if (action === 'create') {
      const { data, error } = await supabase.rpc('create_handover_code', { p_order_id: task.order_id, p_stage: task.stage });
      if (!error && data) setCodes(c => ({ ...c, [task.id]: data }));
      setMessage(error?.message || 'Share the QR or one-time code with the other participant.');
      return;
    }
    const typedCode = (code[task.id] || '').trim();
    if (!typedCode) {
      setMessage('Please enter the 6-character OTP code provided by the participant.');
      return;
    }
    const { data, error } = await supabase.rpc('verify_handover_code', {
      p_order_id: task.order_id,
      p_stage: task.stage,
      p_code: typedCode,
    });
    setMessage(error ? mapHandoverErrorMessage(error.message) : (data ? 'Handover verified on the server.' : 'That code did not match. Check it and try again.'));
    if (data) {
      void triggerOrderLifecycleEmail(supabase, task.order_id, handoverStageToEmailEvent(task.stage));
      if (task.stage === 'runner_to_customer') {
        setDeliveryCompletedReceipt({
          orderId: task.order_id,
          completedAt: new Date().toISOString(),
          feePaise: Number(task.orders?.runner_fee_paise || 0),
        });
      }
      void load();
    }
  };

  const markRead = async (id: string) => {
    if (!supabase) return;
    await supabase.rpc('mark_marketplace_notification_read', { p_notification_id: id });
    setNotifications(prev => prev.map(n => (n.notification_id === id ? { ...n, read_at: new Date().toISOString() } : n)));
  };

  const canWork = isRunnerActiveOperational(application);
  const pending = isRunnerPendingStatus(application?.status);
  const rejected = application?.status === 'rejected';
  const changesRequested = application?.status === 'changes_requested';
  const suspended = application?.operational_status === 'suspended';

  const activeTasks = tasks.filter(task => {
    if (task.status === 'completed' || task.status === 'cancelled') return false;
    const verified = verifiedStages[task.order_id] || [];
    const next = stages.find(stage => !verified.includes(stage));
    if (task.stage !== next) return false;
    if (task.stage === 'writer_to_runner') return task.orders?.status === 'ready_for_collection';
    if (task.stage === 'runner_to_customer') return verified.includes('writer_to_runner') && ['out_for_delivery', 'ready_for_collection'].includes(task.orders?.status);
    return true;
  });

  const handleRunnerSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(navigate);
    } finally {
      setSigningOut(false);
    }
  };

  const pickupHistory = tasks.filter(t => t.status === 'completed' && ['customer_to_runner', 'writer_to_runner'].includes(t.stage));
  const deliveryHistory = tasks.filter(t => t.status === 'completed' && ['runner_to_writer', 'runner_to_customer'].includes(t.stage));
  const unreadNotifs = notifications.filter(n => !n.read_at).length;

  const q = searchQuery.trim().toLowerCase();
  const filteredJobs = !q
    ? availableJobs
    : availableJobs.filter(j =>
        [j.order_id, j.course_name, j.term_name, j.subject_name, j.pickup_location, j.writer_location, j.job_phase]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(q)),
      );
  const filteredActiveTasks = !q
    ? activeTasks
    : activeTasks.filter(t =>
        [t.order_id, t.stage, t.orders?.pickup_location, t.orders?.status]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(q)),
      );

  const runnerName = String(application?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'ECHO Runner');
  const statusLabel = application?.status ? String(application.status).replaceAll('_', ' ') : 'Not submitted';

  const spotlightTask = filteredActiveTasks[0] || activeTasks[0] || null;

  const renderTaskVerificationControls = (t: any) => (
    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#343834]">
      <button className="subtle-button" type="button" onClick={() => void run(t, 'create')}>
        Generate QR + code
      </button>
      {codes[t.id] && (
        <div className="handover-qr handover-qr-box">
          <QRCodeSVG value={codes[t.id]} size={136} />
          <code>{codes[t.id]}</code>
        </div>
      )}
      <input
        aria-label="Handover code"
        placeholder="6-digit OTP"
        inputMode="numeric"
        maxLength={6}
        value={code[t.id] || ''}
        onChange={e => setCode(c => ({ ...c, [t.id]: e.target.value }))}
        className="w-36"
      />
      <button className="button button-small" type="button" onClick={() => void run(t, 'verify')}>
        Verify handover
      </button>
    </div>
  );

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const earnedTodayPaise = [...pickupHistory, ...deliveryHistory]
    .filter(t => t.stage === 'runner_to_customer' && t.completed_at && new Date(t.completed_at).getTime() >= todayStart.getTime())
    .reduce((sum, t) => sum + Number(t.orders?.runner_fee_paise || 0), 0);

  return (
    <RunnerConsoleShell
      activeTab={runnerTab}
      onSelectTab={setRunnerTab}
      runnerName={runnerName}
      runnerEmail={user?.email || ''}
      serviceArea={application?.coverage_areas || ''}
      statusLabel={statusLabel}
      canWork={canWork}
      isAvailable={Boolean(application?.is_available)}
      availabilityBusy={availabilityBusy}
      earnedTodayPaise={earnedTodayPaise}
      onToggleAvailability={() => void toggleAvailability()}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      onRefresh={() => void load()}
      onSignOut={() => void handleRunnerSignOut()}
      signingOut={signingOut}
      nativeApp={nativeApp}
      badges={{
        available: canWork ? availableJobs.length : undefined,
        active: canWork ? activeTasks.length : undefined,
        unreadNotifications: unreadNotifs,
      }}
    >
      {loadError && (
        <div className="inline-message" role="alert">
          <span>{loadError}</span>
          <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {message && (
        <div className="inline-message" role="status">
          <span>{message}</span>
          <button type="button" className="subtle-button" onClick={() => setMessage('')}>Dismiss</button>
        </div>
      )}

      {!canWork ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 flex flex-col gap-6">
            <section className="p-6 rounded-[16px] bg-[#222522] border border-[#343834] flex flex-col gap-4">
              <span className="eyebrow">APPLICATION STATUS / {statusLabel.toUpperCase()}</span>
              <h2 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0">
                {suspended
                  ? 'Runner account suspended'
                  : rejected
                    ? 'Application not approved'
                    : changesRequested
                      ? 'Changes requested'
                      : pending
                        ? 'Application under review'
                        : 'Runner onboarding'}
              </h2>
              {suspended ? (
                <>
                  <p className="text-[14px] text-[#92978F] m-0">
                    Task acceptance and availability are disabled while this Runner account is suspended. Contact ECHO Admin for details.
                  </p>
                  {latestOpEvent?.reason && (
                    <p className="text-[14px] text-[#FCA5A5] m-0">
                      <b>Suspension reason:</b> {latestOpEvent.reason}
                    </p>
                  )}
                </>
              ) : rejected ? (
                <>
                  <p className="text-[14px] text-[#92978F] m-0">Your ECHO SCRIBE Runner application was not approved.</p>
                  {latestDecision?.reason && (
                    <p className="text-[14px] text-[#FCA5A5] m-0">
                      <b>Admin reason:</b> {latestDecision.reason}
                    </p>
                  )}
                  <div>
                    <Link className="subtle-button" to="/how-it-works">
                      Contact support / guidelines <ArrowUpRight size={15} />
                    </Link>
                  </div>
                </>
              ) : changesRequested ? (
                <>
                  <p className="text-[14px] text-[#92978F] m-0">Admin requested corrections to your application before approval.</p>
                  {latestDecision?.reason && (
                    <p className="text-[14px] text-[#FCD34D] m-0">
                      <b>Requested changes:</b> {latestDecision.reason}
                    </p>
                  )}
                  <div>
                    <Link className="button" to={`/join/delivery-partner?edit=${application.id}`}>
                      Update application <ArrowUpRight size={15} />
                    </Link>
                  </div>
                </>
              ) : pending ? (
                <>
                  <div className="confirmation-banner">
                    <p className="m-0"><strong>Your application is under review. You cannot accept orders yet.</strong></p>
                    <p className="text-[13px] text-[#92978F] m-0 mt-1">
                      Admin approval is required before your Runner dashboard activates and tasks become available.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button className="subtle-button" type="button" disabled aria-disabled="true">
                      Availability toggle disabled until approval
                    </button>
                    <Link className="subtle-button" to={`/app/application/${application.id}`}>
                      View application confirmation <ArrowUpRight size={15} />
                    </Link>
                  </div>
                </>
              ) : application?.operational_status === 'inactive' && application?.status === 'approved' ? (
                <p className="text-[14px] text-[#92978F] m-0">
                  Your Runner account is currently set to inactive by Admin. Task acceptance is disabled until reactivated.
                </p>
              ) : (
                <>
                  <p className="text-[14px] text-[#92978F] m-0">You have not applied to be an ECHO Runner yet.</p>
                  <div>
                    <Link className="button" to="/join/delivery-partner">
                      Apply as a delivery partner <ArrowUpRight size={15} />
                    </Link>
                  </div>
                </>
              )}
            </section>

            {notifications.length > 0 && (
              <section className="dashboard-list">
                <div className="list-heading">
                  <h2>Notifications</h2>
                  <span className="pill">{notifications.length}</span>
                </div>
                {notifications.map(n => (
                  <article className="activity-row" key={n.notification_id}>
                    <div>
                      <b>{n.title}</b>
                      <small>{n.body}</small>
                      <small>{new Date(n.created_at).toLocaleString('en-IN')}</small>
                    </div>
                  </article>
                ))}
              </section>
            )}
          </div>

          <aside className="xl:col-span-4 flex flex-col gap-6">
            <section className="p-6 rounded-[16px] bg-[#292D28] border border-[#343834] flex flex-col gap-4">
              <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Onboarding Summary</h2>
              <p className="text-[13px] text-[#92978F] m-0">
                Available Tasks stay locked until Admin verifies your application and activates your account.
              </p>
              <div className="flex flex-col gap-2.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#92978F]">Application Status</span>
                  <span className="font-mono-code text-[#F5F5F0]">{statusLabel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#92978F]">Operational Status</span>
                  <span className="font-mono-code text-[#F5F5F0]">{application?.operational_status || 'pending'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#92978F]">Payout Schedule</span>
                  <span className="font-mono-code text-[#B6F20D]">Every Monday</span>
                </div>
              </div>
            </section>
          </aside>
        </div>
      ) : (
        <>
          <div className="confirmation-banner confirmation-approved">
            <p className="m-0"><strong>Congratulations! Your ECHO SCRIBE Runner application has been approved.</strong></p>
            <p className="text-[13px] text-[#86EFAC] m-0 mt-1">
              Your account is now active. You can complete your profile, set your availability and start accepting eligible tasks.
            </p>
          </div>

          {claimedConfirmation && (
            <section className="dashboard-list confirmation-summary" role="status">
              <div className="eyebrow">RUNNER / TASK ACCEPTED</div>
              <h2>Runner assignment confirmed</h2>
              <p><b>Order reference ID:</b> <code>{claimedConfirmation.orderId}</code></p>
              <p><b>Task phase:</b> {claimedConfirmation.phase === 'return_pickup' ? 'Return Pickup (Writer → Runner → Student)' : 'First Pickup (Student → Runner → Writer)'}</p>
              <p><b>Location:</b> {claimedConfirmation.pickupLocation || 'Campus pickup'} · Writer: {claimedConfirmation.writerLocation || 'Campus'}</p>
              <button className="subtle-button" type="button" onClick={() => setClaimedConfirmation(null)}>Dismiss</button>
            </section>
          )}

          {deliveryCompletedReceipt && (
            <section className="dashboard-list confirmation-summary" role="status">
              <div className="eyebrow">DELIVERY / COMPLETED</div>
              <h2>Delivery confirmation &amp; receipt</h2>
              <p><b>Order reference ID:</b> <code>{deliveryCompletedReceipt.orderId}</code></p>
              <p><b>Completed at:</b> {new Date(deliveryCompletedReceipt.completedAt).toLocaleString('en-IN')}</p>
              <p><b>Delivery allocation:</b> {formatMoneyInr(deliveryCompletedReceipt.feePaise)} (recorded once payment is cleared)</p>
              <button className="subtle-button" type="button" onClick={() => setDeliveryCompletedReceipt(null)}>Dismiss</button>
            </section>
          )}

          {/* ================================================================
              TAB 1: CAMPUS DISPATCH (Matches Stitch 7/5 4-Stage + OTP Verify)
              ================================================================ */}
          {runnerTab === 'dashboard' && (
            <div className="flex flex-col gap-6">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Left xl:col-span-7: Active Delivery + 4-Stage Tracker */}
                <section className="xl:col-span-7 p-6 rounded-[16px] bg-[#222522] border border-[#343834] flex flex-col justify-between gap-4">
                  {spotlightTask ? (
                    <>
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0 font-mono-code">
                          Active Delivery · #{String(spotlightTask.order_id).slice(0, 8).toUpperCase()}
                        </h2>
                        <span className="px-3 py-1 rounded-full bg-[#332408] text-[#FCD34D] text-[12px] font-semibold">
                          Stage {stages.indexOf(spotlightTask.stage) + 1}: {stageLabels[spotlightTask.stage] || spotlightTask.stage}
                        </span>
                      </div>
                      <p className="text-[14px] text-[#92978F] m-0">
                        Location: {spotlightTask.orders?.pickup_location || 'Campus pickup'} ·{' '}
                        {spotlightTask.orders?.page_count ? `${spotlightTask.orders.page_count} pages · ` : ''}
                        Fee {formatMoneyInr(Number(spotlightTask.orders?.runner_fee_paise || 0))} · Status{' '}
                        {String(spotlightTask.orders?.status || spotlightTask.status).replaceAll('_', ' ')}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2">
                        {stages.map((st, idx) => {
                          const verifiedList = verifiedStages[spotlightTask.order_id] || [];
                          const done = verifiedList.includes(st);
                          const current = spotlightTask.stage === st;
                          return (
                            <div
                              key={st}
                              className={
                                done
                                  ? 'p-3 rounded-[10px] bg-[#143520] text-[#86EFAC] text-[12px] font-semibold'
                                  : current
                                    ? 'p-3 rounded-[10px] bg-[#263500] border border-[#B6F20D] text-[#D7FF81] text-[12px] font-semibold'
                                    : 'p-3 rounded-[10px] bg-[#171817] border border-[#343834] text-[#92978F] text-[12px] font-semibold'
                              }
                            >
                              {idx + 1}. {stageLabels[st]}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col justify-between gap-4 h-full">
                      <div>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
                            Ready for Campus Dispatch
                          </h2>
                          <span
                            className={
                              application.is_available
                                ? 'px-3 py-1 rounded-full bg-[#143520] text-[#86EFAC] text-[12px] font-semibold'
                                : 'px-3 py-1 rounded-full bg-[#332408] text-[#FCD34D] text-[12px] font-semibold'
                            }
                          >
                            {application.is_available ? 'On Duty' : 'Offline'}
                          </span>
                        </div>
                        <p className="text-[14px] text-[#92978F] m-0 mt-2">
                          {availableJobs.length > 0
                            ? `${availableJobs.length} campus task(s) are open to claim in Available Tasks below.`
                            : 'No active handover in progress. Switch availability ON to claim upcoming pickups.'}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                        <div className="p-3 rounded-[10px] bg-[#171817] border border-[#343834]">
                          <span className="text-[11px] text-[#92978F] block">Open Jobs</span>
                          <b className="font-mono-code text-[16px] text-[#B6F20D]">{availableJobs.length}</b>
                        </div>
                        <div className="p-3 rounded-[10px] bg-[#171817] border border-[#343834]">
                          <span className="text-[11px] text-[#92978F] block">Active Tasks</span>
                          <b className="font-mono-code text-[16px] text-[#F5F5F0]">{activeTasks.length}</b>
                        </div>
                        <div className="p-3 rounded-[10px] bg-[#171817] border border-[#343834]">
                          <span className="text-[11px] text-[#92978F] block">Pickups</span>
                          <b className="font-mono-code text-[16px] text-[#F5F5F0]">{pickupHistory.length}</b>
                        </div>
                        <div className="p-3 rounded-[10px] bg-[#171817] border border-[#343834]">
                          <span className="text-[11px] text-[#92978F] block">Deliveries</span>
                          <b className="font-mono-code text-[16px] text-[#F5F5F0]">{deliveryHistory.length}</b>
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Right xl:col-span-5: Handover OTP Verification Card */}
                <section className="xl:col-span-5 p-6 rounded-[16px] bg-[#292D28] border border-[#343834] flex flex-col justify-between gap-4">
                  {spotlightTask ? (
                    <>
                      <div className="flex flex-col gap-2">
                        <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
                          Handover OTP Verification
                        </h2>
                        <p className="text-[12px] text-[#92978F] m-0">
                          Enter the 6-digit code presented by the participant or generate a QR challenge for{' '}
                          <span className="font-mono-code text-[#F5F5F0]">
                            #{String(spotlightTask.order_id).slice(0, 8).toUpperCase()}
                          </span>.
                        </p>
                      </div>

                      <input
                        aria-label="Handover code"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Enter 6-digit OTP"
                        value={code[spotlightTask.id] || ''}
                        onChange={e =>
                          setCode(c => ({
                            ...c,
                            [spotlightTask.id]: e.target.value.replace(/\D/g, '').slice(0, 6),
                          }))
                        }
                        className="w-full min-h-[48px] px-4 rounded-[10px] bg-[#171817] border border-[#343834] focus:border-[#B6F20D] font-mono-code text-[18px] tracking-[0.22em] text-center text-[#F5F5F0]"
                      />

                      {codes[spotlightTask.id] && (
                        <div className="handover-qr handover-qr-box">
                          <QRCodeSVG value={codes[spotlightTask.id]} size={132} />
                          <code>{codes[spotlightTask.id]}</code>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          type="button"
                          onClick={() => void run(spotlightTask, 'verify')}
                          className="button flex-1 min-h-[44px]"
                        >
                          Verify Handover
                        </button>
                        <button
                          type="button"
                          onClick={() => void run(spotlightTask, 'create')}
                          className="subtle-button min-h-[44px]"
                        >
                          Generate QR + code
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2">
                        <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
                          Availability &amp; Service Area
                        </h2>
                        <p className="text-[12px] text-[#92978F] m-0">
                          Service Area: <b className="text-[#F5F5F0]">{application.coverage_areas || 'Campus'}</b> ·
                          Claim an open pickup task or verify active QR/OTP handovers.
                        </p>
                      </div>
                      <div className="flex flex-col gap-2.5">
                        <button
                          type="button"
                          className="button w-full"
                          disabled={availabilityBusy}
                          onClick={() => void toggleAvailability()}
                        >
                          {availabilityBusy ? 'Saving…' : application.is_available ? 'Pause Availability' : 'Go Available for Tasks'}
                        </button>
                        <button
                          type="button"
                          className="subtle-button w-full"
                          onClick={() => setRunnerTab('payouts')}
                        >
                          View Earnings &amp; Payouts
                        </button>
                      </div>
                    </>
                  )}
                </section>
              </div>

              {/* Available Tasks Feed Card */}
              <section className="p-6 rounded-[16px] bg-[#222522] border border-[#343834] flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Available Tasks</h2>
                  <span className="pill">{filteredJobs.length} OPEN</span>
                </div>
                {!application.is_available && (
                  <div className="inline-message">
                    You are currently marked unavailable. Switch availability ON to accept tasks.
                  </div>
                )}
                {filteredJobs.length ? (
                  filteredJobs.slice(0, 5).map((job: any) => (
                    <article className="activity-row runner-task" key={job.offer_id}>
                      <div>
                        <b>
                          {job.job_phase === 'return_pickup'
                            ? 'Return Pickup · Writer → Runner → Student'
                            : job.job_phase === 'first_pickup'
                              ? 'First Pickup · Student → Runner → Writer'
                              : 'Full Delivery · Student → Writer → Student'}
                        </b>
                        <small className="block">
                          Order {job.order_id.slice(0, 8)} · {job.course_name} / {job.term_name} · {job.subject_name} · {job.page_count} pages
                        </small>
                        <small className="block">
                          Student pickup: {job.pickup_location || 'Campus'} · Writer: {job.writer_location || 'Campus'} · Fee ₹{(Number(job.runner_fee_paise || 0) / 100).toFixed(2)}
                        </small>
                      </div>
                      <button
                        className="button button-small"
                        disabled={!application.is_available || claiming === job.offer_id}
                        onClick={() => void claim(job)}
                      >
                        {claiming === job.offer_id ? 'Accepting…' : 'Accept task'} <Check size={15} />
                      </button>
                    </article>
                  ))
                ) : (
                  <p className="text-[13px] text-[#92978F] m-0">No eligible pickup or return tasks are available right now.</p>
                )}
              </section>

              {/* Recent Pickups & Deliveries Table */}
              <section className="p-6 rounded-[16px] bg-[#222522] border border-[#343834] flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Recent Pickups &amp; Deliveries</h2>
                  <button type="button" className="subtle-button" onClick={() => setRunnerTab('history')}>
                    Full History <ArrowUpRight size={14} />
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#343834] text-[#92978F] text-[12px] font-semibold">
                        <th className="py-3 pr-4">Order ID</th>
                        <th className="py-3 pr-4">Handover Stage</th>
                        <th className="py-3 pr-4">Location</th>
                        <th className="py-3 pr-4">Status</th>
                        <th className="py-3 text-right">Delivery Fee</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#343834] text-[13px]">
                      {[...pickupHistory, ...deliveryHistory].slice(0, 6).map(t => (
                        <tr key={t.id}>
                          <td className="py-3.5 pr-4 font-mono-code text-[12px] text-[#B6F20D]">
                            #{String(t.order_id).slice(0, 8).toUpperCase()}
                          </td>
                          <td className="py-3.5 pr-4 text-[#F5F5F0]">{stageLabels[t.stage] || t.stage}</td>
                          <td className="py-3.5 pr-4 text-[#92978F]">{t.orders?.pickup_location || 'Campus'}</td>
                          <td className="py-3.5 pr-4">
                            <span className="px-2.5 py-0.5 rounded-full bg-[#143520] text-[#86EFAC] text-[11px] font-semibold">
                              Completed
                            </span>
                          </td>
                          <td className="py-3.5 text-right font-mono-code text-[#F5F5F0]">
                            {formatMoneyInr(Number(t.orders?.runner_fee_paise || 0))}
                          </td>
                        </tr>
                      ))}
                      {pickupHistory.length + deliveryHistory.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-[#92978F]">
                            No completed pickups or deliveries yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: AVAILABLE TASKS */}
          {runnerTab === 'available' && (
            <section className="dashboard-list">
              <div className="list-heading">
                <h2>Available Tasks</h2>
                <span className="pill">{filteredJobs.length} OPEN</span>
              </div>
              {!application.is_available && (
                <div className="inline-message mb-4">
                  You are currently marked unavailable. Switch availability ON above to accept tasks.
                </div>
              )}
              {filteredJobs.length ? (
                filteredJobs.map((job: any) => (
                  <article className="activity-row runner-task flex items-center justify-between gap-4 flex-wrap" key={job.offer_id}>
                    <div>
                      <b>
                        {job.job_phase === 'return_pickup'
                          ? 'Return Pickup · Writer → Runner → Student'
                          : job.job_phase === 'first_pickup'
                            ? 'First Pickup · Student → Runner → Writer'
                            : 'Full Delivery · Student → Writer → Student'}
                      </b>
                      <small className="block">Order {job.order_id.slice(0, 8)} · {job.course_name} / {job.term_name} · {job.subject_name} · {job.page_count} pages</small>
                      <small className="block">Student pickup: {job.pickup_location || 'Campus'} · Writer: {job.writer_location || 'Campus'}</small>
                      <small className="block">Due {new Date(job.deadline_at).toLocaleString('en-IN')} · Delivery fee pool ₹{(Number(job.runner_fee_paise || 0) / 100).toFixed(2)}</small>
                    </div>
                    <button
                      className="button button-small"
                      disabled={!application.is_available || claiming === job.offer_id}
                      onClick={() => void claim(job)}
                    >
                      {claiming === job.offer_id ? 'Accepting…' : 'Accept task'} <Check size={15} />
                    </button>
                  </article>
                ))
              ) : (
                <p className="text-[13px] text-[#92978F]">No eligible pickup or return tasks are available right now.</p>
              )}
            </section>
          )}

          {/* TAB 3: MY ACTIVE TASKS & HANDOVERS */}
          {runnerTab === 'active' && (
            <section className="dashboard-list">
              <div className="list-heading">
                <h2>My Active Tasks</h2>
                <span className="pill">{filteredActiveTasks.length} ACTIVE</span>
              </div>
              {filteredActiveTasks.length ? (
                filteredActiveTasks.map(t => (
                  <article className="activity-row runner-task flex flex-col gap-3" key={t.id}>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <b>{stageLabels[t.stage]}</b>
                        <small className="block">Order {t.order_id.slice(0, 8)} · {t.orders?.pickup_location || 'Campus pickup'} · {t.orders?.status?.replaceAll('_', ' ')}</small>
                      </div>
                      <span className="status-tag">{t.status}</span>
                    </div>
                    {renderTaskVerificationControls(t)}
                  </article>
                ))
              ) : (
                <p className="text-[13px] text-[#92978F]">No active handover tasks right now.</p>
              )}
            </section>
          )}

          {/* TAB 4: PICKUP & DELIVERY HISTORY */}
          {runnerTab === 'history' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="dashboard-list">
                <div className="list-heading">
                  <h2>Pickup History</h2>
                  <span className="pill">{pickupHistory.length}</span>
                </div>
                {pickupHistory.length ? (
                  pickupHistory.map(t => (
                    <article className="activity-row flex items-center justify-between gap-3" key={t.id}>
                      <div>
                        <b>{stageLabels[t.stage]} · Order {t.order_id.slice(0, 8)}</b>
                        <small className="block">{t.orders?.pickup_location || 'Campus'} · completed {t.completed_at ? new Date(t.completed_at).toLocaleString('en-IN') : '—'}</small>
                      </div>
                      <span className="status-tag">COMPLETED</span>
                    </article>
                  ))
                ) : (
                  <p className="text-[13px] text-[#92978F]">No completed pickups yet.</p>
                )}
              </section>

              <section className="dashboard-list">
                <div className="list-heading">
                  <h2>Delivery History</h2>
                  <span className="pill">{deliveryHistory.length}</span>
                </div>
                {deliveryHistory.length ? (
                  deliveryHistory.map(t => (
                    <article className="activity-row flex items-center justify-between gap-3" key={t.id}>
                      <div>
                        <b>{stageLabels[t.stage]} · Order {t.order_id.slice(0, 8)}</b>
                        <small className="block">{t.orders?.pickup_location || 'Campus'} · completed {t.completed_at ? new Date(t.completed_at).toLocaleString('en-IN') : '—'}</small>
                      </div>
                      <span className="status-tag">COMPLETED</span>
                    </article>
                  ))
                ) : (
                  <p className="text-[13px] text-[#92978F]">No completed deliveries yet.</p>
                )}
              </section>
            </div>
          )}

          {/* TAB 5: EARNINGS & PAYOUTS */}
          {runnerTab === 'payouts' && (
            <PayoutPanel userId={user ? user.id : ''} role="runner" />
          )}

          {/* TAB 6: NOTIFICATIONS */}
          {runnerTab === 'notifications' && (
            <section className="dashboard-list">
              <div className="list-heading">
                <h2>Notifications</h2>
                <span className="pill">{unreadNotifs} UNREAD</span>
              </div>
              {notifications.length ? (
                notifications.map(n => (
                  <article className="activity-row flex items-center justify-between gap-3 flex-wrap" key={n.notification_id}>
                    <div>
                      <b><Bell size={14} className="inline mr-1" /> {n.title}</b>
                      <small className="block">{n.body}</small>
                      <small className="block">{new Date(n.created_at).toLocaleString('en-IN')}</small>
                    </div>
                    {!n.read_at ? (
                      <button className="subtle-button" type="button" onClick={() => void markRead(n.notification_id)}>
                        Mark read
                      </button>
                    ) : (
                      <span className="status-tag">READ</span>
                    )}
                  </article>
                ))
              ) : (
                <p className="text-[13px] text-[#92978F]">No notifications yet.</p>
              )}
            </section>
          )}
        </>
      )}
    </RunnerConsoleShell>
  );
}

// createStudentHandover verifyStudentHandover
function mapOrderStatusToHandoverStage(status: string): string {
  switch (status) {
    case 'submitted':
    case 'assigned':
    case 'pickup_pending':
      return 'customer_to_runner';
    case 'collected':
      return 'runner_to_writer';
    case 'ready_for_collection':
    case 'manual_ready':
      return 'writer_to_runner';
    case 'out_for_delivery':
      return 'runner_to_customer';
    default:
      return 'customer_to_runner';
  }
}

export function HandoverVerifyPage() {
  const [params] = useSearchParams();
  const order = params.get('order') || '';
  const urlStage = params.get('stage') || '';
  const [inferredStage, setInferredStage] = useState(urlStage);
  const [typedCode, setTypedCode] = useState('');
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resendStatus, setResendStatus] = useState('');

  useEffect(() => {
    if (!urlStage && order && supabase) {
      void (async () => {
        const { data } = await supabase
          .from('orders')
          .select('status')
          .eq('id', order)
          .maybeSingle();
        if (data?.status) {
          setInferredStage(mapOrderStatusToHandoverStage(data.status));
        }
      })();
    }
  }, [order, urlStage]);

  const activeStage = urlStage || inferredStage || 'customer_to_runner';

  const handleResend = () => {
    if (cooldown > 0) return;
    setCooldown(30);
    setResendStatus('New OTP code generated for sender.');
    const timer = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const verify = async () => {
    if (!supabase) return;
    const cleanCode = typedCode.trim().toUpperCase();
    if (!cleanCode) {
      setMessage('Please enter the 6-character verification OTP code.');
      return;
    }
    setLoading(true);
    setMessage('');

    const { data, error } = await supabase.rpc('verify_handover_code', {
      p_order_id: order,
      p_stage: activeStage,
      p_code: cleanCode,
    });

    setLoading(false);
    setDone(Boolean(data));
    if (data) {
      setMessage('Handover verified and recorded securely.');
      void triggerOrderLifecycleEmail(supabase, order, handoverStageToEmailEvent(activeStage));
    } else {
      const raw = error?.message || '';
      setMessage(mapHandoverErrorMessage(raw) || 'The OTP code is invalid, expired, or already used. Ask the sender for a new code.');
    }
  };

  return (
    <div className="section-wrap page-frame">
      <div className="eyebrow">ECHO HANDOVER / VERIFIED STEP</div>
      <h1>Confirm this<br /><span>handover.</span></h1>
      <p className="page-intro">{stageLabels[activeStage] || 'Campus handover'}</p>

      <section className="dashboard-list" style={{ gap: '16px', maxWidth: '520px' }}>
        <p>The one-time code expires after 10 minutes. Sign in as an authorized participant in this order before confirming.</p>

        <div style={{ background: '#181A16', padding: '16px', borderRadius: '12px', border: '1px solid #282C24', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600, color: '#C6FFA0', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Enter Handover OTP Code
          </label>
          <input
            type="text"
            className="input-field"
            placeholder="Enter 6-digit OTP code"
            value={typedCode}
            onChange={(e) => setTypedCode(e.target.value.toUpperCase())}
            disabled={done || loading}
            style={{
              fontSize: '20px',
              fontFamily: 'monospace',
              letterSpacing: '3px',
              padding: '12px',
              background: '#0F100D',
              color: '#FFFFFF',
              border: '1px solid #383D33',
              borderRadius: '8px',
              width: '100%',
              textAlign: 'center',
            }}
          />
          <span style={{ fontSize: '11px', color: '#92978F' }}>
            Ask the initiating sender to present the in-app code displayed on their screen.
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: '#92978F' }}>
            {resendStatus || 'Didn\'t receive code?'}
          </span>
          <button
            type="button"
            className="button secondary"
            disabled={cooldown > 0 || done}
            onClick={handleResend}
            style={{ padding: '6px 12px', fontSize: '12px' }}
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
          </button>
        </div>

        <button
          className="button"
          disabled={!order || !typedCode.trim() || done || loading}
          onClick={() => void verify()}
          style={{ width: '100%', justifyContent: 'center', marginTop: '8px' }}
        >
          {done ? 'Handover recorded' : loading ? 'Verifying OTP...' : 'Verify handover'} <Check />
        </button>

        {message && (
          <div
            className="inline-message"
            role="status"
            style={{
              padding: '12px',
              borderRadius: '8px',
              background: done ? 'rgba(198, 255, 160, 0.1)' : 'rgba(255, 100, 100, 0.1)',
              border: `1px solid ${done ? '#C6FFA0' : '#FF6464'}`,
              color: done ? '#C6FFA0' : '#FF6464',
            }}
          >
            {message}
          </div>
        )}
      </section>
    </div>
  );
}

export function AdminWorkspace() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [adminSection, setAdminSection] = useState<AdminConsoleSection>('dashboard');
  const [userSubTab, setUserSubTab] = useState<'all' | 'subadmin' | 'students' | 'writers' | 'runners'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<AdminAnalyticsData | null>(null);
  const [dateRangeDays, setDateRangeDays] = useState<number>(30);
  const [adminSearchQuery, setAdminSearchQuery] = useState<string>('');
  const [directoryUsers, setDirectoryUsers] = useState<AdminDirectoryUser[]>([]);
  const [selectedHistoryUserId, setSelectedHistoryUserId] = useState<string | null>(null);
  const [selectedHistoryTab, setSelectedHistoryTab] = useState<'overview' | 'orders' | 'payments' | 'wallet' | 'services'>('overview');
  const [allWriters, setAllWriters] = useState<any[]>([]);
  const [allRunners, setAllRunners] = useState<any[]>([]);
  const [runnerHistory, setRunnerHistory] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [orderAssignments, setOrderAssignments] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [payerProfiles, setPayerProfiles] = useState<Record<string, any>>({});
  const [orderPaidTotals, setOrderPaidTotals] = useState<Record<string, number>>({});
  const [paymentError, setPaymentError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [quotes, setQuotes] = useState<Record<string, string>>({});
  const [offers, setOffers] = useState<Record<string, string>>({});
  const [runnerIds, setRunnerIds] = useState<Record<string, string>>({});
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [orderPage, setOrderPage] = useState(1);
  const [ruleRows, setRuleRows] = useState<any[]>([]);
  const [orderOffers, setOrderOffers] = useState<any[]>([]);
  const [runnerJobs, setRunnerJobs] = useState<any[]>([]);
  const [runnerTasks, setRunnerTasks] = useState<any[]>([]);
  const [handovers, setHandovers] = useState<any[]>([]);
  const [cancellationRequests, setCancellationRequests] = useState<any[]>([]);
  const [timeline, setTimeline] = useState<any[]>([]);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setLoadError('');
    const [wAll, rAll, o, rHistory, p, fo, rj, rt, he, cr, paid, analyticsRes] = await Promise.all([
      supabase.from('writer_applications').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('delivery_partner_applications').select('*').order('created_at', { ascending: false }).limit(500),
      supabase
        .from('orders')
        .select('id,status,page_count,deadline_at,final_quote,total_amount_paise,service_subtotal_paise,platform_commission_paise,runner_fee_paise,writer_earning_paise,payment_mode,cod_approved,customer_id,created_at,pickup_location')
        .order('created_at', { ascending: false })
        .limit(500),
      supabase.from('application_review_events').select('id,application_id,previous_status,new_status,reason,created_at,admin_id').order('created_at', { ascending: false }).limit(500),
      supabase.from('pricing_rules').select('*').order('rule_key'),
      supabase.from('order_offers').select('id,order_id,expires_at,status').in('status', ['offered', 'expired']).order('expires_at').limit(100),
      supabase.from('runner_job_offers').select('id,order_id,runner_id,job_phase,status,created_at,claimed_at').order('created_at', { ascending: false }).limit(300),
      supabase.from('runner_tasks').select('id,order_id,runner_id,stage,status,assigned_at,completed_at').order('assigned_at', { ascending: false }).limit(500),
      supabase.from('handover_events').select('id,order_id,stage,actor_id,verification_method,verified_at').order('verified_at', { ascending: false }).limit(300),
      supabase.from('cancellation_requests').select('id,order_id,reason,requested_at,status').eq('status', 'requested').order('requested_at').limit(50),
      supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.rpc('admin_platform_analytics', { p_days: dateRangeDays }),
    ]);

    const failures = [wAll, rAll, o, rHistory, p, fo, rj, rt, he, cr, paid].filter(x => x.error);
    if (failures.length) {
      setLoadError(`Admin records could not all be loaded: ${failures.map(x => x.error?.message || 'Unknown query error').slice(0, 3).join(' · ')}`);
    }

    setAllWriters(wAll.data ?? []);
    setAllRunners(rAll.data ?? []);
    setOrders(o.data ?? []);
    setRunnerHistory(rHistory.data ?? []);
    setRuleRows(p.data ?? []);
    setOrderOffers(fo.data ?? []);
    setRunnerJobs(rj.data ?? []);
    setRunnerTasks(rt.data ?? []);
    setHandovers(he.data ?? []);
    setCancellationRequests(cr.data ?? []);
    setPayments(paid.data ?? []);
    if (analyticsRes.data) setAnalyticsData(analyticsRes.data);

    // Preload directory users so Universal Admin Search works from any tab immediately
    supabase.rpc('admin_list_all_users', { p_search: '', p_limit: 500, p_offset: 0 }).then(({ data, error }) => {
      if (!error && Array.isArray(data)) {
        setDirectoryUsers(data as AdminDirectoryUser[]);
      } else {
        supabase!.rpc('admin_list_students', { p_limit: 300, p_offset: 0 }).then(({ data: legacy }) => {
          if (!Array.isArray(legacy)) return;
          setDirectoryUsers(
            legacy.map((s: any, idx: number) => ({
              user_id: String(s.user_id),
              echo_member_id: s.echo_member_id || `TMP-${1001 + idx}`,
              full_name: String(s.full_name || 'Student'),
              email: String(s.email || ''),
              phone: String(s.phone || ''),
              roles: ['student'],
              auth_providers: [],
              order_count: Number(s.order_count || 0),
              paid_total_paise: 0,
              wallet_balance_paise: 0,
              last_sign_in_at: s.last_order_at || null,
              created_at: s.created_at,
            })),
          );
        });
      }
    });

    const customerIds = [...new Set([...(paid.data ?? []), ...(o.data ?? [])].map((x: any) => x.customer_id).filter(Boolean))];
    const orderIds = (o.data ?? []).map((x: any) => x.id);

    const [profiles, cod, orderPayments, events, assigns] = await Promise.all([
      customerIds.length ? supabase.from('profiles').select('id,full_name,phone').in('id', customerIds) : Promise.resolve({ data: [], error: null }),
      orderIds.length ? supabase.from('cod_collections').select('order_id,amount_paise').in('order_id', orderIds) : Promise.resolve({ data: [], error: null }),
      orderIds.length ? supabase.from('payments').select('order_id,amount_paise,status').in('order_id', orderIds) : Promise.resolve({ data: [], error: null }),
      orderIds.length
        ? supabase.from('marketplace_order_events').select('id,order_id,actor_id,event_type,event_details,created_at').in('order_id', orderIds).order('created_at', { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      orderIds.length ? supabase.from('order_assignments').select('order_id,writer_id').in('order_id', orderIds) : Promise.resolve({ data: [], error: null }),
    ]);

    const secondaryErrors = [profiles.error, cod.error, orderPayments.error, events.error, assigns.error].filter(Boolean);
    if (secondaryErrors.length) {
      setLoadError(`Admin details could not all be loaded: ${secondaryErrors.map((x: any) => x.message).slice(0, 3).join(' · ')}`);
    }

    setPaymentError(paid.error || profiles.error || cod.error || orderPayments.error ? 'Payment or payer details could not be loaded. Check administrator access and refresh.' : '');
    setPayerProfiles((profiles.data ?? []).reduce((map: any, profile: any) => ({ ...map, [profile.id]: profile }), {}));
    setOrderAssignments(assigns.data ?? []);

    const paidTotals: Record<string, number> = {};
    (orderPayments.data ?? [])
      .filter((x: any) => x.status === 'captured')
      .forEach((x: any) => { paidTotals[x.order_id] = (paidTotals[x.order_id] ?? 0) + Number(x.amount_paise || 0); });
    (cod.data ?? []).forEach((x: any) => { paidTotals[x.order_id] = (paidTotals[x.order_id] ?? 0) + Number(x.amount_paise || 0); });
    setOrderPaidTotals(paidTotals);
    setTimeline(events.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const sync = startCoalescedWorkspaceSync({ onSync: () => void load(), pollIntervalMs: 30000, debounceMs: 400 });
    const onMarketplaceRefresh = () => sync.schedule(100);
    window.addEventListener('echo:marketplace-refresh', onMarketplaceRefresh);
    if (!supabase) {
      return () => {
        window.removeEventListener('echo:marketplace-refresh', onMarketplaceRefresh);
        sync.cleanup();
      };
    }
    const client = supabase;
    const channel = client
      .channel(createRealtimeTopic('admin-marketplace-dashboard'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_partner_applications' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'writer_applications' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'runner_job_offers' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'runner_tasks' }, () => sync.schedule())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'handover_events' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cancellation_requests' }, () => sync.schedule())
      .subscribe();
    return () => {
      window.removeEventListener('echo:marketplace-refresh', onMarketplaceRefresh);
      sync.cleanup();
      void client.removeChannel(channel);
    };
  }, [load]);

  const quote = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('admin_quote_order', { p_order_id: id, p_quote: Number(quotes[id]) });
    setMessage(error?.message || 'Quote saved. The customer can review and confirm it before work begins.');
    if (!error) {
      void triggerOrderLifecycleEmail(supabase, id, 'quote_ready');
      void load();
    }
  };

  const offer = async (id: string) => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc('admin_offer_order', {
      p_order_id: id,
      p_writer_id: offers[id],
      p_expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    });
    setMessage(error?.message || `Offer ${String(data).slice(0, 8)} sent.`);
    if (!error) void load();
  };

  const assignRunner = async (id: string, stage: string) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('admin_assign_runner', { p_order_id: id, p_runner_id: runnerIds[id], p_stage: stage });
    setMessage(error?.message || `${stageLabels[stage]} task assigned.`);
    if (!error) {
      void triggerOrderLifecycleEmail(supabase, id, 'runner_assigned');
      void load();
    }
  };

  const markDisputed = async (id: string) => {
    if (!supabase) return;
    const reason = window.prompt('Enter dispute reason:');
    if (!reason || !reason.trim()) return;
    const { error } = await supabase.rpc('admin_set_order_disputed', { p_order_id: id, p_reason: reason.trim() });
    setMessage(error?.message || 'Order marked as disputed.');
    if (!error) void load();
  };

  const setRunnerStatus = async (userId: string, status: 'active' | 'suspended') => {
    if (!supabase) return;
    const reason = status === 'suspended' ? window.prompt('Reason for suspending this runner?') : '';
    if (status === 'suspended' && reason === null) return;
    const { error } = await supabase.rpc('admin_set_runner_operational_status', {
      p_runner_id: userId,
      p_status: status,
      p_reason: reason || null,
    });
    setMessage(error?.message || `Runner marked ${status}.`);
    if (!error) void load();
  };

  const saveRule = async (r: any) => {
    if (!supabase) return;
    const { error } = await supabase
      .from('pricing_rules')
      .update({ amount_per_page: r.amount_per_page, min_percent: r.min_percent, max_percent: r.max_percent, active: r.active })
      .eq('rule_key', r.rule_key);
    setMessage(error?.message || 'Pricing rule saved.');
  };

  const handleAdminSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(navigate);
    } finally {
      setSigningOut(false);
    }
  };

  const approvedWriters = latestApplicationsByUser(allWriters.filter(x => x.status === 'approved'));
  const approvedRunners = latestApplicationsByUser(allRunners.filter(x => x.status === 'approved'));
  const pendingReviewCount =
    allWriters.filter(x => ['pending_verification', 'pending_review'].includes(x.status)).length +
    allRunners.filter(x => isRunnerPendingStatus(x.status)).length;

  const activeOrders = orders.filter(o => !['completed', 'cancelled', 'expired'].includes(o.status)).length;
  const completedOrders = orders.filter(o => o.status === 'completed').length;
  const disputedOrdersCount = orders.filter(o => o.status === 'disputed').length;
  const pendingQuotesCount = orders.filter(o => o.status === 'submitted').length;
  const now = Date.now();
  const urgentOrders = orders.filter(o => !['completed', 'cancelled', 'expired'].includes(o.status) && new Date(o.deadline_at).getTime() < now);
  const urgentOffers = orderOffers.filter(o => o.status === 'expired' || new Date(o.expires_at).getTime() <= now + 24 * 60 * 60 * 1000);

  const filteredOrders = useMemo(() => {
    const q = adminSearchQuery.trim().toLowerCase();
    return orders.filter(o => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      const profile = payerProfiles[o.customer_id];
      return [o.id, o.status, o.pickup_location, profile?.full_name, profile?.phone]
        .filter(Boolean)
        .some(val => String(val).toLowerCase().includes(q));
    });
  }, [orders, orderStatusFilter, adminSearchQuery, payerProfiles]);

  useEffect(() => { setOrderPage(1); }, [orderStatusFilter, adminSearchQuery]);
  const orderPageSize = 15;
  const orderPages = Math.max(1, Math.ceil(filteredOrders.length / orderPageSize));
  const currentOrderPage = Math.min(orderPage, orderPages);
  const visibleOrders = filteredOrders.slice((currentOrderPage - 1) * orderPageSize, currentOrderPage * orderPageSize);
  const selectedOrder = selectedOrderId ? orders.find(o => o.id === selectedOrderId) || null : null;

  const exportOrdersCsv = () => {
    const rows = [
      ['order_id', 'status', 'student', 'phone', 'pages', 'final_quote_inr', 'total_paise', 'paid_paise', 'cod_approved', 'pickup_location', 'deadline_at', 'created_at'],
      ...filteredOrders.map(o => [
        o.id,
        o.status,
        payerProfiles[o.customer_id]?.full_name || String(o.customer_id).slice(0, 8),
        payerProfiles[o.customer_id]?.phone || '',
        o.page_count,
        o.final_quote ?? '',
        o.total_amount_paise ?? '',
        orderPaidTotals[o.id] ?? 0,
        o.cod_approved ? 'yes' : 'no',
        o.pickup_location || '',
        o.deadline_at,
        o.created_at,
      ]),
    ];
    const csv = rows.map(row => row.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `echo-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openOrderDetail = (orderId: string) => {
    setSelectedOrderId(orderId);
    setAdminSection('orders');
  };

  const paidOrdersCount = orders.filter(o => (orderPaidTotals[o.id] ?? 0) > 0).length;
  const completionRatePct = orders.length ? Math.round((completedOrders / orders.length) * 100) : 0;

  const universalQuery = adminSearchQuery.trim().toLowerCase();
  const universalUsers = universalQuery.length >= 2
    ? directoryUsers
      .filter(u =>
        [u.echo_member_id, u.full_name, u.email, u.phone, u.user_id]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(universalQuery)),
      )
      .slice(0, 5)
    : [];
  const universalOrders = universalQuery.length >= 2
    ? orders
      .filter(o => {
        const payer = payerProfiles[o.customer_id];
        return [o.id, o.status, o.pickup_location, payer?.full_name, payer?.phone]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(universalQuery));
      })
      .slice(0, 5)
    : [];
  const universalPayments = universalQuery.length >= 2
    ? payments
      .filter(p =>
        [p.cashfree_order_id, p.cf_payment_id, p.order_id, p.status]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(universalQuery)),
      )
      .slice(0, 4)
    : [];

  const universalSearchResults = universalQuery.length >= 2 ? (
    <div
      role="listbox"
      aria-label="Universal search results"
      className="fixed sm:absolute top-[74px] sm:top-[calc(100%+8px)] left-3 right-3 sm:left-auto sm:right-0 sm:w-[440px] max-h-[70vh] overflow-y-auto z-[90] rounded-[14px] bg-[#121412] border border-[#343834] shadow-2xl p-2 flex flex-col gap-2"
    >
      {universalUsers.length === 0 && universalOrders.length === 0 && universalPayments.length === 0 ? (
        <div className="p-4 text-center text-[12.5px] text-[#92978F]">
          No users, orders, or payments matched “{adminSearchQuery.trim()}”.
        </div>
      ) : (
        <>
          {universalUsers.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#92978F]">Users &amp; Logins ({universalUsers.length})</span>
              {universalUsers.map(u => (
                <button
                  key={u.user_id}
                  type="button"
                  onClick={() => {
                    setSelectedHistoryTab('overview');
                    setSelectedHistoryUserId(u.user_id);
                    setAdminSearchQuery('');
                  }}
                  className="w-full text-left px-3 py-2 !min-h-[42px] rounded-[10px] bg-transparent hover:bg-[#1E221D] border-0 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <b className="block text-[12.5px] text-[#F5F5F0] truncate">{u.full_name}</b>
                    <small className="block text-[11px] text-[#92978F] truncate">{u.email || u.phone || u.user_id}</small>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/35 font-mono-code text-[10px] font-bold text-[#D7FF81] shrink-0">
                    {u.echo_member_id}
                  </span>
                </button>
              ))}
            </div>
          )}

          {universalOrders.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-[#252925] pt-1.5">
              <span className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#92978F]">Orders ({universalOrders.length})</span>
              {universalOrders.map(o => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    openOrderDetail(String(o.id));
                    setAdminSearchQuery('');
                  }}
                  className="w-full text-left px-3 py-2 !min-h-[42px] rounded-[10px] bg-transparent hover:bg-[#1E221D] border-0 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <b className="block font-mono-code text-[12.5px] text-[#F5F5F0]">#{String(o.id).slice(0, 8).toUpperCase()}</b>
                    <small className="block text-[11px] text-[#92978F] truncate">
                      {payerProfiles[o.customer_id]?.full_name || 'Student'} · {o.page_count} pages · {o.final_quote ? `₹${o.final_quote}` : 'Unquoted'}
                    </small>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[10px] font-bold uppercase text-[#D7FF81] shrink-0">
                    {String(o.status).replaceAll('_', ' ')}
                  </span>
                </button>
              ))}
            </div>
          )}

          {universalPayments.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-[#252925] pt-1.5">
              <span className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#92978F]">Payments ({universalPayments.length})</span>
              {universalPayments.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (p.customer_id) {
                      setSelectedHistoryTab('payments');
                      setSelectedHistoryUserId(String(p.customer_id));
                    } else if (p.order_id) {
                      openOrderDetail(String(p.order_id));
                    }
                    setAdminSearchQuery('');
                  }}
                  className="w-full text-left px-3 py-2 !min-h-[42px] rounded-[10px] bg-transparent hover:bg-[#1E221D] border-0 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <b className="block font-mono-code text-[12.5px] text-[#B6F20D]">
                      ₹{(Number(p.amount_paise || 0) / 100).toFixed(2)} · {p.status}
                    </b>
                    <small className="block text-[11px] font-mono-code text-[#92978F] truncate">
                      {p.cf_payment_id || p.cashfree_order_id || `#${String(p.order_id || '').slice(0, 8).toUpperCase()}`}
                    </small>
                  </div>
                  <span className="text-[10.5px] text-[#D7FF81] font-semibold shrink-0">History →</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  ) : null;

  return (
    <AdminConsoleShell
      activeSection={adminSection}
      onSelectSection={sec => {
        setAdminSection(sec);
        if (sec !== 'orders') setSelectedOrderId(null);
      }}
      searchQuery={adminSearchQuery}
      onSearchChange={setAdminSearchQuery}
      universalSearchResults={universalSearchResults}
      dateRangeDays={dateRangeDays}
      onDateRangeChange={setDateRangeDays}
      loading={loading}
      onRefresh={() => void load()}
      onSignOut={() => void handleAdminSignOut()}
      signingOut={signingOut}
      adminEmail={user?.email || 'admin@echoscribe.shop'}
      badges={{
        orders: activeOrders,
        users: pendingReviewCount,
        quality: cancellationRequests.length + disputedOrdersCount,
      }}
    >
      {loadError && (
        <div className="inline-message" role="alert">
          <span>{loadError}</span>
          <button className="subtle-button" type="button" onClick={() => void load()}>Retry dashboard data</button>
        </div>
      )}

      {message && (
        <div className="inline-message" role="status">
          <span>{message}</span>
          <button type="button" className="subtle-button" onClick={() => setMessage('')}>Dismiss</button>
        </div>
      )}

      {/* ================================================================
          SECTION 1: DASHBOARD OVERVIEW
          ================================================================ */}
      {adminSection === 'dashboard' && (
        <>
          {/* Quick Actions & Priority Alerts Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="button button-small"
                onClick={() => {
                  setOrderStatusFilter('submitted');
                  setAdminSection('orders');
                }}
              >
                Quote Pending ({pendingQuotesCount})
              </button>
              <button
                type="button"
                className="subtle-button"
                onClick={() => {
                  setUserSubTab('runners');
                  setAdminSection('users');
                }}
              >
                Review Applications ({pendingReviewCount})
              </button>
              <button
                type="button"
                className="subtle-button"
                onClick={() => setAdminSection('quality')}
              >
                Cancellations &amp; Disputes ({cancellationRequests.length + disputedOrdersCount})
              </button>
              <button
                type="button"
                className="subtle-button"
                onClick={() => setAdminSection('mentorship')}
              >
                Manage Mentorship
              </button>
              <button
                type="button"
                className="subtle-button"
                onClick={() => setAdminSection('marketing')}
              >
                Broadcast Message
              </button>
            </div>

            {(urgentOrders.length > 0 || urgentOffers.length > 0 || cancellationRequests.length > 0) && (
              <button
                type="button"
                onClick={() => setAdminSection(cancellationRequests.length > 0 ? 'quality' : 'orders')}
                className="px-3.5 py-2 rounded-full bg-[#332408] text-[#FCD34D] border border-[#F59E0B]/40 text-[12px] font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <AlertTriangle size={14} />
                <span>
                  {urgentOrders.length} overdue deadline · {urgentOffers.length} expiring offer · {cancellationRequests.length} cancel req
                </span>
              </button>
            )}
          </div>

          <MetricCardsRow
            analytics={analyticsData}
            pendingActionsCount={pendingReviewCount + pendingQuotesCount + cancellationRequests.length}
            totalOrdersCount={orders.length}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2">
              <RevenueTrendChart
                orders={orders}
                payments={payments}
                dateRangeDays={dateRangeDays}
                onChangeDays={setDateRangeDays}
              />
            </div>
            <div className="lg:col-span-1">
              <OrderPipelinePanel
                orders={orders}
                onSelectStageFilter={st => {
                  setOrderStatusFilter(st);
                  setAdminSection('orders');
                }}
              />
            </div>
          </div>

          {/* Recent Orders Card Table */}
          <section className="rounded-[16px] bg-[#171817] border border-[#343834] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#343834] flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Recent Orders</h2>
                <p className="text-[12px] text-[#92978F] m-0 mt-0.5">Live marketplace orders · click Inspect for 4-panel details &amp; assignment</p>
              </div>
              <button type="button" className="subtle-button" onClick={() => setAdminSection('orders')}>
                View all orders ({orders.length}) <ArrowUpRight size={15} />
              </button>
            </div>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Order ID</th>
                    <th>Student</th>
                    <th>Pages &amp; Deadline</th>
                    <th>Quote / Paid</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.slice(0, 8).map(o => {
                    const cust = payerProfiles[o.customer_id];
                    const paid = orderPaidTotals[o.id] ?? 0;
                    return (
                      <tr key={o.id}>
                        <td className="font-mono-code font-semibold text-[#F5F5F0]">#{String(o.id).slice(0, 8).toUpperCase()}</td>
                        <td>
                          <span className="font-semibold block">{cust?.full_name || `Student ${String(o.customer_id).slice(0, 8)}`}</span>
                          <span className="text-[11px] text-[#92978F]">{o.pickup_location || 'Campus'}</span>
                        </td>
                        <td>
                          <span className="font-mono-code block">{o.page_count} pages</span>
                          <span className="text-[11px] text-[#92978F]">Due {new Date(o.deadline_at).toLocaleDateString('en-IN')}</span>
                        </td>
                        <td className="font-mono-code">
                          <span className="block">{o.final_quote ? `₹${o.final_quote}` : 'Unquoted'}</span>
                          {paid > 0 && <span className="text-[11px] text-[#86EFAC]">Paid {formatMoneyInr(paid)}</span>}
                        </td>
                        <td>
                          <span className={orderStatusBadgeClass(o.status)}>
                            {String(o.status).replaceAll('_', ' ')}
                          </span>
                        </td>
                        <td>
                          <button type="button" className="subtle-button" onClick={() => openOrderDetail(o.id)}>
                            <Eye size={14} /> Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredOrders.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center text-[#92978F] py-8">No orders match your current search.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ================================================================
          SECTION 1B: AI OPERATIONS AGENT
          ================================================================ */}
      {adminSection === 'agent' && (
        <AdminAgentConsole
          orders={orders}
          payments={payments}
          cancellations={cancellationRequests}
          pendingWriters={allWriters.filter(x => ['pending_review', 'pending_verification'].includes(x.status)).length}
          pendingRunners={allRunners.filter(x => isRunnerPendingStatus(x.status)).length}
          onNavigateSection={sec => {
            setAdminSection(sec);
            if (sec !== 'orders') setSelectedOrderId(null);
          }}
          onRefreshDashboard={() => void load()}
        />
      )}

      {/* ================================================================
          SECTION 2: ORDER MANAGEMENT (4-Panel Detail + Orders Table + Tasks)
          ================================================================ */}
      {adminSection === 'orders' && (
        <>
          {selectedOrder && (
            <AdminOrderDetailPanel
              order={selectedOrder}
              customerProfile={payerProfiles[selectedOrder.customer_id]}
              paidPaise={orderPaidTotals[selectedOrder.id] ?? 0}
              approvedWriters={approvedWriters}
              approvedRunners={approvedRunners}
              orderAssignments={orderAssignments}
              runnerTasks={runnerTasks}
              handovers={handovers}
              timelineEvents={timeline}
              quoteValue={quotes[selectedOrder.id] || ''}
              offerWriterId={offers[selectedOrder.id] || ''}
              runnerId={runnerIds[selectedOrder.id] || ''}
              onQuoteChange={val => setQuotes(q => ({ ...q, [selectedOrder.id]: val }))}
              onOfferWriterChange={val => setOffers(q => ({ ...q, [selectedOrder.id]: val }))}
              onRunnerIdChange={val => setRunnerIds(q => ({ ...q, [selectedOrder.id]: val }))}
              onSaveQuote={() => void quote(selectedOrder.id)}
              onOfferWriter={() => void offer(selectedOrder.id)}
              onAssignRunner={stage => void assignRunner(selectedOrder.id, stage)}
              onFlagDispute={() => void markDisputed(selectedOrder.id)}
              onClose={() => setSelectedOrderId(null)}
              onMessage={setMessage}
              onReload={() => void load()}
            />
          )}

          <section className="rounded-[16px] bg-[#171817] border border-[#343834] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#343834] flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="eyebrow">ORDERS / ALL STAGES</span>
                <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
                  Order Management ({filteredOrders.length})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter orders by status"
                  value={orderStatusFilter}
                  onChange={e => setOrderStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses ({orders.length})</option>
                  {['submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery', 'completed', 'cancellation_requested', 'disputed', 'cancelled', 'expired'].map(st => (
                    <option key={st} value={st}>{st.replaceAll('_', ' ')}</option>
                  ))}
                </select>
                <button type="button" className="subtle-button" onClick={exportOrdersCsv}>
                  <Download size={15} /> Export CSV
                </button>
              </div>
            </div>

            <div className="p-4 flex flex-col gap-3">
              {visibleOrders.length ? (
                visibleOrders.map(o => {
                  const isSelected = selectedOrderId === o.id;
                  return (
                    <article
                      key={o.id}
                      className={`p-4 rounded-[14px] border flex flex-col gap-3 transition-colors ${
                        isSelected ? 'bg-[#263500]/30 border-[#B6F20D]' : 'bg-[#222522] border-[#343834]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <b className="font-mono-code text-[14px] text-[#F5F5F0]">
                              Order #{o.id.slice(0, 8).toUpperCase()}
                            </b>
                            <span className={orderStatusBadgeClass(o.status)}>
                              {o.status.replaceAll('_', ' ')}
                            </span>
                            {o.cod_approved && <span className="adm-badge adm-badge-lime">Pay on delivery approved</span>}
                          </div>
                          <small className="text-[12px] text-[#92978F] block mt-1">
                            Customer {payerProfiles[o.customer_id]?.full_name || String(o.customer_id).slice(0, 8)} · {o.page_count} pages · due{' '}
                            {new Date(o.deadline_at).toLocaleString('en-IN')}
                            {o.final_quote ? ` · quote ₹${o.final_quote}` : ''}
                            {orderPaidTotals[o.id] ? ` · paid ${formatMoneyInr(orderPaidTotals[o.id])}` : ''}
                          </small>
                        </div>

                        <button
                          type="button"
                          className="button button-small"
                          onClick={() => openOrderDetail(o.id)}
                        >
                          <Eye size={14} /> {isSelected ? 'Viewing 4 Panels' : 'Inspect 4 Panels'}
                        </button>
                      </div>

                      <AdminCodControls order={o} onMessage={setMessage} onUpdate={() => void load()} />

                      {(o.status === 'submitted' || o.status === 'quoted') && (
                        <div className="handover-controls">
                          <input
                            aria-label="Final quote"
                            type="number"
                            min="1"
                            step="0.01"
                            placeholder="Set final quote"
                            value={quotes[o.id] || ''}
                            onChange={e => setQuotes(q => ({ ...q, [o.id]: e.target.value }))}
                          />
                          <button className="subtle-button" type="button" onClick={() => void quote(o.id)}>Save quote</button>
                        </div>
                      )}

                      {['quote_confirmed', 'matching'].includes(o.status) && (
                        <div className="handover-controls admin-writer-controls">
                          <select aria-label="Approved writer" value={offers[o.id] || ''} onChange={e => setOffers(q => ({ ...q, [o.id]: e.target.value }))}>
                            <option value="">Select writer</option>
                            {approvedWriters.map(x => (
                              <option key={x.user_id} value={x.user_id}>{x.full_name || x.user_id.slice(0, 8)}</option>
                            ))}
                          </select>
                          <button className="subtle-button" type="button" disabled={!offers[o.id]} onClick={() => void offer(o.id)}>Offer to writer</button>
                        </div>
                      )}

                      {['assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery'].includes(o.status) && (
                        <div className="handover-controls">
                          <select aria-label="Approved runner" value={runnerIds[o.id] || ''} onChange={e => setRunnerIds(q => ({ ...q, [o.id]: e.target.value }))}>
                            <option value="">Select active runner</option>
                            {approvedRunners
                              .filter(x => x.operational_status === 'active')
                              .map(x => (
                                <option key={x.user_id} value={x.user_id}>{x.full_name || x.user_id.slice(0, 8)}</option>
                              ))}
                          </select>
                          {stages.map(s => (
                            <button className="subtle-button" type="button" key={s} disabled={!runnerIds[o.id]} onClick={() => void assignRunner(o.id, s)}>
                              {stageLabels[s]}
                            </button>
                          ))}
                        </div>
                      )}

                      {['assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery', 'completed'].includes(o.status) && (
                        <div className="handover-controls">
                          <button className="subtle-button" type="button" onClick={() => void markDisputed(o.id)}>Flag dispute</button>
                        </div>
                      )}
                    </article>
                  );
                })
              ) : (
                <p className="text-[13px] text-[#92978F] py-6 text-center">No orders match this filter.</p>
              )}

              {orderPages > 1 && (
                <div className="admin-pagination">
                  <button type="button" className="subtle-button" disabled={currentOrderPage <= 1} onClick={() => setOrderPage(p => Math.max(1, p - 1))}>
                    Previous
                  </button>
                  <span>Page {currentOrderPage} of {orderPages}</span>
                  <button type="button" className="subtle-button" disabled={currentOrderPage >= orderPages} onClick={() => setOrderPage(p => Math.min(orderPages, p + 1))}>
                    Next
                  </button>
                </div>
              )}
            </div>
          </section>

          <AdminTasksOperationsPanel
            runnerJobs={runnerJobs}
            runnerTasks={runnerTasks}
            handovers={handovers}
            loading={loading}
            error={loadError}
            onRetry={() => void load()}
          />
        </>
      )}

      {/* ================================================================
          SECTION 3: USER MANAGEMENT (Students, Writers, Runners)
          ================================================================ */}
      {adminSection === 'users' && (
        <>
          <div className="finance-tabs">
            {([
              ['all', `All People (${approvedWriters.length + approvedRunners.length} workers)`],
              ['subadmin', 'Sub-Admin & Roles'],
              ['runners', `Runners (${allRunners.length})`],
              ['writers', `Writers (${allWriters.length})`],
              ['students', 'Student Directory'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={userSubTab === key ? 'active' : ''}
                onClick={() => setUserSubTab(key as any)}
              >
                {label}
              </button>
            ))}
          </div>

          {(userSubTab === 'all' || userSubTab === 'subadmin') && (
            <AdminSubAdminRoleManagementPanel onMessage={setMessage} />
          )}

          {(userSubTab === 'all' || userSubTab === 'runners') && (
            <AdminRunnerApplicationsPanel
              applications={allRunners}
              reviewHistory={runnerHistory}
              loading={loading}
              error={loadError}
              onRetry={() => void load()}
              onChanged={() => void load()}
              onMessage={setMessage}
            />
          )}

          {(userSubTab === 'all' || userSubTab === 'writers') && (
            <AdminWriterApplicationsPanel
              applications={allWriters}
              loading={loading}
              error={loadError}
              onRetry={() => void load()}
              onChanged={() => void load()}
              onMessage={setMessage}
            />
          )}

          {(userSubTab === 'all' || userSubTab === 'writers' || userSubTab === 'runners') && (
            <section className="dashboard-list admin-team-section">
              <div className="admin-section-heading">
                <div>
                  <span className="eyebrow">PEOPLE / APPROVED ROSTER</span>
                  <h2>Campus team (Approved Writers &amp; Runners)</h2>
                </div>
                <span className="pill pill-success">{approvedWriters.length + approvedRunners.length} APPROVED</span>
              </div>
              <div className="admin-team-list">
                {[
                  ...(userSubTab === 'runners' ? [] : approvedWriters.map((person: any) => ({ ...person, kind: 'writer' as const }))),
                  ...(userSubTab === 'writers' ? [] : approvedRunners.map((person: any) => ({ ...person, kind: 'runner' as const }))),
                ].map(person => (
                  <TeamMemberCard
                    key={`${person.kind}-${person.user_id}`}
                    person={person}
                    kind={person.kind}
                    onOperationalStatusChange={setRunnerStatus}
                  />
                ))}
                {approvedWriters.length + approvedRunners.length === 0 && (
                  <p className="admin-empty">No approved campus team members yet.</p>
                )}
              </div>
            </section>
          )}

          {(userSubTab === 'all' || userSubTab === 'students') && (
            <AdminUserDirectoryPanel
              onSelectUser={uid => {
                setSelectedHistoryTab('overview');
                setSelectedHistoryUserId(uid);
              }}
              onUsersLoaded={setDirectoryUsers}
            />
          )}
        </>
      )}

      {/* ================================================================
          SECTION 4: FINANCE (Payments, Control Room, Payouts, Cashfree)
          ================================================================ */}
      {adminSection === 'finance' && (
        <>
          <section className="dashboard-list admin-payments-section">
            <div className="admin-section-heading">
              <div>
                <span className="eyebrow">FINANCE / CUSTOMER COLLECTIONS</span>
                <h2>Payment history</h2>
              </div>
              <button className="subtle-button" type="button" onClick={() => void load()}>
                <RefreshCw size={15} /> Refresh payments
              </button>
            </div>
            {paymentError ? (
              <p role="status">{paymentError}</p>
            ) : payments.length ? (
              payments.map(payment => (
                <article className="activity-row admin-payment-row" key={payment.id}>
                  <div>
                    <b>
                      Order {String(payment.order_id).slice(0, 8)} ·{' '}
                      {new Intl.NumberFormat('en-IN', { style: 'currency', currency: payment.currency || 'INR' }).format(Number(payment.amount_paise || 0) / 100)}
                    </b>
                    <small>
                      {String(payment.payment_type).replaceAll('_', ' ')} · {payment.status}
                      {payment.payment_method ? ` · ${payment.payment_method}` : ''} ·{' '}
                      {payment.captured_at
                        ? `captured ${new Date(payment.captured_at).toLocaleString('en-IN')}`
                        : `created ${new Date(payment.created_at).toLocaleString('en-IN')}`}
                    </small>
                    <small>
                      Paid by {payerProfiles[payment.customer_id]?.full_name || 'Name not provided'} ·{' '}
                      {payerProfiles[payment.customer_id]?.phone || 'Phone not provided'}
                    </small>
                  </div>
                  <div className="admin-payment-actions">
                    {payment.status === 'captured' && (
                      <button
                        type="button"
                        className="subtle-button"
                        onClick={() => {
                          const receiptOrder = orders.find((item: any) => item.id === payment.order_id);
                          const fullTotal = Number(receiptOrder?.total_amount_paise ?? Math.round(Number(receiptOrder?.final_quote || 0) * 100));
                          const paidToDate = orderPaidTotals[payment.order_id] ?? Number(payment.amount_paise || 0);
                          openPaymentReceipt(payment, payerProfiles[payment.customer_id], {
                            ...receiptOrder,
                            paid_amount_paise: paidToDate,
                            balance_paise: Math.max(fullTotal - paidToDate, 0),
                          });
                        }}
                      >
                        <ReceiptText size={15} /> Generate receipt
                      </button>
                    )}
                    <span className="pill">{payment.status.toUpperCase()}</span>
                  </div>
                </article>
              ))
            ) : (
              <p className="finance-empty">No customer payment records yet.</p>
            )}
          </section>

          <CashfreeAdminStatus />
          <AdminFinanceControlRoom />
          <AdminPayoutManagement />
          <AdminAutoQuotePanel onMessage={setMessage} />
          <AdminOrganisationsPanel onMessage={setMessage} />
        </>
      )}

      {/* ================================================================
          SECTION 5: QUALITY & SUPPORT (Disputes, Cancellations, Refunds, Handover & OTP Audit)
          ================================================================ */}
      {adminSection === 'quality' && (
        <>
          <AdminPhase3Panel onMessage={setMessage} />
          <AdminDisputesAndCancellationsPanel
            orders={orders}
            cancellations={cancellationRequests}
            onChanged={() => void load()}
            onMessage={setMessage}
          />
          <AdminTasksOperationsPanel
            runnerJobs={runnerJobs}
            runnerTasks={runnerTasks}
            handovers={handovers}
            loading={loading}
            error={loadError}
            onRetry={() => void load()}
          />
        </>
      )}

      {/* ================================================================================
          SECTION 5.5: DIGITAL LIBRARY MANAGEMENT
          ================================================================================ */}
      {adminSection === 'library' && (
        <AdminLibraryManagement onMessage={setMessage} />
      )}

      {/* ================================================================================
          SECTION 5.6: MENTORSHIP & POST-PAYMENT MEETING LINKS
          ================================================================================ */}
      {adminSection === 'mentorship' && (
        <AdminMentorshipManagement onMessage={setMessage} />
      )}

      {/* ================================================================
          SECTION 6: MARKETING & COMMS (Broadcasts)
          ================================================================ */}
      {adminSection === 'marketing' && (
        <div className="flex flex-col gap-6">
          <AdminGrowthOpsPanel onMessage={setMessage} />
          <AdminBroadcastCentre />
        </div>
      )}

      {/* ================================================================
          SECTION 7: ANALYTICS
          ================================================================ */}
      {adminSection === 'analytics' && (
        <>
          <MetricCardsRow
            analytics={analyticsData}
            pendingActionsCount={pendingReviewCount + pendingQuotesCount + cancellationRequests.length}
            totalOrdersCount={orders.length}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2">
              <RevenueTrendChart
                orders={orders}
                payments={payments}
                dateRangeDays={dateRangeDays}
                onChangeDays={setDateRangeDays}
              />
            </div>
            <div className="lg:col-span-1">
              <OrderPipelinePanel
                orders={orders}
                onSelectStageFilter={st => {
                  setOrderStatusFilter(st);
                  setAdminSection('orders');
                }}
              />
            </div>
          </div>

          <section className="dashboard-list">
            <div className="admin-section-heading">
              <div>
                <span className="eyebrow">REALTIME CALCULATED METRICS</span>
                <h2>Fulfilment &amp; Revenue Breakdown</h2>
              </div>
              <span className="pill">{dateRangeDays}D WINDOW</span>
            </div>
            <div className="metric-grid">
              <article className="metric">
                <span>Order Completion Rate</span>
                <b className="font-mono-code">{completionRatePct}%</b>
              </article>
              <article className="metric">
                <span>Orders with Verified Payment</span>
                <b className="font-mono-code">{paidOrdersCount} / {orders.length}</b>
              </article>
              <article className="metric">
                <span>Completed Runner Tasks</span>
                <b className="font-mono-code">{runnerTasks.filter(t => t.status === 'completed').length} / {runnerTasks.length}</b>
              </article>
              <article className="metric">
                <span>Verified Handovers</span>
                <b className="font-mono-code">{handovers.length}</b>
              </article>
            </div>
          </section>
        </>
      )}

      {/* ================================================================
          SECTION 8: SYSTEM SETTINGS & RBAC (Pricing, Catalogue, Health, Audit Logs)
          ================================================================ */}
      {adminSection === 'settings' && (
        <>
          <section className="rounded-[18px] bg-[#141614] border border-[#2C302C] p-4 sm:p-6 flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="eyebrow">COMMERCIAL / PRICING RULES</span>
                <h2 className="font-headline text-[20px] sm:text-[22px] font-bold text-[#F5F5F0] m-0 mt-1">
                  Configured pricing rules
                </h2>
                <p className="text-[12.5px] text-[#92978F] m-0 mt-1">
                  Only configured values appear here; ECHO’s final customer quote is confirmed separately.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#222522] border border-[#343834] text-[11px] font-mono-code text-[#D7FF81] shrink-0">
                {ruleRows.length} {ruleRows.length === 1 ? 'rule' : 'rules'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {ruleRows.map((r, i) => {
                const friendlyName =
                  r.rule_key === 'text_page' || r.rule_key === 'text_per_page'
                    ? 'Standard Text Page Rate'
                    : r.rule_key === 'diagram_page' || r.rule_key === 'diagram_per_page'
                      ? 'Diagram / Practical Page Rate'
                      : r.rule_key === 'rush'
                        ? 'Express Rush Surcharge (<48h)'
                        : r.rule_key.replaceAll('_', ' ');
                const hint =
                  r.rule_key === 'rush'
                    ? 'Extra % applied on urgent deadlines (Min % – Max % range).'
                    : r.rule_key === 'diagram_per_page'
                      ? 'Alias rule kept in sync with diagram_page.'
                      : r.rule_key === 'text_per_page'
                        ? 'Alias rule kept in sync with text_page.'
                        : 'Used by calculator, auto-quote & Gemini reference scanner.';
                return (
                  <article
                    className="rounded-[16px] bg-[#191B19] border border-[#343834] p-4 sm:p-5 flex flex-col gap-4 min-w-0"
                    key={r.rule_key}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#292D28]">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[15px] font-bold text-[#F5F5F0] m-0 capitalize">
                            {friendlyName}
                          </h3>
                          <code className="px-2 py-0.5 rounded-[6px] bg-[#111311] border border-[#2C302C] font-mono-code text-[11px] text-[#92978F]">
                            {r.rule_key}
                          </code>
                        </div>
                        <p className="text-[11.5px] text-[#92978F] m-0 mt-1">{hint}</p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <label className="inline-flex items-center gap-2 px-3 min-h-[36px] rounded-full bg-[#111311] border border-[#343834] text-[12px] font-semibold text-[#F5F5F0] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={r.active}
                            className="w-4 h-4 accent-[#B6F20D] cursor-pointer"
                            onChange={e =>
                              setRuleRows(rows =>
                                rows.map((x, j) => (i === j ? { ...x, active: e.target.checked } : x)),
                              )
                            }
                          />
                          <span className={r.active ? 'text-[#86EFAC]' : 'text-[#92978F]'}>
                            {r.active ? 'Active' : 'Paused'}
                          </span>
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="flex flex-col gap-1.5 min-w-0">
                        <label
                          htmlFor={`rule-amt-${r.rule_key}`}
                          className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F]"
                        >
                          Amount / Page (₹)
                        </label>
                        <input
                          id={`rule-amt-${r.rule_key}`}
                          aria-label="Amount per page"
                          type="number"
                          step="0.01"
                          placeholder="—"
                          value={r.amount_per_page ?? ''}
                          onChange={e =>
                            setRuleRows(rows =>
                              rows.map((x, j) =>
                                i === j
                                  ? { ...x, amount_per_page: e.target.value === '' ? null : Number(e.target.value) }
                                  : x,
                              ),
                            )
                          }
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-[11px] bg-[#111311] border border-[#343834] focus:border-[#B6F20D] focus:outline-none text-[14px] font-mono-code tabular-nums text-[#F5F5F0] placeholder:text-[#5F655E]"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5 min-w-0">
                        <label
                          htmlFor={`rule-min-${r.rule_key}`}
                          className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F]"
                        >
                          Min (%)
                        </label>
                        <input
                          id={`rule-min-${r.rule_key}`}
                          aria-label="Minimum percent"
                          type="number"
                          placeholder="—"
                          value={r.min_percent ?? ''}
                          onChange={e =>
                            setRuleRows(rows =>
                              rows.map((x, j) =>
                                i === j
                                  ? { ...x, min_percent: e.target.value === '' ? null : Number(e.target.value) }
                                  : x,
                              ),
                            )
                          }
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-[11px] bg-[#111311] border border-[#343834] focus:border-[#B6F20D] focus:outline-none text-[14px] font-mono-code tabular-nums text-[#F5F5F0] placeholder:text-[#5F655E]"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5 min-w-0">
                        <label
                          htmlFor={`rule-max-${r.rule_key}`}
                          className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F]"
                        >
                          Max (%)
                        </label>
                        <input
                          id={`rule-max-${r.rule_key}`}
                          aria-label="Maximum percent"
                          type="number"
                          placeholder="—"
                          value={r.max_percent ?? ''}
                          onChange={e =>
                            setRuleRows(rows =>
                              rows.map((x, j) =>
                                i === j
                                  ? { ...x, max_percent: e.target.value === '' ? null : Number(e.target.value) }
                                  : x,
                              ),
                            )
                          }
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-[11px] bg-[#111311] border border-[#343834] focus:border-[#B6F20D] focus:outline-none text-[14px] font-mono-code tabular-nums text-[#F5F5F0] placeholder:text-[#5F655E]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => void saveRule(r)}
                        className="w-full sm:w-auto px-5 min-h-[42px] rounded-[11px] bg-[#263500] hover:bg-[#B6F20D] border border-[#B6F20D]/55 text-[#D7FF81] hover:text-[#141F00] text-[13px] font-bold transition-colors cursor-pointer"
                      >
                        Save Rule
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <AdminDesignControlPanel />
          <AdminCataloguePage />
          <SystemHealthPanel analytics={analyticsData} />
          <FutureServicesPanel />
          <section className="rounded-[16px] bg-[#171817] border border-[#343834] p-5">
            <div className="mb-3">
              <span className="eyebrow">RBAC / ROLE ACCESS CONTROL MATRIX</span>
              <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0 mt-1">
                Admin Governance &amp; Operational Tiers
              </h2>
              <p className="text-[12px] text-[#92978F] m-0 mt-0.5">
                All admin RPCs are enforced server-side via <code>private.is_admin()</code> and recorded in immutable audit logs.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                ['Super Admin', 'Full access to order dispatch, KYC approvals, pricing rules, Cashfree payment reconciliation, payouts, and role audit logs.'],
                ['Operations', 'Order pipeline management, quote verification, writer/runner assignment, handover inspection, and deadline escalation.'],
                ['Finance', 'Cashfree order reconciliation, COD verification, customer refunds, and Monday UTR-verified worker payouts (₹100 min).'],
                ['Support', 'Cancellation request resolution, disputed order mediation, handover timeline investigation, and student follow-ups.'],
                ['Content & Catalogue', 'Live course, branch, semester, manual type, and subject catalogue curation across campuses.'],
              ].map(([roleTitle, scope]) => (
                <div key={roleTitle} className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834]">
                  <b className="text-[13px] text-[#B6F20D] block mb-1">{roleTitle}</b>
                  <p className="text-[12px] text-[#C8CDC4] m-0 leading-relaxed">{scope}</p>
                </div>
              ))}
            </div>
          </section>
          <AdminAuditLogsPanel />
        </>
      )}

      {selectedHistoryUserId && (
        <AdminUserHistoryDrawer
          userId={selectedHistoryUserId}
          initialTab={selectedHistoryTab}
          onClose={() => setSelectedHistoryUserId(null)}
          onJumpToOrder={orderId => openOrderDetail(orderId)}
        />
      )}
    </AdminConsoleShell>
  );
}

export function ProfileWorkspace() {
  const { user, roles, refreshProfileMedia } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<any>({});
  const [details, setDetails] = useState<any>({ saved_addresses: [], writer_accepts_rush: false, writer_diagram_capability: false });
  const [writerApplication, setWriterApplication] = useState<any>(null);
  const [runnerApplication, setRunnerApplication] = useState<any>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  const isAdmin = roles.includes('admin');
  const hasWriter = roles.includes('writer') || Boolean(writerApplication);
  const hasRunner = roles.includes('runner') || Boolean(runnerApplication);
  const hasStudent = roles.includes('customer') || (!isAdmin && !hasWriter && !hasRunner);

  const setDetail = (key: string, value: any) => setDetails((d: any) => ({ ...d, [key]: value }));

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError('');
    try {
      await signOut(navigate);
    } catch {
      setLogoutError('Unable to log out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  };

  useEffect(() => {
    if (!supabase || !user) return;
    let active = true;
    void (async () => {
      const [p, d, w, r] = await Promise.all([
        supabase.from('profiles').select('full_name,phone,avatar_path').eq('id', user.id).maybeSingle(),
        supabase.from('account_profile_details').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('writer_applications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('delivery_partner_applications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
      ]);
      if (!active) return;
      setProfile({ ...p.data, full_name: p.data?.full_name || String(user.user_metadata?.full_name || ''), phone: p.data?.phone || '' });
      setDetails((current: any) => ({ ...current, ...(d.data ?? {}) }));
      setWriterApplication(w.data);
      setRunnerApplication(pickPreferredRunnerApplication(r.data));
      if (p.data?.avatar_path) {
        if (isEchoAvatarRef(p.data.avatar_path)) {
          if (active) setPhotoUrl(getEchoAvatarDataUrl(p.data.avatar_path));
        } else {
          const { data } = await supabase.storage.from('profile-photos').createSignedUrl(p.data.avatar_path, 3600);
          if (active) setPhotoUrl(data?.signedUrl || '');
        }
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [user]);

  const field = (label: string, key: string, type = 'text', hint?: string) => {
    const value = key === 'saved_addresses' ? (Array.isArray(details.saved_addresses) ? details.saved_addresses.join('\n') : details.saved_addresses || '') : details[key] ?? '';
    const change = (next: string) =>
      setDetail(
        key,
        key === 'saved_addresses' ? next.split('\n').map(x => x.trim()).filter(Boolean) : next,
      );
    return (
      <label className="field" key={key}>
        <span>{label}</span>
        {type === 'textarea' ? (
          <textarea rows={3} maxLength={3000} value={value} onChange={e => change(e.target.value)} />
        ) : (
          <input type={type} value={value} onChange={e => change(e.target.value)} maxLength={type === 'date' ? undefined : 300} />
        )}
        {hint && <small>{hint}</small>}
      </label>
    );
  };

  const savingRef = useRef(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !user || savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    setMessage('');
    try {
      let avatarPath = profile.avatar_path || null;
      if (photoFile) {
        const path = `${user.id}/${crypto.randomUUID()}-${photoFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const upload = await supabase.storage.from('profile-photos').upload(path, photoFile, { upsert: false });
        if (upload.error) {
          setMessage(`Photo upload failed: ${upload.error.message}`);
          return;
        }
        avatarPath = path;
      }
      const [savedProfile, savedDetails] = await Promise.all([
        supabase
          .from('profiles')
          .upsert(
            {
              id: user.id,
              full_name: String(profile.full_name || user.user_metadata?.full_name || '').trim(),
              phone: String(profile.phone || '').trim(),
              avatar_path: avatarPath,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' },
          ),
        supabase.from('account_profile_details').upsert(
          {
            ...details,
            user_id: user.id,
            date_of_birth: details.date_of_birth || null,
            student_course: details.student_course || null,
            student_branch: details.student_course === 'B.Tech' ? details.student_branch || null : null,
            transport_mode: details.transport_mode || null,
            saved_addresses: Array.isArray(details.saved_addresses)
              ? details.saved_addresses
              : String(details.saved_addresses || '').split('\n').map((x: string) => x.trim()).filter(Boolean),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' },
        ),
      ]);
      if (savedProfile.error || savedDetails.error) {
        setMessage(`Could not save profile: ${savedProfile.error?.message || savedDetails.error?.message}`);
        return;
      }
      // Save optional @username atomically via claim_username RPC if user edited/set it
      const nextUsernameRaw = String(profile.username ?? '').trim().toLowerCase().replace(/^@+/, '');
      if (nextUsernameRaw) {
        const { data: claimed, error: uErr } = await supabase.rpc('claim_username', { p_username: nextUsernameRaw });
        if (uErr) {
          const msg = String(uErr.message || '');
          const isMissingRpc = /could not find the function|does not exist/i.test(msg);
          if (!isMissingRpc) {
            setMessage(`Profile saved, but username was not updated: ${msg}`);
            return;
          }
        } else if (claimed !== undefined) {
          setProfile((p: any) => ({ ...p, username: claimed || '' }));
        }
      }
      if (profile.avatar_path && avatarPath !== profile.avatar_path && !isEchoAvatarRef(profile.avatar_path)) {
        await supabase.storage.from('profile-photos').remove([profile.avatar_path]);
      }
      setProfile((p: any) => ({ ...p, avatar_path: avatarPath }));
      setPhotoFile(null);
      if (avatarPath) {
        if (isEchoAvatarRef(avatarPath)) {
          setPhotoUrl(getEchoAvatarDataUrl(avatarPath));
        } else {
          const { data } = await supabase.storage.from('profile-photos').createSignedUrl(avatarPath, 3600);
          setPhotoUrl(data?.signedUrl || '');
        }
      } else {
        setPhotoUrl('');
      }
      void refreshProfileMedia();
      setMessage('Profile saved securely.');
    } catch (err: any) {
      setMessage(`Unexpected error saving profile: ${err?.message || 'Save failed'}`);
    } finally {
      setBusy(false);
      savingRef.current = false;
    }
  };

  const roleName = isAdmin
    ? 'Admin'
    : roles.includes('writer')
      ? 'Manual writer'
      : roles.includes('runner')
        ? 'ECHO runner'
        : writerApplication
          ? `Writer applicant · ${writerApplication.status.replaceAll('_', ' ')}`
          : runnerApplication
            ? `Runner applicant · ${runnerApplication.status.replaceAll('_', ' ')}`
            : 'Student / customer';

  if (loading) return (
    <StudentConsoleShell title="Account & Profile" subtitle="Loading your private profile…">
      <div className="state-screen">Loading your private profile…</div>
    </StudentConsoleShell>
  );

  return (
    <StudentConsoleShell
      title="Profile & Preferences"
      subtitle="Academic profile, marketplace workspaces, appearance, and account security"
      onSignOut={() => setShowLogoutConfirm(true)}
      signingOut={signingOut}
      headerAction={
        <span className="px-3 py-1 rounded-full bg-[#11253E] border border-[#2563EB]/40 text-[#93C5FD] text-[12px] font-semibold whitespace-nowrap">
          {roleName} {user?.email_confirmed_at ? '· Verified' : ''}
        </span>
      }
    >
      <div id="account-settings" className="role-profile grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT 7 COLUMNS: Academic & Role Profile Form */}
        <form className="xl:col-span-7 form-card profile-form flex flex-col gap-5 min-w-0" onSubmit={save} noValidate>
          {/* Identity Banner */}
          <div className="profile-identity-card p-4 sm:p-5 rounded-[16px] bg-[#222522] border border-[#343834] flex flex-wrap items-center gap-4">
            <UserAvatar
              src={photoUrl || String(user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '')}
              name={profile.full_name || String(user?.user_metadata?.full_name || '')}
              email={user?.email}
              size="xl"
              alt="Your profile photo"
            />
            <div className="profile-identity-copy flex-1 min-w-0">
              <h2 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0">{profile.full_name || user?.user_metadata?.full_name || 'Student'}</h2>
              <p className="text-[13px] text-[#92978F] m-0 mt-0.5 truncate">{user?.email}</p>
            </div>
            <div className="profile-identity-actions flex flex-wrap items-center gap-2 shrink-0">
              <label className="subtle-button profile-photo-pick cursor-pointer">
                <Camera size={16} /> Add photo
                <input
                  type="file"
                  className="profile-photo-input-hidden"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async e => {
                    const nativeRes = await pickProfilePhotoFromNativeAndroid();
                    if (nativeRes && nativeRes.status === 'picked') { setPhotoFile(nativeRes.file); return; }
                    setPhotoFile(e.target.files?.[0] || null);
                  }}
                />
              </label>
              <StatusBadge label={roleName.toUpperCase()} variant="info" />
            </div>
          </div>

          {/* 10 Illustrated ECHO SCRIBE Avatars Studio */}
          <section className="profile-section p-4 rounded-[14px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="eyebrow">CHOOSE AN AVATAR</span>
              <span className="text-[10.5px] font-bold px-2.5 py-1 rounded-full border border-[#B6F20D]/40 text-[#B6F20D]">10 OPTIONS</span>
            </div>
            <div className="grid grid-cols-5 gap-2" aria-label="Choose an illustrated avatar">
              {ECHO_AVATAR_PRESETS.map(av => {
                const refKey = makeEchoAvatarRef(av.id);
                const avUrl = getEchoAvatarDataUrl(av.id);
                const selected = profile.avatar_path === refKey && !photoFile;
                return (
                  <button
                    key={av.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setPhotoFile(null);
                      setProfile((p: any) => ({ ...p, avatar_path: refKey }));
                      setPhotoUrl(avUrl);
                      setMessage(`${av.name} avatar selected — click Save profile to apply everywhere!`);
                    }}
                    className={`p-2 rounded-[14px] border flex flex-col items-center gap-1.5 cursor-pointer transition ${
                      selected
                        ? 'bg-[#293219] border-[#B6F20D] text-[#F5F5F0] shadow-[0_0_0_3px_rgba(182,242,13,0.14)]'
                        : 'bg-[#20231d] border-[#343834] text-[#92978F] hover:border-[#B6F20D]/60 hover:-translate-y-0.5'
                    }`}
                  >
                    <img src={avUrl} alt={`${av.name} avatar`} className="w-11 h-11 sm:w-12 sm:h-12 rounded-full block" />
                    <span className="text-[10px] font-bold leading-none">{av.name}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11.5px] text-[#92978F] m-0 mt-2.5">
              Tap any avatar to preview instantly — or click &ldquo;Add photo&rdquo; above to upload your own picture.
            </p>
          </section>

          {/* Group 1: Personal Identity */}
          <section className="profile-section p-4 rounded-[14px]">
            <div className="eyebrow">01 / PERSONAL DETAILS</div>
            <div className="form-grid mt-2">
              <label className="field">
                <span>Full name</span>
                <input required maxLength={120} value={profile.full_name || String(user?.user_metadata?.full_name || '')} onChange={e => setProfile((p: any) => ({ ...p, full_name: e.target.value }))} />
              </label>
              <label className="field">
                <span>Username (for sign-in)</span>
                <input
                  type="text"
                  maxLength={24}
                  autoCapitalize="none"
                  autoCorrect="off"
                  placeholder="e.g. shreyash_06"
                  value={profile.username || ''}
                  onChange={e =>
                    setProfile((p: any) => ({
                      ...p,
                      username: e.target.value.toLowerCase().replace(/[^a-z0-9._@]/g, ''),
                    }))
                  }
                />
                <small>3–24 lowercase letters, numbers, dots, or underscores. Sign in with @username + password.</small>
              </label>
              <label className="field">
                <span>Email address</span>
                <div className="read-only">{user?.email || '—'}</div>
              </label>
              <label className="field">
                <span>Mobile number</span>
                <input type="tel" maxLength={24} value={profile.phone || ''} onChange={e => setProfile((p: any) => ({ ...p, phone: e.target.value }))} />
              </label>
            </div>
          </section>

          {/* Group 2: Academic Profile */}
          {hasStudent && (
            <section className="profile-section p-4 rounded-[14px]">
              <div className="eyebrow">02 / ACADEMIC PROFILE &amp; PICKUP</div>
              <div className="form-grid mt-2">
                {field('Date of birth (optional)', 'date_of_birth', 'date')}
                <label className="field">
                  <span>Gender (optional)</span>
                  <select value={details.gender || ''} onChange={e => setDetail('gender', e.target.value)}>
                    <option value="">Prefer not to say</option>
                    <option>Woman</option>
                    <option>Man</option>
                    <option>Non-binary</option>
                    <option>Self describe</option>
                  </select>
                </label>
                {field('College & campus', 'institution_name')}
                <label className="field">
                  <span>Course</span>
                  <select value={details.student_course || ''} onChange={e => setDetails((d: any) => ({ ...d, student_course: e.target.value, student_branch: e.target.value === 'B.Tech' ? d.student_branch : '' }))}>
                    <option value="">Select course</option>
                    <option>B.Pharm</option>
                    <option>D.Pharm</option>
                    <option>B.Tech</option>
                  </select>
                </label>
                {details.student_course === 'B.Tech' && field('Branch / department', 'student_branch')}
                {field('Current year / semester', 'study_term')}
                {field('PRN / roll number (optional)', 'prn')}
                {field('Campus name', 'campus_name')}
                {field('Hostel / building', 'hostel_building')}
                {field('Pickup location', 'pickup_location')}
                {field('Saved delivery addresses (one per line)', 'saved_addresses', 'textarea', 'Private to your account; maximum 10 addresses.')}
                {field('City', 'city')}
              </div>
            </section>
          )}

          {hasWriter && (
            <section className="profile-section p-4 rounded-[14px]">
              <div className="eyebrow">MARKETPLACE / WRITER WORK PROFILE</div>
              <div className="profile-readonly-grid">
                <ProfileValue label="Application / approval" value={writerApplication?.status || 'Approved role'} />
                <ProfileValue label="College" value={writerApplication?.college_name} />
                <ProfileValue label="Course / year" value={[writerApplication?.course, writerApplication?.current_year, writerApplication?.semester].filter(Boolean).join(' · ')} />
                <ProfileValue label="Branch / department" value={writerApplication?.department} />
                <ProfileValue label="Subjects" value={writerApplication?.subject_names?.join(', ')} />
                <ProfileValue label="Languages" value={writerApplication?.languages} />
                <ProfileValue label="Experience" value={writerApplication?.writing_experience} />
                <ProfileValue label="Pages per week" value={writerApplication?.weekly_page_capacity} />
                <ProfileValue label="Availability" value={writerApplication?.availability} />
              </div>
              <div className="form-grid profile-extra mt-3">
                {field('Handwriting type', 'writer_handwriting_type')}
                <label className="field">
                  <span>Preferred work categories</span>
                  <input maxLength={300} value={details.writer_preferred_categories || ''} onChange={e => setDetail('writer_preferred_categories', e.target.value)} placeholder="e.g. theory, practical journals" />
                </label>
                <label className="field profile-check">
                  <input type="checkbox" checked={Boolean(details.writer_accepts_rush)} onChange={e => setDetail('writer_accepts_rush', e.target.checked)} /> Accept rush orders
                </label>
                <label className="field profile-check">
                  <input type="checkbox" checked={Boolean(details.writer_diagram_capability)} onChange={e => setDetail('writer_diagram_capability', e.target.checked)} /> Can draw diagrams / practical work
                </label>
              </div>
              <Link className="text-link mt-2 inline-flex" to="/app/writer">Open writer dashboard <ArrowUpRight size={16} /></Link>
            </section>
          )}

          {hasRunner && (
            <section className="profile-section p-4 rounded-[14px]">
              <div className="eyebrow">MARKETPLACE / RUNNER DELIVERY PROFILE</div>
              <div className="profile-readonly-grid">
                <ProfileValue label="Approval status" value={runnerApplication?.status || 'Approved role'} />
                <ProfileValue label="Operational status" value={runnerApplication?.operational_status || 'pending'} />
                <ProfileValue label="College / organisation" value={runnerApplication?.college_name} />
                <ProfileValue label="Service areas" value={runnerApplication?.coverage_areas} />
                <ProfileValue label="Arrangement" value={runnerApplication?.partner_type} />
              </div>
              <div className="form-grid profile-extra mt-3">
                {field('City', 'city')}
                <label className="field">
                  <span>Transport mode</span>
                  <select value={details.transport_mode || ''} onChange={e => setDetail('transport_mode', e.target.value)}>
                    <option value="">Choose mode</option>
                    <option>Own vehicle</option>
                    <option>Walking</option>
                    <option>Other</option>
                  </select>
                </label>
                {details.transport_mode === 'Own vehicle' && field('Vehicle type', 'vehicle_type')}
                {field('Availability schedule', 'availability_schedule')}
                {field('Emergency contact (optional)', 'emergency_contact', 'tel')}
              </div>
              <Link className="text-link mt-2 inline-flex" to="/app/runner">Open runner dashboard <ArrowUpRight size={16} /></Link>
            </section>
          )}

          {isAdmin && (
            <section className="profile-section p-4 rounded-[14px]">
              <div className="eyebrow">ADMIN / ACCOUNT SECURITY</div>
              <div className="profile-readonly-grid">
                <ProfileValue label="Official email" value={user?.email} />
                <ProfileValue label="Permission source" value="Database role assignment" />
                <ProfileValue label="Last sign-in" value={user?.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString() : 'Not available'} />
                <ProfileValue label="Email verification" value={user?.email_confirmed_at ? 'Verified' : 'Not verified'} />
              </div>
              <p className="fine-print mt-2"><ShieldCheck size={16} /> Roles are read from the secured database role table. Profile fields and user metadata never grant admin access.</p>
              <Link className="button button-small mt-2" to="/admin">Open admin console <ArrowUpRight size={16} /></Link>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button className="button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'} <ArrowUpRight size={16} /></button>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => setShowLogoutConfirm(true)}
              className="min-h-[44px] px-4 rounded-[10px] bg-[#3B1214] border border-[#DC2626]/40 text-[#FCA5A5] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut size={16} /> {signingOut ? 'Logging out…' : 'Log out'}
            </button>
          </div>
          {message && <div className="inline-message" role="status">{message}</div>}
          {logoutError && <div className="logout-error" role="alert">{logoutError}</div>}
        </form>

        {/* RIGHT 5 COLUMNS: Preferences, Notifications, Marketplace Spaces, Support & App Info */}
        <div className="xl:col-span-5 flex flex-col gap-5 min-w-0">
          <section className="dashboard-list flex flex-col gap-3 min-w-0">
            <div>
              <div className="eyebrow">03 / NOTIFICATIONS &amp; SUPPORT</div>
              <h2>Preferences &amp; Support</h2>
            </div>

            <div className="flex flex-col gap-2.5 text-[13px] min-w-0">
              <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-[#F5F5F0] font-medium">Push &amp; Email Alerts</span>
                <span className="text-[#86EFAC] font-semibold">
                  {user?.email_confirmed_at ? 'Enabled' : 'Pending email verification'}
                </span>
              </div>
              <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-[#F5F5F0] font-medium">Campus Support</span>
                <a href="mailto:support@echoscribe.shop" className="font-mono-code text-[12px] text-[#B6F20D] no-underline hover:underline [overflow-wrap:anywhere]">
                  support@echoscribe.shop
                </a>
              </div>
              <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-[#F5F5F0] font-medium">Checkout &amp; Billing</span>
                <Link to="/app/orders" className="text-[#B6F20D] font-semibold no-underline hover:underline inline-flex items-center gap-1 shrink-0">
                  Cashfree Receipts <ReceiptText size={14} />
                </Link>
              </div>
            </div>
          </section>

          <section className="dashboard-list flex flex-col gap-3">
            <div>
              <div className="eyebrow">04 / MARKETPLACE PORTALS</div>
              <h2>Your ECHO spaces</h2>
            </div>
            <div className="flex flex-col gap-2">
              {hasStudent && (
                <Link to="/app/orders" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] flex items-center justify-between gap-3 no-underline">
                  <span className="flex items-center gap-3"><BookOpen size={18} className="text-[#B6F20D]" /><span><b className="text-[14px] text-[#F5F5F0] block">My Orders &amp; Manuals</b><small className="text-[12px] text-[#92978F]">Active requests, quotes &amp; receipts</small></span></span>
                  <ArrowUpRight size={16} className="text-[#92978F]" />
                </Link>
              )}
              <Link to="/app/explore" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] flex items-center justify-between gap-3 no-underline">
                <span className="flex items-center gap-3"><BookOpen size={18} className="text-[#B6F20D]" /><span><b className="text-[14px] text-[#F5F5F0] block">Explore Manuals</b><small className="text-[12px] text-[#92978F]">Browse courses &amp; subjects</small></span></span>
                <ArrowUpRight size={16} className="text-[#92978F]" />
              </Link>
              {hasWriter && (
                <Link to="/app/writer" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] flex items-center justify-between gap-3 no-underline">
                  <span className="flex items-center gap-3"><UserRound size={18} className="text-[#B6F20D]" /><span><b className="text-[14px] text-[#F5F5F0] block">Manual Writer</b><small className="text-[12px] text-[#92978F]">Offers, assignments &amp; payouts</small></span></span>
                  <ArrowUpRight size={16} className="text-[#92978F]" />
                </Link>
              )}
              {hasRunner && (
                <Link to="/app/runner" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] flex items-center justify-between gap-3 no-underline">
                  <span className="flex items-center gap-3"><Truck size={18} className="text-[#B6F20D]" /><span><b className="text-[14px] text-[#F5F5F0] block">ECHO Runner</b><small className="text-[12px] text-[#92978F]">Campus pickups &amp; handovers</small></span></span>
                  <ArrowUpRight size={16} className="text-[#92978F]" />
                </Link>
              )}
              {isAdmin && (
                <Link to="/admin" className="p-3.5 rounded-[12px] bg-[#263500] border border-[#B6F20D]/40 flex items-center justify-between gap-3 no-underline">
                  <span className="flex items-center gap-3"><ShieldCheck size={18} className="text-[#B6F20D]" /><span><b className="text-[14px] text-[#F5F5F0] block">Admin Console</b><small className="text-[12px] text-[#D7FF81]">Approvals, orders &amp; payouts</small></span></span>
                  <ArrowUpRight size={16} className="text-[#D7FF81]" />
                </Link>
              )}
            </div>
          </section>

          <section className="dashboard-list flex flex-col gap-4">
            <div>
              <div className="eyebrow">05 / APP VERSION &amp; PRIVACY</div>
              <h2>About App</h2>
            </div>
            <div className="profile-readonly-grid">
              <ProfileValue label="INSTALLED VERSION" value="v1.0.1 (build 2)" />
              <ProfileValue label="Distribution channel" value="Direct verified APK" />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="subtle-button"
                type="button"
                disabled={checkingUpdates}
                onClick={async () => {
                  setCheckingUpdates(true);
                  try {
                    await requestManualAndroidUpdateCheck();
                  } finally {
                    setCheckingUpdates(false);
                  }
                }}
              >
                {checkingUpdates ? 'Checking for updates…' : 'Check for updates'}
              </button>
              <Link to="/terms" className="subtle-button">Terms &amp; Conditions</Link>
              <Link to="/privacy" className="subtle-button">Privacy Policy</Link>
              <button
                className="subtle-button text-[#FCA5A5] border-[#7F1D1D]"
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!supabase) return;
                  if (!window.confirm('Request account deletion? Your active worker availability will be disabled and your profile closure logged. Active orders must be completed first.')) return;
                  const reason = window.prompt('Optional reason for closing your account:') ?? '';
                  setBusy(true);
                  const { error } = await supabase.rpc('request_account_deletion', { p_reason: reason.trim() || null });
                  setBusy(false);
                  setMessage(error ? error.message : 'Account deletion request submitted. Our support team will finalize account removal while preserving required ledger records.');
                }}
              >
                Request account deletion
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Logout Confirmation Dialog */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/75"
            aria-hidden="true"
            onClick={() => !signingOut && setShowLogoutConfirm(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-confirm-title"
            className="relative z-10 w-full max-w-[380px] rounded-[20px] bg-[#171817] border border-[#343834] p-6 flex flex-col gap-4"
          >
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B6F20D]">
                SESSION SECURITY
              </span>
              <h2 id="logout-confirm-title" className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0 mt-1">
                Log out of ECHO SCRIBE?
              </h2>
              <p className="text-[13px] text-[#92978F] m-0 mt-1.5">
                You will be signed out of this device and returned to the public home screen. Your orders and saved profile stay intact.
              </p>
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={signingOut}
                onClick={() => setShowLogoutConfirm(false)}
                className="subtle-button flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="min-h-[44px] flex-1 rounded-[10px] bg-[#DC2626] text-white font-semibold text-[13px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <LogOut size={15} /> {signingOut ? 'Logging out…' : 'Confirm Log Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StudentConsoleShell>
  );
}

function ProfileValue({ label, value }: { label: string; value: any }) {
  return (
    <div className="profile-value">
      <small>{label}</small>
      <b>{value === null || value === undefined || value === '' ? 'Not added' : String(value)}</b>
    </div>
  );
}

export function CustomerOrders() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const verifiedReturnRef = useRef<string | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');
  const [activeTabView, setActiveTabView] = useState<'orders' | 'receipts'>('orders');
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [payments, setPayments] = useState<Record<string, any[]>>({});
  const [codCollections, setCodCollections] = useState<Record<string, any[]>>({});
  const [writerQuotes, setWriterQuotes] = useState<Record<string, any[]>>({});
  const [assignments, setAssignments] = useState<Record<string, any>>({});
  const [runnerAssignments, setRunnerAssignments] = useState<Record<string, any[]>>({});
  const [orderEvents, setOrderEvents] = useState<Record<string, any[]>>({});
  const [handoversByOrder, setHandoversByOrder] = useState<Record<string, string[]>>({});
  const [handoverTimesByOrder, setHandoverTimesByOrder] = useState<Record<string, Record<string, string>>>({});
  const [orderFiles, setOrderFiles] = useState<Record<string, any[]>>({});
  const [selectedWriterConfirmation, setSelectedWriterConfirmation] = useState<{ orderId: string; writerName: string; totalPaise: number } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    setLoadError('');
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id,status,page_count,deadline_at,final_quote,total_amount_paise,service_subtotal_paise,platform_commission_paise,runner_fee_paise,writer_earning_paise,advance_percent,commercial_terms_snapshot,payment_mode,cod_approved,financially_cleared_at,created_at,pickup_location',
      )
      .eq('customer_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      setLoading(false);
      setLoadError(`Could not load your orders: ${error.message}`);
      return;
    }

    const rows = data ?? [];
    setOrders(rows);
    const ids = rows.map(o => o.id);
    if (!ids.length) {
      setPayments({});
      setCodCollections({});
      setWriterQuotes({});
      setAssignments({});
      setRunnerAssignments({});
      setOrderEvents({});
      setHandoversByOrder({});
      setHandoverTimesByOrder({});
      setOrderFiles({});
      setLoading(false);
      return;
    }

    const [p, c, a, rt, ev, ho, ofiles] = await Promise.all([
      supabase.from('payments').select('*').in('order_id', ids).order('created_at', { ascending: false }),
      supabase.from('cod_collections').select('id,order_id,amount_paise,method,collected_at').in('order_id', ids),
      supabase.from('order_assignments').select('order_id,writer_id,assigned_at').in('order_id', ids),
      supabase.from('runner_tasks').select('id,order_id,runner_id,stage,status,assigned_at,completed_at').in('order_id', ids),
      supabase.from('marketplace_order_events').select('id,order_id,event_type,event_details,created_at').in('order_id', ids).order('created_at', { ascending: false }),
      supabase.from('handover_events').select('order_id,stage,verified_at').in('order_id', ids),
      supabase.from('order_files').select('id,order_id,object_path,original_name,mime_type,byte_size').in('order_id', ids),
    ]);

    setPayments((p.data ?? []).reduce((acc: any, x: any) => ({ ...acc, [x.order_id]: [...(acc[x.order_id] ?? []), x] }), {}));
    setCodCollections((c.data ?? []).reduce((acc: any, x: any) => ({ ...acc, [x.order_id]: [...(acc[x.order_id] ?? []), x] }), {}));
    setAssignments(Object.fromEntries((a.data ?? []).map((x: any) => [x.order_id, x])));
    setRunnerAssignments((rt.data ?? []).reduce((acc: any, x: any) => ({ ...acc, [x.order_id]: [...(acc[x.order_id] ?? []), x] }), {}));
    setOrderEvents((ev.data ?? []).reduce((acc: any, x: any) => ({ ...acc, [x.order_id]: [...(acc[x.order_id] ?? []), x] }), {}));
    setHandoversByOrder((ho.data ?? []).reduce((acc: any, x: any) => ({ ...acc, [x.order_id]: [...(acc[x.order_id] ?? []), x.stage] }), {}));
    setHandoverTimesByOrder(
      (ho.data ?? []).reduce((acc: any, x: any) => {
        if (!x.verified_at) return acc;
        return {
          ...acc,
          [x.order_id]: {
            ...(acc[x.order_id] ?? {}),
            [x.stage]: x.verified_at,
          },
        };
      }, {}),
    );
    setOrderFiles((ofiles.data ?? []).reduce((acc: any, x: any) => ({ ...acc, [x.order_id]: [...(acc[x.order_id] ?? []), x] }), {}));

    const quoteRows = await Promise.all(
      rows
        .filter(o => ['submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery'].includes(o.status))
        .map(async o => {
          const result = await supabase!.rpc('customer_order_quotes', { p_order_id: o.id });
          return [o.id, result.error ? [] : result.data ?? []] as const;
        }),
    );
    setWriterQuotes(Object.fromEntries(quoteRows));
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void load();
    const sync = startCoalescedWorkspaceSync({ onSync: () => void load(), pollIntervalMs: 30000, debounceMs: 350 });
    if (!supabase || !user?.id) return () => sync.cleanup();
    const client = supabase;
    const channel = client
      .channel(createRealtimeTopic(`student-orders-${user.id}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `customer_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `customer_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'runner_tasks', filter: `customer_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'handover_events', filter: `customer_id=eq.${user.id}` }, () => sync.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'writer_quotes' }, () => sync.schedule())
      .subscribe();
    return () => {
      sync.cleanup();
      void client.removeChannel(channel);
    };
  }, [load, user?.id]);

  useEffect(() => {
    const cfOrderId = searchParams.get('cf_order') || '';
    const cfPaymentId = searchParams.get('payment_id') || '';
    if (!supabase || !user?.id || !cfPaymentId || !/^[0-9a-f-]{36}$/i.test(cfPaymentId)) return;
    const key = `${cfPaymentId}:${cfOrderId}`;
    if (verifiedReturnRef.current === key) return;
    verifiedReturnRef.current = key;

    const verifyReturn = async () => {
      setMessage('Verifying Cashfree payment return…');
      const result = await supabase!.functions.invoke('verify-cashfree-payment', {
        body: {
          payment_id: cfPaymentId,
          ...(cfOrderId ? { cashfree_order_id: cfOrderId } : {}),
        },
      });
      if (result.error) {
        setMessage('Payment verification is pending. Refresh payment history before retrying.');
      } else {
        setMessage(result.data?.message || 'Payment status updated.');
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('cf_order');
      nextParams.delete('payment_id');
      setSearchParams(nextParams, { replace: true });
      void load();
    };
    void verifyReturn();
  }, [load, searchParams, setSearchParams, user?.id]);

  const confirm = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('confirm_order_quote', { p_order_id: id });
    setMessage(error?.message || 'Quote confirmed. You can now choose an available payment option.');
    if (!error) {
      void triggerOrderLifecycleEmail(supabase, id, 'quote_confirmed');
      void load();
    }
  };

  const selectWriter = async (orderId: string, quote: any) => {
    if (!supabase) return;
    setQuoteLoading(quote.quote_id);
    setMessage('');
    const { error } = await supabase.rpc('customer_select_writer_quote', { p_quote_id: quote.quote_id });
    setQuoteLoading(null);
    if (error) {
      setMessage(error.message);
      return;
    }
    setSelectedWriterConfirmation({
      orderId,
      writerName: quote.writer_name || 'Verified writer',
      totalPaise: Number(quote.quote_paise || 0),
    });
    setMessage('Writer selected and confirmed. Complete payment below to dispatch a Runner.');
    setWriterQuotes(q => ({ ...q, [orderId]: (q[orderId] || []).filter(item => item.quote_id === quote.quote_id) }));
    void triggerOrderLifecycleEmail(supabase, orderId, 'writer_assigned');
    void load();
  };

  const requestCancellation = async (orderId: string) => {
    if (!supabase) return;
    const reason = window.prompt('Why would you like to cancel this request?');
    if (!reason || !reason.trim()) return;
    const { error } = await supabase.rpc('customer_request_cancellation', { p_order_id: orderId, p_reason: reason.trim() });
    setMessage(error?.message || 'Cancellation request submitted for Admin review.');
    if (!error) {
      void triggerOrderLifecycleEmail(supabase, orderId, 'cancellation_requested');
      void load();
    }
  };

  const money = formatMoneyInr;

  const handleCustomerSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(nav);
    } finally {
      setSigningOut(false);
    }
  };

  // Calculate filter counts based on actual order status (All / Active / Completed / Cancelled)
  const filterCounts = useMemo(() => {
    return {
      all: orders.length,
      active: orders.filter(o => !['completed', 'cancelled', 'expired'].includes(o.status)).length,
      completed: orders.filter(o => o.status === 'completed').length,
      cancelled: orders.filter(o => ['cancelled', 'expired'].includes(o.status)).length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter(o => {
      if (statusFilter === 'active' && ['completed', 'cancelled', 'expired'].includes(o.status)) return false;
      if (statusFilter === 'completed' && o.status !== 'completed') return false;
      if (statusFilter === 'cancelled' && !['cancelled', 'expired'].includes(o.status)) return false;
      if (!q) return true;
      return (
        String(o.id || '').toLowerCase().includes(q)
        || String(o.status || '').toLowerCase().includes(q)
        || String(o.pickup_location || '').toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, searchQuery]);

  const allOrderReceipts = useMemo(() => {
    const items: Array<{ order: any; payment: any; total: number; paid: number; due: number }> = [];
    for (const o of orders) {
      const orderPayments = payments[o.id] ?? [];
      const captured = orderPayments.filter(p => p.status === 'captured').reduce((sum, p) => sum + Number(p.amount_paise), 0);
      const codPaid = (codCollections[o.id] ?? []).reduce((sum, p) => sum + Number(p.amount_paise), 0);
      const total = Number(o.total_amount_paise ?? Math.round(Number(o.final_quote || 0) * 100));
      const due = Math.max(total - captured - codPaid, 0);
      for (const p of orderPayments) {
        items.push({ order: o, payment: p, total, paid: captured + codPaid, due });
      }
    }
    return items;
  }, [orders, payments, codCollections]);

  const trackedOrder = trackedOrderId ? orders.find(o => o.id === trackedOrderId) : null;

  return (
    <StudentConsoleShell
      title="My Orders & Payments"
      subtitle="Review writer quotes, pay via Cashfree, and track 7-stage campus delivery"
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search order ID, status, pickup spot…"
      onSignOut={() => void handleCustomerSignOut()}
      signingOut={signingOut}
      headerAction={
        <div className="flex items-center gap-2">
          <button className="subtle-button" type="button" onClick={() => void load()}>
            <RefreshCw size={15} className={loading ? 'animate-spin text-[#B6F20D]' : ''} />
            <span className="hidden sm:inline">{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <Link className="button button-small" to="/app/orders/new">
            New order <ArrowUpRight size={15} />
          </Link>
        </div>
      }
    >
      {loadError && (
        <div className="inline-message inline-message-error flex items-center justify-between gap-2" role="alert">
          <span>{loadError}</span>
          <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {selectedWriterConfirmation && (
        <section className="dashboard-list confirmation-summary" role="status">
          <div className="eyebrow">STUDENT / WRITER SELECTED</div>
          <h2>Writer confirmed</h2>
          <p><b>Order reference ID:</b> <code className="font-mono-code text-[#B6F20D]">{selectedWriterConfirmation.orderId}</code></p>
          <p><b>Confirmed writer:</b> {selectedWriterConfirmation.writerName}</p>
          <p><b>Next action:</b> Complete your advance or full Cashfree payment below on the order card to trigger Runner pickup.</p>
          <button className="subtle-button" type="button" onClick={() => setSelectedWriterConfirmation(null)}>Dismiss</button>
        </section>
      )}

      {trackedOrder ? (
        (() => {
          const orderPayments = payments[trackedOrder.id] ?? [];
          const orderCod = codCollections[trackedOrder.id] ?? [];
          const captured = orderPayments.filter(p => p.status === 'captured').reduce((sum, p) => sum + Number(p.amount_paise), 0);
          const codPaid = orderCod.reduce((sum, p) => sum + Number(p.amount_paise), 0);
          const total = Number(trackedOrder.total_amount_paise ?? Math.round(Number(trackedOrder.final_quote || 0) * 100));
          const due = Math.max(total - captured - codPaid, 0);
          const verified = handoversByOrder[trackedOrder.id] ?? [];
          const hasWriter = Boolean(assignments[trackedOrder.id]);
          const assignedRunner = (runnerAssignments[trackedOrder.id] ?? []).find(t => t.status !== 'cancelled');
          const lifecycleLabel = formatOrderLifecycleLabel(trackedOrder, captured + codPaid, verified, hasWriter);
          const eventTimes = (orderEvents[trackedOrder.id] ?? []).reduce((acc: Record<string, string>, ev: any) => {
            if (!acc[ev.event_type] && ev.created_at) acc[ev.event_type] = ev.created_at;
            return acc;
          }, {});
          const mergedTimestamps: Record<string, string> = {
            ...eventTimes,
            ...(handoverTimesByOrder[trackedOrder.id] ?? {}),
          };
          return (
            <EchoOrderTrackingView
              order={trackedOrder}
              statusLabel={lifecycleLabel}
              verifiedStages={verified}
              stageTimestamps={mergedTimestamps}
              payments={orderPayments}
              codCollections={orderCod}
              totalPaise={total}
              paidPaise={captured + codPaid}
              duePaise={due}
              writerName={hasWriter ? 'Assigned Verified Writer' : 'Awaiting Writer'}
              writerStatus={hasWriter ? 'Assigned' : 'Pending'}
              runnerName={assignedRunner ? 'Assigned ECHO Runner' : 'Awaiting Dispatch'}
              runnerStatus={assignedRunner ? assignedRunner.status.replaceAll('_', ' ') : 'Pending'}
              onConfirmQuote={() => void confirm(trackedOrder.id)}
              onPaymentResult={text => { setMessage(text); void load(); }}
              onOpenReceipt={p =>
                openPaymentReceipt(
                  p,
                  {
                    full_name: user?.user_metadata?.full_name || user?.user_metadata?.name,
                    email: user?.email,
                    phone: user?.user_metadata?.phone,
                  },
                  {
                    ...trackedOrder,
                    total_amount_paise: total,
                    paid_amount_paise: captured + codPaid,
                    balance_paise: due,
                  },
                )
              }
              onBack={() => setTrackedOrderId(null)}
            />
          );
        })()
      ) : (
        <>
          {/* Orders vs Payment History & Receipts View Switch */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="orders-view-tabs flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="View orders or receipts">
              <button
                type="button"
                role="tab"
                aria-selected={activeTabView === 'orders'}
                onClick={() => setActiveTabView('orders')}
                className={`min-h-[44px] px-4 rounded-[12px] text-[13px] font-semibold cursor-pointer whitespace-nowrap ${
                  activeTabView === 'orders'
                    ? 'bg-[#B6F20D] text-[#141F00]'
                    : 'bg-[#171817] border border-[#343834] text-[#C8CDC4]'
                }`}
              >
                My Orders ({orders.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTabView === 'receipts'}
                onClick={() => setActiveTabView('receipts')}
                className={`min-h-[44px] px-4 rounded-[12px] text-[13px] font-semibold cursor-pointer whitespace-nowrap ${
                  activeTabView === 'receipts'
                    ? 'bg-[#B6F20D] text-[#141F00]'
                    : 'bg-[#171817] border border-[#343834] text-[#C8CDC4]'
                }`}
              >
                Payment History &amp; Receipts ({allOrderReceipts.length})
              </button>
            </div>
          </div>

          {activeTabView === 'receipts' ? (
            <section className="dashboard-list flex flex-col gap-3">
              <div className="list-heading">
                <div>
                  <div className="eyebrow">CASHFREE &amp; COD LEDGER</div>
                  <h2>Payment History &amp; Receipts</h2>
                </div>
              </div>
              {allOrderReceipts.length > 0 ? (
                <div className="flex flex-col gap-2.5">
                  {allOrderReceipts.map(({ order: o, payment: p, total, paid, due }) => (
                    <div
                      key={p.id}
                      className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <b className="font-mono-code text-[14px] text-[#F5F5F0] block">
                          Order #{o.id.slice(0, 8).toUpperCase()} · {money(p.amount_paise)}
                        </b>
                        <small className="text-[12px] text-[#92978F] block mt-0.5">
                          {p.payment_type.replaceAll('_', ' ')} · {p.status.replaceAll('_', ' ')}
                          {p.payment_method ? ` · ${p.payment_method}` : ''}
                          {p.captured_at ? ` · ${new Date(p.captured_at).toLocaleString('en-IN')}` : ''}
                        </small>
                      </div>
                      {p.status === 'captured' && (
                        <button
                          type="button"
                          className="subtle-button"
                          onClick={() =>
                            openPaymentReceipt(
                              p,
                              {
                                full_name: user?.user_metadata?.full_name || user?.user_metadata?.name,
                                email: user?.email,
                                phone: user?.user_metadata?.phone,
                              },
                              {
                                ...o,
                                total_amount_paise: total,
                                paid_amount_paise: paid,
                                balance_paise: due,
                              },
                            )
                          }
                        >
                          <ReceiptText size={15} /> Receipt
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <h3>No payment transactions yet</h3>
                  <p>Verified Cashfree receipts and advance payment records will appear here once you complete checkout on an order.</p>
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Stitch All / Active / Completed / Cancelled Filter Pills */}
              <div className="orders-status-tabs flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filter orders">
                {[
                  { id: 'all', label: `All (${filterCounts.all})` },
                  { id: 'active', label: `Active (${filterCounts.active})` },
                  { id: 'completed', label: `Completed (${filterCounts.completed})` },
                  { id: 'cancelled', label: `Cancelled (${filterCounts.cancelled})` },
                ].map(filter => (
                  <button
                    key={filter.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === filter.id}
                    onClick={() => setStatusFilter(filter.id as any)}
                    className={`min-h-[42px] px-4 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      statusFilter === filter.id
                        ? 'bg-[#B6F20D] text-[#141F00]'
                        : 'bg-[#171817] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0]'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              <section className="dashboard-list">
                {loading && orders.length === 0 ? (
                  <div className="grid gap-3">
                    {Array.from({ length: 2 }).map((_, i) => (
                      <div key={i} className="h-36 rounded-[16px] bg-[#222522] border border-[#343834] animate-pulse" />
                    ))}
                  </div>
                ) : filteredOrders.length ? (
                  filteredOrders.map(o => {
                    const orderPayments = payments[o.id] ?? [];
                    const captured = orderPayments.filter(p => p.status === 'captured').reduce((sum, p) => sum + Number(p.amount_paise), 0);
                    const codPaid = (codCollections[o.id] ?? []).reduce((sum, p) => sum + Number(p.amount_paise), 0);
                    const total = Number(o.total_amount_paise ?? Math.round(Number(o.final_quote || 0) * 100));
                    const due = Math.max(total - captured - codPaid, 0);
                    const verified = handoversByOrder[o.id] ?? [];
                    const hasWriter = Boolean(assignments[o.id]);
                    const assignedRunner = (runnerAssignments[o.id] ?? []).find(t => t.status !== 'cancelled');
                    const timelineEvents = orderEvents[o.id] ?? [];
                    const lifecycleLabel = formatOrderLifecycleLabel(o, captured + codPaid, verified, hasWriter);

                    return (
                      <SurfaceCard key={o.id} className="mb-4">
                        <div className="flex flex-col gap-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#292D28] pb-3">
                            <div>
                              <span className="font-mono-code text-[15px] font-bold text-[#F5F5F0] block">Order #{o.id.slice(0, 8).toUpperCase()}</span>
                              <small className="text-[12px] text-[#92978F]">
                                {o.page_count ? `${o.page_count} pages` : 'Manual'} · Due {new Date(o.deadline_at).toLocaleDateString('en-IN')}
                              </small>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <StatusBadge label={lifecycleLabel} variant={o.status === 'completed' ? 'success' : ['cancelled', 'expired'].includes(o.status) ? 'error' : 'warning'} />
                              <button
                                type="button"
                                className="subtle-button"
                                onClick={() => setTrackedOrderId(o.id)}
                              >
                                7-Stage Tracker <ArrowUpRight size={14} />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[13px] text-[#92978F]">
                            <div>
                              <small className="block text-[11px] uppercase tracking-wider">Pickup Spot</small>
                              <b className="text-[#F5F5F0]">{o.pickup_location || 'Campus pickup'}</b>
                            </div>
                            <div>
                              <small className="block text-[11px] uppercase tracking-wider">Assignments</small>
                              <b className="text-[#F5F5F0]">
                                {hasWriter ? 'Writer Assigned' : 'Awaiting Writer'} · {assignedRunner ? 'Runner Assigned' : 'Runner Pending'}
                              </b>
                            </div>
                          </div>

                {Number(o.service_subtotal_paise) > 0 && (
                  <div className="customer-price-breakdown">
                    <span>Service subtotal <b>{money(Number(o.service_subtotal_paise))}</b></span>
                    <span>Delivery <b>{money(Number(o.runner_fee_paise || 0))}</b></span>
                    <span>Total <b>{money(total)}</b></span>
                  </div>
                )}

                {['submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery'].includes(o.status) &&
                  (writerQuotes[o.id]?.length ?? 0) > 0 && (
                    <div className="writer-quote-list">
                      <b>Quotes from writers</b>
                      {writerQuotes[o.id].map((q: any) => (
                        <article className="writer-quote-option" key={q.quote_id}>
                          <div>
                            <strong>{q.writer_name}</strong>
                            <small>{q.writer_college || 'Campus writer'} · {q.expected_completion_hours} hours · {money(q.quote_paise)} + delivery</small>
                          </div>
                          {q.status === 'selected' && <span className="pill">Selected writer</span>}
                          {o.status === 'submitted' && q.status === 'pending' && (
                            <button className="button button-small" disabled={quoteLoading === q.quote_id} onClick={() => void selectWriter(o.id, q)}>
                              {quoteLoading === q.quote_id ? 'Selecting…' : 'Select writer'} <Check size={15} />
                            </button>
                          )}
                        </article>
                      ))}
                    </div>
                  )}

                {o.status === 'quoted' && (
                  <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#B6F20D]/40 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <small className="text-[11px] uppercase tracking-[0.06em] text-[#B6F20D] block">Final Quote Ready</small>
                      <b className="font-mono-code text-[15px] text-[#F5F5F0]">Order total: {money(total)}</b>
                    </div>
                    <button type="button" className="button button-small" onClick={() => void confirm(o.id)}>
                      Confirm quote <Check size={15} />
                    </button>
                  </div>
                )}

                {['quote_confirmed', 'matching', 'assigned', 'in_progress'].includes(o.status) && due > 0 && (
                  <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="text-[#92978F]">
                        Total <b className="font-mono-code text-[#F5F5F0]">{money(total)}</b> · Paid{' '}
                        <b className="font-mono-code text-[#86EFAC]">{money(captured + codPaid)}</b>
                      </span>
                      <span className="font-mono-code text-[13px] font-semibold text-[#B6F20D]">
                        Due: {money(due)}
                      </span>
                    </div>
                    {o.payment_mode === 'cod' && o.cod_approved ? (
                      captured === 0 ? (
                        <CashfreeCheckout order={o} paymentType="cod_advance" duePaise={due} variant="primary" onResult={text => { setMessage(text); void load(); }} />
                      ) : (
                        <small className="text-[#86EFAC]">Advance verified · remaining {money(due)} is payable via approved Pay on Delivery.</small>
                      )
                    ) : captured === 0 ? (
                      <div className="flex flex-wrap gap-2.5">
                        <CashfreeCheckout order={o} paymentType="advance" duePaise={due} variant="primary" onResult={text => { setMessage(text); void load(); }} />
                        <CashfreeCheckout order={o} paymentType="full" duePaise={due} variant="secondary" onResult={text => { setMessage(text); void load(); }} />
                      </div>
                    ) : (
                      <small className="text-[#86EFAC]">Advance verified ({money(captured)}) · remaining {money(due)} is payable once your manual is ready for delivery handover.</small>
                    )}
                  </div>
                )}

                {['ready_for_collection', 'out_for_delivery'].includes(o.status) && due > 0 && o.payment_mode !== 'cod' && (
                  <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#B6F20D]/40 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <small className="text-[11px] uppercase tracking-[0.06em] text-[#B6F20D] block">Balance Payable Before Delivery</small>
                      <b className="font-mono-code text-[15px] text-[#F5F5F0]">{money(due)}</b>
                    </div>
                    <CashfreeCheckout order={o} paymentType="balance" duePaise={due} variant="primary" onResult={text => { setMessage(text); void load(); }} />
                  </div>
                )}

                {o.payment_mode === 'cod' && o.cod_approved && (
                  <p className="payment-note">
                    Approved pay on delivery · online advance {money(captured)} · COD collected {money(codPaid)} · remaining {money(due)}. COD is marked collected only by an Admin after the actual collection.
                  </p>
                )}

                {o.status === 'completed' && (
                  <div className="confirmation-banner confirmation-approved" style={{ width: '100%' }}>
                    <p><strong>Delivery completed!</strong></p>
                    <p>All verified handovers are complete for order {o.id.slice(0, 8)}. Download your verified payment receipt below.</p>
                  </div>
                )}

                {orderPayments.length > 0 && (
                  <div className="payment-history">
                    <b>Payment history</b>
                    {orderPayments.map(p => (
                      <div className="customer-receipt-row" key={p.id}>
                        <small>
                          {p.payment_type.replaceAll('_', ' ')} · {money(p.amount_paise)} · {p.status.replaceAll('_', ' ')}
                          {p.payment_method ? ` · ${p.payment_method}` : ''}
                          {p.captured_at ? ` · ${new Date(p.captured_at).toLocaleString('en-IN')}` : ''}
                        </small>
                        {p.status === 'captured' && (
                          <button
                            className="subtle-button"
                            onClick={() =>
                              openPaymentReceipt(
                                p,
                                {
                                  full_name: user?.user_metadata?.full_name || user?.user_metadata?.name,
                                  email: user?.email,
                                  phone: user?.user_metadata?.phone,
                                },
                                {
                                  ...o,
                                  total_amount_paise: total,
                                  paid_amount_paise: captured + codPaid,
                                  balance_paise: due,
                                },
                              )
                            }
                          >
                            <ReceiptText size={15} /> View / print receipt
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {(codCollections[o.id] ?? []).length > 0 && (
                  <div className="payment-history">
                    <b>COD collection record</b>
                    {codCollections[o.id].map(c => (
                      <small key={c.id}>{money(c.amount_paise)} · {c.method} · confirmed {new Date(c.collected_at).toLocaleString('en-IN')}</small>
                    ))}
                  </div>
                )}

                <HandoverTimeline verified={verified} />

                <OrderReferenceFilesList files={orderFiles[o.id] ?? []} />

                {timelineEvents.length > 0 && (
                  <details className="runner-application-details" style={{ width: '100%' }}>
                    <summary>Order status timeline ({timelineEvents.length})</summary>
                    {timelineEvents.map((ev: any) => (
                      <p className="fine-print" key={ev.id}>
                        {ev.event_type.replaceAll('_', ' ').replaceAll('.', ' · ')} · {new Date(ev.created_at).toLocaleString('en-IN')}
                      </p>
                    ))}
                  </details>
                )}

                {['submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned'].includes(o.status) && verified.length === 0 && (
                  <button className="subtle-button mt-2" type="button" onClick={() => void requestCancellation(o.id)}>
                    Request cancellation
                  </button>
                )}
                </div>
              </SurfaceCard>
            );
          })
                ) : (
                  <div className="empty-state">
                    <h3>No orders in this filter</h3>
                    <p>Switch filter tabs above or create a new handwritten manual request.</p>
                    <Link className="button" to="/app/orders/new">Create a request <ArrowUpRight size={16} /></Link>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}

      {message && <div className="inline-message" role="status">{message}</div>}
    </StudentConsoleShell>
  );
}

function HandoverTimeline({ verified }: { verified: string[] }) {
  const stagesList = stages.map(stage => ({
    id: stage,
    title: stageLabels[stage] || stage,
    description: verified.includes(stage) ? 'Handover completed' : 'Awaiting handover verification',
    status: (verified.includes(stage) ? 'completed' : 'pending') as 'completed' | 'pending',
  }));

  return <OrderTimeline stages={stagesList} />;
}
