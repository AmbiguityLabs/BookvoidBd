import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HardDrive, BookOpen } from 'lucide-react';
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

export const BookReadOpeningStage: React.FC<BookReadOpeningStageProps> = ({
  title,
  author,
  coverUrl,
  sizeBytes,
  pages,
  progress,
  isDocumentReady,
  isFirstPagePainted = false,
  palette,
  stage,
  onRevealComplete,
  onRevealStart,
}) => {
  const { lang, formatFileSize, formatNumber } = useI18n();
  const [coverFailed, setCoverFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [displayPercent, setDisplayPercent] = useState(0);
  const [statusPhase, setStatusPhase] = useState<'prepare' | 'open' | 'settle'>('prepare');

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

  // Refs for frame-rate independent, zero-spike 60fps animation
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const bookFrameRef = useRef<HTMLDivElement | null>(null);
  const bookShadowRef = useRef<HTMLDivElement | null>(null);
  const frontCoverRef = useRef<HTMLDivElement | null>(null);
  const leafRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const metaWrapRef = useRef<HTMLDivElement | null>(null);

  const targetProgressRef = useRef(progress);
  targetProgressRef.current = progress;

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

  // Monotonic C1-smooth RAF integrator:
  // Eliminates spikes when cache hits instantly AND maintains gradual deceleration into reveal.
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    let visualProgress = reducedMotion ? clamp01(targetProgressRef.current) : 0;
    let velocity = 0;
    let revealProgress = 0;
    let revealStarted = false;
    let revealDone = false;
    let lastShownPct = -1;
    let lastPhase: 'prepare' | 'open' | 'settle' = 'prepare';

    const MAX_LOADING_SPEED = 0.56; // units/sec while loading -> minimum ~1.7s calm opening
    const MAX_FINISH_SPEED = 0.64;  // seamless C1 continuation once loaded
    const MAX_ACCEL = 1.55;         // prevents sudden jerks/spikes
    const REVEAL_DURATION_MS = reducedMotion ? 220 : 580;

    const applyVisuals = (p: number, rev: number) => {
      // Gentle ease curve maps linear 0..1 progress to physical opening progress
      const openFrac = reducedMotion ? (p > 0.5 ? 1 : 0) : easeInOutSine(Math.min(1, p * 1.04));

      // Shift spine rightward as front cover swings left so spread remains visually centered
      if (bookFrameRef.current) {
        const shiftPct = openFrac * 46; // shifts ~half cover width to center spread
        const liftY = Math.sin(openFrac * Math.PI) * -4;
        const revealScale = 1 + rev * 0.055;
        bookFrameRef.current.style.transform = `translate3d(${shiftPct.toFixed(2)}%, ${liftY.toFixed(2)}px, 0) scale(${revealScale.toFixed(4)})`;
      }

      if (bookShadowRef.current) {
        const widthScale = 0.62 + openFrac * 0.62;
        const opacity = (0.85 - rev * 0.85).toFixed(3);
        bookShadowRef.current.style.transform = `translate3d(${(openFrac * 3).toFixed(1)}%, 0, 0) scaleX(${widthScale.toFixed(3)})`;
        bookShadowRef.current.style.opacity = opacity;
      }

      // Front cover board opens smoothly 0deg -> -156deg
      if (frontCoverRef.current) {
        const angle = -openFrac * 156;
        frontCoverRef.current.style.transform = `rotateY(${angle.toFixed(2)}deg)`;
      }

      // 3 inner preliminary leaves fan gradually after cover starts lifting
      const leafWindows: Array<[number, number, number]> = [
        [0.16, 0.72, -148],
        [0.32, 0.86, -140],
        [0.48, 0.96, -126],
      ];
      for (let i = 0; i < leafWindows.length; i++) {
        const el = leafRefs.current[i];
        if (!el) continue;
        const [start, end, targetDeg] = leafWindows[i];
        const t = clamp01((openFrac - start) / (end - start));
        const deg = easeInOutSine(t) * targetDeg;
        el.style.transform = `rotateY(${deg.toFixed(2)}deg)`;
      }

      // Bookmark ribbon peeks smoothly downward as folio settles open
      if (ribbonRef.current) {
        const ribT = clamp01((openFrac - 0.35) / 0.65);
        ribbonRef.current.style.transform = `translate3d(0, ${(ribT * 8).toFixed(2)}px, 0) rotate(${(-2 + ribT * 4).toFixed(2)}deg)`;
        ribbonRef.current.style.opacity = (0.4 + ribT * 0.6).toFixed(3);
      }

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${clamp01(p).toFixed(4)})`;
      }

      if (metaWrapRef.current) {
        metaWrapRef.current.style.opacity = (1 - easeOutCubic(Math.min(1, rev * 1.4))).toFixed(3);
        metaWrapRef.current.style.transform = `translate3d(0, ${(rev * 10).toFixed(2)}px, 0)`;
      }

      if (overlayRef.current) {
        const overlayOpacity = 1 - easeInOutSine(rev);
        overlayRef.current.style.opacity = overlayOpacity.toFixed(3);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const docReady = isDocReadyRef.current;
      const goal = docReady ? 1 : clamp01(Math.max(0.06, targetProgressRef.current));

      if (reducedMotion) {
        visualProgress += (goal - visualProgress) * Math.min(1, dt * 6);
        if (docReady && visualProgress > 0.98) visualProgress = 1;
      } else {
        const remaining = Math.max(0, goal - visualProgress);
        const speedCap = docReady ? MAX_FINISH_SPEED : MAX_LOADING_SPEED;

        // Smooth deceleration as we approach goal; never jump velocity upward instantaneously
        let desiredVel = remaining * (docReady ? 2.4 : 2.1);
        if (desiredVel > speedCap) desiredVel = speedCap;

        // Gentle minimum creep toward goal while gap > 0.004 so motion stays alive and gradual
        if (remaining > 0.004 && desiredVel < 0.09) {
          desiredVel = Math.min(remaining / dt, 0.09);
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

      // Update React display text only when discrete integer % or phase changes
      const pct = Math.min(100, Math.round(visualProgress * 100));
      if (pct !== lastShownPct) {
        lastShownPct = pct;
        setDisplayPercent(pct);
      }
      const nextPhase: 'prepare' | 'open' | 'settle' =
        visualProgress < 0.3 ? 'prepare' : visualProgress < 0.78 ? 'open' : 'settle';
      if (nextPhase !== lastPhase) {
        lastPhase = nextPhase;
        setStatusPhase(nextPhase);
      }

      // Trigger gradual cross-dissolve ONLY after the book has finished opening smoothly
      // AND either the first PDF page canvas is painted OR a calm 550ms buffer since doc ready elapsed.
      const readyWaitMs = docReadyAtRef.current !== null ? now - docReadyAtRef.current : 0;
      const canvasOrGraceReady = isFirstPaintedRef.current || readyWaitMs >= 550;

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
        onRevealCompleteRef.current?.();
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    applyVisuals(visualProgress, 0);
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const statusText = useMemo(() => {
    if (stage === 'revealing' || statusPhase === 'settle') {
      return lang === 'bn' ? 'পড়ার জন্য প্রস্তুত হচ্ছে…' : 'Entering reading room…';
    }
    if (statusPhase === 'prepare') {
      return lang === 'bn' ? 'বইটি হাতে নেওয়া হচ্ছে…' : 'Preparing your book…';
    }
    return lang === 'bn' ? 'ধীরে ধীরে পাতা খুলছে…' : 'Opening pages…';
  }, [lang, stage, statusPhase]);

  const showCoverImage = Boolean(coverUrl) && !coverFailed;
  const initials = useMemo(() => {
    const clean = (title || 'বই').trim();
    return clean.slice(0, 2);
  }, [title]);

  const surfaceIsDark = palette ? palette.isDark : false;
  const subtleTextCls = palette ? palette.muted : 'text-[var(--muted)]';
  const inkTextCls = palette ? palette.ink : 'text-[var(--ink)]';
  const bgCls = palette ? palette.bg : 'bg-[var(--bg)]';

  return (
    <div
      ref={overlayRef}
      role="status"
      aria-live="polite"
      aria-label={statusText}
      className={`absolute inset-0 z-20 flex flex-col items-center justify-center px-5 pt-14 pb-8 select-none overflow-hidden ${bgCls} ${inkTextCls}`}
      style={{ willChange: 'opacity' }}
    >
      {/* Subtle warm radial vignette behind folio */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: surfaceIsDark
            ? 'radial-gradient(circle at 50% 44%, rgba(60, 179, 163, 0.08), transparent 62%)'
            : 'radial-gradient(circle at 50% 44%, rgba(15, 94, 84, 0.06), transparent 62%)',
        }}
      />

      {/* 3D Book Perspective Stage */}
      <div
        className="relative flex items-center justify-center w-full max-w-md h-[230px] sm:h-[268px]"
        style={{ perspective: '1350px' }}
      >
        {/* Grounding desk shadow */}
        <div
          ref={bookShadowRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 w-[150px] sm:w-[180px] h-5 rounded-full blur-[10px]"
          style={{
            background: surfaceIsDark
              ? 'rgba(0, 0, 0, 0.65)'
              : 'rgba(24, 24, 27, 0.20)',
            willChange: 'transform, opacity',
          }}
        />

        {/* Animated Book Assembly */}
        <div
          ref={bookFrameRef}
          className="relative w-[134px] h-[190px] sm:w-[164px] sm:h-[232px]"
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
              transform: 'translateZ(-5px)',
            }}
          >
            {/* Simulated stacked edge thickness on right & bottom */}
            <div
              className="absolute top-[4px] bottom-[4px] -right-[3px] w-[4px] rounded-r-[2px]"
              style={{
                background:
                  'repeating-linear-gradient(to right, #dfd9cb 0px, #dfd9cb 1px, #f7f3e8 1px, #f7f3e8 2px)',
              }}
            />
          </div>

          {/* 2. Base Right Page Sheet (revealed as inner pages turn) */}
          <div
            aria-hidden="true"
            className="absolute top-[4px] bottom-[4px] left-[2px] right-[4px] rounded-r-[5px] overflow-hidden border border-black/10"
            style={{
              background: '#FCF9F2',
              boxShadow: 'inset 10px 0 18px -10px rgba(24,24,27,0.22)',
              transform: 'translateZ(-1px)',
            }}
          >
            {/* Subtle typographic chapter sheet preview */}
            <div className="h-full w-full px-4 py-5 flex flex-col justify-between text-[#3c3832]">
              <div className="flex flex-col items-center gap-1.5 pt-1">
                <span className="h-[2px] w-7 rounded-full bg-[var(--brand)]/45" />
                <span className="text-[8px] sm:text-[9px] font-display font-semibold tracking-wide text-center line-clamp-2 opacity-75">
                  {title}
                </span>
              </div>
              <div className="flex flex-col gap-[6px] opacity-35">
                <span className="h-[1.5px] w-full rounded-full bg-[#6d6558]" />
                <span className="h-[1.5px] w-[92%] rounded-full bg-[#6d6558]" />
                <span className="h-[1.5px] w-[96%] rounded-full bg-[#6d6558]" />
                <span className="h-[1.5px] w-[80%] rounded-full bg-[#6d6558]" />
                <span className="h-[1.5px] w-[88%] rounded-full bg-[#6d6558]" />
                <span className="h-[1.5px] w-[62%] rounded-full bg-[#6d6558]" />
              </div>
              <div className="text-center text-[8px] font-mono opacity-40">
                {pages && pages > 0 ? formatNumber(1) : 'i'}
              </div>
            </div>
          </div>

          {/* 3. Silk Bookmark Ribbon along the spine gutter */}
          <div
            ref={ribbonRef}
            aria-hidden="true"
            className="absolute -bottom-3 left-[6px] w-[7px] h-7 rounded-b-[2px] shadow-xs"
            style={{
              background: 'var(--vote)',
              transform: 'translateZ(0px)',
              clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 82%, 0 100%)',
              willChange: 'transform, opacity',
            }}
          />

          {/* 4. Three Fanning Inner Leaves (Preliminary Endpapers / Half-Title) */}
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
                zIndex: 8 - idx,
                willChange: 'transform',
              }}
            >
              {/* Front of leaf */}
              <div
                className="absolute inset-0 rounded-r-[4px] border border-black/10 px-4 py-5 flex flex-col justify-center gap-2"
                style={{
                  background: idx === 0 ? '#F6F1E5' : '#FAF6EC',
                  boxShadow: 'inset 8px 0 14px -8px rgba(24,24,27,0.18)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'translateZ(0.4px)',
                }}
              >
                {idx === 1 ? (
                  <div className="flex flex-col items-center text-center gap-1 text-[#4a443c] opacity-65">
                    <BookOpen className="w-4 h-4 text-[var(--brand)] opacity-75" />
                    <span className="text-[8px] font-display font-medium line-clamp-2">
                      {title}
                    </span>
                    {author && (
                      <span className="text-[7px] opacity-75 line-clamp-1">{author}</span>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-[6px] opacity-25">
                    <span className="h-[1.5px] w-4/5 rounded-full bg-[#6d6558]" />
                    <span className="h-[1.5px] w-full rounded-full bg-[#6d6558]" />
                    <span className="h-[1.5px] w-3/5 rounded-full bg-[#6d6558]" />
                  </div>
                )}
              </div>

              {/* Back of leaf (visible once leaf flips past -90deg) */}
              <div
                className="absolute inset-0 rounded-l-[4px] border border-black/10"
                style={{
                  background: '#F3EDE0',
                  boxShadow: 'inset -8px 0 14px -8px rgba(24,24,27,0.16)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg) translateZ(0.4px)',
                }}
              />
            </div>
          ))}

          {/* 5. Turning Front Hardcover Board (shows real cover thumbnail on front + Ex-Libris on inside) */}
          <div
            ref={frontCoverRef}
            className="absolute inset-0 rounded-r-[7px] rounded-l-[3px]"
            style={{
              transformOrigin: 'left center',
              transformStyle: 'preserve-3d',
              zIndex: 20,
              willChange: 'transform',
            }}
          >
            {/* Outer Cover Front Face */}
            <div
              className="absolute inset-0 rounded-r-[7px] rounded-l-[3px] overflow-hidden shadow-lg"
              style={{
                background: 'var(--brand)',
                border: '1px solid var(--brand-700)',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: 'translateZ(0.8px)',
              }}
            >
              {showCoverImage ? (
                <img
                  src={coverUrl!}
                  alt={title}
                  onError={() => setCoverFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full p-4 flex flex-col justify-between text-[var(--brand-ink)]">
                  <div className="h-full w-full rounded-[3px] border border-white/25 p-3 flex flex-col justify-between">
                    <span className="text-[9px] uppercase tracking-[0.18em] opacity-70 font-sans">
                      e-bookBd
                    </span>
                    <div className="flex flex-col gap-1">
                      <span className="text-lg font-display font-bold leading-tight line-clamp-3">
                        {title || initials}
                      </span>
                      {author && (
                        <span className="text-[10px] opacity-80 line-clamp-1">
                          {author}
                        </span>
                      )}
                    </div>
                    <span className="h-[1px] w-8 bg-white/40" />
                  </div>
                </div>
              )}

              {/* Realistic left binding spine crease */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-3.5"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(0,0,0,0.32) 0%, rgba(0,0,0,0.14) 36%, rgba(255,255,255,0.16) 58%, rgba(0,0,0,0.08) 82%, transparent 100%)',
                }}
              />
            </div>

            {/* Inner Front Endpaper (visible once cover swings open past -90deg) */}
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-l-[7px] rounded-r-[3px] overflow-hidden p-2"
              style={{
                background: 'var(--brand-800)',
                border: '1px solid var(--brand-900)',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: 'rotateY(180deg) translateZ(0.8px)',
              }}
            >
              <div
                className="w-full h-full rounded-l-[4px] border border-black/10 flex flex-col items-center justify-center p-3 text-center gap-2"
                style={{
                  background: '#F3ECE0',
                  boxShadow: 'inset -10px 0 18px -10px rgba(24,24,27,0.22)',
                }}
              >
                {showCoverImage ? (
                  <div className="w-12 h-16 sm:w-14 sm:h-[74px] rounded-[2px] overflow-hidden border border-black/15 shadow-xs opacity-90">
                    <img
                      src={coverUrl!}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-full border border-[#8c7e6a]/35 flex items-center justify-center text-[#5c5347]">
                    <BookOpen className="w-4 h-4" />
                  </div>
                )}
                <div className="flex flex-col gap-0.5 text-[#3c362e]">
                  <span className="text-[7px] uppercase tracking-[0.18em] text-[#7a6f60]">
                    Ex Libris
                  </span>
                  <span className="text-[9px] font-display font-semibold line-clamp-2 leading-snug">
                    {title}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Book Identity & Calm Progress Readout */}
      <div
        ref={metaWrapRef}
        className="mt-4 flex flex-col items-center text-center gap-2.5 max-w-xs w-full"
        style={{ willChange: 'transform, opacity' }}
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm sm:text-base font-display font-semibold leading-snug line-clamp-2">
            {title}
          </h2>
          {author && (
            <p className={`text-xs truncate ${subtleTextCls}`}>{author}</p>
          )}
        </div>

        {/* Hairline synced progress rail */}
        <div className="w-44 sm:w-52 h-[3px] rounded-full overflow-hidden bg-black/10 dark:bg-white/12">
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left bg-[var(--brand)] rounded-full"
            style={{ transform: 'scaleX(0)', willChange: 'transform' }}
          />
        </div>

        <div className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs ${subtleTextCls}`}>
          <span className="font-medium">{statusText}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {formatNumber(displayPercent)}%
          </span>
          {sizeBytes && sizeBytes > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <HardDrive className="w-3 h-3" aria-hidden="true" />
                {formatFileSize(sizeBytes)}
              </span>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
