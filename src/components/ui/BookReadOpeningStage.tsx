import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import type { ThemePalette } from '../reader/types';

export interface BookReadOpeningStageProps {
  title: string;
  author?: string;
  coverUrl?: string | null;
  sizeBytes?: number;
  pages?: number | null;
  /** Target loading progress normalized in [0, 1] */
  progress: number;
  /** True once ticket + PDF document + initial page geometry are loaded */
  isDocumentReady: boolean;
  /** True once the initial page canvas has painted (or fallback timeout elapsed) */
  isFirstPagePainted?: boolean;
  /** Reader theme palette for harmonious surface colors */
  palette?: ThemePalette;
  /** Optional stage override (used by Suspense shell) */
  stage?: 'loading' | 'revealing';
  /** Called once the opening + gradual reveal dissolve finishes */
  onRevealComplete?: () => void;
  /** Called right as the gradual reveal dissolve begins */
  onRevealStart?: () => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// Seamless continuity handoff between Suspense fallback and PdfReaderScreen mount
let openingHandoff: { key: string; progress: number; ts: number } | null = null;

const RING_RADIUS = 13;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const BookReadOpeningStage: React.FC<BookReadOpeningStageProps> = ({
  title,
  coverUrl,
  progress,
  isDocumentReady,
  isFirstPagePainted = false,
  palette,
  onRevealComplete,
  onRevealStart,
}) => {
  const { formatNumber } = useI18n();
  const [coverFailed, setCoverFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [displayPercent, setDisplayPercent] = useState(0);

  useEffect(() => {
    setCoverFailed(false);
  }, [coverUrl]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const bookFrameRef = useRef<HTMLDivElement | null>(null);
  const bookShadowRef = useRef<HTMLDivElement | null>(null);
  const frontCoverRef = useRef<HTMLDivElement | null>(null);
  const coverSheenRef = useRef<HTMLDivElement | null>(null);
  const leafRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const ringCircleRef = useRef<SVGCircleElement | null>(null);
  const metaWrapRef = useRef<HTMLDivElement | null>(null);

  const targetProgressRef = useRef(progress);
  targetProgressRef.current = progress;

  const titleKeyRef = useRef(title);
  titleKeyRef.current = title;

  const isDocReadyRef = useRef(isDocumentReady);
  isDocReadyRef.current = isDocumentReady;

  const isFirstPaintedRef = useRef(isFirstPagePainted);
  isFirstPaintedRef.current = isFirstPagePainted;

  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  const onRevealStartRef = useRef(onRevealStart);
  onRevealStartRef.current = onRevealStart;

  const docReadyAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (isDocumentReady && docReadyAtRef.current === null) {
      docReadyAtRef.current = performance.now();
    } else if (!isDocumentReady) {
      docReadyAtRef.current = null;
    }
  }, [isDocumentReady]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const handoffKey = (titleKeyRef.current || '').trim().toLowerCase();
    const hasFreshHandoff =
      openingHandoff &&
      openingHandoff.key === handoffKey &&
      performance.now() - openingHandoff.ts < 4000;

    let visualProgress = reducedMotion
      ? clamp01(targetProgressRef.current)
      : hasFreshHandoff && openingHandoff
        ? clamp01(Math.min(0.85, openingHandoff.progress))
        : 0;
    let velocity = hasFreshHandoff ? 0.16 : 0;
    let revealProgress = 0;
    let revealStarted = false;
    let revealDone = false;
    let lastShownPct = -1;

    const MAX_LOADING_SPEED = 0.62;
    const MAX_FINISH_SPEED = 0.82;
    const MAX_ACCEL = 1.8;
    const REVEAL_DURATION_MS = reducedMotion ? 160 : 420;

    const applyVisuals = (p: number, rev: number) => {
      const openFrac = reducedMotion ? (p > 0.5 ? 1 : 0) : easeInOutCubic(Math.min(1, p * 1.03));
      const revEase = easeInOutSine(rev);

      if (bookFrameRef.current) {
        const shiftPct = openFrac * 46;
        const liftY = Math.sin(openFrac * Math.PI) * -5;
        const tiltX = 9 * (1 - openFrac * 0.78) * (1 - revEase);
        const revealScale = 1 + revEase * 0.04;
        bookFrameRef.current.style.transform = `translate3d(${shiftPct.toFixed(2)}%, ${liftY.toFixed(2)}px, 0) rotateX(${tiltX.toFixed(2)}deg) scale(${revealScale.toFixed(4)})`;
      }

      if (bookShadowRef.current) {
        const widthScale = 0.6 + openFrac * 0.65;
        const opacity = (0.7 - revEase * 0.7).toFixed(3);
        bookShadowRef.current.style.transform = `translate3d(${(openFrac * 3).toFixed(1)}%, 0, 0) scaleX(${widthScale.toFixed(3)})`;
        bookShadowRef.current.style.opacity = opacity;
      }

      if (frontCoverRef.current) {
        const angle = -openFrac * 168;
        frontCoverRef.current.style.transform = `translateZ(2.2px) rotateY(${angle.toFixed(2)}deg)`;
      }

      if (coverSheenRef.current) {
        const midSwing = Math.sin(openFrac * Math.PI);
        coverSheenRef.current.style.opacity = (midSwing * 0.36).toFixed(3);
      }

      const leafConfigs: Array<[number, number, number, number]> = [
        [0.14, 0.72, -157, 0.5],
        [0.28, 0.85, -146, -1.0],
        [0.44, 0.96, -134, -2.5],
      ];
      for (let i = 0; i < leafConfigs.length; i++) {
        const el = leafRefs.current[i];
        if (!el) continue;
        const [start, end, targetDeg, zPx] = leafConfigs[i];
        const t = clamp01((openFrac - start) / (end - start));
        const deg = easeInOutSine(t) * targetDeg;
        el.style.transform = `translateZ(${zPx}px) rotateY(${deg.toFixed(2)}deg)`;
      }

      if (ribbonRef.current) {
        const ribT = clamp01((openFrac - 0.35) / 0.65);
        ribbonRef.current.style.transform = `translate3d(0, ${(ribT * 8).toFixed(2)}px, 0) rotate(${(-2 + ribT * 4).toFixed(2)}deg)`;
        ribbonRef.current.style.opacity = (0.38 + ribT * 0.62).toFixed(3);
      }

      if (ringCircleRef.current) {
        const offset = RING_CIRCUMFERENCE * (1 - clamp01(p));
        ringCircleRef.current.style.strokeDashoffset = offset.toFixed(2);
      }

      if (metaWrapRef.current) {
        metaWrapRef.current.style.opacity = (1 - easeOutCubic(Math.min(1, rev * 1.35))).toFixed(3);
        metaWrapRef.current.style.transform = `translate3d(0, ${(revEase * 8).toFixed(2)}px, 0)`;
      }

      if (overlayRef.current) {
        overlayRef.current.style.opacity = (1 - revEase).toFixed(3);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const docReady = isDocReadyRef.current;
      const goal = docReady ? 1 : clamp01(Math.max(0.08, targetProgressRef.current));

      if (reducedMotion) {
        visualProgress += (goal - visualProgress) * Math.min(1, dt * 8);
        if (docReady && visualProgress > 0.97) visualProgress = 1;
      } else {
        const remaining = Math.max(0, goal - visualProgress);
        const speedCap = docReady ? MAX_FINISH_SPEED : MAX_LOADING_SPEED;

        let desiredVel = remaining * (docReady ? 3.2 : 2.3);
        if (desiredVel > speedCap) desiredVel = speedCap;

        if (remaining > 0.004 && desiredVel < 0.11) {
          desiredVel = Math.min(remaining / dt, 0.11);
        }

        const maxDeltaV = MAX_ACCEL * dt;
        if (desiredVel > velocity) {
          velocity = Math.min(desiredVel, velocity + maxDeltaV);
        } else {
          velocity = Math.max(desiredVel, velocity - maxDeltaV * 1.35);
        }

        visualProgress = Math.min(goal, visualProgress + velocity * dt);
        if (docReady && goal - visualProgress < 0.004) {
          visualProgress = 1;
        }
      }

      openingHandoff = {
        key: handoffKey,
        progress: visualProgress,
        ts: now,
      };

      const pct = Math.min(100, Math.round(visualProgress * 100));
      if (pct !== lastShownPct) {
        lastShownPct = pct;
        setDisplayPercent(pct);
      }

      const readyWaitMs = docReadyAtRef.current !== null ? now - docReadyAtRef.current : 0;
      const canvasOrGraceReady = isFirstPaintedRef.current || readyWaitMs >= 420;

      if (docReady && visualProgress >= 0.985 && canvasOrGraceReady) {
        if (!revealStarted) {
          revealStarted = true;
          onRevealStartRef.current?.();
        }
        revealProgress = Math.min(1, revealProgress + (dt * 1000) / REVEAL_DURATION_MS);
      }

      applyVisuals(visualProgress, revealProgress);

      if (revealProgress >= 1 && !revealDone) {
        revealDone = true;
        openingHandoff = null;
        onRevealCompleteRef.current?.();
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    applyVisuals(visualProgress, 0);
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const showCoverImage = Boolean(coverUrl) && !coverFailed;
  const surfaceIsDark = palette ? palette.isDark : false;
  const inkTextCls = palette ? palette.ink : 'text-[var(--ink)]';
  const bgCls = palette ? palette.bg : 'bg-[var(--bg)]';

  return (
    <div
      ref={overlayRef}
      role="status"
      aria-live="polite"
      aria-label={title || 'Opening'}
      className={`absolute inset-0 z-20 flex flex-col items-center justify-center px-5 pt-14 pb-8 select-none overflow-hidden ${bgCls} ${inkTextCls}`}
      style={{ willChange: 'opacity' }}
    >
      {/* 3D Book Perspective Stage */}
      <div
        className="relative flex items-center justify-center w-full max-w-md h-[220px] sm:h-[256px]"
        style={{ perspective: '1300px' }}
      >
        {/* Grounding desk shadow */}
        <div
          ref={bookShadowRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 w-[150px] sm:w-[180px] h-4 rounded-full"
          style={{
            background: surfaceIsDark
              ? 'radial-gradient(closest-side, rgba(0, 0, 0, 0.55), transparent)'
              : 'radial-gradient(closest-side, rgba(24, 24, 27, 0.18), transparent)',
            willChange: 'transform, opacity',
          }}
        />

        {/* Animated Book Assembly */}
        <div
          ref={bookFrameRef}
          className="relative w-[132px] h-[186px] sm:w-[160px] sm:h-[226px]"
          style={{
            transformStyle: 'preserve-3d',
            willChange: 'transform',
          }}
        >
          {/* 1. Back Hardcover Board + Stacked Paper Fore-edge */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-r-[7px] rounded-l-[3px] shadow-md"
            style={{
              background: 'var(--brand-800)',
              border: '1px solid var(--brand-900)',
              transform: 'translateZ(-7px)',
            }}
          >
            <div
              className="absolute top-[4px] bottom-[4px] -right-[3px] w-[4px] rounded-r-[2px]"
              style={{
                background:
                  'repeating-linear-gradient(to right, #dfd9cb 0px, #dfd9cb 1px, #f7f3e8 1px, #f7f3e8 2px)',
              }}
            />
          </div>

          {/* 2. Base Right Page Sheet */}
          <div
            aria-hidden="true"
            className="absolute top-[4px] bottom-[4px] left-[2px] right-[4px] rounded-r-[5px] overflow-hidden border border-black/10"
            style={{
              background: '#FCF9F2',
              boxShadow: 'inset 10px 0 18px -10px rgba(24,24,27,0.2)',
              transform: 'translateZ(-4.5px)',
            }}
          >
            <div className="h-full w-full px-4 py-6 flex flex-col justify-center gap-[6px] opacity-30">
              <span className="h-[1.5px] w-full rounded-full bg-[#6d6558]" />
              <span className="h-[1.5px] w-[92%] rounded-full bg-[#6d6558]" />
              <span className="h-[1.5px] w-[96%] rounded-full bg-[#6d6558]" />
              <span className="h-[1.5px] w-[80%] rounded-full bg-[#6d6558]" />
              <span className="h-[1.5px] w-[88%] rounded-full bg-[#6d6558]" />
              <span className="h-[1.5px] w-[62%] rounded-full bg-[#6d6558]" />
            </div>
          </div>

          {/* 3. Silk Bookmark Ribbon */}
          <div
            ref={ribbonRef}
            aria-hidden="true"
            className="absolute -bottom-3 left-[6px] w-[7px] h-7 rounded-b-[2px] shadow-xs"
            style={{
              background: 'var(--vote)',
              transform: 'translateZ(-4px)',
              clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 82%, 0 100%)',
              willChange: 'transform, opacity',
            }}
          />

          {/* 4. Three Fanning Inner Leaves */}
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              ref={(el) => {
                leafRefs.current[idx] = el;
              }}
              aria-hidden="true"
              className="absolute top-[4px] bottom-[4px] left-[2px] right-[4px] rounded-r-[4px]"
              style={{
                transformOrigin: 'left center',
                transformStyle: 'preserve-3d',
                willChange: 'transform',
              }}
            >
              <div
                className="absolute inset-0 rounded-r-[4px] border border-black/10 px-4 py-5 flex flex-col justify-center gap-2"
                style={{
                  background: idx === 0 ? '#F6F1E5' : '#FAF6EC',
                  boxShadow: 'inset 8px 0 14px -8px rgba(24,24,27,0.18)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'translateZ(0.5px)',
                }}
              >
                <div className="flex flex-col gap-[6px] opacity-25">
                  <span className="h-[1.5px] w-4/5 rounded-full bg-[#6d6558]" />
                  <span className="h-[1.5px] w-full rounded-full bg-[#6d6558]" />
                  <span className="h-[1.5px] w-3/5 rounded-full bg-[#6d6558]" />
                </div>
              </div>

              <div
                className="absolute inset-0 rounded-l-[4px] border border-black/10"
                style={{
                  background: '#F3EDE0',
                  boxShadow: 'inset -8px 0 14px -8px rgba(24,24,27,0.16)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg) translateZ(0.5px)',
                }}
              />
            </div>
          ))}

          {/* 5. Turning Front Hardcover Board */}
          <div
            ref={frontCoverRef}
            className="absolute inset-0 rounded-r-[7px] rounded-l-[3px]"
            style={{
              transformOrigin: 'left center',
              transformStyle: 'preserve-3d',
              willChange: 'transform',
            }}
          >
            <div
              className="absolute inset-0 rounded-r-[7px] rounded-l-[3px] overflow-hidden shadow-lg"
              style={{
                background: 'var(--brand)',
                border: '1px solid var(--brand-700)',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: 'translateZ(0.75px)',
              }}
            >
              {showCoverImage ? (
                <img
                  src={coverUrl!}
                  alt=""
                  onError={() => setCoverFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full p-4 flex items-center justify-center text-[var(--brand-ink)]">
                  <div className="h-full w-full rounded-[3px] border border-white/25 flex items-center justify-center">
                    <BookOpen className="w-8 h-8 opacity-85" aria-hidden="true" />
                  </div>
                </div>
              )}

              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-3.5"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(0,0,0,0.32) 0%, rgba(0,0,0,0.14) 36%, rgba(255,255,255,0.16) 58%, rgba(0,0,0,0.08) 82%, transparent 100%)',
                }}
              />

              <div
                ref={coverSheenRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  opacity: 0,
                  background:
                    'linear-gradient(105deg, transparent 15%, rgba(255,255,255,0.28) 50%, transparent 85%)',
                  willChange: 'opacity',
                }}
              />
            </div>

            {/* Inner Front Endpaper */}
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-l-[7px] rounded-r-[3px] overflow-hidden p-2"
              style={{
                background: 'var(--brand-800)',
                border: '1px solid var(--brand-900)',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: 'rotateY(180deg) translateZ(0.75px)',
              }}
            >
              <div
                className="w-full h-full rounded-l-[4px] border border-black/10 flex items-center justify-center p-3"
                style={{
                  background: '#F3ECE0',
                  boxShadow: 'inset -10px 0 18px -10px rgba(24,24,27,0.22)',
                }}
              >
                {showCoverImage ? (
                  <div className="w-12 h-16 sm:w-14 sm:h-[74px] rounded-[2px] overflow-hidden border border-black/15 shadow-xs opacity-90">
                    <img src={coverUrl!} alt="" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-full border border-[#8c7e6a]/35 flex items-center justify-center text-[#5c5347]">
                    <BookOpen className="w-4 h-4" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Minimal Progress Ring + Percent Only (Zero Step Labels or Descriptions) */}
      <div
        ref={metaWrapRef}
        className="mt-5 flex items-center justify-center gap-2.5"
        style={{ willChange: 'transform, opacity' }}
      >
        <div className="relative w-8 h-8 shrink-0 flex items-center justify-center">
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            className="absolute inset-0 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="16"
              cy="16"
              r={RING_RADIUS}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.14"
              strokeWidth="2.4"
            />
            <circle
              ref={ringCircleRef}
              cx="16"
              cy="16"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={RING_CIRCUMFERENCE}
            />
          </svg>
          {displayPercent >= 99 ? (
            <Check className="w-3.5 h-3.5 text-[var(--brand)] animate-scale-in" aria-hidden="true" />
          ) : (
            <BookOpen className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
          )}
        </div>
        <span className="text-xs font-mono tabular-nums font-semibold text-[var(--brand)]">
          {formatNumber(displayPercent)}%
        </span>
      </div>
    </div>
  );
};
