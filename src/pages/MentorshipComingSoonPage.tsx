import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calendar, Clock, UserCheck } from 'lucide-react';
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
      // Keep Coming Soon view cleanly if sessions cannot be fetched.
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
      <div className="echo-connect-inner">
        <header className="echo-connect-top">
          <span className="echo-connect-brand">ECHO SCRIBE</span>
          <span className="echo-connect-tag">ECHO CONNECT</span>
        </header>

        <h1 id="echo-connect-title" className="echo-connect-title">
          {liveSessions.length > 0 ? <>Live<br />Sessions.</> : <>Coming<br />Soon.</>}
        </h1>
        <p className="echo-connect-lead">
          {liveSessions.length > 0
            ? 'Registrations are open — learn directly from industry mentors.'
            : 'Your next chapter starts here.'}
        </p>
        <p className="echo-connect-subtitle">Expert-led sessions, ranker talks and career guidance. Learn from those who&apos;ve been there.</p>

        {liveSessions.length > 0 && (
          <div className="w-full max-w-[960px] mx-auto my-8 grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
            {liveSessions.map(s => (
              <article
                key={s.id}
                className="rounded-[20px] bg-[#0A0A0A] border-2 border-[#0A0A0A] text-[#F5F5F0] overflow-hidden flex flex-col justify-between shadow-[6px_6px_0_rgba(0,0,0,0.85)]"
              >
                {s.cover_image_url && (
                  <img
                    src={s.cover_image_url}
                    alt={s.title}
                    className="w-full aspect-[16/9] object-cover border-b border-[#343834]"
                  />
                )}
                <div className="p-5 flex flex-col gap-3 flex-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="px-2.5 py-1 rounded-full bg-[#B6F20D] text-[#141F00] text-[11px] font-extrabold uppercase tracking-[0.08em]">
                      {String(s.category || 'career').toUpperCase()}
                    </span>
                    <span className="text-[16px] font-extrabold text-[#B6F20D]">
                      {formatMentorshipPrice(s.price_paise, s.is_free)}
                    </span>
                  </div>
                  <h2 className="font-headline text-[21px] font-bold text-[#F5F5F0] m-0 leading-snug">{s.title}</h2>
                  <p className="text-[13.5px] text-[#C8CDC4] m-0 leading-relaxed">{s.short_description}</p>
                  {s.guest_speaker && (
                    <div className="inline-flex items-center gap-2 text-[12.5px] text-[#D7FF81] font-semibold">
                      <UserCheck size={14} />
                      <span>{s.guest_speaker.full_name} · {s.guest_speaker.designation}, {s.guest_speaker.organization}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#92978F] pt-1">
                    <span className="inline-flex items-center gap-1.5"><Calendar size={13} /> {s.session_date}</span>
                    <span className="inline-flex items-center gap-1.5"><Clock size={13} /> {String(s.start_time || '').slice(0, 5)} IST · {s.duration_minutes} mins</span>
                  </div>
                  <div className="pt-3 mt-auto">
                    <Link
                      to="/app/mentorship"
                      className="inline-flex items-center justify-center gap-2 w-full min-h-[44px] rounded-[12px] bg-[#B6F20D] text-[#141F00] font-extrabold text-[13.5px] no-underline hover:opacity-95"
                    >
                      Book Seat &amp; Get Link <ArrowRight size={16} />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <ul className="echo-connect-topics" aria-label="Mentorship topics">
          {topics.map(topic => <li key={topic}>{topic}</li>)}
        </ul>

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

        <div className="echo-connect-wave" aria-hidden="true">
          <svg viewBox="0 0 2400 60" preserveAspectRatio="none">
            <path d="M0 30 Q50 0 100 30 T200 30 T300 30 T400 30 T500 30 T600 30 T700 30 T800 30 T900 30 T1000 30 T1100 30 T1200 30 T1300 30 T1400 30 T1500 30 T1600 30 T1700 30 T1800 30 T1900 30 T2000 30 T2100 30 T2200 30 T2300 30 T2400 30" fill="none" stroke="#000" strokeWidth="7" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </div>
    </section>
  );
}
