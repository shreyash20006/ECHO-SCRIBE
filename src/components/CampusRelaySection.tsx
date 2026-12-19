import { useEffect, useRef, type MutableRefObject } from 'react';

export const RELAY_STAGES = [
  { num: 'STAGE 01', label: 'Hand over', target: 0.14 },
  { num: 'STAGE 02', label: 'Runner', target: 0.42 },
  { num: 'STAGE 03', label: 'Writer', target: 0.68 },
  { num: 'STAGE 04', label: 'OTP delivery', target: 1 },
] as const;

const STAGES = RELAY_STAGES;

const BUILDINGS: Array<[number, number, number]> = [
  [-60, 150, 160],
  [130, 110, 130],
  [270, 180, 190],
  [490, 130, 150],
  [650, 160, 120],
  [840, 200, 170],
  [1030, 140, 150],
];

const LAMPS = [60, 420, 610, 960];

function buildBackgroundSvg() {
  let markup = '<circle cx="820" cy="60" r="20" fill="#e9eddc" opacity=".8"/>';
  BUILDINGS.forEach(([x, w, h], n) => {
    markup += `<rect x="${x}" y="${320 - h}" width="${w}" height="${h}" fill="#131816"/>`;
    for (let i = x + 14; i < x + w - 14; i += 24) {
      for (let j = 335 - h, k = 0; j < 290; j += 28, k++) {
        markup += `<rect x="${i}" y="${j}" width="10" height="13" rx="1" fill="${(i + k * 7 + n) % 5 ? '#1e2522' : '#c9b36a'}" opacity=".75"/>`;
      }
    }
  });
  LAMPS.forEach(x => {
    markup += `<ellipse cx="${x}" cy="180" rx="70" ry="60" fill="url(#echo-relay-glow)"/><path d="M${x} 320V180" stroke="#4a514a" stroke-width="4"/><circle cx="${x}" cy="180" r="6" fill="#ffe7a8"/>`;
  });
  return markup;
}

const BACKGROUND_MARKUP = buildBackgroundSvg();

