import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  Clock,
  Copy,
  CreditCard,
  Landmark,
  LifeBuoy,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { UserAvatar } from '../components/UserAvatar';
import { AdminUniversalSearchModal } from '../components/AdminUniversalSearchModal';

type TabKey =
  | 'overview'
  | 'journey'
  | 'logins'
  | 'orders'
  | 'payments'
  | 'payouts'
  | 'verification'
  | 'mentorship'
  | 'library'
  | 'notifications'
  | 'support';

interface Customer360Bundle {
  profile: any;
  tracking_started_at: string | null;
  auth_events: any[];
  orders: any[];
  payments: any[];
  refunds: any[];
  wallet: any | null;
  wallet_txns: any[];
  payouts: any[];
  payout_methods: any[];
  writer_applications: any[];
  runner_applications: any[];
  mentor_applications: any[];
  review_events: any[];
  mentorship_bookings: any[];
  library_purchases: any[];
  notifications: any[];
  support_tickets: any[];
  mini_service_orders: any[];
  journey_timeline: Array<{ kind: string; title: string; detail: string; source: string; ts: string }>;
}

const inr = (paise: number | string | null | undefined) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const fmt = (iso: string | null | undefined) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const TABS: Array<{ id: TabKey; label: string; icon: typeof UserRound }> = [
  { id: 'overview', label: 'Overview', icon: UserRound },
  { id: 'journey', label: 'Journey Timeline', icon: Activity },
  { id: 'logins', label: 'Login History', icon: Clock },
  { id: 'orders', label: 'Orders', icon: Package },
  { id: 'payments', label: 'Payments & Wallet', icon: CreditCard },
  { id: 'payouts', label: 'Payouts', icon: Landmark },
  { id: 'verification', label: 'Verification', icon: ShieldCheck },
  { id: 'mentorship', label: 'Mentorship', icon: Sparkles },
  { id: 'library', label: 'Digital Library', icon: BookOpen },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

export function AdminCustomer360Page() {
  const { userId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as TabKey) || 'overview';
  const [tab, setTab] = useState<TabKey>(TABS.some(t => t.id === initialTab) ? initialTab : 'overview');
  const [bundle, setBundle] = useState<Customer360Bundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [schemaPending, setSchemaPending] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [searchModalOpen, setSearchModalOpen] = useState(false);

  const changeTab = (next: TabKey) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const load = useCallback(async () => {
    if (!supabase || !userId) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_get_customer_360', {
        p_user_id: userId,
        p_section: tab,
      });
      if (!rpcErr && data) {
        setSchemaPending(false);
        setBundle(data as Customer360Bundle);
        return;
      }

      // Graceful preview fallback before v2 SQL proposal is executed
      setSchemaPending(true);
      const [pRes, oRes, payRes, wRes, pyRes, nRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('orders').select('id,status,page_count,final_quote,total_amount_paise,pickup_location,deadline_at,payment_mode,created_at').eq('customer_id', userId).order('created_at', { ascending: false }).limit(50),
        supabase.from('payments').select('id,order_id,amount_paise,currency,payment_type,payment_method,status,cashfree_order_id,cf_payment_id,captured_at,created_at').eq('customer_id', userId).order('created_at', { ascending: false }).limit(50),
        supabase.from('echo_wallets').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('worker_payouts').select('id,worker_role,amount,cycle_monday,status,utr_reference,transfer_date,created_at').eq('worker_id', userId).order('created_at', { ascending: false }).limit(50),
        supabase.from('marketplace_notifications').select('id,title,body,category,read_at,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(40),
      ]);
      const p = pRes.data;
      setBundle({
        profile: {
          user_id: userId,
          echo_member_id: p?.echo_member_id || `TMP-${userId.slice(0, 6).toUpperCase()}`,
          full_name: p?.full_name || 'ECHO User',
          email: p?.email || '(Run v2 SQL for full auth email)',
          phone: p?.phone || '',
          account_status: p?.account_status || 'active',
          roles: ['student'],
          auth_providers: [],
          created_at: p?.created_at,
        },
        tracking_started_at: null,
        auth_events: [],
        orders: oRes.data ?? [],
        payments: payRes.data ?? [],
        refunds: [],
        wallet: wRes.data ?? null,
        wallet_txns: [],
        payouts: pyRes.data ?? [],
        payout_methods: [],
        writer_applications: [],
        runner_applications: [],
        mentor_applications: [],
        review_events: [],
        mentorship_bookings: [],
        library_purchases: [],
        notifications: nRes.data ?? [],
        support_tickets: [],
        mini_service_orders: [],
        journey_timeline: (oRes.data ?? []).map((o: any) => ({
          kind: 'order_created',
          title: `Order #${String(o.id).slice(0, 8).toUpperCase()}`,
          detail: `${o.status} · ${o.page_count} pages`,
          source: 'user',
          ts: o.created_at,
        })),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Customer 360 profile.');
    } finally {
      setLoading(false);
    }
  }, [userId, tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (k: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopied(k);
      window.setTimeout(() => setCopied(c => (c === k ? '' : c)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const paidTotalPaise = useMemo(
    () => (bundle?.payments ?? []).filter(p => p.status === 'captured').reduce((s, p) => s + Number(p.amount_paise || 0), 0),
    [bundle],
  );
  const payoutTotal = useMemo(
    () => (bundle?.payouts ?? []).filter(p => p.status === 'paid').reduce((s, p) => s + Number(p.amount || 0), 0),
    [bundle],
  );

  return (
    <div className="min-h-screen bg-[#111111] text-[#F5F5F0] px-4 sm:px-6 lg:px-8 py-6 flex flex-col gap-5">
      <header className="max-w-[1380px] mx-auto w-full flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/admin/users"
            className="w-10 h-10 rounded-[12px] bg-[#191919] border border-[#343834] text-[#F5F5F0] flex items-center justify-center hover:border-[#B6F20D]"
            aria-label="Back to User Directory"
          >
            <ArrowLeft size={17} />
          </Link>
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-widest text-[#B6F20D]">
              USER INTELLIGENCE / CUSTOMER 360°
            </span>
            <h1 className="font-headline text-[22px] sm:text-[26px] font-bold m-0 leading-tight">
              {bundle?.profile?.full_name || 'Customer Profile'}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            className="inline-flex items-center gap-2 !min-h-[40px] px-3.5 rounded-full bg-[#191919] border border-[#343834] text-[12px] font-semibold text-[#F5F5F0] cursor-pointer"
          >
            <Search size={14} className="text-[#B6F20D]" /> Ctrl+K
          </button>
          <button type="button" className="subtle-button" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </header>

      <main className="max-w-[1380px] mx-auto w-full flex flex-col gap-4">
        {schemaPending && (
          <div className="p-3.5 rounded-[12px] bg-[#1F2415] border border-[#B6F20D]/35 text-[12.5px] text-[#D7FF81]">
            Preview fallback active. Run <code className="text-[#F5F5F0]">docs/sql-proposals/admin_user_intelligence_v2.sql</code> in staging SQL Editor to unlock permanent <b>ECH-000001</b> IDs, full 11-tab history, login tracking &amp; access audit logging.
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[13px]">{error}</div>
        )}

        {/* Identity Header */}
        {bundle?.profile && (
          <section className="p-5 rounded-[18px] bg-[#191919] border border-[#2C302C] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <UserAvatar name={bundle.profile.full_name} email={bundle.profile.email} size="lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copy('eid', bundle.profile.echo_member_id)}
                    className="inline-flex items-center gap-1.5 !min-h-[28px] !px-3 rounded-full bg-[#263500] border border-[#B6F20D]/50 font-mono-code text-[12px] font-bold text-[#D7FF81] cursor-pointer"
                  >
                    {bundle.profile.echo_member_id}
                    {copied === 'eid' ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#222222] border border-[#343834] text-[10.5px] font-bold uppercase text-[#B6F20D]">
                    {bundle.profile.account_status || 'active'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void copy('email', bundle.profile.email)}
                  className="mt-1.5 inline-flex items-center gap-1.5 !min-h-0 !p-0 bg-transparent border-0 text-[13px] text-[#C8CDC4] hover:text-[#B6F20D] cursor-pointer break-all"
                >
                  {bundle.profile.email}
                  {copied === 'email' ? <Check size={12} className="text-[#B6F20D]" /> : <Copy size={11} />}
                </button>
                <div className="mt-1 text-[11.5px] text-[#92978F]">
                  Joined {fmt(bundle.profile.created_at)} · Last login {fmt(bundle.profile.last_sign_in_at)} · Roles: {(bundle.profile.roles || ['student']).join(', ').toUpperCase()}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full lg:w-auto">
              <div className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[10px] text-[#92978F] uppercase">Orders</small><b className="font-mono-code text-[17px] text-[#F5F5F0]">{bundle.orders.length}</b></div>
              <div className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[10px] text-[#92978F] uppercase">Paid</small><b className="font-mono-code text-[17px] text-[#B6F20D]">{inr(paidTotalPaise)}</b></div>
              <div className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[10px] text-[#92978F] uppercase">Wallet</small><b className="font-mono-code text-[17px] text-[#D7FF81]">{inr(bundle.wallet?.balance_paise)}</b></div>
              <div className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[10px] text-[#92978F] uppercase">Payouts</small><b className="font-mono-code text-[17px] text-[#F5F5F0]">₹{payoutTotal.toFixed(0)}</b></div>
            </div>
          </section>
        )}

        {/* 11-Tab Navigation */}
        <nav className="flex items-center gap-1.5 overflow-x-auto pb-1" aria-label="Customer 360 sections">
          {TABS.map(t => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => changeTab(t.id)}
                className={
                  active
                    ? 'inline-flex items-center gap-1.5 !min-h-[38px] px-3.5 rounded-full bg-[#B6F20D] text-[#111111] border border-[#B6F20D] text-[12px] font-bold whitespace-nowrap cursor-pointer shrink-0'
                    : 'inline-flex items-center gap-1.5 !min-h-[38px] px-3.5 rounded-full bg-[#191919] text-[#C8CDC4] border border-[#2C302C] hover:border-[#B6F20D]/50 text-[12px] font-semibold whitespace-nowrap cursor-pointer shrink-0'
                }
              >
                <Icon size={13} /> {t.label}
              </button>
            );
          })}
        </nav>

        {/* Active Tab Content */}
        <section className="p-5 rounded-[18px] bg-[#191919] border border-[#2C302C] flex flex-col gap-3">
          {loading ? (
            <div className="p-8 text-center text-[#92978F]">Loading section data…</div>
          ) : !bundle ? (
            <div className="p-8 text-center text-[#92978F]">User record not found.</div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-[13px]">
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[#92978F]">ECHO ID</small><b className="font-mono-code text-[#D7FF81]">{bundle.profile.echo_member_id}</b></div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[#92978F]">Email</small><b className="break-all">{bundle.profile.email}</b></div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[#92978F]">Phone</small><b>{bundle.profile.phone || '—'}</b></div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[#92978F]">Login Providers</small><b className="uppercase">{bundle.profile.auth_providers?.length ? bundle.profile.auth_providers.join(', ') : '—'}</b></div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[#92978F]">Registration Date</small><b>{fmt(bundle.profile.created_at)}</b></div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[#92978F]">Last Successful Login</small><b>{fmt(bundle.profile.last_sign_in_at)}</b></div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] sm:col-span-2 lg:col-span-3"><small className="block text-[#92978F]">Internal Auth UUID</small><code className="font-mono-code text-[11.5px] text-[#B8BEB4] break-all">{bundle.profile.user_id}</code></div>
                </div>
              )}

              {tab === 'journey' && (
                <div className="flex flex-col gap-2.5">
                  <small className="text-[#92978F]">Chronological timeline built exclusively from real recorded events (no fabricated history).</small>
                  {bundle.journey_timeline.length === 0 ? (
                    <p className="text-[13px] text-[#92978F]">No recorded events yet.</p>
                  ) : (
                    bundle.journey_timeline.map((ev, i) => (
                      <div key={i} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] flex items-center justify-between gap-3 flex-wrap">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-[#222222] text-[10px] font-bold uppercase text-[#D7FF81]">{ev.source}</span>
                            <b className="text-[13px] text-[#F5F5F0]">{ev.title}</b>
                          </div>
                          <small className="block text-[#92978F] mt-0.5">{ev.detail}</small>
                        </div>
                        <small className="font-mono-code text-[11px] text-[#92978F]">{fmt(ev.ts)}</small>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'logins' && (
                <div className="flex flex-col gap-3">
                  <div className="p-3 rounded-[10px] bg-[#1F2415] border border-[#B6F20D]/30 text-[12px] text-[#D7FF81]">
                    {bundle.tracking_started_at
                      ? `Ongoing auth event tracking active since ${fmt(bundle.tracking_started_at)}. Earlier login events are not fabricated.`
                      : 'Only auth.users last_sign_in_at is currently recorded. Enable user_auth_events via v2 SQL for ongoing login/logout tracking.'}
                  </div>
                  <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[13px]">
                    Last sign-in timestamp: <b>{fmt(bundle.profile.last_sign_in_at)}</b> · Providers: <b>{(bundle.profile.auth_providers || []).join(', ') || '—'}</b>
                  </div>
                  {bundle.auth_events.map(ev => (
                    <div key={ev.id} className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C] flex justify-between gap-2 text-[12.5px]">
                      <span><b className="uppercase text-[#D7FF81]">{ev.event_type}</b> · {ev.provider || '—'} · {ev.device_summary || 'web'}</span>
                      <span className="font-mono-code text-[#92978F]">{fmt(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'orders' && (
                bundle.orders.length === 0 ? <p className="text-[#92978F]">No orders found.</p> : bundle.orders.map(o => (
                  <div key={o.id} className="p-4 rounded-[12px] bg-[#111111] border border-[#2C302C] flex justify-between items-center gap-3 flex-wrap">
                    <div>
                      <b className="font-mono-code text-[13.5px]">#{String(o.id).slice(0, 8).toUpperCase()}</b>{' '}
                      <span className="px-2 py-0.5 rounded-full bg-[#222222] text-[10px] font-bold uppercase text-[#D7FF81]">{o.status.replaceAll('_', ' ')}</span>
                      <small className="block text-[#92978F] mt-1">{o.page_count} pages · {o.total_amount_paise ? inr(o.total_amount_paise) : o.final_quote ? `₹${o.final_quote}` : 'Unquoted'} · {o.pickup_location || 'Campus'} · {fmt(o.created_at)}</small>
                    </div>
                    <Link to="/admin" className="subtle-button !min-h-[34px]">Manage in Admin</Link>
                  </div>
                ))
              )}

              {tab === 'payments' && (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-[12px] bg-[#1D2806] border border-[#B6F20D]/40"><small className="block text-[10px] text-[#D7FF81]">Wallet Balance</small><b className="font-mono-code text-[17px] text-[#B6F20D]">{inr(bundle.wallet?.balance_paise)}</b></div>
                    <div className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[10px] text-[#92978F]">Credited</small><b className="font-mono-code text-[16px]">{inr(bundle.wallet?.total_credited_paise)}</b></div>
                    <div className="p-3 rounded-[12px] bg-[#111111] border border-[#2C302C]"><small className="block text-[10px] text-[#92978F]">Debited</small><b className="font-mono-code text-[16px]">{inr(bundle.wallet?.total_debited_paise)}</b></div>
                  </div>
                  {bundle.payments.length === 0 ? <p className="text-[#92978F]">No Cashfree payments yet.</p> : bundle.payments.map(p => (
                    <div key={p.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[12.5px]">
                      <div className="flex justify-between gap-2 flex-wrap">
                        <b className="font-mono-code">{inr(p.amount_paise)} · {String(p.payment_type || 'payment').toUpperCase()}</b>
                        <span className={`font-bold uppercase text-[10.5px] ${p.status === 'captured' ? 'text-[#B6F20D]' : p.status === 'failed' ? 'text-[#FCA5A5]' : 'text-[#F59E0B]'}`}>{p.status}</span>
                      </div>
                      <small className="block text-[#92978F] mt-0.5">{p.cashfree_order_id || '—'} {p.cf_payment_id ? `· CF#${p.cf_payment_id}` : ''} · {fmt(p.captured_at || p.created_at)}</small>
                    </div>
                  ))}
                  {bundle.refunds.length > 0 && bundle.refunds.map(r => (
                    <div key={r.id} className="p-3 rounded-[12px] bg-[#241315] border border-[#DC2626]/30 text-[12px] text-[#FCA5A5]">
                      Refund {inr(r.amount_paise)} · <b>{r.status}</b> · {r.reason || '—'} · {fmt(r.created_at)}
                    </div>
                  ))}
                </div>
              )}

              {tab === 'payouts' && (
                <div className="flex flex-col gap-3">
                  {bundle.payout_methods.length > 0 && (
                    <div className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[12.5px]">
                      <span className="text-[10.5px] font-bold uppercase text-[#D7FF81] block mb-1">Masked Payout Methods</span>
                      {bundle.payout_methods.map(pm => (
                        <div key={pm.id}>{pm.method.toUpperCase()} · {pm.method === 'upi' ? pm.upi_id : `${pm.bank_name} ${pm.account_number_masked}`} · <b>{pm.verification_status}</b></div>
                      ))}
                    </div>
                  )}
                  {bundle.payouts.length === 0 ? <p className="text-[#92978F]">No payouts recorded.</p> : bundle.payouts.map(py => (
                    <div key={py.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] flex justify-between flex-wrap gap-2 text-[12.5px]">
                      <div><b>₹{Number(py.amount || 0).toFixed(2)} ({py.worker_role})</b> · Cycle {py.cycle_monday} {py.utr_reference ? `· UTR ${py.utr_reference}` : ''}</div>
                      <span className="uppercase text-[10.5px] font-bold text-[#D7FF81]">{py.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'verification' && (
                <div className="flex flex-col gap-2.5 text-[12.5px]">
                  {[...bundle.writer_applications.map(a => ({ ...a, _t: 'Writer' })), ...bundle.runner_applications.map(a => ({ ...a, _t: 'Runner' })), ...bundle.mentor_applications.map(a => ({ ...a, _t: 'Mentor' }))].length === 0 ? (
                    <p className="text-[#92978F]">No partner applications or verification records.</p>
                  ) : (
                    [...bundle.writer_applications.map(a => ({ ...a, _t: 'Writer' })), ...bundle.runner_applications.map(a => ({ ...a, _t: 'Runner' })), ...bundle.mentor_applications.map(a => ({ ...a, _t: 'Mentor' }))].map((a: any) => (
                      <div key={a.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C]">
                        <b>{a._t} Application</b> · <span className="uppercase text-[#D7FF81]">{a.status}</span> · {fmt(a.created_at)}
                      </div>
                    ))
                  )}
                  {bundle.review_events.map(ev => (
                    <div key={ev.id} className="p-3 rounded-[10px] bg-[#141714] border border-[#262926] text-[12px] text-[#B8BEB4]">
                      {ev.previous_status} → <b>{ev.new_status}</b> · {ev.reason || '—'} · {fmt(ev.created_at)}
                    </div>
                  ))}
                </div>
              )}

              {tab === 'mentorship' && (
                bundle.mentorship_bookings.length === 0 ? <p className="text-[#92978F]">No mentorship bookings yet.</p> : bundle.mentorship_bookings.map(m => (
                  <div key={m.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[12.5px]">
                    <b>{m.booking_status.toUpperCase()}</b> · {inr(m.amount_paise)} ({m.payment_status}) · {fmt(m.created_at)}
                  </div>
                ))
              )}

              {tab === 'library' && (
                bundle.library_purchases.length === 0 ? <p className="text-[#92978F]">No digital library purchases yet.</p> : bundle.library_purchases.map(lp => (
                  <div key={lp.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[12.5px]">
                    Resource <code>{String(lp.resource_id).slice(0, 8)}</code> · {inr(lp.price_paise)} · <b>{lp.status}</b> · {fmt(lp.created_at)}
                  </div>
                ))
              )}

              {tab === 'notifications' && (
                bundle.notifications.length === 0 ? <p className="text-[#92978F]">No notifications sent yet.</p> : bundle.notifications.map(n => (
                  <div key={n.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[12.5px]">
                    <div className="flex justify-between gap-2"><b>{n.title}</b><small className="text-[#92978F]">{fmt(n.created_at)}</small></div>
                    <small className="block text-[#B8BEB4] mt-0.5">{n.body}</small>
                  </div>
                ))
              )}

              {tab === 'support' && (
                bundle.support_tickets.length === 0 ? <p className="text-[#92978F]">No support tickets raised yet.</p> : bundle.support_tickets.map(t => (
                  <div key={t.id} className="p-3.5 rounded-[12px] bg-[#111111] border border-[#2C302C] text-[12.5px]">
                    <b>{t.subject}</b> · <span className="uppercase text-[#D7FF81]">{t.status}</span> · {fmt(t.created_at)}
                    {t.admin_reply && <small className="block text-[#86EFAC] mt-1">Admin reply: {t.admin_reply}</small>}
                  </div>
                ))
              )}
            </>
          )}
        </section>
      </main>

      <AdminUniversalSearchModal open={searchModalOpen} onClose={() => setSearchModalOpen(false)} />
    </div>
  );
}
