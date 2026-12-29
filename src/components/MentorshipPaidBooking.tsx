import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import {
  SESSION_TYPE_TO_SLOT,
  formatMentorshipPrice,
  isMissingMentorshipSchemaError,
  type MentorshipSession,
  type MentorshipSlot,
} from '../lib/mentorshipCore';

const SESSION_TYPES = [
  'One-to-one',
  'Group',
  'Career guidance',
  'Exam strategy',
  'Research guidance',
];

const BOOKING_STEPS = [
  ['Select session type', 'Choose the format that fits your goal best.'],
  ['Choose a date', 'Available upcoming dates for your selected mentor session.'],
  ['Choose a time slot', 'Live slots shown in IST — open slots ready to reserve.'],
  ['Your questions', 'Tell the mentor what you want help with during the session.'],
  ['Review booking', 'Confirm your session, date, time, and fee before checkout.'],
  ['Checkout', 'Pay securely with Cashfree or Echo Wallet. Meet link unlocks after server verification.'],
] as const;

type ResultState = 'idle' | 'pending' | 'success' | 'failed';

type BookingResult = {
  booking_id: string;
  booking_status: string;
  payment_status: string;
  amount_paise: number;
  student_questions?: string | null;
  session_type?: string | null;
  session_title?: string | null;
  session_date?: string | null;
  start_time?: string | null;
  duration_minutes?: number | null;
  mentor_name?: string | null;
  google_meet_url?: string | null;
  meet_status?: string | null;
};

type UpcomingBooking = {
  id: string;
  booking_status: string;
  payment_status: string;
  google_meet_url?: string | null;
  session?: { title?: string; session_date?: string; start_time?: string } | null;
};

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_self' | '_blank' | '_modal';
  }) => Promise<{ error?: { message?: string }; redirect?: boolean; paymentDetails?: { paymentMessage?: string } }>;
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: 'sandbox' | 'production' }) => CashfreeInstance;
  }
}

let cashfreeScript: Promise<void> | null = null;

