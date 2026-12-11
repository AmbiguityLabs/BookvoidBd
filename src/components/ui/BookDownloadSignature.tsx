import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, X } from 'lucide-react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';

export interface BookDownloadSignatureProps {
  book: Pick<Book, 'title' | 'author' | 'cover_url'>;
  signerName: string;
  /** Real processing/download progress from 0 to 1 */
  targetProgress: number;
  statusLabel: string;
  loadedBytes?: number;
  totalBytes?: number | null;
  onCancel?: () => void;
}

const INKPOT_MOUTH = { x: 292, y: 74 };
const INKPOT_INK_DEPTH = { x: 292, y: 83 };
const SIGNATURE_PATH =
  'M 156 95 C 160 79, 167 78, 169 92 C 171 100, 177 82, 183 87 C 187 90, 186 97, 193 91 C 199 85, 206 78, 210 89 C 213 96, 221 86, 227 83 C 231 81, 234 86, 238 84';
const FLOURISH_PATH = 'M 156 103 Q 197 98 238 101';
const BOOK_OPEN_DURATION_MS = 620;
const SPINE_X = 136;
const SPINE_Y = 82;
const RING_RADIUS = 13;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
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

/**
 * Live Progress-Driven Book-Opening, Inkwell & Dip-Pen Signature Stage
 * Runs at true 60fps via direct DOM refs (zero per-frame React re-renders),
 * layered with conventional circular progress, byte telemetry, and GPU progress bar.
 */
