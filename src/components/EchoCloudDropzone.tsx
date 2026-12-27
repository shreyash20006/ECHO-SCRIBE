import { type CSSProperties, type DragEvent, type ReactNode, useEffect, useId, useState } from 'react';
import { FileUp } from 'lucide-react';
import './echo-cloud-dropzone.css';

export type EchoCloudPhase = 'idle' | 'uploading' | 'done' | 'error';

export interface EchoCloudTokenSignal {
  id: string;
  ext: string;
  dir: 'in' | 'eject';
}

interface EchoCloudDropzoneProps {
  phase: EchoCloudPhase;
  progress: number;
  statusText?: string;
  dragActive: boolean;
  maxFileBytesLabel: string;
  maxFiles: number;
  tokenSignal?: EchoCloudTokenSignal | null;
  onBrowse: () => void;
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
  children?: ReactNode;
}

const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 10;
  const dist = 80 + (i % 3) * 14;
  return {
    dx: `${Math.round(Math.cos(angle) * dist)}px`,
    dy: `${Math.round(Math.sin(angle) * dist)}px`,
  };
});

export function EchoCloudDropzone({
  phase,
  progress,
  statusText = '',
  dragActive,
  maxFileBytesLabel,
  maxFiles,
  tokenSignal = null,
  onBrowse,
  onDragOver,
  onDragLeave,
  onDrop,
  children,
}: EchoCloudDropzoneProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `echo-cloud-clip-${uid}`;
  const gradId = `echo-cloud-grad-${uid}`;
  const [activeToken, setActiveToken] = useState<EchoCloudTokenSignal | null>(null);
  const [showSparks, setShowSparks] = useState(false);

  useEffect(() => {
    if (!tokenSignal) return;
    setActiveToken(tokenSignal);
    const t = window.setTimeout(() => setActiveToken(null), 900);
    return () => window.clearTimeout(t);
  }, [tokenSignal]);

  useEffect(() => {
    if (phase !== 'done') {
      setShowSparks(false);
      return;
    }
    setShowSparks(true);
    const t = window.setTimeout(() => setShowSparks(false), 820);
    return () => window.clearTimeout(t);
  }, [phase]);

  const clamped = Math.max(0, Math.min(100, progress));
  const liquidY = 126 - (clamped / 100) * 124;

  const heading = phase === 'uploading'
    ? 'Uploading to Cloud…'
    : phase === 'done'
      ? 'All Files Uploaded!'
      : phase === 'error'
        ? 'Upload Needs Retry'
        : 'Drop PDF or Image Files Here';

  const cloudStroke = phase === 'error'
    ? '#EF4444'
    : phase === 'uploading' || phase === 'done' || dragActive
      ? '#B6F20D'
      : 'rgba(182, 242, 13, 0.38)';

  return (
    <div
      className={`echo-cloud-shell${dragActive ? ' is-drag' : ''}`}
      data-phase={phase}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={onBrowse}
      role="button"
      tabIndex={0}
      aria-label="Upload reference PDF or image files"
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onBrowse();
        }
      }}
    >
      {children}

      <div className="echo-cloud-stage" aria-hidden="true">
        <svg className="echo-cloud-svg" viewBox="0 0 220 158">
          <defs>
            <clipPath id={clipId}>
              <path d="M56 124h108c23 0 40-16 40-37 0-19-14-34-32-36-4-23-24-40-48-40-20 0-37 12-45 29-3-1-6-1-9-1-20 0-36 16-36 35 0 2 0 4 1 6-14 4-23 16-23 30 0 18 16 14 44 14z" />
            </clipPath>
            <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#2A2F2A" />
              <stop offset="100%" stopColor="#141714" />
            </linearGradient>
          </defs>

          <ellipse
            cx={110}
            cy={86}
            rx={102}
            ry={62}
            fill="none"
            stroke="rgba(182, 242, 13, 0.16)"
            strokeWidth={1.5}
            strokeDasharray="5 7"
          />

          <path
            d="M56 124h108c23 0 40-16 40-37 0-19-14-34-32-36-4-23-24-40-48-40-20 0-37 12-45 29-3-1-6-1-9-1-20 0-36 16-36 35 0 2 0 4 1 6-14 4-23 16-23 30 0 18 16 14 44 14z"
            fill={`url(#${gradId})`}
            stroke={cloudStroke}
            strokeWidth={2}
          />

          <g clipPath={`url(#${clipId})`}>
            <g
              style={{
                transform: `translate(0px, ${liquidY.toFixed(1)}px)`,
                transition: 'transform 0.2s linear',
              }}
            >
              <g className="echo-cloud-wave">
                <path
                  d="M -20 12 Q 2.5 0, 25 12 T 70 12 T 115 12 T 160 12 T 205 12 T 250 12 T 295 12 T 340 12 L 340 160 L -20 160 Z"
                  fill={phase === 'error' ? '#EF4444' : '#B6F20D'}
                />
              </g>
            </g>
          </g>

          {/* Upload Arrow (idle / early upload) */}
          <g
            stroke="#B6F20D"
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity={phase === 'idle' ? 1 : phase === 'uploading' && clamped < 45 ? 0.35 : 0}
          >
            <line x1={110} y1={96} x2={110} y2={54} />
            <polyline points="94,70 110,54 126,70" />
          </g>

          {/* Verified dark checkmark inside lime-filled cloud */}
          <g opacity={phase === 'done' ? 1 : 0}>
            <path
              className="echo-cloud-tick"
              d="M 83 78 L 102 97 L 139 58"
              fill="none"
              stroke="#0A0A0A"
              strokeWidth={9}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Error exclamation mark */}
          <g opacity={phase === 'error' ? 1 : 0}>
            <line x1={110} y1={54} x2={110} y2={83} stroke="#FCA5A5" strokeWidth={8} strokeLinecap="round" />
            <circle cx={110} cy={99} r={4.5} fill="#FCA5A5" />
          </g>
        </svg>

        {activeToken && (
          <span
            key={activeToken.id}
            className={`echo-cloud-token ${activeToken.dir === 'eject' ? 'is-eject' : 'is-in'}`}
          >
            {activeToken.ext}
          </span>
        )}

        {showSparks && SPARKS.map((sp, i) => (
          <span
            key={i}
            className="echo-cloud-spark"
            style={{ '--dx': sp.dx, '--dy': sp.dy } as CSSProperties}
          />
        ))}
      </div>

      <h3 className="echo-cloud-title">{heading}</h3>
      <p className="echo-cloud-sub">
        PDF, JPG, JPEG, PNG, WEBP · up to {maxFileBytesLabel} per file · max {maxFiles} files · Direct &amp; resumable uploads
      </p>

      <div className={`echo-cloud-pct${phase === 'error' ? ' is-err' : ''}`} aria-live="polite">
        {statusText}
      </div>

      <div className="echo-cloud-cta">
        <button
          type="button"
          className="button button-small"
          onClick={e => {
            e.stopPropagation();
            onBrowse();
          }}
        >
          <FileUp size={15} /> Select files
        </button>
      </div>
    </div>
  );
}
