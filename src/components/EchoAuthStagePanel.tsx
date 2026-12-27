import { type CSSProperties, useMemo } from 'react';
import './echo-auth-stage.css';

interface EchoAuthStagePanelProps {
  mode: 'login' | 'signup' | 'done';
  name: string;
  email: string;
  avatarUrl?: string;
  avatarZoom?: number;
  verified?: boolean;
}

const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 14;
  const dist = 128 + (i % 3) * 32;
  return {
    dx: `${Math.round(Math.cos(angle) * dist)}px`,
    dy: `${Math.round(Math.sin(angle) * dist)}px`,
  };
});

export function EchoAuthStagePanel({
  mode,
  name,
  email,
  avatarUrl = '',
  avatarZoom = 1,
  verified = false,
}: EchoAuthStagePanelProps) {
  const initials = useMemo(() => {
    const clean = name.trim();
    if (!clean) return 'ES';
    return clean
      .split(/\s+/)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() || '')
      .join('') || 'ES';
  }, [name]);

  const monthYear = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
      }),
    [],
  );

  return (
    <aside className="echo-stage-panel" data-mode={mode}>
      {/* Clean Original ECHO SCRIBE Story (Sign In Mode — Zero Overlapping Cards) */}
      <div className="echo-stage-story">
        <div className="inline-flex items-center gap-2.5 mb-5">
          <img
            src="/brand/echo-scribe-logo.jpeg"
            alt="ECHO SCRIBE"
            className="w-10 h-10 rounded-[10px] border border-[#343834] object-cover"
          />
          <span className="font-display text-[17px] font-bold text-[#F5F5F0]">
            ECHO <span className="text-[#B6F20D]">SCRIBE</span>
          </span>
        </div>
        <div className="eyebrow">
          <span className="pulse" /> STUDENT TO STUDENT. ON CAMPUS.
        </div>
        <h1>
          Get back<br />
          to <span>your thing.</span>
        </h1>
        <p>
          Sign in to create manual requests, track 7-stage handovers, or pick up verified campus writing &amp; runner tasks.
        </p>
        <div className="auth-quote">
          &ldquo;A little more breathing room changes the whole week.&rdquo;
          <span>— THE ECHO IDEA</span>
        </div>
      </div>

      {/* Live Building ECHO Member Pass (Sign Up / OTP / Done) */}
      <div className="echo-live-pass" aria-live="polite">
        <div className="echo-pass-head">
          <span className="echo-pass-chip">ECHO · MEMBER PASS</span>
          <span className={`echo-pass-verified${verified || mode === 'done' ? ' show' : ''}`}>
            ✓ VERIFIED
          </span>
        </div>
        <div className="echo-pass-body">
          <div className="echo-pass-avatar">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={name || 'Profile avatar'}
                style={{ transform: `scale(${avatarZoom})` }}
              />
            ) : (
              initials
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="echo-pass-name">{name.trim() || 'Your Name'}</div>
            <div className="echo-pass-email">{email.trim() || 'you@college.edu'}</div>
          </div>
        </div>
        <div className="echo-pass-meta">
          <div>
            <small>Echo Wallet</small>
            <b>₹25 Referral Ready</b>
          </div>
          <div>
            <small>Member Since</small>
            <b>{monthYear}</b>
          </div>
        </div>
      </div>

      {mode === 'done' &&
        SPARKS.map((sp, i) => (
          <span
            key={i}
            className="echo-pass-spark"
            style={{ '--dx': sp.dx, '--dy': sp.dy } as CSSProperties}
          />
        ))}
    </aside>
  );
}
