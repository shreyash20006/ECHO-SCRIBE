import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Calendar, Clock, ShieldCheck, Sparkles, Video } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatMentorshipPrice, type GuestSpeaker, type MentorshipSession } from '../lib/mentorshipCore';
import type { MentorshipMetrics } from '../lib/mentorshipPresence';
import './mentorship-coming-soon.css';

const topics = ['GATE', 'GPAT', 'Higher Studies', 'Medical Coding', 'Career Guidance'];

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
  const [liveSessions, setLiveSessions] = useState<MentorshipSession[]>([]);
  const [visitId] = useState(createId);
  const [tabId] = useState(createId);
  const badgeRef = useRef<HTMLDivElement>(null);
  const livePreviousRef = useRef<number | null>(null);
  const [joinedPulse, setJoinedPulse] = useState(false);
  const [badgeVisible, setBadgeVisible] = useState(false);
  const hasMetrics = metrics.liveNow !== null || metrics.totalVisits !== null;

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
      setLiveSessions(hydrated);
    }).catch(() => {
      // Keep Coming Soon state cleanly if sessions cannot be fetched.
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

  return (
    <section className="echo-connect" aria-labelledby="echo-connect-title">
      <header className="echo-connect-header">
        <div className="echo-connect-header-inner">
          <Link to="/" className="echo-connect-brand-link" aria-label="ECHO SCRIBE Home">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="echo-connect-brand-logo" />
            <span className="echo-connect-brand">ECHO <span>SCRIBE</span></span>
          </Link>
          <nav className="echo-connect-header-nav" aria-label="Mentorship navigation">
            <Link to="/" className="echo-connect-nav-link">
              <ArrowLeft size={14} /> Home
            </Link>
            <Link to="/app/mentorship" className="echo-connect-nav-cta">
              My Bookings <ArrowRight size={14} />
            </Link>
          </nav>
        </div>
      </header>

      <div className="echo-connect-inner">
        <span className="echo-connect-tag">
          <Sparkles size={13} /> ECHO CONNECT · MENTORSHIP
        </span>

        <h1 id="echo-connect-title" className="echo-connect-title">
          {liveSessions.length > 0 ? <>Live <span>Mentorship</span> Sessions.</> : <>Mentorship, <span>Coming Soon.</span></>}
        </h1>
        <p className="echo-connect-subtitle">
          {liveSessions.length > 0
            ? 'Book a verified seat with industry mentors & alumni. Complete secure Cashfree checkout to unlock your private session link instantly.'
            : 'Expert-led sessions, ranker talks and career guidance. Learn from those who have been there.'}
        </p>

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

        <ul className="echo-connect-topics" aria-label="Mentorship topics">
          {topics.map(topic => <li key={topic}>{topic}</li>)}
        </ul>

        {liveSessions.length > 0 && (
          <div className="echo-connect-sessions-section">
            <div className="echo-connect-section-head">
              <h2>Open for Registration</h2>
              <span>{liveSessions.length} live {liveSessions.length === 1 ? 'program' : 'programs'}</span>
            </div>
            <div className={`echo-connect-grid${liveSessions.length === 1 ? ' echo-connect-grid--single' : ''}`}>
              {liveSessions.map(s => (
                <article key={s.id} className="echo-connect-card">
                  {s.cover_image_url ? (
                    <img src={s.cover_image_url} alt={s.title} className="echo-connect-card-cover" />
                  ) : (
                    <div className="echo-connect-card-banner">
                      <span className="echo-connect-cat-pill">{String(s.category || 'career')}</span>
                      <span className="echo-connect-price-tag">{formatMentorshipPrice(s.price_paise, s.is_free)}</span>
                    </div>
                  )}

                  <div className="echo-connect-card-body">
                    {s.cover_image_url && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                        <span className="echo-connect-cat-pill">{String(s.category || 'career')}</span>
                        <span className="echo-connect-price-tag">{formatMentorshipPrice(s.price_paise, s.is_free)}</span>
                      </div>
                    )}

                    <h3>{s.title}</h3>
                    <p className="echo-connect-card-desc">{s.short_description}</p>

                    {s.guest_speaker && (
                      <div className="echo-connect-speaker">
                        {s.guest_speaker.photo_url ? (
                          <img
                            src={s.guest_speaker.photo_url}
                            alt={s.guest_speaker.full_name}
                            className="echo-connect-speaker-avatar"
                            style={{ objectFit: 'cover' }}
                          />
                        ) : (
                          <span className="echo-connect-speaker-avatar">{getInitials(s.guest_speaker.full_name)}</span>
                        )}
                        <div>
                          <b>{s.guest_speaker.full_name}</b>
                          <small>{s.guest_speaker.designation} · {s.guest_speaker.organization}</small>
                        </div>
                      </div>
                    )}

                    <div className="echo-connect-meta">
                      <span><Calendar size={14} /> {s.session_date}</span>
                      <span><Clock size={14} /> {String(s.start_time || '').slice(0, 5)} IST · {s.duration_minutes} mins</span>
                      <span><Video size={14} /> {s.meeting_platform || 'Google Meet'}</span>
                    </div>

                    <div className="echo-connect-card-foot">
                      <Link to="/app/mentorship" className="echo-connect-book-btn">
                        {s.is_free
                          ? 'Reserve Free Seat'
                          : `Book Seat · ${formatMentorshipPrice(s.price_paise, false)}`}
                        <ArrowRight size={16} />
                      </Link>
                      <span className="echo-connect-reassure">
                        <ShieldCheck size={13} />
                        {s.is_free
                          ? 'Instant confirmation inside your dashboard'
                          : 'Secured by Cashfree · Link unlocks after payment'}
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        <div className="echo-connect-steps">
          <div className="echo-connect-step">
            <span className="echo-connect-step-num">01 · CHOOSE</span>
            <b>Pick a live session</b>
            <p>Explore verified mentor programs tailored for college students.</p>
          </div>
          <div className="echo-connect-step">
            <span className="echo-connect-step-num">02 · PAY SECURELY</span>
            <b>Cashfree checkout</b>
            <p>Pay via UPI, Card, or NetBanking with server-side verification.</p>
          </div>
          <div className="echo-connect-step">
            <span className="echo-connect-step-num">03 · JOIN LIVE</span>
            <b>Instant link unlock</b>
            <p>Your private Google Meet or Zoom link unlocks right in My Bookings.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
