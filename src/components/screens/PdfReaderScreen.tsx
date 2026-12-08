/**
 * e-bookBd — Archival PDF Reading Room (PDFGate v4.9.1 Optimized)
 *
 * Distraction-free reading interface paired with hardened strict-range streaming:
 *  - Clean auto-hiding top bar & floating bottom scrubber dock
 *  - Persistent 2px hairline reading progress bar
 *  - 4 curated reading surfaces (Paper, Sepia, Slate, Night) + brightness dimmer
 *  - Fit Width / Fit Page + smooth zoom + Vertical Scroll & Single Page modes
 *  - Slide-over Contents (real PDF outline via pdfDoc.getOutline) & quick jump drawer
 *  - Live Supabase bookmark toggle directly inside the reader
 *  - Lazy <canvas> pool (currentPage ± 2 rendered; distant canvases freed immediately)
 *  - Deferred scrubber commit (dragging across a 500 MB PDF never spams Range requests)
 *  - Non-destructive recovery banner on offline / 401 / 403 / 429 without losing page
 */

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  List,
  Bookmark,
  X,
  RefreshCw,
  RotateCcw,
  Sun,
  ScrollText,
  FileText,
  WifiOff,
  Check,
  Download,
  Lock,
  LogIn,
  KeyRound,
  BookOpen,
  Zap,
  HardDrive,
  AlertTriangle,
} from 'lucide-react';
import type { Book } from '../../types';
import {
  ReadTicketManager,
  CachedStrictRangeTransport,
  syncReadingProgress,
  readLocalPageHint,
  writeLocalPageHint,
  readUrlPageHint,
  writeUrlPageHint,
  classifyReaderError,
  type ReaderConnectionState,
  type ReaderFatalError,
} from '../../api/readerTransport';
import { isBookmarked, setBookmark } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import {
  PDF_CACHE_CHUNK_SIZE,
  makePdfCacheKey,
  getBookCacheMeta,
} from '../../utils/pdfCache';
import { Button } from '../ui/Button';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import { AnimatedIcon } from '../ui/AnimatedIcon';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const RENDER_WINDOW = 2; // Keep currentPage ± 2 rendered; release all others
const PROGRESS_DEBOUNCE_MS = 5000; // 5s debounce for POST /book/event

type ReaderTheme = 'paper' | 'sepia' | 'slate' | 'night';
type ViewMode = 'scroll' | 'single';
type FitMode = 'width' | 'page';

interface OutlineItem {
  title: string;
  pageNumber: number | null;
  level: number;
}

interface PdfReaderScreenProps {
  book: Book;
  onClose: () => void;
  onRequestDownload?: () => void;
}

const THEME_STYLES: Record<
  ReaderTheme,
  {
    canvasBg: string;
    barBg: string;
    panelBg: string;
    hoverBg: string;
    border: string;
    muted: string;
    pageBg: string;
    swatch: string;
    swatchRing: string;
    labelBn: string;
    labelEn: string;
    isDark: boolean;
  }
> = {
  paper: {
    canvasBg: 'bg-[#ECEAE3] text-[#18181B]',
    barBg: 'bg-[#FAF9F5]/92 text-[#18181B]',
    panelBg: 'bg-[#FFFFFF] text-[#18181B]',
    hoverBg: 'hover:bg-[#18181B]/6',
    border: 'border-[#DFDCD2]',
    muted: 'text-[#62646A]',
    pageBg: 'bg-white border-[#DEDBD1]',
    swatch: 'bg-[#F8F7F2]',
    swatchRing: 'border-[#C9C5B8]',
    labelBn: 'কাগজ',
    labelEn: 'Paper',
    isDark: false,
  },
  sepia: {
    canvasBg: 'bg-[#E5D9BF] text-[#2C2214]',
    barBg: 'bg-[#F3E9D2]/94 text-[#2C2214]',
    panelBg: 'bg-[#F7EFE0] text-[#2C2214]',
    hoverBg: 'hover:bg-[#2C2214]/7',
    border: 'border-[#D3C19B]',
    muted: 'text-[#6A573B]',
    pageBg: 'bg-[#F6EEDB] border-[#D5C39E]',
    swatch: 'bg-[#EFE2C6]',
    swatchRing: 'border-[#C4AF84]',
    labelBn: 'সেপিয়া',
    labelEn: 'Sepia',
    isDark: false,
  },
  slate: {
    canvasBg: 'bg-[#1A1D22] text-[#E3E6EC]',
    barBg: 'bg-[#21252C]/94 text-[#E3E6EC]',
    panelBg: 'bg-[#252A32] text-[#E3E6EC]',
    hoverBg: 'hover:bg-white/8',
    border: 'border-[#313742]',
    muted: 'text-[#9BA2AE]',
    pageBg: 'bg-[#232730] border-[#313742]',
    swatch: 'bg-[#2A2F38]',
    swatchRing: 'border-[#454D5B]',
    labelBn: 'সন্ধ্যে',
    labelEn: 'Slate',
    isDark: true,
  },
  night: {
    canvasBg: 'bg-[#090B0E] text-[#E6E8EC]',
    barBg: 'bg-[#111419]/94 text-[#E6E8EC]',
    panelBg: 'bg-[#151920] text-[#E6E8EC]',
    hoverBg: 'hover:bg-white/8',
    border: 'border-[#232832]',
    muted: 'text-[#8F96A3]',
    pageBg: 'bg-[#12151B] border-[#212630]',
    swatch: 'bg-[#0C0E12]',
    swatchRing: 'border-[#2F3643]',
    labelBn: 'রাত',
    labelEn: 'Night',
    isDark: true,
  },
};

function readSavedTheme(): ReaderTheme {
  try {
    const raw = localStorage.getItem('ebookbd_reader_theme');
    if (raw === 'paper' || raw === 'sepia' || raw === 'slate' || raw === 'night') return raw;
    if (raw === 'light') return 'paper';
    if (raw === 'dark') return 'night';
  } catch {}
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
    ? 'night'
    : 'paper';
}

interface LazyPdfPageProps {
  pdfDoc: PDFDocumentProxy;
  pageNum: number;
  shouldRender: boolean;
  displayWidth: number;
  renderWidth: number;
  isZoomed: boolean;
  defaultAspectRatio: number;
  theme: ReaderTheme;
  invertInDark: boolean;
  brightness: number;
  lang: 'bn' | 'en';
  onRegisterRef: (pageNum: number, el: HTMLDivElement | null) => void;
}

// Safe per-page backing-store ceiling so up to 300% zoom stays crisp on 3x Android/iOS screens
// without exceeding mobile GPU canvas texture limits (~16.7M px / 4096px side)
const MAX_CANVAS_PIXELS = 12_000_000;
const MAX_CANVAS_SIDE = 3600;
const MIN_ZOOM = 0.75;
const MAX_ZOOM = 3.0;

