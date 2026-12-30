import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  LifeBuoy,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';
import { UserAvatar } from './UserAvatar';

export interface AdminDirectoryUser {
  user_id: string;
  echo_member_id: string;
  full_name: string;
  email: string;
  phone: string;
  avatar_url?: string;
  roles: string[];
  auth_providers: string[];
  order_count: number;
  paid_total_paise: number;
  wallet_balance_paise: number;
  last_sign_in_at: string | null;
  created_at: string;
}

interface UserHistoryBundle {
  profile: {
    user_id: string;
    echo_member_id: string;
    full_name: string;
    email: string;
    phone: string;
    avatar_url?: string;
    roles: string[];
    auth_providers: string[];
    email_confirmed_at?: string | null;
    last_sign_in_at?: string | null;
    created_at?: string;
  };
  orders: any[];
  payments: any[];
  refunds: any[];
  wallet: any | null;
  wallet_txns: any[];
  mentorship_bookings: any[];
  mini_service_orders: any[];
  support_tickets: any[];
  writer_applications: any[];
  runner_applications: any[];
}

const inr = (paise: number | string | null | undefined) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const fmtDate = (iso: string | null | undefined) => {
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

export function AdminUserHistoryDrawer({
  userId,
  initialTab = 'overview',
  onClose,
  onJumpToOrder,
}: {
  userId: string;
  initialTab?: 'overview' | 'orders' | 'payments' | 'wallet' | 'services';
  onClose: () => void;
  onJumpToOrder?: (orderId: string) => void;
}) {
  const [bundle, setBundle] = useState<UserHistoryBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(initialTab);
  const [copiedKey, setCopiedKey] = useState('');

  const copy = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(k => (k === key ? '' : k)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, userId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase || !userId) return;
      setLoading(true);
      setError('');
      try {
        const { data, error: rpcErr } = await supabase.rpc('admin_get_user_history', {
          p_user_id: userId,
        });
        if (!active) return;

        if (!rpcErr && data) {
          setBundle(data as UserHistoryBundle);
          return;
        }

        // Graceful fallback before SQL proposal is executed
        const [pRes, oRes, payRes, wRes] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
          supabase.from('orders').select('id,status,page_count,final_quote,total_amount_paise,pickup_location,deadline_at,payment_mode,created_at').eq('customer_id', userId).order('created_at', { ascending: false }).limit(50),
          supabase.from('payments').select('id,order_id,amount_paise,currency,payment_type,payment_method,status,cashfree_order_id,cf_payment_id,captured_at,created_at').eq('customer_id', userId).order('created_at', { ascending: false }).limit(50),
          supabase.from('echo_wallets').select('*').eq('user_id', userId).maybeSingle(),
        ]);
        if (!active) return;
        const p = pRes.data;
        setBundle({
          profile: {
            user_id: userId,
            echo_member_id: p?.echo_member_id || `UID-${userId.slice(0, 6).toUpperCase()}`,
            full_name: p?.full_name || 'ECHO User',
            email: p?.email || '(Run SQL for full auth email)',
            phone: p?.phone || '',
            avatar_url: p?.avatar_url || '',
            roles: [],
            auth_providers: [],
            created_at: p?.created_at,
          },
          orders: oRes.data ?? [],
          payments: payRes.data ?? [],
          refunds: [],
          wallet: wRes.data ?? null,
          wallet_txns: [],
          mentorship_bookings: [],
          mini_service_orders: [],
          support_tickets: [],
          writer_applications: [],
          runner_applications: [],
        });
        if (rpcErr && !isMissingMentorshipSchemaError(rpcErr)) {
          setError(rpcErr.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const paidTotal = useMemo(
    () => (bundle?.payments ?? []).filter(p => p.status === 'captured').reduce((s, p) => s + Number(p.amount_paise || 0), 0),
    [bundle],
  );

  return (
    <div
      className="fixed inset-0 z-[96] bg-black/70 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="User 360° history"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <aside className="w-full max-w-[660px] h-full bg-[#0F110F] border-l border-[#343834] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-[#262A26] bg-[#151715] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar
              src={bundle?.profile?.avatar_url}
              name={bundle?.profile?.full_name}
              email={bundle?.profile?.email}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0 truncate">
                  {bundle?.profile?.full_name || 'Loading user…'}
                </h3>
                {bundle?.profile?.echo_member_id && (
                  <button
                    type="button"
                    onClick={() => void copy('id', bundle.profile.echo_member_id)}
                    className="inline-flex items-center gap-1 !min-h-[24px] !px-2.5 !py-0 rounded-full bg-[#263500] border border-[#B6F20D]/45 font-mono-code text-[11px] font-bold text-[#D7FF81] cursor-pointer"
                    title="Copy Member ID"
                  >
                    {bundle.profile.echo_member_id}
                    {copiedKey === 'id' ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                )}
              </div>
              {bundle?.profile?.email && (
                <button
                  type="button"
                  onClick={() => void copy('email', bundle.profile.email)}
                  className="mt-1 inline-flex items-center gap-1.5 !min-h-0 !p-0 bg-transparent border-0 text-[12.5px] text-[#B8BEB4] hover:text-[#B6F20D] cursor-pointer truncate max-w-full"
                  title="Copy email"
                >
                  <span className="truncate">{bundle.profile.email}</span>
                  {copiedKey === 'email' ? <Check size={12} className="text-[#B6F20D] shrink-0" /> : <Copy size={11} className="shrink-0" />}
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user profile drawer"
            className="w-9 h-9 !min-h-[36px] !p-0 rounded-[10px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Summary KPIs */}
        {bundle && (
          <div className="px-5 py-3 bg-[#121412] border-b border-[#252925] grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-[10px] bg-[#181B18] border border-[#2C302C]">
              <small className="block text-[10px] text-[#92978F] uppercase">Orders</small>
              <b className="font-mono-code text-[15px] text-[#F5F5F0]">{bundle.orders.length}</b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#181B18] border border-[#2C302C]">
              <small className="block text-[10px] text-[#92978F] uppercase">Total Paid</small>
              <b className="font-mono-code text-[15px] text-[#B6F20D]">{inr(paidTotal)}</b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#181B18] border border-[#2C302C]">
              <small className="block text-[10px] text-[#92978F] uppercase">Echo Wallet</small>
              <b className="font-mono-code text-[15px] text-[#D7FF81]">{inr(bundle.wallet?.balance_paise)}</b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#181B18] border border-[#2C302C]">
              <small className="block text-[10px] text-[#92978F] uppercase">Tickets</small>
              <b className="font-mono-code text-[15px] text-[#F5F5F0]">{bundle.support_tickets.length}</b>
            </div>
          </div>
        )}

        {/* Drawer Tabs */}
        <div className="px-5 pt-3 border-b border-[#252925] flex items-center gap-1.5 overflow-x-auto bg-[#121412]">
          {([
            ['overview', 'Overview', UserRound],
            ['orders', `Orders (${bundle?.orders.length ?? 0})`, Package],
            ['payments', `Payments (${bundle?.payments.length ?? 0})`, CreditCard],
            ['wallet', 'Wallet', Wallet],
            ['services', 'Services & Tickets', Sparkles],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={
                tab === key
                  ? 'inline-flex items-center gap-1.5 !min-h-[36px] px-3.5 pb-2.5 rounded-t-[10px] bg-[#0F110F] border border-b-0 border-[#343834] text-[#D7FF81] text-[12px] font-bold whitespace-nowrap cursor-pointer'
                  : 'inline-flex items-center gap-1.5 !min-h-[36px] px-3.5 pb-2.5 bg-transparent border-0 text-[#92978F] hover:text-[#F5F5F0] text-[12px] font-semibold whitespace-nowrap cursor-pointer'
              }
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
          {loading ? (
            <div className="p-8 text-center text-[13px] text-[#92978F]">Loading full account history…</div>
          ) : error ? (
            <div className="p-3 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[12.5px]">{error}</div>
          ) : !bundle ? (
            <div className="p-8 text-center text-[13px] text-[#92978F]">User record not found.</div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="flex flex-col gap-3">
                  <div className="p-4 rounded-[14px] bg-[#161816] border border-[#2C302C] grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
                    <div><small className="block text-[#92978F]">Member ID</small><b className="font-mono-code text-[#D7FF81]">{bundle.profile.echo_member_id}</b></div>
                    <div><small className="block text-[#92978F]">Phone</small><b className="text-[#F5F5F0]">{bundle.profile.phone || '—'}</b></div>
                    <div><small className="block text-[#92978F]">Joined</small><b className="text-[#F5F5F0]">{fmtDate(bundle.profile.created_at)}</b></div>
                    <div><small className="block text-[#92978F]">Last Sign-In</small><b className="text-[#F5F5F0]">{fmtDate(bundle.profile.last_sign_in_at)}</b></div>
                    <div><small className="block text-[#92978F]">Login Providers</small><b className="text-[#F5F5F0] uppercase">{bundle.profile.auth_providers?.length ? bundle.profile.auth_providers.join(', ') : 'email / oauth'}</b></div>
                    <div><small className="block text-[#92978F]">Roles</small><b className="text-[#F5F5F0] uppercase">{bundle.profile.roles?.length ? bundle.profile.roles.join(', ') : 'student'}</b></div>
                    <div className="sm:col-span-2"><small className="block text-[#92978F]">Auth UUID</small><code className="text-[11px] font-mono-code text-[#B8BEB4] break-all">{bundle.profile.user_id}</code></div>
                  </div>

                  {(bundle.writer_applications.length > 0 || bundle.runner_applications.length > 0) && (
                    <div className="p-4 rounded-[14px] bg-[#161816] border border-[#2C302C] flex flex-col gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#D7FF81]">Partner Applications</span>
                      {bundle.writer_applications.map(a => (
                        <div key={a.id} className="text-[12.5px] text-[#E6E9E1]">
                          Writer App · <b>{a.status}</b> · {a.college_name || '—'} · Capacity {a.weekly_page_capacity}p/wk · {fmtDate(a.created_at)}
                        </div>
                      ))}
                      {bundle.runner_applications.map(a => (
                        <div key={a.id} className="text-[12.5px] text-[#E6E9E1]">
                          Runner App · <b>{a.status}</b> · {a.college_name || '—'} · {fmtDate(a.created_at)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'orders' && (
                bundle.orders.length === 0 ? (
                  <p className="text-[13px] text-[#92978F] m-0">No manual orders placed yet.</p>
                ) : (
                  bundle.orders.map(o => (
                    <article key={o.id} className="p-4 rounded-[14px] bg-[#161816] border border-[#2C302C] flex items-center justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="font-mono-code text-[13.5px] text-[#F5F5F0]">#{String(o.id).slice(0, 8).toUpperCase()}</b>
                          <span className="px-2 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[10px] font-bold uppercase text-[#D7FF81]">{o.status.replaceAll('_', ' ')}</span>
                        </div>
                        <small className="block text-[12px] text-[#92978F] mt-1">
                          {o.page_count} pages · {o.total_amount_paise ? inr(o.total_amount_paise) : o.final_quote ? `₹${o.final_quote}` : 'Unquoted'} · {o.pickup_location || 'Campus'} · {fmtDate(o.created_at)}
                        </small>
                      </div>
                      {onJumpToOrder && (
                        <button
                          type="button"
                          onClick={() => { onJumpToOrder(String(o.id)); onClose(); }}
                          className="subtle-button !min-h-[34px] !py-1 text-[11.5px]"
                        >
                          Open <ExternalLink size={12} />
                        </button>
                      )}
                    </article>
                  ))
                )
              )}

              {tab === 'payments' && (
                <>
                  {bundle.payments.length === 0 ? (
                    <p className="text-[13px] text-[#92978F] m-0">No payment attempts yet.</p>
                  ) : (
                    bundle.payments.map(p => (
                      <article key={p.id} className="p-4 rounded-[14px] bg-[#161816] border border-[#2C302C] flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <b className="font-mono-code text-[14px] text-[#F5F5F0]">{inr(p.amount_paise)} · {String(p.payment_type || 'payment').toUpperCase()}</b>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${p.status === 'captured' ? 'bg-[#1D2806] text-[#B6F20D] border border-[#B6F20D]/40' : p.status === 'failed' ? 'bg-[#3B1214] text-[#FCA5A5]' : 'bg-[#222522] text-[#F59E0B]'}`}>
                            {p.status}
                          </span>
                        </div>
                        <small className="text-[12px] text-[#92978F]">
                          Order #{String(p.order_id || '').slice(0, 8).toUpperCase()} · {p.payment_method || 'cashfree'} · {fmtDate(p.captured_at || p.created_at)}
                        </small>
                        {(p.cashfree_order_id || p.cf_payment_id) && (
                          <code className="text-[11px] font-mono-code text-[#B8BEB4] break-all">
                            {p.cashfree_order_id || '—'} {p.cf_payment_id ? `· CF#${p.cf_payment_id}` : ''}
                          </code>
                        )}
                      </article>
                    ))
                  )}
                  {bundle.refunds.length > 0 && (
                    <div className="mt-2 flex flex-col gap-2">
                      <span className="text-[11px] font-bold uppercase text-[#FCA5A5]">Refund Logs ({bundle.refunds.length})</span>
                      {bundle.refunds.map(r => (
                        <div key={r.id} className="p-3 rounded-[12px] bg-[#241315] border border-[#DC2626]/30 text-[12px] text-[#FCA5A5]">
                          Refund {inr(r.amount_paise)} · <b>{r.status}</b> · {r.reason || '—'} · {fmtDate(r.created_at)}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {tab === 'wallet' && (
                <div className="flex flex-col gap-3">
                  <div className="p-4 rounded-[14px] bg-[#1D2806] border border-[#B6F20D]/40 grid grid-cols-3 gap-3">
                    <div><small className="block text-[10.5px] text-[#D7FF81]">Balance</small><b className="font-mono-code text-[17px] text-[#B6F20D]">{inr(bundle.wallet?.balance_paise)}</b></div>
                    <div><small className="block text-[10.5px] text-[#D7FF81]">Total Credited</small><b className="font-mono-code text-[15px] text-[#F5F5F0]">{inr(bundle.wallet?.total_credited_paise)}</b></div>
                    <div><small className="block text-[10.5px] text-[#D7FF81]">Total Spent</small><b className="font-mono-code text-[15px] text-[#F5F5F0]">{inr(bundle.wallet?.total_debited_paise)}</b></div>
                  </div>
                  {bundle.wallet_txns.length === 0 ? (
                    <p className="text-[13px] text-[#92978F] m-0">No wallet transactions recorded yet.</p>
                  ) : (
                    bundle.wallet_txns.map(tx => (
                      <div key={tx.id} className="p-3 rounded-[12px] bg-[#161816] border border-[#2C302C] flex items-center justify-between gap-2 text-[12.5px]">
                        <div className="min-w-0">
                          <b className="text-[#F5F5F0]">{tx.description || tx.txn_type}</b>
                          <small className="block text-[#92978F]">{fmtDate(tx.created_at)}</small>
                        </div>
                        <span className={`font-mono-code font-bold shrink-0 ${String(tx.txn_type).includes('credit') ? 'text-[#B6F20D]' : 'text-[#FCA5A5]'}`}>
                          {String(tx.txn_type).includes('credit') ? '+' : '-'}{inr(tx.amount_paise)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'services' && (
                <div className="flex flex-col gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase text-[#D7FF81]">Mentorship Bookings ({bundle.mentorship_bookings.length})</span>
                    {bundle.mentorship_bookings.length === 0 ? (
                      <p className="text-[12.5px] text-[#92978F] mt-1">None yet.</p>
                    ) : (
                      bundle.mentorship_bookings.map(m => (
                        <div key={m.id} className="mt-2 p-3 rounded-[12px] bg-[#161816] border border-[#2C302C] text-[12.5px] text-[#E6E9E1]">
                          <b>{m.booking_status.toUpperCase()}</b> · {inr(m.amount_paise)} ({m.payment_status}) · {fmtDate(m.created_at)}
                        </div>
                      ))
                    )}
                  </div>
                  <div>
                    <span className="text-[11px] font-bold uppercase text-[#D7FF81]">Mini-Service Orders ({bundle.mini_service_orders.length})</span>
                    {bundle.mini_service_orders.length === 0 ? (
                      <p className="text-[12.5px] text-[#92978F] mt-1">None yet.</p>
                    ) : (
                      bundle.mini_service_orders.map(ms => (
                        <div key={ms.id} className="mt-2 p-3 rounded-[12px] bg-[#161816] border border-[#2C302C] text-[12.5px] text-[#E6E9E1]">
                          <b>{ms.service_title}</b> · {inr(ms.price_paise)} · {ms.order_status} · {fmtDate(ms.created_at)}
                        </div>
                      ))
                    )}
                  </div>
                  <div>
                    <span className="text-[11px] font-bold uppercase text-[#D7FF81] flex items-center gap-1.5"><LifeBuoy size={12} /> Support Tickets ({bundle.support_tickets.length})</span>
                    {bundle.support_tickets.length === 0 ? (
                      <p className="text-[12.5px] text-[#92978F] mt-1">No support tickets.</p>
                    ) : (
                      bundle.support_tickets.map(t => (
                        <div key={t.id} className="mt-2 p-3 rounded-[12px] bg-[#161816] border border-[#2C302C] text-[12.5px] text-[#E6E9E1]">
                          <b>{t.subject}</b> · {t.status} · {fmtDate(t.created_at)}
                          {t.admin_reply && <small className="block text-[#86EFAC] mt-1">Reply: {t.admin_reply}</small>}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

export function AdminUserDirectoryPanel({
  onSelectUser,
  onUsersLoaded,
}: {
  onSelectUser: (userId: string) => void;
  onUsersLoaded?: (users: AdminDirectoryUser[]) => void;
}) {
  const [users, setUsers] = useState<AdminDirectoryUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaPending, setSchemaPending] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'paid' | 'writers' | 'runners' | 'no_orders'>('all');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('admin_list_all_users', {
        p_search: '',
        p_limit: 500,
        p_offset: 0,
      });
      if (!error && Array.isArray(data)) {
        setSchemaPending(false);
        const list = data as AdminDirectoryUser[];
        setUsers(list);
        onUsersLoaded?.(list);
        return;
      }

      // Graceful fallback using existing admin_list_students RPC before SQL proposal is run
      setSchemaPending(true);
      const { data: legacy } = await supabase.rpc('admin_list_students', { p_limit: 300, p_offset: 0 });
      const mapped: AdminDirectoryUser[] = (legacy ?? []).map((s: any, idx: number) => ({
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
      }));
      setUsers(mapped);
      onUsersLoaded?.(mapped);
    } finally {
      setLoading(false);
    }
  }, [onUsersLoaded]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter(u => {
      if (filter === 'paid' && u.paid_total_paise <= 0) return false;
      if (filter === 'writers' && !u.roles.includes('writer')) return false;
      if (filter === 'runners' && !u.roles.includes('runner')) return false;
      if (filter === 'no_orders' && u.order_count > 0) return false;
      if (!q) return true;
      return [u.echo_member_id, u.full_name, u.email, u.phone, u.user_id, ...(u.roles || [])]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q));
    });
  }, [users, search, filter]);

  const exportCsv = () => {
    const rows = [
      ['echo_member_id', 'name', 'email', 'phone', 'roles', 'providers', 'orders', 'paid_inr', 'wallet_inr', 'last_sign_in', 'joined'],
      ...filtered.map(u => [
        u.echo_member_id,
        u.full_name,
        u.email,
        u.phone,
        u.roles.join('|'),
        u.auth_providers.join('|'),
        u.order_count,
        (u.paid_total_paise / 100).toFixed(2),
        (u.wallet_balance_paise / 100).toFixed(2),
        u.last_sign_in_at || '',
        u.created_at,
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `echo-users-directory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="dashboard-list flex flex-col gap-4">
      <div className="list-heading">
        <div>
          <span className="eyebrow">USER DIRECTORY / ALL LOGINS &amp; MEMBER IDS</span>
          <h2>Signed-In Users ({users.length})</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="subtle-button" onClick={exportCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button type="button" className="subtle-button" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {schemaPending && (
        <div className="inline-message" role="status">
          Showing existing student list for now. Run <code>docs/sql-proposals/admin_member_id_and_directory.sql</code> in Supabase SQL Editor to generate permanent <b>ECHO-1001+</b> IDs for all existing &amp; new accounts and unlock full login timestamps, payments &amp; 360° history!
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92978F] pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search ECHO-1001, email, name, phone, UUID…"
            className="echo-console-search w-full text-[13px]"
          />
        </label>
        <div className="mentorship-quick-chips">
          {([
            ['all', `All (${users.length})`],
            ['paid', 'Paid'],
            ['writers', 'Writers'],
            ['runners', 'Runners'],
            ['no_orders', 'No Orders'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`mentorship-quick-chip${filter === key ? ' is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-[14px] border border-[#2C302C] bg-[#121412]">
        <table className="w-full border-collapse text-[12.5px] min-w-[780px]">
          <thead>
            <tr className="bg-[#181B18] border-b border-[#2C302C] text-[#92978F] text-left">
              <th className="px-3.5 py-2.5 font-semibold">Member ID</th>
              <th className="px-3.5 py-2.5 font-semibold">User &amp; Email</th>
              <th className="px-3.5 py-2.5 font-semibold">Roles / Auth</th>
              <th className="px-3.5 py-2.5 font-semibold">Orders</th>
              <th className="px-3.5 py-2.5 font-semibold">Paid / Wallet</th>
              <th className="px-3.5 py-2.5 font-semibold">Last Login</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">History</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[#92978F]">Loading users…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[#92978F]">No matching users found.</td></tr>
            ) : (
              filtered.map(u => (
                <tr
                  key={u.user_id}
                  onClick={() => onSelectUser(u.user_id)}
                  className="border-t border-[#222622] hover:bg-[#191D18] cursor-pointer transition-colors"
                >
                  <td className="px-3.5 py-3">
                    <span className="px-2 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/35 font-mono-code text-[11px] font-bold text-[#D7FF81] whitespace-nowrap">
                      {u.echo_member_id}
                    </span>
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar src={u.avatar_url} name={u.full_name} email={u.email} size="sm" />
                      <div className="min-w-0">
                        <b className="block text-[#F5F5F0] truncate">{u.full_name}</b>
                        <small className="block text-[#92978F] truncate">{u.email || '—'}</small>
                      </div>
                    </div>
                  </td>
                  <td className="px-3.5 py-3">
                    <span className="block text-[#E6E9E1] uppercase text-[10.5px] font-semibold">
                      {u.roles?.length ? u.roles.join(', ') : 'student'}
                    </span>
                    {u.auth_providers?.length > 0 && (
                      <small className="text-[#92978F] text-[10.5px]">{u.auth_providers.join(', ')}</small>
                    )}
                  </td>
                  <td className="px-3.5 py-3 font-mono-code text-[#F5F5F0]">{u.order_count}</td>
                  <td className="px-3.5 py-3 font-mono-code">
                    <span className="text-[#B6F20D]">{inr(u.paid_total_paise)}</span>
                    <small className="block text-[#92978F]">W: {inr(u.wallet_balance_paise)}</small>
                  </td>
                  <td className="px-3.5 py-3 text-[11.5px] text-[#B8BEB4] whitespace-nowrap">
                    {fmtDate(u.last_sign_in_at || u.created_at)}
                  </td>
                  <td className="px-3.5 py-3 text-right">
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#D7FF81]">
                      <ShieldCheck size={13} /> View
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
