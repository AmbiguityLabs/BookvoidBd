import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  disabled?: boolean;
  onRefresh: () => Promise<void> | void;
}

const PULL_THRESHOLD = 68;
const MAX_PULL_PX = 108;

/**
 * Zero-reflow ancestor check: avoids getComputedStyle() layout/style thrash on touchstart.
 */
function hasScrolledAncestor(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollTop > 1) return true;
    if (el.getAttribute('role') === 'dialog' || el.hasAttribute('data-no-ptr')) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export const PullToRefresh: React.FC<PullToRefreshProps> = ({ disabled = false, onRefresh }) => {
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const refreshingRef = useRef(refreshing);
  refreshingRef.current = refreshing;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let activeMoveCleanup: (() => void) | null = null;

    const detachActiveListeners = () => {
      if (activeMoveCleanup) {
        activeMoveCleanup();
        activeMoveCleanup = null;
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      // Standard browsers already provide native compositor-thread pull-to-refresh.
      // Never register non-passive touchmove listeners unless inside standalone PWA at top of page.
      if (!isStandaloneMode()) return;
      if (disabledRef.current || refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 1) return;
      if (hasScrolledAncestor(e.target)) return;

      detachActiveListeners();

      const t0 = e.touches[0];
      const startX = t0.clientX;
      const startY = t0.clientY;
      let engaged = false;
      let pull = 0;

      const onTouchMove = (ev: TouchEvent) => {
        if (disabledRef.current || refreshingRef.current || ev.touches.length !== 1 || window.scrollY > 1) {
          detachActiveListeners();
          setPullPx(0);
          return;
        }

        const t = ev.touches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;

        if (!engaged) {
          // User is swiping horizontally or scrolling down the page -> release immediately
          if (dy <= -4 || (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6)) {
            detachActiveListeners();
            return;
          }
          if (dy < 10) return;
          engaged = true;
        }

        if (dy <= 0) {
          pull = 0;
          setPullPx(0);
          return;
        }

        if (ev.cancelable) {
          ev.preventDefault();
        }

        const damped = Math.min(MAX_PULL_PX, Math.round(Math.pow(dy, 0.84)));
        pull = damped;
        setPullPx(damped);
      };

      const finishDrag = async () => {
        detachActiveListeners();
        if (!engaged) {
          setPullPx(0);
          return;
        }

        if (pull >= PULL_THRESHOLD && !refreshingRef.current && !disabledRef.current) {
          setRefreshing(true);
          setPullPx(54);
          try {
            await onRefreshRef.current();
          } finally {
            window.setTimeout(() => {
              setRefreshing(false);
              setPullPx(0);
            }, 260);
          }
        } else {
          setPullPx(0);
        }
      };

      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', finishDrag, { passive: true });
      window.addEventListener('touchcancel', finishDrag, { passive: true });

      activeMoveCleanup = () => {
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', finishDrag);
        window.removeEventListener('touchcancel', finishDrag);
      };
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      detachActiveListeners();
    };
  }, []);

  if (pullPx <= 4 && !refreshing) return null;

  const ratio = Math.min(1, pullPx / PULL_THRESHOLD);
  const ready = ratio >= 1;

  return (
    <div
      aria-hidden="true"
      className="fixed top-2 left-1/2 -translate-x-1/2 z-50 pointer-events-none transition-transform duration-150 ease-out"
      style={{
        transform: `translate3d(-50%, ${Math.max(0, pullPx - 14)}px, 0) scale(${0.78 + ratio * 0.22})`,
        opacity: Math.min(1, ratio * 1.25),
      }}
    >
      <div className="w-10 h-10 rounded-full vector-dock flex items-center justify-center shadow-lg">
        <RefreshCw
          className={`w-4 h-4 text-[var(--brand)] ${refreshing ? 'animate-spin' : ''}`}
          style={
            refreshing
              ? undefined
              : {
                  transform: `rotate(${Math.round(ratio * 240)}deg)`,
                  opacity: ready ? 1 : 0.72,
                }
          }
        />
      </div>
    </div>
  );
};
