import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../context/I18nContext';
import { Button } from './Button';
import { RotateCcw, ArrowLeft, Pause, Check, BookOpen, Upload, AlertTriangle } from 'lucide-react';

export type ManuscriptStatus = 'uploading' | 'completed' | 'interrupted' | 'duplicate';
export type ManuscriptPhase = 'preparing' | 'transferring' | 'finalizing';

export interface BookUploadManuscriptProps {
  title: string;
  author?: string;
  coverUrl: string | null;
  uploadedBytes: number;
  totalBytes: number;
  totalPages: number;
  pagesExact: boolean;
  phase: ManuscriptPhase;
  status: ManuscriptStatus;
  errorMessage?: string | null;
  onPauseOrCancel?: () => void;
  onResume?: () => void;
  onBackToForm?: () => void;
}

const SPINE_X = 148;
const SPINE_Y = 96;
const INKWELL_MOUTH = { x: 315, y: 71 };
const INKWELL_DEPTH = { x: 315, y: 81 };
const PEN_HOLDER_REST = { x: 349, y: 127, angle: 22 };

const BOOK_OPEN_MS = 620;
const BOOK_CLOSE_MS = 640;
const CLOSE_SETTLE_DELAY_MS = 380;
const DUPLICATE_SETTLE_DELAY_MS = 240;
const DUPLICATE_CLOSE_MS = 520;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildCalligraphicLinePath(
  x1: number,
  x2: number,
  y: number,
  seed: number,
  isHeading = false
): string {
  const span = Math.max(18, x2 - x1);
  const steps = Math.max(6, Math.round(span / (isHeading ? 7 : 6.2)));
  const dx = span / steps;
  let d = `M ${x1.toFixed(1)} ${(y - 1.2).toFixed(1)}`;

  for (let i = 0; i < steps; i++) {
    const sx = x1 + i * dx;
    const ex = x1 + (i + 1) * dx;
    const mx = (sx + ex) * 0.5;
    const n1 = seededNoise(seed * 31 + i * 7);
    const n2 = seededNoise(seed * 53 + i * 11);

    if (i > 0 && i < steps - 1 && n1 > 0.78) {
      d += ` Q ${mx.toFixed(1)} ${(y - 3.0).toFixed(1)}, ${ex.toFixed(1)} ${(y - 2.1).toFixed(1)}`;
      continue;
    }

    const dip = isHeading ? 2.2 + n2 * 2.4 : 1.5 + n2 * 3.1;
    const crest = isHeading ? -3.4 - n1 * 1.4 : -2.4 - n1 * 2.0;

    const ctrlY = i % 2 === 0 ? y + dip : y + crest;
    const endY = y - 1.0 + (n1 - 0.5) * 1.8;
    d += ` Q ${mx.toFixed(1)} ${ctrlY.toFixed(1)}, ${ex.toFixed(1)} ${endY.toFixed(1)}`;
  }

  return d;
}

interface LineSpec {
  id: string;
  side: 'left' | 'right';
  path: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  isHeading?: boolean;
}

function buildSpreadLines(spreadIdx: number, totalSpreads: number): LineSpec[] {
  const lines: LineSpec[] = [];
  const isFirstSpread = spreadIdx === 0;
  const isLastSpread = spreadIdx === totalSpreads - 1;

  if (!isFirstSpread) {
    const leftYs = [47, 60, 73, 86, 99, 112, 125];
    leftYs.forEach((y, idx) => {
      const isHeading = idx === 0 && spreadIdx % 2 === 1;
      const startX = isHeading ? 42 : idx === 0 || idx === 4 ? 43 : 37;
      const lenFactor =
        idx === 3 ? 0.68 + seededNoise(spreadIdx * 19 + idx) * 0.16 : 0.84 + seededNoise(spreadIdx * 23 + idx) * 0.14;
      const endX = startX + (136 - startX) * (isHeading ? 0.65 : lenFactor);
      lines.push({
        id: `s${spreadIdx}-l${idx}`,
        side: 'left',
        path: buildCalligraphicLinePath(startX, endX, y, spreadIdx * 100 + idx + 1, isHeading),
        startX,
        startY: y - 1.2,
        endX,
        endY: y - 1.0,
        isHeading,
      });
    });
  }

  const rightYs = isFirstSpread
    ? [49, 62, 75, 88, 101, 114, 127]
    : [47, 60, 73, 86, 99, 112, 125];

  rightYs.forEach((y, idx) => {
    if (isLastSpread && idx === rightYs.length - 1) return;
    const isHeading = (isFirstSpread && idx === 0) || (!isFirstSpread && idx === 0 && spreadIdx % 2 === 0);
    const startX = isHeading ? 168 : idx === 0 || idx === 4 ? 170 : 164;
    const isShortTail = (isLastSpread && idx === rightYs.length - 2) || idx === 3;
    const lenFactor = isHeading
      ? 0.64
      : isShortTail
        ? 0.56 + seededNoise(spreadIdx * 41 + idx) * 0.18
        : 0.85 + seededNoise(spreadIdx * 37 + idx) * 0.13;
    const endX = startX + (264 - startX) * lenFactor;

    lines.push({
      id: `s${spreadIdx}-r${idx}`,
      side: 'right',
      path: buildCalligraphicLinePath(startX, endX, y, spreadIdx * 100 + 50 + idx, isHeading),
      startX,
      startY: y - 1.2,
      endX,
      endY: y - 1.0,
      isHeading,
    });
  });

  return lines;
}

