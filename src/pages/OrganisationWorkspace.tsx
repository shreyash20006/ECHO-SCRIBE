import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, ExternalLink, FileSpreadsheet, Plus, ReceiptText, Trash2, Users } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { signOut } from '../components/SiteLayout';

interface OrgRow {
  id: string;
  name: string;
  org_type: string;
  city: string;
  contact_email: string;
  gstin: string | null;
  billing_address: string | null;
  status: string;
}

interface MemberRow {
  id: string;
  member_email: string;
  member_role: string;
}

interface BulkOrderRow {
  id: string;
  title: string;
  service_type: string;
  quantity: number;
  target_date: string | null;
  notes: string;
  quoted_amount_paise: number | null;
  status: string;
  created_at: string;
}

interface InvoiceRow {
  id: string;
  invoice_number: string;
  amount_paise: number;
  status: string;
  pdf_url: string | null;
  issued_at: string;
}

export function OrganisationWorkspace() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [tab, setTab] = useState<'bulk' | 'members' | 'invoices' | 'profile'>('profile');
  const [modulePending, setModulePending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const [org, setOrg] = useState<OrgRow | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [bulkOrders, setBulkOrders] = useState<BulkOrderRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);

  // Profile fields
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState('college_dept');
  const [city, setCity] = useState('');
  const [contactEmail, setContactEmail] = useState(user?.email || '');
  const [gstin, setGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');

  // Member field
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'manager' | 'member'>('member');

  // Bulk order fields
  const [bulkTitle, setBulkTitle] = useState('');
  const [bulkType, setBulkType] = useState('bulk_manuals');
  const [bulkQty, setBulkQty] = useState(25);
  const [bulkDate, setBulkDate] = useState('');
  const [bulkNotes, setBulkNotes] = useState('');

  const loadAll = useCallback(async () => {
    if (!supabase || !user?.id) return;
    const { data, error } = await supabase
      .from('organisations')
      .select('*')
      .eq('owner_user_id', user.id)
      .maybeSingle();

    if (error) {
      if (isMissingMentorshipSchemaError(error)) setModulePending(true);
      return;
    }
    setModulePending(false);

    if (!data) {
      setOrg(null);
      return;
    }

    const row = data as OrgRow;
    setOrg(row);
    setOrgName(row.name);
    setOrgType(row.org_type);
    setCity(row.city);
    setContactEmail(row.contact_email);
    setGstin(row.gstin || '');
    setBillingAddress(row.billing_address || '');
    setTab(prev => (prev === 'profile' ? 'bulk' : prev));

    const [mRes, bRes, iRes] = await Promise.all([
      supabase.from('organisation_members').select('*').eq('organisation_id', row.id).order('created_at', { ascending: false }),
      supabase.from('org_bulk_orders').select('*').eq('organisation_id', row.id).order('created_at', { ascending: false }),
      supabase.from('org_invoices').select('*').eq('organisation_id', row.id).order('issued_at', { ascending: false }),
    ]);
    if (!mRes.error) setMembers((mRes.data ?? []) as MemberRow[]);
    if (!bRes.error) setBulkOrders((bRes.data ?? []) as BulkOrderRow[]);
    if (!iRes.error) setInvoices((iRes.data ?? []) as InvoiceRow[]);
  }, [user?.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveOrg = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user?.id) return;
    setBusy(true);
    setNotice('');
    try {
      const payload = {
        owner_user_id: user.id,
        name: orgName.trim(),
        org_type: orgType,
        city: city.trim(),
        contact_email: contactEmail.trim(),
        gstin: gstin.trim().toUpperCase() || null,
        billing_address: billingAddress.trim() || null,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from('organisations').upsert(payload, { onConflict: 'owner_user_id' });
      if (error) {
        if (isMissingMentorshipSchemaError(error)) {
          setModulePending(true);
          setNotice('Organisation B2B schema is not applied yet. Run docs/sql-proposals/phase4_organisations_b2b.sql in staging.');
        } else {
          setNotice(error.message);
        }
        return;
      }
      setNotice('Organisation profile saved! You can now add members and submit bulk requests.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !org) return;
    const clean = memberEmail.trim().toLowerCase();
    if (!clean.includes('@')) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('organisation_members').insert({
        organisation_id: org.id,
        member_email: clean,
        member_role: memberRole,
      });
      if (error) setNotice(error.message);
      else {
        setMemberEmail('');
        setNotice(`Added ${clean} to ${org.name}.`);
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.from('organisation_members').delete().eq('id', id);
    if (!error) setMembers(prev => prev.filter(m => m.id !== id));
  };

  const handleCreateBulk = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user?.id || !org) return;
    setBusy(true);
    setNotice('');
    try {
      const { error } = await supabase.from('org_bulk_orders').insert({
        organisation_id: org.id,
        owner_user_id: user.id,
        title: bulkTitle.trim(),
        service_type: bulkType,
        quantity: Math.max(2, Number(bulkQty) || 2),
        target_date: bulkDate || null,
        notes: bulkNotes.trim(),
      });
      if (error) setNotice(error.message);
      else {
        setBulkTitle('');
        setBulkQty(25);
        setBulkDate('');
        setBulkNotes('');
        setNotice('Bulk request submitted! ECHO SCRIBE Admin will send a custom quote.');
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(nav);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <StudentConsoleShell
      title="Organisation Portal"
      subtitle="Bulk manuals, department cohorts, members & B2B invoices"
      onSignOut={() => void handleSignOut()}
      signingOut={signingOut}
    >
      <section className="p-5 sm:p-6 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-[12px] bg-[#263500] text-[#B6F20D] flex items-center justify-center shrink-0">
            <Building2 size={22} />
          </span>
          <div>
            <h2 className="font-headline text-[21px] font-bold m-0">{org ? org.name : 'Set up your Organisation'}</h2>
            <p className="text-[13px] text-[#92978F] m-0 mt-0.5">
              {org ? `${org.city} · ${org.status.toUpperCase()} · ${members.length} members · ${bulkOrders.length} bulk requests` : 'For college departments, clubs, coaching institutes & teams needing bulk manuals or mentorship cohorts.'}
            </p>
          </div>
        </div>
      </section>

      {modulePending && (
        <div className="px-4 py-3 rounded-[12px] bg-[#171817] border border-[#F59E0B]/40 text-[#FCD34D] text-[13px]" role="status">
          Organisation B2B tables are not created on this database yet. Apply <code>docs/sql-proposals/phase4_organisations_b2b.sql</code> in Supabase SQL Editor when ready.
        </div>
      )}

      {notice && (
        <div className="px-4 py-3 rounded-[12px] bg-[#171817] border border-[#B6F20D]/40 text-[#D7FF81] text-[13px]" role="status">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {([
          ['bulk', 'Bulk Requests', FileSpreadsheet],
          ['members', 'Members', Users],
          ['invoices', 'Invoices', ReceiptText],
          ['profile', 'Org Profile', Building2],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            disabled={id !== 'profile' && !org}
            onClick={() => setTab(id)}
            className={
              tab === id
                ? 'min-h-[42px] px-4 rounded-full bg-[#B6F20D] text-[#141F00] text-[12.5px] font-bold inline-flex items-center gap-2 border border-[#B6F20D] cursor-pointer'
                : 'min-h-[42px] px-4 rounded-full bg-[#171817] text-[#F5F5F0] text-[12.5px] font-semibold inline-flex items-center gap-2 border border-[#343834] cursor-pointer disabled:opacity-40'
            }
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <section className="p-5 sm:p-6 rounded-[18px] bg-[#171817] border border-[#343834]">
          <form onSubmit={e => void handleSaveOrg(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              Organisation Name *
              <input type="text" required value={orgName} onChange={e => setOrgName(e.target.value)} placeholder="e.g. Dept. of Pharmacology" className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              Type
              <select value={orgType} onChange={e => setOrgType(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]">
                <option value="college_dept">College Department</option>
                <option value="student_club">Student Club / Society</option>
                <option value="coaching">Coaching Institute</option>
                <option value="startup">Startup / Team</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              City *
              <input type="text" required value={city} onChange={e => setCity(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              Billing Email *
              <input type="email" required value={contactEmail} onChange={e => setContactEmail(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              GSTIN (optional)
              <input type="text" value={gstin} onChange={e => setGstin(e.target.value)} placeholder="27ABCDE1234F1Z5" className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              Billing Address (optional)
              <input type="text" value={billingAddress} onChange={e => setBillingAddress(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
            </label>
            <div className="sm:col-span-2 flex justify-end">
              <button type="submit" className="button button-small" disabled={busy || modulePending}>
                {busy ? 'Saving…' : org ? 'Save Profile' : 'Create Organisation'}
              </button>
            </div>
          </form>
        </section>
      )}

      {tab === 'bulk' && org && (
        <div className="flex flex-col gap-4">
          <section className="p-5 sm:p-6 rounded-[18px] bg-[#171817] border border-[#343834]">
            <h3 className="font-headline text-[18px] font-bold m-0 mb-3">Request a Bulk Order</h3>
            <form onSubmit={e => void handleCreateBulk(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
                Title *
                <input type="text" required value={bulkTitle} onChange={e => setBulkTitle(e.target.value)} placeholder="e.g. Sem 4 Practical Manual Batch" className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
                Service Type
                <select value={bulkType} onChange={e => setBulkType(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]">
                  <option value="bulk_manuals">Bulk Handwritten Manuals</option>
                  <option value="report_formatting">Batch Report Formatting (IEEE)</option>
                  <option value="study_material">Department Study Material</option>
                  <option value="mentorship_cohort">Group Mentorship Cohort</option>
                  <option value="custom">Custom Request</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
                Quantity (units / students) *
                <input type="number" min={2} max={5000} required value={bulkQty} onChange={e => setBulkQty(Number(e.target.value) || 2)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
                Target Delivery Date
                <input type="date" value={bulkDate} onChange={e => setBulkDate(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4] sm:col-span-2">
                Requirements &amp; Specifications *
                <textarea required rows={3} value={bulkNotes} onChange={e => setBulkNotes(e.target.value)} className="p-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
              </label>
              <div className="sm:col-span-2 flex justify-end">
                <button type="submit" className="button button-small" disabled={busy}>
                  <Plus size={15} /> Submit Bulk Request
                </button>
              </div>
            </form>
          </section>

          <div className="flex flex-col gap-3">
            {bulkOrders.map(row => (
              <article key={row.id} className="p-4 sm:p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <b className="text-[15px] text-[#F5F5F0]">{row.title}</b>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[10.5px] font-bold uppercase text-[#D7FF81]">
                    {row.status.replace('_', ' ')}
                  </span>
                </div>
                <small className="text-[12px] text-[#92978F]">
                  {row.quantity} units · {row.service_type.replace('_', ' ')}{row.target_date ? ` · Target ${row.target_date}` : ''}
                  {row.quoted_amount_paise ? ` · Quote ₹${Math.round(row.quoted_amount_paise / 100).toLocaleString('en-IN')}` : ''}
                </small>
                <p className="text-[13px] text-[#C8CDC4] m-0">{row.notes}</p>
              </article>
            ))}
            {bulkOrders.length === 0 && (
              <div className="p-6 rounded-[16px] bg-[#171817] border border-[#343834] text-[#92978F] text-[13.5px]">No bulk orders requested yet.</div>
            )}
          </div>
        </div>
      )}

      {tab === 'members' && org && (
        <div className="flex flex-col gap-4">
          <form onSubmit={e => void handleAddMember(e)} className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-wrap gap-3 items-end">
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4] flex-1 min-w-[220px]">
              Member Email
              <input type="email" required value={memberEmail} onChange={e => setMemberEmail(e.target.value)} placeholder="coordinator@college.edu" className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
              Role
              <select value={memberRole} onChange={e => setMemberRole(e.target.value as 'manager' | 'member')} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]">
                <option value="member">Member</option>
                <option value="manager">Manager</option>
              </select>
            </label>
            <button type="submit" className="button button-small" disabled={busy}>Add Member</button>
          </form>

          <div className="flex flex-col gap-2">
            {members.map(m => (
              <div key={m.id} className="p-3.5 rounded-[14px] bg-[#171817] border border-[#343834] flex items-center justify-between gap-3">
                <div>
                  <b className="text-[14px] text-[#F5F5F0] block">{m.member_email}</b>
                  <small className="text-[11.5px] uppercase text-[#92978F]">{m.member_role}</small>
                </div>
                <button type="button" aria-label="Remove member" onClick={() => void handleRemoveMember(m.id)} className="w-10 h-10 rounded-full bg-[#222522] border border-[#343834] text-[#FCA5A5] flex items-center justify-center cursor-pointer">
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            {members.length === 0 && <div className="p-6 rounded-[16px] bg-[#171817] border border-[#343834] text-[#92978F] text-[13.5px]">No additional members added yet.</div>}
          </div>
        </div>
      )}

      {tab === 'invoices' && org && (
        <div className="flex flex-col gap-3">
          {invoices.map(inv => (
            <article key={inv.id} className="p-4 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-wrap items-center justify-between gap-3">
              <div>
                <b className="font-mono-code text-[15px] text-[#F5F5F0] block">{inv.invoice_number}</b>
                <small className="text-[12px] text-[#92978F]">
                  ₹{Math.round(inv.amount_paise / 100).toLocaleString('en-IN')} · {inv.status.toUpperCase()} · {new Date(inv.issued_at).toLocaleDateString('en-IN')}
                </small>
              </div>
              {inv.pdf_url && (
                <a href={inv.pdf_url} target="_blank" rel="noopener noreferrer" className="subtle-button no-underline">
                  Download PDF <ExternalLink size={14} />
                </a>
              )}
            </article>
          ))}
          {invoices.length === 0 && <div className="p-6 rounded-[16px] bg-[#171817] border border-[#343834] text-[#92978F] text-[13.5px]">No B2B invoices issued yet.</div>}
        </div>
      )}
    </StudentConsoleShell>
  );
}
