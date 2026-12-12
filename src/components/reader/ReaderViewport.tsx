/**
 * Native-grade virtualized PDF scroll & GPU-composited gesture viewport.
 *
 * Fixes & low-end optimizations:
 *  - Adaptive virtualization & raster window via getReaderPerfProfile().
 *  - Spread mode zoom handoff uses `maxPagedHeight` accurately.
 *  - Multi-touch pinch cancels tap/swipe detection immediately; pinch-zoom works even during annotation brush.
 *  - Highlight drawing locks single-finger drag ONLY while `highlightBrushActive` is on, keeping native scrolling smooth otherwise.
 */

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  NormalizedPoint,
  NormalizedRect,
  PageMark,
  ShapeKind,
} from '../../types';
import { PdfPageSlot } from './PdfPageSlot';
import type { EraseBatchDiff } from './eraserGeometry';
import type { PdfRenderQueue } from './PdfRenderQueue';
import {
  DOUBLE_TAP_ZOOM,
  MAX_DESKTOP_PAGE_WIDTH,
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_GAP_PX,
  getReaderPerfProfile,
  type EditingTool,
  type FitMode,
  type NotebookPaperStyle,
  type PageRotation,
  type ReaderTheme,
  type ViewMode,
} from './types';

export interface ReaderViewportHandle {
  scrollToPage: (pageNum: number, smooth?: boolean) => void;
  animateZoomTo: (targetZoom: number, focalClientX?: number, focalClientY?: number) => void;
  previewZoom: (targetZoom: number) => void;
  commitZoom: (targetZoom: number) => void;
}

interface ReaderViewportProps {
  queue: PdfRenderQueue;
  numPages: number;
  currentPage: number;
  initialStartPage: number;
  defaultAspectRatio: number;
  viewMode: ViewMode;
  fitMode: FitMode;
  zoom: number;
  rotation: PageRotation;
  pageRotations: Record<number, PageRotation>;
  theme: ReaderTheme;
  invertInDark: boolean;
  lang: 'bn' | 'en';
  topOffsetPx?: number;
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onToggleChrome: () => void;
  onDismissPopovers: () => boolean;
  onPagePainted?: (pageNum: number) => void;
  bookmarksByPage?: Record<number, PageMark>;
  highlightsByPage?: Record<number, PageMark[]>;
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

interface PendingHandoff {
  relX: number;
  relY: number;
  pageNum?: number;
  relPageY?: number;
  viewportX: number;
  viewportY: number;
}

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z.toFixed(4))));
}

function findPageAtY(
  tops: Float64Array,
  heights: Float64Array,
  numPages: number,
  y: number
): number {
  if (numPages <= 1) return 1;
  let lo = 1;
  let hi = numPages;
  let best = 1;
  let bestDist = Infinity;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = tops[mid];
    const b = t + heights[mid];
    if (y >= t && y <= b) return mid;
    const dist = y < t ? t - y : y - b;
    if (dist < bestDist) {
      bestDist = dist;
      best = mid;
    }
    if (y < t) hi = mid - 1;
    else lo = mid + 1;
  }
  return best;
}

