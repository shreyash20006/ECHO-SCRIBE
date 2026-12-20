import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CampusRelayStageCanvas } from './CampusRelaySection';

const CSS = String.raw`
/* Root: do NOT put overflow-x:hidden on any ancestor of this, it breaks position:sticky. clip is safe. */
.es{--lime:#B8F20F;--bg:#0a0a0a;--card:#1b1d1a;--mut:#9a9a94;--es-nav:28px;background:var(--bg);color:#fff;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:clip}
html.native-android-shell .es{--es-nav:72px}
.es *{box-sizing:border-box}
.es-D{font-family:Anton,Impact,"Arial Narrow",sans-serif;text-transform:uppercase;line-height:.97;letter-spacing:.005em;margin:0;font-weight:400}
.es-scene{position:relative;height:var(--es-h,240vh)}
.es-stage{position:sticky;top:0;height:100vh;height:100svh;overflow:hidden;display:flex;flex-direction:column;justify-content:center;padding:calc(var(--es-nav,28px) + env(safe-area-inset-top,0px)) 6vw 28px;background:var(--bg)}
.es-hero-stage{padding-bottom:calc(52px + env(safe-area-inset-top,0px))}
.es-stage.es-static{position:relative;height:auto;min-height:0;padding-top:56px;padding-bottom:56px}
.es-lime{background:var(--lime);color:#0a0a0a;gap:12px;padding-top:clamp(18px,3svh,30px);padding-bottom:clamp(18px,3svh,30px)}
.es-wipe{position:absolute;inset:0;z-index:20;pointer-events:none;clip-path:circle(calc(var(--es-w,0) * 75vmax) at 50% 50%)}

.es-t{
  opacity:calc(var(--r,1) * (1 - var(--x,0)));
  transform:translate3d(
    calc((1 - var(--r,1)) * var(--dx,0px) + var(--x,0) * var(--ex,0px)),
    calc((1 - var(--r,1)) * var(--dy,0px) + var(--x,0) * var(--ey,0px)),
    0
  ) rotate(calc((1 - var(--r,1)) * var(--rot,0deg))) scale(calc(1 - (1 - var(--r,1)) * var(--s,0) + var(--x,0) * var(--xs,0)));
  will-change:transform,opacity;
}

.es-top{position:fixed;left:0;right:0;top:0;z-index:50;display:flex;justify-content:flex-end;align-items:center;padding:calc(14px + env(safe-area-inset-top,0px)) 6vw 14px;mix-blend-mode:difference;color:#fff;font-size:12px;letter-spacing:.2em;font-weight:800;pointer-events:none}
.es-eyebrow{font-size:12px;letter-spacing:.22em;font-weight:800;color:var(--mut);margin:0 0 18px}
.es-lime .es-eyebrow{color:#2b3a00}
.es-hero-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(280px,.85fr);gap:clamp(24px,4vw,56px);align-items:center;width:100%}
.es-hero-visual{position:relative;display:grid;place-items:center;min-height:372px;padding:24px 0}
.es-hero-card{width:min(350px,90%);height:304px;background:#141613;color:#f5f5f0;border:2px solid #2e322c;border-radius:18px;box-shadow:12px 12px 0 var(--lime);padding:20px;position:relative;z-index:2;transform:perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg)) rotate(2deg);transition:transform .24s cubic-bezier(.2,.8,.2,1),box-shadow .24s ease;overflow:hidden;background-image:radial-gradient(#2c302b .9px,transparent .9px);background-size:12px 12px}
.es-hc-top,.es-hc-bot{display:flex;align-items:center;justify-content:space-between;font-size:10px;font-weight:800;letter-spacing:.14em;color:#bdbdb6}
.es-hc-dot{width:10px;height:10px;border-radius:50%;background:var(--lime)}
.es-hc-line{height:2px;background:#2f342d;position:absolute;left:28px;right:32px;transform:rotate(-6deg)}
.es-hc-l1{top:94px}.es-hc-l2{top:128px;right:72px}.es-hc-l3{top:162px;right:48px}.es-hc-l4{top:196px;right:96px}
.es-hc-stamp{position:absolute;top:92px;left:50%;transform:translateX(-50%) rotate(-6deg);width:146px;height:116px;border:2px solid #0a0a0a;border-radius:12px;background:var(--lime);color:#0a0a0a;display:grid;place-content:center;text-align:center;font:32px/.92 Anton,Impact,sans-serif;box-shadow:6px 6px 0 #0a0a0a}
.es-hc-stamp span{font:700 18px Inter,sans-serif;position:absolute;right:-14px;top:-14px;color:var(--lime)}
.es-hc-bot{position:absolute;left:20px;right:20px;bottom:16px}
.es-hc-tag{position:absolute;z-index:5;font-size:10px;font-weight:800;letter-spacing:.14em;color:#d6dad0;background:#171817;border:1px solid #343834;border-radius:999px;padding:7px 12px;box-shadow:0 6px 16px rgba(0,0,0,.45)}
.es-hc-tag-top{top:0;right:2%}
.es-hc-tag-bot{left:2%;bottom:0}
.es-h1{font-size:clamp(46px,min(9.5vw,12.2svh),128px);line-height:.94}
.es-h2{font-size:clamp(40px,min(8.4vw,11.5svh),116px);line-height:.98}
.es-ln{display:block}
.es-lm{color:var(--lime)}
.es-sub{max-width:500px;color:#bdbdb6;font-size:clamp(15px,1.9vw,18px);line-height:1.55;margin:16px 0 0}
.es-btns{display:flex;gap:18px;align-items:center;margin-top:20px;flex-wrap:wrap}
.es-btn{background:var(--lime);color:#000;font-weight:800;border-radius:16px;padding:16px 22px;border:2px solid #333;font-size:16px;cursor:pointer;display:inline-flex;align-items:center;min-height:48px;text-decoration:none;transition:transform .16s cubic-bezier(.2,.8,.2,1),box-shadow .16s ease,background-color .16s ease}
.es-btn:hover{transform:translate(-1px,-1px);box-shadow:4px 4px 0 #333}
.es-btn:active{transform:translate(1px,1px) scale(.985);box-shadow:1px 1px 0 #333}
.es-lnk{font-weight:800;border-bottom:2px solid currentColor;padding:8px 0 6px;min-height:44px;display:inline-flex;align-items:center;cursor:pointer;color:inherit;text-decoration:none;background:none;border-top:0;border-left:0;border-right:0;transition:opacity .16s ease,transform .16s ease}
.es-lnk:hover{opacity:.82;transform:translateX(2px)}
.es-lnk:active{transform:scale(.98)}

/* marquee rows sit in normal flow, so they can never overlap the heading */
.es-mq{position:relative;flex:none;margin:0 -6vw;white-space:nowrap;font-size:clamp(28px,5.2vw,68px);line-height:1.05;will-change:transform}
.es-mq-top{transform:translate3d(calc(var(--p,0) * -28%),0,0);margin-bottom:auto}
.es-mq-bot{transform:translate3d(calc(-28% + var(--p,0) * 28%),0,0);order:3;margin-top:auto;opacity:.35}
.es-mq span{margin:0 .35em;display:inline-block}
.es-lime-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(240px,.8fr);gap:clamp(20px,4vw,52px);align-items:center;width:100%}
.es-lime-specs{display:flex;flex-direction:column;gap:10px}
.es-lime-spec{background:#0a0a0a;color:#f5f5f0;border:2px solid #0a0a0a;border-radius:14px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:14px;box-shadow:4px 4px 0 rgba(10,10,10,.2);transition:transform .18s ease,box-shadow .18s ease}
@media(hover:hover){.es-lime-spec:hover{transform:translate(-1px,-2px);box-shadow:6px 6px 0 rgba(10,10,10,.28)}}
.es-lime-spec b{font-family:Anton,Impact,sans-serif;font-size:24px;color:var(--lime);font-weight:400;line-height:1}
.es-lime-spec strong{display:block;font-size:14px;font-weight:800;letter-spacing:.01em}
.es-lime-spec small{display:block;font-size:12px;color:#b8b8b0;margin-top:2px}
.es-hl{display:inline-block;background:#0a0a0a;color:var(--lime);padding:.08em .16em .06em;line-height:.98;margin-top:.12em}
.es-p2{max-width:480px;font-weight:600;font-size:clamp(15px,2.2vw,19px);line-height:1.5;margin-top:22px}

.es-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:26px}
.es-card{background:var(--card);border:1px solid #2e302c;border-radius:22px;padding:20px;min-height:200px;display:flex;flex-direction:column;justify-content:flex-end;transition:border-color .2s ease,box-shadow .2s ease}
@media(hover:hover){.es-card:hover{border-color:#52594b;box-shadow:0 12px 28px rgba(0,0,0,.35)}}
.es-card small{font-size:11px;letter-spacing:.2em;font-weight:800;color:var(--mut)}
.es-ic{width:44px;height:44px;background:var(--lime);color:#000;display:grid;place-items:center;font-size:22px;margin:14px 0 auto;border-radius:10px}
.es-card h3{font-size:clamp(24px,3vw,34px);margin:18px 0 8px}
.es-card p{margin:0;color:#bdbdb6;font-size:14px;line-height:1.45}

.es-steps{display:grid;grid-template-columns:1fr 1.2fr;gap:5vw;align-items:center}
.es-st{display:flex;gap:18px;border-top:1px solid #2e302c;padding:20px 0}
.es-st b{font-family:Anton,Impact,sans-serif;font-size:34px;color:var(--lime);font-weight:400;line-height:1}
.es-st h4{margin:0 0 6px;font-size:19px}
.es-st p{margin:0;color:#bdbdb6;font-size:14px;line-height:1.5}
.es-done{color:rgb(calc(255 - var(--es-done,0) * 71),calc(255 - var(--es-done,0) * 13),calc(255 - var(--es-done,0) * 240))}

.es-relay-head{margin-bottom:14px}
.es-relay-head h3{font-size:clamp(26px,4.5vw,52px);margin-top:4px}

.es-why{display:grid;grid-template-columns:1fr 1fr;gap:5vw;align-items:center}
.es-why .es-h2{font-size:clamp(38px,min(6.8vw,9.2svh),92px);line-height:.98}
.es-frame{position:relative;background:#121411;border:1.5px solid #343834;padding:clamp(24px,4vw,48px) clamp(20px,3.8vw,44px) 24px;box-shadow:8px 8px 0 var(--lime);border-radius:16px}
.es-frame .es-D{font-size:clamp(34px,5.6vw,74px);line-height:1.02}
.es-frame small{display:block;margin-top:18px;font-size:11px;letter-spacing:.18em;font-weight:800;color:var(--mut)}

.es-panel{
  background:var(--lime);
  color:#0a0a0a;
  padding:clamp(32px,6.5vw,84px) clamp(24px,5.5vw,72px);
  border-radius:calc(28px + (1 - var(--es-cta,1)) * 56px);
  transform:scale(calc(.62 + .38 * var(--es-cta,1)));
  transform-origin:center;
  will-change:transform,border-radius;
}
.es-panel .es-D{font-size:clamp(50px,12vw,160px)}
.es-panel .es-btn{background:#0a0a0a;color:var(--lime)}
.es-panel .es-lnk{color:#0a0a0a}

.es-static .es-t{opacity:1!important;transform:none!important}
.es-static .es-mq-top,.es-static .es-mq-bot{transform:none}
.es-static .es-panel{transform:none;border-radius:28px}
.es-static .es-done{color:#B8F20F}

@media(max-width:960px){
  .es-hero-grid,.es-lime-grid{grid-template-columns:minmax(0,1.1fr) minmax(220px,.9fr);gap:20px}
  .es-hero-visual{min-height:328px}
  .es-hero-card{width:min(280px,94%);height:268px}
  .es-hc-stamp{top:78px;width:128px;height:102px;font-size:28px}
  .es-lime-spec{padding:11px 13px}
}
@media(max-width:640px){
  .es-hero-grid,.es-lime-grid{grid-template-columns:1fr}
  .es-hero-visual,.es-lime-specs{display:none}
}
@media(max-width:760px){
  .es-scene{height:max(145svh,calc(var(--es-h,240vh) * 0.52))}
  .es-h1{font-size:clamp(46px,13.5vw,76px)}
  .es-why .es-h2{font-size:clamp(40px,11vw,60px)}
  .es-stage{padding:calc(var(--es-nav,32px) + env(safe-area-inset-top,0px)) 5vw 20px}
  .es-hero-stage{justify-content:flex-start;padding-top:clamp(36px,7svh,64px)}
  .es-mq{font-size:clamp(24px,7vw,34px)}
  .es-cards{grid-template-columns:1fr;gap:10px;margin-top:16px}
  .es-card{min-height:0;display:grid;grid-template-columns:40px minmax(0,1fr);gap:8px 12px;align-items:center;padding:14px 16px;border-radius:16px}
  .es-ic{margin:0;flex:none;width:40px;height:40px;font-size:19px}
  .es-card h3{margin:0;font-size:21px;line-height:1.05}
  .es-card small{display:none}
  .es-card p{grid-column:1 / -1;font-size:13px;line-height:1.45}
  .es-steps,.es-why{grid-template-columns:1fr;gap:18px}
  .es-st{padding:12px 0}
  .es-st b{font-size:28px}
  .es-st h4{font-size:17px}
  .es-frame{padding:22px 18px 16px}
  .es-frame .es-D{font-size:clamp(34px,11vw,54px)}
  .es-why .es-sub{font-size:14px;margin-top:12px}
  .es-sub{font-size:14px;margin-top:14px}
  .es-btns{margin-top:18px;gap:14px}
  .es-btn{padding:14px 18px;font-size:15px}
  .es-static .es-scene{height:auto}
  .es-stage.es-static{padding-top:38px;padding-bottom:38px}
  .es-stage.es-static.es-lime{padding-top:32px;padding-bottom:32px;gap:10px}
  .es-static .es-mq{display:none}
  .es-btn,.es-lnk,.es-card,.es-lime-spec,.es-hero-card{transition:none!important}
}
`;

