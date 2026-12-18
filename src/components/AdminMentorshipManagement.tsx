import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle,
  Download,
  ExternalLink,
  Linkedin,
  Lock,
  Plus,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  exportMentorshipParticipantsCsv,
  formatMentorshipPrice,
  isMissingMentorshipSchemaError,
  validateGuestSpeakerInput,
  validateSessionInput,
  type GuestSpeaker,
  type MentorshipAnalytics,
  type MentorshipBooking,
  type MentorshipSession,
} from '../lib/mentorshipCore';

export function AdminMentorshipManagement({ onMessage }: { onMessage: (msg: string) => void }) {
  const [tab, setTab] = useState<'sessions' | 'speakers' | 'bookings' | 'analytics'>('sessions');
  const [speakers, setSpeakers] = useState<GuestSpeaker[]>([]);
  const [sessions, setSessions] = useState<MentorshipSession[]>([]);
  const [bookings, setBookings] = useState<MentorshipBooking[]>([]);
  const [analytics, setAnalytics] = useState<MentorshipAnalytics | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [schemaUnprovisioned, setSchemaUnprovisioned] = useState(false);

  // Speaker Modal / Form State
  const [showSpeakerForm, setShowSpeakerForm] = useState(false);
  const [editingSpeaker, setEditingSpeaker] = useState<GuestSpeaker | null>(null);
  const [speakerForm, setSpeakerForm] = useState<Partial<GuestSpeaker>>({
    full_name: '',
    designation: '',
    organization: '',
    education: '',
    university: '',
    years_of_experience: 3,
    expertise_areas: [],
    biography: '',
    linkedin_url: '',
    instagram_url: '',
    website_url: '',
    consent_recorded: true,
    consent_notes: 'Consent provided via direct email communication.',
    guest_fee_paise: 0,
    admin_notes: '',
  });

  // Session Modal / Form State
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [editingSession, setEditingSession] = useState<MentorshipSession | null>(null);
  const [sessionForm, setSessionForm] = useState<Partial<MentorshipSession>>({
    title: '',
    slug: '',
    cover_image_url: '',
    short_description: '',
    full_description: '',
    category: 'career',
    target_audience: 'Students and early-career professionals',
    language: 'English',
    difficulty_level: 'All Levels',
    learning_outcomes: [],
    prerequisites: [],
    guest_speaker_id: '',
    session_date: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
    start_time: '18:00',
    duration_minutes: 60,
    time_zone: 'Asia/Kolkata',
    max_seats: 50,
    registration_deadline: new Date(Date.now() + 86400000 * 2).toISOString(),
    is_free: true,
    price_paise: 0,
    status: 'draft',
    meeting_platform: 'Google Meet',
    google_meet_url: '',
    external_provider: '',
    external_booking_url: '',
    external_booking_approved: false,
  });

  const loadAllData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setLoadError('');

    try {
      const [spRes, ssRes, bkRes, anRes] = await Promise.all([
        supabase.from('guest_speakers').select('*').order('created_at', { ascending: false }),
        supabase.from('mentorship_sessions').select('*, guest_speaker:guest_speakers(*)').order('created_at', { ascending: false }),
        supabase.from('mentorship_bookings').select('*, session:mentorship_sessions(*)').order('created_at', { ascending: false }),
        supabase.rpc('admin_mentorship_analytics'),
      ]);

      const firstErr = spRes.error || ssRes.error || bkRes.error;
      if (firstErr) {
        if (isMissingMentorshipSchemaError(firstErr)) {
          setSchemaUnprovisioned(true);
          setSpeakers([]);
          setSessions([]);
          setBookings([]);
          setAnalytics(null);
          return;
        }
        throw firstErr;
      }

      setSchemaUnprovisioned(false);
      setSpeakers(spRes.data ?? []);
      setSessions(ssRes.data ?? []);
      setBookings(bkRes.data ?? []);
      if (anRes.data) setAnalytics(anRes.data);
    } catch (err: any) {
      setLoadError(`Mentorship data could not be loaded: ${err.message || 'Database connection error'}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Handle Speaker Save
  const handleSaveSpeaker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const validation = validateGuestSpeakerInput(speakerForm);
    if (!validation.valid) {
      onMessage(validation.error || 'Check speaker fields.');
      return;
    }

    setLoading(true);
    try {
      if (editingSpeaker?.id) {
        const { error } = await supabase.from('guest_speakers').update({
          ...speakerForm,
          updated_at: new Date().toISOString(),
        }).eq('id', editingSpeaker.id);
        if (error) throw error;
        onMessage('Guest Speaker profile updated successfully.');
      } else {
        const { error } = await supabase.from('guest_speakers').insert({
          ...speakerForm,
          verification_status: 'verified',
        });
        if (error) throw error;
        onMessage('Guest Speaker added and verified.');
      }
      setShowSpeakerForm(false);
      setEditingSpeaker(null);
      void loadAllData();
    } catch (err: any) {
      onMessage(`Speaker save failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Handle Session Save
  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const validation = validateSessionInput(sessionForm);
    if (!validation.valid) {
      onMessage(validation.error || 'Check session fields.');
      return;
    }

    setLoading(true);
    try {
      const slug = sessionForm.slug || sessionForm.title!.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const payload = {
        ...sessionForm,
        slug,
        updated_at: new Date().toISOString(),
      };

      if (editingSession?.id) {
        const { error } = await supabase.from('mentorship_sessions').update(payload).eq('id', editingSession.id);
        if (error) throw error;
        onMessage('Mentorship session updated.');
      } else {
        const { error } = await supabase.from('mentorship_sessions').insert(payload);
        if (error) throw error;
        onMessage('Mentorship session created as draft.');
      }
      setShowSessionForm(false);
      setEditingSession(null);
      void loadAllData();
    } catch (err: any) {
      onMessage(`Session save failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Toggle Session Status (Publish, Cancel, Complete)
  const handleUpdateSessionStatus = async (session: MentorshipSession, newStatus: MentorshipSession['status']) => {
    if (!supabase) return;
    setLoading(true);
    try {
      let meetUrl = session.google_meet_url;
      let meetStatus = session.google_meet_status || 'unconfigured';
      let calEventId = session.google_calendar_event_id;

      if (newStatus === 'published' && ['Google Meet', 'Zoom'].includes(session.meeting_platform || 'Google Meet')) {
        let parsedMeetUrl: URL | null = null;
        try { parsedMeetUrl = new URL(meetUrl || ''); } catch { /* Require an admin-provided real link. */ }
        const validHost = parsedMeetUrl?.protocol === 'https:' && (
          (session.meeting_platform === 'Zoom' && (parsedMeetUrl.hostname === 'zoom.us' || parsedMeetUrl.hostname.endsWith('.zoom.us')))
          || (session.meeting_platform !== 'Zoom' && parsedMeetUrl.hostname === 'meet.google.com')
        );
        if (!validHost) {
          onMessage(session.meeting_platform === 'Zoom'
            ? 'Add a valid Zoom meeting URL before publishing this session.'
            : 'Add a valid Google Meet URL before publishing this session.');
          return;
        }
        meetStatus = 'active';
      } else if (newStatus === 'cancelled') {
        meetStatus = 'cancelled';
      }

      const { error } = await supabase.from('mentorship_sessions').update({
        status: newStatus,
        google_meet_url: meetUrl,
        google_meet_status: meetStatus,
        google_calendar_event_id: calEventId,
        updated_at: new Date().toISOString(),
      }).eq('id', session.id);

      if (error) throw error;
      onMessage(`Session status updated to ${newStatus}.`);
      void loadAllData();
    } catch (err: any) {
      onMessage(`Status update failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Verify Booking Payment Manually
  const handleVerifyBookingPayment = async (booking: MentorshipBooking) => {
    if (!supabase) return;
    const ref = booking.payment_reference?.trim();
    if (!ref) {
      onMessage('Payment cannot be verified until the student submits a payment reference and the payment is checked.');
      return;
    }
    try {
      const { error } = await supabase.rpc('verify_mentorship_payment', {
        p_booking_id: booking.id,
        p_payment_reference: ref,
      });
      if (error) throw error;
      onMessage('Booking payment verified and marked Confirmed.');
      void loadAllData();
    } catch (err: any) {
      onMessage(`Payment verification failed: ${err.message}`);
    }
  };

  // Mark Attendance
  const handleToggleAttendance = async (booking: MentorshipBooking) => {
    if (!supabase) return;
    try {
      const { error } = await supabase.from('mentorship_bookings').update({
        attended: !booking.attended,
        updated_at: new Date().toISOString(),
      }).eq('id', booking.id);
      if (error) throw error;
      onMessage(`Attendance updated for ${booking.student_name}.`);
      void loadAllData();
    } catch (err: any) {
      onMessage(`Attendance update failed: ${err.message}`);
    }
  };

  const filteredBookings = selectedSessionId
    ? bookings.filter(b => b.session_id === selectedSessionId)
    : bookings;

  return (
    <div className="admin-mentorship-wrap dashboard-list">
      <div className="list-heading">
        <div>
          <span className="eyebrow">ADMIN / GUEST MENTORSHIP &amp; SESSIONS</span>
          <h2>Guest Expert Mentorship Management</h2>
        </div>
        <button className="subtle-button" onClick={() => void loadAllData()} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {schemaUnprovisioned && (
        <div className="inline-message" role="status">
          Guest Mentorship tables are currently inactive on this Supabase instance (students see &ldquo;Mentorship Coming Soon&rdquo;). Run <code>20261213120000_guest_mentorship_system.sql</code> and <code>20261219010000_mentorship_and_profile_hardening.sql</code> in SQL Editor when enabling live sessions.
        </div>
      )}
      {loadError && <div className="inline-message inline-message-error" role="alert">{loadError}</div>}

      {/* Analytics Counter Grid */}
      {analytics && (
        <div className="metric-grid admin-overview">
          <div className="metric">
            <small>Total Guest Speakers</small>
            <b>{analytics.total_guests}</b>
          </div>
          <div className="metric">
            <small>Published Sessions</small>
            <b>{analytics.published_sessions} / {analytics.total_sessions}</b>
          </div>
          <div className="metric">
            <small>Confirmed Paid Bookings</small>
            <b>{analytics.confirmed_bookings}</b>
          </div>
          <div className="metric">
            <small>Verified Revenue</small>
            <b>{formatMentorshipPrice(analytics.total_revenue_paise, false)}</b>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="tab-row" role="tablist">
        <button className={tab === 'sessions' ? 'tab active' : 'tab'} onClick={() => setTab('sessions')}>
          <Calendar size={15} /> Sessions ({sessions.length})
        </button>
        <button className={tab === 'speakers' ? 'tab active' : 'tab'} onClick={() => setTab('speakers')}>
          <Users size={15} /> Guest Speakers ({speakers.length})
        </button>
        <button className={tab === 'bookings' ? 'tab active' : 'tab'} onClick={() => setTab('bookings')}>
          <UserCheck size={15} /> Bookings ({bookings.length})
        </button>
      </div>

      {/* SESSIONS TAB */}
      {tab === 'sessions' && (
        <div className="tab-pane">
          <div className="pane-header">
            <h3>Mentorship Sessions</h3>
            <button
              className="button button-small"
              onClick={() => {
                setEditingSession(null);
                setSessionForm({
                  title: '',
                  slug: '',
                  cover_image_url: '',
                  short_description: '',
                  full_description: '',
                  category: 'career',
                  target_audience: 'Students and early-career professionals',
                  language: 'English',
                  difficulty_level: 'All Levels',
                  learning_outcomes: [],
                  prerequisites: [],
                  guest_speaker_id: speakers[0]?.id || '',
                  session_date: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
                  start_time: '18:00',
                  duration_minutes: 60,
                  time_zone: 'Asia/Kolkata',
                  max_seats: 50,
                  registration_deadline: new Date(Date.now() + 86400000 * 2).toISOString(),
                  is_free: true,
                  price_paise: 0,
                  status: 'draft',
                });
                setShowSessionForm(true);
              }}
            >
              <Plus size={16} /> Add Session
            </button>
          </div>

          {/* Sessions List */}
          <div className="activity-list">
            {sessions.map(s => (
              <article key={s.id} className="activity-row session-admin-card">
                <div className="row-head">
                  <div>
                    <b>{s.title}</b>
                    <small>
                      {s.session_date} at {s.start_time} ({s.duration_minutes} mins) · {s.category.toUpperCase()} · {formatMentorshipPrice(s.price_paise, s.is_free)}
                    </small>
                  </div>
                  <span className={`pill ${s.status === 'published' ? 'pill-success' : ''}`}>
                    {s.status.toUpperCase()}
                  </span>
                </div>

                <p>{s.short_description}</p>
                {s.guest_speaker && (
                  <div className="speaker-mini-tag">
                    <UserCheck size={14} /> <span>{s.guest_speaker.full_name} ({s.guest_speaker.designation}, {s.guest_speaker.organization})</span>
                  </div>
                )}

                {s.google_meet_url && (
                  <div className="google-meet-info">
                    <Video size={14} /> <code>{s.google_meet_url}</code> <span className="pill">{s.google_meet_status}</span>
                  </div>
                )}

                <div className="admin-actions-row">
                  {s.status === 'draft' && (
                    <button className="button button-small" onClick={() => void handleUpdateSessionStatus(s, 'published')}>
                      Publish &amp; Generate Meet
                    </button>
                  )}
                  {s.status === 'published' && (
                    <button className="subtle-button" onClick={() => void handleUpdateSessionStatus(s, 'cancelled')}>
                      Cancel Session
                    </button>
                  )}
                  <button
                    className="subtle-button"
                    onClick={() => {
                      setEditingSession(s);
                      setSessionForm(s);
                      setShowSessionForm(true);
                    }}
                  >
                    Edit Details
                  </button>
                  <button
                    className="subtle-button"
                    onClick={() => {
                      setSelectedSessionId(s.id);
                      setTab('bookings');
                    }}
                  >
                    View Bookings
                  </button>
                </div>
              </article>
            ))}
            {sessions.length === 0 && <p className="empty-text">No mentorship sessions created yet.</p>}
          </div>
        </div>
      )}

      {/* GUEST SPEAKERS TAB */}
      {tab === 'speakers' && (
        <div className="tab-pane">
          <div className="pane-header">
            <h3>Guest Speakers Directory</h3>
            <button
              className="button button-small"
              onClick={() => {
                setEditingSpeaker(null);
                setSpeakerForm({
                  full_name: '',
                  designation: '',
                  organization: '',
                  education: '',
                  university: '',
                  years_of_experience: 3,
                  expertise_areas: [],
                  biography: '',
                  linkedin_url: '',
                  instagram_url: '',
                  website_url: '',
                  consent_recorded: true,
                  consent_notes: 'Consent provided via direct email communication.',
                  guest_fee_paise: 0,
                  admin_notes: '',
                });
                setShowSpeakerForm(true);
              }}
            >
              <UserPlus size={16} /> Add Guest Speaker
            </button>
          </div>

          <div className="activity-list">
            {speakers.map(sp => (
              <article key={sp.id} className="activity-row speaker-admin-card">
                <div className="row-head">
                  <div>
                    <b>{sp.full_name}</b>
                    <small>{sp.designation} at {sp.organization} · {sp.years_of_experience} yrs exp</small>
                  </div>
                  <span className="pill">{sp.verification_status.toUpperCase()}</span>
                </div>
                <p>{sp.biography}</p>
                <div className="speaker-links-row">
                  {sp.linkedin_url && (
                    <a href={sp.linkedin_url} target="_blank" rel="noopener noreferrer" className="link-tag">
                      <Linkedin size={13} /> LinkedIn
                    </a>
                  )}
                  {sp.website_url && (
                    <a href={sp.website_url} target="_blank" rel="noopener noreferrer" className="link-tag">
                      <ExternalLink size={13} /> Website
                    </a>
                  )}
                  <span className="consent-badge">
                    <CheckCircle size={13} /> Consent Recorded
                  </span>
                </div>
                {sp.admin_notes && (
                  <div className="admin-notes-box">
                    <Lock size={12} /> <b>Admin Note:</b> {sp.admin_notes}
                  </div>
                )}
                <div className="admin-actions-row">
                  <button
                    className="subtle-button"
                    onClick={() => {
                      setEditingSpeaker(sp);
                      setSpeakerForm(sp);
                      setShowSpeakerForm(true);
                    }}
                  >
                    Edit Speaker Profile
                  </button>
                </div>
              </article>
            ))}
            {speakers.length === 0 && <p className="empty-text">No guest speakers added yet.</p>}
          </div>
        </div>
      )}

      {/* BOOKINGS TAB */}
      {tab === 'bookings' && (
        <div className="tab-pane">
          <div className="pane-header">
            <h3>Session Registrations &amp; Attendees</h3>
            {selectedSessionId && (
              <button
                className="button button-small"
                onClick={() => {
                  const s = sessions.find(x => x.id === selectedSessionId);
                  exportMentorshipParticipantsCsv(filteredBookings, s?.title || 'Session');
                }}
              >
                <Download size={15} /> Export Participants CSV
              </button>
            )}
          </div>

          <div className="filter-row">
            <select value={selectedSessionId} onChange={e => setSelectedSessionId(e.target.value)}>
              <option value="">All Sessions ({bookings.length} total bookings)</option>
              {sessions.map(s => (
                <option key={s.id} value={s.id}>
                  {s.title} ({bookings.filter(b => b.session_id === s.id).length} bookings)
                </option>
              ))}
            </select>
          </div>

          <div className="activity-list">
            {filteredBookings.map(b => (
              <article key={b.id} className="activity-row booking-admin-card">
                <div className="row-head">
                  <div>
                    <b>{b.student_name}</b> ({b.student_email})
                    <small>
                      {b.session?.title || 'Session'} · {formatMentorshipPrice(b.amount_paise, b.payment_status === 'free')}
                    </small>
                  </div>
                  <span className={`pill ${b.booking_status === 'confirmed' ? 'pill-success' : ''}`}>
                    {b.booking_status.toUpperCase()}
                  </span>
                </div>
                {b.payment_reference && <small>Payment Ref: {b.payment_reference}</small>}
                <div className="admin-actions-row">
                  {b.booking_status !== 'confirmed' && (
                    <button className="button button-small" onClick={() => void handleVerifyBookingPayment(b)}>
                      Verify Payment &amp; Confirm Seat
                    </button>
                  )}
                  <button className="subtle-button" onClick={() => void handleToggleAttendance(b)}>
                    {b.attended ? 'Mark Unattended' : 'Mark Attended'}
                  </button>
                </div>
              </article>
            ))}
            {filteredBookings.length === 0 && <p className="empty-text">No bookings found for the selected session.</p>}
          </div>
        </div>
      )}

      {/* SPEAKER FORM MODAL */}
      {showSpeakerForm && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3>{editingSpeaker ? 'Edit Guest Speaker' : 'Add Guest Speaker'}</h3>
            <form onSubmit={handleSaveSpeaker} className="form-grid">
              <label>Full Name *
                <input type="text" required value={speakerForm.full_name || ''} onChange={e => setSpeakerForm(f => ({ ...f, full_name: e.target.value }))} />
              </label>
              <label>Designation *
                <input type="text" required value={speakerForm.designation || ''} onChange={e => setSpeakerForm(f => ({ ...f, designation: e.target.value }))} />
              </label>
              <label>Current Organization *
                <input type="text" required value={speakerForm.organization || ''} onChange={e => setSpeakerForm(f => ({ ...f, organization: e.target.value }))} />
              </label>
              <label>LinkedIn Profile URL *
                <input type="url" required value={speakerForm.linkedin_url || ''} onChange={e => setSpeakerForm(f => ({ ...f, linkedin_url: e.target.value }))} placeholder="https://linkedin.com/in/..." />
              </label>
              <label>Biography *
                <textarea required value={speakerForm.biography || ''} onChange={e => setSpeakerForm(f => ({ ...f, biography: e.target.value }))} rows={4} />
              </label>
              <label>Private Admin Notes
                <input type="text" value={speakerForm.admin_notes || ''} onChange={e => setSpeakerForm(f => ({ ...f, admin_notes: e.target.value }))} placeholder="Fee details, contact terms..." />
              </label>
              <div className="modal-actions">
                <button type="button" className="subtle-button" onClick={() => setShowSpeakerForm(false)}>Cancel</button>
                <button type="submit" className="button" disabled={loading}>Save Guest Speaker</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SESSION FORM MODAL */}
      {showSessionForm && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3>{editingSession ? 'Edit Mentorship Session' : 'Create Mentorship Session'}</h3>
            <form onSubmit={handleSaveSession} className="form-grid">
              <label>Session Title *
                <input type="text" required value={sessionForm.title || ''} onChange={e => setSessionForm(f => ({ ...f, title: e.target.value }))} />
              </label>
              <label>Guest Speaker *
                <select required value={sessionForm.guest_speaker_id || ''} onChange={e => setSessionForm(f => ({ ...f, guest_speaker_id: e.target.value }))}>
                  <option value="">Select Speaker</option>
                  {speakers.map(sp => (
                    <option key={sp.id} value={sp.id}>{sp.full_name} ({sp.designation})</option>
                  ))}
                </select>
              </label>
              <label>Short Description *
                <input type="text" required value={sessionForm.short_description || ''} onChange={e => setSessionForm(f => ({ ...f, short_description: e.target.value }))} />
              </label>
              <label>Full Description *
                <textarea required value={sessionForm.full_description || ''} onChange={e => setSessionForm(f => ({ ...f, full_description: e.target.value }))} rows={4} />
              </label>
              <label>Session Date *
                <input type="date" required value={sessionForm.session_date || ''} onChange={e => setSessionForm(f => ({ ...f, session_date: e.target.value }))} />
              </label>
              <label>Start Time (Asia/Kolkata) *
                <input type="time" required value={sessionForm.start_time || ''} onChange={e => setSessionForm(f => ({ ...f, start_time: e.target.value }))} />
              </label>
              <label>Duration (Minutes) *
                <input type="number" min="15" max="480" required value={sessionForm.duration_minutes || 60} onChange={e => setSessionForm(f => ({ ...f, duration_minutes: Number(e.target.value) || 60 }))} />
              </label>
              <label>Meeting Platform
                <select value={sessionForm.meeting_platform || 'Google Meet'} onChange={e => setSessionForm(f => ({ ...f, meeting_platform: e.target.value }))}>
                  <option value="Google Meet">Google Meet (Native Server-Gated)</option>
                  <option value="Zoom">Zoom</option>
                  <option value="Campus Seminar Hall">Campus Seminar Hall</option>
                  <option value="SuperProfile">SuperProfile (Optional External)</option>
                </select>
              </label>
              {['Google Meet', 'Zoom'].includes(sessionForm.meeting_platform || 'Google Meet') && (
                <label>Private Meeting URL (Required Before Publishing)
                  <input
                    type="url"
                    value={sessionForm.google_meet_url || ''}
                    onChange={e => setSessionForm(f => ({ ...f, google_meet_url: e.target.value.trim() }))}
                    placeholder={sessionForm.meeting_platform === 'Zoom' ? 'https://zoom.us/j/…' : 'https://meet.google.com/…'}
                  />
                </label>
              )}
              <label>Cover Image URL (Recommended 1280×720)
                <input type="url" value={sessionForm.cover_image_url || ''} onChange={e => setSessionForm(f => ({ ...f, cover_image_url: e.target.value }))} placeholder="https://.../cover-1280x720.jpg" />
              </label>
              <label>Optional SuperProfile Booking URL (Disabled until approved)
                <input type="url" value={sessionForm.external_booking_url || ''} onChange={e => setSessionForm(f => ({ ...f, external_booking_url: e.target.value, external_provider: e.target.value.trim() ? 'superprofile' : '' }))} placeholder="https://superprofile.bio/..." />
              </label>
              <label className="profile-check">
                <input
                  type="checkbox"
                  checked={Boolean(sessionForm.external_booking_approved)}
                  onChange={e => setSessionForm(f => ({ ...f, external_booking_approved: e.target.checked }))}
                />
                <span>Approve &amp; publish external SuperProfile booking link</span>
              </label>
              <label>Pricing Type
                <select value={sessionForm.is_free ? 'free' : 'paid'} onChange={e => setSessionForm(f => ({ ...f, is_free: e.target.value === 'free', price_paise: e.target.value === 'free' ? 0 : f.price_paise || 19900 }))}>
                  <option value="free">Free Session</option>
                  <option value="paid">Fixed Price (INR)</option>
                </select>
              </label>
              {!sessionForm.is_free && (
                <label>Price in Rupees (₹) *
                  <input type="number" min="1" value={(sessionForm.price_paise || 0) / 100} onChange={e => setSessionForm(f => ({ ...f, price_paise: Math.round(Number(e.target.value) * 100) }))} />
                </label>
              )}
              <div className="modal-actions">
                <button type="button" className="subtle-button" onClick={() => setShowSessionForm(false)}>Cancel</button>
                <button type="submit" className="button" disabled={loading}>Save Session</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
