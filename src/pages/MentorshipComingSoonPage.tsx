import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Clock, Search, Video } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  SLOT_TYPE_LABELS,
  formatMentorshipPrice,
  formatSlotDateIst,
  formatSlotTimeIst,
  type GuestSpeaker,
  type MentorshipSession,
  type MentorshipSlot,
} from '../lib/mentorshipCore';
import type { MentorshipMetrics } from '../lib/mentorshipPresence';
import { useHideOnScroll } from '../lib/useHideOnScroll';
import { UserAvatar } from '../components/UserAvatar';
import { MentorshipPaidBooking } from '../components/MentorshipPaidBooking';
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

const PIPELINE_STEPS = [
  { id: 'draft', label: 'Draft', detail: 'Start your mentor profile' },
  { id: 'submitted', label: 'Submitted', detail: 'Application received' },
  { id: 'review', label: 'Under Review', detail: 'ECHO team evaluation' },
  { id: 'decision', label: 'Decision', detail: 'Approved, rejected, or more info' },
] as const;

const PIPELINE_OUTCOMES = ['Approved', 'Rejected', 'More Information Required'] as const;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function CounterNumber({ value, highlightOnIncrease = false }: { value: number; highlightOnIncrease?: boolean }) {
  const previousValue = useRef(value);
  const [roll, setRoll] = useState<{ from: number; to: number } | null>(null);
  const [highlight, setHighlight] = useState(false);

  useEffect(() => {
    const prior = previousValue.current;
    if (prior === value) return;
    previousValue.current = value;
    if (prefersReducedMotion()) return;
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

function CountUpStat({
  value,
  active,
  highlightOnIncrease = false,
}: {
  value: number;
  active: boolean;
  highlightOnIncrease?: boolean;
}) {
  const [display, setDisplay] = useState(0);
  const countedRef = useRef(false);

  useEffect(() => {
    if (!active) return;
    if (countedRef.current || prefersReducedMotion()) {
      countedRef.current = true;
      setDisplay(value);
      return;
    }
    const duration = 920;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      setDisplay(Math.round(value * eased));
      if (t < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        countedRef.current = true;
      }
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [active, value]);

  if (!countedRef.current) {
    return (
      <span className="echo-connect-number" aria-hidden="true">
        {new Intl.NumberFormat('en-IN').format(display)}
      </span>
    );
  }

  return <CounterNumber value={value} highlightOnIncrease={highlightOnIncrease} />;
}

function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.14, rootMargin: '0px 0px -6% 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`mc-reveal${visible ? ' is-in' : ''}${className ? ` ${className}` : ''}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}

function getInitials(name?: string | null) {
  if (!name) return 'ES';
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0])
    .join('')
    .toUpperCase() || 'ES';
}

function MentorAvatar({ src, name }: { src?: string | null; name?: string | null }) {
  const cleanSrc = String(src || '').trim();
  if (cleanSrc) {
    return (
      <UserAvatar
        src={cleanSrc}
        name={name || 'ECHO Mentor'}
        size="lg"
        className="mc-avatar"
      />
    );
  }
  return (
    <span className="mc-avatar-fallback" aria-hidden="true">
      {getInitials(name)}
    </span>
  );
}

function HeroBackdrop() {
  return (
    <div className="mc-hero-stage" aria-hidden="true">
      <span className="mc-hero-glow mc-hero-glow-a" />
      <span className="mc-hero-glow mc-hero-glow-b" />
      <span className="mc-hero-glow mc-hero-glow-c" />
      <svg className="mc-hero-svg" viewBox="0 0 1200 760" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="mc-orbit-stroke" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#b6f20d" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#b6f20d" stopOpacity="0.05" />
          </linearGradient>
        </defs>
        <g className="mc-hero-orbits" fill="none" stroke="url(#mc-orbit-stroke)" strokeWidth="1.2">
          <ellipse cx="860" cy="250" rx="250" ry="168" />
          <ellipse cx="860" cy="250" rx="188" ry="118" />
          <ellipse cx="860" cy="250" rx="118" ry="72" />
        </g>
        <g className="mc-hero-grid" stroke="rgba(245,245,240,0.06)" strokeWidth="1">
          {Array.from({ length: 9 }, (_, i) => (
            <line key={`v-${i}`} x1={80 + i * 130} y1="0" x2={80 + i * 130} y2="760" />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <line key={`h-${i}`} x1="0" y1={70 + i * 120} x2="1200" y2={70 + i * 120} />
          ))}
        </g>
        <circle className="mc-hero-node" cx="860" cy="82" r="5" fill="#b6f20d" />
        <circle className="mc-hero-node mc-hero-node-b" cx="1048" cy="250" r="4" fill="#f5f5f0" />
        <circle className="mc-hero-node mc-hero-node-c" cx="742" cy="318" r="3.5" fill="#b6f20d" />
      </svg>
    </div>
  );
}

function EmptyGuideArt() {
  return (
    <svg className="mc-empty-art" viewBox="0 0 280 168" role="img" aria-label="Illustration of a mentor guiding a student">
      <rect x="18" y="22" width="244" height="124" rx="22" fill="#191919" stroke="rgba(182,242,13,0.28)" />
      <circle cx="92" cy="78" r="26" fill="rgba(182,242,13,0.14)" stroke="#b6f20d" strokeWidth="1.6" />
      <circle cx="92" cy="70" r="9" fill="#b6f20d" />
      <path d="M74 98c4-12 32-12 36 0" fill="none" stroke="#b6f20d" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="176" cy="86" r="20" fill="rgba(245,245,240,0.08)" stroke="rgba(245,245,240,0.45)" strokeWidth="1.4" />
      <circle cx="176" cy="80" r="7" fill="#f5f5f0" />
      <path d="M162 102c3-9 25-9 28 0" fill="none" stroke="#f5f5f0" strokeWidth="2" strokeLinecap="round" />
      <path d="M118 78h36" stroke="#b6f20d" strokeWidth="1.6" strokeDasharray="4 5" />
      <circle cx="214" cy="48" r="10" fill="#b6f20d" />
      <path d="M214 44v8M210 48h8" stroke="#111" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function createId(): string | null {
  try {
    return globalThis.crypto?.randomUUID?.() || null;
  } catch {
    return null;
  }
}

export function MentorshipComingSoonPage() {
  const [metrics, setMetrics] = useState<MentorshipMetrics>({ liveNow: null, totalVisits: null });
  const [sessions, setSessions] = useState<MentorshipSession[]>([]);
  const [liveSlots, setLiveSlots] = useState<MentorshipSlot[]>([]);
  const [search, setSearch] = useState('');
  const [activeChip, setActiveChip] = useState('All');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [searchParams] = useSearchParams();
  const [previewSessionId, setPreviewSessionId] = useState(() => searchParams.get('slot') || '');
  const handleSlotsLoaded = useCallback((loaded: MentorshipSlot[]) => {
    setLiveSlots(loaded);
  }, []);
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

  const slotBySessionId = useMemo(() => {
    const map = new Map<string, MentorshipSlot>();
    for (const slot of liveSlots) {
      if (slot.session_id) map.set(slot.session_id, slot);
    }
    return map;
  }, [liveSlots]);

  const featuredSession = sessions.find(s => s.id === selectedSessionId) || sessions[0] || null;
  const featuredSlot = featuredSession ? slotBySessionId.get(featuredSession.id) : undefined;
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
            <a href="#mentors">Mentors</a>
            <a href="#become">Become a mentor</a>
            <a href="#book">Book</a>
          </div>
        </nav>
      </header>

      <main id="top">
        <section className="mc-hero">
          <HeroBackdrop />
          <div className="echo-connect-wrap mc-hero-grid-layout">
            <div className="mc-hero-copy">
              <p className="mc-eye mc-in">ECHO SCRIBE / MENTORSHIP</p>
              <h1>
                <span className="mc-in" style={{ animationDelay: '0.1s' }}>Learn From Those</span>
                <span className="mc-in" style={{ animationDelay: '0.22s' }}>Who&rsquo;ve <em>Been There.</em></span>
              </h1>
              <p className="mc-sub mc-in" style={{ animationDelay: '0.34s' }}>
                Connect with experienced achievers, researchers and professionals who can help you navigate your academic and career journey.
              </p>
              <div className="mc-hero-actions mc-in" style={{ animationDelay: '0.46s' }}>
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
                      <CountUpStat value={metrics.liveNow} active={badgeVisible} />
                      <span className="echo-connect-metric-label">LIVE NOW</span>
                    </span>
                  )}
                  {metrics.liveNow !== null && metrics.totalVisits !== null && <span className="echo-connect-counter-divider" aria-hidden="true">·</span>}
                  {metrics.totalVisits !== null && (
                    <span className="echo-connect-metric echo-connect-metric-total">
                      <CountUpStat value={metrics.totalVisits} active={badgeVisible} highlightOnIncrease />
                      <span className="echo-connect-metric-label">TOTAL VISITS</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="mc-preview mc-in" style={{ animationDelay: '0.55s' }}>
              <div className="mc-preview-panel">
                <p className="mc-preview-kicker">Featured mentor</p>
                <div className="mc-who">
                  <MentorAvatar src={heroSpeaker?.photo_url} name={heroSpeaker?.full_name} />
                  <div>
                    <h3>{heroSpeaker?.full_name || 'Campus mentors'}</h3>
                    <p>{heroSpeaker ? `${heroSpeaker.designation} · ${heroSpeaker.organization}` : 'Published mentors will appear here.'}</p>
                  </div>
                </div>
                <div className="mc-tags">
                  <span>{featuredSlot ? SLOT_TYPE_LABELS[featuredSlot.session_type] : featuredSession ? String(featuredSession.category).toUpperCase() : 'Expertise'}</span>
                  <span>{featuredSession?.meeting_platform || 'Google Meet'}</span>
                </div>
              </div>
              <div className="mc-preview-session">
                <p className="mc-preview-kicker">Session details</p>
                <h3>{featuredSession?.title || 'Next live session'}</h3>
                <p>
                  {featuredSession
                    ? `${featuredSession.duration_minutes} mins · ${formatSlotDateIst(featuredSession.session_date)} · ${formatSlotTimeIst(featuredSession.start_time)} · ${formatMentorshipPrice(featuredSession.price_paise, featuredSession.is_free)}`
                    : 'Date, duration, and price show up when a session is published.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        <div className="echo-connect-wrap">
          <Reveal>
            <section id="mentors" className="mc-section">
              <p className="mc-eye">Mentors</p>
              <h2>Find Your Guide</h2>
              <p className="mc-muted mc-section-lede">Knowledge becomes powerful when shared.</p>
              <label className="mc-search-shell">
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  className="mc-search"
                  aria-label="Search mentors"
                  placeholder="Search mentors, expertise or exam..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </label>
              <div className="mc-chips" role="group" aria-label="Filter mentors by exam or path">
                {FILTER_CHIPS.map((chip, index) => (
                  <button
                    key={chip}
                    type="button"
                    className="mc-chip"
                    aria-pressed={activeChip === chip}
                    style={{ animationDelay: `${index * 45}ms` }}
                    onClick={() => setActiveChip(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {filteredSessions.length === 0 ? (
                <div className="mc-empty">
                  <EmptyGuideArt />
                  <h3>{activeChip !== 'All' ? `No ${activeChip} mentors to show yet` : 'No mentors to show yet'}</h3>
                  <p className="mc-muted">
                    Approved mentors and live sessions published in Admin appear here automatically.
                  </p>
                </div>
              ) : (
                <div className="mc-grid">
                  {filteredSessions.map((s, index) => {
                    const matchedSlot = slotBySessionId.get(s.id);
                    const isOneToOne = matchedSlot?.session_type === 'one_to_one' || Number(s.max_seats) === 1;
                    return (
                    <article
                      key={s.id}
                      className="mc-tile"
                      style={{ animationDelay: `${Math.min(index, 8) * 70}ms` }}
                    >
                      {s.cover_image_url && (
                        <img src={s.cover_image_url} alt={s.title} className="mc-cover" />
                      )}
                      <div className="mc-tile-badge-row">
                        <span className={`mc-slot-badge${isOneToOne ? ' mc-slot-badge--one' : ''}`}>
                          {matchedSlot ? SLOT_TYPE_LABELS[matchedSlot.session_type] : isOneToOne ? '1:1 Session' : `${s.max_seats} Seats`}
                        </span>
                        <span className="mc-slot-price">{formatMentorshipPrice(s.price_paise, s.is_free)}</span>
                      </div>
                      <div className="mc-who">
                        <MentorAvatar src={s.guest_speaker?.photo_url} name={s.guest_speaker?.full_name} />
                        <div>
                          <h3>{s.guest_speaker?.full_name || 'ECHO Mentor'}</h3>
                          <p>{s.guest_speaker ? `${s.guest_speaker.designation} · ${s.guest_speaker.organization}` : 'Verified Host'}</p>
                        </div>
                      </div>
                      <h3 className="mc-tile-title">{s.title}</h3>
                      <p className="mc-muted mc-tile-copy">{s.short_description}</p>
                      <div className="mc-tags">
                        <span>{String(s.category || 'career').toUpperCase()}</span>
                        <span><Calendar size={12} aria-hidden="true" />{formatSlotDateIst(s.session_date)}</span>
                        <span><Clock size={12} aria-hidden="true" />{formatSlotTimeIst(s.start_time)}</span>
                        <span><Video size={12} aria-hidden="true" />{s.duration_minutes} mins</span>
                      </div>
                      <div className="mc-tile-actions">
                        <button
                          type="button"
                          className="mc-btn p"
                          onClick={() => {
                            setSelectedSessionId(s.id);
                            setPreviewSessionId(s.id);
                            document.getElementById('book')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
                          }}
                        >
                          {s.is_free ? 'Book Free Seat →' : `Book ${isOneToOne ? '1:1 ' : ''}· ${formatMentorshipPrice(s.price_paise, false)} →`}
                        </button>
                        <Link to="/app/mentorship" className="mc-btn">
                          My Bookings
                        </Link>
                      </div>
                    </article>
                    );
                  })}
                </div>
              )}
            </section>
          </Reveal>

          <Reveal delay={80}>
            <MentorshipPaidBooking sessions={sessions} previewSessionId={previewSessionId} onSlotsLoaded={handleSlotsLoaded} />
          </Reveal>

          <Reveal delay={60}>
            <section id="become" className="mc-section mc-become">
              <p className="mc-eye">For mentors</p>
              <h2>Your Experience Can Change Someone&rsquo;s Journey.</h2>
              <p className="mc-sub">Share what you&rsquo;ve learned. Help the next generation move forward.</p>

              <ol className="mc-timeline" aria-label="Mentor application status pipeline">
                {PIPELINE_STEPS.map((item, index) => (
                  <li key={item.id} className="mc-timeline-step" style={{ animationDelay: `${index * 120}ms` }}>
                    <span className="mc-timeline-node" aria-hidden="true">{index + 1}</span>
                    <div>
                      <strong>{item.label}</strong>
                      <p>{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mc-outcomes" aria-label="Possible review outcomes">
                {PIPELINE_OUTCOMES.map(outcome => (
                  <span key={outcome}>{outcome}</span>
                ))}
              </div>
              <p className="mc-muted mc-pipeline-copy">
                Draft &rarr; Submitted &rarr; Under Review &rarr; Approved, Rejected or More Information Required
              </p>
              <div className="mc-become-cta">
                <Link to="/join/writer" className="mc-btn p">Contact ECHO Team &rarr;</Link>
              </div>
            </section>
          </Reveal>
        </div>
      </main>

      <footer className="echo-connect-footer">
        <div className="echo-connect-wrap">ECHO SCRIBE. Learn. Connect. Grow.</div>
      </footer>
    </div>
  );
}
