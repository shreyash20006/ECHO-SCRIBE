import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  IndianRupee,
  Landmark,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatMentorshipPrice } from '../lib/mentorshipCore';
import { formatMoneyInr } from '../lib/workflowState';
import { NotificationCentre } from './NotificationCentre';
import { AdminAiCopilot } from './AdminAiCopilot';
import { UserAvatar } from './UserAvatar';
import { useAuth } from '../auth/AuthProvider';

export interface AdminAnalyticsData {
  period_days: number;
  total_users: number;
  user_growth_pct: number;
  active_orders: number;
  active_growth_pct: number;
  revenue_collected_paise: number;
  revenue_growth_pct: number;
  completed_orders: number;
  completed_growth_pct: number;
  approved_writers: number;
  approved_runners: number;
  active_runners: number;
  pending_applications: number;
  rejected_applications: number;
  captured_payments_paise: number;
  failed_payments_count: number;
  refunded_amount_paise: number;
  cod_collections_paise: number;
  pending_payouts_paise: number;
  pending_notifications: number;
  failed_notifications: number;
  last_reconciliation_at: string | null;
}

export type AdminConsoleSection =
  | 'dashboard'
  | 'agent'
  | 'orders'
  | 'users'
  | 'finance'
  | 'quality'
  | 'library'
  | 'mentorship'
  | 'marketing'
  | 'analytics'
  | 'settings';

export type AdminViewSection =
  | 'overview'
  | 'analytics'
  | 'orders'
  | 'quotes'
  | 'applications'
  | 'writers'
  | 'runners'
  | 'students'
  | 'dispatch'
  | 'payments'
  | 'collections'
  | 'payouts'
  | 'reconciliation'
  | 'mentorship'
  | 'exam_prep'
  | 'peer_tutoring'
  | 'catalogue'
  | 'disputes'
  | 'logs'
  | 'health'
  | 'broadcasts'
  | 'all';

const SECTION_META: Record<AdminConsoleSection, { label: string; subtitle: string }> = {
  dashboard: { label: 'Dashboard', subtitle: 'Live production marketplace overview & priority queues' },
  agent: { label: 'AI Operations Agent', subtitle: 'Automated queue scans, zero-loss audits & human-approved mission plans' },
  orders: { label: 'Order Management', subtitle: 'Live orders, quotes, 4-panel order inspection & task dispatch' },
  users: { label: 'User Management', subtitle: 'Student accounts, writer applications, runner onboarding & team roster' },
  finance: { label: 'Finance', subtitle: 'Payments, COD collections, commission ledger, worker earnings & weekly payouts' },
  quality: { label: 'Quality & Support', subtitle: 'Disputes, cancellation requests, refunds, QR handovers & OTP audit events' },
  library: { label: 'Digital Library', subtitle: 'Academic streams, course resources, PDF uploads & CSV bulk import' },
  mentorship: { label: 'Mentorship', subtitle: 'Guest speakers, paid/free sessions, payment verification & post-payment meeting links' },
  marketing: { label: 'Marketing & Comms', subtitle: 'Targeted platform broadcasts & push outbox health' },
  analytics: { label: 'Analytics', subtitle: 'Calculated order velocity, revenue trends & fulfilment conversion' },
  settings: { label: 'System Settings', subtitle: 'Academic course catalogue, commercial pricing rules, security health & audit logs' },
};

interface AdminConsoleShellProps {
  activeSection: AdminConsoleSection;
  onSelectSection: (section: AdminConsoleSection) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  universalSearchResults?: ReactNode;
  dateRangeDays: number;
  onDateRangeChange: (days: number) => void;
  loading: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  signingOut?: boolean;
  adminEmail?: string;
  badges?: {
    orders?: number;
    users?: number;
    quality?: number;
  };
  children: ReactNode;
}

