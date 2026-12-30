import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LifeBuoy, Mail, Send } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { signOut } from '../components/SiteLayout';

interface TicketRow {
  id: string;
  category: string;
  subject: string;
  order_reference: string | null;
  description: string;
  status: string;
  admin_reply: string | null;
  created_at: string;
}

export function SupportPage() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [category, setCategory] = useState('order');
  const [subject, setSubject] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [modulePending, setModulePending] = useState(false);
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const loadTickets = useCallback(async () => {
    if (!supabase || !user?.id) return;
    const { data, error } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingMentorshipSchemaError(error)) {
        setModulePending(true);
        setTickets([]);
      }
      return;
    }
    setModulePending(false);
    setTickets((data ?? []) as TicketRow[]);
  }, [user?.id]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user?.id) return;
    if (subject.trim().length < 4 || description.trim().length < 10) {
      setNotice('Enter a short subject and at least 10 characters explaining the issue.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const { error } = await supabase.from('support_tickets').insert({
        user_id: user.id,
        category,
        subject: subject.trim(),
        order_reference: orderRef.trim() || null,
        description: description.trim(),
      });
      if (error) {
        if (isMissingMentorshipSchemaError(error)) {
          setModulePending(true);
          setNotice('In-app tickets are not enabled on this database yet. Email support@echoscribe.shop directly.');
        } else {
          setNotice(error.message);
        }
        return;
      }
      setSubject('');
      setOrderRef('');
      setDescription('');
      setNotice('Support ticket submitted! Our team will respond shortly.');
      await loadTickets();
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
      title="Help & Support"
      subtitle="Raise a ticket for orders, payments, wallet or 1:1 sessions"
      onSignOut={() => void handleSignOut()}
      signingOut={signingOut}
    >
      <section className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-[12px] bg-[#263500] text-[#B6F20D] flex items-center justify-center shrink-0">
            <LifeBuoy size={20} />
          </span>
          <div>
            <h2 className="font-headline text-[18px] font-bold m-0">Direct Email Support</h2>
            <p className="text-[13px] text-[#92978F] m-0 mt-0.5">Urgent payment or delivery issue? Reach us directly anytime.</p>
          </div>
        </div>
        <a href="mailto:support@echoscribe.shop" className="subtle-button no-underline">
          <Mail size={15} /> support@echoscribe.shop
        </a>
      </section>

      {notice && (
        <div className="px-4 py-3 rounded-[12px] bg-[#171817] border border-[#B6F20D]/40 text-[#D7FF81] text-[13px]" role="status">
          {notice}
        </div>
      )}

      <section className="p-5 sm:p-6 rounded-[18px] bg-[#171817] border border-[#343834]">
        <h2 className="font-headline text-[19px] font-bold m-0 mb-4">Submit a support request</h2>
        <form onSubmit={e => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Category
            <select
              value={category}
              onChange={e => setCategory(e.target.value)}
              className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]"
            >
              <option value="order">Manual Order</option>
              <option value="payment">Cashfree Payment / Refund</option>
              <option value="wallet">Echo Wallet</option>
              <option value="mentorship">1:1 Mentorship &amp; Meet</option>
              <option value="account">Account / Login</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4]">
            Order / Booking ID (optional)
            <input
              type="text"
              value={orderRef}
              onChange={e => setOrderRef(e.target.value)}
              placeholder="e.g. #5321F587"
              className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4] sm:col-span-2">
            Subject *
            <input
              type="text"
              required
              value={subject}
              onChange={e => setSubject(e.target.value)}
              placeholder="Short summary of your issue"
              className="min-h-[44px] px-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#C8CDC4] sm:col-span-2">
            Details *
            <textarea
              required
              rows={4}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Explain what happened and how we can help…"
              className="p-3 bg-[#0E100E] border border-[#343834] rounded-[12px] text-[#F5F5F0]"
            />
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" className="button button-small" disabled={busy || modulePending}>
              <Send size={15} /> {busy ? 'Submitting…' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-headline text-[19px] font-bold m-0">Your Tickets ({tickets.length})</h2>
        {tickets.length === 0 ? (
          <div className="p-6 rounded-[16px] bg-[#171817] border border-[#343834] text-[#92978F] text-[13.5px]">
            {modulePending ? 'In-app ticket storage activates once the Phase 3 SQL proposal is run in staging.' : 'No support tickets raised yet.'}
          </div>
        ) : (
          tickets.map(t => (
            <article key={t.id} className="p-4 sm:p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <b className="text-[15px] text-[#F5F5F0]">{t.subject}</b>
                <span className="px-2.5 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[10.5px] font-bold uppercase text-[#D7FF81]">
                  {t.status.replace('_', ' ')}
                </span>
              </div>
              <small className="text-[12px] text-[#92978F]">
                {t.category.toUpperCase()}{t.order_reference ? ` · Ref ${t.order_reference}` : ''} · {new Date(t.created_at).toLocaleDateString('en-IN')}
              </small>
              <p className="text-[13px] text-[#C8CDC4] m-0">{t.description}</p>
              {t.admin_reply && (
                <div className="mt-1 p-3 rounded-[12px] bg-[#222522] border border-[#B6F20D]/30 text-[13px] text-[#F5F5F0]">
                  <strong className="text-[#B6F20D] block text-[11px] uppercase mb-1">ECHO Support Reply</strong>
                  {t.admin_reply}
                </div>
              )}
            </article>
          ))
        )}
      </section>
    </StudentConsoleShell>
  );
}
