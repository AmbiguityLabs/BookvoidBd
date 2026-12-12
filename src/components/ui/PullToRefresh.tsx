import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  disabled?: boolean;
  onRefresh: () => Promise<void> | void;
}

const PULL_THRESHOLD = 68;
const MAX_PULL_PX = 108;

function hasScrolledAncestor(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollTop > 1) {
      return true;
    }
    if (el.getAttribute('role') === 'dialog' || el.hasAttribute('data-no-ptr')) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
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

  const dragRef = useRef<{
    active: boolean;
    engaged: boolean;
    startX: number;
    startY: number;
    pull: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    const onTouchStart = (e: TouchEvent) => {
      if (disabledRef.current || refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 1) return;
      if (hasScrolledAncestor(e.target)) return;

      const t = e.touches[0];
      dragRef.current = {
        active: true,
        engaged: false,
        startX: t.clientX,
        startY: t.clientY,
        pull: 0,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const drag = dragRef.current;
      if (!drag || !drag.active || disabledRef.current || refreshingRef.current) return;
      if (e.touches.length !== 1 || window.scrollY > 1) {
        dragRef.current = null;
        setPullPx(0);
        return;
      }

      const t = e.touches[0];
      const dx = t.clientX - drag.startX;
      const dy = t.clientY - drag.startY;

      if (!drag.engaged) {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
          dragRef.current = null;
          return;
        }
        if (dy < 10) return;
        drag.engaged = true;
      }

      if (dy <= 0) {
        drag.pull = 0;
        setPullPx(0);
        return;
      }

      // Only suppress native overscroll bounce in standalone PWA mode (or iOS) so
      // standard mobile browsers keep their native pull-to-refresh untouched.
      if (isStandalone() && e.cancelable) {
        e.preventDefault();
      }

      const damped = Math.min(MAX_PULL_PX, Math.round(Math.pow(dy, 0.84)));
      drag.pull = damped;
      setPullPx(damped);
    };

    const finishDrag = async () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag || !drag.engaged) {
        setPullPx(0);
        return;
      }

      if (drag.pull >= PULL_THRESHOLD && !refreshingRef.current && !disabledRef.current) {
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

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', finishDrag, { passive: true });
    window.addEventListener('touchcancel', finishDrag, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', finishDrag);
      window.removeEventListener('touchcancel', finishDrag);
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