type Pt = [number, number];
const pt = ([x, y]: Pt, a: number, l: number): Pt => [
  x + Math.sin((a * Math.PI) / 180) * l,
  y + Math.cos((a * Math.PI) / 180) * l,
];
const line = (pts: Pt[], c: string, w: number) =>
  `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const book = (x: number, y: number) =>
  `<g transform="translate(${x} ${y}) rotate(-8)" style="filter:drop-shadow(0 0 9px #B6F20D)"><rect x="-4" y="-18" width="24" height="30" rx="3" fill="#B6F20D"/><path d="M2 -9H14M2 -2H14M2 5H10" stroke="#141F00" stroke-width="2"/></g>`;

function person({
  x,
  y = 232,
  dir = 1,
  shirt,
  pants,
  legs,
  arms,
  lean = 0,
  hold,
}: {
  x: number;
  y?: number;
  dir?: number;
  shirt: string;
  pants: string;
  legs: [[number, number], [number, number]];
  arms: [[number, number], [number, number]];
  lean?: number;
  hold?: boolean;
}) {
  const hip: Pt = [0, y];
  const sh = pt(hip, 180 - lean, 56);
  const head = pt(sh, 180 - lean, 26);
  const leg = ([a, c]: [number, number], col: string) => {
    const k = pt(hip, a, 44);
    const f = pt(k, c, 44);
    return line([hip, k, f], col, 15) + line([f, [f[0] + 13, f[1] + 1]], '#e8e8e2', 9);
  };
  const arm = ([a, c]: [number, number], col: string) => {
    const s = pt(sh, 0, 6);
    const e = pt(s, a, 31);
    const h = pt(e, c, 28);
    return { h, m: line([s, e], col, 13) + line([e, h], '#c68b62', 9) };
  };
  const A = arm(arms[0], shirt);
  const B = arm(arms[1], shirt);
  return `<g transform="translate(${x} 0) scale(${dir} 1)"><ellipse cy="322" rx="32" ry="5" fill="#000" opacity=".45"/><g opacity=".7">${A.m}${leg(legs[0], pants)}</g>${leg(legs[1], pants)}${line([hip, sh], shirt, 30)}${line([sh, head], '#b57c55', 9)}<circle cx="${head[0]}" cy="${head[1]}" r="16" fill="#c68b62"/><path d="M${head[0] - 17} ${head[1] + 3}a17 17 0 0 1 33 -9q-13 -1 -21 3z" fill="#1c130f"/><circle cx="${head[0] + 9}" cy="${head[1]}" r="2" fill="#1c130f"/>${B.m}${hold ? book(B.h[0], B.h[1]) : ''}</g>`;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => v * v * (3 - 2 * v);

function drawCampusRelayFrame(
  svg: SVGSVGElement,
  actors: SVGGElement,
  btnRefs: Array<HTMLButtonElement | null>,
  barRefs: Array<HTMLElement | null>,
  p: number,
  t: number,
  still: boolean,
) {
  const s = p < 0.2 ? 0 : p < 0.5 ? 1 : p < 0.74 ? 2 : 3;
  const go = ease(clamp((p - 0.2) / 0.3));
  const back = ease(clamp((p - 0.74) / 0.2));
  const x = 215 + 510 * (go - back);
  const moving = (s === 1 && go < 0.98 && go > 0.02) || (s === 3 && back < 0.98 && back > 0.02);
  const dir = s === 3 && back < 1 ? -1 : 1;
  const f = x / 28;
  const S = Math.sin(f);
  const C = Math.cos(f);
  const br = still ? 0 : Math.sin(t / 600);
  const stand = {
    legs: [
      [-7, -4],
      [8, 3],
    ] as [[number, number], [number, number]],
    arms: [
      [-8, 0],
      [10, 20],
    ] as [[number, number], [number, number]],
  };
  const run = {
    y: 228 + 6 * Math.abs(C),
    lean: 13,
    legs: [
      [-42 * S, -42 * S - 20 - 75 * Math.max(0, -C)],
      [42 * S, 42 * S - 20 - 75 * Math.max(0, C)],
    ] as [[number, number], [number, number]],
    arms: [
      [48 * S, 48 * S + 75],
      [28, 100],
    ] as [[number, number], [number, number]],
  };
  const given = p > 0.12;
  const done = p > 0.95;

  let out = person({
    x: 120,
    shirt: '#4b6b8a',
    pants: '#2c3440',
    ...stand,
    arms: [
      [-8, 0],
      !given || done ? [45, 90 + br] : [10, 20],
    ],
    hold: !given || done,
  });

  out += person({
    x,
    dir,
    shirt: '#B6F20D',
    pants: '#30352f',
    ...(moving ? run : { ...stand, arms: [[-8, 0], [30, 95]] }),
    hold: given && s !== 2 && !done,
  });

  const pen = s === 2 && !still ? Math.sin(t / 70) * 5 : 0;
  out += '<path d="M890 318V230M890 284H846M850 284V318" stroke="#4a514a" stroke-width="8" fill="none"/>';
  out += person({
    x: 860,
    y: 274,
    dir: -1,
    shirt: '#a4553f',
    pants: '#343a46',
    lean: 14,
    legs: [
      [82, 2],
      [92, 0],
    ],
    arms: [
      [30, 80],
      [42, 92 + pen],
    ],
  });

  out += '<path d="M745 250H835M758 250V320M822 250V320" stroke="#8a6a48" stroke-width="9"/><path d="M768 246V205L790 194" stroke="#92978F" stroke-width="4" fill="none"/><ellipse cx="800" cy="220" rx="50" ry="40" fill="url(#echo-relay-glow)"/>';

  if (s === 2) {
    out += book(793, 240);
    const w = clamp((p - 0.52) / 0.2);
    out += '<rect x="745" y="66" width="120" height="92" rx="8" fill="#F5F5F0"/>';
    for (let i = 0; i < 6; i++) {
      out += `<rect x="757" y="${80 + i * 12}" width="${96 * clamp(w * 6 - i)}" height="3" rx="1" fill="#27406b"/>`;
    }
  }

  if (p > 0.95) {
    out += '<g transform="translate(80 70)"><rect width="170" height="46" rx="12" fill="#143520" stroke="#22C55E"/><circle cx="26" cy="23" r="12" fill="#22C55E"/><path d="M20 23l4 4 8-9" stroke="#fff" stroke-width="3" fill="none"/><text x="48" y="28" fill="#86EFAC" font-family="monospace" font-weight="700" font-size="15">OTP verified</text></g>';
  }

  actors.innerHTML = out;

  const ratio = svg.clientHeight > 0 ? svg.clientWidth / svg.clientHeight : 2.5;
  const vw = Math.max(380, Math.min(1000, 360 * ratio));
  const focus = s === 2 ? 800 : x;
  svg.setAttribute(
    'viewBox',
    `${Math.max(0, Math.min(1000 - vw, focus - vw / 2))} ${vw < 600 ? 20 : 0} ${vw} 360`,
  );

  const thresholds = [0, 0.2, 0.5, 0.74, 1];
  STAGES.forEach((_, idx) => {
    const btn = btnRefs[idx];
    const bar = barRefs[idx];
    const active = idx === s;
    if (btn) {
      btn.style.background = active ? '#292D28' : '#171817';
      btn.style.borderColor = active ? '#B6F20D' : '#343834';
    }
    if (bar) {
      const fill = clamp((p - thresholds[idx]) / (thresholds[idx + 1] - thresholds[idx]));
      bar.style.transform = `scaleX(${fill})`;
    }
  });
}

export function CampusRelayStageCanvas({
  progressRef,
  onSelectStage,
  svgHeightClass = 'h-[clamp(200px,36svh,340px)]',
}: {
  progressRef: MutableRefObject<number>;
  onSelectStage: (stageTarget: number) => void;
  svgHeightClass?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const actorsRef = useRef<SVGGElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const barRefs = useRef<Array<HTMLElement | null>>([]);
  const smoothRef = useRef(0);

  useEffect(() => {
    const svg = svgRef.current;
    const actors = actorsRef.current;
    if (!svg || !actors) return;

    const mq = typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px)')
      : null;
    let rafId = 0;
    let lastTs = 0;

    const drawStatic = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      drawCampusRelayFrame(svg, actors, btnRefs.current, barRefs.current, 1, 0, true);
    };

    const loop = (t = 0) => {
      const dt = lastTs ? Math.min(0.05, Math.max(0.004, (t - lastTs) / 1000)) : 1 / 60;
      lastTs = t;
      const target = clamp(progressRef.current);
      const alpha = 1 - Math.exp(-dt * 14);
      smoothRef.current += (target - smoothRef.current) * alpha;
      if (Math.abs(target - smoothRef.current) < 0.0008) {
        smoothRef.current = target;
      }
      drawCampusRelayFrame(svg, actors, btnRefs.current, barRefs.current, smoothRef.current, t, false);
      rafId = window.requestAnimationFrame(loop);
    };

    const syncMode = () => {
      if (mq?.matches) {
        drawStatic();
      } else if (!rafId) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(loop);
      }
    };

    syncMode();
    mq?.addEventListener('change', syncMode);
    return () => {
      mq?.removeEventListener('change', syncMode);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [progressRef]);

  return (
    <div className="w-full">
      <svg
        ref={svgRef}
        className={`w-full ${svgHeightClass} border border-[#343834] rounded-[18px] block bg-[#0d100f]`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Manual travels from student to writer and back with OTP verification"
      >
        <defs>
          <linearGradient id="echo-relay-sky" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#070a0c" />
            <stop offset="1" stopColor="#182019" />
          </linearGradient>
          <radialGradient id="echo-relay-glow">
            <stop stopColor="#ffe7a8" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ffe7a8" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect x="-500" width="2000" height="400" fill="url(#echo-relay-sky)" />
        <g dangerouslySetInnerHTML={{ __html: BACKGROUND_MARKUP }} />
        <rect x="-500" y="320" width="2000" height="80" fill="#1b1e1c" />
        <path d="M-500 322H1500" stroke="#3b413b" strokeWidth="3" />
        <path d="M-500 350H1500" stroke="#343834" strokeWidth="3" strokeDasharray="30 26" />
        <g ref={actorsRef} />
      </svg>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 mt-3">
        {STAGES.map((stage, idx) => (
          <button
            key={stage.num}
            ref={el => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            onClick={() => onSelectStage(stage.target)}
            className="rounded-[12px] border border-[#343834] bg-[#171817] hover:bg-[#222522] p-2.5 sm:p-3 text-left transition-colors cursor-pointer min-h-[52px]"
          >
            <small className="block font-mono-code text-[10px] sm:text-[11px] font-semibold text-[#B6F20D]">
              {stage.num}
            </small>
            <span className="block font-headline text-[14px] sm:text-[16px] font-bold text-[#F5F5F0] mt-0.5">
              {stage.label}
            </span>
            <i
              ref={el => {
                barRefs.current[idx] = el;
              }}
              className="block h-[3px] bg-[#B6F20D] mt-2 origin-left scale-x-0 rounded-full"
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export function CampusRelaySection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const pinRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const actorsRef = useRef<SVGGElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const barRefs = useRef<Array<HTMLElement | null>>([]);
  const targetRef = useRef(0);
  const progressRef = useRef(0);
  const stillRef = useRef(false);

  useEffect(() => {
    const sec = sectionRef.current;
    const pin = pinRef.current;
    const svg = svgRef.current;
    const actors = actorsRef.current;
    if (!sec || !pin || !svg || !actors) return;

    const still = typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px)').matches;
    stillRef.current = still;

    if (still) {
      sec.style.height = 'auto';
    }

    const span = () => Math.max(1, sec.offsetHeight - pin.offsetHeight);
    const readScroll = () => {
      targetRef.current = clamp(-sec.getBoundingClientRect().top / span());
    };

    if (!still) {
      window.addEventListener('scroll', readScroll, { passive: true });
      window.addEventListener('resize', readScroll, { passive: true });
      readScroll();
    }

    let rafId = 0;
    const loop = (t = 0) => {
      progressRef.current += (targetRef.current - progressRef.current) * (still ? 1 : 0.09);
      if (Math.abs(targetRef.current - progressRef.current) < 0.001) {
        progressRef.current = targetRef.current;
      }
      drawCampusRelayFrame(svg, actors, btnRefs.current, barRefs.current, progressRef.current, t, still);
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (!still) {
        window.removeEventListener('scroll', readScroll);
        window.removeEventListener('resize', readScroll);
      }
    };
  }, []);

  const handleStageSelect = (stageTarget: number) => {
    const sec = sectionRef.current;
    const pin = pinRef.current;
    if (stillRef.current || !sec || !pin) {
      targetRef.current = stageTarget;
      return;
    }
    const secTop = sec.getBoundingClientRect().top + window.scrollY;
    const span = Math.max(1, sec.offsetHeight - pin.offsetHeight);
    window.scrollTo({
      top: secTop + stageTarget * span,
      behavior: 'smooth',
    });
  };

  return (
    <section
      id="echo-relay"
      ref={sectionRef}
      aria-labelledby="echo-relay-heading"
      className="bg-[#0A0A0A] text-[#F5F5F0] border-t border-b border-[#343834]"
      style={{ height: '380vh' }}
    >
      <div
        ref={pinRef}
        className="sticky max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
      >
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <div className="font-mono-code text-[11px] uppercase tracking-[0.14em] text-[#B6F20D] mb-1.5">
              LIVE CAMPUS RELAY · 02
            </div>
            <h2
              id="echo-relay-heading"
              className="font-headline text-[26px] sm:text-[32px] font-bold leading-tight text-[#F5F5F0] m-0"
            >
              How your manual <span className="text-[#B6F20D]">moves across campus.</span>
            </h2>
          </div>
          <span className="text-[12px] text-[#92978F] font-mono-code">
            Scroll or tap any stage
          </span>
        </div>

        <svg
          ref={svgRef}
          className="w-full h-[clamp(240px,46vh,400px)] border border-[#343834] rounded-[18px] block bg-[#0d100f]"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label="Manual travels from student to writer and back with OTP verification"
        >
          <defs>
            <linearGradient id="echo-relay-sky" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#070a0c" />
              <stop offset="1" stopColor="#182019" />
            </linearGradient>
            <radialGradient id="echo-relay-glow">
              <stop stopColor="#ffe7a8" stopOpacity="0.35" />
              <stop offset="1" stopColor="#ffe7a8" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect x="-500" width="2000" height="400" fill="url(#echo-relay-sky)" />
          <g dangerouslySetInnerHTML={{ __html: BACKGROUND_MARKUP }} />
          <rect x="-500" y="320" width="2000" height="80" fill="#1b1e1c" />
          <path d="M-500 322H1500" stroke="#3b413b" strokeWidth="3" />
          <path d="M-500 350H1500" stroke="#343834" strokeWidth="3" strokeDasharray="30 26" />
          <g ref={actorsRef} />
        </svg>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 mt-3">
          {STAGES.map((stage, idx) => (
            <button
              key={stage.num}
              ref={el => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              onClick={() => handleStageSelect(stage.target)}
              className="rounded-[12px] border border-[#343834] bg-[#171817] hover:bg-[#222522] p-3 text-left transition-colors cursor-pointer min-h-[56px]"
            >
              <small className="block font-mono-code text-[11px] font-semibold text-[#B6F20D]">
                {stage.num}
              </small>
              <span className="block font-headline text-[15px] sm:text-[16px] font-bold text-[#F5F5F0] mt-0.5">
                {stage.label}
              </span>
              <i
                ref={el => {
                  barRefs.current[idx] = el;
                }}
                className="block h-[3px] bg-[#B6F20D] mt-2 origin-left scale-x-0 rounded-full"
              />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
