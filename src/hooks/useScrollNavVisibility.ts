import { useEffect, useRef, useState } from 'react';

interface UseScrollNavVisibilityOptions {
  disabled?: boolean;
  resetKey?: string;
}

/**
 * Tracks vertical page scroll direction with hysteresis so both top and bottom
 * navigation chrome hide smoothly on downward scroll and reappear on upward
 * scroll or near the top of the page.
 */
export function useScrollNavVisibility({
  disabled = false,
  resetKey = '',
}: UseScrollNavVisibilityOptions = {}): boolean {
  const [hidden, setHidden] = useState(false);
  const anchorYRef = useRef(0);
  const hiddenRef = useRef(false);

  useEffect(() => {
    hiddenRef.current = false;
    setHidden(false);
    anchorYRef.current = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
  }, [resetKey]);

  useEffect(() => {
    if (disabled) {
      hiddenRef.current = false;
      setHidden(false);
      return;
    }

    let rafId: number | null = null;
    anchorYRef.current = window.scrollY || 0;

    const evaluate = () => {
      rafId = null;
      const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);

      if (y <= 24) {
        anchorYRef.current = y;
        if (hiddenRef.current) {
          hiddenRef.current = false;
          setHidden(false);
        }
        return;
      }

      const delta = y - anchorYRef.current;
      if (delta > 10 && y > 56) {
        anchorYRef.current = y;
        if (!hiddenRef.current) {
          hiddenRef.current = true;
          setHidden(true);
        }
      } else if (delta < -10) {
        anchorYRef.current = y;
        if (hiddenRef.current) {
          hiddenRef.current = false;
          setHidden(false);
        }
      }
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluate);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [disabled]);

  return hidden;
}
