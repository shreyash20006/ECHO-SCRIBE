import { type Ref, useMemo } from 'react';
import './echo-twofold-otp.css';

export type EchoOtpVisualState = 'idle' | 'checking' | 'verified' | 'wrong';

interface EchoTwofoldOtpProps {
  id?: string;
  length?: 6 | 8;
  value: string;
  state: EchoOtpVisualState;
  rejectedCode?: string;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  verifiedText?: string;
  onChange: (digits: string) => void;
  onFocus?: () => void;
  onComplete?: (code: string) => void;
}

interface SlotGeometry {
  half: number;
  leftX1: number;
  leftX2: number;
  rightX1: number;
  rightX2: number;
  leftSlots: number[];
  rightSlots: number[];
  fontSize: number;
}

const GEOMETRY: Record<6 | 8, SlotGeometry> = {
  8: {
    half: 4,
    leftX1: 24,
    leftX2: 150,
    rightX1: 218,
    rightX2: 344,
    leftSlots: [30, 68, 106, 144],
    rightSlots: [224, 262, 300, 338],
    fontSize: 23,
  },
  6: {
    half: 3,
    leftX1: 30,
    leftX2: 148,
    rightX1: 220,
    rightX2: 338,
    leftSlots: [40, 89, 138],
    rightSlots: [230, 279, 328],
    fontSize: 27,
  },
};