export const BookDownloadSignature: React.FC<BookDownloadSignatureProps> = ({
  book,
  signerName,
  targetProgress,
  statusLabel,
  loadedBytes = 0,
  totalBytes = null,
  onCancel,
}) => {
  const { lang, formatNumber, formatFileSize } = useI18n();

  // SVG & DOM refs updated directly in RAF for smooth zero-jank 60fps motion
  const sigPathRef = useRef<SVGPathElement | null>(null);
  const flourishPathRef = useRef<SVGPathElement | null>(null);
  const shadowEllipseRef = useRef<SVGEllipseElement | null>(null);
  const rightPageGroupRef = useRef<SVGGElement | null>(null);
  const leftWingGroupRef = useRef<SVGGElement | null>(null);
  const frontFlapGroupRef = useRef<SVGGElement | null>(null);
  const ribbonPathRef = useRef<SVGPathElement | null>(null);
  const inkRippleRef = useRef<SVGEllipseElement | null>(null);
  const wetGlintRef = useRef<SVGCircleElement | null>(null);
  const penGroupRef = useRef<SVGGElement | null>(null);
  const inkBeadRef = useRef<SVGCircleElement | null>(null);
  const sealGroupRef = useRef<SVGGElement | null>(null);
  const ringCircleRef = useRef<SVGCircleElement | null>(null);

  const [displayPercent, setDisplayPercent] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const targetRef = useRef(clamp01(targetProgress));
  targetRef.current = clamp01(targetProgress);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // True 60fps direct-DOM RAF integrator (no per-frame React re-renders)
  useEffect(() => {
    let rafId = 0;
    const mountedAt = performance.now();
    let lastTs = mountedAt;

    const sigPath = sigPathRef.current;
    const flourishPath = flourishPathRef.current;
    const sigLen = sigPath?.getTotalLength() || 140;
    const flourishLen = flourishPath?.getTotalLength() || 84;

    if (sigPath) {
      sigPath.setAttribute('stroke-dasharray', String(sigLen));
      sigPath.setAttribute('stroke-dashoffset', String(sigLen));
    }
    if (flourishPath) {
      flourishPath.setAttribute('stroke-dasharray', String(flourishLen));
      flourishPath.setAttribute('stroke-dashoffset', String(flourishLen));
    }

    const startPt = sigPath ? sigPath.getPointAtLength(0) : { x: 156, y: 95 };
    const endSigPt = sigPath ? sigPath.getPointAtLength(sigLen) : { x: 238, y: 84 };
    const startFlourishPt = flourishPath ? flourishPath.getPointAtLength(0) : { x: 156, y: 103 };
    const endFlourishPt = flourishPath ? flourishPath.getPointAtLength(flourishLen) : { x: 238, y: 101 };

    let openProgress = reducedMotion ? 1 : 0;
    let visualProgress = reducedMotion ? targetRef.current : 0;
    let velocity = 0;
    let lastShownPct = -1;
    let lastComplete = false;

    const MAX_SIGN_SPEED = 0.68; // keeps ink-dip -> signature -> seal smooth even on instant tickets
    const MAX_ACCEL = 2.2;

    const applyScene = (openFrac: number, p: number) => {
      const openEase = easeOutCubic(openFrac);
      const openAngle = Math.PI * (1 - openEase); // π -> 0
      const cosOpen = Math.cos(openAngle); // -1 -> +1
      const sinOpen = Math.sin(openAngle);

      const isPastHalfOpen = cosOpen >= 0;
      const frontFlapScale = Math.max(0.002, -cosOpen);
      const frontFlapSkew = -sinOpen * 2.8;
      const leftWingScale = Math.max(0.002, cosOpen);
      const leftWingSkew = sinOpen * 2.4;

      const rightPageReveal = easeInOutSine(clamp01((openEase - 0.44) / 0.28));
      const shadowSpread = easeInOutSine(clamp01((openEase - 0.12) / 0.88));
      const shadowCx = lerp(198, 136, shadowSpread);
      const shadowRx = lerp(64, 124, shadowSpread);
      const ribbonReveal = easeOutCubic(clamp01((openEase - 0.65) / 0.35));

      if (shadowEllipseRef.current) {
        shadowEllipseRef.current.setAttribute('cx', shadowCx.toFixed(1));
        shadowEllipseRef.current.setAttribute('rx', shadowRx.toFixed(1));
      }

      if (rightPageGroupRef.current) {
        rightPageGroupRef.current.style.opacity = rightPageReveal.toFixed(3);
      }

      if (leftWingGroupRef.current) {
        if (isPastHalfOpen) {
          leftWingGroupRef.current.style.display = '';
          leftWingGroupRef.current.setAttribute(
            'transform',
            `translate(${SPINE_X}, ${SPINE_Y}) skewY(${leftWingSkew.toFixed(2)}) scale(${leftWingScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`
          );
        } else {
          leftWingGroupRef.current.style.display = 'none';
        }
      }

      if (frontFlapGroupRef.current) {
        if (!isPastHalfOpen) {
          frontFlapGroupRef.current.style.display = '';
          frontFlapGroupRef.current.setAttribute(
            'transform',
            `translate(${SPINE_X}, ${SPINE_Y}) skewY(${frontFlapSkew.toFixed(2)}) scale(${frontFlapScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`
          );
        } else {
          frontFlapGroupRef.current.style.display = 'none';
        }
      }

      if (ribbonPathRef.current) {
        ribbonPathRef.current.style.opacity = ribbonReveal.toFixed(3);
        ribbonPathRef.current.style.transform = `scaleY(${(0.3 + 0.7 * ribbonReveal).toFixed(3)})`;
      }

      // Dip pen kinematics & ink flow
      let nibX = INKPOT_MOUTH.x;
      let nibY = 48;
      let nibAngle = 22;
      let sigDrawRatio = 0;
      let flourishDrawRatio = 0;
      let inkBeadVisible = false;
      let inkRippleRatio = 0;

      if (openEase < 0.62) {
        const settle = easeInOutSine(clamp01(openEase / 0.62));
        nibX = INKPOT_MOUTH.x;
        nibY = lerp(42, 54, settle);
        nibAngle = lerp(19, 24, settle);
      } else if (p < 0.14) {
        const t = clamp01(p / 0.14);
        if (t < 0.55) {
          const dipT = easeInOutSine(t / 0.55);
          nibX = INKPOT_MOUTH.x;
          nibY = lerp(54, INKPOT_INK_DEPTH.y, dipT);
          nibAngle = lerp(24, 18, dipT);
          if (dipT > 0.42) {
            inkRippleRatio = (dipT - 0.42) / 0.58;
          }
        } else {
          const liftT = easeInOutSine((t - 0.55) / 0.45);
          nibX = INKPOT_INK_DEPTH.x;
          nibY = lerp(INKPOT_INK_DEPTH.y, 60, liftT);
          nibAngle = lerp(18, 28, liftT);
          inkBeadVisible = true;
          inkRippleRatio = 1;
        }
      } else if (p < 0.26) {
        const t = easeInOutSine(clamp01((p - 0.14) / 0.12));
        const arcLift = Math.sin(t * Math.PI) * 14;
        nibX = lerp(INKPOT_MOUTH.x, startPt.x, t);
        nibY = lerp(60, startPt.y, t) - arcLift;
        nibAngle = lerp(28, 34, t);
        inkBeadVisible = true;
      } else if (p < 0.90) {
        const t = clamp01((p - 0.26) / 0.64);
        sigDrawRatio = t;
        if (sigPath) {
          const dist = sigLen * t;
          const pt = sigPath.getPointAtLength(dist);
          const prevPt = sigPath.getPointAtLength(Math.max(0, dist - 2.5));
          const dx = pt.x - prevPt.x;
          const dy = pt.y - prevPt.y;
          nibX = pt.x;
          nibY = pt.y;
          nibAngle = 33 + Math.max(-5.5, Math.min(5.5, dy * 1.3 - dx * 0.2));
        } else {
          nibX = lerp(startPt.x, endSigPt.x, t);
          nibY = lerp(startPt.y, endSigPt.y, t);
          nibAngle = 33;
        }
        inkBeadVisible = true;
      } else if (p < 0.97) {
        sigDrawRatio = 1;
        const t = easeInOutSine(clamp01((p - 0.90) / 0.07));
        flourishDrawRatio = t;
        if (flourishPath) {
          const pt = flourishPath.getPointAtLength(flourishLen * t);
          nibX = pt.x;
          nibY = pt.y;
        } else {
          nibX = lerp(startFlourishPt.x, endFlourishPt.x, t);
          nibY = lerp(startFlourishPt.y, endFlourishPt.y, t);
        }
        nibAngle = 34;
        inkBeadVisible = true;
      } else {
        sigDrawRatio = 1;
        flourishDrawRatio = 1;
        const t = easeOutCubic(clamp01((p - 0.97) / 0.03));
        nibX = lerp(endFlourishPt.x, 266, t);
        nibY = lerp(endFlourishPt.y, 70, t);
        nibAngle = lerp(34, 23, t);
      }

      if (sigPath) {
        sigPath.setAttribute('stroke-dashoffset', (sigLen * (1 - sigDrawRatio)).toFixed(2));
      }
      if (flourishPath) {
        flourishPath.setAttribute('stroke-dashoffset', (flourishLen * (1 - flourishDrawRatio)).toFixed(2));
      }

      if (wetGlintRef.current) {
        if (sigDrawRatio > 0 && sigDrawRatio < 1) {
          wetGlintRef.current.style.display = '';
          wetGlintRef.current.setAttribute('cx', nibX.toFixed(2));
          wetGlintRef.current.setAttribute('cy', nibY.toFixed(2));
        } else {
          wetGlintRef.current.style.display = 'none';
        }
      }

      if (inkRippleRef.current) {
        if (inkRippleRatio > 0 && inkRippleRatio < 1) {
          inkRippleRef.current.style.display = '';
          inkRippleRef.current.setAttribute('rx', (6 + inkRippleRatio * 8).toFixed(2));
          inkRippleRef.current.setAttribute('ry', (2 + inkRippleRatio * 2.8).toFixed(2));
          inkRippleRef.current.setAttribute('opacity', (1 - inkRippleRatio).toFixed(3));
        } else {
          inkRippleRef.current.style.display = 'none';
        }
      }

      if (penGroupRef.current) {
        penGroupRef.current.setAttribute(
          'transform',
          `translate(${nibX.toFixed(2)}, ${nibY.toFixed(2)}) rotate(${nibAngle.toFixed(2)})`
        );
      }

      if (inkBeadRef.current) {
        inkBeadRef.current.style.display = inkBeadVisible ? '' : 'none';
      }

      if (sealGroupRef.current) {
        const sealT = easeOutCubic(clamp01((p - 0.94) / 0.05));
        sealGroupRef.current.style.opacity = sealT.toFixed(3);
        sealGroupRef.current.setAttribute(
          'transform',
          `translate(226, 121) scale(${lerp(0.82, 1, sealT).toFixed(3)})`
        );
      }

      if (ringCircleRef.current) {
        const offset = RING_CIRCUMFERENCE * (1 - clamp01(p));
        ringCircleRef.current.style.strokeDashoffset = offset.toFixed(2);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (!reducedMotion) {
        openProgress = clamp01((now - mountedAt) / BOOK_OPEN_DURATION_MS);
        const goal = openProgress < 0.6 ? Math.min(targetRef.current, 0.04) : targetRef.current;
        const remaining = goal - visualProgress;

        if (Math.abs(remaining) < 0.002) {
          visualProgress = goal;
          velocity = 0;
        } else {
          let desiredVel = remaining * 2.8;
          if (desiredVel > MAX_SIGN_SPEED) desiredVel = MAX_SIGN_SPEED;
          if (desiredVel < -MAX_SIGN_SPEED) desiredVel = -MAX_SIGN_SPEED;
          if (remaining > 0.004 && desiredVel < 0.14) {
            desiredVel = Math.min(remaining / dt, 0.14);
          }

          const maxDeltaV = MAX_ACCEL * dt;
          if (desiredVel > velocity) {
            velocity = Math.min(desiredVel, velocity + maxDeltaV);
          } else {
            velocity = Math.max(desiredVel, velocity - maxDeltaV * 1.4);
          }
          visualProgress = clamp01(visualProgress + velocity * dt);
        }
      } else {
        openProgress = 1;
        visualProgress = targetRef.current;
      }

      applyScene(openProgress, visualProgress);

      const pct = Math.min(100, Math.round(visualProgress * 100));
      if (pct !== lastShownPct) {
        lastShownPct = pct;
        setDisplayPercent(pct);
      }
      const doneNow = visualProgress >= 0.985;
      if (doneNow !== lastComplete) {
        lastComplete = doneNow;
        setIsComplete(doneNow);
      }

      rafId = requestAnimationFrame(tick);
    };

    applyScene(openProgress, visualProgress);
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const bookInitial = (book.title || 'ব').trim().charAt(0);

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full rounded-xl bg-[var(--surface-subtle)]/50 border border-[var(--line)]/60 p-4 sm:p-5 flex flex-col gap-3.5 animate-fade-in"
    >
      {/* Conventional Download Header Row (Circular Progress Ring + Status + Telemetry + Cancel) */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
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
                stroke="var(--line)"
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
            {isComplete ? (
              <Check className="w-3.5 h-3.5 text-[var(--brand)] animate-scale-in" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
            )}
          </div>

          <div className="flex flex-col min-w-0">
            <span className="text-xs sm:text-sm font-semibold text-[var(--ink)] truncate">
              {statusLabel}
            </span>
            <span className="text-[11px] text-[var(--muted)] truncate">
              {book.title}
              <span aria-hidden="true"> · </span>
              PDF
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 tabular-nums text-xs">
          {totalBytes && totalBytes > 0 ? (
            <span className="hidden sm:inline text-[var(--muted)] font-mono">
              {loadedBytes > 0 && loadedBytes < totalBytes
                ? `${formatFileSize(loadedBytes)} / ${formatFileSize(totalBytes)}`
                : formatFileSize(totalBytes)}
            </span>
          ) : loadedBytes > 0 ? (
            <span className="hidden sm:inline text-[var(--muted)] font-mono">
              {formatFileSize(loadedBytes)}
            </span>
          ) : null}
          <span className="font-mono font-semibold text-[var(--brand)]">
            {formatNumber(displayPercent)}%
          </span>
          {onCancel && !isComplete && (
            <button
              type="button"
              onClick={onCancel}
              aria-label={lang === 'bn' ? 'বাতিল' : 'Cancel'}
              className="inline-flex items-center gap-1 text-[var(--muted)] hover:text-[var(--danger)] font-medium transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Scholarly Book-Opening + Inkpot + Dip-Pen Scene */}
      <div className="w-full max-w-[400px] mx-auto">
        <svg
          viewBox="0 0 340 162"
          className="w-full h-auto overflow-visible select-none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="bookDeskCover" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--brand)" />
              <stop offset="100%" stopColor="var(--brand-800)" />
            </linearGradient>
            <linearGradient id="nibMetal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F0D78C" />
              <stop offset="55%" stopColor="#C89E46" />
              <stop offset="100%" stopColor="#8A641E" />
            </linearGradient>
            <linearGradient id="penWood" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1E2926" />
              <stop offset="45%" stopColor="#324640" />
              <stop offset="100%" stopColor="#121A18" />
            </linearGradient>
            <clipPath id="miniCoverClip">
              <rect x="27" y="29" width="32" height="46" rx="2" />
            </clipPath>
            <clipPath id="frontCoverClip">
              <rect x="166" y="34" width="64" height="92" rx="3" />
            </clipPath>
          </defs>

          {/* Subtle desk shadow beneath book (expands smoothly as book unfolds) */}
          <ellipse ref={shadowEllipseRef} cx="198" cy="151" rx="64" ry="6.5" fill="rgba(0,0,0,0.14)" />

          {/* Right Hardcover Backing (always anchored on the desk) */}
          <path
            d="M 135 14 L 255 14 Q 260 14 260 19 L 260 145 Q 260 150 255 150 L 135 150 Z"
            fill="url(#bookDeskCover)"
            stroke="var(--brand-900)"
            strokeWidth="1.1"
          />

          {/* Right Page (Reveals smoothly once cover swings past 90 deg) */}
          <g ref={rightPageGroupRef} style={{ opacity: 0 }}>
            <path
              d="M 138 23 L 253 20 L 253 139 L 138 142 Z"
              fill="var(--surface)"
              stroke="var(--line)"
              strokeWidth="0.8"
            />
            <path
              d="M 138 142 L 253 139 L 255 142 L 138 145 Z"
              fill="var(--surface-subtle)"
              stroke="var(--line)"
              strokeWidth="0.6"
            />

            {/* Personal Copy Inner Frame */}
            <rect
              x="147"
              y="29"
              width="97"
              height="103"
              rx="2"
              fill="none"
              stroke="var(--brand)"
              strokeOpacity="0.3"
              strokeWidth="0.85"
            />
            <text
              x="195.5"
              y="41"
              textAnchor="middle"
              fill="var(--brand)"
              fontSize="6.4"
              fontWeight="700"
              letterSpacing="0.9"
            >
              {lang === 'bn' ? 'ব্যক্তিগত কপি' : 'PERSONAL COPY'}
            </text>
            <line x1="162" y1="47" x2="229" y2="47" stroke="var(--line)" strokeWidth="0.7" />

            {/* Signer Name */}
            <text
              x="195.5"
              y="62"
              textAnchor="middle"
              fill="var(--ink)"
              fontSize="8.4"
              fontWeight="600"
              className="font-display"
            >
              {(signerName || (lang === 'bn' ? 'পাঠক' : 'Reader')).slice(0, 18)}
              {(signerName?.length || 0) > 18 ? '…' : ''}
            </text>
            <line x1="158" y1="69" x2="233" y2="69" stroke="var(--line)" strokeWidth="0.6" strokeDasharray="2 2" />

            {/* Signature Baseline */}
            <line x1="154" y1="108" x2="237" y2="108" stroke="var(--muted)" strokeOpacity="0.45" strokeWidth="0.75" />
            <text x="155" y="118" fill="var(--text-muted)" fontSize="5.8">
              {lang === 'bn' ? 'পাঠকের স্বাক্ষর' : 'Reader Signature'}
            </text>

            {/* Live Ink Signature Path */}
            <path
              ref={sigPathRef}
              d={SIGNATURE_PATH}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              ref={flourishPathRef}
              d={FLOURISH_PATH}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="1.2"
              strokeLinecap="round"
              opacity="0.85"
            />

            {/* Wet Ink Glint right where nib touches paper */}
            <circle
              ref={wetGlintRef}
              cx="156"
              cy="95"
              r="1.9"
              fill="var(--brand)"
              opacity="0.85"
              style={{ display: 'none' }}
            />

            {/* Authoritative Seal Stamp */}
            <g ref={sealGroupRef} transform="translate(226, 121) scale(0.82)" style={{ opacity: 0 }}>
              <circle cx="0" cy="0" r="10.5" fill="var(--brand-50)" stroke="var(--brand)" strokeWidth="1" />
              <circle cx="0" cy="0" r="7.8" fill="none" stroke="var(--brand)" strokeWidth="0.55" strokeDasharray="1.6 1.2" />
              <path
                d="M -3.2 0.3 L -0.8 2.6 L 3.8 -2.2"
                fill="none"
                stroke="var(--brand)"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          </g>

          {/* Left Unfolding Wing (Unfolds smoothly from spine x=136 out to x=12 after 90 deg) */}
          <g ref={leftWingGroupRef} style={{ display: 'none' }}>
            <path
              d="M 17 14 L 136 14 L 136 150 L 17 150 Q 12 150 12 145 L 12 19 Q 12 14 17 14 Z"
              fill="url(#bookDeskCover)"
              stroke="var(--brand-900)"
              strokeWidth="1.1"
            />
            <path
              d="M 19 20 L 134 23 L 134 142 L 19 139 Z"
              fill="var(--surface)"
              stroke="var(--line)"
              strokeWidth="0.8"
            />
            <path
              d="M 19 139 L 134 142 L 134 145 L 17 142 Z"
              fill="var(--surface-subtle)"
              stroke="var(--line)"
              strokeWidth="0.6"
            />

            {book.cover_url ? (
              <g clipPath="url(#miniCoverClip)">
                <image
                  href={book.cover_url}
                  x="27"
                  y="29"
                  width="32"
                  height="46"
                  preserveAspectRatio="xMidYMid slice"
                />
              </g>
            ) : (
              <g>
                <rect x="27" y="29" width="32" height="46" rx="2" fill="var(--brand-800)" />
                <rect x="30" y="32" width="26" height="40" rx="1" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.7" />
                <text x="43" y="56" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="700" className="font-display">
                  {bookInitial}
                </text>
              </g>
            )}
            <rect x="27" y="29" width="32" height="46" rx="2" fill="none" stroke="var(--line)" strokeWidth="0.7" />

            <text x="65" y="42" fill="var(--ink)" fontSize="8.2" fontWeight="700" className="font-display">
              {(book.title || '').slice(0, 14)}
              {(book.title?.length || 0) > 14 ? '…' : ''}
            </text>
            <text x="65" y="54" fill="var(--muted)" fontSize="6.6">
              {(book.author || '').slice(0, 16)}
              {(book.author?.length || 0) > 16 ? '…' : ''}
            </text>
            <line x1="65" y1="63" x2="118" y2="63" stroke="var(--brand)" strokeOpacity="0.45" strokeWidth="1" />
            <line x1="27" y1="88" x2="122" y2="88" stroke="var(--line)" strokeWidth="0.8" />
            <line x1="27" y1="98" x2="116" y2="98" stroke="var(--line)" strokeWidth="0.8" opacity="0.75" />
            <line x1="27" y1="108" x2="120" y2="108" stroke="var(--line)" strokeWidth="0.8" opacity="0.65" />
            <line x1="27" y1="118" x2="105" y2="118" stroke="var(--line)" strokeWidth="0.8" opacity="0.55" />
          </g>

          {/* Closed Front Cover Flap (visible 0 -> 90 deg as the book opens from closed state) */}
          <g ref={frontFlapGroupRef}>
            <path
              d="M 255 18 L 262 20 L 262 146 L 255 148 Z"
              fill="var(--surface-subtle)"
              stroke="var(--line)"
              strokeWidth="0.6"
            />
            <path
              d="M 136 14 L 255 14 Q 260 14 260 19 L 260 145 Q 260 150 255 150 L 136 150 Z"
              fill="url(#bookDeskCover)"
              stroke="var(--brand-900)"
              strokeWidth="1.1"
            />
            <rect
              x="146"
              y="22"
              width="105"
              height="120"
              rx="3"
              fill="none"
              stroke="rgba(240,215,140,0.4)"
              strokeWidth="0.8"
            />
            {book.cover_url ? (
              <g clipPath="url(#frontCoverClip)">
                <image
                  href={book.cover_url}
                  x="166"
                  y="34"
                  width="64"
                  height="92"
                  preserveAspectRatio="xMidYMid slice"
                />
              </g>
            ) : (
              <text
                x="198"
                y="90"
                textAnchor="middle"
                fill="rgba(255,255,255,0.92)"
                fontSize="30"
                fontWeight="700"
                className="font-display"
              >
                {bookInitial}
              </text>
            )}
            <rect
              x="166"
              y="34"
              width="64"
              height="92"
              rx="3"
              fill="none"
              stroke="rgba(240,215,140,0.45)"
              strokeWidth="0.8"
            />
          </g>

          {/* Center Spine Binding & Unfurling Bookmark Ribbon */}
          <rect x="131" y="14" width="10" height="136" fill="var(--brand-900)" opacity="0.45" />
          <path
            ref={ribbonPathRef}
            d="M 134 142 L 134 156 L 137.5 152 L 141 156 L 141 142 Z"
            fill="var(--vote)"
            style={{
              opacity: 0,
              transform: 'scaleY(0.3)',
              transformOrigin: '137.5px 142px',
            }}
          />

          {/* Faceted Glass Inkpot / Doat ("দোয়াত") — Collar center at (292, 74) */}
          <g transform="translate(272, 62)">
            <ellipse cx="20" cy="48" rx="18" ry="4" fill="rgba(0,0,0,0.16)" />
            <path
              d="M 6 20 L 12 14 L 28 14 L 34 20 L 36 42 C 36 45, 33.5 47, 30 47 L 10 47 C 6.5 47, 4 45, 4 42 Z"
              fill="var(--surface)"
              fillOpacity="0.92"
              stroke="var(--line)"
              strokeWidth="1"
            />
            <path
              d="M 6.5 24 C 13 22.5, 27 25.5, 33.5 24 L 34.5 41.5 C 34.5 43.5, 32.5 45, 30 45 L 10 45 C 7.5 45, 5.5 43.5, 5.5 41.5 Z"
              fill="var(--brand)"
              opacity="0.9"
            />
            <line x1="9.5" y1="22" x2="8.5" y2="41" stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" strokeLinecap="round" />
            <rect x="13" y="9" width="14" height="5.5" rx="1" fill="url(#nibMetal)" stroke="#705116" strokeWidth="0.65" />
            <ellipse cx="20" cy="12" rx="6.2" ry="2.2" fill="var(--brand-950)" />
            <ellipse
              ref={inkRippleRef}
              cx="20"
              cy="12"
              rx="6"
              ry="2"
              fill="none"
              stroke="var(--brand)"
              strokeWidth="1"
              style={{ display: 'none' }}
            />
          </g>

          {/* Precision Dip Pen — Sharp Nib Tip is EXACTLY at local (0, 0) */}
          <g ref={penGroupRef} transform="translate(292, 48) rotate(22)">
            <path
              d="M -2.3 -16 L -1.3 -62 Q 0 -64.5 1.3 -62 L 2.3 -16 Z"
              fill="url(#penWood)"
              stroke="#0F1513"
              strokeWidth="0.5"
            />
            <rect x="-2.5" y="-16.5" width="5" height="3.5" rx="0.6" fill="url(#nibMetal)" />
            <path
              d="M 0 0 L -3 -8.5 L -2.2 -13 L 2.2 -13 L 3 -8.5 Z"
              fill="url(#nibMetal)"
              stroke="#6E5015"
              strokeWidth="0.5"
            />
            <line x1="0" y1="0" x2="0" y2="-7.8" stroke="#18181B" strokeWidth="0.55" />
            <circle cx="0" cy="-8.2" r="0.65" fill="#18181B" />
            <circle ref={inkBeadRef} cx="0" cy="0" r="1.45" fill="var(--brand)" style={{ display: 'none' }} />
          </g>
        </svg>
      </div>
    </div>
  );
};