export function AdminConsoleShell({
  activeSection,
  onSelectSection,
  searchQuery,
  onSearchChange,
  universalSearchResults,
  dateRangeDays,
  onDateRangeChange,
  loading,
  onRefresh,
  onSignOut,
  signingOut = false,
  adminEmail = '',
  badges = {},
  children,
}: AdminConsoleShellProps) {
  const { user, profileAvatarUrl, profileDisplayName } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const el = document.querySelector('input[aria-label="Universal admin search"]') as HTMLInputElement | null;
        if (el) {
          e.preventDefault();
          el.focus();
          el.select();
        }
      } else if (e.key === 'Escape' && searchQuery) {
        onSearchChange('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchQuery, onSearchChange]);

  const navItems: Array<{ id: AdminConsoleSection; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'agent', label: 'AI Agent', icon: Sparkles },
    { id: 'orders', label: 'Order Management', icon: ReceiptText, badge: badges.orders },
    { id: 'users', label: 'User Management', icon: Users, badge: badges.users },
    { id: 'finance', label: 'Finance', icon: Landmark },
    { id: 'quality', label: 'Quality & Support', icon: ShieldCheck, badge: badges.quality },
    { id: 'library', label: 'Digital Library', icon: BookOpen },
    { id: 'mentorship', label: 'Mentorship', icon: Sparkles },
    { id: 'marketing', label: 'Marketing & Comms', icon: Megaphone },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'settings', label: 'System Settings', icon: Settings },
  ];

  const todayFormatted = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date());
    } catch {
      return new Date().toDateString();
    }
  }, []);

  const currentMeta = SECTION_META[activeSection];

  const selectSection = (section: AdminConsoleSection) => {
    onSelectSection(section);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col justify-between gap-6 h-full">
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between px-2 pt-1">
          <Link to="/" className="flex items-center gap-2.5 no-underline">
            <span className="w-9 h-9 rounded-[10px] bg-[#222522] border border-[#343834] overflow-hidden flex items-center justify-center shrink-0">
              <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="w-full h-full object-cover" />
            </span>
            <div className="flex flex-col">
              <span className="font-display text-[16px] font-bold text-[#F5F5F0] leading-none">ECHO</span>
              <span className="font-mono-code text-[11px] font-semibold text-[#B6F20D] tracking-wider mt-0.5">WORKSPACE</span>
            </div>
          </Link>
          <button
            type="button"
            className="lg:hidden w-9 h-9 rounded-[10px] bg-[#222522] border border-[#343834] flex items-center justify-center text-[#F5F5F0]"
            aria-label="Close navigation drawer"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <nav aria-label="Web Admin Console navigation" className="flex flex-col gap-1">
          <Link
            to="/admin/users"
            className="min-h-[44px] px-3 rounded-[12px] bg-[#1C2410] border border-[#B6F20D]/30 text-[#D7FF81] hover:bg-[#263500] flex items-center justify-between gap-2 text-[13px] font-semibold no-underline mb-1"
            onClick={() => setMobileOpen(false)}
          >
            <span className="flex items-center gap-2.5 min-w-0 flex-1">
              <Users size={17} className="shrink-0 text-[#B6F20D]" aria-hidden="true" />
              <span className="truncate whitespace-nowrap">User Intelligence</span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#B6F20D] text-[#111111] text-[9.5px] font-bold uppercase shrink-0">
              360°
            </span>
          </Link>
          {navItems.map(item => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                id={`nav-${item.id}`}
                onClick={() => selectSection(item.id)}
                className={
                  active
                    ? 'min-h-[44px] px-3 rounded-[12px] bg-[#263500] text-[#D7FF81] flex items-center justify-between gap-2 text-[13px] font-semibold text-left border border-[#B6F20D]/30 cursor-pointer'
                    : 'min-h-[44px] px-3 rounded-[12px] text-[#92978F] hover:bg-[#222522] hover:text-[#F5F5F0] flex items-center justify-between gap-2 text-[13px] font-semibold text-left border border-transparent cursor-pointer transition-colors'
                }
              >
                <span className="flex items-center gap-2.5 min-w-0 flex-1">
                  <Icon size={17} className="shrink-0" aria-hidden="true" />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={
                      active
                        ? 'shrink-0 whitespace-nowrap min-w-[24px] h-[22px] px-2 rounded-full bg-[#B6F20D] text-[#141F00] text-[11px] font-bold inline-flex items-center justify-center leading-none tabular-nums'
                        : 'shrink-0 whitespace-nowrap min-w-[24px] h-[22px] px-2 rounded-full bg-[#292D28] text-[#F5F5F0] text-[11px] font-semibold inline-flex items-center justify-center leading-none tabular-nums'
                    }
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="p-3.5 rounded-[16px] bg-[#222522] border border-[#343834] flex items-center gap-3">
          <UserAvatar src={profileAvatarUrl || String(user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '')} name={profileDisplayName || 'Admin'} email={adminEmail || user?.email} size="md" />
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#F5F5F0] truncate">Super Admin</span>
              <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" aria-hidden="true" />
            </div>
            <p className="font-mono-code text-[11px] text-[#92978F] break-words [overflow-wrap:anywhere] m-0">
              {adminEmail || 'admin.echoscribe.shop'}
            </p>
            <p className="text-[11px] text-[#86EFAC] m-0">Supabase RLS Enforced</p>
          </div>
        </div>

        <Link
          to="/app?home=1"
          state={{ fromHomeNav: true }}
          onClick={() => setMobileOpen(false)}
          className="min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#B6F20D] no-underline"
        >
          Student Home
        </Link>

        <div className="flex gap-2">
          <Link
            to="/app/profile"
            className="flex-1 min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#B6F20D] no-underline"
          >
            <UserRound size={14} className="shrink-0" /> Profile
          </Link>
          <button
            type="button"
            disabled={signingOut}
            onClick={onSignOut}
            className="flex-1 min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#FCA5A5] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#DC2626] cursor-pointer disabled:opacity-50"
          >
            <LogOut size={14} className="shrink-0" /> {signingOut ? 'Wait…' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="echo-admin-console min-h-screen flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside
        id="admin-sidebar"
        className="hidden lg:flex w-[280px] shrink-0 min-h-screen bg-[#171817] border-r border-[#343834] p-4 flex-col sticky top-0 max-h-screen overflow-y-auto"
      >
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#171817] border-r border-[#343834] p-4 overflow-y-auto">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#0A0A0A]">
        {/* Top Navigation Bar */}
        <header className="admin-console-header px-4 md:px-8 py-3.5 border-b border-[#343834] bg-[#171817] flex flex-wrap items-center justify-between gap-4 sticky top-0 z-20">
          <div className="console-header-main flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Toggle menu"
              className="lg:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-[12px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 id="page-title" className="console-header-title font-headline text-[20px] md:text-[22px] font-bold text-[#F5F5F0] leading-tight m-0">
                  {currentMeta.label}
                </h1>
                <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-full bg-[#263500] text-[#D7FF81] text-[11px] font-semibold">
                  {todayFormatted}
                </span>
              </div>
              <p className="console-header-subtitle text-[12px] text-[#92978F] m-0">{currentMeta.subtitle}</p>
            </div>
          </div>

          <div className="admin-console-header-actions flex items-center gap-2.5 flex-wrap w-full lg:w-auto">
            <div className="admin-console-search relative flex items-center flex-1 sm:flex-initial min-w-[200px] max-w-full">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92978F] pointer-events-none z-10" aria-hidden="true" />
              <input
                type="search"
                aria-label="Universal admin search"
                placeholder="Search ECHO-ID, email, order, payment… (Ctrl+K)"
                value={searchQuery}
                onChange={e => onSearchChange(e.target.value)}
                className="echo-console-search w-full sm:w-72 md:w-80 !pl-10 !pr-3.5 focus:border-[#B6F20D]"
              />
              {universalSearchResults}
            </div>

            <label className="admin-console-date-range inline-flex items-center gap-2 px-3.5 min-h-[42px] rounded-full bg-[#222522] border border-[#343834] text-[12px] font-semibold text-[#F5F5F0] shrink-0 whitespace-nowrap">
              <Calendar size={14} className="text-[#B6F20D] shrink-0" />
              <select
                aria-label="Analytics period"
                value={dateRangeDays}
                onChange={e => onDateRangeChange(Number(e.target.value))}
                className="adm-bare-select cursor-pointer focus:outline-none"
              >
                <option value={1} className="bg-[#171817]">Today</option>
                <option value={7} className="bg-[#171817]">7D</option>
                <option value={30} className="bg-[#171817]">30D</option>
                <option value={90} className="bg-[#171817]">90D</option>
                <option value={365} className="bg-[#171817]">1Y</option>
              </select>
            </label>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh admin data"
              title="Refresh admin data"
              className="admin-console-refresh w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center hover:border-[#B6F20D] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={17} className={loading ? 'animate-spin text-[#B6F20D]' : ''} />
            </button>

            <AdminAiCopilot />
            <NotificationCentre />
          </div>
        </header>

        <div className="p-4 md:p-8 flex flex-col gap-6 flex-1 min-w-0">
          {children}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Dashboard Pipeline Breakdown & Real-Data Revenue Trend Chart
// ============================================================================

export function OrderPipelinePanel({
  orders,
  onSelectStageFilter,
}: {
  orders: any[];
  onSelectStageFilter?: (statusFilter: string) => void;
}) {
  const total = Math.max(orders.length, 1);
  const buckets = [
    {
      label: 'Submitted & Quoted',
      filterKey: 'submitted',
      count: orders.filter(o => ['submitted', 'quoted'].includes(o.status)).length,
      barClass: 'bg-[#F59E0B]',
    },
    {
      label: 'Writer Matching / Confirmed',
      filterKey: 'matching',
      count: orders.filter(o => ['quote_confirmed', 'matching'].includes(o.status)).length,
      barClass: 'bg-[#2563EB]',
    },
    {
      label: 'Writing in Progress',
      filterKey: 'in_progress',
      count: orders.filter(o => ['assigned', 'in_progress'].includes(o.status)).length,
      barClass: 'bg-[#B6F20D]',
    },
    {
      label: 'Out for Delivery',
      filterKey: 'out_for_delivery',
      count: orders.filter(o => ['ready_for_collection', 'out_for_delivery'].includes(o.status)).length,
      barClass: 'bg-[#D7FF81]',
    },
    {
      label: 'Completed / Settled',
      filterKey: 'completed',
      count: orders.filter(o => o.status === 'completed').length,
      barClass: 'bg-[#22C55E]',
    },
  ];

  return (
    <div className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Order Pipeline</h2>
        <span className="text-[11px] font-semibold text-[#92978F]">{orders.length} live orders</span>
      </div>
      <div className="flex flex-col gap-3.5 text-[12px]">
        {buckets.map(item => {
          const pct = orders.length ? Math.round((item.count / total) * 100) : 0;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onSelectStageFilter?.(item.filterKey)}
              className="flex flex-col gap-1.5 text-left group cursor-pointer bg-transparent border-0 p-0"
            >
              <div className="flex justify-between w-full">
                <span className="text-[#92978F] group-hover:text-[#F5F5F0] transition-colors">{item.label}</span>
                <b className="font-mono-code text-[#F5F5F0]">{item.count}</b>
              </div>
              <div className="h-2 rounded-full bg-[#222522] overflow-hidden w-full">
                <div className={`h-full rounded-full ${item.barClass} transition-all duration-300`} style={{ width: `${Math.max(pct, item.count > 0 ? 6 : 0)}%` }} />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RevenueTrendChart({
  orders,
  payments,
  dateRangeDays,
  onChangeDays,
}: {
  orders: any[];
  payments: any[];
  dateRangeDays: number;
  onChangeDays: (days: number) => void;
}) {
  const buckets = useMemo(() => {
    const numBuckets = 7;
    const spanDays = dateRangeDays <= 7 ? 7 : dateRangeDays <= 30 ? 30 : 90;
    const bucketMs = (spanDays / numBuckets) * 86400000;
    const endMs = Date.now();
    const startMs = endMs - spanDays * 86400000;

    const list = Array.from({ length: numBuckets }, (_, index) => {
      const bStart = startMs + index * bucketMs;
      const bEnd = bStart + bucketMs;
      const d = new Date(bEnd);
      const label =
        spanDays <= 7
          ? d.toLocaleDateString('en-IN', { weekday: 'short' })
          : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      return {
        label,
        start: bStart,
        end: bEnd,
        revenuePaise: 0,
        orderCount: 0,
      };
    });

    payments.forEach(p => {
      if (p.status !== 'captured') return;
      const ts = new Date(p.captured_at || p.created_at).getTime();
      if (!Number.isFinite(ts) || ts < startMs || ts > endMs) return;
      const idx = Math.min(numBuckets - 1, Math.max(0, Math.floor((ts - startMs) / bucketMs)));
      list[idx].revenuePaise += Number(p.amount_paise || 0);
    });

    orders.forEach(o => {
      const ts = new Date(o.created_at).getTime();
      if (!Number.isFinite(ts) || ts < startMs || ts > endMs) return;
      const idx = Math.min(numBuckets - 1, Math.max(0, Math.floor((ts - startMs) / bucketMs)));
      list[idx].orderCount += 1;
      // Fallback order value visualization if no captured payment exists in bucket yet
      if (o.status === 'completed' && Number(o.total_amount_paise || 0) > 0 && list[idx].revenuePaise === 0) {
        list[idx].revenuePaise += Number(o.total_amount_paise || 0);
      }
    });

    const maxRev = Math.max(...list.map(x => x.revenuePaise), 0);
    const maxOrders = Math.max(...list.map(x => x.orderCount), 1);
    return list.map((b, idx) => {
      const pct = maxRev > 0 ? Math.round((b.revenuePaise / maxRev) * 100) : Math.round((b.orderCount / maxOrders) * 100);
      return {
        ...b,
        heightPct: b.revenuePaise > 0 || b.orderCount > 0 ? Math.max(18, pct) : 8,
        highlight: idx === numBuckets - 1,
        hasMetric: b.revenuePaise > 0 || b.orderCount > 0,
      };
    });
  }, [orders, payments, dateRangeDays]);

  return (
    <div className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Revenue &amp; Order Velocity</h2>
          <p className="text-[12px] text-[#92978F] m-0 mt-0.5">Calculated from captured payments and order timestamps</p>
        </div>
        <div className="flex gap-1.5">
          {[7, 30, 90].map(d => {
            const active = (d === 7 && dateRangeDays <= 7) || (d === 30 && dateRangeDays > 7 && dateRangeDays <= 30) || (d === 90 && dateRangeDays > 30);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onChangeDays(d)}
                className={
                  active
                    ? 'px-3 py-1 rounded-full bg-[#263500] text-[#D7FF81] text-[11px] font-semibold cursor-pointer border-0'
                    : 'px-3 py-1 rounded-full bg-[#222522] text-[#92978F] text-[11px] font-semibold hover:text-[#F5F5F0] cursor-pointer border-0'
                }
              >
                {d}D
              </button>
            );
          })}
        </div>
      </div>

      <div className="h-48 grid grid-cols-7 items-end gap-2 sm:gap-3 pt-4 border-b border-[#292D28] pb-3">
        {buckets.map(b => (
          <div
            key={b.label}
            title={`${b.label}: ${formatMoneyInr(b.revenuePaise)} · ${b.orderCount} order(s)`}
            className="flex flex-col items-center gap-2 h-full justify-end"
          >
            <span className="font-mono-code text-[10px] text-[#92978F] truncate max-w-full">
              {b.revenuePaise > 0 ? `₹${Math.round(b.revenuePaise / 100)}` : `${b.orderCount}o`}
            </span>
            <div
              className={
                b.highlight && b.hasMetric
                  ? 'w-full rounded-t-[8px] bg-[#B6F20D] transition-all duration-300'
                  : b.hasMetric
                    ? 'w-full rounded-t-[8px] bg-[#263500] border border-[#B6F20D]/30 hover:bg-[#B6F20D]/50 transition-all duration-300'
                    : 'w-full rounded-t-[8px] bg-[#222522]'
              }
              style={{ height: `${b.heightPct}%` }}
            />
            <span className="font-mono-code text-[11px] text-[#92978F] truncate max-w-full">{b.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// Legacy + Upgraded MetricCardsRow (Supports both standalone analytics & rich KPIs)
// ============================================================================

export function MetricCardsRow({
  analytics,
  pendingActionsCount,
  totalOrdersCount,
}: {
  analytics: AdminAnalyticsData | null;
  pendingActionsCount?: number;
  totalOrdersCount?: number;
}) {
  if (!analytics) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="h-32 rounded-[16px] bg-[#171817] border border-[#343834] animate-pulse p-5" />
        ))}
      </div>
    );
  }

  const cards = [
    {
      title: 'Revenue Collected',
      value: formatMentorshipPrice(analytics.revenue_collected_paise, false),
      badge: `${analytics.revenue_growth_pct >= 0 ? '+' : ''}${analytics.revenue_growth_pct}%`,
      badgeTone: analytics.revenue_growth_pct >= 0 ? 'bg-[#143520] text-[#86EFAC]' : 'bg-[#3B1214] text-[#FCA5A5]',
      subtitle: 'Verified captured + COD collections',
      icon: IndianRupee,
    },
    {
      title: 'Total Orders',
      value: (totalOrdersCount ?? analytics.active_orders + analytics.completed_orders).toLocaleString('en-IN'),
      badge: `${analytics.active_orders} live`,
      badgeTone: 'bg-[#263500] text-[#D7FF81]',
      subtitle: `${analytics.completed_orders} delivered successfully`,
      icon: Package,
    },
    {
      title: 'Active Campus Team',
      value: (analytics.approved_writers + analytics.approved_runners).toLocaleString('en-IN'),
      badge: `${analytics.total_users} users`,
      badgeTone: 'bg-[#11253E] text-[#93C5FD]',
      subtitle: `${analytics.approved_writers} writers · ${analytics.active_runners}/${analytics.approved_runners} runners active`,
      icon: Users,
    },
    {
      title: 'Pending Actions',
      value: (pendingActionsCount ?? analytics.pending_applications).toLocaleString('en-IN'),
      badge: analytics.failed_notifications > 0 ? `${analytics.failed_notifications} push fail` : `${analytics.pending_applications} apps`,
      badgeTone: 'bg-[#332408] text-[#FCD34D]',
      subtitle: 'Reviews, quotes & dispute queue',
      icon: AlertTriangle,
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map(c => {
        const Icon = c.icon;
        const Arrow = c.title === 'Revenue Collected' ? (analytics.revenue_growth_pct >= 0 ? ArrowUpRight : ArrowDownRight) : null;
        return (
          <div
            key={c.title}
            className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-2 hover:border-[#464B46] transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#92978F]">{c.title}</span>
              <span className="w-8 h-8 rounded-[10px] bg-[#222522] border border-[#343834] flex items-center justify-center text-[#B6F20D]">
                <Icon size={15} />
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span className="font-display text-[28px] font-bold text-[#F5F5F0] leading-tight font-mono-code">
                {c.value}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-0.5 ${c.badgeTone}`}>
                {Arrow && <Arrow size={12} />}
                {c.badge}
              </span>
            </div>
            <span className="text-[12px] text-[#92978F]">{c.subtitle}</span>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// Backwards-compatible Sidebar + Health + Future Services Panels
// ============================================================================

interface AdminSidebarProps {
  activeSection: AdminViewSection;
  onSelectSection: (section: AdminViewSection) => void;
  pendingReviewCount: number;
  activeOrdersCount: number;
  disputesCount: number;
}

export function AdminSidebar({
  activeSection,
  onSelectSection,
  pendingReviewCount,
  activeOrdersCount,
  disputesCount,
}: AdminSidebarProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (groupKey: string) => setCollapsedGroups(prev => ({ ...prev, [groupKey]: !prev[groupKey] }));

  const navGroups: Array<{ key: string; title: string; items: Array<{ id: AdminViewSection; label: string; icon: any; badge?: number; tag?: string }> }> = [
    {
      key: 'overview',
      title: 'OVERVIEW',
      items: [
        { id: 'overview', label: 'Dashboard Board', icon: LayoutDashboard },
        { id: 'analytics', label: 'Analytics & Trends', icon: BarChart3 },
      ],
    },
    {
      key: 'marketplace',
      title: 'MARKETPLACE',
      items: [
        { id: 'orders', label: 'Orders & Quotes', icon: Package, badge: activeOrdersCount },
        { id: 'applications', label: 'Applications', icon: UserPlus, badge: pendingReviewCount },
        { id: 'writers', label: 'Writer Roster', icon: Users },
        { id: 'runners', label: 'Runner Fleet', icon: Truck },
        { id: 'dispatch', label: 'Dispatch & Tasks', icon: Layers },
      ],
    },
    {
      key: 'finance',
      title: 'FINANCE',
      items: [
        { id: 'payments', label: 'Payments & Collections', icon: IndianRupee },
        { id: 'payouts', label: 'Weekly Payouts', icon: Wallet },
        { id: 'reconciliation', label: 'Reconciliation', icon: CheckCircle2 },
      ],
    },
    {
      key: 'governance',
      title: 'GOVERNANCE',
      items: [
        { id: 'broadcasts', label: 'Broadcast Centre', icon: Send },
        { id: 'disputes', label: 'Disputes & Refunds', icon: ShieldAlert, badge: disputesCount },
        { id: 'logs', label: 'Audit Logs', icon: Sparkles },
        { id: 'health', label: 'Platform Health', icon: Activity },
      ],
    },
  ];

  return (
    <aside className="admin-sidebar-nav" aria-label="Admin console navigation">
      <nav className="sidebar-groups-wrap">
        {navGroups.map(group => {
          const isCollapsed = collapsedGroups[group.key];
          return (
            <div key={group.key} className="sidebar-group">
              <button type="button" className="group-header" onClick={() => toggleGroup(group.key)} aria-expanded={!isCollapsed}>
                <span>{group.title}</span>
                {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              </button>
              {!isCollapsed && (
                <div className="group-items">
                  {group.items.map(item => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={activeSection === item.id ? 'nav-item active' : 'nav-item'}
                        onClick={() => onSelectSection(item.id)}
                      >
                        <Icon size={16} aria-hidden="true" />
                        <span className="nav-label">{item.label}</span>
                        {item.badge !== undefined && item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}

export function SystemHealthPanel({ analytics }: { analytics: AdminAnalyticsData | null }) {
  return (
    <section className="dashboard-list system-health-section">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">GOVERNANCE / INFRASTRUCTURE</span>
          <h2>Platform Health &amp; System Status</h2>
        </div>
        <span className="pill pill-success">
          <CheckCircle2 size={13} /> OPERATIONAL
        </span>
      </div>

      <div className="health-grid">
        <div className="health-card">
          <Activity size={18} className="text-[#22C55E] shrink-0" />
          <div>
            <b>Supabase Database</b>
            <small>Connectivity: Operational · RLS Enforced</small>
          </div>
        </div>

        <div className="health-card">
          <ShieldCheck size={18} className="text-[#B6F20D] shrink-0" />
          <div>
            <b>Cashfree Payment Gateway</b>
            <small>Captured: {formatMentorshipPrice(analytics?.captured_payments_paise ?? 0, false)} · Failed: {analytics?.failed_payments_count ?? 0}</small>
          </div>
        </div>

        <div className="health-card">
          <Send size={18} className="text-[#93C5FD] shrink-0" />
          <div>
            <b>FCM Push Outbox</b>
            <small>
              Pending: {analytics?.pending_notifications ?? 0} · Failed / Dead-letter: {analytics?.failed_notifications ?? 0}
            </small>
          </div>
        </div>

        <div className="health-card">
          <Clock size={18} className="text-[#FCD34D] shrink-0" />
          <div>
            <b>Reconciliation Engine</b>
            <small>
              Last Batch: {analytics?.last_reconciliation_at ? new Date(analytics.last_reconciliation_at).toLocaleString('en-IN') : 'Active'}
            </small>
          </div>
        </div>
      </div>
    </section>
  );
}

export function FutureServicesPanel() {
  return (
    <section className="dashboard-list future-services-section">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">LEARNING &amp; SERVICES / EXPANSION</span>
          <h2>ECHO Learning &amp; Academic Services</h2>
        </div>
      </div>

      <div className="services-architecture-grid">
        <div className="service-card active">
          <div className="service-card-head">
            <Sparkles size={20} className="text-[#B6F20D]" />
            <span className="pill pill-success">ACTIVE SERVICE</span>
          </div>
          <h3>Career Mentorship &amp; Guest Sessions</h3>
          <p>Verified professionals, top alumni, and guest speakers conducting live mentorship sessions.</p>
          <div className="service-features-list">
            <span>✓ Verified Speaker Directory</span>
            <span>✓ Payment-Gated Google Meet Access</span>
            <span>✓ Managed in Marketing &amp; Comms</span>
          </div>
        </div>

        <div className="service-card coming-soon">
          <div className="service-card-head">
            <BookOpen size={20} className="text-[#92978F]" />
            <span className="coming-soon-pill">
              <Lock size={12} /> INACTIVE MVP
            </span>
          </div>
          <h3>Exam Preparation (NEET / GPAT / GATE)</h3>
          <p>Reserved modular architecture — remains inactive until explicit launch approval.</p>
        </div>

        <div className="service-card coming-soon">
          <div className="service-card-head">
            <MessageSquare size={20} className="text-[#92978F]" />
            <span className="coming-soon-pill">
              <Lock size={12} /> INACTIVE MVP
            </span>
          </div>
          <h3>Peer Tutoring &amp; Subject Guidance</h3>
          <p>Reserved modular architecture — remains inactive until explicit launch approval.</p>
        </div>
      </div>
    </section>
  );
}
