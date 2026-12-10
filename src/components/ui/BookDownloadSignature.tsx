import React, { useEffect, useRef, useState } from 'react';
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
const BOOK_OPEN_DURATION_MS = 560;
const SPINE_X = 136;
const SPINE_Y = 82;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Live Progress-Driven Book-Opening, Inkwell & Dip-Pen Signature Stage
 * Unfolds the closed book on click, then geometrically tracks the signature
 * SVG path via getPointAtLength() in sync with PDF download progress.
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

  const sigPathRef = useRef<SVGPathElement | null>(null);
  const flourishPathRef = useRef<SVGPathElement | null>(null);

  const [sigLen, setSigLen] = useState(140);
  const [flourishLen, setFlourishLen] = useState(84);
  const [openProgress, setOpenProgress] = useState(0);
  const [displayProgress, setDisplayProgress] = useState(0);
  const targetRef = useRef(targetProgress);
  targetRef.current = clamp01(targetProgress);

  useEffect(() => {
    if (sigPathRef.current) {
      setSigLen(sigPathRef.current.getTotalLength() || 140);
    }
    if (flourishPathRef.current) {
      setFlourishLen(flourishPathRef.current.getTotalLength() || 84);
    }
  }, []);

  // Synchronized book-unfolding on mount + frame-rate-independent 60fps progress follower
  useEffect(() => {
    let rafId = 0;
    const mountedAt = performance.now();
    let lastTime = mountedAt;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const elapsed = now - mountedAt;
      const nextOpen = clamp01(elapsed / BOOK_OPEN_DURATION_MS);
      setOpenProgress(nextOpen);

      // Keep pen poised cleanly until the book has mostly unfolded, then track targetProgress smoothly
      setDisplayProgress((prev) => {
        const target = nextOpen < 0.65 ? Math.min(targetRef.current, 0.04) : targetRef.current;
        const diff = target - prev;
        if (Math.abs(diff) < 0.002) {
          return target;
        }
        const alpha = 1 - Math.exp(-12 * dt);
        return clamp01(prev + diff * alpha);
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Book fold-open geometry (0 = closed hardcover on right, 1 = flat two-page spread)
  const openEase = 1 - Math.pow(1 - clamp01(openProgress), 2.4);
  const openAngle = Math.PI * (1 - openEase); // π -> 0
  const cosOpen = Math.cos(openAngle); // -1 -> +1
  const sinOpen = Math.sin(openAngle);

  const isPastHalfOpen = cosOpen >= 0;
  const frontFlapScale = Math.max(0.001, -cosOpen);
  const frontFlapSkew = -sinOpen * 6.5;
  const leftWingScale = Math.max(0.001, cosOpen);
  const leftWingSkew = sinOpen * 5.2;

  const rightPageReveal = clamp01((openEase - 0.48) / 0.25);
  const shadowSpread = clamp01((openEase - 0.15) / 0.85);
  const shadowCx = lerp(198, 136, shadowSpread);
  const shadowRx = lerp(64, 124, shadowSpread);
  const ribbonReveal = clamp01((openEase - 0.68) / 0.32);

  // Compute exact world coordinates for the nib tip (0,0), ink stroke, ripple, and seal
  const p = clamp01(displayProgress);
  let nibX = 292;
  let nibY = 48;
  let nibAngle = 24;
  let sigDrawRatio = 0;
  let flourishDrawRatio = 0;
  let inkBeadVisible = false;
  let inkRippleRatio = 0; // 0..1 when dipping into inkpot

  const sigPath = sigPathRef.current;
  const flourishPath = flourishPathRef.current;

  const startPt = sigPath ? sigPath.getPointAtLength(0) : { x: 156, y: 95 };
  const endSigPt = sigPath ? sigPath.getPointAtLength(sigLen) : { x: 238, y: 84 };
  const startFlourishPt = flourishPath ? flourishPath.getPointAtLength(0) : { x: 156, y: 103 };
  const endFlourishPt = flourishPath ? flourishPath.getPointAtLength(flourishLen) : { x: 238, y: 101 };

  if (openEase < 0.65) {
    // Pen rests gently poised above the inkpot while the book unfolds open
    const settle = clamp01(openEase / 0.65);
    nibX = INKPOT_MOUTH.x;
    nibY = lerp(42, 54, settle);
    nibAngle = lerp(20, 24, settle);
  } else if (p < 0.14) {
    // Phase 1: Lower pen straight into the inkwell mouth (দোয়াত)
    const t = clamp01(p / 0.14);
    if (t < 0.55) {
      const dipT = t / 0.55;
      nibX = INKPOT_MOUTH.x;
      nibY = lerp(54, INKPOT_INK_DEPTH.y, dipT);
      nibAngle = lerp(24, 18, dipT);
      if (dipT > 0.45) {
        inkRippleRatio = (dipT - 0.45) / 0.55;
      }
    } else {
      const liftT = (t - 0.55) / 0.45;
      nibX = INKPOT_INK_DEPTH.x;
      nibY = lerp(INKPOT_INK_DEPTH.y, 60, liftT);
      nibAngle = lerp(18, 28, liftT);
      inkBeadVisible = true;
      inkRippleRatio = 1;
    }
  } else if (p < 0.26) {
    // Phase 2: Carry ink smoothly from inkpot to the start of signature on our book
    const t = clamp01((p - 0.14) / 0.12);
    const arcLift = Math.sin(t * Math.PI) * 14;
    nibX = lerp(INKPOT_MOUTH.x, startPt.x, t);
    nibY = lerp(60, startPt.y, t) - arcLift;
    nibAngle = lerp(28, 34, t);
    inkBeadVisible = true;
  } else if (p < 0.90) {
    // Phase 3: Trace the exact calligraphic signature path point-by-point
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
      nibAngle = 33 + Math.max(-6, Math.min(6, dy * 1.4 - dx * 0.2));
    } else {
      nibX = lerp(startPt.x, endSigPt.x, t);
      nibY = lerp(startPt.y, endSigPt.y, t);
      nibAngle = 33;
    }
    inkBeadVisible = true;
  } else if (p < 0.97) {
    // Phase 4: Draw underline flourish smoothly
    sigDrawRatio = 1;
    const t = clamp01((p - 0.90) / 0.07);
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
    // Phase 5: Lift pen calmly aside & lock ownership seal
    sigDrawRatio = 1;
    flourishDrawRatio = 1;
    const t = clamp01((p - 0.97) / 0.03);
    nibX = lerp(endFlourishPt.x, 266, t);
    nibY = lerp(endFlourishPt.y, 72, t);
    nibAngle = lerp(34, 24, t);
  }

  const sealVisible = p >= 0.95;
  const percentDisplay = Math.round(p * 100);
  const bookInitial = (book.title || 'ব').trim().charAt(0);

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full rounded-xl bg-[var(--surface-subtle)]/45 p-4 sm:p-5 flex flex-col gap-3 animate-fade-in"
    >
      {/* Inline Scholarly Book-Opening + Inkpot + Dip-Pen Scene */}
      <div className="w-full max-w-[420px] mx-auto">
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

          {/* Subtle desk shadow beneath book (expands as book unfolds) */}
          <ellipse cx={shadowCx.toFixed(1)} cy="151" rx={shadowRx.toFixed(1)} ry="6.5" fill="rgba(0,0,0,0.14)" />

          {/* Right Hardcover Backing (always anchored on the desk) */}
          <path
            d="M 135 14 L 255 14 Q 260 14 260 19 L 260 145 Q 260 150 255 150 L 135 150 Z"
            fill="url(#bookDeskCover)"
            stroke="var(--brand-900)"
            strokeWidth="1.1"
          />

          {/* Right Page (Reveals smoothly once cover swings past 90 deg) */}
          <g style={{ opacity: rightPageReveal }}>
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

            {/* Live Ink Signature Path (Stroke strictly follows real progress) */}
            <path
              ref={sigPathRef}
              d={SIGNATURE_PATH}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={sigLen}
              strokeDashoffset={sigLen * (1 - sigDrawRatio)}
            />
            <path
              ref={flourishPathRef}
              d={FLOURISH_PATH}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="1.2"
              strokeLinecap="round"
              opacity="0.85"
              strokeDasharray={flourishLen}
              strokeDashoffset={flourishLen * (1 - flourishDrawRatio)}
            />

            {/* Wet Ink Glint right where nib touches paper */}
            {sigDrawRatio > 0 && sigDrawRatio < 1 && (
              <circle cx={nibX} cy={nibY} r="1.9" fill="var(--brand)" opacity="0.85" />
            )}

            {/* Authoritative Seal Stamp (Appears only once done) */}
            <g
              transform={`translate(226, 121) scale(${sealVisible ? 1 : 0.85})`}
              style={{
                opacity: sealVisible ? 1 : 0,
                transition: 'opacity 180ms ease-out, transform 180ms ease-out',
              }}
            >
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
          {isPastHalfOpen && (
            <g
              transform={`translate(${SPINE_X}, ${SPINE_Y}) skewY(${leftWingSkew.toFixed(2)}) scale(${leftWingScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`}
            >
              {/* Left Hardcover Board */}
              <path
                d="M 17 14 L 136 14 L 136 150 L 17 150 Q 12 150 12 145 L 12 19 Q 12 14 17 14 Z"
                fill="url(#bookDeskCover)"
                stroke="var(--brand-900)"
                strokeWidth="1.1"
              />

              {/* Left Page */}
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

              {/* Book Cover Thumbnail or Cloth Monogram on Left Page */}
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

              {/* Book Title & Author next to thumbnail */}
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
          )}

          {/* Closed Front Cover Flap (visible 0 -> 90 deg as the book opens from closed state) */}
          {!isPastHalfOpen && (
            <g
              transform={`translate(${SPINE_X}, ${SPINE_Y}) skewY(${frontFlapSkew.toFixed(2)}) scale(${frontFlapScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`}
            >
              {/* Page Edge Thickness visible before opening */}
              <path
                d="M 255 18 L 262 20 L 262 146 L 255 148 Z"
                fill="var(--surface-subtle)"
                stroke="var(--line)"
                strokeWidth="0.6"
              />
              {/* Front Hardcover Board */}
              <path
                d="M 136 14 L 255 14 Q 260 14 260 19 L 260 145 Q 260 150 255 150 L 136 150 Z"
                fill="url(#bookDeskCover)"
                stroke="var(--brand-900)"
                strokeWidth="1.1"
              />
              {/* Decorative Gold Rule Frame on Closed Cover */}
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
          )}

          {/* Center Spine Binding & Unfurling Bookmark Ribbon */}
          <rect x="131" y="14" width="10" height="136" fill="var(--brand-900)" opacity="0.45" />
          <path
            d="M 134 142 L 134 156 L 137.5 152 L 141 156 L 141 142 Z"
            fill="var(--vote)"
            style={{
              opacity: ribbonReveal,
              transform: `scaleY(${(0.3 + 0.7 * ribbonReveal).toFixed(3)})`,
              transformOrigin: '137.5px 142px',
            }}
          />

          {/* Faceted Glass Inkpot / Doat ("দোয়াত") — Collar center at (292, 74) */}
          <g transform="translate(272, 62)">
            <ellipse cx="20" cy="48" rx="18" ry="4" fill="rgba(0,0,0,0.16)" />
            {/* Glass Bottle Body */}
            <path
              d="M 6 20 L 12 14 L 28 14 L 34 20 L 36 42 C 36 45, 33.5 47, 30 47 L 10 47 C 6.5 47, 4 45, 4 42 Z"
              fill="var(--surface)"
              fillOpacity="0.92"
              stroke="var(--line)"
              strokeWidth="1"
            />
            {/* Archival Ink Reservoir Inside */}
            <path
              d="M 6.5 24 C 13 22.5, 27 25.5, 33.5 24 L 34.5 41.5 C 34.5 43.5, 32.5 45, 30 45 L 10 45 C 7.5 45, 5.5 43.5, 5.5 41.5 Z"
              fill="var(--brand)"
              opacity="0.9"
            />
            {/* Glass Specular Highlight */}
            <line x1="9.5" y1="22" x2="8.5" y2="41" stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" strokeLinecap="round" />
            {/* Brass Collar & Inkwell Opening */}
            <rect x="13" y="9" width="14" height="5.5" rx="1" fill="url(#nibMetal)" stroke="#705116" strokeWidth="0.65" />
            <ellipse cx="20" cy="12" rx="6.2" ry="2.2" fill="var(--brand-950)" />
            {/* Live Ink Dip Ripple when pen enters */}
            {inkRippleRatio > 0 && inkRippleRatio < 1 && (
              <ellipse
                cx="20"
                cy="12"
                rx={6 + inkRippleRatio * 8}
                ry={2 + inkRippleRatio * 2.8}
                fill="none"
                stroke="var(--brand)"
                strokeWidth="1"
                opacity={1 - inkRippleRatio}
              />
            )}
          </g>

          {/* Precision Dip Pen — Sharp Nib Tip is EXACTLY at local (0, 0) */}
          <g transform={`translate(${nibX.toFixed(2)}, ${nibY.toFixed(2)}) rotate(${nibAngle.toFixed(2)})`}>
            {/* Pen Tapered Wooden Shaft */}
            <path
              d="M -2.3 -16 L -1.3 -62 Q 0 -64.5 1.3 -62 L 2.3 -16 Z"
              fill="url(#penWood)"
              stroke="#0F1513"
              strokeWidth="0.5"
            />
            {/* Brass Ferrule Collar */}
            <rect x="-2.5" y="-16.5" width="5" height="3.5" rx="0.6" fill="url(#nibMetal)" />
            {/* Split Gold Nib */}
            <path
              d="M 0 0 L -3 -8.5 L -2.2 -13 L 2.2 -13 L 3 -8.5 Z"
              fill="url(#nibMetal)"
              stroke="#6E5015"
              strokeWidth="0.5"
            />
            {/* Nib Slit & Breather Hole */}
            <line x1="0" y1="0" x2="0" y2="-7.8" stroke="#18181B" strokeWidth="0.55" />
            <circle cx="0" cy="-8.2" r="0.65" fill="#18181B" />
            {/* Wet Ink Bead on Tip */}
            {inkBeadVisible && <circle cx="0" cy="0" r="1.45" fill="var(--brand)" />}
          </g>
        </svg>
      </div>

      {/* Real Processing Progress Bar & Live Status */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="font-medium text-[var(--ink)] truncate">{statusLabel}</span>
          <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
            {totalBytes && totalBytes > 0 ? (
              <span className="text-[var(--muted)]">
                {loadedBytes > 0 && loadedBytes < totalBytes
                  ? `${formatFileSize(loadedBytes)} / ${formatFileSize(totalBytes)}`
                  : formatFileSize(totalBytes)}
              </span>
            ) : loadedBytes > 0 ? (
              <span className="text-[var(--muted)]">{formatFileSize(loadedBytes)}</span>
            ) : null}
            <span className="font-semibold text-[var(--brand)]">{formatNumber(percentDisplay)}%</span>
            {onCancel && p < 0.96 && (
              <button
                type="button"
                onClick={onCancel}
                className="text-[var(--muted)] hover:text-[var(--danger)] font-medium underline-offset-2 hover:underline cursor-pointer"
              >
                {lang === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
            )}
          </div>
        </div>

        <div className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
          <div
            className="h-full bg-[var(--brand)] rounded-full transition-[width] duration-100 ease-out"
            style={{ width: `${percentDisplay}%` }}
          />
        </div>
      </div>
    </div>
  );
};