function loadCashfreeSdk() {
  if (window.Cashfree) return Promise.resolve();
  cashfreeScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      cashfreeScript = null;
      reject(new Error('Cashfree secure checkout could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return cashfreeScript;
}

async function edgeError(error: unknown, fallback: string) {
  const ctx = error && typeof error === 'object' && 'context' in error ? error.context : null;
  if (ctx instanceof Response) {
    const payload = (await ctx.clone().json().catch(() => null)) as { error?: unknown } | null;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
  }
  return error instanceof Error && error.message && !error.message.includes('non-2xx') ? error.message : fallback;
}

function sessionToSlot(session: MentorshipSession): MentorshipSlot {
  return {
    id: session.id,
    mentor_id: session.guest_speaker_id,
    session_id: session.id,
    slot_date: session.session_date,
    start_time: session.start_time,
    duration_minutes: session.duration_minutes,
    session_type: 'group',
    title: session.title,
    price_paise: session.price_paise,
    is_free: session.is_free,
    capacity: session.max_seats,
    status: 'published',
    mentor_name: session.guest_speaker?.full_name,
    mentor_designation: session.guest_speaker?.designation,
    mentor_organization: session.guest_speaker?.organization,
    mentor_photo_url: session.guest_speaker?.photo_url,
  };
}

export function MentorshipPaidBooking({
  sessions,
  previewSessionId,
}: {
  sessions: MentorshipSession[];
  previewSessionId?: string;
}) {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [slots, setSlots] = useState<MentorshipSlot[]>([]);
  const [usingFallbackSessions, setUsingFallbackSessions] = useState(false);
  const [step, setStep] = useState(0);
  const [stepDir, setStepDir] = useState<'fwd' | 'back'>('fwd');
  const [selectedType, setSelectedType] = useState('One-to-one');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [questions, setQuestions] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resultState, setResultState] = useState<ResultState>('idle');
  const [result, setResult] = useState<BookingResult | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingBooking[]>([]);

  const loadSlots = useCallback(async () => {
    if (!supabase) {
      setSlots(sessions.map(sessionToSlot));
      setUsingFallbackSessions(true);
      return;
    }
    await supabase.rpc('release_expired_mentorship_holds').then(() => undefined, () => undefined);
    const slotRes = await supabase.from('public_mentorship_slots').select('*').order('slot_date', { ascending: true });
    if (slotRes.error) {
      if (!isMissingMentorshipSchemaError(slotRes.error)) {
        setError(slotRes.error.message);
      }
      setSlots(sessions.map(sessionToSlot));
      setUsingFallbackSessions(true);
      return;
    }
    const rows = (slotRes.data ?? []) as MentorshipSlot[];
    if (rows.length === 0 && sessions.length > 0) {
      setSlots(sessions.map(sessionToSlot));
      setUsingFallbackSessions(true);
      return;
    }
    setSlots(rows);
    setUsingFallbackSessions(false);
  }, [sessions]);

  const loadUpcoming = useCallback(async () => {
    if (!supabase || !user?.id) {
      setUpcoming([]);
      return;
    }
    const { data } = await supabase
      .from('mentorship_bookings')
      .select('id, booking_status, payment_status, google_meet_url, session:mentorship_sessions(title, session_date, start_time)')
      .eq('student_id', user.id)
      .in('booking_status', ['paid', 'confirmed', 'pending_payment'])
      .order('created_at', { ascending: false });
    setUpcoming((data ?? []) as UpcomingBooking[]);
  }, [user?.id]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  useEffect(() => {
    void loadUpcoming();
  }, [loadUpcoming]);

  useEffect(() => {
    if (!previewSessionId) return;
    const match = slots.find(slot => slot.session_id === previewSessionId || slot.id === previewSessionId);
    if (!match) return;
    setSelectedDate(match.slot_date);
    setSelectedSlotId(match.id);
    setStep(4);
  }, [previewSessionId, slots]);

  const typedSlots = useMemo(() => {
    const wanted = SESSION_TYPE_TO_SLOT[selectedType];
    const filtered = slots.filter(slot => slot.session_type === wanted || usingFallbackSessions);
    return filtered.length > 0 ? filtered : slots;
  }, [slots, selectedType, usingFallbackSessions]);

  const dates = useMemo(
    () => Array.from(new Set(typedSlots.map(slot => slot.slot_date))).sort(),
    [typedSlots],
  );

  const times = useMemo(
    () => typedSlots.filter(slot => slot.slot_date === selectedDate),
    [typedSlots, selectedDate],
  );

  const selectedSlot = typedSlots.find(slot => slot.id === selectedSlotId) || times[0] || null;
  const progress = (step + 1) / BOOKING_STEPS.length;

  const goToStep = (next: number) => {
    setStepDir(next >= step ? 'fwd' : 'back');
    setStep(next);
  };

  const loadResult = useCallback(async (bookingId: string) => {
    if (!supabase) return null;
    const { data, error: rpcError } = await supabase.rpc('get_my_mentorship_booking', { p_booking_id: bookingId });
    if (rpcError) throw rpcError;
    const row = Array.isArray(data) ? data[0] as BookingResult | undefined : data as BookingResult | null;
    if (row) setResult(row);
    return row ?? null;
  }, []);

  const verifyReturn = useCallback(async (bookingId: string, cashfreeOrderId: string) => {
    if (!supabase) return;
    setBusy(true);
    setResultState('pending');
    setError('');
    try {
      const { data, error: verifyError } = await supabase.functions.invoke('mentorship-cashfree', {
        body: {
          action: 'verify_payment',
          booking_id: bookingId,
          ...(cashfreeOrderId ? { cashfree_order_id: cashfreeOrderId } : {}),
        },
      });
      if (verifyError) throw new Error(await edgeError(verifyError, 'Could not verify payment right now.'));
      const payload = data as { status?: string; message?: string };
      if (payload?.status === 'captured') {
        await supabase.functions.invoke('mentorship-fulfill', { body: { booking_id: bookingId } }).catch(() => undefined);
        await loadResult(bookingId);
        setResultState('success');
        await loadUpcoming();
      } else if (payload?.status === 'failed') {
        await supabase.rpc('release_mentorship_hold', { p_booking_id: bookingId });
        setResultState('failed');
        setError(payload.message || 'Payment failed or was cancelled.');
      } else {
        await loadResult(bookingId);
        setResultState('pending');
      }
    } catch (err) {
      setResultState('pending');
      setError(err instanceof Error ? err.message : 'Payment verification is still pending.');
    } finally {
      setBusy(false);
    }
  }, [loadResult, loadUpcoming]);

  useEffect(() => {
    const bookingId = searchParams.get('cf_booking');
    const orderId = searchParams.get('cf_order') || '';
    if (!bookingId || !user?.id) return;
    void verifyReturn(bookingId, orderId).finally(() => {
      const next = new URLSearchParams(searchParams);
      next.delete('cf_booking');
      next.delete('cf_order');
      setSearchParams(next, { replace: true });
    });
  }, [searchParams, setSearchParams, user?.id, verifyReturn]);

  const startCheckout = async (method: 'cashfree' | 'wallet') => {
    if (!selectedSlot) {
      setError('Choose a published date and time slot first.');
      return;
    }
    if (!user) {
      window.location.assign(`/login?next=${encodeURIComponent('/mentorship#book')}`);
      return;
    }
    if (!supabase) {
      setError('Booking is unavailable until the live database is connected.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let bookingId = '';
      if (usingFallbackSessions && selectedSlot.session_id) {
        const { data, error: registerError } = await supabase.rpc('register_mentorship_booking', {
          p_session_id: selectedSlot.session_id,
          p_student_name: String(user.user_metadata?.full_name || user.email?.split('@')[0] || 'ECHO Student'),
          p_student_email: String(user.email || ''),
          p_student_phone: String(user.phone || user.user_metadata?.phone || ''),
        });
        if (registerError) throw registerError;
        bookingId = String(data || '');
      } else {
        const { data, error: holdError } = await supabase.rpc('hold_mentorship_slot', {
          p_slot_id: selectedSlot.id,
          p_student_name: String(user.user_metadata?.full_name || user.email?.split('@')[0] || 'ECHO Student'),
          p_student_email: String(user.email || ''),
          p_student_phone: String(user.phone || user.user_metadata?.phone || ''),
          p_questions: questions,
          p_session_type: SESSION_TYPE_TO_SLOT[selectedType],
        });
        if (holdError) throw holdError;
        bookingId = String(data || '');
      }
      if (!bookingId) throw new Error('Could not reserve this slot.');

      if (selectedSlot.is_free) {
        await loadResult(bookingId);
        setResultState('success');
        await loadUpcoming();
        return;
      }

      if (method === 'wallet') {
        const { error: walletError } = await supabase.rpc('pay_mentorship_booking_with_wallet', { p_booking_id: bookingId });
        if (walletError) throw walletError;
        await supabase.functions.invoke('mentorship-fulfill', { body: { booking_id: bookingId } });
        await loadResult(bookingId);
        setResultState('success');
        await loadUpcoming();
        return;
      }

      const { data, error: orderError } = await supabase.functions.invoke('mentorship-cashfree', {
        body: { action: 'create_order', booking_id: bookingId },
      });
      if (orderError) throw new Error(await edgeError(orderError, 'Could not start Cashfree checkout.'));
      const payload = data as {
        status?: string;
        payment_session_id?: string;
        cashfree_order_id?: string;
        environment?: 'sandbox' | 'production';
      };
      if (payload?.status === 'captured') {
        await verifyReturn(bookingId, payload.cashfree_order_id || '');
        return;
      }
      if (!payload?.payment_session_id || !payload.cashfree_order_id) {
        throw new Error('Cashfree checkout session could not be created.');
      }
      await loadCashfreeSdk();
      if (!window.Cashfree) throw new Error('Cashfree SDK unavailable.');
      const cashfree = window.Cashfree({ mode: payload.environment === 'production' ? 'production' : 'sandbox' });
      const checkout = await cashfree.checkout({
        paymentSessionId: payload.payment_session_id,
        redirectTarget: '_self',
      });
      if (checkout?.error) {
        throw new Error(checkout.error.message || 'Checkout was closed before payment completed.');
      }
      await verifyReturn(bookingId, payload.cashfree_order_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete checkout.');
    } finally {
      setBusy(false);
    }
  };

  if (resultState !== 'idle') {
    const meetUrl = result?.google_meet_url || '';
    return (
      <section id="book" className="mc-book-shell mc-section">
        <p className="mc-eye">Booking</p>
        <h2>
          {resultState === 'success' ? 'Session confirmed' : resultState === 'failed' ? 'Payment failed' : 'Payment pending'}
        </h2>
        <div className={`mc-result mc-result-${resultState}`} role="status">
          {resultState === 'success' && (
            <>
              <p>Your payment is verified. Keep this Meet link private.</p>
              <div className="mc-review">
                <div><strong>Session:</strong> {result?.session_title || selectedSlot?.title || 'Mentorship session'}</div>
                <div><strong>Mentor:</strong> {result?.mentor_name || selectedSlot?.mentor_name || 'ECHO Mentor'}</div>
                <div><strong>Schedule:</strong> {result?.session_date || selectedSlot?.slot_date} · {String(result?.start_time || selectedSlot?.start_time || '').slice(0, 5)} IST</div>
                <div><strong>Questions:</strong> {result?.student_questions || questions || 'None added'}</div>
              </div>
              {meetUrl ? (
                <a className="mc-btn p" href={meetUrl} target="_blank" rel="noopener noreferrer">Join Google Meet →</a>
              ) : (
                <p className="mc-muted">Your Meet link is being prepared. It will appear here and in your upcoming sessions once it is ready.</p>
              )}
            </>
          )}
          {resultState === 'pending' && (
            <p>Cashfree is still confirming this payment. Stay on this page or tap verify again in a moment.</p>
          )}
          {resultState === 'failed' && (
            <p>{error || 'Payment failed or was cancelled. The slot hold has been released so you can try again.'}</p>
          )}
          {error && resultState !== 'failed' && <p className="mc-muted">{error}</p>}
          <div className="mc-book-nav">
            {resultState !== 'success' && result?.booking_id && (
              <button type="button" className="mc-btn p" disabled={busy} onClick={() => void verifyReturn(result.booking_id, '')}>
                Verify payment
              </button>
            )}
            <button
              type="button"
              className="mc-btn"
              onClick={() => {
                setResultState('idle');
                setResult(null);
                setError('');
                setStep(0);
              }}
            >
              Book another session
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <>
      <section id="book" className="mc-book-shell mc-section">
        <div className="mc-book-head">
          <div>
            <p className="mc-eye">Booking</p>
            <h2>Book a session</h2>
          </div>
          <p className="mc-step-count" aria-live="polite">Step {step + 1} of {BOOKING_STEPS.length}</p>
        </div>

        <ol className="mc-stepper" aria-label="Booking progress">
          {BOOKING_STEPS.map(([title], i) => (
            <li
              key={title}
              className={i < step ? 'is-done' : i === step ? 'is-current' : ''}
              aria-current={i === step ? 'step' : undefined}
            >
              <span className="mc-stepper-index">{i + 1}</span>
              <span className="mc-stepper-label">{title}</span>
            </li>
          ))}
        </ol>
        <div className="mc-progress-track" aria-hidden="true">
          <span className="mc-progress-fill" style={{ transform: `scaleX(${progress})` }} />
        </div>

        <div key={step} className={`mc-pane mc-pane-${stepDir}`} aria-live="polite">
          <h3>{step + 1}. {BOOKING_STEPS[step][0]}</h3>
          <p className="mc-muted">{BOOKING_STEPS[step][1]}</p>

          {step === 0 && (
            <div className="mc-choice-row">
              {SESSION_TYPES.map(type => (
                <button
                  key={type}
                  type="button"
                  className="mc-chip"
                  aria-pressed={selectedType === type}
                  onClick={() => {
                    setSelectedType(type);
                    setSelectedDate('');
                    setSelectedSlotId('');
                  }}
                >
                  {type}
                </button>
              ))}
            </div>
          )}

          {step === 1 && (
            <div className="mc-choice-row">
              {dates.length > 0 ? dates.map(date => (
                <button
                  key={date}
                  type="button"
                  className="mc-chip"
                  aria-pressed={selectedDate === date}
                  onClick={() => {
                    setSelectedDate(date);
                    setSelectedSlotId('');
                  }}
                >
                  {date}
                </button>
              )) : <p className="mc-muted">No dates published yet.</p>}
            </div>
          )}

          {step === 2 && (
            <div className="mc-choice-row">
              {times.length > 0 ? times.map(slot => (
                <button
                  key={slot.id}
                  type="button"
                  className="mc-chip"
                  aria-pressed={selectedSlot?.id === slot.id}
                  onClick={() => setSelectedSlotId(slot.id)}
                >
                  {String(slot.start_time || '').slice(0, 5)} IST · {slot.duration_minutes} mins · {slot.mentor_name || slot.title}
                </button>
              )) : <p className="mc-muted">{selectedDate ? 'No open slots on this date.' : 'Select a date first.'}</p>}
            </div>
          )}

          {step === 3 && (
            <textarea
              rows={3}
              className="mc-textarea"
              aria-label="Questions for the mentor"
              placeholder="Write what you'd like help with (e.g. resume review, placement prep, research advice)..."
              value={questions}
              onChange={e => setQuestions(e.target.value)}
            />
          )}

          {step === 4 && (
            <div className="mc-review">
              <div><strong>Format:</strong> {selectedType}</div>
              <div><strong>Session:</strong> {selectedSlot?.title || 'Select a published slot'}</div>
              <div><strong>Mentor:</strong> {selectedSlot?.mentor_name || 'Verified Host'}</div>
              <div><strong>Schedule:</strong> {selectedSlot ? `${selectedSlot.slot_date} · ${String(selectedSlot.start_time || '').slice(0, 5)} IST (${selectedSlot.duration_minutes} mins)` : 'TBD'}</div>
              <div><strong>Questions:</strong> {questions.trim() || 'None added'}</div>
              <div><strong>Fee:</strong> <span className="mc-fee">{selectedSlot ? formatMentorshipPrice(selectedSlot.price_paise, selectedSlot.is_free) : '—'}</span></div>
            </div>
          )}

          {step === 5 && (
            <div className="mc-checkout">
              {!user && (
                <p className="mc-muted">
                  Sign in to reserve this slot. <Link to={`/login?next=${encodeURIComponent('/mentorship#book')}`}>Sign in →</Link>
                </p>
              )}
              <p className="mc-muted">A 15-minute hold is placed while payment is pending. Failed or expired payments release the slot.</p>
              <div className="mc-choice-row">
                <button type="button" className="mc-btn p" disabled={busy || !selectedSlot} onClick={() => void startCheckout('cashfree')}>
                  {!selectedSlot
                    ? 'Select a published slot first'
                    : selectedSlot.is_free
                      ? 'Confirm free session →'
                      : `Pay with Cashfree · ${formatMentorshipPrice(selectedSlot.price_paise, false)} →`}
                </button>
                {selectedSlot && !selectedSlot.is_free && (
                  <button type="button" className="mc-btn" disabled={busy} onClick={() => void startCheckout('wallet')}>
                    Pay with Echo Wallet
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {error && <p className="mc-book-error" role="alert">{error}</p>}

        <div className="mc-book-nav">
          <button type="button" className="mc-btn" disabled={step === 0 || busy} onClick={() => goToStep(Math.max(0, step - 1))}>
            Back
          </button>
          <button
            type="button"
            className="mc-btn p"
            disabled={step === BOOKING_STEPS.length - 1 || busy}
            onClick={() => goToStep(Math.min(BOOKING_STEPS.length - 1, step + 1))}
          >
            Continue
          </button>
        </div>
      </section>

      {upcoming.length > 0 && (
        <section className="mc-section mc-upcoming" aria-label="Your upcoming mentorship sessions">
          <p className="mc-eye">Your sessions</p>
          <h2>Upcoming sessions</h2>
          <div className="mc-upcoming-list">
            {upcoming.map(booking => (
              <article key={booking.id} className="mc-upcoming-item">
                <div>
                  <h3>{booking.session?.title || 'Mentorship session'}</h3>
                  <p className="mc-muted">
                    {booking.session?.session_date || 'Date pending'} · {String(booking.session?.start_time || '').slice(0, 5)} IST · {booking.booking_status.replaceAll('_', ' ')}
                  </p>
                </div>
                {booking.google_meet_url && (booking.booking_status === 'confirmed' || booking.booking_status === 'paid') ? (
                  <a className="mc-btn p" href={booking.google_meet_url} target="_blank" rel="noopener noreferrer">Join Google Meet →</a>
                ) : (
                  <Link to="/app/mentorship" className="mc-btn">Open My Bookings →</Link>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
