import { useEffect, useRef } from 'react';

export function LoginBackdrop3D() {
  const sceneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;

    let raf = 0;
    let lastX = window.innerWidth / 2;
    let lastY = window.innerHeight / 2;

    const flush = () => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const nx = (lastX / w - 0.5) * 2;
      const ny = (lastY / h - 0.5) * 2;
      scene.style.setProperty('--echo-px', nx.toFixed(3));
      scene.style.setProperty('--echo-py', ny.toFixed(3));
      scene.style.setProperty('--echo-glow-x', `${lastX}px`);
      scene.style.setProperty('--echo-glow-y', `${lastY}px`);
      raf = 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!raf) raf = window.requestAnimationFrame(flush);
    };

    const onPointerLeave = () => {
      scene.style.setProperty('--echo-px', '0');
      scene.style.setProperty('--echo-py', '0');
      scene.style.setProperty('--echo-glow-x', '50vw');
      scene.style.setProperty('--echo-glow-y', '50vh');
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <div ref={sceneRef} className="echo-login-scene" aria-hidden="true">
      <div className="echo-login-photo" />
      <div className="echo-login-center-safe" />
      <div className="echo-login-shade" />
      <span className="echo-login-dust echo-login-dust--1" />
      <span className="echo-login-dust echo-login-dust--2" />
      <span className="echo-login-dust echo-login-dust--3" />
      <span className="echo-login-dust echo-login-dust--4" />
      <div className="echo-login-cursor-glow" />
    </div>
  );
}
