import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { UserAvatar } from '../components/UserAvatar';
import { AdminUniversalSearchModal } from '../components/AdminUniversalSearchModal';

interface PaginatedUser {
  user_id: string;
  echo_member_id: string;
  full_name: string;
  email: string;
  phone: string;
  avatar_path?: string;
  roles: string[];
  auth_providers: string[];
  account_status: string;
  verification_status: string;
  order_count: number;
  paid_total_paise: number;
  wallet_balance_paise: number;
  last_sign_in_at: string | null;
  created_at: string;
  total_count: number;
}

const PAGE_SIZE = 25;
const inr = (paise: number | string | null | undefined) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
};

export function AdminUserDirectoryPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<PaginatedUser[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [schemaPending, setSchemaPending] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [verFilter, setVerFilter] = useState('all');
  const [hasOrders, setHasOrders] = useState<'all' | 'yes' | 'no'>('all');
  const [hasPayments, setHasPayments] = useState<'all' | 'yes' | 'no'>('all');
  const [sort, setSort] = useState('last_activity_desc');
  const [searchModalOpen, setSearchModalOpen] = useState(false);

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

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 240);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_list_users_paginated', {
        p_search: debouncedSearch,
        p_role: roleFilter,
        p_status: statusFilter,
        p_verification: verFilter,
        p_has_orders: hasOrders === 'all' ? null : hasOrders === 'yes',
        p_has_payments: hasPayments === 'all' ? null : hasPayments === 'yes',
        p_sort: sort,
        p_limit: PAGE_SIZE,
        p_offset: page * PAGE_SIZE,
      });

      if (!rpcErr && Array.isArray(data)) {
        setSchemaPending(false);
        const list = data as PaginatedUser[];
        setRows(list);
        setTotalCount(list.length > 0 ? Number(list[0].total_count || list.length) : 0);
        return;
      }

      // Graceful preview fallback before v2 SQL proposal is executed
      setSchemaPending(true);
      const { data: legacy, error: legacyErr } = await supabase.rpc('admin_list_students', { p_limit: 200, p_offset: 0 });
      if (legacyErr) {
        setError(legacyErr.message);
        setRows([]);
        setTotalCount(0);
        return;
      }
      const q = debouncedSearch.toLowerCase();
      const mapped: PaginatedUser[] = (legacy ?? [])
        .map((s: any, idx: number) => ({
          user_id: String(s.user_id),
          echo_member_id: s.echo_member_id || `TMP-${String(idx + 1).padStart(6, '0')}`,
          full_name: String(s.full_name || 'Student'),
          email: String(s.email || ''),
          phone: String(s.phone || ''),
          roles: ['student'],
          auth_providers: [],
          account_status: 'active',
          verification_status: 'unverified',
          order_count: Number(s.order_count || 0),
          paid_total_paise: 0,
          wallet_balance_paise: 0,
          last_sign_in_at: s.last_order_at || null,
          created_at: s.created_at,
          total_count: 0,
        }))
        .filter((u: PaginatedUser) => {
          if (hasOrders === 'yes' && u.order_count <= 0) return false;
          if (hasOrders === 'no' && u.order_count > 0) return false;
          if (!q) return true;
          return [u.echo_member_id, u.full_name, u.email, u.phone, u.user_id]
            .filter(Boolean)
            .some(v => String(v).toLowerCase().includes(q));
        });
      setTotalCount(mapped.length);
      setRows(mapped.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, roleFilter, statusFilter, verFilter, hasOrders, hasPayments, sort, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const clearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setRoleFilter('all');
    setStatusFilter('all');
    setVerFilter('all');
    setHasOrders('all');
    setHasPayments('all');
    setSort('last_activity_desc');
    setPage(0);
  };

  const exportCsv = () => {
    const csvRows = [
      ['echo_id', 'name', 'email', 'phone', 'roles', 'status', 'verification', 'orders', 'paid_inr', 'wallet_inr', 'last_login', 'joined'],
      ...rows.map(r => [
        r.echo_member_id,
        r.full_name,
        r.email,
        r.phone,
        (r.roles || []).join('|'),
        r.account_status,
        r.verification_status,
        r.order_count,
        (r.paid_total_paise / 100).toFixed(2),
        (r.wallet_balance_paise / 100).toFixed(2),
        r.last_sign_in_at || '',
        r.created_at,
      ]),
    ];
    const csv = csvRows.map(r => r.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `echo-user-directory-p${page + 1}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="min-h-screen bg-[#111111] text-[#F5F5F0] px-4 sm:px-6 lg:px-8 py-6 flex flex-col gap-5">
      {/* Header */}
      <header className="max-w-[1380px] mx-auto w-full flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/admin"
            className="w-10 h-10 rounded-[12px] bg-[#191919] border border-[#343834] text-[#F5F5F0] flex items-center justify-center hover:border-[#B6F20D] shrink-0"
            aria-label="Back to Admin Dashboard"
          >
            <ArrowLeft size={17} />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[#B6F20D]">
              <Users size={13} /> USER INTELLIGENCE / DIRECTORY
            </div>
            <h1 className="font-headline text-[24px] sm:text-[30px] font-bold m-0 leading-tight">
              All Registered Users ({totalCount})
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            className="inline-flex items-center gap-2 !min-h-[42px] px-4 rounded-full bg-[#191919] border border-[#343834] hover:border-[#B6F20D] text-[12.5px] font-semibold text-[#F5F5F0] cursor-pointer"
          >
            <Search size={14} className="text-[#B6F20D]" />
            <span>Universal Search</span>
            <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-[#222222] text-[10px] font-mono-code text-[#92978F]">Ctrl+K</kbd>
          </button>
          <button type="button" className="subtle-button" onClick={exportCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button type="button" className="subtle-button" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </header>

      <main className="max-w-[1380px] mx-auto w-full flex flex-col gap-4">
        {schemaPending && (
          <div className="p-3.5 rounded-[12px] bg-[#1F2415] border border-[#B6F20D]/35 text-[12.5px] text-[#D7FF81]" role="status">
            Preview mode active (showing <code>admin_list_students</code>). Run{' '}
            <code className="text-[#F5F5F0]">docs/sql-proposals/admin_user_intelligence_v2.sql</code> in staging SQL Editor to activate permanent <b>ECH-000001</b> IDs, full server-side pagination, login tracking &amp; access audits.
          </div>
        )}

        {/* Filters */}
        <section className="p-4 rounded-[16px] bg-[#191919] border border-[#2C302C] flex flex-col gap-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <label className="relative md:col-span-5 flex items-center">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92978F] pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search ECH-000001, email, name, UUID, order ID…"
                className="w-full min-h-[42px] pl-10 pr-3 rounded-[11px] bg-[#111111] border border-[#343834] text-[13px] text-[#F5F5F0] focus:border-[#B6F20D] focus:outline-none"
              />
            </label>
            <select value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setPage(0); }} className="md:col-span-2 min-h-[42px] px-3 rounded-[11px] bg-[#111111] border border-[#343834] text-[12.5px] text-[#F5F5F0]">
              <option value="all">All Roles</option>
              <option value="student">Student</option>
              <option value="writer">Writer</option>
              <option value="runner">Runner</option>
              <option value="admin">Admin</option>
            </select>
            <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(0); }} className="md:col-span-2 min-h-[42px] px-3 rounded-[11px] bg-[#111111] border border-[#343834] text-[12.5px] text-[#F5F5F0]">
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="deactivated">Deactivated</option>
            </select>
            <select value={sort} onChange={e => { setSort(e.target.value); setPage(0); }} className="md:col-span-3 min-h-[42px] px-3 rounded-[11px] bg-[#111111] border border-[#343834] text-[12.5px] text-[#F5F5F0]">
              <option value="last_activity_desc">Sort: Last Activity</option>
              <option value="created_desc">Sort: Newest Registered</option>
              <option value="created_asc">Sort: Oldest Registered</option>
              <option value="paid_desc">Sort: Highest Paid</option>
              <option value="orders_desc">Sort: Most Orders</option>
              <option value="name_asc">Sort: Name (A–Z)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                ['all', 'All Verification', verFilter, setVerFilter],
                ['verified', 'Verified', verFilter, setVerFilter],
                ['pending', 'Pending Review', verFilter, setVerFilter],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => { setVerFilter(val); setPage(0); }}
                  className={`!min-h-[32px] px-3 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                    verFilter === val ? 'bg-[#B6F20D] text-[#111111] border-[#B6F20D]' : 'bg-[#222222] text-[#C8CDC4] border-[#343834]'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => { setHasOrders(v => (v === 'yes' ? 'all' : 'yes')); setPage(0); }}
                className={`!min-h-[32px] px-3 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                  hasOrders === 'yes' ? 'bg-[#263500] text-[#D7FF81] border-[#B6F20D]/50' : 'bg-[#222222] text-[#C8CDC4] border-[#343834]'
                }`}
              >
                Has Orders
              </button>
              <button
                type="button"
                onClick={() => { setHasPayments(v => (v === 'yes' ? 'all' : 'yes')); setPage(0); }}
                className={`!min-h-[32px] px-3 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                  hasPayments === 'yes' ? 'bg-[#263500] text-[#D7FF81] border-[#B6F20D]/50' : 'bg-[#222222] text-[#C8CDC4] border-[#343834]'
                }`}
              >
                Paid Users
              </button>
            </div>
            <button type="button" onClick={clearFilters} className="!min-h-[32px] px-3 rounded-full bg-transparent border border-[#343834] text-[11.5px] text-[#92978F] hover:text-[#F5F5F0] cursor-pointer">
              Clear filters
            </button>
          </div>
        </section>

        {error && (
          <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[13px]">{error}</div>
        )}

        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto rounded-[16px] bg-[#191919] border border-[#2C302C]">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-[#222222] border-b border-[#343834] text-left text-[#92978F]">
                <th className="px-4 py-3 font-semibold">ECHO ID</th>
                <th className="px-4 py-3 font-semibold">User</th>
                <th className="px-4 py-3 font-semibold">Role(s)</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Orders</th>
                <th className="px-4 py-3 font-semibold">Paid / Wallet</th>
                <th className="px-4 py-3 font-semibold">Joined</th>
                <th className="px-4 py-3 font-semibold">Last Login</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-t border-[#262926]">
                    <td colSpan={9} className="px-4 py-3.5">
                      <div className="h-5 rounded bg-[#222222] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-[#92978F]">No users match the selected filters.</td></tr>
              ) : (
                rows.map(u => (
                  <tr
                    key={u.user_id}
                    onClick={() => navigate(`/admin/users/${u.user_id}`)}
                    className="border-t border-[#262926] hover:bg-[#20241E] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/40 font-mono-code text-[11px] font-bold text-[#D7FF81] whitespace-nowrap">
                        {u.echo_member_id}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar name={u.full_name} email={u.email} size="sm" />
                        <div className="min-w-0">
                          <b className="block text-[#F5F5F0] truncate max-w-[200px]">{u.full_name}</b>
                          <small className="block text-[#92978F] truncate max-w-[220px]">{u.email || '—'}</small>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 uppercase text-[10.5px] font-bold text-[#C8CDC4]">
                      {(u.roles || ['student']).join(', ')}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${u.account_status === 'active' ? 'bg-[#1D2806] text-[#B6F20D]' : 'bg-[#3B1214] text-[#FCA5A5]'}`}>
                        {u.account_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono-code text-[#F5F5F0]">{u.order_count}</td>
                    <td className="px-4 py-3 font-mono-code">
                      <span className="text-[#B6F20D]">{inr(u.paid_total_paise)}</span>
                      <small className="block text-[#92978F]">W: {inr(u.wallet_balance_paise)}</small>
                    </td>
                    <td className="px-4 py-3 text-[#B8BEB4] whitespace-nowrap">{fmtDate(u.created_at)}</td>
                    <td className="px-4 py-3 text-[#B8BEB4] whitespace-nowrap">{fmtDate(u.last_sign_in_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#D7FF81]">
                        <ShieldCheck size={13} /> 360°
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="lg:hidden flex flex-col gap-2.5">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-[14px] bg-[#191919] border border-[#2C302C] animate-pulse" />
            ))
          ) : rows.length === 0 ? (
            <div className="p-6 rounded-[14px] bg-[#191919] border border-[#2C302C] text-center text-[13px] text-[#92978F]">
              No users match the selected filters.
            </div>
          ) : (
            rows.map(u => (
              <button
                key={u.user_id}
                type="button"
                onClick={() => navigate(`/admin/users/${u.user_id}`)}
                className="w-full text-left p-4 rounded-[14px] bg-[#191919] border border-[#2C302C] flex flex-col gap-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/40 font-mono-code text-[10.5px] font-bold text-[#D7FF81]">
                    {u.echo_member_id}
                  </span>
                  <span className="text-[10.5px] font-bold uppercase text-[#B6F20D]">{u.account_status}</span>
                </div>
                <div>
                  <b className="block text-[14px] text-[#F5F5F0]">{u.full_name}</b>
                  <small className="block text-[12px] text-[#92978F] break-all">{u.email || '—'}</small>
                </div>
                <div className="flex flex-wrap gap-3 text-[11.5px] font-mono-code text-[#C8CDC4]">
                  <span>Orders: {u.order_count}</span>
                  <span className="text-[#B6F20D]">Paid: {inr(u.paid_total_paise)}</span>
                  <span>Last: {fmtDate(u.last_sign_in_at)}</span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <small className="text-[12px] text-[#92978F]">
            Page {page + 1} of {totalPages} · {totalCount} total accounts
          </small>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 0 || loading}
              onClick={() => setPage(p => Math.max(0, p - 1))}
              className="subtle-button !min-h-[38px]"
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage(p => p + 1)}
              className="subtle-button !min-h-[38px]"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </main>

      <AdminUniversalSearchModal open={searchModalOpen} onClose={() => setSearchModalOpen(false)} />
    </div>
  );
}