export const BookUploadManuscript: React.FC<BookUploadManuscriptProps> = ({
  title,
  coverUrl,
  uploadedBytes,
  totalBytes,
  totalPages,
  pagesExact,
  phase,
  status,
  errorMessage,
  onPauseOrCancel,
  onResume,
  onBackToForm,
}) => {
  const { lang, formatNumber, formatFileSize } = useI18n();

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const byteRatio = totalBytes > 0 ? clamp01(uploadedBytes / totalBytes) : 0;
  const rawTargetProgress =
    status === 'completed'
      ? 1
      : phase === 'preparing'
        ? Math.max(0.015, byteRatio * 0.04)
        : phase === 'finalizing'
          ? Math.max(0.95, 0.95 + byteRatio * 0.03)
          : 0.04 + byteRatio * 0.91;

  const [animState, setAnimState] = useState(() => ({
    openProgress: reducedMotion ? (status === 'completed' || status === 'duplicate' ? 0 : 1) : 0,
    displayProgress: rawTargetProgress,
    penReturnProgress: status === 'interrupted' || status === 'duplicate' ? 1 : 0,
    bookClosedAfterSuccess: reducedMotion && (status === 'completed' || status === 'duplicate'),
  }));

  const statusRef = useRef(status);
  statusRef.current = status;
  const targetRef = useRef(rawTargetProgress);
  targetRef.current = rawTargetProgress;

  const lineElsRef = useRef<Map<string, SVGPathElement>>(new Map());
  const colophonPathRef = useRef<SVGPathElement | null>(null);
  const lastNibPosRef = useRef<{ x: number; y: number; angle: number }>({
    x: PEN_HOLDER_REST.x,
    y: PEN_HOLDER_REST.y,
    angle: PEN_HOLDER_REST.angle,
  });

  const totalSpreads = useMemo(
    () => Math.max(4, Math.min(12, Math.round(totalPages / 28) || 5)),
    [totalPages]
  );

  // Throttled (~30fps max) RAF integrator that stops cleanly once settled — light on low-end devices
  useEffect(() => {
    if (reducedMotion) {
      setAnimState({
        displayProgress: targetRef.current,
        penReturnProgress: statusRef.current === 'interrupted' || statusRef.current === 'completed' || statusRef.current === 'duplicate' ? 1 : 0,
        openProgress: statusRef.current === 'completed' || statusRef.current === 'duplicate' ? 0 : 1,
        bookClosedAfterSuccess: statusRef.current === 'completed' || statusRef.current === 'duplicate',
      });
      return;
    }

    let rafId = 0;
    const mountedAt = performance.now();
    let lastTime = mountedAt;
    let lastCommit = mountedAt;
    let closedPhaseStartedAt: number | null =
      statusRef.current === 'completed' || statusRef.current === 'duplicate' ? mountedAt : null;
    let closeStartOpenAngle = 1;

    let displayP = rawTargetProgress;
    let penRetP = statusRef.current === 'interrupted' || statusRef.current === 'duplicate' ? 1 : 0;
    let openP = 0;
    let closedAfter = false;

    const tick = (now: number) => {
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const curStatus = statusRef.current;
      const isClosingStatus = curStatus === 'completed' || curStatus === 'duplicate';

      if (isClosingStatus) {
        if (closedPhaseStartedAt === null) {
          closedPhaseStartedAt = now;
        }
      } else {
        closedPhaseStartedAt = null;
        closedAfter = false;
      }

      if (curStatus !== 'duplicate') {
        const target = curStatus === 'completed' ? 1 : targetRef.current;
        const diff = target - displayP;
        if (Math.abs(diff) < 0.0015) displayP = target;
        else displayP = clamp01(displayP + diff * (1 - Math.exp(-10 * dt)));
      }

      const wantParked = curStatus === 'interrupted' || isClosingStatus;
      const penTarget = wantParked ? 1 : 0;
      const penDiff = penTarget - penRetP;
      if (Math.abs(penDiff) < 0.004) penRetP = penTarget;
      else penRetP = clamp01(penRetP + penDiff * (1 - Math.exp(-(wantParked ? 5.6 : 6.5) * dt)));

      if (isClosingStatus && closedPhaseStartedAt !== null) {
        const settleDelay =
          curStatus === 'duplicate' ? DUPLICATE_SETTLE_DELAY_MS : CLOSE_SETTLE_DELAY_MS;
        const closeDur = curStatus === 'duplicate' ? DUPLICATE_CLOSE_MS : BOOK_CLOSE_MS;
        const sinceCloseStart = now - closedPhaseStartedAt;

        if (sinceCloseStart < settleDelay) {
          const targetOpen =
            curStatus === 'duplicate'
              ? Math.max(openP, Math.min(0.75, openP + dt * 2.4))
              : Math.min(1, openP + dt * 2.5);
          closeStartOpenAngle = targetOpen;
          openP = targetOpen;
        } else {
          const closeT = clamp01((sinceCloseStart - settleDelay) / closeDur);
          openP = closeStartOpenAngle * (1 - closeT);
          if (closeT >= 0.995) {
            closedAfter = true;
          }
        }
      } else {
        const elapsed = now - mountedAt;
        openP = Math.max(openP, clamp01(elapsed / BOOK_OPEN_MS));
      }

      if (now - lastCommit >= 33 || closedAfter) {
        lastCommit = now;
        setAnimState({
          displayProgress: displayP,
          penReturnProgress: penRetP,
          openProgress: openP,
          bookClosedAfterSuccess: closedAfter,
        });
      }

      // Stop animation loop once book closes or interrupted pen settles
      const isIdleClosed = isClosingStatus && closedAfter && penRetP >= 0.999 && openP <= 0.001;
      const isIdlePaused = curStatus === 'interrupted' && penRetP >= 0.999 && openP >= 0.999;
      if (isIdleClosed || isIdlePaused) {
        setAnimState({
          displayProgress: displayP,
          penReturnProgress: penRetP,
          openProgress: openP,
          bookClosedAfterSuccess: closedAfter,
        });
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion, status, rawTargetProgress]);

  const { openProgress, displayProgress, penReturnProgress, bookClosedAfterSuccess } = animState;

  const openEase =
    status === 'completed' || status === 'duplicate'
      ? 1 - Math.pow(1 - clamp01(openProgress), 2.2)
      : 1 - Math.pow(1 - clamp01(openProgress), 2.4);
  const openAngle = Math.PI * (1 - openEase);
  const cosOpen = Math.cos(openAngle);
  const sinOpen = Math.sin(openAngle);

  const isPastHalfOpen = cosOpen >= 0;
  const frontFlapScale = Math.max(0.001, -cosOpen);
  const frontFlapSkew = -sinOpen * 6.8;
  const leftWingScale = Math.max(0.001, cosOpen);
  const leftWingSkew = sinOpen * 5.2;

  const rightPageReveal = clamp01((openEase - 0.44) / 0.28);
  const shadowSpread = clamp01((openEase - 0.15) / 0.85);
  const shadowCx = lerp(214, 148, shadowSpread);
  const shadowRx = lerp(68, 134, shadowSpread);
  const ribbonReveal = clamp01((openEase - 0.65) / 0.35);

  const p = clamp01(displayProgress);
  const writeFraction = clamp01((p - 0.04) / 0.93);
  const spreadFloat = writeFraction * totalSpreads;
  const currentSpreadIdx = Math.min(totalSpreads - 1, Math.floor(spreadFloat));
  const rawSpreadProgress = spreadFloat - currentSpreadIdx;

  const hasTurnAfterThisSpread = currentSpreadIdx < totalSpreads - 1;
  const turnStart = 0.88;
  const isTurningPage = hasTurnAfterThisSpread && rawSpreadProgress >= turnStart && openEase > 0.85;
  const pageTurnRatio = isTurningPage
    ? clamp01((rawSpreadProgress - turnStart) / (1 - turnStart))
    : 0;
  const drawProgressInSpread = hasTurnAfterThisSpread
    ? clamp01(rawSpreadProgress / turnStart)
    : clamp01(rawSpreadProgress);

  const spreadLines = useMemo(
    () => buildSpreadLines(currentSpreadIdx, totalSpreads),
    [currentSpreadIdx, totalSpreads]
  );

  const totalLinesInSpread = spreadLines.length;
  const isFinalSpread = currentSpreadIdx === totalSpreads - 1;
  const colophonWeight = isFinalSpread ? 0.14 : 0;
  const linesBudget = 1 - colophonWeight;

  const lineUnits = clamp01(drawProgressInSpread / linesBudget) * totalLinesInSpread;
  const activeLineIdx = Math.min(totalLinesInSpread - 1, Math.floor(lineUnits));
  const activeLineLocalT =
    drawProgressInSpread >= linesBudget ? 1 : clamp01(lineUnits - activeLineIdx);

  const colophonRatio = isFinalSpread
    ? clamp01((drawProgressInSpread - linesBudget) / colophonWeight)
    : 0;

  const approxCurrentPage = Math.max(
    1,
    Math.min(totalPages, Math.round(writeFraction * totalPages))
  );

  let nibX = PEN_HOLDER_REST.x;
  let nibY = PEN_HOLDER_REST.y;
  let nibAngle = PEN_HOLDER_REST.angle;
  let inkBeadVisible = false;
  let inkRippleRatio = 0;
  let isActivelyInking = false;

  if (openEase < 0.65 && status !== 'completed') {
    const liftT = clamp01(openEase / 0.65);
    const liftArc = Math.sin(liftT * Math.PI) * 18;
    nibX = lerp(PEN_HOLDER_REST.x, INKWELL_MOUTH.x, liftT);
    nibY = lerp(PEN_HOLDER_REST.y, 50, liftT) - liftArc;
    nibAngle = lerp(PEN_HOLDER_REST.angle, 20, liftT);
  } else if (p < 0.04 && status === 'uploading') {
    const t = clamp01(p / 0.04);
    if (t < 0.48) {
      const dipT = t / 0.48;
      nibX = INKWELL_MOUTH.x;
      nibY = lerp(50, INKWELL_DEPTH.y, dipT);
      nibAngle = lerp(20, 16, dipT);
      if (dipT > 0.35) inkRippleRatio = (dipT - 0.35) / 0.65;
    } else if (t < 0.72) {
      const riseT = (t - 0.48) / 0.24;
      nibX = INKWELL_DEPTH.x;
      nibY = lerp(INKWELL_DEPTH.y, 54, riseT);
      nibAngle = lerp(16, 28, riseT);
      inkBeadVisible = true;
      inkRippleRatio = 1;
    } else {
      const flyT = (t - 0.72) / 0.28;
      const firstLine = spreadLines[0];
      const arc = Math.sin(flyT * Math.PI) * 16;
      nibX = lerp(INKWELL_MOUTH.x, firstLine?.startX ?? 168, flyT);
      nibY = lerp(54, firstLine?.startY ?? 48, flyT) - arc;
      nibAngle = lerp(28, 33, flyT);
      inkBeadVisible = true;
    }
  } else if (isTurningPage) {
    const firstNextLine = buildSpreadLines(currentSpreadIdx + 1, totalSpreads)[0];
    const lastLine = spreadLines[spreadLines.length - 1];
    if (currentSpreadIdx % 2 === 0) {
      if (pageTurnRatio < 0.5) {
        const t = pageTurnRatio / 0.5;
        nibX = lerp(lastLine?.endX ?? 245, INKWELL_MOUTH.x, t);
        nibY = lerp(lastLine?.endY ?? 112, INKWELL_DEPTH.y, t) - Math.sin(t * Math.PI) * 16;
        nibAngle = lerp(33, 18, t);
        if (t > 0.65) inkRippleRatio = (t - 0.65) / 0.35;
      } else {
        const t = (pageTurnRatio - 0.5) / 0.5;
        nibX = lerp(INKWELL_MOUTH.x, firstNextLine?.startX ?? 42, t);
        nibY = lerp(INKWELL_DEPTH.y, firstNextLine?.startY ?? 47, t) - Math.sin(t * Math.PI) * 20;
        nibAngle = lerp(18, 33, t);
        inkBeadVisible = true;
      }
    } else {
      const arc = Math.sin(pageTurnRatio * Math.PI) * 24;
      nibX = lerp(lastLine?.endX ?? 245, firstNextLine?.startX ?? 42, pageTurnRatio);
      nibY = lerp(lastLine?.endY ?? 112, firstNextLine?.startY ?? 47, pageTurnRatio) - arc;
      nibAngle = 29;
      inkBeadVisible = true;
    }
  } else if (isFinalSpread && drawProgressInSpread >= linesBudget && colophonRatio < 1) {
    const pathEl = colophonPathRef.current;
    if (pathEl) {
      const totalL = pathEl.getTotalLength() || 58;
      const pt = pathEl.getPointAtLength(totalL * colophonRatio);
      nibX = pt.x;
      nibY = pt.y;
      nibAngle = 34;
    } else {
      nibX = lerp(185, 240, colophonRatio);
      nibY = 134;
      nibAngle = 34;
    }
    inkBeadVisible = true;
    isActivelyInking = true;
  } else {
    const activeSpec = spreadLines[activeLineIdx];
    const pathEl = activeSpec ? lineElsRef.current.get(activeSpec.id) : undefined;
    if (pathEl && activeSpec) {
      const totalL = pathEl.getTotalLength() || 80;
      const dist = totalL * activeLineLocalT;
      const pt = pathEl.getPointAtLength(dist);
      const prevPt = pathEl.getPointAtLength(Math.max(0, dist - 2.2));
      const dx = pt.x - prevPt.x;
      const dy = pt.y - prevPt.y;
      nibX = pt.x;
      nibY = pt.y;
      nibAngle = 33 + Math.max(-6, Math.min(6, dy * 1.3 - dx * 0.15));
    } else if (activeSpec) {
      nibX = lerp(activeSpec.startX, activeSpec.endX, activeLineLocalT);
      nibY = lerp(activeSpec.startY, activeSpec.endY, activeLineLocalT);
      nibAngle = 33;
    }
    inkBeadVisible = status === 'uploading';
    isActivelyInking = status === 'uploading' && activeLineLocalT > 0 && activeLineLocalT < 1;
  }

  if (penReturnProgress < 0.02) {
    lastNibPosRef.current = { x: nibX, y: nibY, angle: nibAngle };
  }

  if (penReturnProgress > 0) {
    const from = lastNibPosRef.current;
    const t = penReturnProgress;
    const easeT = 1 - Math.pow(1 - t, 2.5);
    const arcLift = Math.sin(easeT * Math.PI) * 26;
    nibX = lerp(from.x, PEN_HOLDER_REST.x, easeT);
    nibY = lerp(from.y, PEN_HOLDER_REST.y, easeT) - arcLift;
    nibAngle = lerp(from.angle, PEN_HOLDER_REST.angle, easeT);
    isActivelyInking = false;
    if (t > 0.75) inkBeadVisible = false;
  }

  const turnAngle = Math.PI * pageTurnRatio;
  const turnCos = Math.cos(turnAngle);
  const turnSin = Math.sin(turnAngle);
  const turningRightHalf = turnCos >= 0;
  const turnScale = Math.max(0.001, Math.abs(turnCos));
  const turnSkew = (turningRightHalf ? -1 : 1) * turnSin * 5.8;

  const percentDisplay = Math.round(p * 100);
  const displayBytes = status === 'completed' ? totalBytes : uploadedBytes;
  const bookInitial = (title || 'ব').trim().charAt(0);
  const sealVisible = isFinalSpread && colophonRatio >= 0.85;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={title || 'Uploading'}
      className="w-full rounded-2xl bg-[var(--surface-subtle)]/45 p-5 sm:p-6 flex flex-col gap-4"
    >
      {/* Pure Archival Desk Animation (Zero SVG Chapter Titles / Descriptions) */}
      <div className="w-full max-w-[460px] mx-auto">
        <svg
          viewBox="0 0 380 202"
          className="w-full h-auto overflow-visible select-none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="msDeskCover" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--brand)" />
              <stop offset="100%" stopColor="var(--brand-800)" />
            </linearGradient>
            <linearGradient id="msPaperLeft" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--surface)" />
              <stop offset="86%" stopColor="var(--surface)" />
              <stop offset="100%" stopColor="var(--surface-subtle)" />
            </linearGradient>
            <linearGradient id="msPaperRight" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--surface-subtle)" />
              <stop offset="14%" stopColor="var(--surface)" />
              <stop offset="100%" stopColor="var(--surface)" />
            </linearGradient>
            <linearGradient id="msBrass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F4DE9A" />
              <stop offset="50%" stopColor="#C99D44" />
              <stop offset="100%" stopColor="#855E19" />
            </linearGradient>
            <linearGradient id="msPenShaft" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1B2522" />
              <stop offset="42%" stopColor="#354B44" />
              <stop offset="100%" stopColor="#101816" />
            </linearGradient>
            <linearGradient id="msWalnut" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#5C3D28" />
              <stop offset="100%" stopColor="#2F1D11" />
            </linearGradient>
            <clipPath id="msFrontCoverClip">
              <rect x="174" y="34" width="80" height="116" rx="3" />
            </clipPath>
            <clipPath id="msFlyleafCoverClip">
              <rect x="33" y="34" width="38" height="56" rx="2" />
            </clipPath>
          </defs>

          <ellipse
            cx={shadowCx.toFixed(1)}
            cy="176"
            rx={shadowRx.toFixed(1)}
            ry="7.5"
            fill="rgba(0,0,0,0.14)"
          />

          <path
            d="M 147 16 L 275 16 Q 280 16 280 21 L 280 167 Q 280 172 275 172 L 147 172 Z"
            fill="url(#msDeskCover)"
            stroke="var(--brand-900)"
            strokeWidth="1.15"
          />

          <g style={{ opacity: rightPageReveal }}>
            <path
              d="M 150 158 L 273 155 L 275 164 L 150 167 Z"
              fill="var(--surface-subtle)"
              stroke="var(--line)"
              strokeWidth="0.65"
            />
            <line x1="152" y1="162" x2="273" y2="159" stroke="var(--line)" strokeWidth="0.45" />
            <line x1="152" y1="164.5" x2="274" y2="161.5" stroke="var(--line)" strokeWidth="0.45" />

            <path
              d="M 150 26 L 272 23 L 272 156 L 150 159 Z"
              fill="url(#msPaperRight)"
              stroke="var(--line)"
              strokeWidth="0.85"
            />

            <line
              x1="161"
              y1="26"
              x2="161"
              y2="158"
              stroke="var(--vote)"
              strokeOpacity="0.28"
              strokeWidth="0.7"
            />
            <line x1="164" y1="39.5" x2="264" y2="39.5" stroke="var(--line)" strokeWidth="0.55" />

            {[49, 62, 75, 88, 101, 114, 127].map((ry) => (
              <line
                key={`r-rule-${ry}`}
                x1="163"
                y1={ry}
                x2="266"
                y2={ry}
                stroke="var(--line)"
                strokeOpacity="0.75"
                strokeWidth="0.55"
              />
            ))}

            {spreadLines
              .filter((l) => l.side === 'right')
              .map((line) => {
                const idx = spreadLines.indexOf(line);
                const ratio =
                  idx < activeLineIdx
                    ? 1
                    : idx === activeLineIdx
                      ? activeLineLocalT
                      : 0;
                return (
                  <path
                    key={line.id}
                    ref={(el) => {
                      if (el) lineElsRef.current.set(line.id, el);
                      else lineElsRef.current.delete(line.id);
                    }}
                    d={line.path}
                    fill="none"
                    stroke="var(--brand)"
                    strokeWidth={line.isHeading ? 1.8 : 1.35}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={line.isHeading ? 0.95 : 0.88}
                    pathLength={1000}
                    strokeDasharray="1000"
                    strokeDashoffset={1000 * (1 - ratio)}
                  />
                );
              })}

            {isFinalSpread && (
              <>
                <path
                  ref={colophonPathRef}
                  d="M 184 134 Q 212 130 242 133"
                  fill="none"
                  stroke="var(--brand)"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  pathLength={1000}
                  strokeDasharray="1000"
                  strokeDashoffset={1000 * (1 - colophonRatio)}
                />
                <g
                  transform={`translate(244, 141) scale(${sealVisible ? 1 : 0.8})`}
                  style={{
                    opacity: sealVisible ? 1 : 0,
                    transition: 'opacity 200ms ease-out, transform 200ms ease-out',
                  }}
                >
                  <circle cx="0" cy="0" r="8.5" fill="var(--brand-50)" stroke="var(--brand)" strokeWidth="0.9" />
                  <path
                    d="M -2.8 0.3 L -0.7 2.4 L 3.3 -2.0"
                    fill="none"
                    stroke="var(--brand)"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              </>
            )}
          </g>

          {isPastHalfOpen && (
            <g
              transform={`translate(${SPINE_X}, ${SPINE_Y}) skewY(${leftWingSkew.toFixed(2)}) scale(${leftWingScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`}
            >
              <path
                d="M 21 16 L 148 16 L 148 172 L 21 172 Q 16 172 16 167 L 16 21 Q 16 16 21 16 Z"
                fill="url(#msDeskCover)"
                stroke="var(--brand-900)"
                strokeWidth="1.15"
              />
              <path
                d="M 22 155 L 146 158 L 146 167 L 20 164 Z"
                fill="var(--surface-subtle)"
                stroke="var(--line)"
                strokeWidth="0.65"
              />
              <line x1="23" y1="159" x2="144" y2="162" stroke="var(--line)" strokeWidth="0.45" />
              <path
                d="M 24 23 L 146 26 L 146 159 L 24 156 Z"
                fill="url(#msPaperLeft)"
                stroke="var(--line)"
                strokeWidth="0.85"
              />

              {currentSpreadIdx === 0 ? (
                <g>
                  <rect
                    x="29"
                    y="29"
                    width="110"
                    height="122"
                    rx="2"
                    fill="none"
                    stroke="var(--brand)"
                    strokeOpacity="0.25"
                    strokeWidth="0.75"
                  />
                  {coverUrl ? (
                    <g clipPath="url(#msFlyleafCoverClip)">
                      <image
                        href={coverUrl}
                        x="33"
                        y="34"
                        width="38"
                        height="56"
                        preserveAspectRatio="xMidYMid slice"
                      />
                    </g>
                  ) : (
                    <g>
                      <rect x="33" y="34" width="38" height="56" rx="2" fill="var(--brand-800)" />
                      <text
                        x="52"
                        y="67"
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="16"
                        fontWeight="700"
                        className="font-display"
                      >
                        {bookInitial}
                      </text>
                    </g>
                  )}
                  <rect
                    x="33"
                    y="34"
                    width="38"
                    height="56"
                    rx="2"
                    fill="none"
                    stroke="var(--line)"
                    strokeWidth="0.7"
                  />

                  <line x1="76" y1="44" x2="130" y2="44" stroke="var(--brand)" strokeOpacity="0.45" strokeWidth="1.6" />
                  <line x1="76" y1="54" x2="122" y2="54" stroke="var(--line)" strokeWidth="1" />
                  <line x1="76" y1="64" x2="128" y2="64" stroke="var(--line)" strokeWidth="0.8" />
                  <line x1="76" y1="74" x2="114" y2="74" stroke="var(--line)" strokeWidth="0.8" />
                  <line x1="35" y1="104" x2="133" y2="104" stroke="var(--line)" strokeWidth="0.7" />
                  <line x1="45" y1="118" x2="123" y2="118" stroke="var(--line)" strokeWidth="0.6" strokeDasharray="2 2" />
                </g>
              ) : (
                <g>
                  <line
                    x1="34"
                    y1="26"
                    x2="34"
                    y2="158"
                    stroke="var(--vote)"
                    strokeOpacity="0.28"
                    strokeWidth="0.7"
                  />
                  <line x1="36" y1="39.5" x2="136" y2="39.5" stroke="var(--line)" strokeWidth="0.55" />

                  {[47, 60, 73, 86, 99, 112, 125].map((ry) => (
                    <line
                      key={`l-rule-${ry}`}
                      x1="36"
                      y1={ry}
                      x2="138"
                      y2={ry}
                      stroke="var(--line)"
                      strokeOpacity="0.75"
                      strokeWidth="0.55"
                    />
                  ))}

                  {spreadLines
                    .filter((l) => l.side === 'left')
                    .map((line) => {
                      const idx = spreadLines.indexOf(line);
                      const ratio =
                        idx < activeLineIdx
                          ? 1
                          : idx === activeLineIdx
                            ? activeLineLocalT
                            : 0;
                      return (
                        <path
                          key={line.id}
                          ref={(el) => {
                            if (el) lineElsRef.current.set(line.id, el);
                            else lineElsRef.current.delete(line.id);
                          }}
                          d={line.path}
                          fill="none"
                          stroke="var(--brand)"
                          strokeWidth={line.isHeading ? 1.8 : 1.35}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={line.isHeading ? 0.95 : 0.88}
                          pathLength={1000}
                          strokeDasharray="1000"
                          strokeDashoffset={1000 * (1 - ratio)}
                        />
                      );
                    })}
                </g>
              )}
            </g>
          )}

          {isTurningPage && (
            <g
              transform={`translate(${SPINE_X}, ${SPINE_Y}) skewY(${turnSkew.toFixed(2)}) scale(${turnScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`}
            >
              <path
                d={
                  turningRightHalf
                    ? 'M 150 26 L 272 23 L 272 156 L 150 159 Z'
                    : 'M 24 23 L 146 26 L 146 159 L 24 156 Z'
                }
                fill="var(--surface)"
                stroke="var(--line)"
                strokeWidth="0.9"
              />
              {[49, 64, 79, 94, 109, 124].map((ry) => (
                <line
                  key={`turn-${ry}`}
                  x1={turningRightHalf ? 162 : 34}
                  y1={ry}
                  x2={turningRightHalf ? 260 : 134}
                  y2={ry}
                  stroke="var(--line)"
                  strokeOpacity="0.65"
                  strokeWidth="0.6"
                />
              ))}
            </g>
          )}

          {!isPastHalfOpen && (
            <g
              transform={`translate(${SPINE_X}, ${SPINE_Y}) skewY(${frontFlapSkew.toFixed(2)}) scale(${frontFlapScale.toFixed(4)}, 1) translate(${-SPINE_X}, ${-SPINE_Y})`}
            >
              <path
                d="M 274 20 L 283 22 L 283 166 L 274 168 Z"
                fill="var(--surface-subtle)"
                stroke="var(--line)"
                strokeWidth="0.7"
              />
              <line x1="277" y1="24" x2="277" y2="164" stroke="var(--line)" strokeWidth="0.5" />
              <line x1="280" y1="25" x2="280" y2="163" stroke="var(--line)" strokeWidth="0.5" />

              <path
                d="M 148 16 L 275 16 Q 280 16 280 21 L 280 167 Q 280 172 275 172 L 148 172 Z"
                fill="url(#msDeskCover)"
                stroke="var(--brand-900)"
                strokeWidth="1.15"
              />
              <line x1="157" y1="17" x2="157" y2="171" stroke="rgba(0,0,0,0.22)" strokeWidth="1.2" />
              <line x1="158.2" y1="17" x2="158.2" y2="171" stroke="rgba(255,255,255,0.12)" strokeWidth="0.7" />
              <rect
                x="163"
                y="24"
                width="106"
                height="138"
                rx="3"
                fill="none"
                stroke="rgba(244,222,154,0.42)"
                strokeWidth="0.85"
              />

              {coverUrl ? (
                <g clipPath="url(#msFrontCoverClip)">
                  <image
                    href={coverUrl}
                    x="174"
                    y="34"
                    width="80"
                    height="116"
                    preserveAspectRatio="xMidYMid slice"
                  />
                </g>
              ) : (
                <text
                  x="214"
                  y="98"
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.92)"
                  fontSize="32"
                  fontWeight="700"
                  className="font-display"
                >
                  {bookInitial}
                </text>
              )}

              <rect
                x="174"
                y="34"
                width="80"
                height="116"
                rx="3"
                fill="none"
                stroke="rgba(244,222,154,0.58)"
                strokeWidth="0.9"
              />

              {(status === 'completed' || status === 'duplicate') && bookClosedAfterSuccess && (
                <g transform="translate(248, 144)">
                  <circle
                    cx="0"
                    cy="0"
                    r="11"
                    fill={status === 'duplicate' ? 'var(--vote)' : 'var(--ok)'}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                  {status === 'duplicate' ? (
                    <path d="M -3.5 -4.2 L 3.5 -4.2 L 3.5 4.5 L 0 2.2 L -3.5 4.5 Z" fill="#FFFFFF" />
                  ) : (
                    <path
                      d="M -3.8 0.4 L -1.0 3.2 L 4.2 -2.6"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              )}
            </g>
          )}

          <rect x="143" y="16" width="10" height="156" fill="var(--brand-900)" opacity="0.46" />
          <path
            d="M 146 158 L 146 184 L 149.5 179 L 153 184 L 153 158 Z"
            fill="var(--vote)"
            style={{
              opacity:
                (status === 'completed' || status === 'duplicate') && bookClosedAfterSuccess
                  ? 0.92
                  : ribbonReveal,
              transform: `scaleY(${(
                0.35 +
                0.65 *
                  Math.max(
                    ribbonReveal,
                    status === 'completed' || status === 'duplicate' ? 0.8 : 0
                  )
              ).toFixed(3)})`,
              transformOrigin: '149.5px 158px',
            }}
          />

          {isActivelyInking && (
            <circle cx={nibX} cy={nibY} r="2.0" fill="var(--brand)" opacity="0.85" />
          )}

          <g transform="translate(295, 59)">
            <ellipse cx="20" cy="50" rx="18" ry="4.2" fill="rgba(0,0,0,0.16)" />
            <path
              d="M 6 20 L 12 14 L 28 14 L 34 20 L 36 44 C 36 47, 33.5 49, 30 49 L 10 49 C 6.5 49, 4 47, 4 44 Z"
              fill="var(--surface)"
              fillOpacity="0.94"
              stroke="var(--line)"
              strokeWidth="1"
            />
            <path
              d="M 6.5 25 C 13 23.5, 27 26.5, 33.5 25 L 34.5 43.5 C 34.5 45.5, 32.5 47, 30 47 L 10 47 C 7.5 47, 5.5 45.5, 5.5 43.5 Z"
              fill="var(--brand)"
              opacity="0.92"
            />
            <line x1="9.5" y1="22" x2="8.5" y2="43" stroke="rgba(255,255,255,0.48)" strokeWidth="1.2" strokeLinecap="round" />
            <rect x="13" y="9" width="14" height="5.5" rx="1" fill="url(#msBrass)" stroke="#705116" strokeWidth="0.65" />
            <ellipse cx="20" cy="12" rx="6.2" ry="2.2" fill="var(--brand-950)" />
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

          <g transform="translate(349, 134)">
            <ellipse cx="0" cy="17" rx="18" ry="5.5" fill="rgba(0,0,0,0.18)" />
            <ellipse cx="0" cy="14" rx="16.5" ry="5.2" fill="url(#msWalnut)" stroke="#23140B" strokeWidth="0.8" />
            <ellipse cx="0" cy="11.5" rx="14.5" ry="4.2" fill="#6E4930" stroke="#362113" strokeWidth="0.6" />
            <ellipse cx="0" cy="10" rx="7.5" ry="2.5" fill="url(#msBrass)" stroke="#6E5015" strokeWidth="0.6" />
            <g transform="rotate(22)">
              <path
                d="M -5.5 -10 L 5.5 -10 L 4.2 8 L -4.2 8 Z"
                fill="#18120C"
                stroke="#6E5015"
                strokeWidth="0.6"
              />
              <ellipse cx="0" cy="-10" rx="5.5" ry="2" fill="#1F1812" stroke="url(#msBrass)" strokeWidth="0.8" />
            </g>
          </g>

          <g transform={`translate(${nibX.toFixed(2)}, ${nibY.toFixed(2)}) rotate(${nibAngle.toFixed(2)})`}>
            <path
              d="M -2.5 -18 L -1.4 -66 Q 0 -69 1.4 -66 L 2.5 -18 Z"
              fill="url(#msPenShaft)"
              stroke="#0C1210"
              strokeWidth="0.55"
            />
            <rect x="-2.1" y="-54" width="4.2" height="2" rx="0.4" fill="url(#msBrass)" />
            <rect x="-2.7" y="-18.5" width="5.4" height="3.8" rx="0.7" fill="url(#msBrass)" stroke="#6E5015" strokeWidth="0.45" />
            <path d="M -2.3 -14.7 L -2.9 -9.5 L 2.9 -9.5 L 2.3 -14.7 Z" fill="#1E2724" />
            <path
              d="M 0 0 L -3.1 -9.5 L -2.2 -13.5 L 2.2 -13.5 L 3.1 -9.5 Z"
              fill="url(#msBrass)"
              stroke="#6E5015"
              strokeWidth="0.5"
            />
            <line x1="0" y1="0" x2="0" y2="-8.2" stroke="#18181B" strokeWidth="0.55" />
            <circle cx="0" cy="-8.6" r="0.65" fill="#18181B" />
            {inkBeadVisible && <circle cx="0" cy="0" r="1.4" fill="var(--brand)" />}
          </g>

          <g transform="translate(349, 134)">
            <g transform="rotate(22)">
              <path
                d="M -5.5 -10 Q 0 -7.6 5.5 -10 L 4.3 7.5 Q 0 9.5 -4.3 7.5 Z"
                fill="url(#msBrass)"
                stroke="#6E5015"
                strokeWidth="0.6"
              />
              <line x1="-2.2" y1="-7.5" x2="-1.6" y2="6.5" stroke="rgba(255,255,255,0.35)" strokeWidth="0.9" strokeLinecap="round" />
            </g>
          </g>
        </svg>
      </div>

      {/* Minimal Progress Ring + Numeric Telemetry Only */}
      <div className="flex flex-col gap-2.5 max-w-lg mx-auto w-full">
        <div className="flex items-center justify-between gap-3 tabular-nums">
          <div className="flex items-center gap-2.5">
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
                  r="13"
                  fill="none"
                  stroke="var(--line)"
                  strokeWidth="2.4"
                />
                <circle
                  cx="16"
                  cy="16"
                  r="13"
                  fill="none"
                  stroke={
                    status === 'interrupted' || status === 'duplicate'
                      ? 'var(--vote)'
                      : status === 'completed'
                        ? 'var(--ok)'
                        : 'var(--brand)'
                  }
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 13}
                  strokeDashoffset={
                    status === 'duplicate'
                      ? 0
                      : (2 * Math.PI * 13) * (1 - Math.max(0, Math.min(100, percentDisplay)) / 100)
                  }
                  style={{ transition: 'stroke-dashoffset 160ms ease-out' }}
                />
              </svg>
              {status === 'completed' ? (
                <Check className="w-3.5 h-3.5 text-[var(--ok)] animate-scale-in" aria-hidden="true" />
              ) : status === 'duplicate' ? (
                <BookOpen className="w-3.5 h-3.5 text-[var(--vote)]" aria-hidden="true" />
              ) : status === 'interrupted' ? (
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--vote)]" aria-hidden="true" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
              )}
            </div>

            {status !== 'duplicate' && (
              <span className="text-sm font-mono font-bold text-[var(--brand)]">
                {formatNumber(percentDisplay)}%
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs text-[var(--muted)] font-mono">
            <span>
              {status === 'duplicate'
                ? formatFileSize(totalBytes)
                : `${formatFileSize(displayBytes)} / ${formatFileSize(totalBytes)}`}
            </span>
            <span>
              {status === 'duplicate'
                ? `${pagesExact ? '' : '~'}${formatNumber(totalPages)}`
                : `${formatNumber(status === 'completed' ? totalPages : approxCurrentPage)} / ${pagesExact ? '' : '~'}${formatNumber(totalPages)}`}
            </span>
          </div>
        </div>

        {status === 'interrupted' && errorMessage && (
          <div
            role="alert"
            className="mt-1 px-3.5 py-2.5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-bg)] text-[var(--danger)] text-xs font-medium text-center"
          >
            {errorMessage}
          </div>
        )}

        {status === 'uploading' && onPauseOrCancel && (
          <div className="pt-1 flex justify-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onPauseOrCancel}
              className="gap-1.5"
            >
              <Pause className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'বিরতি দিন' : 'Pause'}
            </Button>
          </div>
        )}

        {status === 'interrupted' && (
          <div className="pt-1 flex flex-wrap items-center justify-center gap-3">
            {onResume && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={onResume}
                className="gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'আবার শুরু' : 'Resume'}
              </Button>
            )}
            {onBackToForm && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onBackToForm}
                className="gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'ফিরে যান' : 'Back'}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
