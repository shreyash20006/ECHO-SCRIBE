import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle,
  Clock,
  Linkedin,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import {
  formatMentorshipPrice,
  type GuestSpeaker,
  type MentorshipBooking,
  type MentorshipSession,
} from '../lib/mentorshipCore';

export function StudentMentorshipHub() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<MentorshipSession[]>([]);
  const [myBookings, setMyBookings] = useState<MentorshipBooking[]>([]);
  const [selectedSpeaker, setSelectedSpeaker] = useState<GuestSpeaker | null>(null);
  const [activeTab, setActiveTab] = useState<'explore' | 'my-bookings'>('explore');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Booking Modal State
  const [bookingSession, setBookingSession] = useState<MentorshipSession | null>(null);
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [paymentRefInput, setPaymentRefInput] = useState('');

  // Unlocked Meet URLs state (keyed by booking ID)
  const [unlockedMeetUrls, setUnlockedMeetUrls] = useState<Record<string, string>>({});
  const [unlockingMeet, setUnlockingMeet] = useState<string | null>(null);

  // Feedback State
  const [feedbackSessionId, setFeedbackSessionId] = useState<string | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [feedbackComment, setFeedbackComment] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setErrorMsg('');

    try {
      const [sRes, bRes] = await Promise.all([
        supabase.from('public_mentorship_sessions').select('*, guest_speaker:guest_speakers(*)').order('session_date', { ascending: true }),
        user?.id
          ? supabase.from('mentorship_bookings').select('*, session:public_mentorship_sessions(*)').eq('student_id', user.id).order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (sRes.error) throw sRes.error;
      if (bRes.error) throw bRes.error;

      setSessions(sRes.data ?? []);
      setMyBookings(bRes.data ?? []);
    } catch (err: any) {
      setErrorMsg(`Mentorship data could not be loaded: ${err.message}`);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
    if (user?.email) {
      setStudentEmail(user.email);
    }
  }, [loadData, user?.email]);

  // Handle Registration / Booking Submission
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !bookingSession) return;
    if (!policyAccepted) {
      setMessage('You must accept the ECHO SCRIBE Common Session Policy v1.');
      return;
    }
    setBookingBusy(true);
    setMessage('');

    try {
      const { error } = await supabase.rpc('register_mentorship_booking', {
        p_session_id: bookingSession.id,
        p_student_name: studentName.trim() || user?.email || 'Student',
        p_student_email: studentEmail.trim() || user?.email || '',
        p_student_phone: studentPhone.trim() || null,
      });

      if (error) throw error;

      if (bookingSession.is_free) {
        setMessage('Registration confirmed! Your seat is reserved for this free session.');
        setBookingSession(null);
        void loadData();
        setActiveTab('my-bookings');
      } else {
        setMessage('Registration created. Complete payment below to confirm your seat.');
        void loadData();
        setActiveTab('my-bookings');
      }
    } catch (err: any) {
      setMessage(`Booking failed: ${err.message}`);
    } finally {
      setBookingBusy(false);
    }
  };

  // Confirm Paid Booking with Payment Reference
  const handleConfirmPayment = async (bookingId: string) => {
    if (!supabase || !paymentRefInput.trim()) return;
    setBookingBusy(true);
    try {
      const { error } = await supabase.rpc('verify_mentorship_payment', {
        p_booking_id: bookingId,
        p_payment_reference: paymentRefInput.trim(),
      });
      if (error) throw error;
      setMessage('Payment reference submitted and verified! Your booking is now confirmed.');
      setPaymentRefInput('');
      void loadData();
    } catch (err: any) {
      setMessage(`Payment verification failed: ${err.message}`);
    } finally {
      setBookingBusy(false);
    }
  };

  // SECURE SERVER-SIDE GOOGLE MEET URL UNLOCK RPC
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
        setMessage('Google Meet URL is not available yet.');
      }
    } catch (err: any) {
      setMessage(`Access denied: ${err.message}`);
    } finally {
      setUnlockingMeet(null);
    }
  };

  // Submit Feedback & Rating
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
      setMessage(`Feedback submission failed: ${err.message}`);
    }
  };

  const filteredSessions = categoryFilter === 'all'
    ? sessions
    : sessions.filter(s => s.category === categoryFilter);

  // If no published sessions exist, render COMING SOON state as required
  const hasPublishedSessions = sessions.length > 0;

  return (
    <div className="mentorship-hub-wrap section-wrap">
      {/* Hero Header */}
      <div className="mentorship-hero-card">
        <div className="hero-content">
          <span className="eyebrow"><Sparkles size={14} /> GUEST EXPERT MENTORSHIP</span>
          <h1>YOUR JOURNEY, GUIDED.</h1>
          <p className="hero-tagline">Learn. Guide. Grow.</p>
          <p className="hero-desc">
            Connect with verified industry leaders, top university alumni, and senior engineering &amp; medical experts in exclusive live mentorship sessions.
          </p>
        </div>
      </div>

      {message && <div className="inline-message" role="status">{message}</div>}
      {errorMsg && <div className="inline-message inline-message-error" role="alert">{errorMsg}</div>}

      {/* Navigation Tabs */}
      <div className="tab-row" role="tablist">
        <button className={activeTab === 'explore' ? 'tab active' : 'tab'} onClick={() => setActiveTab('explore')}>
          <Calendar size={15} /> Explore Sessions ({sessions.length})
        </button>
        <button className={activeTab === 'my-bookings' ? 'tab active' : 'tab'} onClick={() => setActiveTab('my-bookings')}>
          <CheckCircle size={15} /> My Bookings ({myBookings.length})
        </button>
      </div>

      {/* COMING SOON STATE (If no sessions published) */}
      {!hasPublishedSessions && activeTab === 'explore' && (
        <div className="coming-soon-card">
          <div className="coming-soon-icon">
            <Sparkles size={32} />
          </div>
          <h2>Mentorship Coming Soon</h2>
          <p className="coming-soon-copy">
            Our team is actively onboarding distinguished guest speakers from top tech firms, hospitals, and universities. Published sessions will appear here soon.
          </p>
          <div className="preview-pillars-grid">
            <div className="pillar">
              <UserCheck size={20} />
              <b>Verified Professionals</b>
              <small>Industry leaders from LinkedIn and verified alumni networks.</small>
            </div>
            <div className="pillar">
              <Video size={20} />
              <b>Live Interactive Meet</b>
              <small>Google Meet interactive Q&amp;A and live guidance.</small>
            </div>
            <div className="pillar">
              <ShieldCheck size={20} />
              <b>Secure Server Payment</b>
              <small>Locked meeting links released strictly after server-verified payment.</small>
            </div>
          </div>
        </div>
      )}

      {/* EXPLORE SESSIONS TAB */}
      {hasPublishedSessions && activeTab === 'explore' && (
        <div className="tab-pane">
          {/* Category Filter Bar */}
          <div className="category-filter-bar">
            {['all', 'career', 'tech', 'academic', 'design', 'finance', 'entrepreneurship'].map(cat => (
              <button
                key={cat}
                className={categoryFilter === cat ? 'filter-chip active' : 'filter-chip'}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Sessions Grid */}
          <div className="sessions-grid">
            {filteredSessions.map(session => (
              <article key={session.id} className="session-card">
                <div className="session-cover">
                  {session.cover_image_url ? (
                    <img src={session.cover_image_url} alt={session.title} />
                  ) : (
                    <div className="session-cover-placeholder">
                      <Sparkles size={28} />
                      <span>{session.category.toUpperCase()}</span>
                    </div>
                  )}
                  <span className="price-tag">{formatMentorshipPrice(session.price_paise, session.is_free)}</span>
                </div>

                <div className="session-body">
                  <h3>{session.title}</h3>
                  <p className="session-desc">{session.short_description}</p>

                  <div className="session-meta-row">
                    <span><Calendar size={13} /> {session.session_date} at {session.start_time} IST</span>
                    <span><Clock size={13} /> {session.duration_minutes} mins</span>
                  </div>

                  {session.guest_speaker && (
                    <div
                      className="speaker-preview-box"
                      onClick={() => setSelectedSpeaker(session.guest_speaker!)}
                    >
                      <UserCheck size={16} />
                      <div>
                        <b>{session.guest_speaker.full_name}</b>
                        <small>{session.guest_speaker.designation} at {session.guest_speaker.organization}</small>
                      </div>
                    </div>
                  )}

                  <div className="session-actions">
                    <button
                      className="button button-small"
                      onClick={() => {
                        setBookingSession(session);
                        setStudentName(user?.email?.split('@')[0] || '');
                      }}
                    >
                      Reserve Seat
                    </button>
                    <button className="subtle-button" onClick={() => setSelectedSpeaker(session.guest_speaker!)}>
                      Speaker Bio
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* MY BOOKINGS TAB */}
      {activeTab === 'my-bookings' && (
        <div className="tab-pane">
          <h3>My Session Bookings</h3>
          <div className="activity-list">
            {myBookings.map(b => {
              const isConfirmed = b.booking_status === 'confirmed' && (b.payment_status === 'free' || b.payment_status === 'success');
              const unlockedUrl = unlockedMeetUrls[b.id];

              return (
                <article key={b.id} className="activity-row booking-card">
                  <div className="row-head">
                    <div>
                      <b>{b.session?.title || 'Mentorship Session'}</b>
                      <small>Booked on {b.created_at ? new Date(b.created_at).toLocaleDateString('en-IN') : ''}</small>
                    </div>
                    <span className={`pill ${isConfirmed ? 'pill-success' : ''}`}>
                      {b.booking_status.toUpperCase()}
                    </span>
                  </div>

                  {/* Payment Verification Input for pending paid bookings */}
                  {b.booking_status === 'pending_payment' && (
                    <div className="payment-verify-box">
                      <p>Payment required: {formatMentorshipPrice(b.amount_paise, false)}. Enter your payment transaction reference below:</p>
                      <div className="input-group">
                        <input
                          type="text"
                          placeholder="e.g. UPI / Razorpay Ref #123456"
                          value={paymentRefInput}
                          onChange={e => setPaymentRefInput(e.target.value)}
                        />
                        <button
                          className="button button-small"
                          disabled={bookingBusy || !paymentRefInput.trim()}
                          onClick={() => void handleConfirmPayment(b.id)}
                        >
                          Verify Payment
                        </button>
                      </div>
                    </div>
                  )}

                  {/* SECURE PAYMENT-GATED GOOGLE MEET URL UNLOCK */}
                  <div className="meet-access-box">
                    {isConfirmed ? (
                      <div>
                        <p className="access-granted-copy">
                          <CheckCircle size={15} /> Payment verified by server. Your Google Meet link is unlocked!
                        </p>
                        <button
                          className="button button-small"
                          disabled={unlockingMeet === b.id}
                          onClick={() => void handleUnlockMeetUrl(b.id)}
                        >
                          <Video size={16} /> {unlockingMeet === b.id ? 'Opening Meeting…' : 'Join Google Meet'}
                        </button>
                        {unlockedUrl && (
                          <div className="unlocked-url-code">
                            <code>{unlockedUrl}</code>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="meet-locked-badge">
                        <Lock size={14} /> <span>Google Meet URL is locked until server verifies payment.</span>
                      </div>
                    )}
                  </div>

                  {/* Feedback & Certificate Actions for Completed / Attended Sessions */}
                  {isConfirmed && (
                    <div className="booking-post-actions">
                      <button className="subtle-button" onClick={() => setFeedbackSessionId(b.session_id)}>
                        <MessageSquare size={13} /> Rate Session
                      </button>
                      {b.attended && (
                        <span className="cert-pill">
                          <Award size={13} /> Certificate Issued
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
            {myBookings.length === 0 && <p className="empty-text">You have not registered for any mentorship sessions yet.</p>}
          </div>
        </div>
      )}

      {/* SPEAKER PROFILE MODAL */}
      {selectedSpeaker && (
        <div className="modal-backdrop">
          <div className="modal-card speaker-modal">
            <div className="speaker-modal-head">
              <h3>{selectedSpeaker.full_name}</h3>
              <p>{selectedSpeaker.designation} at <b>{selectedSpeaker.organization}</b></p>
            </div>
            <p className="speaker-bio">{selectedSpeaker.biography}</p>
            <div className="speaker-details-grid">
              {selectedSpeaker.education && <div><small>Education</small><b>{selectedSpeaker.education} ({selectedSpeaker.university})</b></div>}
              <div><small>Experience</small><b>{selectedSpeaker.years_of_experience}+ Years</b></div>
            </div>
            <div className="social-links-row">
              {selectedSpeaker.linkedin_url && (
                <a href={selectedSpeaker.linkedin_url} target="_blank" rel="noopener noreferrer" className="button button-small">
                  <Linkedin size={15} /> LinkedIn Profile
                </a>
              )}
            </div>
            <button className="subtle-button modal-close-btn" onClick={() => setSelectedSpeaker(null)}>Close</button>
          </div>
        </div>
      )}

      {/* REGISTRATION & POLICY MODAL */}
      {bookingSession && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3>Register for {bookingSession.title}</h3>
            <p>{formatMentorshipPrice(bookingSession.price_paise, bookingSession.is_free)} · {bookingSession.session_date} at {bookingSession.start_time} IST</p>

            <form onSubmit={handleRegister} className="form-grid">
              <label>Your Name *
                <input type="text" required value={studentName} onChange={e => setStudentName(e.target.value)} />
              </label>
              <label>Email Address *
                <input type="email" required value={studentEmail} onChange={e => setStudentEmail(e.target.value)} />
              </label>
              <label>Phone Number (optional)
                <input type="tel" value={studentPhone} onChange={e => setStudentPhone(e.target.value)} />
              </label>

              <div className="policy-checkbox-box">
                <input
                  type="checkbox"
                  id="accept-policy"
                  checked={policyAccepted}
                  onChange={e => setPolicyAccepted(e.target.checked)}
                />
                <label htmlFor="accept-policy">
                  I accept the <b>ECHO SCRIBE Common Session Policy v1</b> (covers registration, cancellation, server payment verification, and code of conduct).
                </label>
              </div>

              <div className="modal-actions">
                <button type="button" className="subtle-button" onClick={() => setBookingSession(null)}>Cancel</button>
                <button type="submit" className="button" disabled={bookingBusy || !policyAccepted}>
                  {bookingSession.is_free ? 'Confirm Free Booking' : 'Proceed to Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FEEDBACK MODAL */}
      {feedbackSessionId && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3>Rate &amp; Review Session</h3>
            <form onSubmit={handleSubmitFeedback} className="form-grid">
              <label>Rating (1 to 5 Stars)
                <select value={rating} onChange={e => setRating(Number(e.target.value))}>
                  <option value={5}>⭐⭐⭐⭐⭐ 5 - Excellent</option>
                  <option value={4}>⭐⭐⭐⭐ 4 - Very Good</option>
                  <option value={3}>⭐⭐⭐ 3 - Good</option>
                  <option value={2}>⭐⭐ 2 - Average</option>
                  <option value={1}>⭐ 1 - Needs Improvement</option>
                </select>
              </label>
              <label>Your Feedback / Takeaways
                <textarea value={feedbackComment} onChange={e => setFeedbackComment(e.target.value)} rows={3} placeholder="Share what you learned..." />
              </label>
              <div className="modal-actions">
                <button type="button" className="subtle-button" onClick={() => setFeedbackSessionId(null)}>Cancel</button>
                <button type="submit" className="button">Submit Feedback</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
