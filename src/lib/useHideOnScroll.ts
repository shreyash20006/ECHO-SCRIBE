import { useEffect, useState } from 'react';

/**
 * Keeps page headers visible on initial load / route jump, smoothly hides them
 * when scrolling down past a threshold, and reveals them immediately on scroll up.
 */
export function useHideOnScroll(resetKey = '', locked = false): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setHidden(false);
  }, [resetKey]);

  useEffect(() => {
    if (locked) {
      setHidden(false);
      return;
    }
    if (typeof window === 'undefined') return;

    let lastY = window.scrollY || 0;
    let ticking = false;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        const delta = y - lastY;
        if (y <= 64) {
          setHidden(false);
        } else if (delta > 8 && y > 96) {
          setHidden(true);
        } else if (delta < -6) {
          setHidden(false);
        }
        lastY = Math.max(0, y);
        ticking = false;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [resetKey, locked]);

  return hidden && !locked;
}
