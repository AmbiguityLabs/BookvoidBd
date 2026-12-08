import React, { useEffect, useRef, useState } from 'react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';

export type DownloadSignatureStage =
  | 'verifying'
  | 'issuing'
  | 'cached'
  | 'streaming'
  | 'saving'
  | 'done';

export interface BookDownloadSignatureProps {
  book: Pick<Book, 'title' | 'author' | 'cover_url'>;
  signerName: string;
  /** Real backend/stream progress from 0 to 1 */
  targetProgress: number;
  stage: DownloadSignatureStage;
  statusLabel: string;
  loadedBytes?: number;
  totalBytes?: number | null;
  fromCache?: boolean;
  onCancel?: () => void;
}

const INKPOT_MOUTH = { x: 296, y: 58 };
const INKPOT_INK_DEPTH = { x: 296, y: 67 };
const SIGNATURE_PATH =
  'M 146 66 C 150 52, 156 51, 158 63 C 160 70, 166 54, 171 58 C 175 61, 174 67, 181 62 C 187 56, 193 51, 197 60 C 200 66, 208 57, 214 55 C 218 53, 221 57, 225 56';
const FLOURISH_PATH = 'M 146 73 Q 186 68 225 71';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Ex-Libris Authorization Folio & Live Ink Signature Dock
 * Grounded on a single editorial baseline (y=96), geometrically driven by real
 * verification, signed ticket reuse, and ReadableStream byte progress.
 */
