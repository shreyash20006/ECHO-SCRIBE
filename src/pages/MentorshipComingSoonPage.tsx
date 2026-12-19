import { useEffect, useRef, useState } from 'react';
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
  const [visitId] = useState(createId);
  const [tabId] = useState(createId);
  const badgeRef = useRef<HTMLDivElement>(null);
  const livePreviousRef = useRef<number | null>(null);
  const [joinedPulse, setJoinedPulse] = useState(false);
  const [badgeVisible, setBadgeVisible] = useState(false);
  const hasMetrics = metrics.liveNow !== null || metrics.totalVisits !== null;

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

        <h1 id="echo-connect-title" className="echo-connect-title">Coming<br />Soon.</h1>
        <p className="echo-connect-lead">Your next chapter starts here.</p>
        <p className="echo-connect-subtitle">Expert-led sessions, ranker talks and career guidance. Learn from those who&apos;ve been there.</p>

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
