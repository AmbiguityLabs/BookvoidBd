/**
 * Virtualized, double-buffered PDF page slot.
 *
 * - Positioned absolutely inside the virtual stage (zero flex-centering clip traps).
 * - Renders via PdfRenderQueue onto an isolated offscreen canvas and atomically swaps
 *   in 1 frame onto the visible <canvas>.
 * - Once painted, NEVER blanks or flashes a spinner during zoom or resize; the existing
 *   crisp bitmap scales smoothly via CSS until the new native-DPR bitmap is ready.
 */

import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { PdfRenderQueue } from './PdfRenderQueue';
import {
  READER_THEMES,
  buildPageFilter,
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
  brightness: number;
  lang: 'bn' | 'en';
  onMeasureAspect: (pageNum: number, ratio: number) => void;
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
    brightness,
    lang,
    onMeasureAspect,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const paintedKeyRef = useRef<string>('');
    const hasPaintedRef = useRef<boolean>(false);
    const [hasPainted, setHasPainted] = useState<boolean>(false);
    const [hasError, setHasError] = useState<boolean>(false);
    const [retryToken, setRetryToken] = useState<number>(0);

    const safeRenderW = Math.max(64, Math.floor(renderWidth));
    const palette = READER_THEMES[theme];
    const filterCss = buildPageFilter(theme, invertInDark, brightness);

    useEffect(() => {
      const canvas = canvasRef.current;

      // Release GPU backing buffer when scrolled outside the active render window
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

      // Skip redundant rasterization if this exact width & rotation are already painted
      const targetKey = `${safeRenderW}:${rotation}`;
      if (hasPaintedRef.current && retryToken === 0) {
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
          const targetCanvas = canvasRef.current;
          if (!targetCanvas) return;
          const ctx = targetCanvas.getContext('2d', { alpha: false });
          if (!ctx) return;

          // Atomic 1-frame buffer swap onto the live visible canvas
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
          // Keep existing painted frame if a zoomed re-render fails transiently
          if (!hasPaintedRef.current) {
            setHasError(true);
          }
        },
      });

      return cancel;
      // Intentionally omit `priority` from deps so scrolling past doesn't cancel in-flight renders
      // (ReaderViewport calls queue.reprioritize(currentPage) instead).
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [queue, pageNum, shouldRender, safeRenderW, rotation, retryToken, onMeasureAspect]);

    // Release GPU canvas memory cleanly on unmount (virtual window exit)
    useEffect(() => {
      return () => {
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      };
    }, []);

    return (
      <div
        data-page-number={pageNum}
        className={`absolute overflow-hidden rounded-[2px] border select-none ${palette.pageBg} ${
          palette.isDark
            ? 'shadow-[0_10px_28px_-10px_rgba(0,0,0,0.75)]'
            : 'shadow-[0_6px_20px_-8px_rgba(24,24,27,0.18),0_1px_3px_rgba(24,24,27,0.06)]'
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
                  {lang === 'bn' ? `পৃষ্ঠা ${pageNum} আবার চেষ্টা` : `Retry page ${pageNum}`}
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
