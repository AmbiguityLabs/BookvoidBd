/**
 * Virtualized, double-buffered PDF page slot + decoupled annotation overlay slots.
 *
 * Fixes applied:
 *  - Tracks active effect lifetime + retryToken cleanly so retries & zoom transitions never race.
 *  - Existing highlights (z-25) remain directly clickable even when highlight brush is armed.
 *  - Multi-touch pinch gesture cancels draft highlight strokes cleanly instead of fighting pinch-zoom.
 *  - Releases GPU backing buffers cleanly on virtual window exit & unmount.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, RotateCcw, StickyNote } from 'lucide-react';
import type { NormalizedRect, PageMark, PageMarkColor } from '../../types';
import type { PdfRenderQueue } from './PdfRenderQueue';
import {
  PAGE_MARK_COLOR_TOKENS,
  READER_THEMES,
  buildPageFilter,
  fromBaseRect,
  toBaseRect,
  type PageRotation,
  type ReaderTheme,
} from './types';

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
  highlightBrushActive?: boolean;
  activeHighlightColor?: PageMarkColor;
  selectedMarkId?: string | null;
  onSelectMark?: (mark: PageMark) => void;
  onBookmarkRibbonClick?: (pageNum: number) => void;
  onCreateHighlight?: (pageNum: number, rect: NormalizedRect) => void;
}

const EMPTY_HIGHLIGHTS: PageMark[] = [];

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
    highlightBrushActive = false,
    activeHighlightColor = 'amber',
    selectedMarkId = null,
    onSelectMark,
    onBookmarkRibbonClick,
    onCreateHighlight,
  }) => {
    const slotRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const paintedKeyRef = useRef<string>('');
    const hasPaintedRef = useRef<boolean>(false);
    const lastRetryTokenRef = useRef<number>(0);

    const [hasPainted, setHasPainted] = useState<boolean>(false);
    const [hasError, setHasError] = useState<boolean>(false);
    const [retryToken, setRetryToken] = useState<number>(0);

    // Highlight brush stroke state (multi-touch cancels drawing so pinch-zoom always works)
    const activePointersRef = useRef<Set<number>>(new Set());
    const dragOriginRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
    const [draftRect, setDraftRect] = useState<NormalizedRect | null>(null);

    const safeRenderW = Math.max(64, Math.floor(renderWidth));
    const palette = READER_THEMES[theme];
    const filterCss = buildPageFilter(theme, invertInDark);

    useEffect(() => {
      if (!highlightBrushActive) {
        activePointersRef.current.clear();
        dragOriginRef.current = null;
        setDraftRect(null);
      }
    }, [highlightBrushActive]);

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

      const isManualRetry = retryToken !== lastRetryTokenRef.current;
      lastRetryTokenRef.current = retryToken;

      const targetKey = `${safeRenderW}:${rotation}`;
      if (hasPaintedRef.current && !isManualRetry) {
        const [prevWStr, prevRotStr] = paintedKeyRef.current.split(':');
        const prevW = Number(prevWStr);
        const prevRot = Number(prevRotStr);
        if (prevRot === rotation && Math.abs(prevW - safeRenderW) <= 2) {
          return;
        }
      }

      setHasError(false);

      const cancel = queue.enqueue({
        pageNum,
        renderWidth: safeRenderW,
        rotation,
        priority,
        onComplete: (result) => {
          if (!effectActive) return;
          const targetCanvas = canvasRef.current;
          if (!targetCanvas) return;
          const ctx = targetCanvas.getContext('2d', { alpha: false });
          if (!ctx) return;

          targetCanvas.width = result.pixelWidth;
          targetCanvas.height = result.pixelHeight;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(result.bitmapCanvas, 0, 0);

          paintedKeyRef.current = targetKey;
          hasPaintedRef.current = true;
          setHasPainted(true);
          setHasError(false);
          onMeasureAspect(pageNum, result.aspectRatio);
        },
        onError: () => {
          if (!effectActive) return;
          if (!hasPaintedRef.current) {
            setHasError(true);
          }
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
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      };
    }, []);

    const computeNormalizedPoint = (clientX: number, clientY: number) => {
      const el = slotRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      return { x, y };
    };

    const highlightOverlayRef = useRef<HTMLDivElement | null>(null);

    const cancelActiveStroke = () => {
      const cur = dragOriginRef.current;
      dragOriginRef.current = null;
      setDraftRect(null);
      if (cur && highlightOverlayRef.current) {
        try {
          highlightOverlayRef.current.releasePointerCapture(cur.pointerId);
        } catch {}
      }
    };

    const handleHighlightPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!highlightBrushActive || !onCreateHighlight) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      activePointersRef.current.add(e.pointerId);
      // Multi-finger gesture -> yield immediately to viewport pinch-zoom
      if (!e.isPrimary || activePointersRef.current.size > 1) {
        cancelActiveStroke();
        return;
      }

      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      const pt = computeNormalizedPoint(e.clientX, e.clientY);
      dragOriginRef.current = { pointerId: e.pointerId, x: pt.x, y: pt.y };
      setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
    };

    const handleHighlightPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointersRef.current.size > 1) {
        cancelActiveStroke();
        return;
      }
      const origin = dragOriginRef.current;
      if (!highlightBrushActive || !origin || origin.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const pt = computeNormalizedPoint(e.clientX, e.clientY);
      setDraftRect({
        x: Math.min(origin.x, pt.x),
        y: Math.min(origin.y, pt.y),
        w: Math.abs(pt.x - origin.x),
        h: Math.abs(pt.y - origin.y),
      });
    };

    const finishHighlightDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
      activePointersRef.current.delete(e.pointerId);
      const origin = dragOriginRef.current;
      if (!origin || origin.pointerId !== e.pointerId) return;
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      dragOriginRef.current = null;

      if (!cancelled && highlightBrushActive && onCreateHighlight) {
        const pt = computeNormalizedPoint(e.clientX, e.clientY);
        const viewRect: NormalizedRect = {
          x: Math.min(origin.x, pt.x),
          y: Math.min(origin.y, pt.y),
          w: Math.abs(pt.x - origin.x),
          h: Math.abs(pt.y - origin.y),
        };
        if (viewRect.w >= 0.015 && viewRect.h >= 0.012) {
          onCreateHighlight(pageNum, toBaseRect(viewRect, rotation));
        }
      }
      setDraftRect(null);
    };

    const activeToken = PAGE_MARK_COLOR_TOKENS[activeHighlightColor];
    const bookmarkToken = pageBookmark ? PAGE_MARK_COLOR_TOKENS[pageBookmark.color] : null;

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

        {/* Highlight Draw Capture Surface (sits BELOW saved mark buttons so existing highlights remain clickable) */}
        {highlightBrushActive && (
          <div
            ref={highlightOverlayRef}
            onPointerDown={handleHighlightPointerDown}
            onPointerMove={handleHighlightPointerMove}
            onPointerUp={(e) => finishHighlightDrag(e, false)}
            onPointerCancel={(e) => finishHighlightDrag(e, true)}
            onTouchStart={(e) => {
              if (e.touches.length >= 2) {
                cancelActiveStroke();
              }
            }}
            className="reader-mark-overlay absolute inset-0 z-15 cursor-crosshair"
            style={{ touchAction: 'pinch-zoom' }}
            aria-label={lang === 'bn' ? 'হাইলাইট আঁকুন' : 'Drag to highlight'}
          >
            {draftRect && draftRect.w > 0 && draftRect.h > 0 && (
              <div
                className={`absolute rounded-[2px] border border-dashed ${activeToken.ringClass}`}
                style={{
                  left: `${draftRect.x * 100}%`,
                  top: `${draftRect.y * 100}%`,
                  width: `${draftRect.w * 100}%`,
                  height: `${draftRect.h * 100}%`,
                  backgroundColor: palette.isDark ? activeToken.fillDark : activeToken.fillLight,
                }}
              />
            )}
          </div>
        )}

        {/* Saved Area Highlights Layer (z-25 so existing highlights stay clickable in all modes) */}
        {pageHighlights.length > 0 && (
          <div className="absolute inset-0 pointer-events-none z-25">
            {pageHighlights.map((mark) => {
              if (!mark.rect) return null;
              const viewRect = fromBaseRect(mark.rect, rotation);
              const token = PAGE_MARK_COLOR_TOKENS[mark.color] || PAGE_MARK_COLOR_TOKENS.amber;
              const isSelected = selectedMarkId === mark.id;
              return (
                <button
                  key={mark.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectMark?.(mark);
                  }}
                  aria-label={
                    mark.note
                      ? `${lang === 'bn' ? 'হাইলাইট নোট' : 'Highlight note'}: ${mark.note}`
                      : lang === 'bn'
                        ? 'হাইলাইট'
                        : 'Highlight'
                  }
                  title={mark.note || undefined}
                  className={`reader-mark-overlay pointer-events-auto absolute rounded-[2px] cursor-pointer transition-shadow ${
                    isSelected ? `ring-2 ${token.ringClass}` : 'hover:ring-1 hover:ring-black/25'
                  }`}
                  style={{
                    left: `${viewRect.x * 100}%`,
                    top: `${viewRect.y * 100}%`,
                    width: `${viewRect.w * 100}%`,
                    height: `${viewRect.h * 100}%`,
                    backgroundColor: palette.isDark ? token.fillDark : token.fillLight,
                    mixBlendMode: palette.isDark ? 'normal' : 'multiply',
                  }}
                >
                  {mark.note && (
                    <span
                      className={`absolute -top-2 -right-2 w-4 h-4 rounded-full ${token.tickClass} text-white shadow-xs flex items-center justify-center`}
                    >
                      <StickyNote className="w-2.5 h-2.5" aria-hidden="true" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Per-Page Dog-Ear Bookmark Ribbon */}
        {pageBookmark && bookmarkToken && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onBookmarkRibbonClick?.(pageNum);
            }}
            aria-label={
              lang === 'bn' ? `পৃষ্ঠা ${pageNum} দাগানো` : `Page ${pageNum} marked`
            }
            title={pageBookmark.note || (lang === 'bn' ? 'দাগানো পৃষ্ঠা' : 'Marked page')}
            className={`reader-mark-overlay absolute top-0 right-3 z-25 px-1.5 pt-1.5 pb-2 rounded-b-md border-x border-b shadow-sm flex flex-col items-center gap-0.5 cursor-pointer transition-transform hover:translate-y-0.5 ${bookmarkToken.ribbonClass}`}
          >
            <Bookmark className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            {pageBookmark.note && (
              <StickyNote className="w-2.5 h-2.5 opacity-90" aria-hidden="true" />
            )}
          </button>
        )}

        {!hasPainted && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs">
            {hasError ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRetryToken((n) => n + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn' ? `পৃষ্ঠা ${pageNum}` : `Retry ${pageNum}`}
                </span>
              </button>
            ) : shouldRender ? (
              <div className="flex flex-col items-center gap-2 opacity-60">
                <div className="w-5 h-5 rounded-full border-2 border-[var(--brand)] border-t-transparent animate-spin" />
                <span className={`tabular-nums text-[11px] font-mono ${palette.muted}`}>
                  {pageNum}
                </span>
              </div>
            ) : (
              <span className={`tabular-nums text-xs font-mono opacity-35 ${palette.muted}`}>
                {pageNum}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

PdfPageSlot.displayName = 'PdfPageSlot';
