import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Award,
  Calendar,
  CheckCircle,
  Clock,
  CreditCard,
  ExternalLink,
  Linkedin,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import {
  formatMentorshipPrice,
  isMissingMentorshipSchemaError,
  type GuestSpeaker,
  type MentorshipBooking,
  type MentorshipSession,
} from '../lib/mentorshipCore';
import { StudentConsoleShell } from './StudentConsoleShell';
import { signOut } from './SiteLayout';

let mentorshipCashfreeScript: Promise<void> | null = null;
function loadMentorshipCashfreeSdk() {
  if (window.Cashfree) return Promise.resolve();
  mentorshipCashfreeScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      mentorshipCashfreeScript = null;
      reject(new Error('Cashfree secure checkout could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return mentorshipCashfreeScript;
}

async function extractCashfreeEdgeError(error: unknown, fallback: string) {
  const ctx = error && typeof error === 'object' && 'context' in error ? error.context : null;
  if (ctx instanceof Response) {
    const payload = (await ctx.clone().json().catch(() => null)) as { error?: unknown } | null;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
  }
  return error instanceof Error && error.message && !error.message.includes('non-2xx') ? error.message : fallback;
}

export function StudentMentorshipHub() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessions, setSessions] = useState<MentorshipSession[]>([]);
  const [myBookings, setMyBookings] = useState<MentorshipBooking[]>([]);
  const [selectedSpeaker, setSelectedSpeaker] = useState<GuestSpeaker | null>(null);
  const [activeTab, setActiveTab] = useState<'upcoming' | 'completed' | 'my-bookings'>('upcoming');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [schemaUnprovisioned, setSchemaUnprovisioned] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [payingBookingId, setPayingBookingId] = useState<string | null>(null);

  // Booking Modal State
  const [bookingSession, setBookingSession] = useState<MentorshipSession | null>(null);
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [paymentRefsByBooking, setPaymentRefsByBooking] = useState<Record<string, string>>({});

  // Unlocked Meet URLs state (keyed by booking ID)
  const [unlockedMeetUrls, setUnlockedMeetUrls] = useState<Record<string, string>>({});
  const [unlockingMeet, setUnlockingMeet] = useState<string | null>(null);

  // Feedback State
  const [feedbackSessionId, setFeedbackSessionId] = useState<string | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [feedbackComment, setFeedbackComment] = useState('');

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(nav);
    } finally {
      setSigningOut(false);
    }
  };

  const loadData = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');

    try {
      const [sRes, spRes, bRes] = await Promise.all([
        supabase
          .from('public_mentorship_sessions')
          .select('*')
          .order('session_date', { ascending: true }),
        supabase
          .from('public_guest_speakers')
          .select('*'),
        user?.id
          ? supabase
              .from('mentorship_bookings')
              .select('*')
              .eq('student_id', user.id)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      const firstErr = sRes.error || bRes.error;
      if (firstErr) {
        if (isMissingMentorshipSchemaError(firstErr)) {
          setSchemaUnprovisioned(true);
          setSessions([]);
          setMyBookings([]);
          setErrorMsg('');
          return;
        }
        throw firstErr;
      }

      const speakersById = new Map<string, GuestSpeaker>();
      for (const sp of (spRes.data ?? []) as GuestSpeaker[]) {
        speakersById.set(sp.id, sp);
      }

      const hydratedSessions = ((sRes.data ?? []) as MentorshipSession[]).map(s => ({
        ...s,
        guest_speaker: s.guest_speaker_id ? speakersById.get(s.guest_speaker_id) : undefined,
      }));
      const sessionsById = new Map<string, MentorshipSession>();
      for (const s of hydratedSessions) {
        sessionsById.set(s.id, s);
      }

      const hydratedBookings = ((bRes.data ?? []) as MentorshipBooking[]).map(b => ({
        ...b,
        session: b.session_id ? sessionsById.get(b.session_id) : undefined,
      }));

      setSchemaUnprovisioned(false);
      setSessions(hydratedSessions);
      setMyBookings(hydratedBookings);
    } catch (err: any) {
      setErrorMsg(`Mentorship data could not be loaded: ${err?.message || 'Unable to connect right now.'}`);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
    if (user?.email) {
      setStudentEmail(user.email);
    }
  }, [loadData, user?.email]);

  const verifyCashfreeBooking = useCallback(async (bookingId: string, cashfreeOrderId?: string) => {
    if (!supabase) return;
    setPayingBookingId(bookingId);
    setErrorMsg('');
    try {
      const { data, error } = await supabase.functions.invoke('mentorship-cashfree', {
        body: {
          action: 'verify_payment',
          booking_id: bookingId,
          ...(cashfreeOrderId ? { cashfree_order_id: cashfreeOrderId } : {}),
        },
      });
      if (error) {
        setErrorMsg(await extractCashfreeEdgeError(error, 'Could not verify payment right now.'));
        return;
      }
      const res = data as { status?: string; message?: string };
      if (res?.status === 'captured') {
        setMessage(res.message || 'Payment verified! Your meeting link is now unlocked.');
        await loadData();
        setActiveTab('my-bookings');
      } else if (res?.status === 'failed') {
        setErrorMsg(res.message || 'Payment failed or was cancelled. Tap Pay Now to retry.');
      } else {
        setMessage(res?.message || 'Payment verification pending. Check again in a moment.');
      }
    } finally {
      setPayingBookingId(null);
    }
  }, [loadData]);

  // Auto-verify Cashfree redirect callback (?cf_booking=...&cf_order=...)
  useEffect(() => {
    const cfBooking = searchParams.get('cf_booking');
    const cfOrder = searchParams.get('cf_order') || '';
    if (!cfBooking || !user?.id || !supabase) return;
    setActiveTab('my-bookings');
    void verifyCashfreeBooking(cfBooking, cfOrder).finally(() => {
      const next = new URLSearchParams(searchParams);
      next.delete('cf_booking');
      next.delete('cf_order');
      setSearchParams(next, { replace: true });
    });
  }, [searchParams, setSearchParams, user?.id, verifyCashfreeBooking]);

  const handlePayNowCashfree = async (booking: MentorshipBooking) => {
    if (!supabase || payingBookingId) return;
    setPayingBookingId(booking.id);
    setMessage('');
    setErrorMsg('');
    try {
      const { data, error } = await supabase.functions.invoke('mentorship-cashfree', {
        body: {
          action: 'create_order',
          booking_id: booking.id,
        },
      });
      if (error) {
        setErrorMsg(await extractCashfreeEdgeError(error, 'Could not start Cashfree checkout.'));
        setPayingBookingId(null);
        return;
      }
      const payload = data as {
        status?: string;
        message?: string;
        cashfree_order_id?: string;
        payment_session_id?: string;
        environment?: 'sandbox' | 'production';
      };
      if (payload?.status === 'captured') {
        setMessage(payload.message || 'Seat already paid and confirmed!');
        await loadData();
        setPayingBookingId(null);
        return;
      }
      if (!payload?.payment_session_id || !payload?.cashfree_order_id) {
        setErrorMsg('Cashfree checkout session could not be created. Please retry.');
        setPayingBookingId(null);
        return;
      }

      await loadMentorshipCashfreeSdk();
      if (!window.Cashfree) {
        throw new Error('Cashfree SDK unavailable.');
      }
      const cashfree = window.Cashfree({ mode: payload.environment === 'production' ? 'production' : 'sandbox' });
      const result = await cashfree.checkout({
        paymentSessionId: payload.payment_session_id,
        redirectTarget: '_modal',
      });
      if (result?.error) {
        setErrorMsg(result.error.message || 'Checkout was closed before payment completed.');
        setPayingBookingId(null);
        return;
      }
      await verifyCashfreeBooking(booking.id, payload.cashfree_order_id);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to open Cashfree checkout. Please try again.');
      setPayingBookingId(null);
    }
  };

  const upcomingSessions = useMemo(
    () => sessions.filter(s => s.status === 'published' || s.status === 'rescheduled'),
    [sessions],
  );
  const completedSessions = useMemo(
    () => sessions.filter(s => s.status === 'completed'),
    [sessions],
  );

  const visibleSessions = useMemo(() => {
    const base = activeTab === 'completed' ? completedSessions : upcomingSessions;
    const q = searchQuery.trim().toLowerCase();
    return base.filter(s => {
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.short_description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        String(s.guest_speaker?.full_name || '').toLowerCase().includes(q) ||
        String(s.guest_speaker?.organization || '').toLowerCase().includes(q)
      );
    });
  }, [activeTab, categoryFilter, completedSessions, searchQuery, upcomingSessions]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !bookingSession) return;
    if (!policyAccepted) {
      setMessage('Please accept the ECHO SCRIBE Common Session Policy v1 to continue.');
      return;
    }
    setBookingBusy(true);
    setMessage('');

    try {
      const { error } = await supabase.rpc('register_mentorship_booking', {
        p_session_id: bookingSession.id,
        p_student_name: studentName.trim() || user?.email?.split('@')[0] || 'Student',
        p_student_email: studentEmail.trim() || user?.email || '',
        p_student_phone: studentPhone.trim() || null,
      });

      if (error) throw error;

      if (bookingSession.is_free) {
        setMessage('Registration confirmed! Your seat is reserved for this free session.');
      } else {
        setMessage('Booking saved! Submit your payment reference under My Bookings for server verification.');
      }
      setBookingSession(null);
      setPolicyAccepted(false);
      await loadData();
      setActiveTab('my-bookings');
    } catch (err: any) {
      setMessage(`Booking failed: ${err?.message || 'Unable to reserve seat.'}`);
    } finally {
      setBookingBusy(false);
    }
  };

  // Submits a student's payment reference into verification pending queue (server/Admin verifies before unlock)
  const handleSubmitPaymentReference = async (bookingId: string) => {
    const refVal = (paymentRefsByBooking[bookingId] || '').trim();
    if (!supabase || !refVal) return;
    setBookingBusy(true);
    setMessage('');

    try {
      const submitRes = await supabase.rpc('submit_mentorship_payment_reference', {
        p_booking_id: bookingId,
        p_payment_reference: refVal,
      });

      if (submitRes.error) {
        throw submitRes.error;
      }

      setMessage('Payment reference submitted! Meeting access unlocks automatically once Admin verifies payment.');
      setPaymentRefsByBooking(prev => ({ ...prev, [bookingId]: '' }));
      await loadData();
    } catch (err: any) {
      setMessage(`Could not submit payment reference: ${err?.message || 'Please check reference and retry.'}`);
    } finally {
      setBookingBusy(false);
    }
  };

  const handleUnlockMeetUrl = async (bookingId: string) => {
    if (!supabase) return;
    setUnlockingMeet(bookingId);
    setMessage('');
    try {
      const { data, error } = await supabase.rpc('get_student_meet_access', {
        p_booking_id: bookingId,
      });

      if (error) throw error;
      if (data && data[0]?.google_meet_url) {
        const meetUrl = data[0].google_meet_url;
        setUnlockedMeetUrls(prev => ({ ...prev, [bookingId]: meetUrl }));
        window.open(meetUrl, '_blank', 'noopener,noreferrer');
      } else {
        setMessage('Meeting URL is not published yet. Check back closer to session time.');
      }
    } catch (err: any) {
      setMessage(`Access locked: ${err?.message || 'Payment verification required before joining.'}`);
    } finally {
      setUnlockingMeet(null);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !feedbackSessionId || !user?.id) return;
    try {
      const { error } = await supabase.from('mentorship_feedback').insert({
        session_id: feedbackSessionId,
        student_id: user.id,
        rating,
        comment: feedbackComment.trim() || null,
      });
      if (error) throw error;
      setMessage('Thank you for rating this mentorship session!');
      setFeedbackSessionId(null);
      setFeedbackComment('');
    } catch (err: any) {
      setMessage(`Feedback submission failed: ${err?.message || 'Could not submit rating.'}`);
    }
  };

  const isSafeExternalUrl = (raw?: string | null) => {
    if (!raw) return false;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  return (
    <StudentConsoleShell
      title="Guest Expert Mentorship"
      subtitle="Verified alumni, industry mentors & live campus guidance"
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search sessions, speakers, topics…"
      onSignOut={handleSignOut}
      signingOut={signingOut}
      headerAction={
        <button
          type="button"
          onClick={() => void loadData()}
          className="subtle-button"
          aria-label="Refresh mentorship sessions"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      }
    >
      {/* Hero Banner */}
      <section className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 sm:p-7 flex flex-col gap-3 min-w-0">
        <div className="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full bg-[#263500] border border-[#B6F20D]/30 text-[#D7FF81] text-[11px] font-bold tracking-wider uppercase">
          <Sparkles size={13} aria-hidden="true" /> GUEST EXPERT MENTORSHIP
        </div>
        <h2 className="font-headline text-[24px] sm:text-[30px] font-bold text-[#F5F5F0] m-0 leading-tight">
          Your Journey, Guided.
        </h2>
        <p className="text-[14px] text-[#92978F] m-0 leading-relaxed max-w-2xl">
          Connect with verified industry leaders, top university alumni, and senior engineering &amp; medical experts in live interactive campus mentorship sessions.
        </p>
      </section>

      {message && (
        <div className="inline-message flex items-center justify-between gap-3" role="status">
          <span className="min-w-0 break-words">{message}</span>
          <button type="button" className="subtle-button shrink-0" onClick={() => setMessage('')}>
            <X size={14} /> Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="inline-message inline-message-error flex flex-wrap items-center justify-between gap-3" role="alert">
          <span className="min-w-0 break-words">{errorMsg}</span>
          <button type="button" className="subtle-button shrink-0" onClick={() => void loadData()}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2.5" role="tablist" aria-label="Mentorship sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'upcoming'}
          onClick={() => setActiveTab('upcoming')}
          className={
            activeTab === 'upcoming'
              ? 'min-h-[42px] px-4 rounded-full bg-[#B6F20D] text-[#141F00] text-[13px] font-bold inline-flex items-center gap-2 border border-[#B6F20D] cursor-pointer'
              : 'min-h-[42px] px-4 rounded-full bg-[#222522] text-[#F5F5F0] text-[13px] font-semibold inline-flex items-center gap-2 border border-[#343834] hover:border-[#B6F20D] cursor-pointer'
          }
        >
          <Calendar size={15} /> Upcoming ({upcomingSessions.length})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'completed'}
          onClick={() => setActiveTab('completed')}
          className={
            activeTab === 'completed'
              ? 'min-h-[42px] px-4 rounded-full bg-[#B6F20D] text-[#141F00] text-[13px] font-bold inline-flex items-center gap-2 border border-[#B6F20D] cursor-pointer'
              : 'min-h-[42px] px-4 rounded-full bg-[#222522] text-[#F5F5F0] text-[13px] font-semibold inline-flex items-center gap-2 border border-[#343834] hover:border-[#B6F20D] cursor-pointer'
          }
        >
          <Clock size={15} /> Completed ({completedSessions.length})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'my-bookings'}
          onClick={() => setActiveTab('my-bookings')}
          className={
            activeTab === 'my-bookings'
              ? 'min-h-[42px] px-4 rounded-full bg-[#B6F20D] text-[#141F00] text-[13px] font-bold inline-flex items-center gap-2 border border-[#B6F20D] cursor-pointer'
              : 'min-h-[42px] px-4 rounded-full bg-[#222522] text-[#F5F5F0] text-[13px] font-semibold inline-flex items-center gap-2 border border-[#343834] hover:border-[#B6F20D] cursor-pointer'
          }
        >
          <CheckCircle size={15} /> My Bookings ({myBookings.length})
        </button>
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" aria-busy="true" aria-label="Loading mentorship sessions">
          {[1, 2, 3].map(n => (
            <div key={n} className="rounded-[16px] bg-[#171817] border border-[#343834] p-5 flex flex-col gap-3 animate-pulse">
              <div className="w-full aspect-video rounded-[12px] bg-[#222522]" />
              <div className="h-5 w-2/3 rounded bg-[#222522]" />
              <div className="h-4 w-full rounded bg-[#222522]" />
              <div className="h-10 w-1/2 rounded-full bg-[#222522] mt-2" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* COMING SOON STATE (When no sessions published or module schema pending activation) */}
          {activeTab !== 'my-bookings' && visibleSessions.length === 0 && (
            <section className="rounded-[20px] bg-[#171817] border border-[#343834] p-6 sm:p-8 flex flex-col gap-6 min-w-0">
              <div className="flex flex-col items-start gap-3">
                <span className="w-12 h-12 rounded-[14px] bg-[#263500] border border-[#B6F20D]/30 text-[#B6F20D] flex items-center justify-center">
                  <Sparkles size={24} aria-hidden="true" />
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-headline text-[22px] sm:text-[24px] font-bold text-[#F5F5F0] m-0">
                    {activeTab === 'completed' ? 'No Completed Sessions Yet' : 'Mentorship Coming Soon'}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[#92978F] text-[11px] font-semibold">
                    {schemaUnprovisioned ? 'Module Inactive' : 'Curating Speakers'}
                  </span>
                </div>
                <p className="text-[14px] text-[#92978F] m-0 leading-relaxed max-w-2xl">
                  {activeTab === 'completed'
                    ? 'Past mentorship sessions and alumni Q&As will appear here once sessions conclude.'
                    : 'Our team is actively onboarding verified guest speakers from top tech firms, hospitals, and universities. Published mentorship sessions will appear here automatically.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-2 min-w-0">
                  <UserCheck size={20} className="text-[#B6F20D]" aria-hidden="true" />
                  <b className="text-[14px] font-semibold text-[#F5F5F0]">Verified Professionals</b>
                  <small className="text-[12px] text-[#92978F] leading-relaxed">
                    Industry leaders with Admin-verified profiles and background credentials.
                  </small>
                </div>

                <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-2 min-w-0">
                  <Video size={20} className="text-[#B6F20D]" aria-hidden="true" />
                  <b className="text-[14px] font-semibold text-[#F5F5F0]">Live Interactive Sessions</b>
                  <small className="text-[12px] text-[#92978F] leading-relaxed">
                    Structured Q&amp;A and practical career guidance hosted live with registered students.
                  </small>
                </div>

                <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-2 min-w-0">
                  <ShieldCheck size={20} className="text-[#B6F20D]" aria-hidden="true" />
                  <b className="text-[14px] font-semibold text-[#F5F5F0]">Server-Verified Access</b>
                  <small className="text-[12px] text-[#92978F] leading-relaxed">
                    Private meeting links remain strictly locked until free confirmation or server payment verification.
                  </small>
                </div>
              </div>
            </section>
          )}

          {/* SESSIONS GRID (Upcoming / Completed) */}
          {activeTab !== 'my-bookings' && visibleSessions.length > 0 && (
            <div className="flex flex-col gap-4 min-w-0">
              <div className="flex flex-wrap gap-2">
                {['all', 'career', 'tech', 'academic', 'design', 'finance', 'entrepreneurship'].map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={
                      categoryFilter === cat
                        ? 'px-3.5 py-1.5 rounded-full bg-[#263500] border border-[#B6F20D] text-[#D7FF81] text-[12px] font-semibold uppercase cursor-pointer'
                        : 'px-3.5 py-1.5 rounded-full bg-[#171817] border border-[#343834] text-[#92978F] text-[12px] font-semibold uppercase hover:border-[#B6F20D] cursor-pointer'
                    }
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {visibleSessions.map(session => {
                  const showApprovedSuperProfile =
                    Boolean(session.external_booking_approved) &&
                    session.external_provider === 'superprofile' &&
                    isSafeExternalUrl(session.external_booking_url);

                  return (
                    <article
                      key={session.id}
                      className="rounded-[16px] bg-[#171817] border border-[#343834] overflow-hidden flex flex-col min-w-0"
                    >
                      <div className="relative aspect-video bg-[#222522] border-b border-[#343834]">
                        {session.cover_image_url ? (
                          <img
                            src={session.cover_image_url}
                            alt={session.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover block"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#92978F]">
                            <Sparkles size={28} className="text-[#B6F20D]" />
                            <span className="text-[11px] font-bold uppercase tracking-wider">{session.category}</span>
                          </div>
                        )}
                        <span className="absolute top-3 right-3 px-3 py-1 rounded-full bg-[#0A0A0A]/90 border border-[#343834] text-[#B6F20D] font-mono-code text-[12px] font-bold">
                          {formatMentorshipPrice(session.price_paise, session.is_free)}
                        </span>
                      </div>

                      <div className="p-5 flex-1 flex flex-col gap-3 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#92978F]">
                          <span className="px-2 py-0.5 rounded-full bg-[#222522] border border-[#343834] uppercase font-semibold">
                            {session.category}
                          </span>
                          <span>{session.meeting_platform || 'Google Meet'}</span>
                        </div>

                        <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0 break-words">
                          {session.title}
                        </h3>
                        <p className="text-[13px] text-[#92978F] m-0 leading-relaxed break-words">
                          {session.short_description}
                        </p>

                        <div className="flex flex-wrap gap-3 text-[12px] text-[#F5F5F0]">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar size={13} className="text-[#B6F20D]" /> {session.session_date} · {session.start_time} IST
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Clock size={13} className="text-[#B6F20D]" /> {session.duration_minutes} mins
                          </span>
                        </div>

                        {session.guest_speaker && (
                          <button
                            type="button"
                            onClick={() => setSelectedSpeaker(session.guest_speaker!)}
                            className="p-3 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            <UserCheck size={16} className="text-[#B6F20D] shrink-0" />
                            <div className="min-w-0">
                              <b className="block text-[13px] text-[#F5F5F0] break-words">{session.guest_speaker.full_name}</b>
                              <small className="block text-[11px] text-[#92978F] break-words">
                                {session.guest_speaker.designation} · {session.guest_speaker.organization}
                              </small>
                            </div>
                          </button>
                        )}

                        <div className="mt-auto pt-2 flex flex-wrap gap-2">
                          {session.status !== 'completed' && !showApprovedSuperProfile && (
                            <button
                              type="button"
                              className="button button-small flex-1"
                              onClick={() => {
                                setBookingSession(session);
                                setStudentName(user?.email?.split('@')[0] || '');
                              }}
                            >
                              {session.is_free ? 'Reserve Free Seat' : 'Book Seat'}
                            </button>
                          )}

                          {session.status !== 'completed' && showApprovedSuperProfile && (
                            <a
                              href={session.external_booking_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="button button-small flex-1 no-underline"
                            >
                              Book via SuperProfile <ExternalLink size={14} />
                            </a>
                          )}

                          {session.guest_speaker && (
                            <button
                              type="button"
                              className="subtle-button"
                              onClick={() => setSelectedSpeaker(session.guest_speaker!)}
                            >
                              Speaker Bio
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* MY BOOKINGS TAB */}
          {activeTab === 'my-bookings' && (
            <section className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col gap-4 min-w-0">
              <h3 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0">My Session Bookings</h3>

              {myBookings.length === 0 ? (
                <div className="p-6 rounded-[14px] bg-[#222522] border border-[#343834] text-center">
                  <p className="text-[14px] text-[#92978F] m-0">
                    You have not registered for any mentorship sessions yet.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {myBookings.map(b => {
                    const isConfirmed =
                      (b.booking_status === 'confirmed' || b.booking_status === 'paid') && (b.payment_status === 'free' || b.payment_status === 'success');
                    const unlockedUrl = unlockedMeetUrls[b.id] || b.google_meet_url || '';

                    return (
                      <article
                        key={b.id}
                        className="p-4 sm:p-5 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3 min-w-0"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <b className="text-[15px] font-bold text-[#F5F5F0] block break-words">
                              {b.session?.title || 'Mentorship Session'}
                            </b>
                            <small className="text-[12px] text-[#92978F]">
                              Booked {b.created_at ? new Date(b.created_at).toLocaleDateString('en-IN') : ''}
                              {b.session ? ` · ${b.session.session_date} ${b.session.start_time} IST` : ''}
                            </small>
                          </div>
                          <span className={`pill ${isConfirmed ? 'pill-success' : ''}`}>
                            {b.booking_status.replaceAll('_', ' ').toUpperCase()}
                          </span>
                        </div>

                        {b.booking_status === 'pending_payment' && (
                          <div className="p-4 rounded-[12px] bg-[#171817] border border-[#343834] flex flex-col gap-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <p className="text-[13.5px] text-[#F5F5F0] font-semibold m-0">
                                  Complete payment: <strong className="text-[#B6F20D]">{formatMentorshipPrice(b.amount_paise, false)}</strong>
                                </p>
                                <small className="text-[11.5px] text-[#92978F]">
                                  Instant UPI / Card / NetBanking via Cashfree — meeting link unlocks automatically after payment.
                                </small>
                              </div>
                              <button
                                type="button"
                                className="button button-small"
                                disabled={payingBookingId === b.id || bookingBusy}
                                onClick={() => void handlePayNowCashfree(b)}
                              >
                                {payingBookingId === b.id ? (
                                  <><Loader2 size={15} className="spin" /> Opening Cashfree…</>
                                ) : (
                                  <><CreditCard size={15} /> Pay Now · {formatMentorshipPrice(b.amount_paise, false)}</>
                                )}
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="subtle-button"
                                disabled={payingBookingId === b.id}
                                onClick={() => void verifyCashfreeBooking(b.id)}
                              >
                                <RefreshCw size={13} /> Already paid? Verify Status
                              </button>
                            </div>
                            <details className="pt-1">
                              <summary className="text-[12px] text-[#92978F] cursor-pointer hover:text-[#F5F5F0]">
                                Paid manually? Submit UPI / Cashfree Reference ID
                              </summary>
                              <div className="flex flex-wrap gap-2 mt-2">
                                <input
                                  type="text"
                                  placeholder="e.g. Cashfree / UPI Ref ID"
                                  value={paymentRefsByBooking[b.id] || ''}
                                  onChange={e =>
                                    setPaymentRefsByBooking(prev => ({ ...prev, [b.id]: e.target.value }))
                                  }
                                  className="flex-1 min-w-[200px]"
                                />
                                <button
                                  type="button"
                                  className="subtle-button"
                                  disabled={bookingBusy || !(paymentRefsByBooking[b.id] || '').trim()}
                                  onClick={() => void handleSubmitPaymentReference(b.id)}
                                >
                                  Submit for Verification
                                </button>
                              </div>
                            </details>
                          </div>
                        )}

                        {b.booking_status === 'payment_verification_pending' && (
                          <div className="p-3 rounded-[10px] bg-[#332408] border border-[#F59E0B]/40 text-[#FCD34D] text-[12px]">
                            Payment reference submitted ({b.payment_reference}). Waiting for server/Admin confirmation before unlocking meeting link.
                          </div>
                        )}

                        <div className="p-3.5 rounded-[12px] bg-[#171817] border border-[#343834]">
                          {isConfirmed ? (
                            <div className="flex flex-col gap-2">
                              <p className="text-[13px] text-[#86EFAC] m-0 inline-flex items-center gap-1.5">
                                <CheckCircle size={15} /> Verified &amp; Confirmed. Your private meeting access is unlocked.
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                {['Google Meet', 'Zoom'].includes(b.session?.meeting_platform || 'Google Meet') ? (
                                  <button
                                    type="button"
                                    className="button button-small"
                                    disabled={unlockingMeet === b.id}
                                    onClick={() => void handleUnlockMeetUrl(b.id)}
                                  >
                                    <Video size={15} /> {unlockingMeet === b.id ? 'Opening…' : 'Join Live Session'}
                                  </button>
                                ) : (
                                  <span className="text-[12px] text-[#92978F]">Session access details will be shared by the host.</span>
                                )}
                                <button
                                  type="button"
                                  className="subtle-button"
                                  onClick={() => setFeedbackSessionId(b.session_id)}
                                >
                                  <MessageSquare size={14} /> Rate Session
                                </button>
                                {b.attended && (
                                  <span className="pill pill-success inline-flex items-center gap-1">
                                    <Award size={13} /> Attended
                                  </span>
                                )}
                              </div>
                              {unlockedUrl && (
                                <code className="text-[12px] text-[#B6F20D] break-all block mt-1">{unlockedUrl}</code>
                              )}
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-2 text-[12px] text-[#92978F]">
                              <Lock size={14} />
                              <span>Private meeting URL remains locked until payment is server-verified.</span>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* SPEAKER BIO MODAL */}
      {selectedSpeaker && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[18px] bg-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">{selectedSpeaker.full_name}</h3>
                <p className="text-[13px] text-[#92978F] m-0 mt-1">
                  {selectedSpeaker.designation} at <strong className="text-[#F5F5F0]">{selectedSpeaker.organization}</strong>
                </p>
              </div>
              <button type="button" className="subtle-button" onClick={() => setSelectedSpeaker(null)} aria-label="Close speaker bio">
                <X size={15} />
              </button>
            </div>
            <p className="text-[13px] text-[#F5F5F0] leading-relaxed m-0">{selectedSpeaker.biography}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {selectedSpeaker.education && (
                <div className="p-3 rounded-[10px] bg-[#222522] border border-[#343834]">
                  <small className="text-[10px] uppercase text-[#92978F] block">Education</small>
                  <b className="text-[13px] text-[#F5F5F0]">
                    {selectedSpeaker.education} {selectedSpeaker.university ? `(${selectedSpeaker.university})` : ''}
                  </b>
                </div>
              )}
              <div className="p-3 rounded-[10px] bg-[#222522] border border-[#343834]">
                <small className="text-[10px] uppercase text-[#92978F] block">Experience</small>
                <b className="text-[13px] text-[#F5F5F0]">{selectedSpeaker.years_of_experience}+ Years</b>
              </div>
            </div>
            {selectedSpeaker.linkedin_url && (
              <a
                href={selectedSpeaker.linkedin_url}
                target="_blank"
                rel="noopener noreferrer"
                className="button button-small self-start no-underline"
              >
                <Linkedin size={15} /> LinkedIn Profile
              </a>
            )}
          </div>
        </div>
      )}

      {/* BOOKING MODAL */}
      {bookingSession && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[18px] bg-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">
                  Register: {bookingSession.title}
                </h3>
                <p className="text-[13px] text-[#92978F] m-0 mt-1">
                  {formatMentorshipPrice(bookingSession.price_paise, bookingSession.is_free)} · {bookingSession.session_date} at{' '}
                  {bookingSession.start_time} IST
                </p>
              </div>
              <button type="button" className="subtle-button" onClick={() => setBookingSession(null)} aria-label="Close registration modal">
                <X size={15} />
              </button>
            </div>

            <form onSubmit={e => void handleRegister(e)} className="flex flex-col gap-3.5">
              <label className="field">
                <span>Your Name *</span>
                <input type="text" required value={studentName} onChange={e => setStudentName(e.target.value)} />
              </label>
              <label className="field">
                <span>Email Address *</span>
                <input type="email" required value={studentEmail} onChange={e => setStudentEmail(e.target.value)} />
              </label>
              <label className="field">
                <span>Phone Number (optional)</span>
                <input type="tel" value={studentPhone} onChange={e => setStudentPhone(e.target.value)} />
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[12px] text-[#F5F5F0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyAccepted}
                  onChange={e => setPolicyAccepted(e.target.checked)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  I accept the <strong>ECHO SCRIBE Common Session Policy v1</strong> (covers registration, server payment verification, and code of conduct).
                </span>
              </label>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button type="button" className="subtle-button" onClick={() => setBookingSession(null)}>
                  Cancel
                </button>
                <button type="submit" className="button button-small" disabled={bookingBusy || !policyAccepted}>
                  {bookingBusy ? 'Submitting…' : bookingSession.is_free ? 'Confirm Free Seat' : 'Reserve Seat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FEEDBACK MODAL */}
      {feedbackSessionId && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[18px] bg-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col gap-4">
            <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">Rate &amp; Review Session</h3>
            <form onSubmit={e => void handleSubmitFeedback(e)} className="flex flex-col gap-3.5">
              <label className="field">
                <span>Rating (1 to 5)</span>
                <select value={rating} onChange={e => setRating(Number(e.target.value))}>
                  <option value={5}>5 - Excellent</option>
                  <option value={4}>4 - Very Good</option>
                  <option value={3}>3 - Good</option>
                  <option value={2}>2 - Average</option>
                  <option value={1}>1 - Needs Improvement</option>
                </select>
              </label>
              <label className="field">
                <span>Your Feedback</span>
                <textarea
                  rows={3}
                  value={feedbackComment}
                  onChange={e => setFeedbackComment(e.target.value)}
                  placeholder="Share what you learned..."
                />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className="subtle-button" onClick={() => setFeedbackSessionId(null)}>
                  Cancel
                </button>
                <button type="submit" className="button button-small">
                  Submit Feedback
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </StudentConsoleShell>
  );
}