export type StoryLinks = { order?: string; how?: string; writer?: string; start?: string };
const LinksCtx = createContext<{ links: StoryLinks; onAnchor: (href: string) => void }>({
  links: {},
  onAnchor: () => {},
});

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function cubicEase065(x: number): number {
  const t = clamp01(x);
  // Exact Newton-Raphson solver for cubic-bezier(0.65, 0, 0.35, 1)
  let u = t;
  for (let i = 0; i < 6; i++) {
    const cx = 3 * 0.65 * u * (1 - u) * (1 - u) + 3 * 0.35 * u * u * (1 - u) + u * u * u;
    const dx = 3 * 0.65 * (1 - u) * (1 - u) + 6 * (0.35 - 0.65) * u * (1 - u) + 3 * (1 - 0.35) * u * u;
    if (Math.abs(dx) < 1e-6) break;
    u = clamp01(u - (cx - t) / dx);
  }
  return u * u * (3 - 2 * u);
}

type Range = [number, number];
type Len = number | string;
const uLen = (v: Len) => (typeof v === 'number' ? `${v}px` : v);

function Btns({ main, alt }: { main: [string, keyof StoryLinks]; alt: [string, keyof StoryLinks] }) {
  const { links, onAnchor } = useContext(LinksCtx);
  const renderAction = (label: string, key: keyof StoryLinks, cls: string) => {
    const to = links[key] || '#';
    if (to.startsWith('#')) {
      return (
        <a
          className={cls}
          href={to}
          onClick={e => {
            e.preventDefault();
            onAnchor(to);
          }}
        >
          {label}
        </a>
      );
    }
    return (
      <Link className={cls} to={to}>
        {label}
      </Link>
    );
  };
  return (
    <>
      {renderAction(main[0], main[1], 'es-btn')}
      {renderAction(alt[0], alt[1], 'es-lnk')}
    </>
  );
}

