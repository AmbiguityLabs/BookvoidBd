/**
 * Virtualized PDF page slot + Full Apple PencilKit / iPad Notes Vector Markup Overlay.
 *
 * Capabilities:
 *  - Renders all vector annotations (freehand pen/fountain/pencil/marker/crayon strokes,
 *    9 geometric shapes + arrows + callouts, text boxes, sticky notes, signatures, area highlights)
 *    with 0/90/180/270 degree rotation fidelity.
 *  - Live 1-finger/stylus SVG drawing with Apple Ruler edge snapping & "Hold-to-Snap" Smart Shapes.
 *  - Object Eraser swipe-to-delete, Lasso selection & drag-to-reposition, Eyedropper canvas pixel sampler.
 *  - Multi-touch cancellation yields immediately to Viewport 2-finger pinch-to-zoom.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Move, RotateCcw, StickyNote } from 'lucide-react';
import type {
  NormalizedPoint,
  NormalizedRect,
  PageMark,
  PenStyle,
  ShapeKind,
} from '../../types';
import type { PdfRenderQueue } from './PdfRenderQueue';
import {
  computeEraseStep,
  diffMarksForCommit,
  type EraseBatchDiff,
} from './eraserGeometry';
import {
  READER_THEMES,
  buildNotebookPaperCss,
  buildPageFilter,
  detectSmartShape,
  fromBasePoint,
  fromBaseRect,
  hexToRgba,
  isDrawableTool,
  isFreehandPenTool,
  isTeachingPointerTool,
  pointsToSmoothSvgPath,
  resolveMarkHex,
  simplifyPoints,
  toBasePoint,
  toBaseRect,
  type EditingTool,
  type NotebookPaperStyle,
  type PageRotation,
  type ReaderTheme,
  type SmartShapeResult,
} from './types';

export interface PdfPageRulerState {
  cx: number;
  cy: number;
  angleDeg: number;
}

interface PdfPageSlotProps {
  queue: PdfRenderQueue;
  pageNum: number;
  shouldRender: boolean;
  priority: number;
  left: number;
  top: number;
  width: number;
  height: number;
  renderWidth: number;
  rotation: PageRotation;
  theme: ReaderTheme;
  invertInDark: boolean;
  lang: 'bn' | 'en';
  onMeasureAspect: (pageNum: number, ratio: number) => void;
  pageBookmark?: PageMark | null;
  pageHighlights?: PageMark[];
  editingTool?: EditingTool;
  activeShape?: ShapeKind;
  shapeFilled?: boolean;
  activeHex?: string;
  activeOpacity?: number;
  activeStrokeW?: number;
  smartShapeEnabled?: boolean;
  rulerOpen?: boolean;
  paperStyle?: NotebookPaperStyle;
  spotlightOpen?: boolean;
  pendingSignaturePaths?: NormalizedPoint[][] | null;
  selectedMarkId?: string | null;
  onSelectMark?: (mark: PageMark) => void;
  onBookmarkRibbonClick?: (pageNum: number) => void;
  onCreateAnnotation?: (pageNum: number, rect: NormalizedRect) => void;
  onDeleteMark?: (mark: PageMark) => void;
  onCommitEraseBatch?: (pageNum: number, diff: EraseBatchDiff) => void;
  onMoveMark?: (mark: PageMark, nextRect: NormalizedRect) => void;
  onEyedropColor?: (hex: string) => void;
}

const EMPTY_HIGHLIGHTS: PageMark[] = [];

function hitTestMark(mark: PageMark, pt: NormalizedPoint, rotation: PageRotation): boolean {
  const rect = mark.rect;
  if (!rect) return false;
  const vr = fromBaseRect(rect, rotation);
  const pad = 0.02;
  if (rect.kind === 'stroke' && rect.points && rect.points.length > 0) {
    for (const p of rect.points) {
      const vp = fromBasePoint(p, rotation);
      if (Math.hypot(vp[0] - pt[0], vp[1] - pt[1]) <= 0.032) return true;
    }
    return false;
  }
  return (
    pt[0] >= vr.x - pad &&
    pt[0] <= vr.x + vr.w + pad &&
    pt[1] >= vr.y - pad &&
    pt[1] <= vr.y + vr.h + pad
  );
}

function renderShapeSvgContent(
  shape: ShapeKind,
  x: number,
  y: number,
  w: number,
  h: number,
  colorHex: string,
  opacity: number,
  strokeW: number,
  filled: boolean,
  x1?: number,
  y1?: number,
  x2?: number,
  y2?: number
) {
  const vx = x * 1000;
  const vy = y * 1000;
  const vw = Math.max(4, w * 1000);
  const vh = Math.max(4, h * 1000);
  const sw = Math.max(2, strokeW * 2.2);
  const fill = filled ? hexToRgba(colorHex, Math.min(0.32, opacity * 0.45)) : 'none';

  if (shape === 'line' || shape === 'arrow' || shape === 'double-arrow') {
    const ax1 = (x1 ?? x) * 1000;
    const ay1 = (y1 ?? y) * 1000;
    const ax2 = (x2 ?? x + w) * 1000;
    const ay2 = (y2 ?? y + h) * 1000;
    const angle = Math.atan2(ay2 - ay1, ax2 - ax1);
    const headLen = Math.max(18, sw * 3.4);
    const arrowPts = (tipX: number, tipY: number, dirAngle: number) => {
      const p1x = tipX - headLen * Math.cos(dirAngle - Math.PI / 6);
      const p1y = tipY - headLen * Math.sin(dirAngle - Math.PI / 6);
      const p2x = tipX - headLen * Math.cos(dirAngle + Math.PI / 6);
      const p2y = tipY - headLen * Math.sin(dirAngle + Math.PI / 6);
      return `M ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
    };
    return (
      <g stroke={colorHex} strokeOpacity={opacity} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <line x1={ax1} y1={ay1} x2={ax2} y2={ay2} />
        {(shape === 'arrow' || shape === 'double-arrow') && <path d={arrowPts(ax2, ay2, angle)} />}
        {shape === 'double-arrow' && <path d={arrowPts(ax1, ay1, angle + Math.PI)} />}
      </g>
    );
  }

  if (shape === 'circle') {
    return (
      <ellipse
        cx={vx + vw / 2}
        cy={vy + vh / 2}
        rx={vw / 2}
        ry={vh / 2}
        stroke={colorHex}
        strokeOpacity={opacity}
        strokeWidth={sw}
        fill={fill}
      />
    );
  }

  if (shape === 'triangle') {
    const p1 = `${(vx + vw / 2).toFixed(1)},${vy.toFixed(1)}`;
    const p2 = `${(vx + vw).toFixed(1)},${(vy + vh).toFixed(1)}`;
    const p3 = `${vx.toFixed(1)},${(vy + vh).toFixed(1)}`;
    return (
      <polygon
        points={`${p1} ${p2} ${p3}`}
        stroke={colorHex}
        strokeOpacity={opacity}
        strokeWidth={sw}
        strokeLinejoin="round"
        fill={fill}
      />
    );
  }

  if (shape === 'star') {
    const cx = vx + vw / 2;
    const cy = vy + vh / 2;
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const rScale = i % 2 === 0 ? 0.5 : 0.21;
      const ang = (Math.PI / 5) * i - Math.PI / 2;
      pts.push(`${(cx + vw * rScale * Math.cos(ang)).toFixed(1)},${(cy + vh * rScale * Math.sin(ang)).toFixed(1)}`);
    }
    return (
      <polygon
        points={pts.join(' ')}
        stroke={colorHex}
        strokeOpacity={opacity}
        strokeWidth={sw}
        strokeLinejoin="round"
        fill={fill}
      />
    );
  }

  if (shape === 'callout') {
    const r = Math.min(vw, vh) * 0.14;
    const tailY = vy + vh * 0.82;
    const d = `M ${(vx + r).toFixed(1)} ${vy.toFixed(1)} H ${(vx + vw - r).toFixed(1)} Q ${(vx + vw).toFixed(1)} ${vy.toFixed(1)} ${(vx + vw).toFixed(1)} ${(vy + r).toFixed(1)} V ${(tailY - r).toFixed(1)} Q ${(vx + vw).toFixed(1)} ${tailY.toFixed(1)} ${(vx + vw - r).toFixed(1)} ${tailY.toFixed(1)} H ${(vx + vw * 0.38).toFixed(1)} L ${(vx + vw * 0.2).toFixed(1)} ${(vy + vh).toFixed(1)} L ${(vx + vw * 0.24).toFixed(1)} ${tailY.toFixed(1)} H ${(vx + r).toFixed(1)} Q ${vx.toFixed(1)} ${tailY.toFixed(1)} ${vx.toFixed(1)} ${(tailY - r).toFixed(1)} V ${(vy + r).toFixed(1)} Q ${vx.toFixed(1)} ${vy.toFixed(1)} ${(vx + r).toFixed(1)} ${vy.toFixed(1)} Z`;
    return (
      <path
        d={d}
        stroke={colorHex}
        strokeOpacity={opacity}
        strokeWidth={sw}
        strokeLinejoin="round"
        fill={fill}
      />
    );
  }

  return (
    <rect
      x={vx}
      y={vy}
      width={vw}
      height={vh}
      rx={shape === 'rounded-rect' ? Math.min(vw, vh) * 0.14 : 4}
      stroke={colorHex}
      strokeOpacity={opacity}
      strokeWidth={sw}
      fill={fill}
    />
  );
}

function getStrokeSvgProps(pen: PenStyle, colorHex: string, opacity: number, strokeW: number, isDark: boolean) {
  const sw = Math.max(1.5, strokeW * (pen === 'marker' ? 4.4 : 2.1));
  if (pen === 'marker') {
    return {
      stroke: colorHex,
      strokeOpacity: Math.min(0.48, opacity * 0.42),
      strokeWidth: sw,
      strokeLinecap: 'square' as const,
      strokeLinejoin: 'round' as const,
      style: { mixBlendMode: isDark ? ('screen' as const) : ('multiply' as const) },
    };
  }
  if (pen === 'pencil') {
    return {
      stroke: colorHex,
      strokeOpacity: opacity * 0.72,
      strokeWidth: sw * 0.85,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
      strokeDasharray: '1.5 0.6',
    };
  }
  if (pen === 'crayon') {
    return {
      stroke: colorHex,
      strokeOpacity: opacity * 0.82,
      strokeWidth: sw * 1.45,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
      strokeDasharray: '3 1.4',
    };
  }
  if (pen === 'fountain') {
    return {
      stroke: colorHex,
      strokeOpacity: opacity,
      strokeWidth: sw * 1.15,
      strokeLinecap: 'butt' as const,
      strokeLinejoin: 'bevel' as const,
    };
  }
  return {
    stroke: colorHex,
    strokeOpacity: opacity,
    strokeWidth: sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
}

export const PdfPageSlot: React.FC<PdfPageSlotProps> = React.memo(
  ({
    queue,
    pageNum,
    shouldRender,
    priority,
    left,
    top,
    width,
    height,
    renderWidth,
    rotation,
    theme,
    invertInDark,
    lang,
    onMeasureAspect,
    pageBookmark = null,
    pageHighlights = EMPTY_HIGHLIGHTS,
    editingTool = 'select',
    activeShape = 'arrow',
    shapeFilled = false,
    activeHex = '#FFCC00',
    activeOpacity = 1,
    activeStrokeW = 4,
    smartShapeEnabled = true,
    rulerOpen = false,
    paperStyle = 'blank',
    spotlightOpen = false,
    pendingSignaturePaths = null,
    selectedMarkId = null,
    onSelectMark,
    onBookmarkRibbonClick,
    onCreateAnnotation,
    onDeleteMark,
    onCommitEraseBatch,
    onMoveMark,
    onEyedropColor,
  }) => {
    const slotRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const overlayRef = useRef<HTMLDivElement | null>(null);
    const paintedKeyRef = useRef<string>('');
    const hasPaintedRef = useRef<boolean>(false);
    const lastRetryTokenRef = useRef<number>(0);

    const [hasPainted, setHasPainted] = useState<boolean>(false);
    const [hasError, setHasError] = useState<boolean>(false);
    const [retryToken, setRetryToken] = useState<number>(0);

    const activePointersRef = useRef<Set<number>>(new Set());
    const dragOriginRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
    const strokePtsRef = useRef<NormalizedPoint[]>([]);
    const holdSnapTimerRef = useRef<number | null>(null);

    const [draftRect, setDraftRect] = useState<{
      x: number;
      y: number;
      w: number;
      h: number;
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
    } | null>(null);
    const [draftStrokePts, setDraftStrokePts] = useState<NormalizedPoint[] | null>(null);
    const [snappedShape, setSnappedShape] = useState<SmartShapeResult | null>(null);

    const eraserRadiusPx = Math.max(8, Math.min(34, 6 + activeStrokeW * 1.9));
    const eraserSessionRef = useRef<{
      pointerId: number;
      originalMarks: PageMark[];
      workingMarks: PageMark[];
      lastPt: NormalizedPoint;
      changed: boolean;
    } | null>(null);
    const [eraserPreviewMarks, setEraserPreviewMarks] = useState<PageMark[] | null>(null);
    const [eraserCursor, setEraserCursor] = useState<NormalizedPoint | null>(null);

    // Ruler state per page
    const [ruler, setRuler] = useState<PdfPageRulerState>({ cx: 0.5, cy: 0.45, angleDeg: 0 });
    const rulerDragRef = useRef<{
      mode: 'move' | 'rotate';
      startX: number;
      startY: number;
      startRuler: PdfPageRulerState;
    } | null>(null);

    // Drag-to-move selected annotation
    const moveMarkDragRef = useRef<{
      mark: PageMark;
      startPt: NormalizedPoint;
      originBaseRect: NormalizedRect;
    } | null>(null);
    const [movingPreview, setMovingPreview] = useState<{
      id: string;
      dx: number;
      dy: number;
    } | null>(null);

    // Transient Teacher Laser Pointer trail state (auto-fades within 950ms)
    const laserTrailRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
    const laserRafRef = useRef<number | null>(null);
    const [laserRenderTick, setLaserRenderTick] = useState<number>(0);

    // Interactive Teacher Focus Spotlight window state
    const [spotlightBox, setSpotlightBox] = useState<{ x: number; y: number; w: number; h: number }>({
      x: 0.07,
      y: 0.24,
      w: 0.86,
      h: 0.24,
    });
    const spotlightDragRef = useRef<{
      mode: 'move' | 'resize';
      startX: number;
      startY: number;
      origin: { x: number; y: number; w: number; h: number };
    } | null>(null);

    const safeRenderW = Math.max(64, Math.floor(renderWidth));
    const palette = READER_THEMES[theme];
    const filterCss = buildPageFilter(theme, invertInDark);
    const visibleHighlights = eraserPreviewMarks ?? pageHighlights;
    const paperOverlayCss = buildNotebookPaperCss(paperStyle, palette.isDark, true);

    const captureSurfaceActive =
      isDrawableTool(editingTool) ||
      isTeachingPointerTool(editingTool) ||
      editingTool === 'text' ||
      editingTool === 'sticky' ||
      editingTool === 'signature' ||
      editingTool === 'eyedropper';

    useEffect(() => {
      activePointersRef.current.clear();
      dragOriginRef.current = null;
      eraserSessionRef.current = null;
      strokePtsRef.current = [];
      laserTrailRef.current = [];
      if (laserRafRef.current !== null) {
        window.cancelAnimationFrame(laserRafRef.current);
        laserRafRef.current = null;
      }
      if (holdSnapTimerRef.current !== null) {
        window.clearTimeout(holdSnapTimerRef.current);
        holdSnapTimerRef.current = null;
      }
      setDraftRect(null);
      setDraftStrokePts(null);
      setSnappedShape(null);
      setEraserPreviewMarks(null);
      setEraserCursor(null);
      setLaserRenderTick(0);
    }, [editingTool]);

    useEffect(() => {
      let effectActive = true;
      const canvas = canvasRef.current;

      if (!shouldRender) {
        if (canvas && (canvas.width !== 0 || canvas.height !== 0)) {
          canvas.width = 0;
          canvas.height = 0;
        }
        paintedKeyRef.current = '';
        hasPaintedRef.current = false;
        setHasPainted(false);
        setHasError(false);
        return;
      }

      if (!canvas) return;
      const targetKey = `${pageNum}:${safeRenderW}:${rotation}`;
      if (
        paintedKeyRef.current === targetKey &&
        hasPaintedRef.current &&
        lastRetryTokenRef.current === retryToken
      ) {
        return;
      }
      lastRetryTokenRef.current = retryToken;

      setHasError(false);

      const cancel = queue.enqueue({
        pageNum,
        renderWidth: safeRenderW,
        rotation,
        priority,
        onComplete: (result) => {
          if (!effectActive) return;
          const slotCanvas = canvasRef.current;
          if (!slotCanvas) return;
          slotCanvas.width = result.pixelWidth;
          slotCanvas.height = result.pixelHeight;
          const ctx = slotCanvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, result.pixelWidth, result.pixelHeight);
            ctx.drawImage(result.bitmapCanvas, 0, 0);
          }
          paintedKeyRef.current = targetKey;
          hasPaintedRef.current = true;
          setHasPainted(true);
          onMeasureAspect(pageNum, result.aspectRatio);
        },
        onError: () => {
          if (!effectActive) return;
          setHasError(true);
        },
      });

      return () => {
        effectActive = false;
        cancel();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [queue, pageNum, shouldRender, safeRenderW, rotation, retryToken, onMeasureAspect]);

    useEffect(() => {
      return () => {
        if (holdSnapTimerRef.current !== null) window.clearTimeout(holdSnapTimerRef.current);
        if (laserRafRef.current !== null) window.cancelAnimationFrame(laserRafRef.current);
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      };
    }, []);

    const computeNormalizedPoint = (clientX: number, clientY: number): NormalizedPoint => {
      const el = slotRef.current;
      if (!el) return [0.5, 0.5];
      const rect = el.getBoundingClientRect();
      return [
        Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
        Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
      ];
    };

    /** Project point onto active Apple Ruler line if within proximity */
    const maybeSnapToRuler = (pt: NormalizedPoint): NormalizedPoint => {
      if (!rulerOpen || !isFreehandPenTool(editingTool)) return pt;
      const rad = (ruler.angleDeg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const dx = pt[0] - ruler.cx;
      const dy = pt[1] - ruler.cy;
      const perp = Math.abs(-dx * uy + dy * ux);
      if (perp > 0.065) return pt;
      const proj = dx * ux + dy * uy;
      return [
        Math.max(0, Math.min(1, ruler.cx + proj * ux)),
        Math.max(0, Math.min(1, ruler.cy + proj * uy)),
      ];
    };

    const scheduleLaserFadeLoop = () => {
      if (laserRafRef.current !== null) return;
      const tick = () => {
        const now = performance.now();
        const fresh = laserTrailRef.current.filter((p) => now - p.t < 900);
        laserTrailRef.current = fresh;
        setLaserRenderTick((v) => v + 1);
        if (fresh.length > 0) {
          laserRafRef.current = window.requestAnimationFrame(tick);
        } else {
          laserRafRef.current = null;
        }
      };
      laserRafRef.current = window.requestAnimationFrame(tick);
    };

    const cancelActiveStroke = () => {
      const cur = dragOriginRef.current;
      dragOriginRef.current = null;
      eraserSessionRef.current = null;
      strokePtsRef.current = [];
      laserTrailRef.current = [];
      if (holdSnapTimerRef.current !== null) {
        window.clearTimeout(holdSnapTimerRef.current);
        holdSnapTimerRef.current = null;
      }
      setDraftRect(null);
      setDraftStrokePts(null);
      setSnappedShape(null);
      setEraserPreviewMarks(null);
      setEraserCursor(null);
      if (cur && overlayRef.current) {
        try {
          overlayRef.current.releasePointerCapture(cur.pointerId);
        } catch {}
      }
    };

    const scheduleHoldSnap = () => {
      if (holdSnapTimerRef.current !== null) window.clearTimeout(holdSnapTimerRef.current);
      if (!smartShapeEnabled || !isFreehandPenTool(editingTool)) return;
      holdSnapTimerRef.current = window.setTimeout(() => {
        const shapeHit = detectSmartShape(strokePtsRef.current);
        if (shapeHit) setSnappedShape(shapeHit);
      }, 420);
    };

    const sampleCanvasColor = (pt: NormalizedPoint) => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      try {
        const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(pt[0] * canvas.width)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.floor(pt[1] * canvas.height)));
        const data = ctx.getImageData(px, py, 1, 1).data;
        const toHex = (n: number) => n.toString(16).padStart(2, '0');
        const hex = `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`.toUpperCase();
        onEyedropColor?.(hex);
      } catch {}
    };

    const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!captureSurfaceActive) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      activePointersRef.current.add(e.pointerId);
      if (!e.isPrimary || activePointersRef.current.size > 1) {
        cancelActiveStroke();
        return;
      }

      e.stopPropagation();
      const rawPt = computeNormalizedPoint(e.clientX, e.clientY);

      if (editingTool === 'laser') {
        dragOriginRef.current = { pointerId: e.pointerId, x: rawPt[0], y: rawPt[1] };
        laserTrailRef.current = [{ x: rawPt[0], y: rawPt[1], t: performance.now() }];
        scheduleLaserFadeLoop();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }

      if (editingTool === 'eyedropper') {
        sampleCanvasColor(rawPt);
        return;
      }

      if (editingTool === 'text' || editingTool === 'sticky' || editingTool === 'signature') {
        if (!onCreateAnnotation) return;
        const boxW = editingTool === 'sticky' ? 0.24 : editingTool === 'signature' ? 0.28 : 0.34;
        const boxH = editingTool === 'sticky' ? 0.14 : editingTool === 'signature' ? 0.11 : 0.08;
        const vx = Math.max(0.02, Math.min(1 - boxW - 0.02, rawPt[0] - boxW * 0.5));
        const vy = Math.max(0.02, Math.min(1 - boxH - 0.02, rawPt[1] - boxH * 0.5));
        const base = toBaseRect({ x: vx, y: vy, w: boxW, h: boxH }, rotation);

        if (editingTool === 'signature') {
          const sigPaths = pendingSignaturePaths || [
            [
              [0.08, 0.72],
              [0.24, 0.28],
              [0.42, 0.68],
              [0.64, 0.34],
              [0.88, 0.62],
            ],
          ];
          onCreateAnnotation(pageNum, {
            ...base,
            v: 2,
            kind: 'signature',
            hex: activeHex,
            opacity: activeOpacity,
            strokeW: activeStrokeW,
            paths: sigPaths,
          });
        } else {
          onCreateAnnotation(pageNum, {
            ...base,
            v: 2,
            kind: editingTool,
            hex: editingTool === 'sticky' && activeHex === '#1C1C1E' ? '#FFCC00' : activeHex,
            opacity: 1,
            fontSize: 15,
            text: editingTool === 'sticky' ? (lang === 'bn' ? 'নোট লিখুন...' : 'Note...') : lang === 'bn' ? 'টেক্সট লিখুন' : 'Text',
          });
        }
        return;
      }

      if (editingTool === 'eraser') {
        const res = computeEraseStep(
          pageHighlights,
          rawPt,
          rawPt,
          eraserRadiusPx,
          width,
          height,
          rotation
        );
        eraserSessionRef.current = {
          pointerId: e.pointerId,
          originalMarks: pageHighlights,
          workingMarks: res.nextMarks,
          lastPt: rawPt,
          changed: res.changed,
        };
        if (res.changed) setEraserPreviewMarks(res.nextMarks);
        setEraserCursor(rawPt);
        dragOriginRef.current = { pointerId: e.pointerId, x: rawPt[0], y: rawPt[1] };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}

      const pt = maybeSnapToRuler(rawPt);
      dragOriginRef.current = { pointerId: e.pointerId, x: pt[0], y: pt[1] };

      if (isFreehandPenTool(editingTool) || editingTool === 'lasso') {
        strokePtsRef.current = [pt];
        setDraftStrokePts([pt]);
        setSnappedShape(null);
        scheduleHoldSnap();
      } else {
        setDraftRect({ x: pt[0], y: pt[1], w: 0, h: 0, x1: pt[0], y1: pt[1], x2: pt[0], y2: pt[1] });
      }
    };

    const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointersRef.current.size > 1) {
        cancelActiveStroke();
        return;
      }
      const rawPt = computeNormalizedPoint(e.clientX, e.clientY);
      if (editingTool === 'eraser' && e.pointerType !== 'touch') {
        setEraserCursor(rawPt);
      }
      const origin = dragOriginRef.current;
      if (!captureSurfaceActive || !origin || origin.pointerId !== e.pointerId) return;
      e.stopPropagation();

      if (editingTool === 'laser') {
        laserTrailRef.current.push({ x: rawPt[0], y: rawPt[1], t: performance.now() });
        if (laserTrailRef.current.length > 48) {
          laserTrailRef.current = laserTrailRef.current.slice(-48);
        }
        scheduleLaserFadeLoop();
        return;
      }

      if (editingTool === 'eraser') {
        setEraserCursor(rawPt);
        const session = eraserSessionRef.current;
        if (session && session.pointerId === e.pointerId) {
          const res = computeEraseStep(
            session.workingMarks,
            session.lastPt,
            rawPt,
            eraserRadiusPx,
            width,
            height,
            rotation
          );
          session.lastPt = rawPt;
          if (res.changed) {
            session.workingMarks = res.nextMarks;
            session.changed = true;
            setEraserPreviewMarks(res.nextMarks);
          }
        }
        return;
      }

      if (isFreehandPenTool(editingTool) || editingTool === 'lasso') {
        const pt = maybeSnapToRuler(rawPt);
        const prev = strokePtsRef.current;
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.003) {
          const next = [...prev, pt];
          strokePtsRef.current = next;
          setDraftStrokePts(next);
          if (snappedShape) setSnappedShape(null);
          scheduleHoldSnap();
        }
      } else {
        setDraftRect({
          x: Math.min(origin.x, rawPt[0]),
          y: Math.min(origin.y, rawPt[1]),
          w: Math.abs(rawPt[0] - origin.x),
          h: Math.abs(rawPt[1] - origin.y),
          x1: origin.x,
          y1: origin.y,
          x2: rawPt[0],
          y2: rawPt[1],
        });
      }
    };

    const finishOverlayPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
      activePointersRef.current.delete(e.pointerId);
      const origin = dragOriginRef.current;
      if (!origin || origin.pointerId !== e.pointerId) return;
      e.stopPropagation();

      if (holdSnapTimerRef.current !== null) {
        window.clearTimeout(holdSnapTimerRef.current);
        holdSnapTimerRef.current = null;
      }

      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      dragOriginRef.current = null;

      if (editingTool === 'laser') {
        scheduleLaserFadeLoop();
        return;
      }

      if (editingTool === 'eraser') {
        const session = eraserSessionRef.current;
        eraserSessionRef.current = null;
        if (e.pointerType === 'touch') setEraserCursor(null);
        if (!cancelled && session && session.changed && onCommitEraseBatch) {
          const diff = diffMarksForCommit(pageNum, session.originalMarks, session.workingMarks);
          if (diff.deleted.length > 0 || diff.updated.length > 0 || diff.created.length > 0) {
            onCommitEraseBatch(pageNum, diff);
          }
        }
        setEraserPreviewMarks(null);
        return;
      }

      if (!cancelled) {
        if (editingTool === 'lasso') {
          const pts = strokePtsRef.current;
          if (pts.length > 2) {
            let minX = 1, minY = 1, maxX = 0, maxY = 0;
            for (const [px, py] of pts) {
              if (px < minX) minX = px;
              if (py < minY) minY = py;
              if (px > maxX) maxX = px;
              if (py > maxY) maxY = py;
            }
            const cx = (minX + maxX) * 0.5;
            const cy = (minY + maxY) * 0.5;
            const enclosed = pageHighlights.find((m) => {
              if (!m.rect) return false;
              const vr = fromBaseRect(m.rect, rotation);
              const mx = vr.x + vr.w * 0.5;
              const my = vr.y + vr.h * 0.5;
              return (
                (mx >= minX && mx <= maxX && my >= minY && my <= maxY) ||
                hitTestMark(m, [cx, cy], rotation)
              );
            });
            if (enclosed) onSelectMark?.(enclosed);
          }
        } else if (isFreehandPenTool(editingTool) && onCreateAnnotation) {
          if (snappedShape) {
            const base = toBaseRect(
              { x: snappedShape.x, y: snappedShape.y, w: snappedShape.w, h: snappedShape.h },
              rotation
            );
            const p1 =
              snappedShape.x1 !== undefined && snappedShape.y1 !== undefined
                ? toBasePoint([snappedShape.x1, snappedShape.y1], rotation)
                : undefined;
            const p2 =
              snappedShape.x2 !== undefined && snappedShape.y2 !== undefined
                ? toBasePoint([snappedShape.x2, snappedShape.y2], rotation)
                : undefined;
            onCreateAnnotation(pageNum, {
              ...base,
              v: 2,
              kind: 'shape',
              shape: snappedShape.shape,
              hex: activeHex,
              opacity: activeOpacity,
              strokeW: activeStrokeW,
              filled: false,
              x1: p1?.[0],
              y1: p1?.[1],
              x2: p2?.[0],
              y2: p2?.[1],
            });
          } else if (strokePtsRef.current.length >= 2) {
            const simplified = simplifyPoints(strokePtsRef.current, 0.0018);
            const basePts = simplified.map((pt) => toBasePoint(pt, rotation));
            let minX = 1, minY = 1, maxX = 0, maxY = 0;
            for (const [bx, by] of basePts) {
              if (bx < minX) minX = bx;
              if (by < minY) minY = by;
              if (bx > maxX) maxX = bx;
              if (by > maxY) maxY = by;
            }
            onCreateAnnotation(pageNum, {
              x: minX,
              y: minY,
              w: Math.max(0.01, maxX - minX),
              h: Math.max(0.01, maxY - minY),
              v: 2,
              kind: 'stroke',
              pen: editingTool,
              hex: activeHex,
              opacity: activeOpacity,
              strokeW: activeStrokeW,
              points: basePts,
            });
          }
        } else if ((editingTool === 'shape' || editingTool === 'highlight') && onCreateAnnotation) {
          const rawPt = computeNormalizedPoint(e.clientX, e.clientY);
          const vx = Math.min(origin.x, rawPt[0]);
          const vy = Math.min(origin.y, rawPt[1]);
          const vw = Math.abs(rawPt[0] - origin.x);
          const vh = Math.abs(rawPt[1] - origin.y);
          const diag = Math.hypot(vw, vh);

          if (editingTool === 'shape' && diag >= 0.02) {
            const base = toBaseRect({ x: vx, y: vy, w: Math.max(0.004, vw), h: Math.max(0.004, vh) }, rotation);
            const bp1 = toBasePoint([origin.x, origin.y], rotation);
            const bp2 = toBasePoint([rawPt[0], rawPt[1]], rotation);
            onCreateAnnotation(pageNum, {
              ...base,
              v: 2,
              kind: 'shape',
              shape: activeShape,
              hex: activeHex,
              opacity: activeOpacity,
              strokeW: activeStrokeW,
              filled: shapeFilled,
              x1: bp1[0],
              y1: bp1[1],
              x2: bp2[0],
              y2: bp2[1],
            });
          } else if (editingTool === 'highlight' && vw >= 0.015 && vh >= 0.012) {
            const base = toBaseRect({ x: vx, y: vy, w: vw, h: vh }, rotation);
            onCreateAnnotation(pageNum, {
              ...base,
              v: 2,
              kind: 'highlight',
              hex: activeHex,
              opacity: activeOpacity,
            });
          }
        }
      }

      strokePtsRef.current = [];
      setDraftRect(null);
      setDraftStrokePts(null);
      setSnappedShape(null);
    };

    const ribbonColorHex = pageBookmark ? resolveMarkHex(pageBookmark) : activeHex;

    return (
      <div
        ref={slotRef}
        data-page-number={pageNum}
        className={`absolute overflow-hidden rounded-[3px] border select-none ${palette.pageBg} ${
          palette.isDark
            ? 'shadow-[0_10px_24px_-12px_rgba(0,0,0,0.75)]'
            : 'shadow-[0_6px_18px_-8px_rgba(24,24,27,0.16),0_1px_2px_rgba(24,24,27,0.06)]'
        }`}
        style={{
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          height: `${height}px`,
          contain: 'layout paint style',
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          className={`block w-full h-full transition-opacity duration-150 ${
            hasPainted ? 'opacity-100' : 'opacity-0'
          }`}
          style={filterCss ? { filter: filterCss } : undefined}
        />

        {/* Notebook Paper Overlay (Ruled / Grid / Dot guidance over PDF textbook page) */}
        {paperStyle !== 'blank' && (
          <div
            aria-hidden="true"
            className={`absolute inset-0 pointer-events-none z-10 ${
              palette.isDark ? 'opacity-90' : 'mix-blend-multiply'
            }`}
            style={paperOverlayCss}
          />
        )}

        {/* Capture Surface for Pen, Laser, Shapes, Text, Sticky, Signature, Eraser, Lasso, Eyedropper */}
        {captureSurfaceActive && (
          <div
            ref={overlayRef}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={(e) => finishOverlayPointer(e, false)}
            onPointerCancel={(e) => finishOverlayPointer(e, true)}
            onPointerLeave={() => {
              if (!eraserSessionRef.current) setEraserCursor(null);
            }}
            onTouchStart={(e) => {
              if (e.touches.length >= 2) cancelActiveStroke();
            }}
            className={`reader-mark-overlay absolute inset-0 z-15 ${
              editingTool === 'eraser' ? 'cursor-none' : 'cursor-crosshair'
            }`}
            style={{ touchAction: 'pinch-zoom' }}
            aria-label={lang === 'bn' ? 'পৃষ্ঠায় আঁকুন' : 'Annotate page'}
          >
            {/* Glowing Transient Teacher Laser Pointer */}
            {editingTool === 'laser' && laserRenderTick > 0 && laserTrailRef.current.length > 0 && (() => {
              const now = performance.now();
              const pts = laserTrailRef.current;
              const head = pts[pts.length - 1];
              const tailAlpha = Math.max(0, Math.min(1, 1 - (now - head.t) / 900));
              if (tailAlpha <= 0.02) return null;
              return (
                <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
                  {pts.length >= 2 && (
                    <>
                      <path
                        d={pointsToSmoothSvgPath(pts.map((p) => [p.x, p.y] as NormalizedPoint))}
                        fill="none"
                        stroke="#EF4444"
                        strokeOpacity={tailAlpha * 0.38}
                        strokeWidth={14}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={pointsToSmoothSvgPath(pts.map((p) => [p.x, p.y] as NormalizedPoint))}
                        fill="none"
                        stroke="#FCA5A5"
                        strokeOpacity={tailAlpha * 0.9}
                        strokeWidth={4.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                  <circle
                    cx={head.x * 1000}
                    cy={head.y * 1000}
                    r={16}
                    fill="#EF4444"
                    fillOpacity={tailAlpha * 0.35}
                  />
                  <circle
                    cx={head.x * 1000}
                    cy={head.y * 1000}
                    r={7}
                    fill="#FFFFFF"
                    stroke="#EF4444"
                    strokeWidth={3.5}
                    fillOpacity={tailAlpha}
                    strokeOpacity={tailAlpha}
                  />
                </svg>
              );
            })()}

            {/* Live Precision Eraser Brush Ring */}
            {editingTool === 'eraser' && eraserCursor && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-500/90 bg-rose-500/15 shadow-xs"
                style={{
                  left: `${eraserCursor[0] * 100}%`,
                  top: `${eraserCursor[1] * 100}%`,
                  width: `${eraserRadiusPx * 2}px`,
                  height: `${eraserRadiusPx * 2}px`,
                }}
              />
            )}
            {/* Live Freehand / Lasso SVG Draft */}
            {(draftStrokePts || snappedShape) && (
              <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
                {snappedShape ? (
                  renderShapeSvgContent(
                    snappedShape.shape,
                    snappedShape.x,
                    snappedShape.y,
                    snappedShape.w,
                    snappedShape.h,
                    activeHex,
                    activeOpacity,
                    activeStrokeW,
                    false,
                    snappedShape.x1,
                    snappedShape.y1,
                    snappedShape.x2,
                    snappedShape.y2
                  )
                ) : draftStrokePts && draftStrokePts.length > 0 ? (
                  editingTool === 'lasso' ? (
                    <path
                      d={pointsToSmoothSvgPath(draftStrokePts)}
                      fill="none"
                      stroke="var(--brand)"
                      strokeWidth={4}
                      strokeDasharray="10 8"
                    />
                  ) : isFreehandPenTool(editingTool) ? (
                    <path
                      d={pointsToSmoothSvgPath(draftStrokePts)}
                      fill="none"
                      {...getStrokeSvgProps(
                        editingTool,
                        activeHex,
                        activeOpacity,
                        activeStrokeW,
                        palette.isDark
                      )}
                    />
                  ) : null
                ) : null}
              </svg>
            )}

            {/* Live Box Highlight / Shape Drag Preview */}
            {draftRect && (
              editingTool === 'shape' ? (
                <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
                  {renderShapeSvgContent(
                    activeShape,
                    draftRect.x,
                    draftRect.y,
                    draftRect.w,
                    draftRect.h,
                    activeHex,
                    activeOpacity,
                    activeStrokeW,
                    shapeFilled,
                    draftRect.x1,
                    draftRect.y1,
                    draftRect.x2,
                    draftRect.y2
                  )}
                </svg>
              ) : draftRect.w > 0 && draftRect.h > 0 ? (
                <div
                  className="absolute rounded-[2px] border border-dashed"
                  style={{
                    left: `${draftRect.x * 100}%`,
                    top: `${draftRect.y * 100}%`,
                    width: `${draftRect.w * 100}%`,
                    height: `${draftRect.h * 100}%`,
                    backgroundColor: hexToRgba(activeHex, Math.min(0.42, activeOpacity * 0.36)),
                    borderColor: activeHex,
                  }}
                />
              ) : null
            )}
          </div>
        )}

        {/* Saved Vector Annotations Layer (Strokes, Shapes, Highlights, Text, Sticky Notes, Signatures) */}
        {visibleHighlights.length > 0 && (
          <div className="absolute inset-0 pointer-events-none z-25">
            {/* Non-interactive crisp SVG vector canvas for freehand ink & vector shapes */}
            <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
              {visibleHighlights.map((mark) => {
                const r = mark.rect;
                if (!r) return null;
                const hex = resolveMarkHex(mark);
                const opacity = r.opacity ?? 1;
                const strokeW = r.strokeW ?? 4;
                const dx = movingPreview?.id === mark.id ? movingPreview.dx : 0;
                const dy = movingPreview?.id === mark.id ? movingPreview.dy : 0;

                if (r.kind === 'stroke' && r.points && r.points.length > 0) {
                  const viewPts = r.points.map((pt) => {
                    const vp = fromBasePoint(pt, rotation);
                    return [vp[0] + dx, vp[1] + dy] as NormalizedPoint;
                  });
                  return (
                    <path
                      key={mark.id}
                      d={pointsToSmoothSvgPath(viewPts)}
                      fill="none"
                      {...getStrokeSvgProps(
                        r.pen || 'pen',
                        hex,
                        opacity,
                        strokeW,
                        palette.isDark
                      )}
                    />
                  );
                }

                if (r.kind === 'shape' && r.shape) {
                  const vr = fromBaseRect(r, rotation);
                  const vp1 =
                    r.x1 !== undefined && r.y1 !== undefined
                      ? fromBasePoint([r.x1, r.y1], rotation)
                      : undefined;
                  const vp2 =
                    r.x2 !== undefined && r.y2 !== undefined
                      ? fromBasePoint([r.x2, r.y2], rotation)
                      : undefined;
                  return (
                    <React.Fragment key={mark.id}>
                      {renderShapeSvgContent(
                        r.shape,
                        vr.x + dx,
                        vr.y + dy,
                        vr.w,
                        vr.h,
                        hex,
                        opacity,
                        strokeW,
                        Boolean(r.filled),
                        vp1 ? vp1[0] + dx : undefined,
                        vp1 ? vp1[1] + dy : undefined,
                        vp2 ? vp2[0] + dx : undefined,
                        vp2 ? vp2[1] + dy : undefined
                      )}
                    </React.Fragment>
                  );
                }

                return null;
              })}
            </svg>

            {/* Interactive Hit Targets + Text Boxes + Sticky Notes + Signatures + Area Highlights */}
            {visibleHighlights.map((mark) => {
              const r = mark.rect;
              if (!r) return null;
              const vr = fromBaseRect(r, rotation);
              const hex = resolveMarkHex(mark);
              const isSelected = selectedMarkId === mark.id;
              const dx = movingPreview?.id === mark.id ? movingPreview.dx : 0;
              const dy = movingPreview?.id === mark.id ? movingPreview.dy : 0;
              const leftPct = (vr.x + dx) * 100;
              const topPct = (vr.y + dy) * 100;
              const widthPct = Math.max(2.8, vr.w * 100);
              const heightPct = Math.max(2.4, vr.h * 100);

              const handleSelectOrMoveDown = (e: React.PointerEvent<HTMLButtonElement>) => {
                if (editingTool === 'eraser') {
                  e.stopPropagation();
                  onDeleteMark?.(mark);
                  return;
                }
                if (isSelected && onMoveMark && (editingTool === 'select' || editingTool === 'lasso')) {
                  e.stopPropagation();
                  const pt = computeNormalizedPoint(e.clientX, e.clientY);
                  moveMarkDragRef.current = { mark, startPt: pt, originBaseRect: r };
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                }
              };

              const handleMoveDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
                const drag = moveMarkDragRef.current;
                if (!drag || drag.mark.id !== mark.id) return;
                e.stopPropagation();
                const pt = computeNormalizedPoint(e.clientX, e.clientY);
                setMovingPreview({
                  id: mark.id,
                  dx: pt[0] - drag.startPt[0],
                  dy: pt[1] - drag.startPt[1],
                });
              };

              const handleMoveEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
                const drag = moveMarkDragRef.current;
                if (!drag || drag.mark.id !== mark.id) return;
                e.stopPropagation();
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                moveMarkDragRef.current = null;
                const pt = computeNormalizedPoint(e.clientX, e.clientY);
                const vdx = pt[0] - drag.startPt[0];
                const vdy = pt[1] - drag.startPt[1];
                setMovingPreview(null);

                if (Math.hypot(vdx, vdy) > 0.008 && onMoveMark) {
                  const baseNewCorner = toBasePoint([vr.x + vdx, vr.y + vdy], rotation);
                  const prevBaseCorner = toBasePoint([vr.x, vr.y], rotation);
                  const bdx = baseNewCorner[0] - prevBaseCorner[0];
                  const bdy = baseNewCorner[1] - prevBaseCorner[1];
                  const nextRect: NormalizedRect = {
                    ...drag.originBaseRect,
                    x: Math.max(0, Math.min(1 - drag.originBaseRect.w, drag.originBaseRect.x + bdx)),
                    y: Math.max(0, Math.min(1 - drag.originBaseRect.h, drag.originBaseRect.y + bdy)),
                  };
                  if (nextRect.x1 !== undefined) nextRect.x1 += bdx;
                  if (nextRect.y1 !== undefined) nextRect.y1 += bdy;
                  if (nextRect.x2 !== undefined) nextRect.x2 += bdx;
                  if (nextRect.y2 !== undefined) nextRect.y2 += bdy;
                  if (nextRect.points) {
                    nextRect.points = nextRect.points.map(([px, py]) => [px + bdx, py + bdy]);
                  }
                  onMoveMark(mark, nextRect);
                } else {
                  onSelectMark?.(mark);
                }
              };

              const interactiveEnabled =
                editingTool === 'select' ||
                editingTool === 'lasso' ||
                !captureSurfaceActive;

              if (r.kind === 'text') {
                const scaledFont = Math.max(10, Math.round(((r.fontSize || 15) * width) / 560));
                return (
                  <button
                    key={mark.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editingTool === 'eraser') onDeleteMark?.(mark);
                      else onSelectMark?.(mark);
                    }}
                    onPointerDown={handleSelectOrMoveDown}
                    onPointerMove={handleMoveDrag}
                    onPointerUp={handleMoveEnd}
                    className={`reader-mark-overlay absolute text-left px-1.5 py-0.5 rounded transition-shadow ${
                      interactiveEnabled ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                    } ${isSelected ? 'ring-2 ring-[var(--brand)] bg-white/80 dark:bg-black/60 shadow-sm' : ''}`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      minWidth: `${widthPct}%`,
                      color: hex,
                      fontSize: `${scaledFont}px`,
                      fontWeight: r.bold ? 700 : 500,
                      fontStyle: r.italic ? 'italic' : 'normal',
                      lineHeight: 1.25,
                    }}
                  >
                    {r.text || 'Text'}
                  </button>
                );
              }

              if (r.kind === 'sticky') {
                return (
                  <button
                    key={mark.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editingTool === 'eraser') onDeleteMark?.(mark);
                      else onSelectMark?.(mark);
                    }}
                    onPointerDown={handleSelectOrMoveDown}
                    onPointerMove={handleMoveDrag}
                    onPointerUp={handleMoveEnd}
                    className={`reader-mark-overlay absolute rounded-lg p-2 text-left shadow-md border border-black/15 flex flex-col justify-between overflow-hidden ${
                      interactiveEnabled ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                    } ${isSelected ? 'ring-2 ring-[var(--brand)]' : ''}`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${Math.max(18, widthPct)}%`,
                      minHeight: `${Math.max(10, heightPct)}%`,
                      backgroundColor: hexToRgba(hex, 0.92),
                      color: '#18181B',
                    }}
                  >
                    <p
                      className="text-[11px] leading-snug line-clamp-4 break-words"
                      style={{
                        fontWeight: r.bold ? 700 : 500,
                        fontStyle: r.italic ? 'italic' : 'normal',
                      }}
                    >
                      {r.text || mark.note || 'Note'}
                    </p>
                  </button>
                );
              }

              if (r.kind === 'signature' && r.paths) {
                return (
                  <button
                    key={mark.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editingTool === 'eraser') onDeleteMark?.(mark);
                      else onSelectMark?.(mark);
                    }}
                    onPointerDown={handleSelectOrMoveDown}
                    onPointerMove={handleMoveDrag}
                    onPointerUp={handleMoveEnd}
                    aria-label={lang === 'bn' ? 'স্বাক্ষর' : 'Signature'}
                    className={`reader-mark-overlay absolute rounded transition-shadow ${
                      interactiveEnabled ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                    } ${isSelected ? 'ring-2 ring-[var(--brand)]' : ''}`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${widthPct}%`,
                      height: `${heightPct}%`,
                    }}
                  >
                    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="w-full h-full">
                      {r.paths.map((pts, idx) => (
                        <path
                          key={idx}
                          d={pointsToSmoothSvgPath(pts)}
                          fill="none"
                          stroke={hex}
                          strokeWidth={Math.max(12, (r.strokeW || 4) * 4)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      ))}
                    </svg>
                  </button>
                );
              }

              // Area highlight OR transparent click/move box for strokes & shapes
              const isAreaHighlight = !r.kind || r.kind === 'highlight';
              return (
                <button
                  key={mark.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (editingTool === 'eraser') onDeleteMark?.(mark);
                    else onSelectMark?.(mark);
                  }}
                  onPointerDown={handleSelectOrMoveDown}
                  onPointerMove={handleMoveDrag}
                  onPointerUp={handleMoveEnd}
                  aria-label={mark.note || (lang === 'bn' ? 'চিহ্ন' : 'Markup')}
                  title={mark.note || undefined}
                  className={`reader-mark-overlay absolute rounded-[2px] transition-shadow ${
                    interactiveEnabled ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                  } ${isSelected ? 'ring-2 ring-[var(--brand)]' : ''}`}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                    backgroundColor: isAreaHighlight
                      ? hexToRgba(hex, Math.min(0.46, (r.opacity ?? 0.34)))
                      : 'transparent',
                    mixBlendMode: isAreaHighlight && !palette.isDark ? 'multiply' : 'normal',
                  }}
                >
                  {mark.note && isAreaHighlight && (
                    <span
                      className="absolute -top-2 -right-2 w-4 h-4 rounded-full text-white shadow-xs flex items-center justify-center"
                      style={{ backgroundColor: hex }}
                    >
                      <StickyNote className="w-2.5 h-2.5" aria-hidden="true" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Teacher Focus Spotlight Window (dims surrounding paragraphs to guide student focus) */}
        {spotlightOpen && (
          <div
            className="reader-mark-overlay absolute z-28 rounded-lg border-2 border-[var(--brand)] cursor-move pointer-events-auto"
            style={{
              left: `${spotlightBox.x * 100}%`,
              top: `${spotlightBox.y * 100}%`,
              width: `${spotlightBox.w * 100}%`,
              height: `${spotlightBox.h * 100}%`,
              boxShadow: '0 0 0 9999px rgba(9, 11, 15, 0.56)',
              touchAction: 'none',
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              spotlightDragRef.current = {
                mode: 'move',
                startX: e.clientX,
                startY: e.clientY,
                origin: spotlightBox,
              };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {}
            }}
            onPointerMove={(e) => {
              const drag = spotlightDragRef.current;
              if (!drag) return;
              e.stopPropagation();
              const dx = (e.clientX - drag.startX) / Math.max(1, width);
              const dy = (e.clientY - drag.startY) / Math.max(1, height);
              if (drag.mode === 'move') {
                setSpotlightBox({
                  ...drag.origin,
                  x: Math.max(0.01, Math.min(1 - drag.origin.w - 0.01, drag.origin.x + dx)),
                  y: Math.max(0.01, Math.min(1 - drag.origin.h - 0.01, drag.origin.y + dy)),
                });
              } else {
                setSpotlightBox({
                  ...drag.origin,
                  w: Math.max(0.16, Math.min(1 - drag.origin.x - 0.01, drag.origin.w + dx)),
                  h: Math.max(0.06, Math.min(1 - drag.origin.y - 0.01, drag.origin.h + dy)),
                });
              }
            }}
            onPointerUp={(e) => {
              spotlightDragRef.current = null;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {}
            }}
          >
            <span
              className="absolute -top-5 left-0 px-1.5 py-0.5 rounded-t text-[10px] font-semibold bg-[var(--brand)] text-[var(--brand-ink)] pointer-events-none"
            >
              {lang === 'bn' ? 'ফোকাস' : 'Focus'}
            </span>
            <div
              aria-label={lang === 'bn' ? 'আকার পরিবর্তন' : 'Resize focus'}
              className="absolute bottom-0 right-0 w-6 h-6 cursor-nwse-resize flex items-end justify-end p-1"
              onPointerDown={(e) => {
                e.stopPropagation();
                spotlightDragRef.current = {
                  mode: 'resize',
                  startX: e.clientX,
                  startY: e.clientY,
                  origin: spotlightBox,
                };
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
              }}
            >
              <span className="w-2.5 h-2.5 rounded-br border-r-2 border-b-2 border-[var(--brand)]" />
            </div>
          </div>
        )}

        {/* Interactive On-Page Apple Ruler Widget */}
        {rulerOpen && (
          <div
            className="reader-mark-overlay absolute z-30 pointer-events-auto flex items-center justify-between px-3 rounded-lg border shadow-lg cursor-grab active:cursor-grabbing"
            style={{
              left: `${ruler.cx * 100}%`,
              top: `${ruler.cy * 100}%`,
              width: '86%',
              height: '38px',
              transform: `translate(-50%, -50%) rotate(${ruler.angleDeg}deg)`,
              background: palette.isDark
                ? 'rgba(55, 60, 68, 0.86)'
                : 'rgba(244, 244, 246, 0.88)',
              borderColor: palette.isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)',
              touchAction: 'none',
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              rulerDragRef.current = {
                mode: 'move',
                startX: e.clientX,
                startY: e.clientY,
                startRuler: ruler,
              };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {}
            }}
            onPointerMove={(e) => {
              const drag = rulerDragRef.current;
              if (!drag) return;
              e.stopPropagation();
              if (drag.mode === 'move') {
                const dx = (e.clientX - drag.startX) / Math.max(1, width);
                const dy = (e.clientY - drag.startY) / Math.max(1, height);
                setRuler({
                  ...drag.startRuler,
                  cx: Math.max(0.1, Math.min(0.9, drag.startRuler.cx + dx)),
                  cy: Math.max(0.06, Math.min(0.94, drag.startRuler.cy + dy)),
                });
              } else {
                const degDelta = Math.round((e.clientY - drag.startY) * 0.45);
                setRuler({
                  ...drag.startRuler,
                  angleDeg: ((drag.startRuler.angleDeg + degDelta + 180) % 180) - 90,
                });
              }
            }}
            onPointerUp={(e) => {
              rulerDragRef.current = null;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {}
            }}
          >
            {/* Tick marks background */}
            <div
              className="absolute inset-x-0 top-0 h-2 opacity-40 pointer-events-none"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to right, currentColor 0px, currentColor 1px, transparent 1px, transparent 10px)',
              }}
            />
            <span className="inline-flex items-center gap-1 text-[10px] font-mono opacity-75 pointer-events-none">
              <Move className="w-3 h-3" />
              {ruler.angleDeg}°
            </span>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                rulerDragRef.current = {
                  mode: 'rotate',
                  startX: e.clientX,
                  startY: e.clientY,
                  startRuler: ruler,
                };
              }}
              onClick={(e) => {
                e.stopPropagation();
                setRuler((prev) => ({
                  ...prev,
                  angleDeg: prev.angleDeg === 0 ? 45 : prev.angleDeg === 45 ? 90 : 0,
                }));
              }}
              className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-black/10 dark:bg-white/15 cursor-pointer"
              title={lang === 'bn' ? 'কোণ পরিবর্তন' : 'Rotate ruler'}
            >
              ↻ {ruler.angleDeg === 0 ? '45°' : ruler.angleDeg === 45 ? '90°' : '0°'}
            </button>
          </div>
        )}

        {/* Page Bookmark Corner Ribbon */}
        {pageBookmark && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onBookmarkRibbonClick?.(pageNum);
            }}
            aria-label={
              pageBookmark.note
                ? `${lang === 'bn' ? 'পৃষ্ঠা বুকমার্ক' : 'Page bookmark'}: ${pageBookmark.note}`
                : lang === 'bn'
                  ? 'পৃষ্ঠা বুকমার্ক'
                  : 'Page bookmark'
            }
            title={pageBookmark.note || (lang === 'bn' ? 'বুকমার্ক' : 'Bookmarked')}
            className="reader-mark-overlay absolute top-0 right-0 z-26 w-7 h-9 rounded-bl-lg border-l border-b border-black/15 text-white shadow-sm flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
            style={{ backgroundColor: ribbonColorHex }}
          >
            <Bookmark className="w-3.5 h-3.5 fill-current" />
          </button>
        )}

        {!hasPainted && !hasError && (
          <div className="absolute inset-0 pointer-events-none flex items-end justify-end p-2.5">
            <span className={`text-[11px] font-mono tabular-nums opacity-40 ${palette.muted}`}>
              {pageNum}
            </span>
          </div>
        )}

        {hasError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            <p className={`text-xs ${palette.muted}`}>
              {lang === 'bn' ? `পৃষ্ঠা ${pageNum} লোড হয়নি` : `Page ${pageNum} failed`}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                paintedKeyRef.current = '';
                hasPaintedRef.current = false;
                setHasPainted(false);
                setHasError(false);
                setRetryToken((t) => t + 1);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'পুনরায় চেষ্টা' : 'Retry'}
            </button>
          </div>
        )}
      </div>
    );
  }
);

PdfPageSlot.displayName = 'PdfPageSlot';
