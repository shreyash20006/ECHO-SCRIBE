import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, CheckCircle2, Sparkles, Video } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { signOut } from '../components/SiteLayout';

interface MentorAppRow {
  id: string;
  full_name: string;
  mentor_email: string;
  designation: string;
  organization: string;
  expertise: string;
  linkedin_url: string;
  biography: string;
  suggested_fee_inr: number;
  status: string;
  admin_notes: string | null;
}

export function MentorWorkspace() {
  const { user, profileDisplayName } = useAuth();
  const nav = useNavigate();
  const [app, setApp] = useState<MentorAppRow | null>(null);
  const [modulePending, setModulePending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const [fullName, setFullName] = useState(profileDisplayName || '');
  const [mentorEmail, setMentorEmail] = useState(user?.email || '');
  const [designation, setDesignation] = useState('');
  const [organization, setOrganization] = useState('');
  const [expertise, setExpertise] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [biography, setBiography] = useState('');
  const [suggestedFee, setSuggestedFee] = useState(299);

  const loadApp = useCallback(async () => {
    if (!supabase || !user?.id) return;
    const { data, error } = await supabase
      .from('mentor_applications')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) {
      if (isMissingMentorshipSchemaError(error)) setModulePending(true);
      return;
    }
    setModulePending(false);
    if (data) {
      const row = data as MentorAppRow;
      setApp(row);
      setFullName(row.full_name);
      setMentorEmail(row.mentor_email);
      setDesignation(row.designation);
      setOrganization(row.organization);
      setExpertise(row.expertise);
      setLinkedinUrl(row.linkedin_url);
      setBiography(row.biography);
      setSuggestedFee(row.suggested_fee_inr);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadApp();
  }, [loadApp]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user?.id) return;
    if (!/^https:\/\/(www\.)?linkedin\.com\/.+/i.test(linkedinUrl.trim())) {
      setNotice('Enter a valid LinkedIn profile URL (https://linkedin.com/in/...).');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const payload = {
        user_id: user.id,
        full_name: fullName.trim(),
        mentor_email: mentorEmail.trim(),
        designation: designation.trim(),
        organization: organization.trim(),
        expertise: expertise.trim(),
        linkedin_url: linkedinUrl.trim(),
        biography: biography.trim(),
        suggested_fee_inr: Math.max(0, Math.round(Number(suggestedFee) || 0)),
        status: 'submitted',
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from('mentor_applications').upsert(payload, { onConflict: 'user_id' });
      if (error) {
        if (isMissingMentorshipSchemaError(error)) {
          setModulePending(true);
          setNotice('Mentor onboarding table is not applied on this database yet. Apply the Phase 3 SQL proposal in staging.');
        } else {
          setNotice(error.message);
        }
        return;
      }
      setNotice('Mentor application submitted! Our team will verify your profile and email you.');
      await loadApp();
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
      title="Mentor Portal"
      subtitle="Apply, verify qualifications & manage 1:1 sessions"
      onSignOut={() => void handleSignOut()}
      signingOut={signingOut}
    >
      <section className="p-5 sm:p-6 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-3">
        <span className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-[#263500] text-[#D7FF81] text-[11px] font-bold uppercase">
          <Sparkles size={13} /> ECHO MENTOR PROGRAM
        </span>
        <h2 className="font-headline text-[22px] sm:text-[26px] font-bold m-0">
          {app?.status === 'approved' ? 'Verified Mentor Workspace' : 'Host 1:1 Mentorship Sessions'}
        </h2>
        <p className="text-[13.5px] text-[#92978F] m-0 max-w-2xl">
          Share real experience across placements, GPAT, GATE, research, and projects. Bookings get automatic Google Meet links plus instant and 30-minute reminder emails.
        </p>
        {app && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#222522] border border-[#B6F20D]/40 text-[#D7FF81] text-[12px] font-bold uppercase">
              <CheckCircle2 size={14} /> Status: {app.status.replaceAll('_', ' ')}
            </span>
            {app.admin_notes && <span className="text-[12.5px] text-[#C8CDC4]">Note: {app.admin_notes}</span>}
          </div>
        )}
      </section>

      {app?.status === 'approved' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
            <Calendar size={20} className="text-[#B6F20D]" />
            <b className="text-[16px]">Availability &amp; Slots</b>
            <p className="text-[13px] text-[#92978F] m-0">Slots are currently published with Admin via 1:1 Slot Studio. Self-serve calendar editing arrives in the next staging update.</p>
          </div>
          <div className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
            <Video size={20} className="text-[#B6F20D]" />
            <b className="text-[16px]">Google Meet Invites</b>
            <p className="text-[13px] text-[#92978F] m-0">Every confirmed booking automatically sends Meet links + 30-min reminders to <strong>{app.mentor_email}</strong>.</p>
          </div>
        </div>
      )}

      {notice && (
        <div className="px-4 py-3 rounded-[12px] bg-[#171817] border border-[#B6F20D]/40 text-[#D7FF81] text-[13px]" role="status">
          {notice}
        </div>
      )}

      <section className="p-5 sm:p-6 rounded-[18px] bg-[#171817] border border-[#343834]">
        <h3 className="font-headline text-[19px] font-bold m-0 mb-4">
          {app ? 'Update Mentor Profile Application' : 'Apply to Become a Mentor'}
        </h3>
        <form onSubmit={e => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Full Name *
            <input type="text" required value={fullName} onChange={e => setFullName(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Google Calendar Invite Email *
            <input type="email" required value={mentorEmail} onChange={e => setMentorEmail(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Current Role / Designation *
            <input type="text" required value={designation} onChange={e => setDesignation(e.target.value)} placeholder="e.g. Software Engineer / M.Pharm Scholar" className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Organization / University *
            <input type="text" required value={organization} onChange={e => setOrganization(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Expertise (GATE, GPAT, Placements…) *
            <input type="text" required value={expertise} onChange={e => setExpertise(e.target.value)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Suggested 1:1 Fee (₹)
            <input type="number" min={0} max={25000} value={suggestedFee} onChange={e => setSuggestedFee(Number(e.target.value) || 0)} className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4] sm:col-span-2">
            LinkedIn Profile URL *
            <input type="url" required value={linkedinUrl} onChange={e => setLinkedinUrl(e.target.value)} placeholder="https://linkedin.com/in/..." className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4] sm:col-span-2">
            Short Bio &amp; How You Can Help *
            <textarea required rows={4} value={biography} onChange={e => setBiography(e.target.value)} className="p-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]" />
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" className="button button-small" disabled={busy || modulePending}>
              {busy ? 'Submitting…' : app ? 'Update Application' : 'Submit Mentor Application'}
            </button>
          </div>
        </form>
      </section>
    </StudentConsoleShell>
  );
}