const LazyPdfPage: React.FC<LazyPdfPageProps> = React.memo(
  ({
    pdfDoc,
    pageNum,
    shouldRender,
    displayWidth,
    renderWidth,
    isZoomed,
    defaultAspectRatio,
    theme,
    invertInDark,
    brightness,
    lang,
    onRegisterRef,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
    const lastRenderedWidthRef = useRef<number>(0);
    const hasPaintedRef = useRef<boolean>(false);
    const [aspectRatio, setAspectRatio] = useState<number>(defaultAspectRatio);
    const [hasPainted, setHasPainted] = useState<boolean>(false);
    const [status, setStatus] = useState<'idle' | 'rendering' | 'done' | 'error'>('idle');
    const [retryCount, setRetryCount] = useState(0);

    const cssWidth = Math.max(1, Math.floor(displayWidth));
    const targetRenderW = Math.max(1, Math.floor(renderWidth));
    const estHeight = Math.max(160, Math.floor(cssWidth * aspectRatio));
    const palette = THEME_STYLES[theme];

    useEffect(() => {
      const canvas = canvasRef.current;

      // Immediately release GPU/RAM for pages outside currentPage ± 2
      if (!shouldRender) {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }
        if (canvas && (canvas.width !== 0 || canvas.height !== 0)) {
          canvas.width = 0;
          canvas.height = 0;
        }
        lastRenderedWidthRef.current = 0;
        hasPaintedRef.current = false;
        setHasPainted(false);
        setStatus('idle');
        return;
      }

      if (!canvas) return;

      // Skip redundant re-rasterization if resolution barely changed (<= 2px)
      if (
        hasPaintedRef.current &&
        retryCount === 0 &&
        Math.abs(lastRenderedWidthRef.current - targetRenderW) <= 2
      ) {
        return;
      }

      let cancelled = false;
      let offscreen: HTMLCanvasElement | null = null;

      // Keep the previously painted page visible while re-rendering a zoomed resolution
      if (!hasPaintedRef.current) {
        setStatus('rendering');
      }

      (async () => {
        try {
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const ratio =
            baseViewport.width > 0 && baseViewport.height > 0
              ? baseViewport.height / baseViewport.width
              : defaultAspectRatio;
          setAspectRatio((prev) => (Math.abs(prev - ratio) > 0.002 ? ratio : prev));

          const cssScale = targetRenderW / baseViewport.width;
          const viewport = page.getViewport({ scale: cssScale });

          // Render at true native DPR (up to 3x for sharp Bengali text on modern phones)
          // while capping total backing pixels/side safely below mobile GPU ceilings
          const rawDpr = Math.min(window.devicePixelRatio || 1, 3);
          const baseArea = Math.max(1, viewport.width * viewport.height);
          const dprByArea = Math.sqrt(MAX_CANVAS_PIXELS / baseArea);
          const dprBySide = MAX_CANVAS_SIDE / Math.max(1, viewport.width, viewport.height);
          const dpr = Math.max(0.75, Math.min(rawDpr, dprByArea, dprBySide));

          const pixelW = Math.max(1, Math.floor(viewport.width * dpr));
          const pixelH = Math.max(1, Math.floor(viewport.height * dpr));

          // Render onto an isolated offscreen canvas so rapid zoom never triggers PDF.js's
          // "Cannot use the same canvas during multiple render() operations" race condition
          // and never blanks the visible page mid-zoom.
          offscreen = document.createElement('canvas');
          offscreen.width = pixelW;
          offscreen.height = pixelH;
          const offCtx = offscreen.getContext('2d', { alpha: false });
          if (!offCtx || cancelled) return;

          if (renderTaskRef.current) {
            try {
              renderTaskRef.current.cancel();
            } catch {}
          }

          const task = page.render({
            canvasContext: offCtx,
            viewport,
            transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
            canvas: offscreen,
          });
          renderTaskRef.current = task;

          await task.promise;
          if (cancelled) return;

          const visible = canvasRef.current;
          if (!visible) return;
          const visCtx = visible.getContext('2d', { alpha: false });
          if (!visCtx) return;

          // Atomic 1-frame swap onto the live canvas
          visible.width = pixelW;
          visible.height = pixelH;
          visCtx.imageSmoothingEnabled = true;
          visCtx.imageSmoothingQuality = 'high';
          visCtx.drawImage(offscreen, 0, 0);

          lastRenderedWidthRef.current = targetRenderW;
          hasPaintedRef.current = true;
          setHasPainted(true);
          setStatus('done');
        } catch (err: any) {
          if (cancelled || err?.name === 'RenderingCancelledException') return;
          // If we already have a good painted frame, keep showing it instead of breaking the page
          if (!hasPaintedRef.current) {
            setStatus('error');
          }
        } finally {
          if (offscreen) {
            offscreen.width = 0;
            offscreen.height = 0;
            offscreen = null;
          }
        }
      })();

      return () => {
        cancelled = true;
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pdfDoc, pageNum, shouldRender, targetRenderW, defaultAspectRatio, retryCount]);

    const filterParts: string[] = [];
    if (palette.isDark && invertInDark) {
      filterParts.push(
        theme === 'night'
          ? 'invert(0.9) hue-rotate(180deg) contrast(0.94)'
          : 'invert(0.84) hue-rotate(180deg) contrast(0.92)'
      );
    } else if (theme === 'sepia') {
      filterParts.push('sepia(0.22) contrast(0.97)');
    }
    if (brightness < 1) {
      filterParts.push(`brightness(${brightness.toFixed(2)})`);
    }

    const canvasStyle: React.CSSProperties | undefined =
      filterParts.length > 0 ? { filter: filterParts.join(' ') } : undefined;

    return (
      <div
        ref={(el) => onRegisterRef(pageNum, el)}
        data-page-number={pageNum}
        className={`relative block mx-auto box-content overflow-hidden rounded-[3px] border ${
          isZoomed ? 'max-w-none' : 'max-w-full'
        } ${palette.pageBg} ${
          palette.isDark
            ? 'shadow-[0_10px_30px_-10px_rgba(0,0,0,0.75)]'
            : 'shadow-[0_6px_22px_-8px_rgba(24,24,27,0.18),0_1px_3px_rgba(24,24,27,0.06)]'
        }`}
        style={{
          width: `${cssWidth}px`,
          height: `${estHeight}px`,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          className={`block w-full h-full select-none transition-opacity duration-150 ${
            hasPainted ? 'opacity-100' : 'opacity-0'
          }`}
          style={canvasStyle}
        />

        {!hasPainted && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-xs">
            {status === 'error' ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRetryCount((c) => c + 1);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn' ? `পৃষ্ঠা ${pageNum} আবার চেষ্টা` : `Retry page ${pageNum}`}
                </span>
              </button>
            ) : shouldRender ? (
              <div className="flex flex-col items-center gap-2 opacity-65">
                <div className="w-5 h-5 rounded-full border-2 border-[var(--brand)] border-t-transparent animate-spin" />
                <span className={`tabular-nums text-[11px] font-mono ${palette.muted}`}>
                  {pageNum}
                </span>
              </div>
            ) : (
              <span className={`tabular-nums text-xs font-mono opacity-40 ${palette.muted}`}>
                {pageNum}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

LazyPdfPage.displayName = 'LazyPdfPage';

export const PdfReaderScreen: React.FC<PdfReaderScreenProps> = ({
  book,
  onClose,
  onRequestDownload,
}) => {
  const { user, token, openAuthModal } = useAuth();
  const { t, lang, formatNumber, formatFileSize } = useI18n();
  const { config } = useAppConfig();

  const [loadingStage, setLoadingStage] = useState<
    'auth' | 'ticket' | 'document' | 'ready' | 'error'
  >('ticket');
  const [fatalError, setFatalError] = useState<ReaderFatalError | null>(null);
  const [inlineBanner, setInlineBanner] = useState<ReaderFatalError | null>(null);
  const [connectionState, setConnectionState] = useState<ReaderConnectionState>('idle');
  const [reloadNonce, setReloadNonce] = useState(0);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(book.pages || 0);
  const [currentPage, setCurrentPage] = useState<number>(() => {
    return readUrlPageHint() || readLocalPageHint(book.id) || 1;
  });
  const [scrubPage, setScrubPage] = useState<number | null>(null);
  const [pageInput, setPageInput] = useState<string>(() => {
    return String(readUrlPageHint() || readLocalPageHint(book.id) || 1);
  });
  const [defaultAspectRatio, setDefaultAspectRatio] = useState<number>(1.414);

  // Embedded PDF Outline (Table of Contents)
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [isTocOpen, setIsTocOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  // Real Supabase Bookmark state
  const [bookmarked, setBookmarked] = useState<boolean>(false);

  // Reading preferences
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(readSavedTheme);
  const [invertInDark, setInvertInDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ebookbd_reader_invert') !== '0';
    } catch {
      return true;
    }
  });
  const [brightness, setBrightness] = useState<number>(() => {
    try {
      const saved = parseFloat(localStorage.getItem('ebookbd_reader_brightness') || '1');
      return Number.isFinite(saved) && saved >= 0.55 && saved <= 1 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem('ebookbd_reader_view');
      return saved === 'single' ? 'single' : 'scroll';
    } catch {
      return 'scroll';
    }
  });
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [zoom, setZoom] = useState<number>(1);
  const [sliderZoom, setSliderZoom] = useState<number | null>(null);
  const [chromeVisible, setChromeVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Quiet device cache & progress sync state
  const [cachedBytes, setCachedBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(book.size_bytes || 0);
  const [usedDeviceCache, setUsedDeviceCache] = useState<boolean>(false);
  const [progressSaved, setProgressSaved] = useState<boolean>(false);

  // Viewport sizing
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const zoomStageRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 900,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  // Refs for lifecycle & avoiding stale closures
  const tokenRef = useRef<string | null>(token || null);
  tokenRef.current = token || null;
  const langRef = useRef<'bn' | 'en'>(lang);
  langRef.current = lang;
  const ticketManagerRef = useRef<ReadTicketManager | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const currentPageRef = useRef<number>(currentPage);
  const scrubPageRef = useRef<number | null>(null);
  scrubPageRef.current = scrubPage;
  const lastReportedPageRef = useRef<number>(0);
  const suppressObserverRef = useRef<boolean>(false);
  const suppressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; scrollTop: number; scrollLeft: number } | null>(null);
  const prevDisplayWidthRef = useRef<number>(0);
  const prevViewModeRef = useRef<ViewMode>(viewMode);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const pendingZoomAnchorRef = useRef<{
    contentX: number;
    contentY: number;
    viewportX: number;
    viewportY: number;
    ratio: number;
  } | null>(null);
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    originX: number;
    originY: number;
    midX: number;
    midY: number;
    ratio: number;
  } | null>(null);
  const ignoreClicksUntilRef = useRef<number>(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const zoomAnimTimerRef = useRef<number | null>(null);

  currentPageRef.current = currentPage;
  const palette = THEME_STYLES[readerTheme];

  // Lock background page scroll while the fullscreen reader is mounted
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  // Persist lightweight reader preferences
  useEffect(() => {
    try {
      localStorage.setItem('ebookbd_reader_theme', readerTheme);
      localStorage.setItem('ebookbd_reader_invert', invertInDark ? '1' : '0');
      localStorage.setItem('ebookbd_reader_brightness', String(brightness));
      localStorage.setItem('ebookbd_reader_view', viewMode);
    } catch {}
  }, [readerTheme, invertInDark, brightness, viewMode]);

  // Load current bookmark status
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    isBookmarked(user.id, book.id)
      .then((val) => active && setBookmarked(val))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, book.id]);

  // Responsive container inner content dimensions via debounced ResizeObserver
  // (ignores mobile address-bar height jitters in Fit Width mode and 1-2px scrollbar noise)
  const fitModeRef = useRef<FitMode>(fitMode);
  fitModeRef.current = fitMode;

  useEffect(() => {
    const el = scrollContainerRef.current;
    let resizeTimer: number | null = null;

    const applyMeasure = () => {
      const node = scrollContainerRef.current;
      if (node) {
        const cs = window.getComputedStyle(node);
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        const innerW = Math.max(0, Math.floor(node.clientWidth - padX));
        const innerH = Math.max(0, Math.floor(node.clientHeight));
        setViewportSize((prev) => {
          const wChanged = Math.abs(prev.w - innerW) > 2;
          const hChanged = fitModeRef.current === 'page' && Math.abs(prev.h - innerH) > 4;
          if (!wChanged && !hChanged) return prev;
          return {
            w: wChanged ? innerW : prev.w,
            h: hChanged ? innerH : prev.h,
          };
        });
      } else {
        const w = Math.floor(window.innerWidth);
        const h = Math.floor(window.innerHeight);
        setViewportSize((prev) =>
          Math.abs(prev.w - w) > 2 || Math.abs(prev.h - h) > 4 ? { w, h } : prev
        );
      }
    };

    const scheduleMeasure = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(applyMeasure, 100);
    };

    applyMeasure();

    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleMeasure);
      ro.observe(el);
    }
    window.addEventListener('resize', scheduleMeasure);
    return () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Network & wake-from-sleep ticket renewal
  useEffect(() => {
    const onOnline = () => {
      setConnectionState('idle');
      setInlineBanner((prev) => (prev?.status === 0 ? null : prev));
      ticketManagerRef.current?.refreshIfNeeded();
    };
    const onOffline = () => {
      setConnectionState('offline');
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        ticketManagerRef.current?.refreshIfNeeded();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Main boot pipeline: ReadTicketManager -> CachedStrictRangeTransport -> PDF.js
  useEffect(() => {
    if (!user || !token) {
      setLoadingStage('auth');
      return;
    }

    let cancelled = false;
    let activeDoc: PDFDocumentProxy | null = null;
    let activeTransport: CachedStrictRangeTransport | null = null;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

    const ticketManager = new ReadTicketManager({
      userId: user.id,
      bookId: book.id,
      requireTurnstile: Boolean(config.turnstile_download),
      turnstileSitekey: config.turnstile_sitekey || '',
      getFallbackToken: () => tokenRef.current,
      onRefreshStateChange: (refreshing) => {
        if (!cancelled) {
          setConnectionState(refreshing ? 'refreshing' : 'idle');
        }
      },
    });
    ticketManagerRef.current = ticketManager;

    (async () => {
      try {
        setLoadingStage('ticket');
        setFatalError(null);
        setInlineBanner(null);
        setPdfDoc(null);
        setOutline([]);

        // Reuse active cached ticket on normal load/refresh; force refresh only on explicit Retry
        const ticket = await ticketManager.acquire(reloadNonce > 0);
        if (cancelled) return;

        const resolvedSize = ticket.size_bytes || book.size_bytes || 0;
        const resolvedSha = ticket.sha256 || book.sha256 || 'default';
        const resolvedTtl = ticket.device_cache_sec ?? config.device_cache_sec ?? 604800;
        const maxChunkBytes =
          ticket.max_chunk_bytes || (config.read.max_chunk_mb || 4) * 1024 * 1024;
        const cacheKey = makePdfCacheKey(book.id, resolvedSha);

        setTotalBytes(resolvedSize);

        if (resolvedTtl > 0) {
          const existingMeta = await getBookCacheMeta(cacheKey);
          if (!cancelled && existingMeta) {
            setCachedBytes(
              Math.min(resolvedSize || existingMeta.sizeBytes, existingMeta.cachedBytes)
            );
            if (existingMeta.cachedBytes > 0) setUsedDeviceCache(true);
          }
        }

        setLoadingStage('document');

        if (resolvedSize > 0) {
          activeTransport = new CachedStrictRangeTransport({
            totalLength: resolvedSize,
            cacheKey,
            bookMeta: {
              bookId: book.id,
              sha256: resolvedSha,
              title: ticket.title || book.title,
              author: ticket.author || book.author,
              sizeBytes: resolvedSize,
              ttlSec: resolvedTtl,
            },
            maxChunkBytes,
            ticketManager,
            onCacheActivity: (delta, fromCache) => {
              if (cancelled) return;
              if (fromCache) setUsedDeviceCache(true);
              if (delta > 0) {
                setCachedBytes((prev) => Math.min(resolvedSize, prev + delta));
              }
            },
            onConnectionState: (state) => {
              if (!cancelled) setConnectionState(state);
            },
            onFatalError: (err) => {
              if (!cancelled) {
                setInlineBanner(classifyReaderError(err, langRef.current));
              }
            },
          });

          loadingTask = pdfjsLib.getDocument({
            range: activeTransport,
            disableAutoFetch: true,
            disableStream: true,
            rangeChunkSize: PDF_CACHE_CHUNK_SIZE,
          });
        } else {
          loadingTask = pdfjsLib.getDocument({
            url: ticket.url,
            disableAutoFetch: true,
            disableStream: true,
            rangeChunkSize: PDF_CACHE_CHUNK_SIZE,
          });
        }

        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy().catch(() => {});
          return;
        }

        activeDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);

        // Resolve exact resume page FIRST: URL (?page=) -> sessionStorage -> server ticket.last_page -> 1
        const urlHint = readUrlPageHint();
        const localHint = readLocalPageHint(book.id);
        const preferredPage = urlHint || localHint || ticket.last_page || 1;
        const startPage = Math.max(1, Math.min(doc.numPages, preferredPage));

        // Probe ONLY the target resume page for aspect ratio (never force-fetch page 1 bytes when resuming later!)
        try {
          const targetPage = await doc.getPage(startPage);
          const vp = targetPage.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0 && !cancelled) {
            setDefaultAspectRatio(vp.height / vp.width);
          }
        } catch {}

        if (cancelled) return;

        writeLocalPageHint(book.id, startPage);
        writeUrlPageHint(book.id, startPage);
        setCurrentPage(startPage);
        setPageInput(String(startPage));
        lastReportedPageRef.current = ticket.last_page || startPage;
        if (startPage > 1) {
          // Suppress scroll-midpoint tracking until the initial jump to startPage completes
          suppressObserverRef.current = true;
        }
        setLoadingStage('ready');

        // Jump straight to resumed page immediately after DOM slots commit
        if (startPage > 1) {
          const jumpToStart = (attemptsLeft: number) => {
            if (cancelled) return;
            const container = scrollContainerRef.current;
            const el = pageElsRef.current.get(startPage);
            if (container && el) {
              const containerRect = container.getBoundingClientRect();
              const elRect = el.getBoundingClientRect();
              const targetTop = Math.max(
                0,
                container.scrollTop + (elRect.top - containerRect.top) - 72
              );
              container.scrollTo({ top: targetTop, behavior: 'auto' });
              if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
              suppressTimerRef.current = window.setTimeout(() => {
                suppressObserverRef.current = false;
              }, 260);
            } else if (attemptsLeft > 0) {
              window.requestAnimationFrame(() => jumpToStart(attemptsLeft - 1));
            } else {
              suppressObserverRef.current = false;
            }
          };
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => jumpToStart(8));
          });
        }

        // Load embedded PDF Table of Contents (non-blocking)
        doc
          .getOutline()
          .then(async (rawOutline) => {
            if (cancelled || !rawOutline || rawOutline.length === 0) return;
            const flat: OutlineItem[] = [];
            const walk = async (items: any[], level: number) => {
              for (const item of items) {
                if (flat.length >= 160 || cancelled) return;
                let pageNumber: number | null = null;
                try {
                  let dest = item.dest;
                  if (typeof dest === 'string') {
                    dest = await doc.getDestination(dest);
                  }
                  if (Array.isArray(dest) && dest[0]) {
                    const idx = await doc.getPageIndex(dest[0]);
                    pageNumber = idx + 1;
                  }
                } catch {}
                flat.push({
                  title: String(item.title || '').trim() || '—',
                  pageNumber,
                  level,
                });
                if (Array.isArray(item.items) && item.items.length > 0 && level < 2) {
                  await walk(item.items, level + 1);
                }
              }
            };
            await walk(rawOutline, 0);
            if (!cancelled && flat.length > 0) {
              setOutline(flat);
            }
          })
          .catch(() => {});
      } catch (err) {
        if (cancelled) return;
        setFatalError(classifyReaderError(err, langRef.current));
        setLoadingStage('error');
      }
    })();

    return () => {
      cancelled = true;
      ticketManager.dispose();
      if (ticketManagerRef.current === ticketManager) {
        ticketManagerRef.current = null;
      }
      if (activeTransport) activeTransport.abort();
      if (activeDoc) activeDoc.cleanup().catch(() => {});
      if (loadingTask) loadingTask.destroy().catch(() => {});
    };
  }, [
    book.id,
    book.size_bytes,
    book.sha256,
    book.title,
    book.author,
    user?.id,
    // Intentionally NOT depending on `token` string directly so a routine 1h Supabase JWT refresh
    // does NOT tear down and reload the open PDF! ReadTicketManager always pulls fresh JWTs.
    Boolean(token),
    reloadNonce,
    config.turnstile_download,
    config.turnstile_sitekey,
    config.device_cache_sec,
    config.read.max_chunk_mb,
  ]);

  // Immediate local/URL page persistence + 5s debounced server reading progress sync
  useEffect(() => {
    if (loadingStage !== 'ready' || currentPage < 1) return;
    writeLocalPageHint(book.id, currentPage);
    writeUrlPageHint(book.id, currentPage);
    if (currentPage === lastReportedPageRef.current) return;

    const timer = window.setTimeout(async () => {
      const target = currentPage;
      const ok = await syncReadingProgress(book.id, target, tokenRef.current);
      if (ok) {
        lastReportedPageRef.current = target;
        setProgressSaved(true);
        window.setTimeout(() => setProgressSaved(false), 1800);
      }
    }, PROGRESS_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [currentPage, loadingStage, book.id]);

  // Flush unsaved last_page on background / pagehide / unmount
  useEffect(() => {
    const flush = () => {
      if (
        tokenRef.current &&
        currentPageRef.current > 0 &&
        currentPageRef.current !== lastReportedPageRef.current
      ) {
        lastReportedPageRef.current = currentPageRef.current;
        syncReadingProgress(book.id, currentPageRef.current, tokenRef.current, {
          keepalive: true,
        });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [book.id]);

  useEffect(() => {
    if (scrubPage === null) {
      setPageInput(String(currentPage));
    }
  }, [currentPage, scrubPage]);

  // Helper to scroll strictly inside scrollContainerRef (never scrolls outer window/iframe)
  const scrollToPageInContainer = useCallback((pageNum: number, smooth: boolean) => {
    const container = scrollContainerRef.current;
    const el = pageElsRef.current.get(pageNum);
    if (!container || !el) return;

    suppressObserverRef.current = true;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const topOffset = 72;
    const targetTop = Math.max(0, container.scrollTop + (elRect.top - containerRect.top) - topOffset);
    container.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });

    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
    }
    suppressTimerRef.current = window.setTimeout(
      () => {
        suppressObserverRef.current = false;
      },
      smooth ? 550 : 180
    );
  }, []);

  // Deterministic viewport-midpoint scroll tracking (O(log N), works at any zoom 60%–240% and fast flings)
  useEffect(() => {
    if (loadingStage !== 'ready' || viewMode !== 'scroll' || numPages <= 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    let rafId: number | null = null;

    const detectVisiblePage = () => {
      rafId = null;
      if (suppressObserverRef.current) return;

      const cRect = container.getBoundingClientRect();
      const midY = cRect.top + cRect.height * 0.42;

      // Binary search for the page whose vertical span covers or is closest to midY
      let lo = 1;
      let hi = numPages;
      let bestPage = currentPageRef.current;
      let bestDist = Infinity;

      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const el = pageElsRef.current.get(mid);
        if (!el) break;
        const r = el.getBoundingClientRect();

        if (r.top <= midY && r.bottom >= midY) {
          bestPage = mid;
          bestDist = 0;
          break;
        }
        const dist = midY < r.top ? r.top - midY : midY - r.bottom;
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = mid;
        }
        if (midY < r.top) {
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }

      if (bestPage !== currentPageRef.current) {
        setCurrentPage(bestPage);
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(detectVisiblePage);
      }
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [loadingStage, viewMode, numPages]);

  const registerPageRef = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    if (el) pageElsRef.current.set(pageNum, el);
    else pageElsRef.current.delete(pageNum);
  }, []);

  const goToPage = useCallback(
    (target: number, smooth = true) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.floor(target)));
      setCurrentPage(clamped);
      writeLocalPageHint(book.id, clamped);
      writeUrlPageHint(book.id, clamped);

      if (viewMode === 'single') {
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      } else {
        scrollToPageInContainer(clamped, smooth);
      }
    },
    [numPages, viewMode, book.id, scrollToPageInContainer]
  );

  // Preserve current page when switching from single-page mode back to scroll mode
  useEffect(() => {
    const prev = prevViewModeRef.current;
    prevViewModeRef.current = viewMode;
    if (loadingStage === 'ready' && prev === 'single' && viewMode === 'scroll') {
      const target = currentPageRef.current;
      window.requestAnimationFrame(() => {
        scrollToPageInContainer(target, false);
      });
    }
  }, [viewMode, loadingStage, scrollToPageInContainer]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isTocOpen) setIsTocOpen(false);
        else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToPage(currentPageRef.current + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(currentPageRef.current - 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))));
      } else if (e.key === '0') {
        setZoom(1);
      } else if (e.key.toLowerCase() === 't' && loadingStage === 'ready') {
        setIsTocOpen((v) => !v);
        setIsSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPage, onClose, isSettingsOpen, isTocOpen, loadingStage]);

  const toggleFullscreen = () => {
    if (!rootRef.current) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else rootRef.current.requestFullscreen?.().catch(() => {});
  };

  const handleToggleBookmark = async () => {
    if (!user?.id) return;
    const next = !bookmarked;
    setBookmarked(next);
    try {
      await setBookmark(user.id, book.id, next);
    } catch {
      setBookmarked(!next);
    }
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!isNaN(parsed)) goToPage(parsed);
    else setPageInput(String(currentPage));
  };

  const handleManualRenew = async () => {
    setInlineBanner(null);
    const mgr = ticketManagerRef.current;
    if (!mgr) {
      setReloadNonce((n) => n + 1);
      return;
    }
    try {
      await mgr.acquire(true);
    } catch (err) {
      setInlineBanner(classifyReaderError(err, lang));
    }
  };

  // Compute optimal page width for Fit Width vs Fit Page (viewportSize.w is inner width minus padding)
  const borderBuffer = 4; // accounts for 1px left/right page border in box-content
  const maxWidthByContainer = Math.min(860, Math.max(200, viewportSize.w - borderBuffer));
  const availHeight = Math.max(320, viewportSize.h - 120);
  const widthForFitPage = Math.max(200, Math.floor(availHeight / Math.max(0.5, defaultAspectRatio)));
  const basePageWidth =
    fitMode === 'page' ? Math.min(maxWidthByContainer, widthForFitPage) : maxWidthByContainer;
  const displayWidth = Math.floor(basePageWidth * zoom);
  const isZoomed = zoom > 1.001;

  // Refresh container height when entering Fit Page mode (skipped during Fit Width scrolling to prevent jitter)
  useEffect(() => {
    if (fitMode !== 'page') return;
    const node = scrollContainerRef.current;
    if (!node) return;
    const innerH = Math.max(0, Math.floor(node.clientHeight));
    setViewportSize((prev) => (Math.abs(prev.h - innerH) > 4 ? { ...prev, h: innerH } : prev));
  }, [fitMode]);

  // Debounce PDF.js canvas rasterization width so zooming scales smoothly on the GPU
  // first, then atomically swaps in a crisp native-DPR bitmap once zoom settles.
  const [renderWidth, setRenderWidth] = useState<number>(displayWidth);
  useEffect(() => {
    if (displayWidth === renderWidth) return;
    const id = window.setTimeout(() => {
      setRenderWidth(displayWidth);
    }, 140);
    return () => window.clearTimeout(id);
  }, [displayWidth, renderWidth]);

  // Smooth GPU-composited animated zoom helper (for double-tap, +/- buttons, Reset)
  const animateZoomTo = useCallback(
    (targetZoom: number, focalClientX?: number, focalClientY?: number) => {
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(targetZoom.toFixed(3))));
      const startZoom = zoomRef.current;
      if (Math.abs(clamped - startZoom) < 0.005) return;

      const container = scrollContainerRef.current;
      const stage = zoomStageRef.current;
      const ratio = clamped / startZoom;

      if (!container || !stage || loadingStage !== 'ready') {
        setZoom(clamped);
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

      const stageRect = stage.getBoundingClientRect();
      const originX = Math.max(0, vpX - (stageRect.left - rect.left));
      const originY = Math.max(0, vpY - (stageRect.top - rect.top));

      pendingZoomAnchorRef.current = {
        contentX: container.scrollLeft + vpX,
        contentY: container.scrollTop + vpY,
        viewportX: vpX,
        viewportY: vpY,
        ratio,
      };

      stage.style.willChange = 'transform';
      stage.style.transformOrigin = `${originX}px ${originY}px`;
      stage.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      stage.style.transform = `scale(${ratio})`;

      zoomAnimTimerRef.current = window.setTimeout(() => {
        zoomAnimTimerRef.current = null;
        setZoom(clamped);
      }, 175);
    },
    [loadingStage]
  );

  // Live GPU-composited two-finger pinch-to-zoom & desktop Ctrl+Wheel zoom
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || loadingStage !== 'ready') return;

    const getTouchDistance = (t0: Touch, t1: Touch) =>
      Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const stage = zoomStageRef.current;
        if (!stage) return;
        if (zoomAnimTimerRef.current !== null) {
          window.clearTimeout(zoomAnimTimerRef.current);
          zoomAnimTimerRef.current = null;
        }
        const [t0, t1] = [e.touches[0], e.touches[1]];
        const startDist = Math.max(10, getTouchDistance(t0, t1));
        const rect = container.getBoundingClientRect();
        const stageRect = stage.getBoundingClientRect();
        const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;
        const originX = midX - (stageRect.left - rect.left);
        const originY = midY - (stageRect.top - rect.top);

        stage.style.transition = 'none';
        stage.style.willChange = 'transform';
        stage.style.transformOrigin = `${originX}px ${originY}px`;

        pinchStateRef.current = {
          active: true,
          startDist,
          startZoom: zoomRef.current,
          originX,
          originY,
          midX,
          midY,
          ratio: 1,
        };
        touchStartRef.current = null;
        e.preventDefault();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const ps = pinchStateRef.current;
      if (!ps?.active || e.touches.length !== 2) return;
      const stage = zoomStageRef.current;
      if (!stage) return;

      e.preventDefault();
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = getTouchDistance(t0, t1);
      const rawZoom = ps.startZoom * (dist / ps.startDist);
      const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawZoom));
      const ratio = clampedZoom / ps.startZoom;
      ps.ratio = ratio;

      stage.style.transform = `scale(${ratio})`;
    };

    const finishPinch = () => {
      const ps = pinchStateRef.current;
      if (!ps?.active) return;
      pinchStateRef.current = null;
      ignoreClicksUntilRef.current = Date.now() + 280;

      const stage = zoomStageRef.current;
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Number((ps.startZoom * ps.ratio).toFixed(3)))
      );

      if (Math.abs(nextZoom - ps.startZoom) < 0.015) {
        if (stage) {
          stage.style.transition = '';
          stage.style.transform = '';
          stage.style.transformOrigin = '';
          stage.style.willChange = '';
        }
        return;
      }

      pendingZoomAnchorRef.current = {
        contentX: container.scrollLeft + ps.midX,
        contentY: container.scrollTop + ps.midY,
        viewportX: ps.midX,
        viewportY: ps.midY,
        ratio: nextZoom / ps.startZoom,
      };
      setZoom(nextZoom);
    };

    // Trackpad pinch / Ctrl+Wheel smooth zoom on desktop
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = -e.deltaY * 0.0028;
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((zoomRef.current * (1 + delta)).toFixed(3))));
      if (Math.abs(next - zoomRef.current) < 0.004) return;
      const rect = container.getBoundingClientRect();
      const vpX = e.clientX - rect.left;
      const vpY = e.clientY - rect.top;
      pendingZoomAnchorRef.current = {
        contentX: container.scrollLeft + vpX,
        contentY: container.scrollTop + vpY,
        viewportX: vpX,
        viewportY: vpY,
        ratio: next / zoomRef.current,
      };
      setZoom(next);
    };

    container.addEventListener('touchstart', onTouchStart, { passive: false });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', finishPinch, { passive: true });
    container.addEventListener('touchcancel', finishPinch, { passive: true });
    container.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', finishPinch);
      container.removeEventListener('touchcancel', finishPinch);
      container.removeEventListener('wheel', onWheel);
    };
  }, [loadingStage]);

  // Cleanup pending zoom/tap timers on unmount
  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
      if (zoomAnimTimerRef.current !== null) window.clearTimeout(zoomAnimTimerRef.current);
    };
  }, []);

  // Synchronously hand off GPU transform to real layout width & anchor scroll BEFORE paint
  useLayoutEffect(() => {
    const stage = zoomStageRef.current;
    if (stage) {
      stage.style.transition = '';
      stage.style.transform = '';
      stage.style.transformOrigin = '';
      stage.style.willChange = '';
    }

    const prevW = prevDisplayWidthRef.current;
    prevDisplayWidthRef.current = displayWidth;
    if (loadingStage !== 'ready' || prevW <= 0 || prevW === displayWidth) {
      pendingZoomAnchorRef.current = null;
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) {
      pendingZoomAnchorRef.current = null;
      return;
    }

    const anchor = pendingZoomAnchorRef.current;
    pendingZoomAnchorRef.current = null;
    const scaleRatio = displayWidth / prevW;
    suppressObserverRef.current = true;

    if (anchor) {
      if (viewMode === 'scroll') {
        container.scrollTop = Math.max(0, Math.round(anchor.contentY * scaleRatio - anchor.viewportY));
      }
      if (displayWidth > container.clientWidth) {
        container.scrollLeft = Math.max(0, Math.round(anchor.contentX * scaleRatio - anchor.viewportX));
      } else {
        container.scrollLeft = 0;
      }
    } else {
      if (viewMode === 'scroll') {
        const centerY = container.scrollTop + container.clientHeight * 0.5;
        container.scrollTop = Math.max(0, Math.round(centerY * scaleRatio - container.clientHeight * 0.5));
      }
      if (displayWidth > container.clientWidth) {
        const centerX = container.scrollLeft + container.clientWidth * 0.5;
        container.scrollLeft = Math.max(0, Math.round(centerX * scaleRatio - container.clientWidth * 0.5));
      } else {
        container.scrollLeft = 0;
      }
    }

    if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => {
      suppressObserverRef.current = false;
    }, 220);
  }, [displayWidth, loadingStage, viewMode]);

  const commitScrub = useCallback(() => {
    const pending = scrubPageRef.current;
    if (pending !== null) {
      scrubPageRef.current = null;
      setScrubPage(null);
      goToPage(pending, false);
    }
  }, [goToPage]);

  const activeDisplayPage = scrubPage ?? currentPage;
  const readPct = numPages > 0 ? Math.min(100, Math.round((activeDisplayPage / numPages) * 100)) : 0;
  const cachedPct =
    totalBytes > 0 ? Math.min(100, Math.round((cachedBytes / totalBytes) * 100)) : 0;

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 h-dvh z-50 flex flex-col overflow-hidden transition-colors duration-250 ${palette.canvasBg}`}
    >
      {/* Persistent 2px Hairline Reading Progress Bar (always visible, even when chrome hides) */}
      {loadingStage === 'ready' && numPages > 0 && (
        <div
          aria-hidden="true"
          className="fixed top-0 inset-x-0 h-[2.5px] z-40 bg-current/8 pointer-events-none"
        >
          <div
            className="h-full bg-[var(--brand)] transition-[width] duration-200 ease-out"
            style={{ width: `${readPct}%` }}
          />
        </div>
      )}

      {/* Minimal Auto-Hiding Top Toolbar */}
      <header
        className={`fixed top-0 inset-x-0 z-30 border-b backdrop-blur-md transition-all duration-200 ${palette.barBg} ${palette.border} ${
          chromeVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="max-w-6xl mx-auto px-2 sm:px-5 h-14 flex items-center justify-between gap-2">
          {/* Left: Back + Title + Quiet Unboxed Metadata */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${palette.hoverBg}`}
              aria-label={t.reader.close}
              title={t.reader.close}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex flex-col">
              <h1 className="text-sm sm:text-[15px] font-display font-semibold truncate leading-tight tracking-tight">
                {book.title}
              </h1>
              <div className={`flex items-center gap-1.5 text-[11px] truncate ${palette.muted}`}>
                <span className="truncate">{book.author}</span>
                {usedDeviceCache && cachedPct > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className="shrink-0 tabular-nums"
                      title={
                        lang === 'bn'
                          ? `ডিভাইসে ${formatFileSize(cachedBytes)} সংরক্ষিত`
                          : `${formatFileSize(cachedBytes)} cached on device`
                      }
                    >
                      {lang === 'bn'
                        ? `${formatNumber(cachedPct)}% ক্যাশড`
                        : `${cachedPct}% cached`}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right: Clean, Essential Reading Actions */}
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {loadingStage === 'ready' && (
              <button
                type="button"
                onClick={() => {
                  setIsTocOpen((v) => !v);
                  setIsSettingsOpen(false);
                }}
                className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
                  isTocOpen ? 'text-[var(--brand)] bg-[var(--brand)]/10' : palette.hoverBg
                }`}
                title={lang === 'bn' ? 'সূচিপত্র ও পৃষ্ঠা জাম্প (T)' : 'Contents & Jump (T)'}
                aria-label={lang === 'bn' ? 'সূচিপত্র' : 'Contents'}
              >
                <List className="w-[18px] h-[18px]" />
              </button>
            )}

            {user && (
              <button
                type="button"
                onClick={handleToggleBookmark}
                className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${palette.hoverBg}`}
                title={bookmarked ? t.book.bookmarked : t.book.bookmark}
                aria-label={bookmarked ? t.book.bookmarked : t.book.bookmark}
              >
                <Bookmark
                  className={`w-[18px] h-[18px] transition-colors ${
                    bookmarked ? 'text-amber-500 fill-amber-500' : ''
                  }`}
                />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIsSettingsOpen((v) => !v);
                setIsTocOpen(false);
              }}
              className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
                isSettingsOpen ? 'text-[var(--brand)] bg-[var(--brand)]/10' : palette.hoverBg
              }`}
              title={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
              aria-label={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
              aria-expanded={isSettingsOpen}
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </button>

            {onRequestDownload && (
              <button
                type="button"
                onClick={onRequestDownload}
                className={`hidden md:flex w-9 h-9 rounded-lg items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${palette.hoverBg}`}
                title={t.book.downloadPdf}
                aria-label={t.book.downloadPdf}
              >
                <Download className="w-[18px] h-[18px]" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`hidden sm:flex w-9 h-9 rounded-lg items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${palette.hoverBg}`}
              title={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
              aria-label={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
            >
              {isFullscreen ? (
                <Minimize2 className="w-[17px] h-[17px]" />
              ) : (
                <Maximize2 className="w-[17px] h-[17px]" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Non-Destructive Mid-Session Status / Recovery Bar */}
      {loadingStage === 'ready' && (inlineBanner || connectionState === 'refreshing' || connectionState === 'offline') && (
        <div
          role="status"
          className={`fixed inset-x-0 z-25 transition-all duration-200 px-4 flex justify-center pointer-events-none ${
            chromeVisible ? 'top-16' : 'top-3'
          }`}
        >
          <div
            className={`pointer-events-auto max-w-lg w-full sm:w-auto px-4 py-2 rounded-lg border shadow-md backdrop-blur-md flex items-center justify-between gap-3 text-xs ${palette.panelBg} ${palette.border}`}
          >
            {inlineBanner ? (
              <>
                <span className="leading-snug">{inlineBanner.message}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {inlineBanner.requiresAuth ? (
                    <button
                      type="button"
                      onClick={() => openAuthModal('signin')}
                      className="font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      {t.profile.login}
                    </button>
                  ) : !inlineBanner.isQuota ? (
                    <button
                      type="button"
                      onClick={handleManualRenew}
                      className="font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      {t.states.retry}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setInlineBanner(null)}
                    className={`p-1 rounded ${palette.hoverBg} cursor-pointer`}
                    aria-label={t.states.close}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            ) : connectionState === 'refreshing' ? (
              <div className="flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--brand)]" />
                <span>
                  {lang === 'bn' ? 'নিরাপদ সংযোগ নবায়ন হচ্ছে…' : 'Renewing reading session…'}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <WifiOff className="w-3.5 h-3.5 opacity-75" />
                <span>
                  {lang === 'bn'
                    ? 'অফলাইন — আগে পড়া ক্যাশড পৃষ্ঠাগুলো দেখা যাবে'
                    : 'Offline — cached pages remain readable'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Display Settings Popover (keeps toolbar ultra-clean) */}
      {isSettingsOpen && (
        <>
          <div
            className="fixed inset-0 z-35"
            onClick={() => setIsSettingsOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
            className={`fixed top-16 right-3 sm:right-5 z-40 w-[300px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-xl border shadow-xl p-4 flex flex-col gap-4 ${palette.panelBg} ${palette.border}`}
          >
            {/* Surface Theme Swatches */}
            <div className="flex flex-col gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {lang === 'bn' ? 'পৃষ্ঠার রঙ' : 'Reading surface'}
              </span>
              <div className="grid grid-cols-4 gap-2">
                {(['paper', 'sepia', 'slate', 'night'] as ReaderTheme[]).map((key) => {
                  const s = THEME_STYLES[key];
                  const active = readerTheme === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReaderTheme(key)}
                      className={`flex flex-col items-center gap-1.5 py-2 px-1 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                        active
                          ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]'
                          : `${palette.border} ${palette.hoverBg}`
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full border ${s.swatch} ${s.swatchRing}`}
                      />
                      <span>{lang === 'bn' ? s.labelBn : s.labelEn}</span>
                    </button>
                  );
                })}
              </div>
              {palette.isDark && (
                <label className="flex items-center justify-between pt-1 text-xs cursor-pointer select-none">
                  <span className={palette.muted}>
                    {lang === 'bn' ? 'ডার্ক মোডে পৃষ্ঠা ইনভার্ট' : 'Invert page ink'}
                  </span>
                  <input
                    type="checkbox"
                    checked={invertInDark}
                    onChange={(e) => setInvertInDark(e.target.checked)}
                    className="accent-[var(--brand)] w-4 h-4 cursor-pointer"
                  />
                </label>
              )}
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* View Layout */}
            <div className="flex flex-col gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {lang === 'bn' ? 'পড়ার ধরন' : 'Layout'}
              </span>
              <div className={`grid grid-cols-2 gap-1 p-1 rounded-lg border ${palette.border}`}>
                <button
                  type="button"
                  onClick={() => setViewMode('scroll')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'scroll'
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : palette.hoverBg
                  }`}
                >
                  <ScrollText className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'স্ক্রোল' : 'Scroll'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('single')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'single'
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : palette.hoverBg
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'এক পৃষ্ঠা' : 'Single'}</span>
                </button>
              </div>
            </div>

            {/* Fit & Zoom */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className={`font-medium ${palette.muted}`}>
                  {lang === 'bn' ? 'জুম ও ফিট' : 'Zoom & fit'}
                </span>
                <button
                  type="button"
                  onClick={() => animateZoomTo(1)}
                  className="font-mono tabular-nums text-[11px] text-[var(--brand)] hover:underline cursor-pointer"
                >
                  {Math.round((sliderZoom ?? zoom) * 100)}%
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => animateZoomTo(zoom - 0.25)}
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${palette.border} ${palette.hoverBg}`}
                  aria-label={t.reader.zoomOut}
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={MIN_ZOOM}
                  max={MAX_ZOOM}
                  step={0.05}
                  value={sliderZoom ?? zoom}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setSliderZoom(next);
                    const container = scrollContainerRef.current;
                    const stage = zoomStageRef.current;
                    if (container && stage && loadingStage === 'ready') {
                      const rect = container.getBoundingClientRect();
                      const stageRect = stage.getBoundingClientRect();
                      const originX = container.clientWidth * 0.5 - (stageRect.left - rect.left);
                      const originY = container.clientHeight * 0.5 - (stageRect.top - rect.top);
                      stage.style.transition = 'none';
                      stage.style.willChange = 'transform';
                      stage.style.transformOrigin = `${originX}px ${originY}px`;
                      stage.style.transform = `scale(${next / zoomRef.current})`;
                    }
                  }}
                  onPointerUp={(e) => {
                    const finalVal = Number((e.target as HTMLInputElement).value);
                    setSliderZoom(null);
                    setZoom(finalVal);
                  }}
                  onTouchEnd={(e) => {
                    const finalVal = Number((e.target as HTMLInputElement).value);
                    setSliderZoom(null);
                    setZoom(finalVal);
                  }}
                  onKeyUp={(e) => {
                    const finalVal = Number((e.target as HTMLInputElement).value);
                    setSliderZoom(null);
                    setZoom(finalVal);
                  }}
                  aria-label={lang === 'bn' ? 'জুম' : 'Zoom'}
                  className="flex-1 accent-[var(--brand)] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => animateZoomTo(zoom + 0.25)}
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${palette.border} ${palette.hoverBg}`}
                  aria-label={t.reader.zoomIn}
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2 pt-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('width');
                    setZoom(1);
                  }}
                  className={`flex-1 py-1.5 rounded-md border font-medium transition-colors cursor-pointer ${
                    fitMode === 'width'
                      ? 'border-[var(--brand)] text-[var(--brand)]'
                      : `${palette.border} ${palette.muted} ${palette.hoverBg}`
                  }`}
                >
                  {lang === 'bn' ? 'প্রস্থ ফিট' : 'Fit width'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('page');
                    setZoom(1);
                  }}
                  className={`flex-1 py-1.5 rounded-md border font-medium transition-colors cursor-pointer ${
                    fitMode === 'page'
                      ? 'border-[var(--brand)] text-[var(--brand)]'
                      : `${palette.border} ${palette.muted} ${palette.hoverBg}`
                  }`}
                >
                  {lang === 'bn' ? 'পূর্ণ পৃষ্ঠা' : 'Fit page'}
                </button>
              </div>
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* Brightness Dimmer */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className={`font-medium flex items-center gap-1.5 ${palette.muted}`}>
                  <Sun className="w-3.5 h-3.5" />
                  {t.reader.brightness}
                </span>
                <span className="font-mono tabular-nums text-[11px] opacity-75">
                  {Math.round(brightness * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.55}
                max={1}
                step={0.05}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                aria-label={t.reader.brightness}
                className="w-full accent-[var(--brand)] cursor-pointer"
              />
            </div>
          </div>
        </>
      )}

      {/* Slide-Over Table of Contents & Quick Jump Drawer */}
      {isTocOpen && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="flex-1 bg-black/35 backdrop-blur-[1px]"
            onClick={() => setIsTocOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-label={lang === 'bn' ? 'সূচিপত্র' : 'Table of contents'}
            className={`w-[320px] max-w-[88vw] h-full border-l shadow-2xl flex flex-col ${palette.panelBg} ${palette.border}`}
          >
            <div className={`px-4 h-14 border-b flex items-center justify-between ${palette.border}`}>
              <h2 className="text-sm font-display font-semibold">
                {lang === 'bn' ? 'সূচিপত্র ও পৃষ্ঠা' : 'Contents & pages'}
              </h2>
              <button
                type="button"
                onClick={() => setIsTocOpen(false)}
                className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
                aria-label={t.states.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Jump Input */}
            <form
              onSubmit={(e) => {
                handleJumpSubmit(e);
                setIsTocOpen(false);
              }}
              className={`p-4 border-b flex items-center gap-2 ${palette.border}`}
            >
              <input
                type="number"
                min={1}
                max={numPages}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                placeholder={`1 – ${numPages}`}
                className={`flex-1 min-w-0 px-3 py-2 rounded-lg border bg-transparent text-xs font-mono tabular-nums focus:outline-hidden focus:border-[var(--brand)] ${palette.border}`}
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer shrink-0"
              >
                {t.reader.go}
              </button>
            </form>

            {/* Outline List or Quick Jump Landmarks */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2">
              {outline.length > 0 ? (
                <ul className="flex flex-col">
                  {outline.map((item, idx) => (
                    <li key={`${item.title}-${idx}`}>
                      <button
                        type="button"
                        disabled={!item.pageNumber}
                        onClick={() => {
                          if (item.pageNumber) {
                            goToPage(item.pageNumber, false);
                            setIsTocOpen(false);
                          }
                        }}
                        style={{ paddingLeft: `${12 + item.level * 14}px` }}
                        className={`w-full text-left pr-3 py-2.5 rounded-lg flex items-baseline justify-between gap-2 text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                          item.pageNumber === currentPage
                            ? 'text-[var(--brand)] font-semibold bg-[var(--brand)]/8'
                            : palette.hoverBg
                        }`}
                      >
                        <span className="leading-snug line-clamp-2">{item.title}</span>
                        {item.pageNumber && (
                          <span className={`font-mono tabular-nums text-[11px] shrink-0 ${palette.muted}`}>
                            {formatNumber(item.pageNumber)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="p-3 flex flex-col gap-3">
                  <p className={`text-xs leading-relaxed ${palette.muted}`}>
                    {lang === 'bn'
                      ? 'এই পিডিএফ ফাইলে এম্বেডেড সূচিপত্র নেই। দ্রুত যেতে নিচের কোনো অংশ বাছাই করুন:'
                      : 'No embedded outline in this PDF. Jump quickly to a section:'}
                  </p>
                  {numPages > 1 && (
                    <div className="grid grid-cols-3 gap-2">
                      {[0, 0.2, 0.4, 0.6, 0.8, 1].map((frac) => {
                        const target = Math.max(1, Math.min(numPages, Math.round(1 + frac * (numPages - 1))));
                        return (
                          <button
                            key={frac}
                            type="button"
                            onClick={() => {
                              goToPage(target, false);
                              setIsTocOpen(false);
                            }}
                            className={`py-2 px-2 rounded-lg border text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                              currentPage === target
                                ? 'border-[var(--brand)] text-[var(--brand)] font-semibold'
                                : `${palette.border} ${palette.hoverBg}`
                            }`}
                          >
                            {Math.round(frac * 100)}%
                            <span className={`block text-[10px] ${palette.muted}`}>
                              p.{formatNumber(target)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Reading Canvas Viewport (touch-pan prevents blurry browser-level optical pinch-zoom) */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 min-h-0 overflow-auto overscroll-contain touch-pan-x touch-pan-y relative px-2.5 sm:px-6 ${
          loadingStage === 'ready' ? 'pt-20 pb-28' : 'py-16'
        }`}
        onPointerDown={(e) => {
          const el = scrollContainerRef.current;
          pointerDownRef.current = {
            x: e.clientX,
            y: e.clientY,
            scrollTop: el?.scrollTop ?? 0,
            scrollLeft: el?.scrollLeft ?? 0,
          };
        }}
        onClick={(e) => {
          if (loadingStage !== 'ready') return;
          if (Date.now() < ignoreClicksUntilRef.current) return;
          const down = pointerDownRef.current;
          pointerDownRef.current = null;
          if (down) {
            const el = scrollContainerRef.current;
            const movedPointer = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8;
            const movedScroll =
              Math.abs((el?.scrollTop ?? 0) - down.scrollTop) > 4 ||
              Math.abs((el?.scrollLeft ?? 0) - down.scrollLeft) > 4;
            if (movedPointer || movedScroll) return;
          }
          if (isSettingsOpen) {
            setIsSettingsOpen(false);
            return;
          }
          const target = e.target as HTMLElement;
          if (target.closest('button, input, aside, a, header, footer')) return;

          // Double-tap to smoothly zoom in/out around the tapped word
          const now = Date.now();
          const prevTap = lastTapRef.current;
          if (prevTap && now - prevTap.time < 280 && Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 36) {
            lastTapRef.current = null;
            if (singleTapTimerRef.current !== null) {
              window.clearTimeout(singleTapTimerRef.current);
              singleTapTimerRef.current = null;
            }
            const nextZoom = zoomRef.current > 1.15 ? 1 : 2.0;
            animateZoomTo(nextZoom, e.clientX, e.clientY);
            return;
          }
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

          const clickX = e.clientX;
          if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = window.setTimeout(() => {
            singleTapTimerRef.current = null;
            if (viewMode === 'single' && zoomRef.current <= 1.05) {
              const rect = scrollContainerRef.current?.getBoundingClientRect();
              if (rect) {
                const relX = (clickX - rect.left) / rect.width;
                if (relX < 0.24 && currentPageRef.current > 1) {
                  goToPage(currentPageRef.current - 1);
                  return;
                }
                if (relX > 0.76 && currentPageRef.current < numPages) {
                  goToPage(currentPageRef.current + 1);
                  return;
                }
              }
            }
            setChromeVisible((v) => !v);
          }, 220);
        }}
        onTouchStart={(e) => {
          if (viewMode !== 'single' || e.touches.length !== 1 || pinchStateRef.current?.active) return;
          if (zoomRef.current > 1.05) return;
          touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          if (
            viewMode !== 'single' ||
            !touchStartRef.current ||
            e.changedTouches.length !== 1 ||
            pinchStateRef.current?.active ||
            Date.now() < ignoreClicksUntilRef.current
          ) {
            touchStartRef.current = null;
            return;
          }
          const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
          const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            if (dx < 0 && currentPage < numPages) goToPage(currentPage + 1);
            else if (dx > 0 && currentPage > 1) goToPage(currentPage - 1);
          }
        }}
      >
        {/* Sign-in Gate */}
        {loadingStage === 'auth' && (
          <div className="min-h-[68vh] flex flex-col items-center justify-center text-center gap-3.5 max-w-sm mx-auto px-4">
            <div className="w-12 h-12 rounded-full bg-[var(--brand)]/12 text-[var(--brand)] flex items-center justify-center">
              <AnimatedIcon icon={Lock} motion="wiggle" className="w-6 h-6" />
            </div>
            <h2 className="text-lg sm:text-xl font-display font-bold">
              {t.book.loginToRead}
            </h2>
            <div className="flex items-center gap-2.5 pt-1">
              <Button
                variant="primary"
                onClick={() => openAuthModal('signin')}
                icon={<AnimatedIcon icon={LogIn} motion="bounce" hoverOnly className="w-4 h-4" />}
              >
                {t.profile.login}
              </Button>
              <Button variant="ghost" onClick={onClose}>
                {t.reader.close}
              </Button>
            </div>
          </div>
        )}

        {/* Loading State */}
        {(loadingStage === 'ticket' || loadingStage === 'document') && (
          <div className="min-h-[68vh] flex flex-col items-center justify-center text-center gap-3.5 max-w-sm mx-auto px-4">
            <BookOpeningLoader size="lg" />
            <div className="flex flex-col gap-1">
              <p className="inline-flex items-center justify-center gap-1.5 text-sm font-display font-semibold">
                <AnimatedIcon
                  icon={loadingStage === 'ticket' ? KeyRound : BookOpen}
                  motion={loadingStage === 'ticket' ? 'wiggle' : 'flutter'}
                  className="w-4 h-4 text-[var(--brand)]"
                />
                <span>
                  {loadingStage === 'ticket'
                    ? lang === 'bn'
                      ? 'যাচাই হচ্ছে…'
                      : 'Checking…'
                    : lang === 'bn'
                    ? 'খুলছে…'
                    : 'Opening…'}
                </span>
              </p>
              <p className={`inline-flex items-center justify-center gap-1 text-xs ${palette.muted}`}>
                {usedDeviceCache ? (
                  <>
                    <Zap className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                    <span>{lang === 'bn' ? 'ক্যাশ থেকে দ্রুত লোড' : 'Loading from cache'}</span>
                  </>
                ) : book.size_bytes > 0 ? (
                  <>
                    <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{formatFileSize(book.size_bytes)}</span>
                  </>
                ) : null}
              </p>
            </div>
          </div>
        )}

        {/* Fatal Boot Error State */}
        {loadingStage === 'error' && fatalError && (
          <div className="min-h-[68vh] flex flex-col items-center justify-center text-center gap-3.5 max-w-md mx-auto px-4">
            <div className="w-12 h-12 rounded-full bg-[var(--danger-bg)] text-[var(--danger)] flex items-center justify-center">
              <AnimatedIcon icon={AlertTriangle} motion="wiggle" className="w-6 h-6" />
            </div>
            <h2 className="text-base sm:text-lg font-display font-bold">
              {t.states.errorTitle}
            </h2>
            <p className={`text-xs sm:text-sm leading-relaxed ${palette.muted}`}>
              {fatalError.message}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {fatalError.requiresAuth ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openAuthModal('signin')}
                  icon={<LogIn className="w-3.5 h-3.5" />}
                >
                  {t.profile.login}
                </Button>
              ) : !fatalError.isQuota ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  icon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  {t.states.retry}
                </Button>
              ) : null}
              {onRequestDownload && !fatalError.isQuota && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onRequestDownload}
                  icon={<Download className="w-3.5 h-3.5" />}
                >
                  {t.book.downloadPdf}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t.reader.close}
              </Button>
            </div>
          </div>
        )}

        {/* Ready — Vertical Continuous Scroll */}
        {loadingStage === 'ready' && pdfDoc && viewMode === 'scroll' && (
          <div
            ref={zoomStageRef}
            className={`block space-y-4 sm:space-y-5 ${isZoomed ? 'w-max min-w-full' : 'w-full'}`}
          >
            {Array.from({ length: numPages }, (_, idx) => {
              const pageNum = idx + 1;
              const shouldRender = Math.abs(pageNum - currentPage) <= RENDER_WINDOW;
              return (
                <LazyPdfPage
                  key={pageNum}
                  pdfDoc={pdfDoc}
                  pageNum={pageNum}
                  shouldRender={shouldRender}
                  displayWidth={displayWidth}
                  renderWidth={renderWidth}
                  isZoomed={isZoomed}
                  defaultAspectRatio={defaultAspectRatio}
                  theme={readerTheme}
                  invertInDark={invertInDark}
                  brightness={brightness}
                  lang={lang}
                  onRegisterRef={registerPageRef}
                />
              );
            })}
          </div>
        )}

        {/* Ready — Single Page Mode */}
        {loadingStage === 'ready' && pdfDoc && viewMode === 'single' && (
          <div
            ref={zoomStageRef}
            className={`block ${isZoomed ? 'w-max min-w-full' : 'w-full'}`}
          >
            <LazyPdfPage
              pdfDoc={pdfDoc}
              pageNum={currentPage}
              shouldRender
              displayWidth={displayWidth}
              renderWidth={renderWidth}
              isZoomed={isZoomed}
              defaultAspectRatio={defaultAspectRatio}
              theme={readerTheme}
              invertInDark={invertInDark}
              brightness={brightness}
              lang={lang}
              onRegisterRef={registerPageRef}
            />
          </div>
        )}
      </div>

      {/* Compact 1-tap Reset Zoom button when zoomed in with hidden chrome */}
      {loadingStage === 'ready' && isZoomed && !chromeVisible && (
        <button
          type="button"
          onClick={() => animateZoomTo(1)}
          aria-label={lang === 'bn' ? 'জুম রিসেট' : 'Reset zoom'}
          className={`fixed bottom-4 right-4 z-30 h-9 px-3 rounded-lg border shadow-md backdrop-blur-md flex items-center gap-1.5 text-xs font-mono tabular-nums font-medium cursor-pointer transition-opacity ${palette.panelBg} ${palette.border}`}
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--brand)]" />
          <span>{Math.round(zoom * 100)}%</span>
        </button>
      )}

      {/* Floating Bottom Reading Dock */}
      {loadingStage === 'ready' && numPages > 0 && (
        <footer
          className={`fixed bottom-3 sm:bottom-5 inset-x-0 z-30 px-3 sm:px-6 flex justify-center pointer-events-none transition-all duration-200 ${
            chromeVisible ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'
          }`}
        >
          <div
            className={`relative w-full max-w-2xl rounded-xl border backdrop-blur-md shadow-lg px-3 sm:px-4 py-2.5 flex flex-col gap-2 ${palette.barBg} ${palette.border} ${
              chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            {/* Floating Scrub Tooltip while dragging (prevents intermediate network thrashing) */}
            {scrubPage !== null && (
              <div
                className={`absolute -top-9 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md border text-[11px] font-mono tabular-nums shadow-md whitespace-nowrap ${palette.panelBg} ${palette.border}`}
              >
                {lang === 'bn'
                  ? `পৃষ্ঠা ${formatNumber(scrubPage)} · ${formatNumber(readPct)}%`
                  : `Page ${scrubPage} · ${readPct}%`}
              </div>
            )}

            {/* Scrubber Slider (commits jump on pointer/touch/key release!) */}
            <input
              type="range"
              min={1}
              max={numPages}
              value={activeDisplayPage}
              onChange={(e) => setScrubPage(Number(e.target.value))}
              onPointerUp={commitScrub}
              onPointerCancel={commitScrub}
              onTouchEnd={commitScrub}
              onKeyUp={commitScrub}
              onBlur={commitScrub}
              aria-label={t.reader.jumpToPage}
              className="w-full accent-[var(--brand)] h-1.5 cursor-pointer"
            />

            {/* Controls Row */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
                className={`min-h-[38px] px-2.5 sm:px-3 rounded-lg inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${palette.hoverBg}`}
                aria-label={lang === 'bn' ? 'পূর্ববর্তী পৃষ্ঠা' : 'Previous page'}
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">{lang === 'bn' ? 'পূর্ববর্তী' : 'Previous'}</span>
              </button>

              <div className="flex items-center gap-2 text-xs tabular-nums">
                <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={numPages}
                    value={scrubPage !== null ? String(scrubPage) : pageInput}
                    onChange={(e) => setPageInput(e.target.value)}
                    onBlur={() => {
                      const parsed = parseInt(pageInput, 10);
                      if (!isNaN(parsed) && parsed !== currentPage) goToPage(parsed);
                      else setPageInput(String(currentPage));
                    }}
                    aria-label={t.reader.jumpToPage}
                    className={`w-12 sm:w-14 text-center py-1 rounded-md border bg-transparent text-xs font-mono font-semibold focus:outline-hidden focus:border-[var(--brand)] ${palette.border}`}
                  />
                  <span className={`font-mono ${palette.muted}`}>/ {formatNumber(numPages)}</span>
                </form>

                <span className={`hidden sm:inline ${palette.muted}`} aria-hidden="true">
                  ·
                </span>
                <span className={`hidden sm:inline font-mono text-[11px] ${palette.muted}`}>
                  {formatNumber(readPct)}%
                </span>

                {progressSaved && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ok)]">
                    <Check className="w-3 h-3" />
                    <span className="hidden sm:inline">
                      {lang === 'bn' ? 'সংরক্ষিত' : 'Saved'}
                    </span>
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={currentPage >= numPages}
                onClick={() => goToPage(currentPage + 1)}
                className={`min-h-[38px] px-2.5 sm:px-3 rounded-lg inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${palette.hoverBg}`}
                aria-label={lang === 'bn' ? 'পরবর্তী পৃষ্ঠা' : 'Next page'}
              >
                <span className="hidden sm:inline">{lang === 'bn' ? 'পরবর্তী' : 'Next'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};