type RProps = {
  r?: Range;
  x?: Range;
  dx?: Len;
  dy?: Len;
  ex?: Len;
  ey?: Len;
  rot?: number;
  s?: number;
  xs?: number;
  as?: 'div' | 'span' | 'p' | 'small' | 'b';
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
};

function R({
  r,
  x,
  dx = 0,
  dy = 0,
  ex = 0,
  ey = 0,
  rot = 0,
  s = 0,
  xs = 0,
  as = 'div',
  className = '',
  style,
  children,
}: RProps) {
  const Tag = as;
  const vars: Record<string, string> = {
    '--dx': uLen(dx),
    '--dy': uLen(dy),
    '--ex': uLen(ex),
    '--ey': uLen(ey),
    '--rot': `${rot}deg`,
    '--s': String(s),
    '--xs': String(xs),
  };

  return (
    <Tag
      className={`es-t${className ? ` ${className}` : ''}`}
      data-es-r={r ? `${r[0]},${r[1]}` : undefined}
      data-es-x={x ? `${x[0]},${x[1]}` : undefined}
      style={{ ...vars, ...style }}
    >
      {children}
    </Tag>
  );
}

function Wipe({ r, color }: { r: Range; color: string }) {
  return <div className="es-wipe" data-es-wipe={`${r[0]},${r[1]}`} style={{ background: color }} />;
}

