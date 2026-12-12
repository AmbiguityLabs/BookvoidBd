/**
 * Top Scrollable Page Menu Bar for the PDF Reader.
 *
 * Replaces the old fixed bottom page footer with a sleek, scrollable top menu:
 *  - Optional playlist part stepper when reading a booklist/series
 *  - Prev/Next page buttons + interactive range scrubber with bookmark/highlight ticks
 *  - Virtualized horizontally scrollable page strip (handles 1 to 5,000+ pages at 60fps)
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PageMark, PageMarkColor, ReaderPlaylistContext } from '../../types';
import { PAGE_MARK_COLOR_TOKENS, type ThemePalette } from './types';

interface TopScrollablePageBarProps {
  numPages: number;
  currentPage: number;
  displayPage: number;
  bookmarksByPage: Record<number, PageMark>;
  highlightsByPage: Record<number, PageMark[]>;
  scrubberTickPages: Array<{ page: number; color: PageMarkColor }>;
  playlist: ReaderPlaylistContext | null;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  sliderStyle: React.CSSProperties;
  formatNumber: (n: number) => string;
  onStepPage: (dir: 1 | -1) => void;
  onGoToPage: (page: number, smooth?: boolean) => void;
  onScrubChange: (page: number) => void;
  onScrubCommit: () => void;
  onOpenContents: () => void;
  onOpenPlaylist: () => void;
  onSwitchPlaylistBook?: (nextIndex: number) => void;
  jumpToPageTitle: string;
  prevPartLabel: string;
  nextPartLabel: string;
  partOfProgress: (curr: string, total: string) => string;
}

const CHIP_W = 42;
const CHIP_GAP = 6;
const CHIP_STRIDE = CHIP_W + CHIP_GAP;

export const TopScrollablePageBar: React.FC<TopScrollablePageBarProps> = ({
  numPages,
  currentPage,
  displayPage,
  bookmarksByPage,
  highlightsByPage,
  scrubberTickPages,
  playlist,
  lang,
  palette,
  sliderStyle,
  formatNumber,
  onStepPage,
  onGoToPage,
  onScrubChange,
  onScrubCommit,
  onOpenContents,
  onOpenPlaylist,
  onSwitchPlaylistBook,
  jumpToPageTitle,
  prevPartLabel,
  nextPartLabel,
  partOfProgress,
}) => {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [stripScrollLeft, setStripScrollLeft] = useState(0);
  const [stripClientW, setStripClientW] = useState(360);
  const userScrollingTimerRef = useRef<number | null>(null);
  const isUserScrollingRef = useRef(false);
  const didInitialCenterRef = useRef(false);

  const totalTrackWidth = Math.max(0, numPages * CHIP_STRIDE - CHIP_GAP);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setStripClientW(el.clientWidth);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (userScrollingTimerRef.current !== null) {
        window.clearTimeout(userScrollingTimerRef.current);
      }
    };
  }, []);

  // Auto-center active page chip when currentPage/displayPage changes unless user is actively swiping the strip
  useEffect(() => {
    const el = stripRef.current;
    if (!el || numPages <= 1 || isUserScrollingRef.current) return;
    const chipCenter = (displayPage - 1) * CHIP_STRIDE + CHIP_W * 0.5;
    const targetLeft = Math.max(
      0,
      Math.min(Math.max(0, totalTrackWidth - el.clientWidth), chipCenter - el.clientWidth * 0.5)
    );
    const behavior = didInitialCenterRef.current ? 'smooth' : 'auto';
    didInitialCenterRef.current = true;
    if (Math.abs(el.scrollLeft - targetLeft) > CHIP_W * 0.5) {
      el.scrollTo({ left: targetLeft, behavior });
    }
  }, [displayPage, numPages, totalTrackWidth]);

  const visiblePages = useMemo(() => {
    if (numPages <= 0) return [];
    const overscan = 6;
    const first = Math.max(1, Math.floor(stripScrollLeft / CHIP_STRIDE) + 1 - overscan);
    const last = Math.min(
      numPages,
      Math.ceil((stripScrollLeft + stripClientW) / CHIP_STRIDE) + overscan
    );
    const pages: number[] = [];
    for (let p = first; p <= last; p++) pages.push(p);
    return pages;
  }, [numPages, stripScrollLeft, stripClientW]);

  const railBg = palette.isDark ? 'bg-white/[0.08]' : 'bg-black/[0.05]';
  const chipInactive = palette.isDark
    ? 'bg-white/[0.06] text-[#cfd6e0] border-white/10 hover:bg-white/[0.12]'
    : 'bg-black/[0.04] text-[#45413a] border-black/10 hover:bg-black/[0.08]';

  return (
    <div
      style={{ touchAction: 'manipulation' }}
      className={`pointer-events-auto w-full border-b ${palette.barBg} ${palette.border}`}
    >
      {/* Optional Playlist Stepper Row */}
      {playlist && playlist.items.length > 1 && onSwitchPlaylistBook && (
        <div className={`border-b px-2 sm:px-5 h-8 flex items-center justify-between gap-2 text-xs ${palette.border}`}>
          <div className="w-full max-w-3xl mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={playlist.currentIndex <= 0}
              onClick={() => onSwitchPlaylistBook(playlist.currentIndex - 1)}
              className={`px-2 py-0.5 rounded-md font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{prevPartLabel}</span>
            </button>

            <button
              type="button"
              onClick={onOpenPlaylist}
              className={`min-w-0 truncate font-medium px-2 py-0.5 rounded-md cursor-pointer transition-colors ${palette.hoverBg}`}
            >
              <span className="font-mono tabular-nums text-[var(--brand)] font-semibold">
                {partOfProgress(
                  formatNumber(playlist.currentIndex + 1),
                  formatNumber(playlist.items.length)
                )}
              </span>
            </button>

            <button
              type="button"
              disabled={playlist.currentIndex >= playlist.items.length - 1}
              onClick={() => onSwitchPlaylistBook(playlist.currentIndex + 1)}
              className={`px-2 py-0.5 rounded-md font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
            >
              <span>{nextPartLabel}</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Scrubber & Page Counter Row */}
      <div className="px-2 sm:px-5 pt-0.5">
        <div className="w-full max-w-3xl mx-auto h-9 flex items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onStepPage(-1)}
            aria-label={lang === 'bn' ? 'আগের পৃষ্ঠা' : 'Previous page'}
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="relative flex-1 min-w-0 flex items-center">
            {numPages > 1 && scrubberTickPages.length > 0 && (
              <div className="absolute inset-x-1.5 top-1 h-1.5 pointer-events-none" aria-hidden="true">
                {scrubberTickPages.map((tick) => {
                  const pct = Math.max(0, Math.min(100, ((tick.page - 1) / (numPages - 1)) * 100));
                  const tok = PAGE_MARK_COLOR_TOKENS[tick.color] || PAGE_MARK_COLOR_TOKENS.amber;
                  return (
                    <span
                      key={tick.page}
                      style={{ left: `${pct}%` }}
                      className={`absolute top-0 w-1 h-1.5 -translate-x-1/2 rounded-full ${tok.tickClass}`}
                    />
                  );
                })}
              </div>
            )}

            <input
              type="range"
              min={1}
              max={Math.max(1, numPages)}
              value={displayPage}
              style={sliderStyle}
              onChange={(e) => onScrubChange(Number(e.target.value))}
              onPointerUp={onScrubCommit}
              onTouchEnd={onScrubCommit}
              onKeyUp={onScrubCommit}
              aria-label={lang === 'bn' ? 'পৃষ্ঠা স্লাইডার' : 'Page scrubber'}
              className="reader-slider w-full"
            />
          </div>

          <button
            type="button"
            onClick={onOpenContents}
            className={`px-2 h-7 rounded-lg font-mono tabular-nums text-xs font-medium shrink-0 cursor-pointer transition-colors ${railBg}`}
            title={jumpToPageTitle}
          >
            {formatNumber(displayPage)}
            <span className={palette.muted}> / {formatNumber(numPages)}</span>
          </button>

          <button
            type="button"
            disabled={currentPage >= numPages}
            onClick={() => onStepPage(1)}
            aria-label={lang === 'bn' ? 'পরের পৃষ্ঠা' : 'Next page'}
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Horizontally Scrollable Virtualized Page Menu Strip */}
      <div className="px-2 sm:px-5 pb-1.5">
        <div
          ref={stripRef}
          onScroll={(e) => {
            setStripScrollLeft(e.currentTarget.scrollLeft);
            isUserScrollingRef.current = true;
            if (userScrollingTimerRef.current !== null) {
              window.clearTimeout(userScrollingTimerRef.current);
            }
            userScrollingTimerRef.current = window.setTimeout(() => {
              isUserScrollingRef.current = false;
            }, 600);
          }}
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x' }}
          className="w-full max-w-3xl mx-auto h-8 overflow-x-auto no-scrollbar overscroll-x-contain flex items-center"
          aria-label={lang === 'bn' ? 'পৃষ্ঠা তালিকা' : 'Scrollable page selector'}
        >
          {totalTrackWidth < stripClientW ? (
            <div className="w-full flex items-center justify-center gap-1.5">
              {visiblePages.map((p) => {
                const isActive = p === displayPage;
                const bm = bookmarksByPage[p];
                const hl = highlightsByPage[p]?.[0];
                const dotColor = bm?.color || hl?.color;
                const dotClass = dotColor
                  ? (PAGE_MARK_COLOR_TOKENS[dotColor] || PAGE_MARK_COLOR_TOKENS.amber).tickClass
                  : null;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onGoToPage(p, false)}
                    aria-current={isActive ? 'page' : undefined}
                    style={{ width: `${CHIP_W}px` }}
                    className={`relative h-[26px] rounded-lg border text-[11px] font-mono tabular-nums shrink-0 flex items-center justify-center cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[var(--brand)] text-[var(--brand-ink)] border-[var(--brand)] font-bold shadow-xs'
                        : chipInactive
                    }`}
                  >
                    {formatNumber(p)}
                    {dotClass && (
                      <span
                        className={`absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full ${
                          isActive ? 'bg-white' : dotClass
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              className="relative h-[26px] shrink-0"
              style={{ width: `${totalTrackWidth}px` }}
            >
              {visiblePages.map((p) => {
                const isActive = p === displayPage;
                const bm = bookmarksByPage[p];
                const hl = highlightsByPage[p]?.[0];
                const dotColor = bm?.color || hl?.color;
                const dotClass = dotColor
                  ? (PAGE_MARK_COLOR_TOKENS[dotColor] || PAGE_MARK_COLOR_TOKENS.amber).tickClass
                  : null;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onGoToPage(p, false)}
                    aria-current={isActive ? 'page' : undefined}
                    style={{
                      left: `${(p - 1) * CHIP_STRIDE}px`,
                      width: `${CHIP_W}px`,
                    }}
                    className={`absolute top-0 h-[26px] rounded-lg border text-[11px] font-mono tabular-nums flex items-center justify-center cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[var(--brand)] text-[var(--brand-ink)] border-[var(--brand)] font-bold shadow-xs'
                        : chipInactive
                    }`}
                  >
                    {formatNumber(p)}
                    {dotClass && (
                      <span
                        className={`absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full ${
                          isActive ? 'bg-white' : dotClass
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
