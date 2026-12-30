import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  LifeBuoy,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';

type OpportunityCategory = 'internship' | 'hackathon' | 'scholarship' | 'fellowship' | 'workshop' | 'campus_role';

interface AdminOpportunity {
  id: string;
  title: string;
  organization: string;
  category: OpportunityCategory;
  mode: 'online' | 'campus' | 'hybrid';
  location: string | null;
  stipend_or_reward: string | null;
  eligibility: string | null;
  summary: string;
  apply_url: string | null;
  deadline_date: string | null;
  is_verified: boolean;
  status: 'draft' | 'published' | 'closed';
  created_at: string;
}

interface AdminTicket {
  id: string;
  user_id: string;
  category: string;
  subject: string;
  order_reference: string | null;
  description: string;
  status: 'open' | 'in_review' | 'resolved' | 'closed';
  admin_reply: string | null;
  created_at: string;
}

interface AdminMentorApp {
  id: string;
  user_id: string;
  full_name: string;
  mentor_email: string;
  designation: string;
  organization: string;
  expertise: string;
  linkedin_url: string;
  biography: string;
  suggested_fee_inr: number;
  status: 'submitted' | 'under_review' | 'approved' | 'rejected' | 'more_info_required';
  admin_notes: string | null;
  created_at: string;
}

