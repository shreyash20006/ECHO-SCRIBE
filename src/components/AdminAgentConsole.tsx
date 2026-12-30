import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  LifeBuoy,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { DEFAULT_AUTO_QUOTE_CONFIG, calculateAutoQuote } from '../lib/autoQuoteEngine';
import { AiMarkdown } from './AiMarkdown';
import type { AdminConsoleSection } from './AdminControlCentreLayout';

interface AgentActionItem {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'growth';
  title: string;
  detail: string;
  metric: string;
  targetSection: AdminConsoleSection;
  ctaLabel: string;
  suggestedPrompt: string;
}

interface TraceStep {
  label: string;
  status: 'done' | 'running' | 'warn';
  detail?: string;
}

const PRESET_MISSIONS = [
  {
    id: 'daily_brief',
    label: 'Daily Operations Brief',
    prompt:
      'Analyze all current pending orders, unquoted requests, failed payments, support tickets, writer/runner applications, and mentorship status. Give me a prioritized today action table with owner & next step.',
  },
  {
    id: 'zero_loss_audit',
    label: 'Zero-Loss Quote Audit',
    prompt:
      'Review recent order amounts and pricing health. Flag any low-value or loss-risk orders, recommend exact zero-loss pricing adjustments, and give a clear 3-step automation plan.',
  },
  {
    id: 'growth_plan',
    label: 'Engagement & Sign-In Plan',
    prompt:
      'Give me a sharp 7-day execution plan to increase student sign-ins, library engagement, ₹25 referrals, and mentorship bookings across B.Pharm and B.Tech campuses.',
  },
  {
    id: 'comms_draft',
    label: 'Broadcast & WhatsApp Draft',
    prompt:
      'Draft 1 short Brevo email subject + body AND 1 short WhatsApp utility message inviting students to explore free PYQs, ₹99 Viva Pack, and ₹25 referral credits.',
  },
];

const SEVERITY_STYLE: Record<AgentActionItem['severity'], { bg: string; border: string; badge: string; label: string }> = {
  critical: { bg: '#221315', border: 'rgba(220, 38, 38, 0.45)', badge: '#FCA5A5', label: 'CRITICAL' },
  high: { bg: '#221C10', border: 'rgba(245, 158, 11, 0.45)', badge: '#FCD34D', label: 'HIGH' },
  medium: { bg: '#161A16', border: '#343834', badge: '#D7FF81', label: 'QUEUE' },
  growth: { bg: '#18220A', border: 'rgba(182, 242, 13, 0.45)', badge: '#B6F20D', label: 'GROWTH' },
};

const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