export const ReaderViewport = forwardRef<ReaderViewportHandle, ReaderViewportProps>(
  (
    {
      queue,
      numPages,
      currentPage,
      initialStartPage,
      defaultAspectRatio,
      viewMode,
      fitMode,
      zoom,
      rotation,
      pageRotations,
      theme,
      invertInDark,
      lang,
      topOffsetPx = 68,
      onPageChange,
      onZoomChange,
      onToggleChrome,
      onDismissPopovers,
      onPagePainted,
      bookmarksByPage = {},
      highlightsByPage = {},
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
    },
    ref
  ) => {
    const perfProfile = useMemo(() => getReaderPerfProfile(), []);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);

    const [containerSize, setContainerSize] = useState<{ w: number; h: number }>(() => ({
      w: typeof window !== 'undefined' ? Math.floor(window.innerWidth) : 900,
      h: typeof window !== 'undefined' ? Math.floor(window.innerHeight) : 720,
    }));

    const [aspectMap, setAspectMap] = useState<Record<string, number>>({});
    const aspectMapRef = useRef<Record<string, number>>(aspectMap);
    aspectMapRef.current = aspectMap;

    const [scrollRange, setScrollRange] = useState<{ first: number; last: number }>(() => {
      const p = Math.max(1, Math.min(numPages || 1, initialStartPage));
      return { first: p, last: p };
    });

    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const fitModeRef = useRef(fitMode);
    fitModeRef.current = fitMode;
    const viewModeRef = useRef(viewMode);
    viewModeRef.current = viewMode;
    const currentPageRef = useRef(currentPage);
    currentPageRef.current = currentPage;
    const numPagesRef = useRef(numPages);
    numPagesRef.current = numPages;
    const onPagePaintedRef = useRef(onPagePainted);
    onPagePaintedRef.current = onPagePainted;
    const suppressScrollSyncRef = useRef(false);
    const suppressTimerRef = useRef<number | null>(null);
    const didInitialJumpRef = useRef(false);
    const prevViewModeRef = useRef<ViewMode>(viewMode);

    const pendingHandoffRef = useRef<PendingHandoff | null>(null);
    const pendingAspectScrollDeltaRef = useRef<number>(0);
    const zoomAnimTimerRef = useRef<number | null>(null);
    const ignoreClicksUntilRef = useRef<number>(0);
    const pointerDownRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
    const singleSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
    const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
    const singleTapTimerRef = useRef<number | null>(null);

    useEffect(() => {
      const el = containerRef.current;
      let timer: number | null = null;

      const measure = () => {
        const node = containerRef.current;
        if (!node) return;
        const w = Math.max(200, Math.floor(node.clientWidth));
        const h = Math.max(240, Math.floor(node.clientHeight));
        setContainerSize((prev) => {
          const wChanged = Math.abs(prev.w - w) > 2;
          const hChanged =
            (fitModeRef.current === 'page' || viewModeRef.current !== 'scroll') &&
            Math.abs(prev.h - h) > 4;
          if (!wChanged && !hChanged) return prev;
          return { w: wChanged ? w : prev.w, h: hChanged ? h : prev.h };
        });
      };

      const schedule = () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(measure, 110);
      };

      measure();
      let ro: ResizeObserver | null = null;
      if (el && typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(schedule);
        ro.observe(el);
      }
      window.addEventListener('resize', schedule);
      return () => {
        if (timer !== null) window.clearTimeout(timer);
        ro?.disconnect();
        window.removeEventListener('resize', schedule);
      };
    }, []);

    useEffect(() => {
      if (fitMode !== 'page' && viewMode === 'scroll') return;
      const node = containerRef.current;
      if (!node) return;
      const h = Math.max(240, Math.floor(node.clientHeight));
      setContainerSize((prev) => (Math.abs(prev.h - h) > 4 ? { ...prev, h } : prev));
    }, [fitMode, viewMode]);

    const pageRotationsRef = useRef<Record<number, PageRotation>>(pageRotations);
    pageRotationsRef.current = pageRotations;

    const getEffectiveRotation = useCallback(
      (pageNum: number): PageRotation =>
        (((rotation + (pageRotations[pageNum] || 0)) % 360) as PageRotation),
      [rotation, pageRotations]
    );

    const getDefaultAspectForRot = useCallback(
      (rot: PageRotation): number =>
        rot % 180 === 0
          ? defaultAspectRatio
          : defaultAspectRatio > 0
            ? 1 / defaultAspectRatio
            : 0.707,
      [defaultAspectRatio]
    );

    const currentPageRot = getEffectiveRotation(currentPage);
    const rotatedDefaultAspect = getDefaultAspectForRot(currentPageRot);

    const isSpreadActive = viewMode === 'spread' && containerSize.w >= 768;
    const isSpreadRef = useRef(isSpreadActive);
    isSpreadRef.current = isSpreadActive;
    const markupCaptureActive = editingTool !== 'select';
    const markupCaptureRef = useRef(markupCaptureActive);
    markupCaptureRef.current = markupCaptureActive;

    const spreadLeftPage =
      isSpreadActive && currentPage > 1
        ? currentPage % 2 === 0
          ? currentPage
          : currentPage - 1
        : currentPage;
    const spreadRightPage =
      isSpreadActive && currentPage > 1 && spreadLeftPage + 1 <= numPages
        ? spreadLeftPage + 1
        : null;

    const padX = containerSize.w < 640 ? 10 : 28;
    const padTop = Math.max(64, topOffsetPx);
    const padBottom = 104;
    const innerW = Math.max(200, containerSize.w - padX * 2);
    const hasTwoUp = isSpreadActive && spreadRightPage !== null;
    const fitWidthPx = hasTwoUp
      ? Math.min(MAX_DESKTOP_PAGE_WIDTH, Math.max(160, Math.floor((innerW - PAGE_GAP_PX) / 2)))
      : Math.min(MAX_DESKTOP_PAGE_WIDTH, innerW);
    const fitPagePx = Math.max(
      180,
      Math.floor((containerSize.h - 136) / Math.max(0.35, rotatedDefaultAspect))
    );
    const basePageWidth =
      fitMode === 'page' || isSpreadActive ? Math.min(fitWidthPx, fitPagePx) : fitWidthPx;
    const pageWidth = Math.max(120, Math.floor(basePageWidth * zoom));
    const spreadTotalWidth = hasTwoUp ? pageWidth * 2 + PAGE_GAP_PX : pageWidth;
    const stageWidth = Math.max(containerSize.w, spreadTotalWidth + padX * 2);
    const pageLeft = Math.floor((stageWidth - spreadTotalWidth) / 2);
    const rightPageLeft = pageLeft + pageWidth + PAGE_GAP_PX;

    const layout = useMemo(() => {
      const tops = new Float64Array(numPages + 1);
      const heights = new Float64Array(numPages + 1);
      let cursor = padTop;
      for (let p = 1; p <= numPages; p++) {
        const pRot = getEffectiveRotation(p);
        const ratio = aspectMap[`${p}:${pRot}`] ?? getDefaultAspectForRot(pRot);
        const h = Math.max(120, Math.floor(pageWidth * ratio));
        tops[p] = cursor;
        heights[p] = h;
        cursor += h + (p < numPages ? PAGE_GAP_PX : 0);
      }
      const pagesBlockHeight = Math.max(1, cursor - padTop);
      const scrollStageHeight = Math.max(containerSize.h, cursor + padBottom);
      return { tops, heights, pagesBlockHeight, scrollStageHeight };
    }, [numPages, pageWidth, padTop, aspectMap, getEffectiveRotation, getDefaultAspectForRot, containerSize.h]);

    const geomRef = useRef({
      pageWidth,
      pageLeft,
      padTop,
      pagesBlockHeight: layout.pagesBlockHeight,
      tops: layout.tops,
      heights: layout.heights,
    });

    const singlePageHeight = useMemo(() => {
      const pRot = getEffectiveRotation(spreadLeftPage);
      const ratio = aspectMap[`${spreadLeftPage}:${pRot}`] ?? getDefaultAspectForRot(pRot);
      return Math.max(120, Math.floor(pageWidth * ratio));
    }, [aspectMap, spreadLeftPage, getEffectiveRotation, getDefaultAspectForRot, pageWidth]);
    const rightSpreadPageHeight = useMemo(() => {
      if (!spreadRightPage) return singlePageHeight;
      const pRot = getEffectiveRotation(spreadRightPage);
      const ratio = aspectMap[`${spreadRightPage}:${pRot}`] ?? getDefaultAspectForRot(pRot);
      return Math.max(120, Math.floor(pageWidth * ratio));
    }, [aspectMap, spreadRightPage, getEffectiveRotation, getDefaultAspectForRot, pageWidth, singlePageHeight]);
    const maxPagedHeight = Math.max(singlePageHeight, rightSpreadPageHeight);
    const singleStageHeight = Math.max(containerSize.h, padTop + maxPagedHeight + padBottom);
    const singlePageTop = Math.max(padTop, Math.floor((singleStageHeight - maxPagedHeight) / 2));

    const singlePageTopRef = useRef(singlePageTop);
    singlePageTopRef.current = singlePageTop;
    const maxPagedHeightRef = useRef(maxPagedHeight);
    maxPagedHeightRef.current = maxPagedHeight;
    const isPinchingRef = useRef(false);

    const [renderWidth, setRenderWidth] = useState<number>(pageWidth);
    useEffect(() => {
      if (pageWidth === renderWidth || isPinchingRef.current) return;
      const id = window.setTimeout(() => {
        if (!isPinchingRef.current) setRenderWidth(pageWidth);
      }, 140);
      return () => window.clearTimeout(id);
    }, [pageWidth, renderWidth]);

    useEffect(() => {
      queue.reprioritize(currentPage);
    }, [queue, currentPage]);

    const captureAnchor = useCallback(
      (vpX: number, vpY: number): PendingHandoff | null => {
        const container = containerRef.current;
        if (!container) return null;
        const g = geomRef.current;
        const contentX = container.scrollLeft + vpX;
        const contentY = container.scrollTop + vpY;
        const relX = (contentX - g.pageLeft) / Math.max(1, g.pageWidth);

        if (viewModeRef.current === 'scroll') {
          const anchorPage = findPageAtY(g.tops, g.heights, numPagesRef.current, contentY);
          const relPageY =
            (contentY - g.tops[anchorPage]) / Math.max(1, g.heights[anchorPage]);
          return {
            relX,
            relY: (contentY - g.padTop) / Math.max(1, g.pagesBlockHeight),
            pageNum: anchorPage,
            relPageY,
            viewportX: vpX,
            viewportY: vpY,
          };
        }

        return {
          relX,
          relY: (contentY - singlePageTopRef.current) / Math.max(1, maxPagedHeightRef.current),
          viewportX: vpX,
          viewportY: vpY,
        };
      },
      []
    );
    const captureAnchorRef = useRef(captureAnchor);
    captureAnchorRef.current = captureAnchor;
    const onZoomChangeRef = useRef(onZoomChange);
    onZoomChangeRef.current = onZoomChange;

    const clearStageTransform = useCallback(() => {
      const stage = stageRef.current;
      if (!stage) return;
      stage.style.transition = '';
      stage.style.transform = '';
      stage.style.transformOrigin = '';
      stage.style.willChange = '';
    }, []);

    const setScrollSuppression = useCallback((ms: number) => {
      suppressScrollSyncRef.current = true;
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = window.setTimeout(() => {
        suppressScrollSyncRef.current = false;
      }, ms);
    }, []);

    const scrollToPageInternal = useCallback(
      (pageNum: number, smooth = false) => {
        const container = containerRef.current;
        if (!container || numPagesRef.current <= 0) return;
        const clamped = Math.max(1, Math.min(numPagesRef.current, Math.floor(pageNum)));
        if (viewModeRef.current !== 'scroll') {
          container.scrollTo({ top: 0, behavior: 'auto' });
          return;
        }
        const targetTop = Math.max(0, geomRef.current.tops[clamped] - geomRef.current.padTop + 8);
        setScrollSuppression(smooth ? 480 : 180);
        container.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
        setScrollRange({ first: clamped, last: clamped });
      },
      [setScrollSuppression]
    );

    const animateZoomTo = useCallback(
      (targetZoom: number, focalClientX?: number, focalClientY?: number) => {
        const clamped = clampZoom(targetZoom);
        const startZoom = zoomRef.current;
        if (Math.abs(clamped - startZoom) < 0.004) return;

        const container = containerRef.current;
        const stage = stageRef.current;
        if (!container || !stage) {
          onZoomChange(clamped);
          return;
        }

        if (zoomAnimTimerRef.current !== null) {
          window.clearTimeout(zoomAnimTimerRef.current);
          zoomAnimTimerRef.current = null;
        }

        const rect = container.getBoundingClientRect();
        const vpX =
          focalClientX !== undefined
            ? Math.max(0, Math.min(rect.width, focalClientX - rect.left))
            : container.clientWidth * 0.5;
        const vpY =
          focalClientY !== undefined
            ? Math.max(0, Math.min(rect.height, focalClientY - rect.top))
            : container.clientHeight * 0.5;

        const contentX = container.scrollLeft + vpX;
        const contentY = container.scrollTop + vpY;
        const s = clamped / startZoom;
        const tx = contentX - contentX * s;
        const ty = contentY - contentY * s;

        pendingHandoffRef.current = captureAnchor(vpX, vpY);

        stage.style.willChange = 'transform';
        stage.style.transformOrigin = '0 0';
        stage.style.transition = 'transform 175ms cubic-bezier(0.22, 1, 0.36, 1)';
        stage.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;

        let committed = false;
        const finish = () => {
          if (committed) return;
          committed = true;
          stage.removeEventListener('transitionend', finish);
          if (zoomAnimTimerRef.current !== null) {
            window.clearTimeout(zoomAnimTimerRef.current);
            zoomAnimTimerRef.current = null;
          }
          onZoomChange(clamped);
        };

        stage.addEventListener('transitionend', finish, { once: true });
        zoomAnimTimerRef.current = window.setTimeout(finish, 200);
      },
      [captureAnchor, onZoomChange]
    );

    const previewZoom = useCallback((targetZoom: number) => {
      const container = containerRef.current;
      const stage = stageRef.current;
      if (!container || !stage) return;
      const clamped = clampZoom(targetZoom);
      const s = clamped / Math.max(0.1, zoomRef.current);
      const vpX = container.clientWidth * 0.5;
      const vpY = container.clientHeight * 0.5;
      const contentX = container.scrollLeft + vpX;
      const contentY = container.scrollTop + vpY;
      const tx = contentX - contentX * s;
      const ty = contentY - contentY * s;

      stage.style.transition = 'none';
      stage.style.willChange = 'transform';
      stage.style.transformOrigin = '0 0';
      stage.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
    }, []);

    const commitZoom = useCallback(
      (targetZoom: number) => {
        const container = containerRef.current;
        const clamped = clampZoom(targetZoom);
        if (Math.abs(clamped - zoomRef.current) < 0.004) {
          clearStageTransform();
          return;
        }
        if (container) {
          pendingHandoffRef.current = captureAnchor(
            container.clientWidth * 0.5,
            container.clientHeight * 0.5
          );
        }
        onZoomChange(clamped);
      },
      [captureAnchor, clearStageTransform, onZoomChange]
    );

    useImperativeHandle(
      ref,
      () => ({
        scrollToPage: scrollToPageInternal,
        animateZoomTo,
        previewZoom,
        commitZoom,
      }),
      [scrollToPageInternal, animateZoomTo, previewZoom, commitZoom]
    );

    useLayoutEffect(() => {
      if (didInitialJumpRef.current || numPages <= 0) return;
      didInitialJumpRef.current = true;
      const target = Math.max(1, Math.min(numPages, initialStartPage));
      const container = containerRef.current;
      if (container && viewMode === 'scroll' && target > 1) {
        setScrollSuppression(260);
        container.scrollTop = Math.max(0, layout.tops[target] - padTop + 8);
      }
      setScrollRange({ first: target, last: target });
    }, [numPages, initialStartPage, viewMode, padTop, layout.tops, setScrollSuppression]);

    useLayoutEffect(() => {
      const prev = prevViewModeRef.current;
      prevViewModeRef.current = viewMode;
      if (prev !== 'scroll' && viewMode === 'scroll') {
        const container = containerRef.current;
        const target = currentPageRef.current;
        if (container && target >= 1 && target <= numPages) {
          setScrollSuppression(220);
          container.scrollTop = Math.max(0, layout.tops[target] - padTop + 8);
          setScrollRange({ first: target, last: target });
        }
      }
    }, [viewMode, numPages, padTop, layout.tops, setScrollSuppression]);

    useLayoutEffect(() => {
      clearStageTransform();

      const container = containerRef.current;
      const prevGeom = geomRef.current;
      geomRef.current = {
        pageWidth,
        pageLeft,
        padTop,
        pagesBlockHeight: layout.pagesBlockHeight,
        tops: layout.tops,
        heights: layout.heights,
      };

      if (!container) {
        pendingHandoffRef.current = null;
        pendingAspectScrollDeltaRef.current = 0;
        return;
      }

      if (pendingAspectScrollDeltaRef.current !== 0 && viewMode === 'scroll') {
        const delta = pendingAspectScrollDeltaRef.current;
        pendingAspectScrollDeltaRef.current = 0;
        setScrollSuppression(120);
        container.scrollTop = Math.max(0, container.scrollTop + delta);
      }

      const handoff = pendingHandoffRef.current;
      pendingHandoffRef.current = null;

      if (prevGeom.pageWidth !== pageWidth && prevGeom.pageWidth > 0) {
        setScrollSuppression(200);
        if (handoff) {
          const nextContentX = pageLeft + handoff.relX * pageWidth;
          const nextScrollLeft =
            stageWidth > container.clientWidth
              ? Math.max(
                  0,
                  Math.min(
                    stageWidth - container.clientWidth,
                    Math.round(nextContentX - handoff.viewportX)
                  )
                )
              : 0;
          container.scrollLeft = nextScrollLeft;

          if (viewMode === 'scroll') {
            const nextContentY =
              handoff.pageNum !== undefined &&
              handoff.relPageY !== undefined &&
              handoff.pageNum >= 1 &&
              handoff.pageNum <= numPages
                ? layout.tops[handoff.pageNum] +
                  handoff.relPageY * layout.heights[handoff.pageNum]
                : padTop + handoff.relY * layout.pagesBlockHeight;
            container.scrollTop = Math.max(0, Math.round(nextContentY - handoff.viewportY));
          } else {
            const nextContentY = singlePageTop + handoff.relY * maxPagedHeight;
            container.scrollTop = Math.max(0, Math.round(nextContentY - handoff.viewportY));
          }
        } else {
          const ratio = pageWidth / prevGeom.pageWidth;
          if (viewMode === 'scroll') {
            const cy = container.scrollTop + container.clientHeight * 0.5;
            container.scrollTop = Math.max(0, Math.round(cy * ratio - container.clientHeight * 0.5));
          }
          if (stageWidth > container.clientWidth) {
            const cx = container.scrollLeft + container.clientWidth * 0.5;
            container.scrollLeft = Math.max(0, Math.round(cx * ratio - container.clientWidth * 0.5));
          } else {
            container.scrollLeft = 0;
          }
        }
      }
    }, [
      pageWidth,
      pageLeft,
      padTop,
      stageWidth,
      layout,
      viewMode,
      singlePageTop,
      maxPagedHeight,
      clearStageTransform,
      setScrollSuppression,
    ]);

    const handleMeasureAspect = useCallback(
      (pageNum: number, ratio: number) => {
        onPagePaintedRef.current?.(pageNum);
        const pRot = (((rotation + (pageRotationsRef.current[pageNum] || 0)) % 360) as PageRotation);
        const key = `${pageNum}:${pRot}`;
        const prev = aspectMapRef.current[key] ?? getDefaultAspectForRot(pRot);
        if (Math.abs(prev - ratio) <= 0.004) return;

        const container = containerRef.current;
        if (container && viewModeRef.current === 'scroll') {
          const oldH = Math.max(120, Math.floor(geomRef.current.pageWidth * prev));
          const newH = Math.max(120, Math.floor(geomRef.current.pageWidth * ratio));
          const pageBottom = geomRef.current.tops[pageNum] + oldH;
          if (pageBottom < container.scrollTop + container.clientHeight * 0.35) {
            pendingAspectScrollDeltaRef.current += newH - oldH;
          }
        }

        setAspectMap((curr) => ({ ...curr, [key]: ratio }));
      },
      [rotation, getDefaultAspectForRot]
    );

    useEffect(() => {
      if (viewMode !== 'scroll' || numPages <= 0) return;
      const container = containerRef.current;
      if (!container) return;

      let rafId: number | null = null;

      const sync = () => {
        rafId = null;
        const g = geomRef.current;
        const st = container.scrollTop;
        const ch = container.clientHeight;

        const first = findPageAtY(g.tops, g.heights, numPages, st);
        const last = findPageAtY(g.tops, g.heights, numPages, st + ch);
        setScrollRange((prev) =>
          prev.first === first && prev.last === last ? prev : { first, last }
        );

        if (!suppressScrollSyncRef.current) {
          const midPage = findPageAtY(g.tops, g.heights, numPages, st + ch * 0.42);
          if (midPage !== currentPageRef.current) {
            onPageChange(midPage);
          }
        }
      };

      const onScroll = () => {
        if (rafId === null) rafId = window.requestAnimationFrame(sync);
      };

      container.addEventListener('scroll', onScroll, { passive: true });
      return () => {
        container.removeEventListener('scroll', onScroll);
        if (rafId !== null) window.cancelAnimationFrame(rafId);
      };
    }, [viewMode, numPages, onPageChange]);

    // Two-finger pinch-zoom + desktop Ctrl+Wheel (bound once via refs so zoom updates never tear down mid-gesture)
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      interface PinchSession {
        startDist: number;
        startZoom: number;
        contentX: number;
        contentY: number;
        curMidX: number;
        curMidY: number;
        ratio: number;
      }

      let pinch: PinchSession | null = null;

      const dist = (a: Touch, b: Touch) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

      const beginPinch = (t0: Touch, t1: Touch) => {
        const stage = stageRef.current;
        if (!stage) return;
        if (zoomAnimTimerRef.current !== null) {
          window.clearTimeout(zoomAnimTimerRef.current);
          zoomAnimTimerRef.current = null;
        }
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        singleSwipeStartRef.current = null;
        isPinchingRef.current = true;

        const rect = container.getBoundingClientRect();
        const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;

        pinch = {
          startDist: Math.max(12, dist(t0, t1)),
          startZoom: zoomRef.current,
          contentX: container.scrollLeft + midX,
          contentY: container.scrollTop + midY,
          curMidX: midX,
          curMidY: midY,
          ratio: 1,
        };

        stage.style.transition = 'none';
        stage.style.willChange = 'transform';
        stage.style.transformOrigin = '0 0';
      };

      const onTouchStart = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          beginPinch(e.touches[0], e.touches[1]);
          if (e.cancelable) e.preventDefault();
        }
      };

      const onTouchMove = (e: TouchEvent) => {
        if (e.touches.length !== 2) return;
        const stage = stageRef.current;
        if (!stage) return;

        if (e.cancelable) e.preventDefault();
        const [t0, t1] = [e.touches[0], e.touches[1]];
        if (!pinch) {
          beginPinch(t0, t1);
          if (!pinch) return;
        }

        const rect = container.getBoundingClientRect();
        const curMidX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const curMidY = (t0.clientY + t1.clientY) * 0.5 - rect.top;

        const targetZoom = clampZoom(pinch.startZoom * (dist(t0, t1) / pinch.startDist));
        const s = targetZoom / pinch.startZoom;

        pinch.curMidX = curMidX;
        pinch.curMidY = curMidY;
        pinch.ratio = s;

        // Live scroll offset compensation prevents jump even if scrollTop shifted slightly before 2nd finger landed
        const tx = container.scrollLeft + curMidX - pinch.contentX * s;
        const ty = container.scrollTop + curMidY - pinch.contentY * s;
        stage.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
      };

      const endPinch = (e?: TouchEvent) => {
        if (!pinch) return;
        // Wait until fewer than 2 fingers remain before committing pinch
        if (e && e.touches && e.touches.length >= 2) return;

        const session = pinch;
        pinch = null;
        isPinchingRef.current = false;
        singleSwipeStartRef.current = null;
        ignoreClicksUntilRef.current = Date.now() + 340;

        const nextZoom = clampZoom(session.startZoom * session.ratio);
        if (Math.abs(nextZoom - session.startZoom) < 0.01) {
          clearStageTransform();
          return;
        }

        const g = geomRef.current;
        const relX = (session.contentX - g.pageLeft) / Math.max(1, g.pageWidth);

        if (viewModeRef.current === 'scroll') {
          const anchorPage = findPageAtY(g.tops, g.heights, numPagesRef.current, session.contentY);
          const relPageY =
            (session.contentY - g.tops[anchorPage]) / Math.max(1, g.heights[anchorPage]);
          pendingHandoffRef.current = {
            relX,
            relY: (session.contentY - g.padTop) / Math.max(1, g.pagesBlockHeight),
            pageNum: anchorPage,
            relPageY,
            viewportX: session.curMidX,
            viewportY: session.curMidY,
          };
        } else {
          pendingHandoffRef.current = {
            relX,
            relY:
              (session.contentY - singlePageTopRef.current) /
              Math.max(1, maxPagedHeightRef.current),
            viewportX: session.curMidX,
            viewportY: session.curMidY,
          };
        }

        onZoomChangeRef.current(nextZoom);
      };

      const onGestureBlock = (e: Event) => {
        e.preventDefault();
      };

      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0024);
        const nextZoom = clampZoom(zoomRef.current * factor);
        if (Math.abs(nextZoom - zoomRef.current) < 0.004) return;
        const rect = container.getBoundingClientRect();
        const vpX = e.clientX - rect.left;
        const vpY = e.clientY - rect.top;
        pendingHandoffRef.current = captureAnchorRef.current(vpX, vpY);
        onZoomChangeRef.current(nextZoom);
      };

      container.addEventListener('touchstart', onTouchStart, { passive: false });
      container.addEventListener('touchmove', onTouchMove, { passive: false });
      container.addEventListener('touchend', endPinch, { passive: true });
      container.addEventListener('touchcancel', endPinch, { passive: true });
      container.addEventListener('gesturestart', onGestureBlock, { passive: false });
      container.addEventListener('gesturechange', onGestureBlock, { passive: false });
      container.addEventListener('wheel', onWheel, { passive: false });

      return () => {
        container.removeEventListener('touchstart', onTouchStart);
        container.removeEventListener('touchmove', onTouchMove);
        container.removeEventListener('touchend', endPinch);
        container.removeEventListener('touchcancel', endPinch);
        container.removeEventListener('gesturestart', onGestureBlock);
        container.removeEventListener('gesturechange', onGestureBlock);
        container.removeEventListener('wheel', onWheel);
      };
    }, [clearStageTransform]);

    useEffect(() => {
      return () => {
        if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
        if (zoomAnimTimerRef.current !== null) window.clearTimeout(zoomAnimTimerRef.current);
        if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
      };
    }, []);

    const mountedPages = useMemo(() => {
      if (viewMode !== 'scroll' || numPages <= 0) return [];
      const start = Math.max(1, scrollRange.first - perfProfile.virtualOverscanPages);
      const end = Math.min(numPages, scrollRange.last + perfProfile.virtualOverscanPages);
      const list: number[] = [];
      for (let p = start; p <= end; p++) list.push(p);
      return list;
    }, [viewMode, numPages, scrollRange, perfProfile.virtualOverscanPages]);

    const stepPagedBy = (dir: 1 | -1) => {
      const cur = currentPageRef.current;
      if (isSpreadRef.current) {
        if (dir === 1) {
          const next = cur === 1 ? 2 : cur % 2 === 0 ? cur + 2 : cur + 1;
          return Math.min(numPagesRef.current, next);
        } else {
          if (cur <= 2) return 1;
          const left = cur % 2 === 0 ? cur : cur - 1;
          return Math.max(1, left - 2);
        }
      }
      return Math.max(1, Math.min(numPagesRef.current, cur + dir));
    };

    const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (markupCaptureRef.current) return;
      if (Date.now() < ignoreClicksUntilRef.current) return;
      const down = pointerDownRef.current;
      pointerDownRef.current = null;
      if (down) {
        const el = containerRef.current;
        const movedPointer = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8;
        const movedScroll =
          Math.abs((el?.scrollLeft ?? 0) - down.sl) > 4 ||
          Math.abs((el?.scrollTop ?? 0) - down.st) > 4;
        if (movedPointer || movedScroll) return;
      }

      if (onDismissPopovers()) return;
      const target = e.target as HTMLElement;
      if (target.closest('button, input, textarea, select, a, aside, header, footer, .reader-mark-overlay')) {
        return;
      }

      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev && now - prev.time < 275 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 36) {
        lastTapRef.current = null;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        animateZoomTo(zoomRef.current > 1.15 ? 1 : DOUBLE_TAP_ZOOM, e.clientX, e.clientY);
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

      const clickX = e.clientX;
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        if (viewModeRef.current !== 'scroll' && zoomRef.current <= 1.05) {
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect) {
            const relX = (clickX - rect.left) / rect.width;
            if (relX < 0.22 && currentPageRef.current > 1) {
              onPageChange(stepPagedBy(-1));
              return;
            }
            if (relX > 0.78 && currentPageRef.current < numPagesRef.current) {
              onPageChange(stepPagedBy(1));
              return;
            }
          }
        }
        onToggleChrome();
      }, 215);
    };

    const activeStageHeight =
      viewMode === 'scroll' ? layout.scrollStageHeight : singleStageHeight;

    return (
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-auto overscroll-contain relative"
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
        onPointerDown={(e) => {
          const el = containerRef.current;
          pointerDownRef.current = {
            x: e.clientX,
            y: e.clientY,
            sl: el?.scrollLeft ?? 0,
            st: el?.scrollTop ?? 0,
          };
        }}
        onClick={handleClick}
        onTouchStart={(e) => {
          if (
            isPinchingRef.current ||
            markupCaptureActive ||
            viewMode === 'scroll' ||
            e.touches.length !== 1 ||
            zoomRef.current > 1.05
          ) {
            singleSwipeStartRef.current = null;
            return;
          }
          singleSwipeStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
          };
        }}
        onTouchEnd={(e) => {
          if (
            isPinchingRef.current ||
            markupCaptureActive ||
            viewMode === 'scroll' ||
            !singleSwipeStartRef.current ||
            e.changedTouches.length !== 1 ||
            Date.now() < ignoreClicksUntilRef.current
          ) {
            singleSwipeStartRef.current = null;
            return;
          }
          const dx = e.changedTouches[0].clientX - singleSwipeStartRef.current.x;
          const dy = e.changedTouches[0].clientY - singleSwipeStartRef.current.y;
          singleSwipeStartRef.current = null;
          if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.45) {
            if (dx < 0 && currentPage < numPages) onPageChange(stepPagedBy(1));
            else if (dx > 0 && currentPage > 1) onPageChange(stepPagedBy(-1));
          }
        }}
      >
        {/* Scroll-bounds stabilizer prevents container scrollHeight collapse when zooming out mid-pinch */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0"
          style={{ width: `${stageWidth}px`, height: `${activeStageHeight}px` }}
        />
        <div
          ref={stageRef}
          className="relative"
          style={{
            width: `${stageWidth}px`,
            height: `${activeStageHeight}px`,
          }}
        >
          {viewMode === 'scroll' ? (
            mountedPages.map((p) => {
              const dist = Math.abs(p - currentPage);
              const renderWindow = zoom >= 2.5 ? 0 : perfProfile.renderWindowPages;
              const shouldRender =
                p >= scrollRange.first - renderWindow &&
                p <= scrollRange.last + renderWindow;
              const priority = dist === 0 ? 0 : dist * 2 + (p < currentPage ? 1 : 0);
              return (
                <PdfPageSlot
                  key={p}
                  queue={queue}
                  pageNum={p}
                  shouldRender={shouldRender}
                  priority={priority}
                  left={pageLeft}
                  top={layout.tops[p]}
                  width={pageWidth}
                  height={layout.heights[p]}
                  renderWidth={renderWidth}
                  rotation={getEffectiveRotation(p)}
                  theme={theme}
                  invertInDark={invertInDark}
                  lang={lang}
                  onMeasureAspect={handleMeasureAspect}
                  pageBookmark={bookmarksByPage[p] || null}
                  pageHighlights={highlightsByPage[p]}
                  editingTool={editingTool}
                  activeShape={activeShape}
                  shapeFilled={shapeFilled}
                  activeHex={activeHex}
                  activeOpacity={activeOpacity}
                  activeStrokeW={activeStrokeW}
                  smartShapeEnabled={smartShapeEnabled}
                  rulerOpen={rulerOpen}
                  paperStyle={paperStyle}
                  spotlightOpen={spotlightOpen}
                  pendingSignaturePaths={pendingSignaturePaths}
                  selectedMarkId={selectedMarkId}
                  onSelectMark={onSelectMark}
                  onBookmarkRibbonClick={onBookmarkRibbonClick}
                  onCreateAnnotation={onCreateAnnotation}
                  onDeleteMark={onDeleteMark}
                  onCommitEraseBatch={onCommitEraseBatch}
                  onMoveMark={onMoveMark}
                  onEyedropColor={onEyedropColor}
                />
              );
            })
          ) : (
            <>
              <PdfPageSlot
                key={spreadLeftPage}
                queue={queue}
                pageNum={spreadLeftPage}
                shouldRender
                priority={0}
                left={pageLeft}
                top={singlePageTop}
                width={pageWidth}
                height={singlePageHeight}
                renderWidth={renderWidth}
                rotation={getEffectiveRotation(spreadLeftPage)}
                theme={theme}
                invertInDark={invertInDark}
                lang={lang}
                onMeasureAspect={handleMeasureAspect}
                pageBookmark={bookmarksByPage[spreadLeftPage] || null}
                pageHighlights={highlightsByPage[spreadLeftPage]}
                editingTool={editingTool}
                activeShape={activeShape}
                shapeFilled={shapeFilled}
                activeHex={activeHex}
                activeOpacity={activeOpacity}
                activeStrokeW={activeStrokeW}
                smartShapeEnabled={smartShapeEnabled}
                rulerOpen={rulerOpen}
                paperStyle={paperStyle}
                spotlightOpen={spotlightOpen}
                pendingSignaturePaths={pendingSignaturePaths}
                selectedMarkId={selectedMarkId}
                onSelectMark={onSelectMark}
                onBookmarkRibbonClick={onBookmarkRibbonClick}
                onCreateAnnotation={onCreateAnnotation}
                onDeleteMark={onDeleteMark}
                onCommitEraseBatch={onCommitEraseBatch}
                onMoveMark={onMoveMark}
                onEyedropColor={onEyedropColor}
              />
              {spreadRightPage && (
                <PdfPageSlot
                  key={spreadRightPage}
                  queue={queue}
                  pageNum={spreadRightPage}
                  shouldRender
                  priority={1}
                  left={rightPageLeft}
                  top={singlePageTop}
                  width={pageWidth}
                  height={rightSpreadPageHeight}
                  renderWidth={renderWidth}
                  rotation={getEffectiveRotation(spreadRightPage)}
                  theme={theme}
                  invertInDark={invertInDark}
                  lang={lang}
                  onMeasureAspect={handleMeasureAspect}
                  pageBookmark={bookmarksByPage[spreadRightPage] || null}
                  pageHighlights={highlightsByPage[spreadRightPage]}
                  editingTool={editingTool}
                  activeShape={activeShape}
                  shapeFilled={shapeFilled}
                  activeHex={activeHex}
                  activeOpacity={activeOpacity}
                  activeStrokeW={activeStrokeW}
                  smartShapeEnabled={smartShapeEnabled}
                  rulerOpen={rulerOpen}
                  paperStyle={paperStyle}
                  spotlightOpen={spotlightOpen}
                  pendingSignaturePaths={pendingSignaturePaths}
                  selectedMarkId={selectedMarkId}
                  onSelectMark={onSelectMark}
                  onBookmarkRibbonClick={onBookmarkRibbonClick}
                  onCreateAnnotation={onCreateAnnotation}
                  onDeleteMark={onDeleteMark}
                  onCommitEraseBatch={onCommitEraseBatch}
                  onMoveMark={onMoveMark}
                  onEyedropColor={onEyedropColor}
                />
              )}
            </>
          )}
        </div>
      </div>
    );
  }
);

ReaderViewport.displayName = 'ReaderViewport';
