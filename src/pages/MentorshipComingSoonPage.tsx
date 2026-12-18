import { useEffect, useState } from 'react';
import './mentorship-coming-soon.css';

const topics = ['GATE', 'GPAT', 'Higher Studies', 'Medical Coding', 'Career Guidance'];

export function MentorshipComingSoonPage() {
  const [visitorCount, setVisitorCount] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    let stopPresence: (() => void) | undefined;

    void import('../lib/mentorshipPresence').then(({ startMentorshipPresence }) => {
      const stop = startMentorshipPresence(count => {
        if (mounted) setVisitorCount(count);
      });
      if (mounted) stopPresence = stop;
      else stop();
    }).catch(() => {
      if (mounted) setVisitorCount(null);
    });

    return () => {
      mounted = false;
      stopPresence?.();
    };
  }, []);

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

        {visitorCount !== null && (
          <p className="echo-connect-live" role="status" aria-live="polite">
            <span className="echo-connect-live-dot" aria-hidden="true" />
            <span><b>{visitorCount}</b> log abhi is page par hain</span>
          </p>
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