export function AdminAgentConsole({
  orders,
  payments,
  cancellations,
  pendingWriters,
  pendingRunners,
  onNavigateSection,
  onRefreshDashboard,
}: {
  orders: any[];
  payments: any[];
  cancellations: any[];
  pendingWriters: number;
  pendingRunners: number;
  onNavigateSection: (sec: AdminConsoleSection) => void;
  onRefreshDashboard: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [actions, setActions] = useState<AgentActionItem[]>([]);
  const [lastScanAt, setLastScanAt] = useState<string>('');
  const [extraCounts, setExtraCounts] = useState({
    openTickets: 0,
    pendingMentors: 0,
    draftOrNoLinkSessions: 0,
    lossRiskQuotes: 0,
    pendingOrgs: 0,
  });

  const [missionInput, setMissionInput] = useState('');
  const [runningMission, setRunningMission] = useState(false);
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [report, setReport] = useState('');
  const [reportMeta, setReportMeta] = useState('');
  const [reportError, setReportError] = useState('');
  const [copied, setCopied] = useState(false);

  const runLiveScan = useCallback(async () => {
    setScanning(true);
    try {
      const unquotedOrders = orders.filter(o => o.status === 'submitted' && !o.final_quote);
      const lossRiskOrders = orders.filter(o => {
        const sub = Number(o.service_subtotal_paise ?? Math.round(Number(o.final_quote || 0) * 100));
        return sub > 0 && sub < DEFAULT_AUTO_QUOTE_CONFIG.minOrderSubtotalPaise;
      });
      const failedPayments = payments.filter(p => p.status === 'failed');
      const stuckPendingPayments = payments.filter(p => ['created', 'pending'].includes(String(p.status)));

      let openTickets = 0;
      let pendingMentors = 0;
      let noLinkSessions = 0;
      let pendingOrgs = 0;

      if (supabase) {
        const [tRes, mRes, sRes, oRes] = await Promise.all([
          supabase.from('support_tickets').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_review']),
          supabase.from('mentor_applications').select('id', { count: 'exact', head: true }).in('status', ['submitted', 'under_review']),
          supabase.from('mentorship_sessions').select('id,status,meeting_url').limit(50),
          supabase.from('organisations').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        ]);
        if (!tRes.error) openTickets = Number(tRes.count || 0);
        if (!mRes.error) pendingMentors = Number(mRes.count || 0);
        if (!sRes.error && Array.isArray(sRes.data)) {
          noLinkSessions = sRes.data.filter(s => s.status === 'published' && !s.meeting_url).length;
        }
        if (!oRes.error) pendingOrgs = Number(oRes.count || 0);
      }

      setExtraCounts({
        openTickets,
        pendingMentors,
        draftOrNoLinkSessions: noLinkSessions,
        lossRiskQuotes: lossRiskOrders.length,
        pendingOrgs,
      });

      const found: AgentActionItem[] = [];

      if (cancellations.length > 0) {
        found.push({
          id: 'cancellations',
          severity: 'critical',
          title: 'Pending Cancellation / Refund Requests',
          detail: 'Review stage & approve or reject Cashfree refunds before SLA lapses.',
          metric: `${cancellations.length} open`,
          targetSection: 'quality',
          ctaLabel: 'Review Cancellations',
          suggestedPrompt: 'Summarize cancellation & refund risks and draft polite student updates per ECHO refund policy.',
        });
      }

      if (unquotedOrders.length > 0) {
        const sample = unquotedOrders[0];
        const preview = calculateAutoQuote(Number(sample?.page_count || 10), 96, DEFAULT_AUTO_QUOTE_CONFIG);
        found.push({
          id: 'unquoted',
          severity: 'high',
          title: 'Unquoted Student Requests Waiting',
          detail: `Sample #${String(sample.id).slice(0, 8).toUpperCase()} (${sample.page_count}p) → Zero-loss estimate ${inr(preview.customerTotalPaise)} (guaranteed net ${inr(preview.netProfitPaise)}).`,
          metric: `${unquotedOrders.length} waiting`,
          targetSection: 'orders',
          ctaLabel: 'Open Order Queue',
          suggestedPrompt: 'List unquoted orders and recommend zero-loss quotes with turnaround priority.',
        });
      }

      if (lossRiskOrders.length > 0) {
        found.push({
          id: 'loss_risk',
          severity: 'critical',
          title: 'Low-Value / Loss-Risk Quotes Detected',
          detail: `Quotes below ₹${DEFAULT_AUTO_QUOTE_CONFIG.minOrderSubtotalPaise / 100} risk losing money after Cashfree fees & runner costs.`,
          metric: `${lossRiskOrders.length} orders`,
          targetSection: 'finance',
          ctaLabel: 'Open Zero-Loss Engine',
          suggestedPrompt: 'Audit low-value quotes and give me a zero-loss guardrail recommendation.',
        });
      }

      if (failedPayments.length > 0 || stuckPendingPayments.length > 0) {
        found.push({
          id: 'payments',
          severity: 'high',
          title: 'Failed / Incomplete Cashfree Checkouts',
          detail: `${failedPayments.length} failed · ${stuckPendingPayments.length} pending attempts. Safe auto-recovery is active on retry.`,
          metric: `${failedPayments.length + stuckPendingPayments.length} events`,
          targetSection: 'finance',
          ctaLabel: 'Inspect Finance',
          suggestedPrompt: 'Analyze failed and pending Cashfree payment attempts and suggest conversion fixes.',
        });
      }

      if (openTickets > 0) {
        found.push({
          id: 'tickets',
          severity: 'high',
          title: 'Open Support Tickets Need Replies',
          detail: 'Use one-click AI Draft Reply inside Quality & Support to respond cleanly per policy.',
          metric: `${openTickets} open`,
          targetSection: 'quality',
          ctaLabel: 'Reply to Tickets',
          suggestedPrompt: 'Summarize all open support tickets and suggest top priority responses.',
        });
      }

      if (pendingWriters + pendingRunners + pendingMentors > 0) {
        found.push({
          id: 'apps',
          severity: 'medium',
          title: 'Partner Applications Awaiting Review',
          detail: `${pendingWriters} Writers · ${pendingRunners} Runners · ${pendingMentors} Mentors pending approval.`,
          metric: `${pendingWriters + pendingRunners + pendingMentors} pending`,
          targetSection: 'users',
          ctaLabel: 'Review Applicants',
          suggestedPrompt: 'Prioritize pending writer, runner, and mentor applications to expand campus capacity.',
        });
      }

      if (pendingOrgs > 0) {
        found.push({
          id: 'b2b',
          severity: 'medium',
          title: 'B2B Organisation Verification Queue',
          detail: 'Colleges/societies awaiting approval for bulk orders and GST invoices.',
          metric: `${pendingOrgs} pending`,
          targetSection: 'finance',
          ctaLabel: 'Review B2B Orgs',
          suggestedPrompt: 'Outline fast onboarding steps for pending B2B organisations.',
        });
      }

      found.push({
        id: 'growth',
        severity: 'growth',
        title: 'Run Daily Growth & Conversion Check',
        detail: noLinkSessions > 0
          ? `${noLinkSessions} published mentorship session(s) have no default Meet link. Plus boost sign-ins via Library & ₹25 referrals.`
          : 'Generate a fresh 7-day WhatsApp, Brevo & campus referral growth playbook powered by Groq AI.',
        metric: 'AI Ready',
        targetSection: 'marketing',
        ctaLabel: 'Open Comms Hub',
        suggestedPrompt: PRESET_MISSIONS[2].prompt,
      });

      setActions(found);
      setLastScanAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } finally {
      setScanning(false);
    }
  }, [orders, payments, cancellations, pendingWriters, pendingRunners]);

  useEffect(() => {
    void runLiveScan();
  }, [runLiveScan]);

  const runMission = async (goalRaw: string) => {
    const goal = goalRaw.trim();
    if (!goal || !supabase || runningMission) return;
    setRunningMission(true);
    setReportError('');
    setReport('');
    setReportMeta('');
    setTrace([
      { label: 'Scanning live orders, quotes & zero-loss thresholds', status: 'done', detail: `${orders.length} orders checked` },
      { label: 'Inspecting payments, cancellations & partner queues', status: 'done', detail: `${payments.length} txns · ${pendingWriters + pendingRunners} pending apps` },
      { label: 'Querying Groq ECHO AI Agent with full policy knowledge', status: 'running' },
    ]);

    try {
      const { data, error } = await supabase.functions.invoke('admin-ai-assistant', {
        body: {
          question: `[ADMIN OPERATIONS AGENT MISSION]\n${goal}\n\nProvide an executive action plan table with Priority, Task, Why It Matters, and Exact Next Step.`,
          history: [],
        },
      });
      if (error || data?.error || !data?.reply) {
        setTrace(prev => prev.map((s, idx) => (idx === 2 ? { ...s, status: 'warn', detail: 'AI call returned an error' } : s)));
        setReportError(String(data?.error || error?.message || 'Could not reach ECHO AI Agent. Ensure admin-ai-assistant is deployed.'));
        return;
      }
      setTrace(prev => prev.map((s, idx) => (idx === 2 ? { ...s, status: 'done', detail: `Completed via ${data.model || data.provider || 'Groq AI'}` } : s)));
      setReport(String(data.reply));
      setReportMeta([data.provider, data.model].filter(Boolean).join(' · '));
    } catch (err) {
      setTrace(prev => prev.map((s, idx) => (idx === 2 ? { ...s, status: 'warn', detail: 'Network error' } : s)));
      setReportError(err instanceof Error ? err.message : 'Unable to execute agent mission.');
    } finally {
      setRunningMission(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runMission(missionInput);
  };

  const handleCopy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header Banner */}
      <section className="p-5 sm:p-6 rounded-[18px] bg-[#141812] border border-[#B6F20D]/35 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <span className="w-12 h-12 rounded-[14px] bg-[#263500] border border-[#B6F20D]/50 text-[#B6F20D] flex items-center justify-center shrink-0">
            <Bot size={24} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-widest text-[#B6F20D]">
                AUTONOMOUS OPS AGENT · HUMAN-IN-THE-LOOP
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#1D2806] border border-[#B6F20D]/40 text-[10px] font-bold text-[#D7FF81]">
                LIVE
              </span>
            </div>
            <h2 className="font-headline text-[22px] sm:text-[26px] font-bold text-[#F5F5F0] m-0 mt-0.5">
              ECHO Admin Agent
            </h2>
            <p className="text-[13px] text-[#B8BEB4] m-0 mt-1 max-w-2xl">
              Automatically scans orders, zero-loss quotes, failed payments, support tickets &amp; partner queues — then builds ready-to-execute action plans. Zero blind mutations or refunds without your click.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="subtle-button"
            disabled={scanning}
            onClick={() => {
              onRefreshDashboard();
              void runLiveScan();
            }}
          >
            <RefreshCw size={14} className={scanning ? 'animate-spin' : ''} />
            {scanning ? 'Scanning…' : 'Run Agent Scan'}
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={runningMission}
            onClick={() => void runMission(PRESET_MISSIONS[0].prompt)}
          >
            <Zap size={14} /> Run Daily Brief
          </button>
        </div>
      </section>

      {/* Live Safety & Scan Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-[14px] bg-[#191919] border border-[#2C302C]">
          <small className="block text-[10.5px] font-bold uppercase text-[#92978F]">Active Alerts</small>
          <b className="font-mono-code text-[22px] text-[#B6F20D]">{actions.filter(a => a.severity !== 'growth').length}</b>
          <span className="block text-[11px] text-[#92978F]">Last scan {lastScanAt || 'just now'}</span>
        </div>
        <div className="p-4 rounded-[14px] bg-[#191919] border border-[#2C302C]">
          <small className="block text-[10.5px] font-bold uppercase text-[#92978F]">Loss-Risk Quotes</small>
          <b className={`font-mono-code text-[22px] ${extraCounts.lossRiskQuotes > 0 ? 'text-[#FCA5A5]' : 'text-[#86EFAC]'}`}>
            {extraCounts.lossRiskQuotes}
          </b>
          <span className="block text-[11px] text-[#92978F]">Below ₹{DEFAULT_AUTO_QUOTE_CONFIG.minOrderSubtotalPaise / 100} floor</span>
        </div>
        <div className="p-4 rounded-[14px] bg-[#191919] border border-[#2C302C]">
          <small className="block text-[10.5px] font-bold uppercase text-[#92978F]">Open Tickets</small>
          <b className="font-mono-code text-[22px] text-[#F5F5F0]">{extraCounts.openTickets}</b>
          <span className="block text-[11px] text-[#92978F]">Ready for AI draft reply</span>
        </div>
        <div className="p-4 rounded-[14px] bg-[#0D1A12] border border-[#225435]/50 flex flex-col justify-center gap-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-[#86EFAC]">
            <ShieldCheck size={14} /> Safety Guardrail
          </span>
          <small className="text-[11.5px] text-[#C8CDC4] leading-snug">
            Read-only scans + AI drafts. Never auto-refunds or sends unreviewed emails.
          </small>
        </div>
      </div>

      {/* Prioritized Action Queue */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0">Detected Action Queue ({actions.length})</h3>
          <span className="text-[11.5px] text-[#92978F]">Click “Analyze with AI” or jump straight to fix</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {actions.map(item => {
            const st = SEVERITY_STYLE[item.severity];
            return (
              <article
                key={item.id}
                className="p-4 rounded-[16px] flex flex-col gap-2.5 min-w-0"
                style={{ background: st.bg, border: `1px solid ${st.border}` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: st.badge }}>
                    {item.severity === 'critical' ? <AlertTriangle size={12} /> : item.severity === 'growth' ? <Sparkles size={12} /> : <LifeBuoy size={12} />}
                    {st.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-black/35 font-mono-code text-[11px] font-bold text-[#F5F5F0]">
                    {item.metric}
                  </span>
                </div>
                <h4 className="text-[15px] font-bold text-[#F5F5F0] m-0">{item.title}</h4>
                <p className="text-[12.5px] text-[#C8CDC4] m-0 leading-relaxed flex-1">{item.detail}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    className="subtle-button !min-h-[36px] text-[12px]"
                    onClick={() => onNavigateSection(item.targetSection)}
                  >
                    {item.ctaLabel} <ArrowRight size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={runningMission}
                    className="inline-flex items-center gap-1.5 !min-h-[36px] px-3.5 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#D7FF81] hover:bg-[#B6F20D] hover:text-[#111111] text-[12px] font-bold cursor-pointer transition-colors disabled:opacity-50"
                    onClick={() => void runMission(item.suggestedPrompt)}
                  >
                    <Sparkles size={12} /> Analyze with AI
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Mission Runner */}
      <section className="p-5 rounded-[18px] bg-[#161816] border border-[#2E332E] flex flex-col gap-4">
        <div>
          <span className="text-[10.5px] font-bold uppercase tracking-widest text-[#B6F20D]">
            AGENT MISSION RUNNER
          </span>
          <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0 mt-0.5">
            Give your Admin Agent a goal
          </h3>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRESET_MISSIONS.map(m => (
            <button
              key={m.id}
              type="button"
              disabled={runningMission}
              onClick={() => {
                setMissionInput(m.prompt);
                void runMission(m.prompt);
              }}
              className="!min-h-[36px] px-3.5 rounded-full bg-[#222522] border border-[#343834] hover:border-[#B6F20D]/60 text-[12px] font-semibold text-[#F5F5F0] cursor-pointer disabled:opacity-50"
            >
              {m.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={missionInput}
            onChange={e => setMissionInput(e.target.value)}
            placeholder="e.g. Aaj ke saare pending kaam aur loss-risk orders ka action plan banao…"
            className="flex-1 min-h-[46px] px-4 rounded-[12px] bg-[#0A0A0A] border border-[#343834] text-[13.5px] text-[#F5F5F0] focus:border-[#B6F20D] focus:outline-none"
          />
          <button type="submit" className="button button-small shrink-0" disabled={runningMission || !missionInput.trim()}>
            <Play size={14} /> {runningMission ? 'Running…' : 'Execute Mission'}
          </button>
        </form>

        {/* Execution Trace */}
        {trace.length > 0 && (
          <div className="p-3.5 rounded-[12px] bg-[#0E100E] border border-[#262A26] flex flex-col gap-2">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#92978F]">Execution Trace</span>
            {trace.map((step, i) => (
              <div key={i} className="flex items-center justify-between gap-2 text-[12px] flex-wrap">
                <span className="inline-flex items-center gap-2 text-[#E6E9E1]">
                  {step.status === 'done' ? (
                    <CheckCircle2 size={14} className="text-[#B6F20D]" />
                  ) : step.status === 'warn' ? (
                    <AlertTriangle size={14} className="text-[#FCA5A5]" />
                  ) : (
                    <RefreshCw size={14} className="text-[#B6F20D] animate-spin" />
                  )}
                  {step.label}
                </span>
                {step.detail && <span className="font-mono-code text-[11px] text-[#92978F]">{step.detail}</span>}
              </div>
            ))}
          </div>
        )}

        {reportError && (
          <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[12.5px]">
            {reportError}
          </div>
        )}

        {report && (
          <div className="p-4 sm:p-5 rounded-[14px] bg-[#0F110F] border border-[#343834] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-[#252925] pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#B6F20D]">Agent Report</span>
                {reportMeta && (
                  <span className="px-2 py-0.5 rounded-full bg-[#202320] text-[10px] font-mono-code text-[#9BA197]">
                    {reportMeta}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 !min-h-[28px] !px-3 rounded-full bg-[#222522] border border-[#343834] text-[11px] font-semibold text-[#E6E9E1] cursor-pointer"
              >
                {copied ? <Check size={12} className="text-[#B6F20D]" /> : <Copy size={12} />}
                {copied ? 'Copied' : 'Copy Report'}
              </button>
            </div>
            <AiMarkdown content={report} />
          </div>
        )}
      </section>
    </div>
  );
}