export function EchoTwofoldOtp({
  id = 'login-otp',
  length = 8,
  value,
  state,
  rejectedCode = '',
  disabled = false,
  inputRef,
  ariaLabel,
  ariaDescribedBy,
  verifiedText = 'Code verified. Signing you in…',
  onChange,
  onFocus,
  onComplete,
}: EchoTwofoldOtpProps) {
  const geom = GEOMETRY[length];
  const slotPositions = useMemo(
    () => [...geom.leftSlots, ...geom.rightSlots],
    [geom.leftSlots, geom.rightSlots],
  );

  const leftFull = value.length >= geom.half;
  const rightFull = value.length === length;
  const isMerged = state === 'checking' || state === 'verified';

  const leftTransform = state === 'checking'
    ? 'translateX(34px)'
    : state === 'wrong'
      ? 'translateX(-18px) rotate(-6deg)'
      : 'translateX(0px)';

  const rightTransform = state === 'checking'
    ? 'translateX(-34px)'
    : state === 'wrong'
      ? 'translateX(18px) rotate(6deg)'
      : 'translateX(0px)';

  const mergedTransform = state === 'verified' ? 'scaleX(0.14)' : 'scaleX(1)';

  return (
    <div className="echo-tf-root">
      <div className="echo-tf-stage" data-state={state}>
        <svg className="echo-tf-svg" viewBox="0 0 368 112" aria-hidden="true">
          {/* Left Capsule Half */}
          <g
            className="echo-tf-half"
            style={{
              transform: leftTransform,
              transformOrigin: '140px 56px',
              opacity: isMerged ? 0 : 1,
            }}
          >
            <line
              x1={geom.leftX1}
              y1={56}
              x2={geom.leftX2}
              y2={56}
              stroke="rgba(255,255,255,0.09)"
              strokeWidth={54}
              strokeLinecap="round"
            />
            <line
              x1={geom.leftX1}
              y1={56}
              x2={geom.leftX2}
              y2={56}
              stroke="#171917"
              strokeWidth={52}
              strokeLinecap="round"
            />
            <line
              className="echo-tf-fill"
              x1={geom.leftX1}
              y1={56}
              x2={geom.leftX2}
              y2={56}
              stroke="#B6F20D"
              strokeWidth={52}
              strokeLinecap="round"
              opacity={leftFull && state === 'idle' ? 1 : 0}
            />
          </g>

          {/* Right Capsule Half */}
          <g
            className="echo-tf-half"
            style={{
              transform: rightTransform,
              transformOrigin: '228px 56px',
              opacity: isMerged ? 0 : 1,
            }}
          >
            <line
              x1={geom.rightX1}
              y1={56}
              x2={geom.rightX2}
              y2={56}
              stroke="rgba(255,255,255,0.09)"
              strokeWidth={54}
              strokeLinecap="round"
            />
            <line
              x1={geom.rightX1}
              y1={56}
              x2={geom.rightX2}
              y2={56}
              stroke="#171917"
              strokeWidth={52}
              strokeLinecap="round"
            />
            <line
              className="echo-tf-fill"
              x1={geom.rightX1}
              y1={56}
              x2={geom.rightX2}
              y2={56}
              stroke="#B6F20D"
              strokeWidth={52}
              strokeLinecap="round"
              opacity={rightFull && state === 'idle' ? 1 : 0}
            />
          </g>

          {/* Merged Lime Bar (checking / fold into tick) */}
          <line
            className="echo-tf-merged"
            x1={geom.leftX1}
            y1={56}
            x2={geom.rightX2}
            y2={56}
            stroke="#B6F20D"
            strokeWidth={52}
            strokeLinecap="round"
            style={{
              opacity: state === 'checking' ? 1 : 0,
              transform: mergedTransform,
            }}
          />

          {/* Shimmer sweep while verifying */}
          <line
            className="echo-tf-sweep"
            x1={geom.leftX1}
            y1={56}
            x2={geom.leftX1 + 78}
            y2={56}
            stroke="#FFFFFF"
            strokeWidth={52}
            strokeLinecap="round"
          />

          {/* Center hinge dash */}
          <line
            className="echo-tf-dash"
            x1={178}
            y1={56}
            x2={190}
            y2={56}
            stroke="#B6F20D"
            strokeWidth={3}
            strokeLinecap="round"
            opacity={state === 'idle' ? 1 : 0}
          />

          {/* Digit Slots */}
          <g
            className="echo-tf-slots"
            style={{
              opacity: state === 'verified' ? 0 : state === 'wrong' ? 0.2 : 1,
            }}
          >
            {slotPositions.map((x, idx) => {
              const ch = value[idx];
              const onLime = state === 'checking' || (idx < geom.half ? leftFull : rightFull);
              const foldShift = state === 'verified' ? (geom.half - idx) * 18 : 0;

              if (ch !== undefined) {
                return (
                  <text
                    key={idx}
                    className="echo-tf-digit"
                    x={x}
                    y={64}
                    textAnchor="middle"
                    fontFamily="Inter, -apple-system, BlinkMacSystemFont, sans-serif"
                    fontSize={geom.fontSize}
                    fontWeight={800}
                    fill={onLime ? '#0A0A0A' : '#F5F5F0'}
                    style={{
                      transform: foldShift ? `translate(${foldShift}px, 10px) scale(0.35)` : undefined,
                      transformOrigin: `${x}px 56px`,
                    }}
                  >
                    {ch}
                  </text>
                );
              }

              const isNext = idx === value.length && state === 'idle';
              return (
                <circle
                  key={idx}
                  cx={x}
                  cy={56}
                  r={isNext ? 4.5 : 3}
                  fill={isNext ? '#B6F20D' : 'rgba(245, 245, 240, 0.24)'}
                />
              );
            })}
          </g>

          {/* Verified Lime Checkmark */}
          <g transform="translate(184, 56)" opacity={state === 'verified' ? 1 : 0}>
            <circle
              className="echo-tf-tick-halo"
              cx={0}
              cy={0}
              r={42}
              fill="none"
              stroke="#B6F20D"
              strokeWidth={2}
            />
            <path
              className="echo-tf-tick-path"
              d="M -34 2 L -10 25 L 36 -24"
              fill="none"
              stroke="#B6F20D"
              strokeWidth={11}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Wrong Code Red "!" */}
          <g className="echo-tf-bang">
            <line
              x1={0}
              y1={-22}
              x2={0}
              y2={7}
              stroke="#EF4444"
              strokeWidth={9}
              strokeLinecap="round"
            />
            <circle cx={0} cy={21} r={5} fill="#EF4444" />
          </g>
        </svg>

        <input
          ref={inputRef}
          id={id}
          className="echo-tf-input"
          required
          type="text"
          inputMode="numeric"
          pattern={`[0-9]{${length}}`}
          maxLength={length}
          autoComplete="one-time-code"
          enterKeyHint="done"
          disabled={disabled || state === 'checking' || state === 'verified'}
          aria-label={ariaLabel || `${length}-digit email verification code`}
          aria-describedby={ariaDescribedBy}
          aria-busy={state === 'checking'}
          aria-invalid={state === 'wrong'}
          value={value}
          onFocus={onFocus}
          onChange={e => {
            const digits = e.target.value.replace(/\D+/g, '').slice(0, length);
            onChange(digits);
            if (digits.length === length && onComplete && state === 'idle') {
              onComplete(digits);
            }
          }}
        />
        <span className="echo-tf-focus-ring" aria-hidden="true" />
      </div>

      <div
        className={`echo-tf-subline ${
          state === 'verified'
            ? 'echo-tf-subline--ok'
            : state === 'wrong'
              ? 'echo-tf-subline--err'
              : ''
        }`}
        aria-live="polite"
      >
        {state === 'checking' && 'Verifying your code…'}
        {state === 'verified' && verifiedText}
        {state === 'wrong' && (
          <>
            Invalid code
            {rejectedCode ? <span className="echo-tf-struck">{rejectedCode}</span> : null}
            · Please try again.
          </>
        )}
        {state === 'idle' && (value.length > 0 ? `${value.length} / ${length} digits entered` : `Type or paste your ${length}-digit code`)}
      </div>
    </div>
  );
}
