import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Building2, ExternalLink, FileSpreadsheet, Plus, ReceiptText, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';

interface OrgAdminRow {
  id: string;
  name: string;
  org_type: string;
  city: string;
  contact_email: string;
  gstin: string | null;
  billing_address: string | null;
  status: 'pending' | 'verified' | 'suspended';
  created_at: string;
}

interface BulkOrderAdminRow {
  id: string;
  organisation_id: string;
  title: string;
  service_type: string;
  quantity: number;
  target_date: string | null;
  notes: string;
  quoted_amount_paise: number | null;
  status: 'requested' | 'quoted' | 'approved' | 'in_progress' | 'completed' | 'cancelled';
  created_at: string;
}

interface InvoiceAdminRow {
  id: string;
  organisation_id: string;
  bulk_order_id: string | null;
  invoice_number: string;
  amount_paise: number;
  status: 'issued' | 'paid' | 'void';
  pdf_url: string | null;
  issued_at: string;
}

function formatInr(paise: number | null | undefined): string {
  if (!paise) return '₹0';
  return `₹${Math.round(Number(paise) / 100).toLocaleString('en-IN')}`;
}

export function AdminOrganisationsPanel({ onMessage }: { onMessage: (msg: string) => void }) {
  const [tab, setTab] = useState<'orgs' | 'bulk' | 'invoices'>('orgs');
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);
  const [busyId, setBusyId] = useState('');

  const [orgs, setOrgs] = useState<OrgAdminRow[]>([]);
  const [bulkOrders, setBulkOrders] = useState<BulkOrderAdminRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceAdminRow[]>([]);
  const [quoteDrafts, setQuoteDrafts] = useState<Record<string, string>>({});

  // Issue invoice form
  const [invOrgId, setInvOrgId] = useState('');
  const [invBulkId, setInvBulkId] = useState('');
  const [invNumber, setInvNumber] = useState(() => `ECHO-B2B-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`);
  const [invAmountRupees, setInvAmountRupees] = useState('');
  const [invPdfUrl, setInvPdfUrl] = useState('');

  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [oRes, bRes, iRes] = await Promise.all([
        supabase.from('organisations').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('org_bulk_orders').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('org_invoices').select('*').order('issued_at', { ascending: false }).limit(50),
      ]);
      const missing =
        isMissingMentorshipSchemaError(oRes.error) ||
        isMissingMentorshipSchemaError(bRes.error) ||
        isMissingMentorshipSchemaError(iRes.error);
      setSchemaPending(missing);

      if (!oRes.error) {
        const list = (oRes.data ?? []) as OrgAdminRow[];
        setOrgs(list);
        setInvOrgId(prev => prev || list[0]?.id || '');
      }
      if (!bRes.error) setBulkOrders((bRes.data ?? []) as BulkOrderAdminRow[]);
      if (!iRes.error) setInvoices((iRes.data ?? []) as InvoiceAdminRow[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const orgNameById = new Map(orgs.map(o => [o.id, o.name]));

  const handleOrgStatus = async (row: OrgAdminRow, status: OrgAdminRow['status']) => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const { error } = await supabase
        .from('organisations')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', row.id);
      if (error) onMessage(error.message);
      else {
        onMessage(`Organisation "${row.name}" marked ${status.toUpperCase()}.`);
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleBulkUpdate = async (row: BulkOrderAdminRow, status: BulkOrderAdminRow['status']) => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const draft = quoteDrafts[row.id];
      const parsedRupees = draft !== undefined && draft.trim() !== '' ? Number(draft) : undefined;
      const quotedPaise =
        parsedRupees !== undefined && Number.isFinite(parsedRupees) && parsedRupees >= 0
          ? Math.round(parsedRupees * 100)
          : row.quoted_amount_paise;

      const { error } = await supabase
        .from('org_bulk_orders')
        .update({
          status,
          quoted_amount_paise: quotedPaise,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id);
      if (error) onMessage(error.message);
      else {
        onMessage(`Bulk order "${row.title}" marked ${status.replace('_', ' ')}.`);
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleIssueInvoice = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !invOrgId) return;
    const amount = Number(invAmountRupees);
    if (!Number.isFinite(amount) || amount < 0) {
      onMessage('Enter a valid invoice amount in INR.');
      return;
    }
    setBusyId('issue-invoice');
    try {
      const { error } = await supabase.from('org_invoices').insert({
        organisation_id: invOrgId,
        bulk_order_id: invBulkId || null,
        invoice_number: invNumber.trim(),
        amount_paise: Math.round(amount * 100),
        status: 'issued',
        pdf_url: invPdfUrl.trim() || null,
      });
      if (error) {
        onMessage(`Invoice failed: ${error.message}`);
        return;
      }
      setInvNumber(`ECHO-B2B-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`);
      setInvAmountRupees('');
      setInvPdfUrl('');
      setInvBulkId('');
      onMessage('B2B invoice issued successfully.');
      await loadAll();
    } finally {
      setBusyId('');
    }
  };

  const handleInvoiceStatus = async (row: InvoiceAdminRow, status: InvoiceAdminRow['status']) => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const { error } = await supabase.from('org_invoices').update({ status }).eq('id', row.id);
      if (error) onMessage(error.message);
      else {
        onMessage(`Invoice ${row.invoice_number} marked ${status.toUpperCase()}.`);
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const totalPaidPaise = invoices.filter(i => i.status === 'paid').reduce((sum, i) => sum + Number(i.amount_paise || 0), 0);
  const pendingBulkCount = bulkOrders.filter(b => b.status === 'requested').length;

  return (
    <section className="dashboard-list flex flex-col gap-4">
      <div className="list-heading">
        <div>
          <span className="eyebrow">PHASE 4 / B2B &amp; ORGANISATIONS</span>
          <h2>Organisations, Bulk Orders &amp; Invoices</h2>
        </div>
        <button type="button" className="subtle-button" disabled={loading} onClick={() => void loadAll()}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {schemaPending && (
        <div className="inline-message" role="status">
          Organisation B2B tables are not created yet. Run <code>docs/sql-proposals/phase4_organisations_b2b.sql</code> in Supabase SQL Editor when ready.
        </div>
      )}

      <div className="mentorship-kpi-grid">
        <div className="mentorship-kpi">
          <small>Organisations</small>
          <b>{orgs.length}</b>
          <span>{orgs.filter(o => o.status === 'pending').length} pending verification</span>
        </div>
        <div className="mentorship-kpi">
          <small>Bulk Requests</small>
          <b>{bulkOrders.length}</b>
          <span>{pendingBulkCount} awaiting quote</span>
        </div>
        <div className="mentorship-kpi mentorship-kpi--accent">
          <small>B2B Invoices Paid</small>
          <b>{formatInr(totalPaidPaise)}</b>
          <span>{invoices.length} total invoices</span>
        </div>
      </div>

      <div className="tab-row" role="tablist">
        <button type="button" className={tab === 'orgs' ? 'tab active' : 'tab'} onClick={() => setTab('orgs')}>
          <Building2 size={15} /> Organisations ({orgs.length})
        </button>
        <button type="button" className={tab === 'bulk' ? 'tab active' : 'tab'} onClick={() => setTab('bulk')}>
          <FileSpreadsheet size={15} /> Bulk Orders ({bulkOrders.length})
        </button>
        <button type="button" className={tab === 'invoices' ? 'tab active' : 'tab'} onClick={() => setTab('invoices')}>
          <ReceiptText size={15} /> Invoices ({invoices.length})
        </button>
      </div>

      {tab === 'orgs' && (
        <div className="mentorship-list">
          {orgs.map(row => (
            <article key={row.id} className="mentorship-card">
              <div className="mentorship-card-head">
                <div className="mentorship-card-title">
                  <b>{row.name}</b>
                  <small>{row.org_type.replace('_', ' ')} · {row.city} · {row.contact_email}</small>
                </div>
                <span className={`mentorship-status-pill ${row.status === 'verified' ? 'mentorship-status-pill--live' : row.status === 'suspended' ? 'mentorship-status-pill--cancelled' : 'mentorship-status-pill--draft'}`}>
                  {row.status.toUpperCase()}
                </span>
              </div>
              <div className="mentorship-meta-row">
                {row.gstin && <span className="mentorship-meta-chip">GSTIN: <code>{row.gstin}</code></span>}
                {row.billing_address && <span className="mentorship-meta-chip">{row.billing_address}</span>}
              </div>
              <div className="mentorship-card-actions">
                {row.status !== 'verified' && (
                  <button type="button" className="button button-small" disabled={busyId === row.id} onClick={() => void handleOrgStatus(row, 'verified')}>
                    Verify Org
                  </button>
                )}
                {row.status !== 'suspended' && (
                  <button type="button" className="subtle-button text-[#FCA5A5]" disabled={busyId === row.id} onClick={() => void handleOrgStatus(row, 'suspended')}>
                    Suspend
                  </button>
                )}
              </div>
            </article>
          ))}
          {orgs.length === 0 && <div className="mentorship-empty-card">No organisations registered yet.</div>}
        </div>
      )}

      {tab === 'bulk' && (
        <div className="mentorship-list">
          {bulkOrders.map(row => (
            <article key={row.id} className="mentorship-card">
              <div className="mentorship-card-head">
                <div className="mentorship-card-title">
                  <b>{row.title}</b>
                  <small>
                    {orgNameById.get(row.organisation_id) || 'Organisation'} · {row.quantity} units · {row.service_type.replace('_', ' ')}
                    {row.target_date ? ` · Due ${row.target_date}` : ''}
                    {row.quoted_amount_paise ? ` · Quote ${formatInr(row.quoted_amount_paise)}` : ''}
                  </small>
                </div>
                <span className={`mentorship-status-pill ${row.status === 'completed' ? 'mentorship-status-pill--live' : row.status === 'cancelled' ? 'mentorship-status-pill--cancelled' : 'mentorship-status-pill--draft'}`}>
                  {row.status.replace('_', ' ').toUpperCase()}
                </span>
              </div>
              <p className="mentorship-card-desc">{row.notes}</p>
              <div className="mentorship-meet-row">
                <input
                  type="number"
                  min={0}
                  placeholder="Quote amount (₹)"
                  value={quoteDrafts[row.id] ?? (row.quoted_amount_paise ? String(Math.round(row.quoted_amount_paise / 100)) : '')}
                  onChange={e => setQuoteDrafts(prev => ({ ...prev, [row.id]: e.target.value }))}
                />
                <button type="button" className="subtle-button" disabled={busyId === row.id} onClick={() => void handleBulkUpdate(row, 'quoted')}>
                  Send Quote
                </button>
                <button type="button" className="subtle-button" disabled={busyId === row.id} onClick={() => void handleBulkUpdate(row, 'in_progress')}>
                  In Progress
                </button>
                <button type="button" className="button button-small" disabled={busyId === row.id} onClick={() => void handleBulkUpdate(row, 'completed')}>
                  Complete
                </button>
                <button type="button" className="subtle-button text-[#FCA5A5]" disabled={busyId === row.id} onClick={() => void handleBulkUpdate(row, 'cancelled')}>
                  Cancel
                </button>
              </div>
            </article>
          ))}
          {bulkOrders.length === 0 && <div className="mentorship-empty-card">No bulk order requests yet.</div>}
        </div>
      )}

      {tab === 'invoices' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={e => void handleIssueInvoice(e)} className="mentorship-slot-studio">
            <div className="mentorship-slot-studio-head">
              <div>
                <span className="eyebrow">ISSUE INVOICE</span>
                <h3>Create B2B Invoice</h3>
              </div>
            </div>
            <div className="mentorship-slot-grid">
              <div className="mentorship-slot-field">
                <label>Organisation *</label>
                <select required value={invOrgId} onChange={e => setInvOrgId(e.target.value)}>
                  <option value="">Select organisation</option>
                  {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div className="mentorship-slot-field">
                <label>Bulk Order (optional)</label>
                <select value={invBulkId} onChange={e => setInvBulkId(e.target.value)}>
                  <option value="">None</option>
                  {bulkOrders.filter(b => !invOrgId || b.organisation_id === invOrgId).map(b => (
                    <option key={b.id} value={b.id}>{b.title}</option>
                  ))}
                </select>
              </div>
              <div className="mentorship-slot-field">
                <label>Invoice Number *</label>
                <input type="text" required value={invNumber} onChange={e => setInvNumber(e.target.value)} />
              </div>
              <div className="mentorship-slot-field">
                <label>Amount (INR ₹) *</label>
                <input type="number" required min={0} value={invAmountRupees} onChange={e => setInvAmountRupees(e.target.value)} />
              </div>
              <div className="mentorship-slot-field">
                <label>PDF URL (optional)</label>
                <input type="url" value={invPdfUrl} onChange={e => setInvPdfUrl(e.target.value)} placeholder="https://..." />
              </div>
            </div>
            <div className="mentorship-slot-footer">
              <span />
              <button type="submit" className="button button-small" disabled={busyId === 'issue-invoice' || schemaPending || !invOrgId}>
                <Plus size={15} /> Issue Invoice
              </button>
            </div>
          </form>

          <div className="mentorship-list">
            {invoices.map(inv => (
              <article key={inv.id} className="mentorship-card">
                <div className="mentorship-card-head">
                  <div className="mentorship-card-title">
                    <b>{inv.invoice_number}</b>
                    <small>{orgNameById.get(inv.organisation_id) || 'Organisation'} · {new Date(inv.issued_at).toLocaleDateString('en-IN')}</small>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="mentorship-slot-price-pill">{formatInr(inv.amount_paise)}</span>
                    <span className={`mentorship-status-pill ${inv.status === 'paid' ? 'mentorship-status-pill--live' : inv.status === 'void' ? 'mentorship-status-pill--cancelled' : 'mentorship-status-pill--draft'}`}>
                      {inv.status.toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="mentorship-card-actions">
                  {inv.pdf_url && (
                    <a href={inv.pdf_url} target="_blank" rel="noopener noreferrer" className="subtle-button no-underline">
                      <ExternalLink size={13} /> PDF
                    </a>
                  )}
                  {inv.status !== 'paid' && (
                    <button type="button" className="button button-small" disabled={busyId === inv.id} onClick={() => void handleInvoiceStatus(inv, 'paid')}>
                      Mark Paid
                    </button>
                  )}
                  {inv.status !== 'void' && (
                    <button type="button" className="subtle-button text-[#FCA5A5]" disabled={busyId === inv.id} onClick={() => void handleInvoiceStatus(inv, 'void')}>
                      Void
                    </button>
                  )}
                </div>
              </article>
            ))}
            {invoices.length === 0 && <div className="mentorship-empty-card">No B2B invoices issued yet.</div>}
          </div>
        </div>
      )}
    </section>
  );
}
