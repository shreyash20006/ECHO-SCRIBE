import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Clock, Video } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatMentorshipPrice, type GuestSpeaker, type MentorshipSession } from '../lib/mentorshipCore';
import type { MentorshipMetrics } from '../lib/mentorshipPresence';
import { useHideOnScroll } from '../lib/useHideOnScroll';
import './mentorship-coming-soon.css';

const FILTER_CHIPS = [
  'All',
  'GATE',
  'GPAT',
  'NEET',
  'CAT',
  'Higher Studies',
  'Research & Academia',
  'Career Guidance',
  'Medical & Pharmacy Careers',
];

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
  ['Checkout', 'Continue to Cashfree Checkout in My Bookings to pay & unlock your meeting link.'],
] as const;

function CounterNumber({ value, highlightOnIncrease = false }: { value: number; highlightOnIncrease?: boolean }) {
  const previousValue = useRef(value);
  const [roll, setRoll] = useState<{ from: number; to: number } | null>(null);
  const [highlight, setHighlight] = useState(false);

  useEffect(() => {
    const prior = previousValue.current;
    if (prior === value) return;
    previousValue.current = value;
    setRoll({ from: prior, to: value });
    setHighlight(highlightOnIncrease && value > prior);
    const timer = window.setTimeout(() => {
      setRoll(null);
      setHighlight(false);
    }, 360);
    return () => window.clearTimeout(timer);
  }, [value, highlightOnIncrease]);

  const formatted = (count: number) => new Intl.NumberFormat('en-IN').format(count);
  return (
    <span className={`echo-connect-number${highlight ? ' is-increasing' : ''}`} aria-hidden="true">
      {roll ? <>
        <span className="echo-connect-number-old">{formatted(roll.from)}</span>
        <span className="echo-connect-number-new">{formatted(roll.to)}</span>
      </> : <span>{formatted(value)}</span>}
    </span>
  );
}

function createId(): string | null {
  try {
    return globalThis.crypto?.randomUUID?.() || null;
  } catch {
    return null;
  }
}

function getInitials(name?: string) {
  if (!name) return 'ES';
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(p => p[0])
    .join('')
    .toUpperCase() || 'ES';
}

