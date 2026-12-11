/**
 * e-bookBd — Editorial Archival PDF Reading Room (PDFGate v4.9.1+)
 *
 * Core PDF Engine (preserved untouched):
 *  - ReadTicketManager + CachedStrictRangeTransport (ticket reuse, 1 MB aligned IndexedDB + RAM cache)
 *  - PdfRenderQueue (priority offscreen canvas rendering, native up to 3x DPR, mobile GPU limits)
 *  - ReaderViewport (true DOM virtualization, 60fps GPU pinch-zoom + simultaneous pan, double-tap zoom)
 *  - Instant URL (?page=) + sessionStorage resume with debounced POST /book/event sync
 *
 * Reading Room Features:
 *  - DB-saved Page Bookmarks & Normalized Area Highlights ("দাগানো পৃষ্ঠা") across scanned & text PDFs
 *  - Dual-page Book Spread mode (desktop >=768px), Scroll & Single Page modes
 *  - On-demand lazy In-Book Text Search, Screen Wake Lock, Session Reading Timer
 *  - Icon-first click-to-show header toolbar & double-click + warning confirmation on sensitive actions
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Download,
  FileText,
  Highlighter,
  Lightbulb,
  List,
  ListVideo,
  Lock,
  LogIn,
  Maximize2,
  Minimize2,
  Pencil,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScrollText,
  Search,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Trash2,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Book,
  NormalizedRect,
  PageMark,
  PageMarkColor,
  ReaderPlaylistContext,
} from '../../types';
import {
  CachedStrictRangeTransport,
  ReadTicketManager,
  classifyReaderError,
  getCleanReadRequest,
  readLocalPageHint,
  readUrlPageHint,
  syncReadingProgress,
  writeLocalPageHint,
  writeUrlPageHint,
  type ReaderConnectionState,
  type ReaderFatalError,
} from '../../api/readerTransport';
import {
  createPageHighlight,
  deletePageMark,
  getBookPageMarks,
  isBookmarked,
  setBookmark,
  updatePageMark,
  upsertPageBookmark,
} from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import {
  PDF_CACHE_CHUNK_SIZE,
  clearPdfCacheForBook,
  makePdfCacheKey,
} from '../../utils/pdfCache';
import { Button } from '../ui/Button';
import { BookReadOpeningStage } from '../ui/BookReadOpeningStage';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { PdfRenderQueue } from '../reader/PdfRenderQueue';
import { ReaderViewport, type ReaderViewportHandle } from '../reader/ReaderViewport';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_MARK_COLORS,
  PAGE_MARK_COLOR_TOKENS,
  PROGRESS_DEBOUNCE_MS,
  READER_THEMES,
  ZOOM_STEP,
  readSavedReaderTheme,
  type FitMode,
  type OutlineItem,
  type PageRotation,
  type ReaderTheme,
  type ViewMode,
} from '../reader/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfReaderScreenProps {
  book: Book;
  onClose: () => void;
  onRequestDownload?: () => void;
  playlist?: ReaderPlaylistContext | null;
  onSwitchPlaylistBook?: (nextIndex: number) => void;
}

type LoadingStage = 'auth' | 'ticket' | 'document' | 'ready' | 'error';
type TocTab = 'contents' | 'marks' | 'playlist';

interface TextSearchHit {
  page: number;
  snippet: string;
}

function formatDurationClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PdfReaderScreen: React.FC<PdfReaderScreenProps> = ({
  book,
  onClose,
  onRequestDownload,
  playlist = null,
  onSwitchPlaylistBook,
}) => {
  const { user, token, openAuthModal } = useAuth();
  const { t, lang, formatNumber } = useI18n();
  const { config } = useAppConfig();

  // Boot & error state
  const [loadingStage, setLoadingStage] = useState<LoadingStage>('ticket');
  const [openProgress, setOpenProgress] = useState<number>(0.06);
  const [isFirstPagePainted, setIsFirstPagePainted] = useState<boolean>(false);
  const [isOpeningOverlayVisible, setIsOpeningOverlayVisible] = useState<boolean>(true);
  const [isRevealingReader, setIsRevealingReader] = useState<boolean>(false);
  const [fatalError, setFatalError] = useState<ReaderFatalError | null>(null);
  const [inlineBanner, setInlineBanner] = useState<ReaderFatalError | null>(null);
  const [connectionState, setConnectionState] = useState<ReaderConnectionState>('idle');
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Active document + priority render queue
  const [renderQueue, setRenderQueue] = useState<PdfRenderQueue | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(book.pages || 0);
  const [initialStartPage, setInitialStartPage] = useState<number>(
    () => readUrlPageHint() || readLocalPageHint(book.id) || 1
  );
  const [currentPage, setCurrentPage] = useState<number>(
    () => readUrlPageHint() || readLocalPageHint(book.id) || 1
  );
  const [defaultAspectRatio, setDefaultAspectRatio] = useState<number>(1.414);

  // Navigation & UI overlays
  const [scrubPage, setScrubPage] = useState<number | null>(null);
  const [pageInput, setPageInput] = useState<string>(() =>
    String(readUrlPageHint() || readLocalPageHint(book.id) || 1)
  );
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [isTocOpen, setIsTocOpen] = useState<boolean>(false);
  const [tocTab, setTocTab] = useState<TocTab>('contents');
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [chromeVisible, setChromeVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [bookmarked, setBookmarked] = useState<boolean>(false);
  const [progressSaved, setProgressSaved] = useState<boolean>(false);

  // Page Marks ("দাগানো পৃষ্ঠা") & Highlight Mode state
  const [pageMarks, setPageMarks] = useState<PageMark[]>([]);
  const [highlightMode, setHighlightMode] = useState<boolean>(false);
  const [activeHighlightColor, setActiveHighlightColor] = useState<PageMarkColor>('amber');
  const [isPageMarkOpen, setIsPageMarkOpen] = useState<boolean>(false);
  const [markPopoverPage, setMarkPopoverPage] = useState<number>(currentPage);
  const [markDraftColor, setMarkDraftColor] = useState<PageMarkColor>('amber');
  const [markDraftNote, setMarkDraftNote] = useState<string>('');
  const [savingMark, setSavingMark] = useState<boolean>(false);
  const [selectedHighlight, setSelectedHighlight] = useState<PageMark | null>(null);
  const [highlightNoteDraft, setHighlightNoteDraft] = useState<string>('');
  const [marksFilterType, setMarksFilterType] = useState<'all' | 'bookmark' | 'highlight'>('all');
  const [marksFilterColor, setMarksFilterColor] = useState<PageMarkColor | 'all'>('all');
  const [editingDrawerMarkId, setEditingDrawerMarkId] = useState<string | null>(null);
  const [editingDrawerNote, setEditingDrawerNote] = useState<string>('');
  const [marksFeedback, setMarksFeedback] = useState<string | null>(null);

  // Sensitive double-click + warning confirmation state
  const { isArmed, trigger: triggerDoubleClick, onDoubleClick: fireDoubleClick, reset: resetDoubleClick } =
    useDoubleClickConfirm();
  const [pendingDeleteMark, setPendingDeleteMark] = useState<PageMark | null>(null);
  const [deletingMarkBusy, setDeletingMarkBusy] = useState<boolean>(false);
  const [pendingResetRotations, setPendingResetRotations] = useState<boolean>(false);

  // In-Book Text Search state
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [searchScannedPages, setSearchScannedPages] = useState<number>(0);
  const [searchResults, setSearchResults] = useState<TextSearchHit[]>([]);
  const [searchNoTextLayer, setSearchNoTextLayer] = useState<boolean>(false);
  const searchCancelRef = useRef<boolean>(false);

  // Screen Wake Lock & Session Timer
  const [wakeLockEnabled, setWakeLockEnabled] = useState<boolean>(false);
  const wakeLockSentinelRef = useRef<any>(null);
  const [sessionSeconds, setSessionSeconds] = useState<number>(0);

  // Reading preferences (persisted in localStorage)
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(readSavedReaderTheme);
  const [invertInDark, setInvertInDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ebookbd_reader_invert') !== '0';
    } catch {
      return true;
    }
  });
  const [brightness, setBrightness] = useState<number>(() => {
    try {
      const v = parseFloat(localStorage.getItem('ebookbd_reader_brightness') || '1');
      return Number.isFinite(v) && v >= 0.55 && v <= 1 ? v : 1;
    } catch {
      return 1;
    }
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem('ebookbd_reader_view');
      if (saved === 'single' || saved === 'spread' || saved === 'scroll') return saved;
      return 'scroll';
    } catch {
      return 'scroll';
    }
  });
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [zoom, setZoom] = useState<number>(1);
  const [sliderZoom, setSliderZoom] = useState<number | null>(null);
  const [rotation, setRotation] = useState<PageRotation>(0);
  const [pageRotations, setPageRotations] = useState<Record<number, PageRotation>>(() => {
    try {
      const raw = localStorage.getItem(`ebookbd_reader_rot_${book.id}`);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, number>;
      const clean: Record<number, PageRotation> = {};
      for (const [k, v] of Object.entries(parsed || {})) {
        const p = parseInt(k, 10);
        if (p >= 1 && (v === 90 || v === 180 || v === 270)) {
          clean[p] = v;
        }
      }
      return clean;
    } catch {
      return {};
    }
  });
  const [rotateTargetInput, setRotateTargetInput] = useState<string>(() =>
    String(readUrlPageHint() || readLocalPageHint(book.id) || 1)
  );

  // Refs
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<ReaderViewportHandle | null>(null);
  const ticketManagerRef = useRef<ReadTicketManager | null>(null);
  const tokenRef = useRef<string | null>(token || null);
  tokenRef.current = token || null;
  const langRef = useRef<'bn' | 'en'>(lang);
  langRef.current = lang;
  const bookRef = useRef<Book>(book);
  bookRef.current = book;
  const configRef = useRef(config);
  configRef.current = config;
  const [resolvedMeta, setResolvedMeta] = useState<{ title?: string; size_bytes?: number }>({});
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;
  const scrubPageRef = useRef<number | null>(null);
  scrubPageRef.current = scrubPage;
  const lastReportedPageRef = useRef<number>(0);
  const isSettingsOpenRef = useRef<boolean>(isSettingsOpen);
  isSettingsOpenRef.current = isSettingsOpen;
  const isPageMarkOpenRef = useRef<boolean>(isPageMarkOpen);
  isPageMarkOpenRef.current = isPageMarkOpen;
  const isSearchOpenRef = useRef<boolean>(isSearchOpen);
  isSearchOpenRef.current = isSearchOpen;
  const selectedHighlightRef = useRef<PageMark | null>(selectedHighlight);
  selectedHighlightRef.current = selectedHighlight;

  const palette = READER_THEMES[readerTheme];
  const isZoomed = zoom > 1.01;
  const displayPage = scrubPage ?? currentPage;
  const progressPct = numPages > 0 ? Math.min(100, Math.max(0, (displayPage / numPages) * 100)) : 0;

  const showMarkNotice = useCallback((msg: string) => {
    setMarksFeedback(msg);
    window.setTimeout(() => {
      setMarksFeedback((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  // Derived page mark maps for fast rendering & scrubber ticks
  const { bookmarksByPage, highlightsByPage, scrubberTickPages } = useMemo(() => {
    const bmMap: Record<number, PageMark> = {};
    const hlMap: Record<number, PageMark[]> = {};
    const tickMap = new Map<number, PageMarkColor>();
    for (const m of pageMarks) {
      if (m.mark_type === 'bookmark') {
        bmMap[m.page_number] = m;
        tickMap.set(m.page_number, m.color);
      } else {
        if (!hlMap[m.page_number]) hlMap[m.page_number] = [];
        hlMap[m.page_number].push(m);
        if (!tickMap.has(m.page_number)) {
          tickMap.set(m.page_number, m.color);
        }
      }
    }
    const ticks = Array.from(tickMap.entries())
      .map(([page, color]) => ({ page, color }))
      .sort((a, b) => a.page - b.page);
    return { bookmarksByPage: bmMap, highlightsByPage: hlMap, scrubberTickPages: ticks };
  }, [pageMarks]);

  const currentPageBookmark = bookmarksByPage[currentPage] || null;

  const filteredDrawerMarks = useMemo(() => {
    return pageMarks
      .filter((m) => (marksFilterType === 'all' ? true : m.mark_type === marksFilterType))
      .filter((m) => (marksFilterColor === 'all' ? true : m.color === marksFilterColor))
      .slice()
      .sort((a, b) => a.page_number - b.page_number || a.created_at.localeCompare(b.created_at));
  }, [pageMarks, marksFilterType, marksFilterColor]);

  // Lock background page scroll while reader is open
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
    };
  }, []);

  // Session reading elapsed timer (counts while reader ready & tab visible)
  useEffect(() => {
    if (loadingStage !== 'ready') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setSessionSeconds((s) => s + 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loadingStage]);

  // Screen Wake Lock lifecycle
  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockSentinelRef.current) {
        await wakeLockSentinelRef.current.release();
        wakeLockSentinelRef.current = null;
      }
    } catch {
      wakeLockSentinelRef.current = null;
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      const nav = navigator as any;
      if (!nav?.wakeLock?.request) return false;
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockSentinelRef.current = sentinel;
      sentinel.addEventListener?.('release', () => {
        wakeLockSentinelRef.current = null;
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  useEffect(() => {
    if (!wakeLockEnabled) {
      releaseWakeLock();
      return;
    }
    requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && wakeLockEnabled) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      releaseWakeLock();
    };
  }, [wakeLockEnabled, requestWakeLock, releaseWakeLock]);

  // Persist reading preferences
  useEffect(() => {
    try {
      localStorage.setItem('ebookbd_reader_theme', readerTheme);
      localStorage.setItem('ebookbd_reader_invert', invertInDark ? '1' : '0');
      localStorage.setItem('ebookbd_reader_brightness', String(brightness));
      localStorage.setItem('ebookbd_reader_view', viewMode);
    } catch {}
  }, [readerTheme, invertInDark, brightness, viewMode]);

  // Persist per-book page rotations
  useEffect(() => {
    try {
      const key = `ebookbd_reader_rot_${book.id}`;
      if (Object.keys(pageRotations).length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(pageRotations));
      }
    } catch {}
  }, [book.id, pageRotations]);

  // Keep target page input synced to currentPage when user turns pages
  useEffect(() => {
    setRotateTargetInput(String(currentPage));
  }, [currentPage]);

  // Load Supabase library bookmark & DB-saved page marks
  useEffect(() => {
    if (!user?.id) {
      setBookmarked(false);
      setPageMarks([]);
      return;
    }
    let active = true;
    isBookmarked(user.id, book.id)
      .then((val) => active && setBookmarked(val))
      .catch(() => {});
    getBookPageMarks(user.id, book.id)
      .then((marks) => active && setPageMarks(marks))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, book.id]);

  // Detect native Fullscreen API support
  const fullscreenSupported =
    typeof document !== 'undefined' &&
    Boolean(
      document.fullscreenEnabled ??
        (document as any).webkitFullscreenEnabled ??
        document.documentElement?.requestFullscreen ??
        (document.documentElement as any)?.webkitRequestFullscreen
    );

  // Fullscreen listener (standard + webkit)
  useEffect(() => {
    const onFs = () => {
      const active = Boolean(
        document.fullscreenElement || (document as any).webkitFullscreenElement
      );
      setIsFullscreen(active);
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if ((document as any).webkitFullscreenElement) {
        try {
          (document as any).webkitExitFullscreen?.();
        } catch {}
      }
    };
  }, []);

  // Network & wake-from-sleep ticket renewal
  useEffect(() => {
    const onOnline = () => {
      setConnectionState('idle');
      setInlineBanner((prev) => (prev?.status === 0 ? null : prev));
      ticketManagerRef.current?.refreshIfNeeded();
    };
    const onOffline = () => setConnectionState('offline');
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

  // Boot pipeline: Ticket (reused from sessionStorage) -> Strict-Range Transport -> PDF.js -> Priority Queue
  useEffect(() => {
    if (!user || !token) {
      setLoadingStage('auth');
      return;
    }

    let cancelled = false;
    const stageState: { current: LoadingStage } = { current: 'ticket' };
    let activeDoc: PDFDocumentProxy | null = null;
    let activeQueue: PdfRenderQueue | null = null;
    let activeTransport: CachedStrictRangeTransport | null = null;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

    const curBook = bookRef.current;
    const curConfig = configRef.current;

    const ticketManager = new ReadTicketManager({
      userId: user.id,
      bookId: curBook.id,
      requireTurnstile: Boolean(curConfig.turnstile_download),
      turnstileSitekey: curConfig.turnstile_sitekey || '',
      getFallbackToken: () => tokenRef.current,
      onRefreshStateChange: (refreshing) => {
        if (!cancelled) setConnectionState(refreshing ? 'refreshing' : 'idle');
      },
    });
    ticketManagerRef.current = ticketManager;

    (async () => {
      try {
        stageState.current = 'ticket';
        setLoadingStage('ticket');
        setOpenProgress(0.08);
        setIsFirstPagePainted(false);
        setIsRevealingReader(false);
        setIsOpeningOverlayVisible(true);
        setFatalError(null);
        setInlineBanner(null);
        setRenderQueue(null);
        pdfDocRef.current = null;
        setOutline([]);
        setResolvedMeta({});

        let currentProg = 0.08;
        let chunkLoadedBytes = 0;
        const advanceProgress = (next: number) => {
          if (cancelled) return;
          const clamped = Math.min(0.94, Math.max(0, next));
          if (clamped > currentProg) {
            currentProg = clamped;
            setOpenProgress(clamped);
          }
        };

        advanceProgress(0.14);
        const ticket = await ticketManager.acquire(reloadNonce > 0);
        if (cancelled) return;
        advanceProgress(0.28);

        let resolvedSize = ticket.size_bytes || bookRef.current.size_bytes || 0;
        const resolvedSha = ticket.sha256 || bookRef.current.sha256 || 'default';
        const resolvedTitle = ticket.title || bookRef.current.title;
        const resolvedAuthor = ticket.author || bookRef.current.author || '';
        const resolvedTtl = ticket.device_cache_sec ?? configRef.current.device_cache_sec ?? 604800;
        const maxChunkBytes =
          ticket.max_chunk_bytes || (configRef.current.read.max_chunk_mb || 2) * 1024 * 1024;
        const readerRangeChunkSize = Math.min(1048576, ticket.max_chunk_bytes || 1048576);
        const cacheKey = makePdfCacheKey(curBook.id, resolvedSha);
        const cleanReadReq = getCleanReadRequest(ticket, curBook.id);

        if (resolvedSize <= 0 && cleanReadReq.url) {
          try {
            const probeRes = await fetch(cleanReadReq.url, {
              headers: {
                ...cleanReadReq.ticketHeaders,
                Range: 'bytes=0-0',
              },
            });
            await probeRes.body?.cancel().catch(() => {});
            if (probeRes.status === 403 || probeRes.status === 404) {
              clearPdfCacheForBook(curBook.id, resolvedSha).catch(() => {});
            }
            const cr = probeRes.headers.get('Content-Range');
            const totalFromCr = cr && cr.includes('/') ? Number(cr.split('/').pop()) : 0;
            const cl = Number(probeRes.headers.get('Content-Length') || 0);
            if (probeRes.status === 206 && Number.isFinite(totalFromCr) && totalFromCr > 0) {
              resolvedSize = totalFromCr;
            } else if (probeRes.ok && Number.isFinite(cl) && cl > 0) {
              resolvedSize = cl;
            }
          } catch {}
          if (cancelled) return;
        }

        setResolvedMeta({
          title: resolvedTitle || undefined,
          size_bytes: resolvedSize > 0 ? resolvedSize : undefined,
        });

        stageState.current = 'document';
        setLoadingStage('document');
        advanceProgress(0.34);

        if (resolvedSize > 0) {
          activeTransport = new CachedStrictRangeTransport({
            totalLength: resolvedSize,
            cacheKey,
            bookMeta: {
              bookId: curBook.id,
              sha256: resolvedSha,
              title: resolvedTitle,
              author: resolvedAuthor,
              sizeBytes: resolvedSize,
              ttlSec: resolvedTtl,
            },
            maxChunkBytes,
            ticketManager,
            onCacheActivity: (cachedDelta, fromCache) => {
              if (cancelled || stageState.current !== 'document') return;
              const delta =
                cachedDelta > 0
                  ? cachedDelta
                  : fromCache
                  ? PDF_CACHE_CHUNK_SIZE
                  : PDF_CACHE_CHUNK_SIZE * 0.5;
              chunkLoadedBytes += delta;
              const expectedBootBytes = Math.min(
                resolvedSize,
                Math.max(PDF_CACHE_CHUNK_SIZE * 2, resolvedSize * 0.18)
              );
              const frac = Math.min(1, chunkLoadedBytes / Math.max(1, expectedBootBytes));
              advanceProgress(0.34 + frac * 0.48);
            },
            onConnectionState: (state) => {
              if (!cancelled) setConnectionState(state);
            },
            onFatalError: (err) => {
              if (cancelled) return;
              const classified = classifyReaderError(err, langRef.current);
              if (stageState.current !== 'ready') {
                stageState.current = 'error';
                setFatalError(classified);
                setLoadingStage('error');
                activeTransport?.abort();
                loadingTask?.destroy().catch(() => {});
              } else {
                setInlineBanner(classified);
              }
            },
          });

          loadingTask = pdfjsLib.getDocument({
            range: activeTransport,
            rangeChunkSize: readerRangeChunkSize,
            disableAutoFetch: true,
            disableStream: true,
          });
        } else {
          loadingTask = pdfjsLib.getDocument({
            url: cleanReadReq.url || ticket.url,
            ...(Object.keys(cleanReadReq.ticketHeaders).length > 0
              ? { httpHeaders: cleanReadReq.ticketHeaders }
              : {}),
            ...(ticket.size_bytes ? { length: ticket.size_bytes } : {}),
            rangeChunkSize: readerRangeChunkSize,
            disableAutoFetch: true,
            disableStream: true,
          } as Parameters<typeof pdfjsLib.getDocument>[0]);
        }

        loadingTask.onProgress = ({ loaded, total }: { loaded: number; total?: number }) => {
          if (cancelled || stageState.current !== 'document') return;
          const denom = total && total > 0 ? total : resolvedSize;
          if (denom > 0 && loaded > 0) {
            const frac = Math.min(1, loaded / denom);
            advanceProgress(0.34 + frac * 0.48);
          }
        };

        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy().catch(() => {});
          return;
        }
        advanceProgress(0.88);

        activeDoc = doc;
        pdfDocRef.current = doc;

        const preferred = readUrlPageHint() || ticket.last_page || readLocalPageHint(curBook.id) || 1;
        const startPage = Math.max(1, Math.min(doc.numPages, preferred));

        let probedAspect = 1.414;
        try {
          const targetPage = await doc.getPage(startPage);
          const vp = targetPage.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0) {
            probedAspect = vp.height / vp.width;
          }
        } catch {}

        if (cancelled) return;

        activeQueue = new PdfRenderQueue(doc);
        writeLocalPageHint(curBook.id, startPage);
        writeUrlPageHint(curBook.id, startPage);
        lastReportedPageRef.current = ticket.last_page || startPage;

        setDefaultAspectRatio(probedAspect);
        setNumPages(doc.numPages);
        setInitialStartPage(startPage);
        setCurrentPage(startPage);
        setPageInput(String(startPage));
        setRenderQueue(activeQueue);
        setOpenProgress(1);
        stageState.current = 'ready';
        setLoadingStage('ready');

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
                  if (typeof dest === 'string') dest = await doc.getDestination(dest);
                  if (Array.isArray(dest) && dest[0]) {
                    pageNumber = (await doc.getPageIndex(dest[0])) + 1;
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
            if (!cancelled && flat.length > 0) setOutline(flat);
          })
          .catch(() => {});
      } catch (err) {
        if (cancelled || stageState.current === 'error') return;
        stageState.current = 'error';
        setFatalError(classifyReaderError(err, langRef.current));
        setLoadingStage('error');
      }
    })();

    return () => {
      cancelled = true;
      searchCancelRef.current = true;
      pdfDocRef.current = null;
      activeQueue?.dispose();
      ticketManager.dispose();
      if (ticketManagerRef.current === ticketManager) ticketManagerRef.current = null;
      activeTransport?.abort();
      activeDoc?.cleanup().catch(() => {});
      loadingTask?.destroy().catch(() => {});
    };
  }, [book.id, user?.id, Boolean(token), reloadNonce]);

  // Immediate sessionStorage + URL (?page=) persistence + debounced POST /book/event sync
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
        window.setTimeout(() => setProgressSaved(false), 1600);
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
    if (scrubPage === null) setPageInput(String(currentPage));
  }, [currentPage, scrubPage]);

  // Navigation helpers
  const goToPage = useCallback(
    (target: number, smooth = false) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.floor(target)));
      setCurrentPage(clamped);
      writeLocalPageHint(book.id, clamped);
      writeUrlPageHint(book.id, clamped);
      viewportRef.current?.scrollToPage(clamped, smooth);
    },
    [numPages, book.id]
  );

  const stepPage = useCallback(
    (dir: 1 | -1) => {
      if (viewMode === 'spread' && typeof window !== 'undefined' && window.innerWidth >= 768) {
        if (dir === 1) {
          const next = currentPage === 1 ? 2 : currentPage % 2 === 0 ? currentPage + 2 : currentPage + 1;
          goToPage(Math.min(numPages, next), false);
        } else {
          if (currentPage <= 2) {
            goToPage(1, false);
          } else {
            const left = currentPage % 2 === 0 ? currentPage : currentPage - 1;
            goToPage(Math.max(1, left - 2), false);
          }
        }
        return;
      }
      goToPage(currentPage + dir, viewMode === 'scroll');
    },
    [currentPage, numPages, viewMode, goToPage]
  );

  const handleViewportPageChange = useCallback((page: number) => {
    setCurrentPage(page);
  }, []);

  const handleToggleChrome = useCallback(() => {
    setChromeVisible((v) => !v);
  }, []);

  const handleDismissPopovers = useCallback((): boolean => {
    let closed = false;
    if (isSettingsOpenRef.current) {
      setIsSettingsOpen(false);
      closed = true;
    }
    if (isPageMarkOpenRef.current) {
      setIsPageMarkOpen(false);
      closed = true;
    }
    if (isSearchOpenRef.current) {
      setIsSearchOpen(false);
      closed = true;
    }
    if (selectedHighlightRef.current) {
      setSelectedHighlight(null);
      closed = true;
    }
    return closed;
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const target = rootRef.current || document.documentElement;
    if (!target) return;
    const active = Boolean(
      document.fullscreenElement || (document as any).webkitFullscreenElement
    );
    if (active) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if ((document as any).webkitExitFullscreen) (document as any).webkitExitFullscreen();
      } catch {}
      return;
    }

    setIsSettingsOpen(false);
    setIsTocOpen(false);
    setIsPageMarkOpen(false);
    setIsSearchOpen(false);
    try {
      if (target.requestFullscreen) {
        try {
          await target.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await target.requestFullscreen();
        }
      } else if ((target as any).webkitRequestFullscreen) {
        (target as any).webkitRequestFullscreen();
      }
      setChromeVisible(false);
    } catch {
      setChromeVisible(false);
    }
  }, []);

  const rotatePage = useCallback(
    (pageNum: number, delta: 90 | 270 = 90) => {
      const clamped = Math.max(1, Math.min(Math.max(1, numPages), Math.floor(pageNum)));
      setPageRotations((prev) => {
        const nextVal = (((prev[clamped] || 0) + delta) % 360) as PageRotation;
        if (nextVal === 0) {
          const copy = { ...prev };
          delete copy[clamped];
          return copy;
        }
        return { ...prev, [clamped]: nextVal };
      });
    },
    [numPages]
  );

  const rotateAllPages = useCallback(() => {
    setRotation((r) => (((r + 90) % 360) as PageRotation));
  }, []);

  const confirmResetAllRotations = useCallback(() => {
    setRotation(0);
    setPageRotations({});
    setPendingResetRotations(false);
  }, []);

  const commitScrub = useCallback(() => {
    const pending = scrubPageRef.current;
    if (pending !== null) {
      scrubPageRef.current = null;
      setScrubPage(null);
      goToPage(pending, false);
    }
  }, [goToPage]);

  // Page Bookmark & Highlight Handlers
  const openPageMarkEditor = useCallback(
    async (pageNum: number) => {
      if (!user?.id) {
        openAuthModal('signin');
        return;
      }
      setIsSettingsOpen(false);
      setIsSearchOpen(false);
      setSelectedHighlight(null);

      const existing = bookmarksByPage[pageNum] || null;
      setMarkPopoverPage(pageNum);
      setMarkDraftColor(existing?.color || activeHighlightColor);
      setMarkDraftNote(existing?.note || '');
      setIsPageMarkOpen(true);

      // Quick-save bookmark immediately if not yet bookmarked on this page
      if (!existing) {
        const tempId = `temp-bm-${pageNum}`;
        const now = new Date().toISOString();
        const optimistic: PageMark = {
          id: tempId,
          user_id: user.id,
          book_id: book.id,
          page_number: pageNum,
          mark_type: 'bookmark',
          color: activeHighlightColor,
          note: null,
          rect: null,
          created_at: now,
          updated_at: now,
        };
        setPageMarks((prev) => [...prev, optimistic]);
        try {
          const saved = await upsertPageBookmark(user.id, book.id, pageNum, activeHighlightColor, null);
          setPageMarks((prev) => prev.map((m) => (m.id === tempId ? saved : m)));
          showMarkNotice(t.reader.markSavedNotice);
        } catch {
          setPageMarks((prev) => prev.filter((m) => m.id !== tempId));
        }
      }
    },
    [user?.id, openAuthModal, bookmarksByPage, activeHighlightColor, book.id, showMarkNotice, t.reader.markSavedNotice]
  );

  const handleSavePageBookmarkDraft = async () => {
    if (!user?.id) return;
    setSavingMark(true);
    try {
      const saved = await upsertPageBookmark(
        user.id,
        book.id,
        markPopoverPage,
        markDraftColor,
        markDraftNote
      );
      setPageMarks((prev) => {
        const idx = prev.findIndex(
          (m) => m.mark_type === 'bookmark' && m.page_number === markPopoverPage
        );
        if (idx >= 0) {
          const copy = prev.slice();
          copy[idx] = saved;
          return copy;
        }
        return [...prev, saved];
      });
      setIsPageMarkOpen(false);
      showMarkNotice(t.reader.markSavedNotice);
    } catch {
      showMarkNotice(lang === 'bn' ? 'সংরক্ষণ করা যায়নি' : 'Could not save mark');
    } finally {
      setSavingMark(false);
    }
  };

  const handleCreateHighlight = useCallback(
    async (pageNum: number, rect: NormalizedRect) => {
      if (!user?.id) {
        openAuthModal('signin');
        return;
      }
      const tempId = `temp-hl-${Date.now()}`;
      const now = new Date().toISOString();
      const optimistic: PageMark = {
        id: tempId,
        user_id: user.id,
        book_id: book.id,
        page_number: pageNum,
        mark_type: 'highlight',
        color: activeHighlightColor,
        note: null,
        rect,
        created_at: now,
        updated_at: now,
      };
      setPageMarks((prev) => [...prev, optimistic]);
      try {
        const saved = await createPageHighlight(
          user.id,
          book.id,
          pageNum,
          activeHighlightColor,
          rect,
          null
        );
        setPageMarks((prev) => prev.map((m) => (m.id === tempId ? saved : m)));
        setSelectedHighlight(saved);
        setHighlightNoteDraft(saved.note || '');
        showMarkNotice(t.reader.markSavedNotice);
      } catch {
        setPageMarks((prev) => prev.filter((m) => m.id !== tempId));
        showMarkNotice(lang === 'bn' ? 'হাইলাইট সেভ হয়নি' : 'Could not save highlight');
      }
    },
    [user?.id, openAuthModal, book.id, activeHighlightColor, showMarkNotice, t.reader.markSavedNotice, lang]
  );

  const handleSelectMark = useCallback((mark: PageMark) => {
    setIsPageMarkOpen(false);
    setIsSettingsOpen(false);
    setIsSearchOpen(false);
    setSelectedHighlight(mark);
    setHighlightNoteDraft(mark.note || '');
  }, []);

  const handleSaveSelectedHighlight = async (nextColor?: PageMarkColor) => {
    if (!user?.id || !selectedHighlight) return;
    const colorToSave = nextColor ?? selectedHighlight.color;
    setSavingMark(true);
    try {
      const updated = await updatePageMark(user.id, book.id, selectedHighlight.id, {
        color: colorToSave,
        note: highlightNoteDraft,
      });
      setPageMarks((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setSelectedHighlight(updated);
      if (nextColor === undefined) {
        setSelectedHighlight(null);
      }
      showMarkNotice(t.reader.markSavedNotice);
    } catch {
      showMarkNotice(lang === 'bn' ? 'আপডেট ব্যর্থ হয়েছে' : 'Update failed');
    } finally {
      setSavingMark(false);
    }
  };

  const handleSaveDrawerNote = async (mark: PageMark) => {
    if (!user?.id) return;
    try {
      const updated = await updatePageMark(user.id, book.id, mark.id, {
        note: editingDrawerNote,
      });
      setPageMarks((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingDrawerMarkId(null);
      showMarkNotice(t.reader.markSavedNotice);
    } catch {
      showMarkNotice(lang === 'bn' ? 'নোট সেভ হয়নি' : 'Failed to save note');
    }
  };

  const handleConfirmDeleteMark = async () => {
    if (!user?.id || !pendingDeleteMark) return;
    const target = pendingDeleteMark;
    setDeletingMarkBusy(true);
    try {
      await deletePageMark(user.id, book.id, target.id);
      setPageMarks((prev) => prev.filter((m) => m.id !== target.id));
      if (selectedHighlight?.id === target.id) setSelectedHighlight(null);
      if (isPageMarkOpen && target.mark_type === 'bookmark' && target.page_number === markPopoverPage) {
        setIsPageMarkOpen(false);
      }
      setPendingDeleteMark(null);
      showMarkNotice(t.reader.markDeletedNotice);
    } catch {
      showMarkNotice(lang === 'bn' ? 'মুছে ফেলা যায়নি' : 'Could not delete mark');
    } finally {
      setDeletingMarkBusy(false);
    }
  };

  // On-demand chunked PDF text search
  const handleRunSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const doc = pdfDocRef.current;
    const cleanQ = searchTerm.trim().toLowerCase();
    if (!doc || !cleanQ) return;

    searchCancelRef.current = true;
    await new Promise((r) => setTimeout(r, 0));
    searchCancelRef.current = false;

    setSearching(true);
    setSearchResults([]);
    setSearchScannedPages(0);
    setSearchNoTextLayer(false);

    let totalItemsObserved = 0;
    const hits: TextSearchHit[] = [];

    try {
      for (let p = 1; p <= doc.numPages; p++) {
        if (searchCancelRef.current || pdfDocRef.current !== doc) return;
        try {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          const items = tc.items as Array<{ str?: string }>;
          totalItemsObserved += items.length;
          const fullText = items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
          const lower = fullText.toLowerCase();
          const idx = lower.indexOf(cleanQ);
          if (idx !== -1) {
            const start = Math.max(0, idx - 34);
            const end = Math.min(fullText.length, idx + cleanQ.length + 52);
            const prefix = start > 0 ? '…' : '';
            const suffix = end < fullText.length ? '…' : '';
            hits.push({
              page: p,
              snippet: `${prefix}${fullText.slice(start, end)}${suffix}`,
            });
            setSearchResults([...hits]);
          }
        } catch {
          // Skip transient page extraction errors
        }
        setSearchScannedPages(p);
        if (p % 8 === 0) {
          await new Promise((r) => setTimeout(r, 8));
        }
        if (hits.length >= 60) break;
      }
      if (!searchCancelRef.current && totalItemsObserved === 0) {
        setSearchNoTextLayer(true);
      }
    } finally {
      if (!searchCancelRef.current) setSearching(false);
    }
  };

  const handleToggleLibraryBookmark = async () => {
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
    if (!isNaN(parsed)) goToPage(parsed, false);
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') {
          (e.target as HTMLElement).blur();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (pendingDeleteMark) setPendingDeleteMark(null);
        else if (pendingResetRotations) setPendingResetRotations(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isPageMarkOpen) setIsPageMarkOpen(false);
        else if (isSearchOpen) {
          searchCancelRef.current = true;
          setSearching(false);
          setIsSearchOpen(false);
        } else if (selectedHighlight) setSelectedHighlight(null);
        else if (isTocOpen) setIsTocOpen(false);
        else if (highlightMode) setHighlightMode(false);
        else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        stepPage(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        stepPage(-1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        viewportRef.current?.animateZoomTo(zoom + ZOOM_STEP);
      } else if (e.key === '-') {
        e.preventDefault();
        viewportRef.current?.animateZoomTo(zoom - ZOOM_STEP);
      } else if (e.key === '0') {
        e.preventDefault();
        viewportRef.current?.animateZoomTo(1);
      } else if (e.key.toLowerCase() === 'r' && loadingStage === 'ready') {
        if (e.shiftKey) rotateAllPages();
        else rotatePage(currentPageRef.current, 90);
      } else if (e.key.toLowerCase() === 't' && loadingStage === 'ready') {
        setIsTocOpen((v) => !v);
        setIsSettingsOpen(false);
      } else if (e.key.toLowerCase() === 'f' && loadingStage === 'ready') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    stepPage,
    onClose,
    pendingDeleteMark,
    pendingResetRotations,
    isSettingsOpen,
    isPageMarkOpen,
    isSearchOpen,
    selectedHighlight,
    isTocOpen,
    highlightMode,
    loadingStage,
    zoom,
    rotatePage,
    rotateAllPages,
    toggleFullscreen,
  ]);

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-50 h-dvh w-full flex flex-col select-none transition-colors duration-200 ${palette.bg} ${palette.ink}`}
    >
      {/* Persistent 2px hairline reading progress bar */}
      {loadingStage === 'ready' && numPages > 0 && (
        <div
          className={`fixed top-0 inset-x-0 z-50 h-[2px] bg-black/8 dark:bg-white/8 pointer-events-none transition-opacity duration-500 ${
            isRevealingReader || !isOpeningOverlayVisible ? 'opacity-100' : 'opacity-0'
          }`}
          aria-hidden="true"
        >
          <div
            className="h-full bg-[var(--brand)] transition-[width] duration-150 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Editorial Reading Room Top Chrome Bar */}
      <header
        className={`fixed top-0 inset-x-0 z-30 h-14 px-2 sm:px-4 border-b backdrop-blur-md flex items-center justify-between gap-1.5 sm:gap-2 transition-transform duration-200 ${palette.barBg} ${palette.border} ${
          chromeVisible || loadingStage !== 'ready' ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onClose}
            aria-label={t.reader.close}
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${palette.hoverBg}`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-display font-bold truncate leading-tight">
              {resolvedMeta.title || book.title}
            </h1>
            <div className="flex items-center gap-1.5 min-w-0">
              {loadingStage === 'ready' && numPages > 0 && (
                <p
                  className={`text-[11px] font-mono tabular-nums truncate transition-opacity duration-500 ${palette.muted} ${
                    isRevealingReader || !isOpeningOverlayVisible ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  {formatNumber(displayPage)}/{formatNumber(numPages)} · {formatNumber(Math.round(progressPct))}%
                  {isZoomed ? ` · ${Math.round((sliderZoom ?? zoom) * 100)}%` : ''}
                </p>
              )}
              {loadingStage === 'ready' && sessionSeconds >= 5 && (
                <span
                  className={`hidden md:inline-flex items-center gap-1 text-[11px] font-mono tabular-nums shrink-0 ${palette.muted}`}
                  title={t.reader.sessionTimeLabel}
                >
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{formatDurationClock(sessionSeconds)}</span>
                </span>
              )}
              {progressSaved && (
                <span className="inline-flex items-center gap-0.5 text-[var(--brand)] shrink-0">
                  <Check className="w-3 h-3" />
                </span>
              )}
              {playlist && playlist.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTocTab('playlist');
                    setIsTocOpen(true);
                    setIsSettingsOpen(false);
                  }}
                  className={`hidden lg:inline-flex items-center gap-1 text-[11px] font-medium truncate hover:underline cursor-pointer ${palette.muted}`}
                >
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[140px]">{playlist.collection.name}</span>
                  <span className="font-mono tabular-nums shrink-0 text-[var(--brand)]">
                    ({formatNumber(playlist.currentIndex + 1)}/{formatNumber(playlist.items.length)})
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Icon-First Click-to-Show Toolbar Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {connectionState === 'offline' && (
            <span
              title={lang === 'bn' ? 'অফলাইন' : 'Offline'}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-amber-500"
            >
              <WifiOff className="w-4 h-4" />
            </span>
          )}

          {loadingStage === 'ready' && (isRevealingReader || !isOpeningOverlayVisible) && (
            <>
              {playlist && playlist.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (isTocOpen && tocTab === 'playlist') {
                      setIsTocOpen(false);
                    } else {
                      setTocTab('playlist');
                      setIsTocOpen(true);
                      setIsSettingsOpen(false);
                      setIsSearchOpen(false);
                      setIsPageMarkOpen(false);
                    }
                  }}
                  aria-label={t.collections.playlistQueue}
                  title={t.collections.playlistQueue}
                  aria-pressed={isTocOpen && tocTab === 'playlist'}
                  className={`h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    isTocOpen && tocTab === 'playlist'
                      ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                      : `px-2.5 ${palette.hoverBg}`
                  }`}
                >
                  <ListVideo className="w-4 h-4 shrink-0" />
                  {isTocOpen && tocTab === 'playlist' && (
                    <span className="ml-1.5 hidden sm:inline">{t.collections.playlistQueue}</span>
                  )}
                </button>
              )}

              {/* Search inside PDF */}
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen((v) => !v);
                  setIsSettingsOpen(false);
                  setIsPageMarkOpen(false);
                  setSelectedHighlight(null);
                }}
                aria-label={t.reader.searchInBook}
                title={t.reader.searchInBook}
                aria-pressed={isSearchOpen}
                className={`h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  isSearchOpen
                    ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                    : `px-2.5 ${palette.hoverBg}`
                }`}
              >
                <Search className="w-4 h-4 shrink-0" />
                {isSearchOpen && (
                  <span className="ml-1.5 hidden sm:inline">{t.reader.searchShort}</span>
                )}
              </button>

              {/* Contents & Saved Page Marks Drawer */}
              <button
                type="button"
                onClick={() => {
                  if (isTocOpen && (tocTab === 'contents' || tocTab === 'marks')) {
                    setIsTocOpen(false);
                  } else {
                    setTocTab(pageMarks.length > 0 && outline.length === 0 ? 'marks' : 'contents');
                    setIsTocOpen(true);
                    setIsSettingsOpen(false);
                    setIsSearchOpen(false);
                    setIsPageMarkOpen(false);
                  }
                }}
                aria-label={t.reader.contentsAndMarks}
                title={t.reader.contentsAndMarks}
                aria-pressed={isTocOpen && (tocTab === 'contents' || tocTab === 'marks')}
                className={`relative h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  isTocOpen && (tocTab === 'contents' || tocTab === 'marks')
                    ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                    : `px-2.5 ${palette.hoverBg}`
                }`}
              >
                <List className="w-4 h-4 shrink-0" />
                {pageMarks.length > 0 && !(isTocOpen && (tocTab === 'contents' || tocTab === 'marks')) && (
                  <span className="ml-1 text-[10px] font-mono tabular-nums text-[var(--brand)]">
                    {formatNumber(pageMarks.length)}
                  </span>
                )}
                {isTocOpen && (tocTab === 'contents' || tocTab === 'marks') && (
                  <span className="ml-1.5 hidden sm:inline">
                    {tocTab === 'marks' ? t.reader.marksTab : t.reader.contentsTab}
                  </span>
                )}
              </button>

              {/* Area Highlight Mode Toggle */}
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    openAuthModal('signin');
                    return;
                  }
                  setHighlightMode((v) => !v);
                  setIsSettingsOpen(false);
                  setIsPageMarkOpen(false);
                }}
                aria-label={t.reader.highlightMode}
                title={t.reader.highlightMode}
                aria-pressed={highlightMode}
                className={`h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  highlightMode
                    ? 'px-3 bg-amber-500/18 text-amber-600 dark:text-amber-300'
                    : `px-2.5 ${palette.hoverBg}`
                }`}
              >
                <Highlighter className="w-4 h-4 shrink-0" />
                {highlightMode && (
                  <span className="ml-1.5">{t.reader.highlightShort}</span>
                )}
              </button>

              {/* Per-Page Bookmark & Note */}
              <button
                type="button"
                onClick={() => openPageMarkEditor(currentPage)}
                aria-label={t.reader.markPage}
                title={t.reader.markPage}
                aria-pressed={Boolean(currentPageBookmark) || isPageMarkOpen}
                className={`h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  currentPageBookmark || isPageMarkOpen
                    ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                    : `px-2.5 ${palette.hoverBg}`
                }`}
              >
                <Bookmark
                  className={`w-4 h-4 shrink-0 ${currentPageBookmark ? 'fill-current' : ''}`}
                />
                {(Boolean(currentPageBookmark) || isPageMarkOpen) && (
                  <span className="ml-1.5 hidden sm:inline">{t.reader.markedShort}</span>
                )}
              </button>

              {/* Keep Screen Awake (Wake Lock) */}
              {wakeLockSupported && (
                <button
                  type="button"
                  onClick={() => setWakeLockEnabled((v) => !v)}
                  aria-label={t.reader.wakeLock}
                  title={t.reader.wakeLock}
                  aria-pressed={wakeLockEnabled}
                  className={`hidden sm:inline-flex h-9 rounded-full items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    wakeLockEnabled
                      ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                      : `px-2.5 ${palette.hoverBg}`
                  }`}
                >
                  <Lightbulb className="w-4 h-4 shrink-0" />
                  {wakeLockEnabled && (
                    <span className="ml-1.5">{t.reader.wakeLockShort}</span>
                  )}
                </button>
              )}

              {/* Display Settings */}
              <button
                type="button"
                onClick={() => {
                  setIsSettingsOpen((v) => !v);
                  setIsTocOpen(false);
                  setIsSearchOpen(false);
                  setIsPageMarkOpen(false);
                }}
                aria-label={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
                title={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
                aria-pressed={isSettingsOpen}
                className={`h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  isSettingsOpen
                    ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                    : `px-2.5 ${palette.hoverBg}`
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                {isSettingsOpen && (
                  <span className="ml-1.5 hidden md:inline">{t.reader.settingsShort}</span>
                )}
              </button>

              {/* Fullscreen */}
              {fullscreenSupported && (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
                  title={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
                  aria-pressed={isFullscreen}
                  className={`h-9 rounded-full inline-flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    isFullscreen
                      ? 'px-3 bg-[var(--brand)]/14 text-[var(--brand)]'
                      : `px-2.5 ${palette.hoverBg}`
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <Maximize2 className="w-4 h-4 shrink-0" />
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Highlight Mode Floating Ink Palette Bar */}
      {loadingStage === 'ready' && highlightMode && (
        <div className="fixed top-16 inset-x-3 z-35 flex justify-center pointer-events-none">
          <div
            className={`pointer-events-auto rounded-full border px-3.5 py-1.5 shadow-lg backdrop-blur-md flex items-center gap-2.5 text-xs ${palette.panelBg} ${palette.border}`}
          >
            <span className={`hidden sm:inline font-medium ${palette.muted}`}>
              {t.reader.dragHighlightHint}
            </span>
            <div className="flex items-center gap-1.5">
              {PAGE_MARK_COLORS.map((c) => {
                const tok = PAGE_MARK_COLOR_TOKENS[c];
                const active = activeHighlightColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setActiveHighlightColor(c)}
                    aria-label={lang === 'bn' ? tok.labelBn : tok.labelEn}
                    title={lang === 'bn' ? tok.labelBn : tok.labelEn}
                    className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${tok.swatchClass} ${
                      active ? 'ring-2 ring-offset-2 ring-[var(--brand)] scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setHighlightMode(false)}
              className="px-2.5 py-1 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {t.states.close}
            </button>
          </div>
        </div>
      )}

      {/* Subtle Mark Feedback Toast */}
      {marksFeedback && (
        <div className="fixed top-28 inset-x-3 z-45 flex justify-center pointer-events-none">
          <div
            className={`rounded-full border px-3.5 py-1.5 shadow-md backdrop-blur-md text-xs font-medium ${palette.panelBg} ${palette.border}`}
          >
            {marksFeedback}
          </div>
        </div>
      )}

      {/* Non-destructive Inline Recovery Banner */}
      {inlineBanner && loadingStage === 'ready' && (
        <div className="fixed top-16 inset-x-3 z-35 flex justify-center pointer-events-none">
          <div
            role="alert"
            className={`pointer-events-auto max-w-md w-full rounded-xl border px-3.5 py-2.5 shadow-lg backdrop-blur-md flex items-center justify-between gap-2.5 text-xs ${palette.panelBg} ${palette.border}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[var(--danger)] shrink-0" />
              <span className="leading-snug line-clamp-2">{inlineBanner.message}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {inlineBanner.requiresAuth ? (
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  className="px-2.5 py-1 rounded-md bg-[var(--brand)] text-[var(--brand-ink)] font-semibold cursor-pointer"
                >
                  {t.profile.login}
                </button>
              ) : !inlineBanner.isQuota ? (
                <button
                  type="button"
                  onClick={handleManualRenew}
                  className="px-2.5 py-1 rounded-md bg-[var(--brand)] text-[var(--brand-ink)] font-semibold cursor-pointer"
                >
                  {t.states.retry}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setInlineBanner(null)}
                aria-label={t.states.close}
                className={`w-7 h-7 rounded-md flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Per-Page Bookmark & Note Quick Popover */}
      {isPageMarkOpen && (
        <>
          <div
            className="fixed inset-0 z-35"
            onClick={() => setIsPageMarkOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label={t.reader.markPage}
            className={`fixed top-16 right-3 sm:right-4 z-40 w-[310px] max-w-[calc(100vw-24px)] rounded-xl border shadow-xl backdrop-blur-md p-4 flex flex-col gap-3 ${palette.panelBg} ${palette.border}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Bookmark className="w-4 h-4 text-[var(--brand)] fill-current shrink-0" />
                <span className="text-sm font-display font-bold truncate">
                  {lang === 'bn'
                    ? `পৃষ্ঠা ${formatNumber(markPopoverPage)} দাগানো`
                    : `Mark page ${formatNumber(markPopoverPage)}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsPageMarkOpen(false)}
                aria-label={t.states.close}
                className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {t.reader.markColor}
              </span>
              <div className="flex items-center gap-2">
                {PAGE_MARK_COLORS.map((c) => {
                  const tok = PAGE_MARK_COLOR_TOKENS[c];
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setMarkDraftColor(c)}
                      aria-label={lang === 'bn' ? tok.labelBn : tok.labelEn}
                      className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${tok.swatchClass} ${
                        markDraftColor === c
                          ? 'ring-2 ring-offset-2 ring-[var(--brand)] scale-110'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <textarea
              value={markDraftNote}
              onChange={(e) => setMarkDraftNote(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder={t.reader.markNotePlaceholder}
              className={`w-full px-3 py-2 rounded-lg border bg-transparent text-xs focus:outline-hidden focus:border-[var(--brand)] resize-none ${palette.border}`}
            />

            <div className="flex items-center justify-between gap-2">
              {bookmarksByPage[markPopoverPage] ? (
                (() => {
                  const bm = bookmarksByPage[markPopoverPage];
                  const armId = `bm-del:${bm.id}`;
                  const armed = isArmed(armId);
                  return (
                    <button
                      type="button"
                      onClick={() => triggerDoubleClick(armId, () => setPendingDeleteMark(bm))}
                      onDoubleClick={() => fireDoubleClick(armId, () => setPendingDeleteMark(bm))}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        armed
                          ? 'bg-[var(--danger)] text-white'
                          : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{armed ? t.reader.doubleClickHint : t.reader.removeMark}</span>
                    </button>
                  );
                })()
              ) : (
                <span />
              )}

              <button
                type="button"
                disabled={savingMark}
                onClick={handleSavePageBookmarkDraft}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingMark ? t.states.loading : t.states.save}
              </button>
            </div>

            {user && (
              <div className={`pt-2 border-t flex items-center justify-between gap-2 text-xs ${palette.border}`}>
                <span className={palette.muted}>{t.reader.saveBookToLibrary}</span>
                <button
                  type="button"
                  onClick={handleToggleLibraryBookmark}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    bookmarked
                      ? 'bg-[var(--brand)]/14 text-[var(--brand)]'
                      : `${palette.hoverBg}`
                  }`}
                >
                  {bookmarked ? t.book.bookmarked : t.book.bookmark}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Selected Highlight Inspector Popover */}
      {selectedHighlight && (
        <>
          <div
            className="fixed inset-0 z-35"
            onClick={() => setSelectedHighlight(null)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label={t.reader.highlightShort}
            className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[310px] max-w-[calc(100vw-24px)] rounded-xl border shadow-xl backdrop-blur-md p-4 flex flex-col gap-3 ${palette.panelBg} ${palette.border}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-display font-bold">
                {lang === 'bn'
                  ? `হাইলাইট · পৃষ্ঠা ${formatNumber(selectedHighlight.page_number)}`
                  : `Highlight · Page ${formatNumber(selectedHighlight.page_number)}`}
              </span>
              <button
                type="button"
                onClick={() => setSelectedHighlight(null)}
                aria-label={t.states.close}
                className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              {PAGE_MARK_COLORS.map((c) => {
                const tok = PAGE_MARK_COLOR_TOKENS[c];
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleSaveSelectedHighlight(c)}
                    aria-label={lang === 'bn' ? tok.labelBn : tok.labelEn}
                    className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${tok.swatchClass} ${
                      selectedHighlight.color === c
                        ? 'ring-2 ring-offset-2 ring-[var(--brand)] scale-110'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>

            <textarea
              value={highlightNoteDraft}
              onChange={(e) => setHighlightNoteDraft(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder={t.reader.markNotePlaceholder}
              className={`w-full px-3 py-2 rounded-lg border bg-transparent text-xs focus:outline-hidden focus:border-[var(--brand)] resize-none ${palette.border}`}
            />

            <div className="flex items-center justify-between gap-2">
              {(() => {
                const armId = `hl-del:${selectedHighlight.id}`;
                const armed = isArmed(armId);
                return (
                  <button
                    type="button"
                    onClick={() =>
                      triggerDoubleClick(armId, () => setPendingDeleteMark(selectedHighlight))
                    }
                    onDoubleClick={() =>
                      fireDoubleClick(armId, () => setPendingDeleteMark(selectedHighlight))
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      armed
                        ? 'bg-[var(--danger)] text-white'
                        : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{armed ? t.reader.doubleClickHint : t.reader.removeMark}</span>
                  </button>
                );
              })()}

              <button
                type="button"
                disabled={savingMark}
                onClick={() => handleSaveSelectedHighlight()}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingMark ? t.states.loading : t.states.save}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Lazy On-Demand In-Book Text Search Popover */}
      {isSearchOpen && (
        <>
          <div
            className="fixed inset-0 z-35"
            onClick={() => {
              searchCancelRef.current = true;
              setSearching(false);
              setIsSearchOpen(false);
            }}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label={t.reader.searchInBook}
            className={`fixed top-16 right-3 sm:right-4 z-40 w-[330px] max-w-[calc(100vw-24px)] max-h-[70dvh] rounded-xl border shadow-xl backdrop-blur-md p-3.5 flex flex-col gap-3 ${palette.panelBg} ${palette.border}`}
          >
            <form onSubmit={handleRunSearch} className="flex items-center gap-1.5">
              <input
                type="search"
                autoFocus
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t.reader.searchPlaceholder}
                className={`flex-1 min-w-0 px-3 py-2 rounded-lg border bg-transparent text-xs focus:outline-hidden focus:border-[var(--brand)] ${palette.border}`}
              />
              {searching ? (
                <button
                  type="button"
                  onClick={() => {
                    searchCancelRef.current = true;
                    setSearching(false);
                  }}
                  className="px-3 py-2 rounded-lg border border-[var(--line)] text-xs font-semibold cursor-pointer shrink-0"
                >
                  {t.states.cancel}
                </button>
              ) : (
                <button
                  type="submit"
                  className="px-3 py-2 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer shrink-0"
                >
                  {t.reader.searchShort}
                </button>
              )}
            </form>

            {searching && (
              <p className={`text-[11px] font-mono tabular-nums ${palette.muted}`}>
                {lang === 'bn'
                  ? `খোঁজা হচ্ছে: ${formatNumber(searchScannedPages)} / ${formatNumber(numPages)} পৃষ্ঠা…`
                  : `Scanning ${formatNumber(searchScannedPages)} / ${formatNumber(numPages)} pages…`}
              </p>
            )}

            {searchNoTextLayer && (
              <p className={`text-xs leading-relaxed ${palette.muted}`}>
                {t.reader.searchNoTextLayer}
              </p>
            )}

            {searchResults.length > 0 && (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col divide-y divide-black/10 dark:divide-white/10">
                {searchResults.map((hit, idx) => (
                  <button
                    key={`${hit.page}-${idx}`}
                    type="button"
                    onClick={() => {
                      goToPage(hit.page, false);
                      setIsSearchOpen(false);
                    }}
                    className={`py-2 px-1.5 text-left flex flex-col gap-0.5 rounded-md cursor-pointer ${palette.hoverBg}`}
                  >
                    <span className="text-[11px] font-mono tabular-nums font-bold text-[var(--brand)]">
                      {lang === 'bn' ? `পৃষ্ঠা ${formatNumber(hit.page)}` : `Page ${formatNumber(hit.page)}`}
                    </span>
                    <span className={`text-xs leading-snug line-clamp-2 ${palette.muted}`}>
                      {hit.snippet}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {!searching && searchTerm.trim() && searchScannedPages > 0 && searchResults.length === 0 && !searchNoTextLayer && (
              <p className={`text-xs ${palette.muted}`}>
                {lang === 'bn' ? 'কোনো মিল পাওয়া যায়নি।' : 'No matches found.'}
              </p>
            )}
          </div>
        </>
      )}

      {/* Display Settings Popover */}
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
            className={`fixed top-16 right-3 sm:right-4 z-40 w-[312px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-xl border shadow-xl backdrop-blur-md p-4 flex flex-col gap-4 ${palette.panelBg} ${palette.border}`}
          >
            {/* Surface Theme */}
            <div className="flex flex-col gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {lang === 'bn' ? 'পৃষ্ঠার রঙ' : 'Reading surface'}
              </span>
              <div className="grid grid-cols-4 gap-2">
                {(['paper', 'sepia', 'slate', 'night'] as ReaderTheme[]).map((key) => {
                  const s = READER_THEMES[key];
                  const active = readerTheme === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReaderTheme(key)}
                      className={`flex flex-col items-center gap-1.5 py-2 px-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]'
                          : `${palette.border} ${palette.hoverBg}`
                      }`}
                    >
                      <span className={`w-6 h-6 rounded-full border ${s.swatch} ${s.swatchRing}`} />
                      <span>{lang === 'bn' ? s.labelBn : s.labelEn}</span>
                    </button>
                  );
                })}
              </div>
              {palette.isDark && (
                <label className="flex items-center justify-between pt-1 text-xs cursor-pointer">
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

            {/* View Layout: Scroll / Single / Dual Spread */}
            <div className="flex flex-col gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {lang === 'bn' ? 'পড়ার ধরন' : 'Layout'}
              </span>
              <div className={`grid grid-cols-3 gap-1 p-1 rounded-lg border ${palette.border}`}>
                <button
                  type="button"
                  onClick={() => setViewMode('scroll')}
                  className={`flex items-center justify-center gap-1 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'scroll'
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : palette.hoverBg
                  }`}
                >
                  <ScrollText className="w-3.5 h-3.5 shrink-0" />
                  <span>{lang === 'bn' ? 'স্ক্রোল' : 'Scroll'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('single')}
                  className={`flex items-center justify-center gap-1 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'single'
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : palette.hoverBg
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>{lang === 'bn' ? 'এক পৃষ্ঠা' : 'Single'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('spread')}
                  className={`flex items-center justify-center gap-1 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'spread'
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : palette.hoverBg
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.reader.spreadMode}</span>
                </button>
              </div>
            </div>

            {/* Per-Page & All-Pages Rotation (Reset protected with double-click + warning) */}
            {(() => {
              const parsedTarget = parseInt(rotateTargetInput, 10);
              const targetPage =
                Number.isFinite(parsedTarget) && parsedTarget >= 1
                  ? Math.min(Math.max(1, numPages), parsedTarget)
                  : currentPage;
              const targetEffRot = (((rotation + (pageRotations[targetPage] || 0)) % 360) as PageRotation);
              const hasAnyRotation = rotation !== 0 || Object.keys(pageRotations).length > 0;
              const rotResetArmed = isArmed('reset-rotations');
              return (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-medium ${palette.muted}`}>
                      {lang === 'bn' ? 'পৃষ্ঠা ঘোরান' : 'Rotate page'}
                    </span>
                    {hasAnyRotation && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerDoubleClick('reset-rotations', () => setPendingResetRotations(true))
                        }
                        onDoubleClick={() =>
                          fireDoubleClick('reset-rotations', () => setPendingResetRotations(true))
                        }
                        className={`text-[11px] font-semibold cursor-pointer px-1.5 py-0.5 rounded ${
                          rotResetArmed
                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                            : 'text-[var(--brand)] hover:underline'
                        }`}
                      >
                        {rotResetArmed
                          ? t.reader.doubleClickHint
                          : lang === 'bn'
                          ? 'রিসেট'
                          : 'Reset'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="sr-only" htmlFor="rotate-page-input">
                      {lang === 'bn' ? 'পৃষ্ঠা নম্বর' : 'Page number'}
                    </label>
                    <input
                      id="rotate-page-input"
                      type="number"
                      min={1}
                      max={Math.max(1, numPages)}
                      value={rotateTargetInput}
                      onChange={(e) => setRotateTargetInput(e.target.value)}
                      className={`w-16 px-2 py-1.5 rounded-lg border bg-transparent text-xs font-mono tabular-nums text-center focus:outline-hidden focus:border-[var(--brand)] ${palette.border}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        rotatePage(targetPage, 270);
                        if (targetPage !== currentPage) goToPage(targetPage, false);
                      }}
                      title={lang === 'bn' ? 'বামে ৯০°' : 'Rotate left 90°'}
                      aria-label={lang === 'bn' ? 'বামে ঘোরান' : 'Rotate left'}
                      className={`w-9 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${palette.border} ${palette.hoverBg}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        rotatePage(targetPage, 90);
                        if (targetPage !== currentPage) goToPage(targetPage, false);
                      }}
                      title={lang === 'bn' ? 'ডানে ৯০°' : 'Rotate right 90°'}
                      aria-label={lang === 'bn' ? 'ডানে ঘোরান' : 'Rotate right'}
                      className={`flex-1 h-8 px-2 rounded-lg border inline-flex items-center justify-center gap-1 text-[11px] font-mono tabular-nums font-medium cursor-pointer ${
                        targetEffRot !== 0
                          ? 'border-[var(--brand)] text-[var(--brand)]'
                          : `${palette.border} ${palette.hoverBg}`
                      }`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{targetEffRot}°</span>
                    </button>
                    <button
                      type="button"
                      onClick={rotateAllPages}
                      title={lang === 'bn' ? 'সব পৃষ্ঠা ঘোরান' : 'Rotate all pages'}
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 ${palette.border} ${palette.hoverBg}`}
                    >
                      {lang === 'bn' ? 'সব' : 'All'}
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Zoom & Fit */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className={`font-medium ${palette.muted}`}>
                  {lang === 'bn' ? 'জুম ও ফিট' : 'Zoom & fit'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSliderZoom(null);
                    viewportRef.current?.animateZoomTo(1);
                  }}
                  className="font-mono tabular-nums text-[11px] text-[var(--brand)] hover:underline cursor-pointer"
                >
                  {Math.round((sliderZoom ?? zoom) * 100)}%
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => viewportRef.current?.animateZoomTo(zoom - ZOOM_STEP)}
                  aria-label={t.reader.zoomOut}
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${palette.border} ${palette.hoverBg}`}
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
                    viewportRef.current?.previewZoom(next);
                  }}
                  onPointerUp={(e) => {
                    const val = Number((e.target as HTMLInputElement).value);
                    setSliderZoom(null);
                    viewportRef.current?.commitZoom(val);
                  }}
                  onTouchEnd={(e) => {
                    const val = Number((e.target as HTMLInputElement).value);
                    setSliderZoom(null);
                    viewportRef.current?.commitZoom(val);
                  }}
                  onKeyUp={(e) => {
                    const val = Number((e.target as HTMLInputElement).value);
                    setSliderZoom(null);
                    viewportRef.current?.commitZoom(val);
                  }}
                  aria-label={lang === 'bn' ? 'জুম' : 'Zoom'}
                  className="flex-1 accent-[var(--brand)] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => viewportRef.current?.animateZoomTo(zoom + ZOOM_STEP)}
                  aria-label={t.reader.zoomIn}
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${palette.border} ${palette.hoverBg}`}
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
                  {lang === 'bn' ? 'পৃষ্ঠা ফিট' : 'Fit page'}
                </button>
              </div>
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* Brightness */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className={`inline-flex items-center gap-1.5 font-medium ${palette.muted}`}>
                  <Sun className="w-3.5 h-3.5" />
                  <span>{t.reader.brightness}</span>
                </span>
                <span className="font-mono tabular-nums text-[11px]">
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

      {/* Slide-over Table of Contents, Page Marks ("দাগানো পৃষ্ঠা") & Playlist Queue Drawer */}
      {isTocOpen && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="flex-1 bg-black/35 backdrop-blur-[1px]"
            onClick={() => setIsTocOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-label={t.reader.contentsAndMarks}
            className={`w-[340px] max-w-[90vw] h-full border-l shadow-2xl flex flex-col ${palette.panelBg} ${palette.border}`}
          >
            <div className={`px-4 h-14 border-b flex items-center justify-between ${palette.border}`}>
              <h2 className="text-sm font-display font-bold truncate">
                {tocTab === 'playlist' && playlist
                  ? playlist.collection.name
                  : tocTab === 'marks'
                  ? t.reader.marksTab
                  : t.reader.contentsTab}
              </h2>
              <button
                type="button"
                onClick={() => setIsTocOpen(false)}
                aria-label={t.states.close}
                className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Drawer Navigation Tabs */}
            <div
              className={`px-3 py-2 border-b grid gap-1 ${
                playlist && playlist.items.length > 0 ? 'grid-cols-3' : 'grid-cols-2'
              } ${palette.border}`}
            >
              <button
                type="button"
                onClick={() => setTocTab('contents')}
                className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tocTab === 'contents'
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                    : `${palette.muted} ${palette.hoverBg}`
                }`}
              >
                {t.reader.contentsTab}
              </button>
              <button
                type="button"
                onClick={() => setTocTab('marks')}
                className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                  tocTab === 'marks'
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                    : `${palette.muted} ${palette.hoverBg}`
                }`}
              >
                <span>{t.reader.marksTab}</span>
                <span className="font-mono tabular-nums text-[10px] opacity-85">
                  ({formatNumber(pageMarks.length)})
                </span>
              </button>
              {playlist && playlist.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTocTab('playlist')}
                  className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                    tocTab === 'playlist'
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : `${palette.muted} ${palette.hoverBg}`
                  }`}
                >
                  <ListVideo className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t.collections.playlistQueue}</span>
                </button>
              )}
            </div>

            {tocTab === 'playlist' && playlist ? (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 flex flex-col gap-1">
                {playlist.items.map((item, idx) => {
                  const isCur = idx === playlist.currentIndex;
                  const bk = item.book;
                  if (!bk) return null;
                  return (
                    <button
                      key={item.book_id}
                      type="button"
                      onClick={() => {
                        setIsTocOpen(false);
                        if (!isCur && onSwitchPlaylistBook) {
                          onSwitchPlaylistBook(idx);
                        }
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg flex items-start gap-2.5 transition-colors cursor-pointer ${
                        isCur ? 'bg-[var(--brand)]/12 text-[var(--brand)]' : palette.hoverBg
                      }`}
                    >
                      <span className="w-5 text-[11px] font-mono tabular-nums pt-0.5 shrink-0 font-semibold">
                        {isCur ? (
                          <AnimatedIcon icon={BookOpen} motion="flutter" className="w-3.5 h-3.5 inline" />
                        ) : (
                          String(idx + 1).padStart(2, '0')
                        )}
                      </span>
                      <div className="flex flex-col min-w-0 flex-1">
                        {item.volume_label && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80 truncate">
                            {item.volume_label}
                          </span>
                        )}
                        <span className="text-xs font-semibold leading-snug line-clamp-2">
                          {bk.title}
                        </span>
                        {bk.author && (
                          <span className={`text-[11px] truncate ${palette.muted}`}>
                            {bk.author}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : tocTab === 'marks' ? (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Filter Bar */}
                <div className={`p-3 border-b flex flex-col gap-2 ${palette.border}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 text-[11px]">
                      {(['all', 'bookmark', 'highlight'] as const).map((tp) => (
                        <button
                          key={tp}
                          type="button"
                          onClick={() => setMarksFilterType(tp)}
                          className={`px-2 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                            marksFilterType === tp
                              ? 'bg-[var(--brand)]/14 text-[var(--brand)] font-semibold'
                              : `${palette.muted} ${palette.hoverBg}`
                          }`}
                        >
                          {tp === 'all'
                            ? t.demand.allCategories
                            : tp === 'bookmark'
                            ? t.reader.markedShort
                            : t.reader.highlightShort}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setMarksFilterColor('all')}
                        className={`text-[10px] px-1.5 py-0.5 rounded cursor-pointer ${
                          marksFilterColor === 'all' ? 'font-bold text-[var(--brand)]' : palette.muted
                        }`}
                      >
                        {t.demand.allCategories}
                      </button>
                      {PAGE_MARK_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setMarksFilterColor(marksFilterColor === c ? 'all' : c)}
                          aria-label={c}
                          className={`w-3.5 h-3.5 rounded-full cursor-pointer ${
                            PAGE_MARK_COLOR_TOKENS[c].swatchClass
                          } ${marksFilterColor === c ? 'ring-2 ring-[var(--brand)]' : 'opacity-70 hover:opacity-100'}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 flex flex-col gap-1.5">
                  {filteredDrawerMarks.length === 0 ? (
                    <div className="py-10 px-3 text-center flex flex-col items-center gap-2">
                      <Bookmark className={`w-7 h-7 opacity-40 ${palette.muted}`} />
                      <p className="text-xs font-semibold">{t.reader.noMarksYet}</p>
                      <p className={`text-[11px] leading-relaxed ${palette.muted}`}>
                        {t.reader.noMarksDesc}
                      </p>
                    </div>
                  ) : (
                    filteredDrawerMarks.map((mark) => {
                      const tok = PAGE_MARK_COLOR_TOKENS[mark.color] || PAGE_MARK_COLOR_TOKENS.amber;
                      const delArmId = `drawer-del:${mark.id}`;
                      const delArmed = isArmed(delArmId);
                      const isEditing = editingDrawerMarkId === mark.id;

                      return (
                        <div
                          key={mark.id}
                          className={`rounded-lg border p-2.5 flex flex-col gap-2 ${palette.border} ${palette.hoverBg}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                goToPage(mark.page_number, false);
                                setIsTocOpen(false);
                              }}
                              className="flex-1 min-w-0 text-left flex items-start gap-2 cursor-pointer"
                            >
                              <span
                                className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${tok.swatchClass}`}
                              />
                              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                                <div className="flex items-center gap-1.5 text-xs font-semibold">
                                  {mark.mark_type === 'bookmark' ? (
                                    <Bookmark className="w-3 h-3 shrink-0" />
                                  ) : (
                                    <Highlighter className="w-3 h-3 shrink-0" />
                                  )}
                                  <span className="font-mono tabular-nums">
                                    {lang === 'bn'
                                      ? `পৃষ্ঠা ${formatNumber(mark.page_number)}`
                                      : `Page ${formatNumber(mark.page_number)}`}
                                  </span>
                                </div>
                                {mark.note && !isEditing && (
                                  <p className={`text-xs leading-snug break-words ${palette.muted}`}>
                                    {mark.note}
                                  </p>
                                )}
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingDrawerMarkId(null);
                                  } else {
                                    setEditingDrawerMarkId(mark.id);
                                    setEditingDrawerNote(mark.note || '');
                                  }
                                }}
                                aria-label={t.reader.editMarkNote}
                                title={t.reader.editMarkNote}
                                className={`p-1.5 rounded-md cursor-pointer ${
                                  isEditing
                                    ? 'bg-[var(--brand)]/14 text-[var(--brand)]'
                                    : `${palette.muted} ${palette.hoverBg}`
                                }`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  triggerDoubleClick(delArmId, () => setPendingDeleteMark(mark))
                                }
                                onDoubleClick={() =>
                                  fireDoubleClick(delArmId, () => setPendingDeleteMark(mark))
                                }
                                aria-label={t.reader.removeMark}
                                title={t.reader.doubleClickHint}
                                className={`px-1.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                  delArmed
                                    ? 'bg-[var(--danger)] text-white'
                                    : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                {delArmed && <span>{t.reader.doubleClickShort}</span>}
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <div className="flex flex-col gap-1.5 pt-1">
                              <textarea
                                value={editingDrawerNote}
                                onChange={(e) => setEditingDrawerNote(e.target.value)}
                                maxLength={500}
                                rows={2}
                                placeholder={t.reader.markNotePlaceholder}
                                className={`w-full px-2.5 py-1.5 rounded-md border bg-transparent text-xs focus:outline-hidden focus:border-[var(--brand)] resize-none ${palette.border}`}
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingDrawerMarkId(null)}
                                  className="px-2 py-1 text-[11px] rounded cursor-pointer opacity-75"
                                >
                                  {t.states.cancel}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveDrawerNote(mark)}
                                  className="px-2.5 py-1 rounded bg-[var(--brand)] text-[var(--brand-ink)] text-[11px] font-semibold cursor-pointer"
                                >
                                  {t.states.save}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <>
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
                            const target = Math.max(
                              1,
                              Math.min(numPages, Math.round(1 + frac * (numPages - 1)))
                            );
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
              </>
            )}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {loadingStage === 'ready' && renderQueue && numPages > 0 ? (
          <div
            className={`flex-1 min-h-0 flex flex-col transition-all duration-500 ease-out ${
              isRevealingReader || !isOpeningOverlayVisible
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-[0.986] pointer-events-none'
            }`}
          >
            <ReaderViewport
              ref={viewportRef}
              queue={renderQueue}
              numPages={numPages}
              currentPage={currentPage}
              initialStartPage={initialStartPage}
              defaultAspectRatio={defaultAspectRatio}
              viewMode={viewMode}
              fitMode={fitMode}
              zoom={zoom}
              rotation={rotation}
              pageRotations={pageRotations}
              theme={readerTheme}
              invertInDark={invertInDark}
              brightness={brightness}
              lang={lang}
              onPageChange={handleViewportPageChange}
              onZoomChange={setZoom}
              onToggleChrome={handleToggleChrome}
              onDismissPopovers={handleDismissPopovers}
              onPagePainted={(pageNum) => {
                if (pageNum === initialStartPage) {
                  setIsFirstPagePainted(true);
                }
              }}
              bookmarksByPage={bookmarksByPage}
              highlightsByPage={highlightsByPage}
              highlightMode={highlightMode}
              activeHighlightColor={activeHighlightColor}
              selectedMarkId={selectedHighlight?.id || null}
              onSelectMark={handleSelectMark}
              onBookmarkRibbonClick={(p) => openPageMarkEditor(p)}
              onCreateHighlight={handleCreateHighlight}
            />
          </div>
        ) : (
          (loadingStage === 'auth' || loadingStage === 'error') && (
            <div className="flex-1 min-h-0 flex items-center justify-center px-4 pt-14">
              {loadingStage === 'auth' && (
                <div className="flex flex-col items-center text-center gap-3.5 max-w-sm">
                  <div className="w-12 h-12 rounded-full bg-[var(--brand)]/12 text-[var(--brand)] flex items-center justify-center">
                    <AnimatedIcon icon={Lock} motion="wiggle" className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg sm:text-xl font-display font-bold">{t.book.loginToRead}</h2>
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

              {loadingStage === 'error' && fatalError && (
                <div className="flex flex-col items-center text-center gap-3.5 max-w-md">
                  <div className="w-12 h-12 rounded-full bg-[var(--danger-bg)] text-[var(--danger)] flex items-center justify-center">
                    <AnimatedIcon icon={AlertTriangle} motion="wiggle" className="w-6 h-6" />
                  </div>
                  <h2 className="text-base sm:text-lg font-display font-bold">{t.states.errorTitle}</h2>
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
            </div>
          )
        )}

        {(loadingStage === 'ticket' ||
          loadingStage === 'document' ||
          (loadingStage === 'ready' && isOpeningOverlayVisible)) && (
          <BookReadOpeningStage
            key={reloadNonce}
            title={resolvedMeta.title || book.title}
            author={book.author}
            coverUrl={book.cover_url}
            sizeBytes={resolvedMeta.size_bytes || book.size_bytes}
            pages={numPages || book.pages}
            progress={openProgress}
            isDocumentReady={loadingStage === 'ready' && Boolean(renderQueue)}
            isFirstPagePainted={isFirstPagePainted}
            palette={palette}
            onRevealStart={() => setIsRevealingReader(true)}
            onRevealComplete={() => setIsOpeningOverlayVisible(false)}
          />
        )}
      </div>

      {/* Compact 1-tap Reset Zoom button whenever zoomed in with hidden toolbars */}
      {loadingStage === 'ready' && !isOpeningOverlayVisible && isZoomed && !chromeVisible && (
        <button
          type="button"
          onClick={() => viewportRef.current?.animateZoomTo(1)}
          aria-label={t.reader.resetZoom}
          className={`fixed bottom-4 right-4 z-30 h-9 px-3 rounded-lg border shadow-md backdrop-blur-md flex items-center gap-1.5 text-xs font-mono tabular-nums font-medium cursor-pointer ${palette.panelBg} ${palette.border}`}
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--brand)]" />
          <span>{Math.round(zoom * 100)}%</span>
        </button>
      )}

      {/* Auto-hiding Editorial Floating Bottom Scrubber Dock (with Colored Page Mark Ticks) */}
      {loadingStage === 'ready' && numPages > 0 && (
        <footer
          className={`fixed bottom-3 sm:bottom-5 inset-x-0 z-30 px-3 sm:px-6 flex flex-col items-center gap-2 pointer-events-none transition-all duration-500 ${
            chromeVisible && (isRevealingReader || !isOpeningOverlayVisible)
              ? 'translate-y-0 opacity-100'
              : 'translate-y-6 opacity-0'
          }`}
        >
          {playlist && playlist.items.length > 1 && onSwitchPlaylistBook && (
            <div
              className={`w-full max-w-xl rounded-xl border shadow-lg backdrop-blur-md px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs ${palette.barBg} ${palette.border} ${
                chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
              <button
                type="button"
                disabled={playlist.currentIndex <= 0}
                onClick={() => onSwitchPlaylistBook(playlist.currentIndex - 1)}
                className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.collections.prevPart}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTocTab('playlist');
                  setIsTocOpen(true);
                  setIsSettingsOpen(false);
                }}
                className={`min-w-0 truncate font-medium px-2 py-1 rounded-md cursor-pointer transition-colors ${palette.hoverBg}`}
              >
                <span className="font-mono tabular-nums text-[var(--brand)] font-semibold">
                  {t.collections.partOfProgress(
                    formatNumber(playlist.currentIndex + 1),
                    formatNumber(playlist.items.length)
                  )}
                </span>
                {playlist.items[playlist.currentIndex + 1]?.book && (
                  <span className={`hidden sm:inline ml-1.5 ${palette.muted}`}>
                    · {t.collections.upNext}: {playlist.items[playlist.currentIndex + 1].book.title}
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={playlist.currentIndex >= playlist.items.length - 1}
                onClick={() => onSwitchPlaylistBook(playlist.currentIndex + 1)}
                className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
              >
                <span>{t.collections.nextPart}</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div
            className={`w-full max-w-xl rounded-2xl border shadow-xl backdrop-blur-md px-2 sm:px-3 py-1.5 flex items-center gap-1.5 sm:gap-2.5 ${palette.barBg} ${palette.border} ${
              chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => stepPage(-1)}
              aria-label={lang === 'bn' ? 'আগের পৃষ্ঠা' : 'Previous page'}
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="relative flex-1 min-w-0 flex items-center">
              {/* Colored tick indicators for DB-saved bookmarks & highlights */}
              {numPages > 1 && scrubberTickPages.length > 0 && (
                <div
                  className="absolute inset-x-2 -top-1 h-1.5 pointer-events-none"
                  aria-hidden="true"
                >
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
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setScrubPage(val);
                  setPageInput(String(val));
                }}
                onPointerUp={commitScrub}
                onTouchEnd={commitScrub}
                onKeyUp={commitScrub}
                aria-label={lang === 'bn' ? 'পৃষ্ঠা স্লাইডার' : 'Page scrubber'}
                className="w-full accent-[var(--brand)] cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setTocTab('contents');
                setIsTocOpen(true);
                setIsSettingsOpen(false);
              }}
              className={`px-2.5 h-8 rounded-lg font-mono tabular-nums text-xs font-medium shrink-0 cursor-pointer transition-colors ${palette.hoverBg}`}
              title={t.reader.jumpToPage}
            >
              {formatNumber(displayPage)}
              <span className={palette.muted}> / {formatNumber(numPages)}</span>
            </button>

            <button
              type="button"
              disabled={currentPage >= numPages}
              onClick={() => stepPage(1)}
              aria-label={lang === 'bn' ? 'পরের পৃষ্ঠা' : 'Next page'}
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </footer>
      )}

      {/* Sensitive Action Warning Modals (Double-Click -> Pop-up Warning) */}
      <ConfirmWarningModal
        isOpen={Boolean(pendingDeleteMark)}
        onClose={() => !deletingMarkBusy && setPendingDeleteMark(null)}
        onConfirm={handleConfirmDeleteMark}
        isLoading={deletingMarkBusy}
        tone="danger"
        title={t.reader.deleteMarkWarningTitle}
        targetLabel={
          pendingDeleteMark
            ? `${
                pendingDeleteMark.mark_type === 'bookmark'
                  ? t.reader.markedShort
                  : t.reader.highlightShort
              } · ${
                lang === 'bn'
                  ? `পৃষ্ঠা ${formatNumber(pendingDeleteMark.page_number)}`
                  : `Page ${formatNumber(pendingDeleteMark.page_number)}`
              }`
            : null
        }
        description={t.reader.deleteMarkWarningDesc}
        confirmLabel={t.reader.removeMark}
      />

      <ConfirmWarningModal
        isOpen={pendingResetRotations}
        onClose={() => {
          setPendingResetRotations(false);
          resetDoubleClick();
        }}
        onConfirm={confirmResetAllRotations}
        tone="warning"
        title={t.reader.resetRotationsTitle}
        description={t.reader.resetRotationsDesc}
        confirmLabel={lang === 'bn' ? 'রোটেশন রিসেট করুন' : 'Reset rotations'}
      />
    </div>
  );
};