const ROW1 = [
  'Student powered',
  'Campus ready',
  'Ideas to ink',
  'Your work, your way',
  'Made for students',
  'Student powered',
  'Campus ready',
  'Ideas to ink',
];

const ROW2 = [
  'Built on campus',
  'Student powered',
  'Campus ready',
  'Ideas to ink',
  'Made for students',
  'Built on campus',
  'Student powered',
  'Campus ready',
];

/**
 * Scroll-driven editorial homepage story from Hero through "Ready when you are." CTA.
 * Zero extra dependencies: pure React + GPU CSS variables driven by requestAnimationFrame.
 */
export default function ScrollStory({
  links = {},
  showCounter = false,
}: {
  links?: StoryLinks;
  showCounter?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const heroCardRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLElement>(null);
  const relaySceneRef = useRef<HTMLElement>(null);
  const relayProgressRef = useRef(0);
  const [active, setActive] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px)').matches
  ));

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const wheelCancelRef = useRef<(() => void) | null>(null);

  const scrollToSceneProgress = (section: HTMLElement | null, targetProgress: number) => {
    if (!section || typeof window === 'undefined') return;
    wheelCancelRef.current?.();
    if (reducedMotion) {
      section.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const secTop = section.getBoundingClientRect().top + window.scrollY;
    const span = Math.max(1, section.offsetHeight - window.innerHeight);
    window.scrollTo({
      top: Math.max(0, secTop + clamp01(targetProgress) * span),
      behavior: 'smooth',
    });
  };

  const handleAnchor = (href: string) => {
    if (href === '#how-it-works') {
      scrollToSceneProgress(stepsRef.current, 0.58);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash !== '#how-it-works') return;
    const timer = window.setTimeout(() => {
      scrollToSceneProgress(stepsRef.current, 0.58);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [reducedMotion]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return undefined;

    const scenes = Array.from(root.querySelectorAll<HTMLElement>('.es-scene'));
    const parseRange = (raw?: string): Range | null => {
      if (!raw) return null;
      const [a, b] = raw.split(',').map(Number);
      return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
    };

    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-es-r],[data-es-x]')).map(el => ({
      el,
      scene: el.closest<HTMLElement>('.es-scene'),
      r: parseRange(el.dataset.esR),
      x: parseRange(el.dataset.esX),
    }));
    const wipes = Array.from(root.querySelectorAll<HTMLElement>('[data-es-wipe]')).map(el => ({
      el,
      scene: el.closest<HTMLElement>('.es-scene'),
      r: parseRange(el.dataset.esWipe),
    }));
    const dones = Array.from(root.querySelectorAll<HTMLElement>('[data-es-done]')).map(el => ({
      el,
      scene: el.closest<HTMLElement>('.es-scene'),
      r: parseRange(el.dataset.esDone),
    }));
    const ctas = Array.from(root.querySelectorAll<HTMLElement>('[data-es-cta]')).map(el => ({
      el,
      scene: el.closest<HTMLElement>('.es-scene'),
      r: parseRange(el.dataset.esCta),
    }));

    const computeRange = (p: number, range: Range) => {
      const span = range[1] - range[0];
      if (span <= 0) return p >= range[1] ? 1 : 0;
      return cubicEase065((p - range[0]) / span);
    };

    const sceneMetrics: Array<{ el: HTMLElement; top: number; span: number; target: number; smooth: number }> = scenes.map(el => ({
      el,
      top: 0,
      span: 1,
      target: 0,
      smooth: 0,
    }));
    const metricByEl = new Map(sceneMetrics.map(m => [m.el, m]));

    const measure = () => {
      const vh = window.innerHeight || 800;
      const sy = window.scrollY;
      for (const m of sceneMetrics) {
        m.top = m.el.getBoundingClientRect().top + sy;
        m.span = Math.max(1, m.el.offsetHeight - vh);
      }
    };

    let lastActive = -1;
    const paint = (snap = false) => {
      const vh = window.innerHeight || 800;
      const sy = window.scrollY;
      let currentIdx = 0;

      for (let i = 0; i < sceneMetrics.length; i++) {
        const m = sceneMetrics[i];
        const p = reducedMotion ? 1 : clamp01((sy - m.top) / m.span);
        m.target = p;
        if (snap) m.smooth = p;
        m.el.style.setProperty('--p', m.smooth.toFixed(4));
        const viewTop = m.top - sy;
        if (viewTop <= vh * 0.5 && viewTop + m.span + vh > vh * 0.5) {
          currentIdx = i;
        }
      }

      if (showCounter && currentIdx !== lastActive) {
        lastActive = currentIdx;
        setActive(currentIdx);
      }

      if (relaySceneRef.current) {
        const rm = metricByEl.get(relaySceneRef.current);
        relayProgressRef.current = reducedMotion ? 1 : (rm?.target ?? 0);
      }

      for (const it of items) {
        const p = it.scene ? (metricByEl.get(it.scene)?.smooth ?? 0) : 0;
        if (it.r) {
          it.el.style.setProperty('--r', reducedMotion ? '1' : computeRange(p, it.r).toFixed(4));
        }
        if (it.x) {
          it.el.style.setProperty('--x', reducedMotion ? '0' : computeRange(p, it.x).toFixed(4));
        }
      }

      for (const w of wipes) {
        const p = w.scene ? (metricByEl.get(w.scene)?.smooth ?? 0) : 0;
        if (w.r) {
          w.el.style.setProperty('--es-w', reducedMotion ? '0' : computeRange(p, w.r).toFixed(4));
        }
      }

      for (const d of dones) {
        const p = d.scene ? (metricByEl.get(d.scene)?.smooth ?? 0) : 0;
        if (d.r) {
          d.el.style.setProperty('--es-done', reducedMotion ? '1' : computeRange(p, d.r).toFixed(4));
        }
      }

      for (const c of ctas) {
        const p = c.scene ? (metricByEl.get(c.scene)?.smooth ?? 0) : 0;
        if (c.r) {
          const val = reducedMotion ? 1 : computeRange(p, c.r);
          c.el.style.setProperty('--es-cta', val.toFixed(4));
        }
      }
    };

    let animRaf = 0;
    let lastTs = 0;
    let wheelActive = false;
    let wheelTargetY = window.scrollY;
    let wheelCurrentY = window.scrollY;
    let applyingWheelAt = 0;

    const cancelWheel = () => {
      wheelActive = false;
    };
    wheelCancelRef.current = cancelWheel;

    const tick = (ts: number) => {
      animRaf = 0;
      const dt = lastTs ? Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000)) : 1 / 60;
      lastTs = ts;

      if (wheelActive) {
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - (window.innerHeight || 800));
        wheelTargetY = Math.max(0, Math.min(maxScroll, wheelTargetY));
        const wheelAlpha = 1 - Math.exp(-dt * 12);
        wheelCurrentY += (wheelTargetY - wheelCurrentY) * wheelAlpha;
        if (Math.abs(wheelTargetY - wheelCurrentY) < 0.6) {
          wheelCurrentY = wheelTargetY;
          wheelActive = false;
        }
        applyingWheelAt = performance.now();
        window.scrollTo({ top: wheelCurrentY, behavior: 'instant' as ScrollBehavior });
      }

      const sy = window.scrollY;
      const progressAlpha = 1 - Math.exp(-dt * 16);
      let stillMoving = wheelActive;

      for (const m of sceneMetrics) {
        m.target = reducedMotion ? 1 : clamp01((sy - m.top) / m.span);
        const diff = m.target - m.smooth;
        if (Math.abs(diff) < 0.0004) {
          m.smooth = m.target;
        } else {
          m.smooth += diff * progressAlpha;
          stillMoving = true;
        }
      }

      paint(false);

      if (stillMoving) {
        animRaf = window.requestAnimationFrame(tick);
      } else {
        lastTs = 0;
      }
    };

    const ensureLoop = () => {
      if (!animRaf) {
        animRaf = window.requestAnimationFrame(tick);
      }
    };

    const onScroll = () => {
      if (wheelActive && performance.now() - applyingWheelAt > 48 && Math.abs(window.scrollY - wheelCurrentY) > 16) {
        wheelActive = false;
      }
      ensureLoop();
    };

    const onResize = () => {
      cancelWheel();
      measure();
      paint(true);
    };

    const onWheel = (e: WheelEvent) => {
      if (reducedMotion || e.ctrlKey || e.defaultPrevented) return;
      // Ignore fine precision trackpad small increments and horizontal gestures
      const isLineMode = e.deltaMode === 1;
      const isPageMode = e.deltaMode === 2;
      if (!isLineMode && !isPageMode && Math.abs(e.deltaY) < 32) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      let node = e.target as HTMLElement | null;
      while (node && node !== document.body) {
        const st = window.getComputedStyle(node);
        if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 2) {
          return;
        }
        node = node.parentElement;
      }

      e.preventDefault();
      const pxDelta = isLineMode ? e.deltaY * 34 : isPageMode ? e.deltaY * (window.innerHeight * 0.85) : e.deltaY;
      if (!wheelActive) {
        wheelCurrentY = window.scrollY;
        wheelTargetY = wheelCurrentY;
        wheelActive = true;
      }
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - (window.innerHeight || 800));
      wheelTargetY = Math.max(0, Math.min(maxScroll, wheelTargetY + pxDelta));
      ensureLoop();
    };

    measure();
    paint(true);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        measure();
        paint(false);
      });
      ro.observe(root);
    }

    if (!reducedMotion) {
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onResize, { passive: true });
      window.addEventListener('wheel', onWheel, { passive: false });
      window.addEventListener('mousedown', cancelWheel, { passive: true });
      window.addEventListener('touchstart', cancelWheel, { passive: true });
      window.addEventListener('keydown', cancelWheel, { passive: true });
    }
    return () => {
      wheelCancelRef.current = null;
      if (animRaf) window.cancelAnimationFrame(animRaf);
      ro?.disconnect();
      if (!reducedMotion) {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('wheel', onWheel);
        window.removeEventListener('mousedown', cancelWheel);
        window.removeEventListener('touchstart', cancelWheel);
        window.removeEventListener('keydown', cancelWheel);
      }
    };
  }, [reducedMotion, showCounter]);

  const stageClass = (lime = false) =>
    `es-stage${lime ? ' es-lime' : ''}${reducedMotion ? ' es-static' : ''}`;

  const stepsItems: Array<[string, string, string, Range]> = [
    ['01', 'Tell us what you need', 'Choose your course, manual type, timeline and pickup details.', [0.02, 0.2]],
    ['02', 'Review your estimate', 'Share reference material and see an estimate before you submit.', [0.14, 0.32]],
    ['03', 'Confirm the final quote', 'We confirm scope and pricing with you before any work starts.', [0.26, 0.45]],
  ];

  return (
    <LinksCtx.Provider value={{ links, onAnchor: handleAnchor }}>
      <div ref={rootRef} className={`es${reducedMotion ? ' es-static' : ''}`}>
        <style>{CSS}</style>
        {showCounter && (
          <div className="es-top">
            <span>{`0${active + 1} / 07`}</span>
          </div>
        )}

        {/* 1. HERO */}
        <section className="es-scene" style={{ '--es-h': reducedMotion ? 'auto' : '155vh' } as CSSProperties}>
          <div className={`${stageClass()}${reducedMotion ? '' : ' es-hero-stage'}`}>
            <R x={[0.38, 0.78]} xs={0.25} ey={-40} className="es-hero-grid">
              <div>
                <p className="es-eyebrow">● CAMPUS SERVICE, REIMAGINED</p>
                <h1 className="es-D es-h1">
                  <span className="es-ln">Skip the</span>
                  <span className="es-ln">Writing.</span>
                  <span className="es-ln es-lm">Or get paid</span>
                  <span className="es-ln">for it.</span>
                </h1>
                <p className="es-sub">
                  A student-powered campus service for handwritten manuals, dependable handovers, and flexible work that fits your semester.
                </p>
                <div className="es-btns">
                  <Btns main={['Order a manual ↗', 'order']} alt={['How it works →', 'how']} />
                </div>
              </div>
              <div
                className="es-hero-visual"
                aria-hidden="true"
                onPointerMove={e => {
                  if (reducedMotion || e.pointerType === 'touch' || !heroCardRef.current) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
                  const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
                  heroCardRef.current.style.setProperty('--rx', `${(-ny * 8).toFixed(2)}deg`);
                  heroCardRef.current.style.setProperty('--ry', `${(nx * 10).toFixed(2)}deg`);
                }}
                onPointerLeave={() => {
                  if (!heroCardRef.current) return;
                  heroCardRef.current.style.setProperty('--rx', '0deg');
                  heroCardRef.current.style.setProperty('--ry', '0deg');
                }}
              >
                <div className="es-hc-tag es-hc-tag-top">MADE FOR CAMPUS LIFE</div>
                <div ref={heroCardRef} className="es-hero-card">
                  <div className="es-hc-top">
                    <span>FIELD NOTE / 001</span>
                    <span className="es-hc-dot" />
                  </div>
                  <div className="es-hc-line es-hc-l1" />
                  <div className="es-hc-line es-hc-l2" />
                  <div className="es-hc-line es-hc-l3" />
                  <div className="es-hc-line es-hc-l4" />
                  <div className="es-hc-stamp">ECHO<br />SCRIBE<span>✳</span></div>
                  <div className="es-hc-bot">
                    <span>YOUR SEMESTER, UNSTUCK.</span>
                    <span>↘</span>
                  </div>
                </div>
                <div className="es-hc-tag es-hc-tag-bot">STUDENT POWERED · VERIFIED HANDOVERS</div>
              </div>
            </R>
            {!reducedMotion && <Wipe r={[0.68, 1]} color="#B8F20F" />}
          </div>
        </section>

        {/* 2. LIME FLIP */}
        <section className="es-scene" style={{ '--es-h': reducedMotion ? 'auto' : '140vh' } as CSSProperties}>
          <div className={stageClass(true)}>
            <div className="es-mq es-mq-top es-D" aria-hidden="true">
              {ROW1.map((t, idx) => <span key={`${t}-${idx}`}>{t} ✳</span>)}
            </div>
            <div className="es-lime-grid">
              <div>
                <p className="es-eyebrow">THE ECHO WAY / 01</p>
                <h2 className="es-D es-h2">
                  <R as="span" r={[-0.15, 0.08]} dx="-40vw" className="es-ln">More time for</R>
                  <R as="span" r={[0.02, 0.22]} dx="40vw" className="es-ln">
                    <span className="es-hl">What matters.</span>
                  </R>
                </h2>
                <R as="p" r={[0.05, 0.24]} dy={20} className="es-p2">
                  Good support should feel straightforward. Pick the service you need, see what happens next, and keep every step in one place.
                </R>
              </div>
              <R r={[0.08, 0.28]} dy={24} className="es-lime-specs" aria-hidden="true">
                <div className="es-lime-spec">
                  <div>
                    <strong>Handwritten to spec</strong>
                    <small>Coursework &amp; practical manuals written neatly</small>
                  </div>
                  <b>01</b>
                </div>
                <div className="es-lime-spec">
                  <div>
                    <strong>Quote before work starts</strong>
                    <small>Clear estimate &amp; confirmed final scope upfront</small>
                  </div>
                  <b>02</b>
                </div>
                <div className="es-lime-spec">
                  <div>
                    <strong>Tracked campus handovers</strong>
                    <small>Pickup, writer progress &amp; OTP delivery updates</small>
                  </div>
                  <b>03</b>
                </div>
              </R>
            </div>
            <div className="es-mq es-mq-bot es-D" aria-hidden="true">
              {ROW2.map((t, idx) => <span key={`${t}-${idx}`}>{t} ✳</span>)}
            </div>
            {!reducedMotion && <Wipe r={[0.76, 1]} color="#0a0a0a" />}
          </div>
        </section>

        {/* 3. SERVICES */}
        <section className="es-scene" style={{ '--es-h': reducedMotion ? 'auto' : '155vh' } as CSSProperties}>
          <div className={stageClass()}>
            <R x={[0.84, 1]} ey={-60}>
              <R as="p" r={[-0.15, 0.04]} className="es-eyebrow">WHAT WE DO</R>
              <R r={[-0.15, 0.06]} dy={50}>
                <h2 className="es-D" style={{ fontSize: 'clamp(40px,8vw,100px)' }}>
                  Three ways we <span className="es-lm">help</span>
                </h2>
              </R>
              <div className="es-cards">
                <R r={[0, 0.22]} dx="-40vw" rot={-12} s={0.3} className="es-card">
                  <small>01 — SERVICES</small>
                  <div className="es-ic" aria-hidden="true">▤</div>
                  <h3 className="es-D">Handwritten manuals</h3>
                  <p>Clear, careful writing that keeps your coursework moving.</p>
                </R>
                <R r={[0.08, 0.3]} dy="40vh" rot={7} s={0.3} className="es-card">
                  <small>02 — SERVICES</small>
                  <div className="es-ic" aria-hidden="true">⇄</div>
                  <h3 className="es-D">Campus handovers</h3>
                  <p>A coordinated pickup and return, with each handover tracked.</p>
                </R>
                <R r={[0.16, 0.38]} dx="40vw" rot={12} s={0.3} className="es-card">
                  <small>03 — SERVICES</small>
                  <div className="es-ic" aria-hidden="true">☺</div>
                  <h3 className="es-D">Student writers</h3>
                  <p>A flexible way to put your subject knowledge to work.</p>
                </R>
              </div>
            </R>
          </div>
        </section>

        {/* 4. STEPS (anchored at #how-it-works) */}
        <section
          id="how-it-works"
          ref={stepsRef}
          className="es-scene"
          style={{ '--es-h': reducedMotion ? 'auto' : '160vh' } as CSSProperties}
        >
          <div className={stageClass()}>
            <R x={[0.86, 1]} ey={-60} className="es-steps">
              <div>
                <R as="p" r={[-0.15, 0.04]} className="es-eyebrow">NO GUESSWORK / JUST NEXT STEPS</R>
                <h2 className="es-D es-h2">
                  <R as="span" r={[-0.15, 0.08]} dy={60} className="es-ln">From request</R>
                  <R as="span" r={[-0.04, 0.16]} dy={60} className="es-ln">
                    to <span className="es-done" data-es-done="0.28,0.52">Done.</span>
                  </R>
                </h2>
              </div>
              <div>
                {stepsItems.map(([n, t, d, r]) => (
                  <R key={n} r={r} dx={70} className="es-st">
                    <b>{n}</b>
                    <div>
                      <h4>{t}</h4>
                      <p>{d}</p>
                    </div>
                  </R>
                ))}
              </div>
            </R>
          </div>
        </section>

        {/* 5. RELAY (preserves CampusRelaySection character illustration inside scroll story) */}
        <section
          id="echo-relay"
          ref={relaySceneRef}
          className="es-scene"
          style={{ '--es-h': reducedMotion ? 'auto' : '170vh' } as CSSProperties}
        >
          <div className={stageClass()}>
            <R x={[0.9, 1]} ey={-50}>
              <div className="es-relay-head">
                <p className="es-eyebrow es-lm" style={{ marginBottom: 6 }}>LIVE CAMPUS RELAY · 02</p>
                <h3 className="es-D">
                  How your manual <span className="es-lm">moves across campus.</span>
                </h3>
              </div>
              <CampusRelayStageCanvas
                progressRef={relayProgressRef}
                onSelectStage={target => scrollToSceneProgress(relaySceneRef.current, target)}
              />
            </R>
          </div>
        </section>

        {/* 6. WHY */}
        <section className="es-scene" style={{ '--es-h': reducedMotion ? 'auto' : '145vh' } as CSSProperties}>
          <div className={stageClass()}>
            <R x={[0.86, 1]} ey={-60} className="es-why">
              <div>
                <p className="es-eyebrow">WHY ECHO / 03</p>
                <h2 className="es-D es-h2">
                  <R as="span" r={[-0.15, 0.08]} dy={60} className="es-ln">Made for the</R>
                  <R as="span" r={[-0.04, 0.16]} dy={60} className="es-ln">In-between.</R>
                </h2>
                <R as="p" r={[0.1, 0.24]} dy={30} className="es-sub">
                  The packed weeks, the practicals, the commute, the deadlines bunch up. ECHO is designed around the real rhythm of student life.
                </R>
              </div>
              <R r={[0.05, 0.28]} rot={5} s={0.25} dy={60} className="es-frame">
                <R r={[0.16, 0.32]} s={0.4} className="es-D es-lm">Less chaos.</R>
                <R r={[0.26, 0.42]} s={0.4} className="es-D">More momentum.</R>
                <R as="small" r={[0.32, 0.48]}>ECHO SCRIBE / CAMPUS SERVICE</R>
              </R>
            </R>
          </div>
        </section>

        {/* 7. CTA */}
        <section className="es-scene" style={{ '--es-h': reducedMotion ? 'auto' : '130vh' } as CSSProperties}>
          <div className={stageClass()}>
            <div className="es-panel" data-es-cta="-0.1,0.36">
              <p className="es-eyebrow" style={{ color: '#2b3a00' }}>YOUR SEMESTER, YOUR CALL</p>
              <R r={[0.04, 0.32]} s={0.3} className="es-D">
                Ready when
                <br />
                you are.
              </R>
              <R r={[0.18, 0.42]} dy={22} className="es-btns">
                <Btns main={['Get started ↗', 'start']} alt={['Become a writer →', 'writer']} />
              </R>
            </div>
          </div>
        </section>
      </div>
    </LinksCtx.Provider>
  );
}