export function MentorshipComingSoonPage() {
  const [metrics, setMetrics] = useState<MentorshipMetrics>({ liveNow: null, totalVisits: null });
  const [sessions, setSessions] = useState<MentorshipSession[]>([]);
  const [search, setSearch] = useState('');
  const [activeChip, setActiveChip] = useState('All');
  const [step, setStep] = useState(0);
  const [selectedType, setSelectedType] = useState('Group');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [questions, setQuestions] = useState('');
  const [visitId] = useState(createId);
  const [tabId] = useState(createId);
  const badgeRef = useRef<HTMLDivElement>(null);
  const livePreviousRef = useRef<number | null>(null);
  const [joinedPulse, setJoinedPulse] = useState(false);
  const [badgeVisible, setBadgeVisible] = useState(false);
  const hasMetrics = metrics.liveNow !== null || metrics.totalVisits !== null;
  const headerHidden = useHideOnScroll('/mentorship');

  useEffect(() => {
    let active = true;
    if (!supabase) return;
    void Promise.all([
      supabase
        .from('public_mentorship_sessions')
        .select('*')
        .in('status', ['published', 'rescheduled'])
        .order('session_date', { ascending: true }),
      supabase.from('public_guest_speakers').select('*'),
    ]).then(([sRes, spRes]) => {
      if (!active || sRes.error) return;
      const speakersById = new Map<string, GuestSpeaker>();
      for (const sp of (spRes.data ?? []) as GuestSpeaker[]) {
        speakersById.set(sp.id, sp);
      }
      const hydrated = ((sRes.data ?? []) as MentorshipSession[]).map(s => ({
        ...s,
        guest_speaker: s.guest_speaker_id ? speakersById.get(s.guest_speaker_id) : undefined,
      }));
      setSessions(hydrated);
      if (hydrated[0]?.id) setSelectedSessionId(hydrated[0].id);
    }).catch(() => {
      // Keep clean empty state if unavailable.
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    let stopPresence: (() => void) | undefined;
    if (!visitId || !tabId) return;

    void import('../lib/mentorshipPresence').then(({ startMentorshipPresence }) => {
      const stop = startMentorshipPresence(next => {
        if (mounted) {
          setMetrics(current => current.liveNow === next.liveNow && current.totalVisits === next.totalVisits
            ? current
            : next);
        }
      }, visitId, tabId);
      if (mounted) stopPresence = stop;
      else stop();
    }).catch(() => {
      if (mounted) setMetrics({ liveNow: null, totalVisits: null });
    });

    return () => {
      mounted = false;
      stopPresence?.();
    };
  }, [visitId, tabId]);

  useEffect(() => {
    if (metrics.liveNow === null) {
      livePreviousRef.current = null;
      return;
    }
    const previous = livePreviousRef.current;
    livePreviousRef.current = metrics.liveNow;
    if (previous === null || metrics.liveNow <= previous) return;
    setJoinedPulse(true);
    const timer = window.setTimeout(() => setJoinedPulse(false), 520);
    return () => window.clearTimeout(timer);
  }, [metrics.liveNow]);

  useEffect(() => {
    const badge = badgeRef.current;
    if (!badge || !hasMetrics) return;
    if (!('IntersectionObserver' in window)) {
      setBadgeVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setBadgeVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.15 });
    observer.observe(badge);
    return () => observer.disconnect();
  }, [hasMetrics]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter(s => {
      const haystack = `${s.title} ${s.short_description} ${s.category} ${s.guest_speaker?.full_name || ''} ${s.guest_speaker?.organization || ''} ${s.guest_speaker?.designation || ''}`.toLowerCase();
      if (q && !haystack.includes(q)) return false;
      if (activeChip === 'All') return true;
      const chipKey = activeChip.toLowerCase();
      if (chipKey.includes('career')) return s.category === 'career' || haystack.includes('career') || haystack.includes('placement');
      if (chipKey.includes('research')) return haystack.includes('research') || s.category === 'academic';
      if (chipKey.includes('medical') || chipKey.includes('gpat')) return haystack.includes('pharmacy') || haystack.includes('medical') || haystack.includes('gpat');
      return haystack.includes(chipKey);
    });
  }, [sessions, search, activeChip]);

  const featuredSession = sessions.find(s => s.id === selectedSessionId) || sessions[0] || null;
  const heroSpeaker = featuredSession?.guest_speaker;

  return (
    <div className="echo-connect">
      <header className="echo-connect-header" data-header-hidden={headerHidden ? 'true' : 'false'}>
        <nav className="echo-connect-wrap echo-connect-nav" aria-label="Mentorship navigation">
          <Link to="/" className="echo-connect-brand-link" aria-label="ECHO SCRIBE Home">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="echo-connect-logo-mark" />
            <span className="echo-connect-logo">ECHO <b>SCRIBE</b></span>
          </Link>
          <div className="echo-connect-nav-links">
            <a href="#mentors">Explore Mentors</a>
            <a href="#become">Become a Mentor</a>
            <a href="#book">Book a Session</a>
          </div>
        </nav>
      </header>

      <main id="top" className="echo-connect-wrap">
        {/* HERO */}
        <section className="mc-two echo-connect-hero">
          <div>
            <p className="mc-eye mc-in">ECHO SCRIBE / MENTORSHIP</p>
            <h1>
              <span className="mc-in" style={{ animationDelay: '0.1s' }}>Learn From Those</span>
              <span className="mc-in" style={{ animationDelay: '0.22s' }}>Who&rsquo;ve <em>Been There.</em></span>
            </h1>
            <p className="mc-sub mc-in" style={{ animationDelay: '0.34s' }}>
              Connect with experienced achievers, researchers and professionals who can help you navigate your academic and career journey.
            </p>
            <div className="mc-in" style={{ animationDelay: '0.46s' }}>
              <a className="mc-btn p" href="#mentors">Explore Mentors &rarr;</a>
              <a className="mc-btn" href="#become">Become a Mentor &rarr;</a>
            </div>
            {hasMetrics && (
              <div ref={badgeRef} className={`echo-connect-live${badgeVisible ? ' is-visible' : ''}`} role="status" aria-live="polite" aria-atomic="true">
                <span className="sr-only">
                  {metrics.liveNow !== null ? `${metrics.liveNow} live now` : ''}
                  {metrics.liveNow !== null && metrics.totalVisits !== null ? '. ' : ''}
                  {metrics.totalVisits !== null ? `${metrics.totalVisits} total visits` : ''}
                </span>
                {metrics.liveNow !== null && (
                  <span className="echo-connect-metric echo-connect-metric-live">
                    <span className={`echo-connect-live-dot${joinedPulse ? ' is-joining' : ''}`} aria-hidden="true" />
                    <CounterNumber value={metrics.liveNow} />
                    <span className="echo-connect-metric-label">LIVE NOW</span>
                  </span>
                )}
                {metrics.liveNow !== null && metrics.totalVisits !== null && <span className="echo-connect-counter-divider" aria-hidden="true">·</span>}
                {metrics.totalVisits !== null && (
                  <span className="echo-connect-metric echo-connect-metric-total">
                    <CounterNumber value={metrics.totalVisits} highlightOnIncrease />
                    <span className="echo-connect-metric-label">TOTAL VISITS</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mc-stack mc-in" style={{ animationDelay: '0.55s' }}>
            <div className="mc-card">
              <div className="mc-who">
                {heroSpeaker?.photo_url ? (
                  <img src={heroSpeaker.photo_url} alt={heroSpeaker.full_name} className="mc-av" />
                ) : (
                  <div className="mc-av">{getInitials(heroSpeaker?.full_name)}</div>
                )}
                <div>
                  <h3>{heroSpeaker?.full_name || 'Mentor name'}</h3>
                  <p>{heroSpeaker ? `${heroSpeaker.designation} · ${heroSpeaker.organization}` : 'Qualification and institution'}</p>
                </div>
              </div>
              <div className="mc-tags">
                <span>{featuredSession ? String(featuredSession.category).toUpperCase() : 'Expertise'}</span>
                <span>{featuredSession?.meeting_platform || 'Google Meet'}</span>
              </div>
            </div>
            <div className="mc-card">
              <h3 style={{ marginBottom: 4 }}>{featuredSession?.title || 'Session details'}</h3>
              <p className="mc-muted">
                {featuredSession
                  ? `${featuredSession.duration_minutes} mins · ${featuredSession.session_date} · ${formatMentorshipPrice(featuredSession.price_paise, featuredSession.is_free)}`
                  : 'Format, duration, date and price'}
              </p>
            </div>
          </div>
        </section>

        {/* FIND YOUR GUIDE */}
        <section id="mentors" className="mc-section">
          <h2>Find Your Guide</h2>
          <p className="mc-muted">Knowledge becomes powerful when shared.</p>
          <input
            type="search"
            className="mc-search"
            aria-label="Search mentors"
            placeholder="Search mentors, expertise or exam..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <div className="mc-chips">
            {FILTER_CHIPS.map(chip => (
              <button
                key={chip}
                type="button"
                className="mc-chip"
                aria-pressed={activeChip === chip}
                onClick={() => setActiveChip(chip)}
              >
                {chip}
              </button>
            ))}
          </div>

          {filteredSessions.length === 0 ? (
            <div className="mc-empty">
              <h3>{activeChip !== 'All' ? `No ${activeChip} mentors to show yet` : 'No mentors to show yet'}</h3>
              <p className="mc-muted" style={{ marginTop: 6 }}>
                Approved mentors and live sessions published in Admin appear here automatically.
              </p>
            </div>
          ) : (
            <div className="mc-grid">
              {filteredSessions.map(s => (
                <article key={s.id} className="mc-card">
                  {s.cover_image_url && (
                    <img src={s.cover_image_url} alt={s.title} className="mc-cover" />
                  )}
                  <div className="mc-who">
                    {s.guest_speaker?.photo_url ? (
                      <img src={s.guest_speaker.photo_url} alt={s.guest_speaker.full_name} className="mc-av" />
                    ) : (
                      <div className="mc-av">{getInitials(s.guest_speaker?.full_name)}</div>
                    )}
                    <div>
                      <h3>{s.guest_speaker?.full_name || 'ECHO Mentor'}</h3>
                      <p>{s.guest_speaker ? `${s.guest_speaker.designation} · ${s.guest_speaker.organization}` : 'Verified Host'}</p>
                    </div>
                  </div>
                  <h3 style={{ fontSize: 21, marginTop: 16, marginBottom: 6 }}>{s.title}</h3>
                  <p className="mc-muted" style={{ lineHeight: 1.5 }}>{s.short_description}</p>
                  <div className="mc-tags">
                    <span>{String(s.category || 'career').toUpperCase()}</span>
                    <span><Calendar size={12} aria-hidden="true" />{s.session_date}</span>
                    <span><Clock size={12} aria-hidden="true" />{String(s.start_time || '').slice(0, 5)} IST</span>
                    <span><Video size={12} aria-hidden="true" />{formatMentorshipPrice(s.price_paise, s.is_free)}</span>
                  </div>
                  <div className="mc-card-actions">
                    <Link to="/app/mentorship" className="mc-btn p">
                      {s.is_free ? 'Reserve Free Seat →' : `Book · ${formatMentorshipPrice(s.price_paise, false)} →`}
                    </Link>
                    <button
                      type="button"
                      className="mc-btn"
                      onClick={() => {
                        setSelectedSessionId(s.id);
                        setStep(4);
                        document.getElementById('book')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                    >
                      Preview Booking
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* INTERACTIVE 6-STEP BOOKING FLOW */}
        <section id="book" className="mc-card mc-book-card mc-section">
          <h2>Book a session</h2>
          <div className="mc-bar">
            {BOOKING_STEPS.map((_, i) => (
              <i key={i} className={i <= step ? 'on' : ''} />
            ))}
          </div>

          <div key={step} className="mc-pane" aria-live="polite">
            <h3>{step + 1}. {BOOKING_STEPS[step][0]}</h3>
            <p className="mc-muted">{BOOKING_STEPS[step][1]}</p>

            {step === 0 && (
              <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {SESSION_TYPES.map(t => (
                  <button
                    key={t}
                    type="button"
                    className="mc-chip"
                    aria-pressed={selectedType === t}
                    onClick={() => setSelectedType(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}

            {step === 1 && (
              <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {sessions.length > 0 ? sessions.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    className="mc-chip"
                    aria-pressed={featuredSession?.id === s.id}
                    onClick={() => setSelectedSessionId(s.id)}
                  >
                    {s.session_date} · {s.title}
                  </button>
                )) : <p className="mc-muted" style={{ marginTop: 10 }}>No dates published yet.</p>}
              </div>
            )}

            {step === 2 && (
              <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {featuredSession ? (
                  <button type="button" className="mc-chip" aria-pressed="true">
                    {String(featuredSession.start_time || '').slice(0, 5)} IST · {featuredSession.duration_minutes} mins ({featuredSession.meeting_platform || 'Google Meet'})
                  </button>
                ) : <p className="mc-muted" style={{ marginTop: 10 }}>Select a session first.</p>}
              </div>
            )}

            {step === 3 && (
              <textarea
                rows={3}
                className="mc-textarea"
                placeholder="Write what you'd like help with (e.g. resume review, placement prep, research advice)..."
                value={questions}
                onChange={e => setQuestions(e.target.value)}
              />
            )}

            {step === 4 && (
              <div style={{ marginTop: 14, display: 'grid', gap: 6, fontSize: 14 }}>
                <div><strong>Format:</strong> {selectedType}</div>
                <div><strong>Session:</strong> {featuredSession?.title || 'Select a published session'}</div>
                <div><strong>Mentor:</strong> {featuredSession?.guest_speaker?.full_name || 'Verified Host'}</div>
                <div><strong>Schedule:</strong> {featuredSession ? `${featuredSession.session_date} · ${String(featuredSession.start_time || '').slice(0, 5)} IST (${featuredSession.duration_minutes} mins)` : 'TBD'}</div>
                <div><strong>Fee:</strong> <span style={{ color: '#B6F20D', fontWeight: 700 }}>{featuredSession ? formatMentorshipPrice(featuredSession.price_paise, featuredSession.is_free) : '—'}</span></div>
              </div>
            )}

            {step === 5 && (
              <div style={{ marginTop: 14 }}>
                <Link to="/app/mentorship" className="mc-btn p">
                  {featuredSession && !featuredSession.is_free
                    ? `Open Cashfree Checkout (${formatMentorshipPrice(featuredSession.price_paise, false)}) →`
                    : 'Open My Bookings →'}
                </Link>
              </div>
            )}
          </div>

          <div className="mc-book-nav">
            <button
              type="button"
              className="mc-btn"
              disabled={step === 0}
              onClick={() => setStep(s => Math.max(0, s - 1))}
            >
              Back
            </button>
            <button
              type="button"
              className="mc-btn p"
              disabled={step === BOOKING_STEPS.length - 1}
              onClick={() => setStep(s => Math.min(BOOKING_STEPS.length - 1, s + 1))}
            >
              Continue
            </button>
          </div>
        </section>

        {/* BECOME A MENTOR */}
        <section id="become" className="mc-section">
          <h2>Your Experience Can Change Someone&rsquo;s Journey.</h2>
          <p className="mc-sub">Share what you&rsquo;ve learned. Help the next generation move forward.</p>
          <p className="mc-muted">Draft &rarr; Submitted &rarr; Under Review &rarr; Approved, Rejected or More Information Required</p>
          <div style={{ marginTop: 18 }}>
            <Link to="/join/writer" className="mc-btn">Contact ECHO Team &rarr;</Link>
          </div>
        </section>
      </main>

      <footer className="echo-connect-footer">
        <div className="echo-connect-wrap">ECHO SCRIBE. Learn. Connect. Grow.</div>
      </footer>
    </div>
  );
}
