import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CreditCard,
  Landmark,
  LifeBuoy,
  Package,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

interface SearchResults {
  users: any[];
  orders: any[];
  payments: any[];
  payouts: any[];
  tickets: any[];
  mentorship: any[];
}

interface FlatResult {
  key: string;
  group: string;
  title: string;
  subtitle: string;
  badge: string;
  to: string;
  icon: typeof UserRound;
}

const EMPTY_RESULTS: SearchResults = {
  users: [],
  orders: [],
  payments: [],
  payouts: [],
  tickets: [],
  mentorship: [],
};

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q || !text) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-[#B6F20D]/25 text-[#D7FF81] rounded px-0.5">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function AdminUniversalSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    window.setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      setError('');
      return;
    }

    const timer = window.setTimeout(async () => {
      if (!supabase) return;
      setLoading(true);
      setError('');
      try {
        const { data, error: rpcErr } = await supabase.rpc('admin_universal_search', {
          p_query: trimmed,
          p_limit: 6,
        });
        if (!rpcErr && data) {
          setFallbackMode(false);
          setResults({
            users: Array.isArray(data.users) ? data.users : [],
            orders: Array.isArray(data.orders) ? data.orders : [],
            payments: Array.isArray(data.payments) ? data.payments : [],
            payouts: Array.isArray(data.payouts) ? data.payouts : [],
            tickets: Array.isArray(data.tickets) ? data.tickets : [],
            mentorship: Array.isArray(data.mentorship) ? data.mentorship : [],
          });
          setActiveIdx(0);
          return;
        }

        // Graceful fallback before v2 SQL proposal is executed
        setFallbackMode(true);
        const q = trimmed.toLowerCase();
        const [stuRes, ordRes, payRes] = await Promise.all([
          supabase.rpc('admin_list_students', { p_limit: 200, p_offset: 0 }),
          supabase.from('orders').select('id,customer_id,status,page_count,total_amount_paise,created_at').order('created_at', { ascending: false }).limit(150),
          supabase.from('payments').select('id,order_id,customer_id,amount_paise,status,cashfree_order_id,cf_payment_id,created_at').order('created_at', { ascending: false }).limit(150),
        ]);
        const users = (stuRes.data ?? [])
          .filter((u: any) =>
            [u.full_name, u.email, u.phone, u.user_id].filter(Boolean).some(v => String(v).toLowerCase().includes(q)),
          )
          .slice(0, 6);
        const orders = (ordRes.data ?? [])
          .filter((o: any) =>
            [o.id, o.status].filter(Boolean).some(v => String(v).toLowerCase().includes(q)),
          )
          .slice(0, 6);
        const payments = (payRes.data ?? [])
          .filter((p: any) =>
            [p.cashfree_order_id, p.cf_payment_id, p.order_id, p.status].filter(Boolean).some(v => String(v).toLowerCase().includes(q)),
          )
          .slice(0, 6);
        setResults({ users, orders, payments, payouts: [], tickets: [], mentorship: [] });
        setActiveIdx(0);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  const flatList = useMemo<FlatResult[]>(() => {
    const list: FlatResult[] = [];
    for (const u of results.users) {
      list.push({
        key: `u-${u.user_id}`,
        group: 'Users',
        title: u.full_name || 'ECHO User',
        subtitle: u.email || u.user_id,
        badge: u.echo_member_id || `UID-${String(u.user_id).slice(0, 6).toUpperCase()}`,
        to: `/admin/users/${u.user_id}`,
        icon: UserRound,
      });
    }
    for (const o of results.orders) {
      list.push({
        key: `o-${o.id}`,
        group: 'Orders',
        title: `Order #${String(o.id).slice(0, 8).toUpperCase()}`,
        subtitle: `${o.page_count ?? 0} pages · ₹${(Number(o.total_amount_paise || 0) / 100).toFixed(0)}`,
        badge: String(o.status || '').replaceAll('_', ' ').toUpperCase(),
        to: o.customer_id ? `/admin/users/${o.customer_id}?tab=orders` : '/admin',
        icon: Package,
      });
    }
    for (const p of results.payments) {
      list.push({
        key: `p-${p.id}`,
        group: 'Payments',
        title: `₹${(Number(p.amount_paise || 0) / 100).toFixed(2)} · ${String(p.status || '').toUpperCase()}`,
        subtitle: p.cf_payment_id || p.cashfree_order_id || `Order #${String(p.order_id || '').slice(0, 8).toUpperCase()}`,
        badge: 'CASHFREE',
        to: p.customer_id ? `/admin/users/${p.customer_id}?tab=payments` : '/admin',
        icon: CreditCard,
      });
    }
    for (const py of results.payouts) {
      list.push({
        key: `py-${py.id}`,
        group: 'Payouts',
        title: `Payout ₹${Number(py.amount || 0).toFixed(2)} (${py.worker_role})`,
        subtitle: py.utr_reference ? `UTR: ${py.utr_reference}` : `Status: ${py.status}`,
        badge: String(py.status || '').toUpperCase(),
        to: py.worker_id ? `/admin/users/${py.worker_id}?tab=payouts` : '/admin',
        icon: Landmark,
      });
    }
    for (const t of results.tickets) {
      list.push({
        key: `t-${t.id}`,
        group: 'Support',
        title: t.subject || 'Support Ticket',
        subtitle: `${t.category || 'general'}`,
        badge: String(t.status || '').toUpperCase(),
        to: t.user_id ? `/admin/users/${t.user_id}?tab=support` : '/admin',
        icon: LifeBuoy,
      });
    }
    for (const m of results.mentorship) {
      list.push({
        key: `m-${m.id}`,
        group: 'Mentorship',
        title: m.title || 'Mentorship Session',
        subtitle: m.session_date || '',
        badge: String(m.status || '').toUpperCase(),
        to: '/admin',
        icon: Sparkles,
      });
    }
    return list;
  }, [results]);

  const go = (to: string) => {
    navigate(to);
    onClose();
    setQuery('');
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 flex items-start justify-center p-3 sm:p-6 pt-[8vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Universal Admin Search"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-[680px] rounded-[18px] bg-[#141414] border border-[#343834] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-4 py-3 border-b border-[#262926] flex items-center gap-3 bg-[#191919]">
          <Search size={18} className="text-[#B6F20D] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx(i => Math.min(flatList.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx(i => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && flatList[activeIdx]) {
                e.preventDefault();
                go(flatList[activeIdx].to);
              }
            }}
            placeholder="Search ECH-000001, email, name, order ID, Cashfree ref, UTR…"
            className="flex-1 bg-transparent border-0 text-[14px] text-[#F5F5F0] placeholder:text-[#7E847B] focus:outline-none min-w-0"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Universal Search"
            className="w-8 h-8 !min-h-[32px] !p-0 rounded-[8px] bg-[#222222] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
          {query.trim().length < 2 ? (
            <div className="p-6 text-center flex flex-col gap-2 items-center">
              <p className="text-[13px] text-[#B8BEB4] m-0">
                Type at least 2 characters to search across <b>Users</b>, <b>Orders</b>, <b>Payments</b>, <b>Payouts</b>, <b>Mentorship</b> &amp; <b>Support</b>.
              </p>
              <button
                type="button"
                onClick={() => go('/admin/users')}
                className="mt-1 inline-flex items-center gap-1.5 !min-h-[36px] px-4 rounded-full bg-[#263500] border border-[#B6F20D]/45 text-[#D7FF81] text-[12px] font-bold cursor-pointer"
              >
                Open Full User Directory <ArrowRight size={13} />
              </button>
            </div>
          ) : loading ? (
            <div className="p-6 text-center text-[13px] text-[#92978F]">Searching ECHO database…</div>
          ) : error ? (
            <div className="p-4 rounded-[10px] bg-[#3B1214] text-[#FCA5A5] text-[12.5px]">{error}</div>
          ) : flatList.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-[#92978F]">
              No matching records found for “{query.trim()}”.
            </div>
          ) : (
            flatList.map((item, idx) => {
              const Icon = item.icon;
              const prevGroup = idx > 0 ? flatList[idx - 1].group : '';
              return (
                <div key={item.key}>
                  {item.group !== prevGroup && (
                    <div className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#92978F]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => go(item.to)}
                    className={`w-full text-left px-3 py-2.5 !min-h-[48px] rounded-[11px] border-0 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      idx === activeIdx ? 'bg-[#22281D] text-[#F5F5F0]' : 'bg-transparent hover:bg-[#1E201E] text-[#E6E9E1]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-[9px] bg-[#222222] border border-[#343834] text-[#B6F20D] flex items-center justify-center shrink-0">
                        <Icon size={15} />
                      </span>
                      <div className="min-w-0">
                        <b className="block text-[13px] truncate"><Highlight text={item.title} query={query} /></b>
                        <small className="block text-[11.5px] text-[#92978F] truncate"><Highlight text={item.subtitle} query={query} /></small>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/35 font-mono-code text-[10px] font-bold text-[#D7FF81] shrink-0 whitespace-nowrap">
                      {item.badge}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[#262926] bg-[#191919] flex items-center justify-between text-[11px] text-[#92978F]">
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
          {fallbackMode && <span className="text-[#F59E0B]">Preview fallback (run v2 SQL for full server search)</span>}
        </div>
      </div>
    </div>
  );
}