export function AdminPhase3Panel({ onMessage }: { onMessage: (msg: string) => void }) {
  const [tab, setTab] = useState<'opportunities' | 'tickets' | 'mentors'>('opportunities');
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);
  const [busyId, setBusyId] = useState('');

  const [opportunities, setOpportunities] = useState<AdminOpportunity[]>([]);
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  const [ticketFilter, setTicketFilter] = useState<'all' | AdminTicket['status']>('all');
  const [mentorApps, setMentorApps] = useState<AdminMentorApp[]>([]);

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Opportunity Create / Edit form
  const [editingOppId, setEditingOppId] = useState<string | null>(null);
  const [oppTitle, setOppTitle] = useState('');
  const [oppOrg, setOppOrg] = useState('');
  const [oppCategory, setOppCategory] = useState<OpportunityCategory>('internship');
  const [oppMode, setOppMode] = useState<'online' | 'campus' | 'hybrid'>('online');
  const [oppLocation, setOppLocation] = useState('');
  const [oppReward, setOppReward] = useState('');
  const [oppDeadline, setOppDeadline] = useState('');
  const [oppApplyUrl, setOppApplyUrl] = useState('');
  const [oppSummary, setOppSummary] = useState('');
  const [oppVerified, setOppVerified] = useState(true);
  const [oppStatus, setOppStatus] = useState<'draft' | 'published'>('published');

  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [oRes, tRes, mRes] = await Promise.all([
        supabase.from('opportunities').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('mentor_applications').select('*').order('created_at', { ascending: false }).limit(50),
      ]);

      const missingAny =
        isMissingMentorshipSchemaError(oRes.error) ||
        isMissingMentorshipSchemaError(tRes.error) ||
        isMissingMentorshipSchemaError(mRes.error);
      setSchemaPending(missingAny);

      if (!oRes.error) setOpportunities((oRes.data ?? []) as AdminOpportunity[]);
      if (!tRes.error) setTickets((tRes.data ?? []) as AdminTicket[]);
      if (!mRes.error) setMentorApps((mRes.data ?? []) as AdminMentorApp[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const resetOppForm = () => {
    setEditingOppId(null);
    setOppTitle('');
    setOppOrg('');
    setOppCategory('internship');
    setOppMode('online');
    setOppLocation('');
    setOppReward('');
    setOppDeadline('');
    setOppApplyUrl('');
    setOppSummary('');
    setOppVerified(true);
    setOppStatus('published');
  };

  const openEditOpp = (row: AdminOpportunity) => {
    setEditingOppId(row.id);
    setOppTitle(row.title);
    setOppOrg(row.organization);
    setOppCategory(row.category);
    setOppMode(row.mode);
    setOppLocation(row.location || '');
    setOppReward(row.stipend_or_reward || '');
    setOppDeadline(row.deadline_date || '');
    setOppApplyUrl(row.apply_url || '');
    setOppSummary(row.summary);
    setOppVerified(Boolean(row.is_verified));
    setOppStatus(row.status === 'draft' ? 'draft' : 'published');
  };

  const handleSaveOpportunity = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (oppTitle.trim().length < 3 || oppOrg.trim().length < 2 || oppSummary.trim().length < 10) {
      onMessage('Enter title, organization, and a summary (10+ characters).');
      return;
    }
    setBusyId('opp-form');
    try {
      const payload = {
        title: oppTitle.trim(),
        organization: oppOrg.trim(),
        category: oppCategory,
        mode: oppMode,
        location: oppLocation.trim() || null,
        stipend_or_reward: oppReward.trim() || null,
        deadline_date: oppDeadline || null,
        apply_url: oppApplyUrl.trim() || null,
        summary: oppSummary.trim(),
        is_verified: oppVerified,
        status: oppStatus,
        updated_at: new Date().toISOString(),
      };
      const { error } = editingOppId
        ? await supabase.from('opportunities').update(payload).eq('id', editingOppId)
        : await supabase.from('opportunities').insert(payload);
      if (error) {
        onMessage(`Opportunity save failed: ${error.message}`);
        return;
      }
      onMessage(editingOppId ? 'Opportunity updated.' : `Opportunity ${oppStatus === 'published' ? 'published live' : 'saved as draft'}.`);
      resetOppForm();
      await loadAll();
    } finally {
      setBusyId('');
    }
  };

  const handleOppStatus = async (row: AdminOpportunity, status: AdminOpportunity['status']) => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const { error } = await supabase.from('opportunities').update({ status, updated_at: new Date().toISOString() }).eq('id', row.id);
      if (error) onMessage(error.message);
      else {
        onMessage(`Opportunity marked ${status.toUpperCase()}.`);
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteOpp = async (row: AdminOpportunity) => {
    if (!supabase || !window.confirm(`Delete opportunity "${row.title}"?`)) return;
    setBusyId(row.id);
    try {
      const { error } = await supabase.from('opportunities').delete().eq('id', row.id);
      if (error) onMessage(error.message);
      else {
        onMessage('Opportunity deleted.');
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleDraftAiReply = async (row: AdminTicket) => {
    if (!supabase) return;
    setBusyId(`ai-${row.id}`);
    try {
      const { data, error } = await supabase.functions.invoke('admin-ai-assistant', {
        body: {
          mode: 'support_reply',
          ticket: {
            category: row.category,
            subject: row.subject,
            order_reference: row.order_reference,
            description: row.description,
            status: row.status,
          },
        },
      });
      if (error || data?.error || !data?.reply) {
        onMessage(String(data?.error || error?.message || 'AI draft failed. Redeploy admin-ai-assistant if not updated yet.'));
        return;
      }
      setReplyDrafts(prev => ({ ...prev, [row.id]: String(data.reply).trim() }));
      onMessage('AI draft reply ready — review it and click Reply & Resolve (or In Review).');
    } catch (err) {
      onMessage(err instanceof Error ? err.message : 'Unable to reach AI Copilot.');
    } finally {
      setBusyId('');
    }
  };

  const handleTicketUpdate = async (row: AdminTicket, status: AdminTicket['status']) => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const reply = (replyDrafts[row.id] ?? row.admin_reply ?? '').trim() || null;
      const { error } = await supabase
        .from('support_tickets')
        .update({ status, admin_reply: reply, updated_at: new Date().toISOString() })
        .eq('id', row.id);
      if (error) onMessage(error.message);
      else {
        onMessage(`Ticket marked ${status.replace('_', ' ')}.`);
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleMentorDecision = async (
    app: AdminMentorApp,
    decision: 'approved' | 'rejected' | 'more_info_required',
  ) => {
    if (!supabase) return;
    setBusyId(app.id);
    try {
      const notes = (noteDrafts[app.id] ?? app.admin_notes ?? '').trim() || null;
      const { error: updErr } = await supabase
        .from('mentor_applications')
        .update({ status: decision, admin_notes: notes, updated_at: new Date().toISOString() })
        .eq('id', app.id);
      if (updErr) {
        onMessage(`Mentor update failed: ${updErr.message}`);
        return;
      }

      if (decision === 'approved') {
        const { data: existingSpeaker } = await supabase
          .from('guest_speakers')
          .select('id')
          .eq('mentor_email', app.mentor_email)
          .maybeSingle();

        if (!existingSpeaker?.id) {
          const { error: spErr } = await supabase.from('guest_speakers').insert({
            full_name: app.full_name,
            designation: app.designation,
            organization: app.organization,
            years_of_experience: 2,
            expertise_areas: app.expertise.split(',').map(s => s.trim()).filter(Boolean),
            biography: app.biography,
            linkedin_url: app.linkedin_url,
            mentor_email: app.mentor_email,
            verification_status: 'verified',
            consent_recorded: true,
            consent_notes: 'Self-serve mentor application approved by Admin.',
            guest_fee_paise: Math.max(0, Math.round(Number(app.suggested_fee_inr || 0) * 100)),
          });
          if (spErr) {
            onMessage(`Application approved, but speaker auto-add warned: ${spErr.message}`);
            await loadAll();
            return;
          }
        }
        onMessage(`Approved ${app.full_name} & synced to Guest Speakers (ready for 1:1 Slots!).`);
      } else {
        onMessage(`Mentor application marked ${decision.replaceAll('_', ' ')}.`);
      }
      await loadAll();
    } finally {
      setBusyId('');
    }
  };

  const visibleTickets = ticketFilter === 'all' ? tickets : tickets.filter(t => t.status === ticketFilter);
  const openTicketsCount = tickets.filter(t => t.status === 'open').length;
  const inReviewTicketsCount = tickets.filter(t => t.status === 'in_review').length;
  const resolvedTicketsCount = tickets.filter(t => t.status === 'resolved' || t.status === 'closed').length;
  const activeTicketsCount = openTicketsCount + inReviewTicketsCount;
  const pendingMentorsCount = mentorApps.filter(m => m.status === 'submitted' || m.status === 'under_review').length;
  const ticketCountByFilter: Record<'all' | AdminTicket['status'], number> = {
    all: tickets.length,
    open: openTicketsCount,
    in_review: inReviewTicketsCount,
    resolved: tickets.filter(t => t.status === 'resolved').length,
    closed: tickets.filter(t => t.status === 'closed').length,
  };

  return (
    <section className="dashboard-list flex flex-col gap-4">
      <div className="list-heading">
        <div>
          <span className="eyebrow">PHASE 3 / OPERATIONS HUB</span>
          <h2>Opportunities, Support Tickets &amp; Mentor Applications</h2>
        </div>
        <button type="button" className="subtle-button" disabled={loading} onClick={() => void loadAll()}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {schemaPending && (
        <div className="inline-message" role="status">
          Phase 3 tables are not yet created on this database. Run <code>docs/sql-proposals/phase3_opportunities_saved_support_mentor.sql</code> in Supabase SQL Editor when ready to activate live data.
        </div>
      )}

      <div className="mentorship-kpi-grid">
        <div className="mentorship-kpi">
          <small>Published Opportunities</small>
          <b>{opportunities.filter(o => o.status === 'published').length} / {opportunities.length}</b>
          <span>Internships, hackathons &amp; more</span>
        </div>
        <div className="mentorship-kpi">
          <small>Support Tickets (All)</small>
          <b>{activeTicketsCount} Open / {tickets.length} Total</b>
          <span>{inReviewTicketsCount} in review · {resolvedTicketsCount} resolved/closed</span>
        </div>
        <div className="mentorship-kpi mentorship-kpi--accent">
          <small>Pending Mentor Apps</small>
          <b>{pendingMentorsCount}</b>
          <span>{mentorApps.filter(m => m.status === 'approved').length} approved mentors</span>
        </div>
      </div>

      <div className="tab-row" role="tablist">
        <button type="button" className={tab === 'opportunities' ? 'tab active' : 'tab'} onClick={() => setTab('opportunities')}>
          <Sparkles size={15} /> Opportunities ({opportunities.length})
        </button>
        <button type="button" className={tab === 'tickets' ? 'tab active' : 'tab'} onClick={() => setTab('tickets')}>
          <LifeBuoy size={15} /> Support Tickets ({activeTicketsCount}/{tickets.length})
        </button>
        <button type="button" className={tab === 'mentors' ? 'tab active' : 'tab'} onClick={() => setTab('mentors')}>
          <UserCheck size={15} /> Mentor Apps ({pendingMentorsCount})
        </button>
      </div>

      {/* OPPORTUNITIES TAB */}
      {tab === 'opportunities' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={e => void handleSaveOpportunity(e)} className={`mentorship-slot-studio${editingOppId ? ' mentorship-slot-studio--editing' : ''}`}>
            <div className="mentorship-slot-studio-head">
              <div>
                <span className="eyebrow">{editingOppId ? 'EDIT OPPORTUNITY' : 'NEW OPPORTUNITY'}</span>
                <h3>{editingOppId ? `Editing: ${oppTitle}` : 'Publish Opportunity to /opportunities'}</h3>
              </div>
              {editingOppId && (
                <button type="button" className="subtle-button" onClick={resetOppForm}>
                  <X size={14} /> Cancel Edit
                </button>
              )}
            </div>

            <div className="mentorship-slot-grid">
              <div className="mentorship-slot-field">
                <label>Title *</label>
                <input type="text" required value={oppTitle} onChange={e => setOppTitle(e.target.value)} placeholder="e.g. Summer Pharma Research Intern" />
              </div>
              <div className="mentorship-slot-field">
                <label>Organization *</label>
                <input type="text" required value={oppOrg} onChange={e => setOppOrg(e.target.value)} placeholder="e.g. Cipla / IIT Bombay" />
              </div>
              <div className="mentorship-slot-field">
                <label>Category</label>
                <select value={oppCategory} onChange={e => setOppCategory(e.target.value as OpportunityCategory)}>
                  <option value="internship">Internship</option>
                  <option value="hackathon">Hackathon</option>
                  <option value="scholarship">Scholarship</option>
                  <option value="fellowship">Fellowship</option>
                  <option value="workshop">Workshop</option>
                  <option value="campus_role">Campus Role</option>
                </select>
              </div>
              <div className="mentorship-slot-field">
                <label>Mode</label>
                <select value={oppMode} onChange={e => setOppMode(e.target.value as 'online' | 'campus' | 'hybrid')}>
                  <option value="online">Online / Remote</option>
                  <option value="campus">On Campus</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </div>
              <div className="mentorship-slot-field">
                <label>Location</label>
                <input type="text" value={oppLocation} onChange={e => setOppLocation(e.target.value)} placeholder="Nagpur / Pune / Remote" />
              </div>
              <div className="mentorship-slot-field">
                <label>Stipend / Reward</label>
                <input type="text" value={oppReward} onChange={e => setOppReward(e.target.value)} placeholder="₹15,000/mo or ₹50k prize" />
              </div>
              <div className="mentorship-slot-field">
                <label>Deadline</label>
                <input type="date" value={oppDeadline} onChange={e => setOppDeadline(e.target.value)} />
              </div>
              <div className="mentorship-slot-field">
                <label>Apply URL (https://)</label>
                <input type="url" value={oppApplyUrl} onChange={e => setOppApplyUrl(e.target.value)} placeholder="https://..." />
              </div>
            </div>

            <div className="mentorship-slot-field">
              <label>Summary *</label>
              <input type="text" required value={oppSummary} onChange={e => setOppSummary(e.target.value)} placeholder="Eligibility, highlights & what students gain…" />
            </div>

            <div className="mentorship-slot-footer">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-[12.5px] text-[#C8CDC4] cursor-pointer">
                  <input type="checkbox" checked={oppVerified} onChange={e => setOppVerified(e.target.checked)} />
                  Verified badge
                </label>
                <select value={oppStatus} onChange={e => setOppStatus(e.target.value as 'draft' | 'published')} style={{ minHeight: 38, padding: '4px 10px' }}>
                  <option value="published">Publish Live</option>
                  <option value="draft">Save as Draft</option>
                </select>
              </div>
              <button type="submit" className="button button-small" disabled={busyId === 'opp-form' || schemaPending}>
                <Plus size={15} /> {editingOppId ? 'Update Opportunity' : 'Save Opportunity'}
              </button>
            </div>
          </form>

          <div className="mentorship-list">
            {opportunities.map(row => (
              <article key={row.id} className="mentorship-card">
                <div className="mentorship-card-head">
                  <div className="mentorship-card-title">
                    <b>{row.title}</b>
                    <small>{row.organization} · {row.category.replace('_', ' ').toUpperCase()}{row.deadline_date ? ` · Due ${row.deadline_date}` : ''}</small>
                  </div>
                  <span className={`mentorship-status-pill ${row.status === 'published' ? 'mentorship-status-pill--live' : row.status === 'closed' ? 'mentorship-status-pill--cancelled' : 'mentorship-status-pill--draft'}`}>
                    {row.status.toUpperCase()}
                  </span>
                </div>
                <p className="mentorship-card-desc">{row.summary}</p>
                <div className="mentorship-card-actions">
                  <button type="button" className="subtle-button" onClick={() => openEditOpp(row)}>Edit</button>
                  {row.status !== 'published' && (
                    <button type="button" className="button button-small" disabled={busyId === row.id} onClick={() => void handleOppStatus(row, 'published')}>Publish</button>
                  )}
                  {row.status === 'published' && (
                    <button type="button" className="subtle-button" disabled={busyId === row.id} onClick={() => void handleOppStatus(row, 'closed')}>Close</button>
                  )}
                  <button type="button" className="subtle-button text-[#FCA5A5]" disabled={busyId === row.id} onClick={() => void handleDeleteOpp(row)}>
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              </article>
            ))}
            {opportunities.length === 0 && (
              <div className="mentorship-empty-card">No opportunities published yet.</div>
            )}
          </div>
        </div>
      )}

      {/* SUPPORT TICKETS TAB */}
      {tab === 'tickets' && (
        <div className="flex flex-col gap-3">
          <div className="mentorship-quick-chips">
            {(['all', 'open', 'in_review', 'resolved', 'closed'] as const).map(f => (
              <button
                key={f}
                type="button"
                className={`mentorship-quick-chip${ticketFilter === f ? ' is-active' : ''}`}
                onClick={() => setTicketFilter(f)}
              >
                {f.replace('_', ' ').toUpperCase()} ({ticketCountByFilter[f]})
              </button>
            ))}
          </div>

          <div className="mentorship-list">
            {visibleTickets.map(row => (
              <article key={row.id} className="mentorship-card">
                <div className="mentorship-card-head">
                  <div className="mentorship-card-title">
                    <b>{row.subject}</b>
                    <small>
                      {row.category.toUpperCase()}{row.order_reference ? ` · Ref ${row.order_reference}` : ''} · {new Date(row.created_at).toLocaleString('en-IN')}
                    </small>
                  </div>
                  <span className={`mentorship-status-pill ${row.status === 'resolved' || row.status === 'closed' ? 'mentorship-status-pill--live' : 'mentorship-status-pill--draft'}`}>
                    {row.status.replace('_', ' ').toUpperCase()}
                  </span>
                </div>
                <p className="mentorship-card-desc">{row.description}</p>
                <div className="flex flex-col gap-2">
                  <textarea
                    rows={3}
                    placeholder="Write support reply shown to user — or click AI Draft Reply below…"
                    value={replyDrafts[row.id] ?? row.admin_reply ?? ''}
                    onChange={e => setReplyDrafts(prev => ({ ...prev, [row.id]: e.target.value }))}
                    className="w-full rounded-[12px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13px] text-[#F5F5F0] leading-relaxed focus:border-[#B6F20D] focus:outline-none"
                  />
                  <div className="mentorship-card-actions">
                    <button
                      type="button"
                      className="subtle-button"
                      disabled={busyId === `ai-${row.id}` || busyId === row.id}
                      onClick={() => void handleDraftAiReply(row)}
                      style={{ borderColor: 'rgba(182, 242, 13, 0.5)', color: '#D7FF81' }}
                    >
                      <Sparkles size={14} /> {busyId === `ai-${row.id}` ? 'Drafting AI Reply…' : 'AI Draft Reply'}
                    </button>
                    <button type="button" className="subtle-button" disabled={busyId === row.id} onClick={() => void handleTicketUpdate(row, 'in_review')}>
                      In Review
                    </button>
                    <button type="button" className="button button-small" disabled={busyId === row.id} onClick={() => void handleTicketUpdate(row, 'resolved')}>
                      Reply &amp; Resolve
                    </button>
                    <button type="button" className="subtle-button" disabled={busyId === row.id} onClick={() => void handleTicketUpdate(row, 'closed')}>
                      Close
                    </button>
                  </div>
                </div>
              </article>
            ))}
            {visibleTickets.length === 0 && (
              <div className="mentorship-empty-card">No support tickets in this filter.</div>
            )}
          </div>
        </div>
      )}

      {/* MENTOR APPLICATIONS TAB */}
      {tab === 'mentors' && (
        <div className="mentorship-list">
          {mentorApps.map(app => (
            <article key={app.id} className="mentorship-card">
              <div className="mentorship-card-head">
                <div className="mentorship-card-title">
                  <b>{app.full_name}</b>
                  <small>{app.designation} at {app.organization} · {app.mentor_email} · Suggested ₹{app.suggested_fee_inr}</small>
                </div>
                <span className={`mentorship-status-pill ${app.status === 'approved' ? 'mentorship-status-pill--live' : app.status === 'rejected' ? 'mentorship-status-pill--cancelled' : 'mentorship-status-pill--draft'}`}>
                  {app.status.replaceAll('_', ' ').toUpperCase()}
                </span>
              </div>
              <div className="mentorship-meta-row">
                <span className="mentorship-meta-chip">Expertise: {app.expertise}</span>
                <a href={app.linkedin_url} target="_blank" rel="noopener noreferrer" className="mentorship-meta-chip" style={{ textDecoration: 'none' }}>
                  LinkedIn
                </a>
              </div>
              <p className="mentorship-card-desc">{app.biography}</p>
              <div className="mentorship-meet-row">
                <input
                  type="text"
                  placeholder="Optional admin note shown to applicant…"
                  value={noteDrafts[app.id] ?? app.admin_notes ?? ''}
                  onChange={e => setNoteDrafts(prev => ({ ...prev, [app.id]: e.target.value }))}
                />
                {app.status !== 'approved' && (
                  <button type="button" className="button button-small" disabled={busyId === app.id} onClick={() => void handleMentorDecision(app, 'approved')}>
                    <CheckCircle2 size={14} /> Approve &amp; Add Speaker
                  </button>
                )}
                <button type="button" className="subtle-button" disabled={busyId === app.id} onClick={() => void handleMentorDecision(app, 'more_info_required')}>
                  Request Info
                </button>
                <button type="button" className="subtle-button text-[#FCA5A5]" disabled={busyId === app.id} onClick={() => void handleMentorDecision(app, 'rejected')}>
                  Reject
                </button>
              </div>
            </article>
          ))}
          {mentorApps.length === 0 && (
            <div className="mentorship-empty-card">No self-serve mentor applications yet.</div>
          )}
        </div>
      )}
    </section>
  );
}