export const BookDownloadSignature: React.FC<BookDownloadSignatureProps> = ({
  book,
  signerName,
  targetProgress,
  stage,
  statusLabel,
  loadedBytes = 0,
  totalBytes = null,
  fromCache = false,
  onCancel,
}) => {
  const { lang, formatNumber, formatFileSize } = useI18n();

  const sigPathRef = useRef<SVGPathElement | null>(null);
  const flourishPathRef = useRef<SVGPathElement | null>(null);

  const [sigLen, setSigLen] = useState(132);
  const [flourishLen, setFlourishLen] = useState(80);
  const [displayProgress, setDisplayProgress] = useState(() => clamp01(targetProgress));
  const targetRef = useRef(clamp01(targetProgress));
  targetRef.current = clamp01(targetProgress);

  useEffect(() => {
    if (sigPathRef.current) {
      setSigLen(sigPathRef.current.getTotalLength() || 132);
    }
    if (flourishPathRef.current) {
      setFlourishLen(flourishPathRef.current.getTotalLength() || 80);
    }
  }, []);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      setDisplayProgress((prev) => {
        const target = targetRef.current;
        const diff = target - prev;
        if (Math.abs(diff) < 0.002) return target;
        return prev + diff * 0.28;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const p = clamp01(displayProgress);
  const sigPath = sigPathRef.current;
  const flourishPath = flourishPathRef.current;

  const startPt = sigPath ? sigPath.getPointAtLength(0) : { x: 146, y: 66 };
  const endSigPt = sigPath ? sigPath.getPointAtLength(sigLen) : { x: 225, y: 56 };
  const startFlourishPt = flourishPath ? flourishPath.getPointAtLength(0) : { x: 146, y: 73 };
  const endFlourishPt = flourishPath ? flourishPath.getPointAtLength(flourishLen) : { x: 225, y: 71 };

  let nibX = INKPOT_MOUTH.x;
  let nibY = 44;
  let nibAngle = 24;
  let sigDrawRatio = 0;
  let flourishDrawRatio = 0;
  let inkBeadVisible = false;
  let inkRippleRatio = 0;

  if (stage === 'verifying' && p < 0.14) {
    // Calmly poised above inkwell while Turnstile verifies
    nibX = INKPOT_MOUTH.x;
    nibY = lerp(42, 48, clamp01(p / 0.12));
    nibAngle = 22;
  } else if (!fromCache && p < 0.18) {
    // Issuing ticket: dip cleanly into the inkpot ("দোয়াত")
    const t = clamp01(p / 0.18);
    if (t < 0.55) {
      const dipT = t / 0.55;
      nibX = INKPOT_MOUTH.x;
      nibY = lerp(48, INKPOT_INK_DEPTH.y, dipT);
      nibAngle = lerp(22, 16, dipT);
      if (dipT > 0.4) inkRippleRatio = (dipT - 0.4) / 0.6;
    } else {
      const liftT = (t - 0.55) / 0.45;
      nibX = INKPOT_INK_DEPTH.x;
      nibY = lerp(INKPOT_INK_DEPTH.y, 46, liftT);
      nibAngle = lerp(16, 28, liftT);
      inkBeadVisible = true;
      inkRippleRatio = 1;
    }
  } else if (!fromCache && p < 0.27) {
    // Carry ink from inkwell to Ex-Libris signature start
    const t = clamp01((p - 0.18) / 0.09);
    const arcLift = Math.sin(t * Math.PI) * 10;
    nibX = lerp(INKPOT_MOUTH.x, startPt.x, t);
    nibY = lerp(46, startPt.y, t) - arcLift;
    nibAngle = lerp(28, 33, t);
    inkBeadVisible = true;
  } else if (p < 0.90) {
    // Trace signature strictly in proportion to actual streamed PDF bytes
    const startWindow = fromCache ? 0.15 : 0.27;
    const t = clamp01((p - startWindow) / (0.90 - startWindow));
    sigDrawRatio = t;
    if (sigPath) {
      const dist = sigLen * t;
      const pt = sigPath.getPointAtLength(dist);
      const prevPt = sigPath.getPointAtLength(Math.max(0, dist - 2));
      const dx = pt.x - prevPt.x;
      const dy = pt.y - prevPt.y;
      nibX = pt.x;
      nibY = pt.y;
      nibAngle = 32 + Math.max(-5, Math.min(5, dy * 1.2 - dx * 0.2));
    } else {
      nibX = lerp(startPt.x, endSigPt.x, t);
      nibY = lerp(startPt.y, endSigPt.y, t);
      nibAngle = 32;
    }
    inkBeadVisible = true;
  } else if (p < 0.97) {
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
    nibAngle = 33;
    inkBeadVisible = true;
  } else {
    sigDrawRatio = 1;
    flourishDrawRatio = 1;
    const t = clamp01((p - 0.97) / 0.03);
    nibX = lerp(endFlourishPt.x, 254, t);
    nibY = lerp(endFlourishPt.y, 58, t);
    nibAngle = lerp(33, 22, t);
  }

  const sealVisible = p >= 0.96 || stage === 'done';
  const percentDisplay = Math.round(p * 100);
  const monogram = (book.title || 'ব').trim().charAt(0);

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full folio-leaf folio-blend border border-[var(--line)]/75 px-4 py-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 animate-fade-in"
    >
      {/* Left: Grounded Editorial Folio + Inkwell SVG */}
      <div className="w-full max-w-[310px] sm:w-[270px] mx-auto sm:mx-0 shrink-0">
        <svg
          viewBox="0 0 340 112"
          className="w-full h-auto overflow-visible select-none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="folioNibMetal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#EED48A" />
              <stop offset="55%" stopColor="#C39A43" />
              <stop offset="100%" stopColor="#7C591A" />
            </linearGradient>
            <linearGradient id="folioPenShaft" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1A2421" />
              <stop offset="45%" stopColor="#2F423C" />
              <stop offset="100%" stopColor="#101816" />
            </linearGradient>
          </defs>

          {/* Grounded Desk Baseline */}
          <line x1="8" y1="96" x2="332" y2="96" stroke="var(--line)" strokeWidth="1" />

          {/* Hardcover Open Book Folio Seated on Baseline (y=96) */}
          <rect
            x="16"
            y="14"
            width="234"
            height="82"
            rx="3"
            fill="var(--brand-800)"
            stroke="var(--brand-900)"
            strokeWidth="0.9"
          />
          <rect x="129" y="14" width="8" height="82" fill="var(--brand-900)" opacity="0.4" />

          {/* Left Page */}
          <path
            d="M 21 18 L 132 20 L 132 92 L 21 90 Z"
            fill="var(--surface)"
            stroke="var(--line)"
            strokeWidth="0.7"
          />
          {/* Subtle Archival Monogram Stamp & Ruled Lines */}
          <rect
            x="30"
            y="27"
            width="24"
            height="34"
            rx="1.5"
            fill="var(--brand-50)"
            stroke="var(--brand)"
            strokeOpacity="0.35"
            strokeWidth="0.75"
          />
          <text
            x="42"
            y="48"
            textAnchor="middle"
            fill="var(--brand)"
            fontSize="12"
            fontWeight="700"
            className="font-display"
          >
            {monogram}
          </text>
          <line x1="62" y1="33" x2="120" y2="33" stroke="var(--ink)" strokeOpacity="0.45" strokeWidth="1.2" />
          <line x1="62" y1="42" x2="110" y2="42" stroke="var(--line)" strokeWidth="0.9" />
          <line x1="62" y1="50" x2="104" y2="50" stroke="var(--line)" strokeWidth="0.9" />
          <line x1="30" y1="71" x2="120" y2="71" stroke="var(--line)" strokeWidth="0.75" opacity="0.8" />
          <line x1="30" y1="79" x2="112" y2="79" stroke="var(--line)" strokeWidth="0.75" opacity="0.65" />

          {/* Right Page: Ex-Libris Authorization Signature */}
          <path
            d="M 134 20 L 245 18 L 245 90 L 134 92 Z"
            fill="var(--surface)"
            stroke="var(--line)"
            strokeWidth="0.7"
          />
          <text
            x="189.5"
            y="30"
            textAnchor="middle"
            fill="var(--brand)"
            fontSize="5.8"
            fontWeight="700"
            letterSpacing="0.8"
          >
            {lang === 'bn' ? 'স্বত্বাধিকার · EX LIBRIS' : 'EX LIBRIS'}
          </text>
          <line x1="152" y1="34" x2="227" y2="34" stroke="var(--line)" strokeWidth="0.65" />

          <text
            x="189.5"
            y="45"
            textAnchor="middle"
            fill="var(--ink)"
            fontSize="7.8"
            fontWeight="600"
            className="font-display"
          >
            {(signerName || 'Reader').slice(0, 18)}
          </text>

          {/* Signature Baseline */}
          <line x1="145" y1="78" x2="229" y2="78" stroke="var(--muted)" strokeOpacity="0.4" strokeWidth="0.7" />

          {/* Live Calligraphic Ink Stroke */}
          <path
            ref={sigPathRef}
            d={SIGNATURE_PATH}
            fill="none"
            stroke="var(--brand)"
            strokeWidth="1.9"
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
            strokeWidth="1.15"
            strokeLinecap="round"
            opacity="0.85"
            strokeDasharray={flourishLen}
            strokeDashoffset={flourishLen * (1 - flourishDrawRatio)}
          />

          {/* Wet Ink Glint */}
          {sigDrawRatio > 0 && sigDrawRatio < 1 && (
            <circle cx={nibX} cy={nibY} r="1.7" fill="var(--brand)" opacity="0.85" />
          )}

          {/* Authoritative Seal */}
          <g
            transform={`translate(232, 80) scale(${sealVisible ? 1 : 0.85})`}
            style={{
              opacity: sealVisible ? 1 : 0,
              transition: 'opacity 180ms ease-out, transform 180ms ease-out',
            }}
          >
            <circle cx="0" cy="0" r="7.5" fill="var(--brand-50)" stroke="var(--brand)" strokeWidth="0.9" />
            <path
              d="M -2.5 0.2 L -0.7 2 L 2.9 -1.8"
              fill="none"
              stroke="var(--brand)"
              strokeWidth="1.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Glass Inkwell ("দোয়াত") Seated Firmly on Desk Baseline (y=96) */}
          <g transform="translate(276, 48)">
            <path
              d="M 6 18 L 12 13 L 28 13 L 34 18 L 36 43 C 36 46, 34 48, 30 48 L 10 48 C 6 48, 4 46, 4 43 Z"
              fill="var(--surface)"
              fillOpacity="0.94"
              stroke="var(--line)"
              strokeWidth="0.95"
            />
            <path
              d="M 6.5 22 C 13 20.5, 27 23.5, 33.5 22 L 34.5 42.5 C 34.5 44.5, 32.5 46, 30 46 L 10 46 C 7.5 46, 5.5 44.5, 5.5 42.5 Z"
              fill="var(--brand)"
              opacity="0.88"
            />
            <rect x="13.5" y="8" width="13" height="5" rx="0.9" fill="url(#folioNibMetal)" stroke="#705116" strokeWidth="0.6" />
            <ellipse cx="20" cy="10.5" rx="5.8" ry="1.9" fill="var(--brand-950)" />
            {inkRippleRatio > 0 && inkRippleRatio < 1 && (
              <ellipse
                cx="20"
                cy="10.5"
                rx={5.5 + inkRippleRatio * 7}
                ry={1.8 + inkRippleRatio * 2.4}
                fill="none"
                stroke="var(--brand)"
                strokeWidth="0.95"
                opacity={1 - inkRippleRatio}
              />
            )}
          </g>

          {/* Dip Pen (Nib Tip Strictly at Local 0,0) */}
          <g transform={`translate(${nibX.toFixed(2)}, ${nibY.toFixed(2)}) rotate(${nibAngle.toFixed(2)})`}>
            <path
              d="M -2 -14 L -1.1 -52 Q 0 -54 1.1 -52 L 2 -14 Z"
              fill="url(#folioPenShaft)"
              stroke="#0F1513"
              strokeWidth="0.45"
            />
            <rect x="-2.2" y="-14.5" width="4.4" height="3" rx="0.5" fill="url(#folioNibMetal)" />
            <path
              d="M 0 0 L -2.7 -7.8 L -2 -11.5 L 2 -11.5 L 2.7 -7.8 Z"
              fill="url(#folioNibMetal)"
              stroke="#6E5015"
              strokeWidth="0.45"
            />
            <line x1="0" y1="0" x2="0" y2="-7" stroke="#18181B" strokeWidth="0.5" />
            {inkBeadVisible && <circle cx="0" cy="0" r="1.35" fill="var(--brand)" />}
          </g>
        </svg>
      </div>

      {/* Right: Live Backend Phase & Byte Progress Column */}
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs sm:text-sm font-semibold text-[var(--ink)] truncate">
            {statusLabel}
          </span>
          <span className="text-xs sm:text-sm font-bold text-[var(--brand)] tabular-nums shrink-0">
            {formatNumber(percentDisplay)}%
          </span>
        </div>

        <div className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
          <div
            className="h-full bg-[var(--brand)] rounded-full transition-[width] duration-100 ease-out"
            style={{ width: `${percentDisplay}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--muted)] tabular-nums">
          <span>
            {totalBytes && totalBytes > 0
              ? `${formatFileSize(loadedBytes)} / ${formatFileSize(totalBytes)}`
              : loadedBytes > 0
              ? formatFileSize(loadedBytes)
              : fromCache
              ? lang === 'bn' ? 'সংরক্ষিত টিকেট ব্যবহৃত' : 'Cached ticket active'
              : lang === 'bn' ? 'সার্ভার সংযোগ' : 'Server handshake'}
          </span>

          {onCancel && p < 0.96 && (
            <button
              type="button"
              onClick={onCancel}
              className="text-[var(--muted)] hover:text-[var(--danger)] font-semibold underline-offset-2 hover:underline cursor-pointer shrink-0"
            >
              {lang === 'bn' ? 'বাতিল করুন' : 'Cancel'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
