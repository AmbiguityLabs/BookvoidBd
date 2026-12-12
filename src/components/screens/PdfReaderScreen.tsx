/**
 * OpenShelf — Core PDF Reader Engine + Layered Editing Engine
 *
 * Architecture:
 *  - Core Reader Engine: ReadTicketManager + CachedStrictRangeTransport + PdfRenderQueue + ReaderViewport.
 *  - Separate Editing Engine: PdfEditingToolbar + PdfEditingInspector layered cleanly on top.
 *  - Zero overlapping fixed UI, zero pop-up warning modals, zero bloated settings, tuned for low-end devices.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  Columns2,
  Download,
  FileText,
  Highlighter,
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
  Trash2,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Book,
  NormalizedPoint,
  NormalizedRect,
  PageMark,
  PageMarkColor,
  ReaderPlaylistContext,
  ShapeKind,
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
import { PdfRenderQueue } from '../reader/PdfRenderQueue';
import { ReaderViewport, type ReaderViewportHandle } from '../reader/ReaderViewport';
import {
  PdfEditingInspector,
  PdfEditingToolbar,
} from '../reader/PdfEditingEngine';
import { PdfAppleColorPicker } from '../reader/PdfAppleColorPicker';
import { PdfSignatureModal } from '../reader/PdfSignatureModal';
import { TeacherNotebookSheet } from '../reader/TeacherNotebookSheet';
import { TopScrollablePageBar } from '../reader/TopScrollablePageBar';
import type { EraseBatchDiff } from '../reader/eraserGeometry';
import { exportAnnotatedPagePng } from '../../utils/exportAnnotatedPage';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_MARK_COLOR_TOKENS,
  PROGRESS_DEBOUNCE_MS,
  READER_THEMES,
  buildPageFilter,
  getSteppedZoom,
  hexToMarkBucket,
  readSavedReaderTheme,
  resolveMarkHex,
  type EditingTool,
  type FitMode,
  type NotebookPaperStyle,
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

type ActiveInspector =
  | { mode: 'highlight'; mark: PageMark }
  | { mode: 'bookmark'; pageNum: number }
  | null;

interface TextSearchHit {
  page: number;
  snippet: string;
}

type MarkHistoryEntry =
  | { type: 'create'; mark: PageMark }
  | { type: 'delete'; mark: PageMark }
  | { type: 'update'; before: PageMark; after: PageMark }
  | {
      type: 'batch';
      deleted: PageMark[];
      updated: Array<{ before: PageMark; after: PageMark }>;
      created: PageMark[];
    };

const SWATCH_STORAGE_KEY = 'ebookbd_apple_swatches_v1';
const DEFAULT_SAVED_SWATCHES = ['#FFCC00', '#34C759', '#007AFF', '#FF3B30', '#AF52DE', '#1C1C1E'];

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

  // Core Reader Chrome & Drawer state (mutually exclusive popovers)
  const [scrubPage, setScrubPage] = useState<number | null>(null);
  const [pageInput, setPageInput] = useState<string>(() =>
    String(readUrlPageHint() || readLocalPageHint(book.id) || 1)
  );
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [isTocOpen, setIsTocOpen] = useState<boolean>(false);
  const [tocTab, setTocTab] = useState<TocTab>('contents');
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [chromeVisible, setChromeVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [progressSaved, setProgressSaved] = useState<boolean>(false);

  // Separate Editing Engine state (Apple PencilKit / Notes Markup Layer)
  const [editEngineOpen, setEditEngineOpen] = useState<boolean>(false);
  const [notebookOpen, setNotebookOpen] = useState<boolean>(false);
  const [spotlightOpen, setSpotlightOpen] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [paperStyle, setPaperStyle] = useState<NotebookPaperStyle>(() => {
    try {
      const saved = localStorage.getItem('ebookbd_reader_paper');
      if (saved === 'ruled' || saved === 'grid' || saved === 'dot' || saved === 'blank') {
        return saved;
      }
    } catch {}
    return 'blank';
  });
  const [editingTool, setEditingTool] = useState<EditingTool>('pen');
  const [activeShape, setActiveShape] = useState<ShapeKind>('arrow');
  const [shapeFilled, setShapeFilled] = useState<boolean>(false);
  const [activeHex, setActiveHex] = useState<string>('#FFCC00');
  const [activeOpacity, setActiveOpacity] = useState<number>(1);
  const [activeStrokeW, setActiveStrokeW] = useState<number>(4);
  const [rulerOpen, setRulerOpen] = useState<boolean>(false);
  const [smartShapeEnabled, setSmartShapeEnabled] = useState<boolean>(true);
  const [colorPickerOpen, setColorPickerOpen] = useState<boolean>(false);
  const [signatureModalOpen, setSignatureModalOpen] = useState<boolean>(false);
  const [pendingSignaturePaths, setPendingSignaturePaths] = useState<NormalizedPoint[][] | null>(null);
  const [savedSwatches, setSavedSwatches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(SWATCH_STORAGE_KEY);
      if (!raw) return DEFAULT_SAVED_SWATCHES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SAVED_SWATCHES;
    } catch {
      return DEFAULT_SAVED_SWATCHES;
    }
  });
  const [undoStack, setUndoStack] = useState<MarkHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<MarkHistoryEntry[]>([]);
  const activeHighlightColor = useMemo(() => hexToMarkBucket(activeHex), [activeHex]);
  const [pageMarks, setPageMarks] = useState<PageMark[]>([]);
  const pageMarksRef = useRef<PageMark[]>(pageMarks);
  pageMarksRef.current = pageMarks;
  const [activeInspector, setActiveInspector] = useState<ActiveInspector>(null);
  const [savingMark, setSavingMark] = useState<boolean>(false);
  const [editingDrawerMarkId, setEditingDrawerMarkId] = useState<string | null>(null);
  const [editingDrawerNote, setEditingDrawerNote] = useState<string>('');
  const [marksFeedback, setMarksFeedback] = useState<string | null>(null);

  // In-Book Text Search state
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [searchScannedPages, setSearchScannedPages] = useState<number>(0);
  const [searchResults, setSearchResults] = useState<TextSearchHit[]>([]);
  const [searchNoTextLayer, setSearchNoTextLayer] = useState<boolean>(false);
  const searchCancelRef = useRef<boolean>(false);

  // Reading preferences (clean & lightweight)
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(readSavedReaderTheme);
  const [invertInDark, setInvertInDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ebookbd_reader_invert') !== '0';
    } catch {
      return true;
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
  const scrubPageRef = useRef<number | null>(scrubPage);
  scrubPageRef.current = scrubPage;
  const lastReportedPageRef = useRef<number>(0);

  const isSettingsOpenRef = useRef<boolean>(isSettingsOpen);
  isSettingsOpenRef.current = isSettingsOpen;
  const isSearchOpenRef = useRef<boolean>(isSearchOpen);
  isSearchOpenRef.current = isSearchOpen;
  const activeInspectorRef = useRef<ActiveInspector>(activeInspector);
  activeInspectorRef.current = activeInspector;
  const colorPickerOpenRef = useRef<boolean>(colorPickerOpen);
  colorPickerOpenRef.current = colorPickerOpen;
  const signatureModalOpenRef = useRef<boolean>(signatureModalOpen);
  signatureModalOpenRef.current = signatureModalOpen;
  const progressSavedTimerRef = useRef<number | null>(null);
  const markNoticeTimerRef = useRef<number | null>(null);

  const palette = READER_THEMES[readerTheme];
  const isZoomed = Math.abs(zoom - 1) > 0.01;
  const displayPage = scrubPage ?? currentPage;
  const progressPct = numPages > 0 ? Math.min(100, Math.max(0, (displayPage / numPages) * 100)) : 0;

  const showMarkNotice = useCallback((msg: string) => {
    if (markNoticeTimerRef.current !== null) {
      window.clearTimeout(markNoticeTimerRef.current);
    }
    setMarksFeedback(msg);
    markNoticeTimerRef.current = window.setTimeout(() => {
      markNoticeTimerRef.current = null;
      setMarksFeedback((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (markNoticeTimerRef.current !== null) window.clearTimeout(markNoticeTimerRef.current);
      if (progressSavedTimerRef.current !== null) window.clearTimeout(progressSavedTimerRef.current);
    };
  }, []);

  // Derived page mark maps for fast rendering & scrubber ticks
  const { bookmarksByPage, highlightsByPage, notebookMarksByPage, scrubberTickPages } = useMemo(() => {
    const bmMap: Record<number, PageMark> = {};
    const hlMap: Record<number, PageMark[]> = {};
    const nbMap: Record<number, PageMark[]> = {};
    const tickMap = new Map<number, PageMarkColor>();
    for (const m of pageMarks) {
      if (m.mark_type === 'bookmark') {
        bmMap[m.page_number] = m;
        tickMap.set(m.page_number, m.color);
      } else if (m.rect?.surface === 'notebook') {
        if (!nbMap[m.page_number]) nbMap[m.page_number] = [];
        nbMap[m.page_number].push(m);
        if (!tickMap.has(m.page_number)) {
          tickMap.set(m.page_number, m.color);
        }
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
    return {
      bookmarksByPage: bmMap,
      highlightsByPage: hlMap,
      notebookMarksByPage: nbMap,
      scrubberTickPages: ticks,
    };
  }, [pageMarks]);

  const currentPageBookmark = bookmarksByPage[currentPage] || null;

  const sortedMarks = useMemo(() => {
    return pageMarks
      .slice()
      .sort((a, b) => a.page_number - b.page_number || a.created_at.localeCompare(b.created_at));
  }, [pageMarks]);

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

  // Optional classroom Wake Lock so screen doesn't dim while teaching
  useEffect(() => {
    if (!wakeLockActive || typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }
    let sentinel: { release: () => Promise<void> } | null = null;
    let active = true;

    const requestLock = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const wl = (navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        }).wakeLock;
        if (wl) sentinel = await wl.request('screen');
      } catch {}
    };

    void requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') void requestLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) sentinel.release().catch(() => {});
    };
  }, [wakeLockActive]);

  // Persist lightweight reading preferences
  useEffect(() => {
    try {
      localStorage.setItem('ebookbd_reader_theme', readerTheme);
      localStorage.setItem('ebookbd_reader_invert', invertInDark ? '1' : '0');
      localStorage.setItem('ebookbd_reader_view', viewMode);
      localStorage.setItem('ebookbd_reader_paper', paperStyle);
    } catch {}
  }, [readerTheme, invertInDark, viewMode, paperStyle]);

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

  // Load DB-saved page marks
  useEffect(() => {
    if (!user?.id) {
      setPageMarks([]);
      return;
    }
    let active = true;
    getBookPageMarks(user.id, book.id)
      .then((marks) => active && setPageMarks(marks))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, book.id]);

  // Fullscreen support
  const fullscreenSupported =
    typeof document !== 'undefined' &&
    Boolean(
      document.fullscreenEnabled ??
        (document as any).webkitFullscreenEnabled ??
        document.documentElement?.requestFullscreen ??
        (document.documentElement as any)?.webkitRequestFullscreen
    );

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

  // Boot pipeline: Ticket -> Strict-Range Transport -> PDF.js -> Priority Render Queue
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
        let probedPage: PDFPageProxy | null = null;
        try {
          probedPage = await doc.getPage(startPage);
          const vp = probedPage.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0) {
            probedAspect = vp.height / vp.width;
          }
        } catch {
        } finally {
          try {
            probedPage?.cleanup();
          } catch {}
        }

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

  // Safety guard so opening overlay never stays stuck if initial page already painted or failed softly
  useEffect(() => {
    if (loadingStage !== 'ready' || !isOpeningOverlayVisible) return;
    const tId = window.setTimeout(() => {
      setIsFirstPagePainted(true);
    }, 1400);
    return () => window.clearTimeout(tId);
  }, [loadingStage, isOpeningOverlayVisible]);

  // Progress persistence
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
        if (progressSavedTimerRef.current !== null) {
          window.clearTimeout(progressSavedTimerRef.current);
        }
        progressSavedTimerRef.current = window.setTimeout(() => {
          progressSavedTimerRef.current = null;
          setProgressSaved(false);
        }, 1600);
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
    if (colorPickerOpenRef.current) {
      setColorPickerOpen(false);
      closed = true;
    }
    if (signatureModalOpenRef.current) {
      setSignatureModalOpen(false);
      closed = true;
    }
    if (isSettingsOpenRef.current) {
      setIsSettingsOpen(false);
      closed = true;
    }
    if (isSearchOpenRef.current) {
      setIsSearchOpen(false);
      closed = true;
    }
    if (activeInspectorRef.current) {
      setActiveInspector(null);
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
    setIsSearchOpen(false);
    setActiveInspector(null);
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

  const resetAllRotations = useCallback(() => {
    setRotation(0);
    setPageRotations({});
  }, []);

  const commitScrub = useCallback(() => {
    const pending = scrubPageRef.current;
    if (pending !== null) {
      scrubPageRef.current = null;
      setScrubPage(null);
      goToPage(pending, false);
    }
  }, [goToPage]);

  const pushMarkHistory = useCallback((entry: MarkHistoryEntry) => {
    setUndoStack((prev) => [...prev.slice(-39), entry]);
    setRedoStack([]);
  }, []);

  const remapMarkId = useCallback((oldId: string, newMark: PageMark) => {
    const remapEntry = (e: MarkHistoryEntry): MarkHistoryEntry => {
      if (e.type === 'create' || e.type === 'delete') {
        return e.mark.id === oldId ? { ...e, mark: newMark } : e;
      }
      if (e.type === 'update') {
        return {
          ...e,
          before: e.before.id === oldId ? newMark : e.before,
          after: e.after.id === oldId ? newMark : e.after,
        };
      }
      return {
        ...e,
        deleted: e.deleted.map((m) => (m.id === oldId ? newMark : m)),
        updated: e.updated.map((u) => ({
          before: u.before.id === oldId ? { ...u.before, id: newMark.id } : u.before,
          after: u.after.id === oldId ? { ...u.after, id: newMark.id } : u.after,
        })),
        created: e.created.map((m) => (m.id === oldId ? newMark : m)),
      };
    };
    setPageMarks((prev) => prev.map((m) => (m.id === oldId ? newMark : m)));
    setUndoStack((prev) => prev.map(remapEntry));
    setRedoStack((prev) => prev.map(remapEntry));
    setActiveInspector((cur) =>
      cur && cur.mode === 'highlight' && cur.mark.id === oldId ? { mode: 'highlight', mark: newMark } : cur
    );
  }, []);

  const handleAddSavedSwatch = useCallback((hex: string) => {
    const upper = hex.toUpperCase();
    setSavedSwatches((prev) => {
      const next = [upper, ...prev.filter((c) => c.toUpperCase() !== upper)].slice(0, 12);
      try {
        localStorage.setItem(SWATCH_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const handleEyedropColor = useCallback(
    (hex: string) => {
      const upper = hex.toUpperCase();
      setActiveHex(upper);
      handleAddSavedSwatch(upper);
      setEditingTool('pen');
      showMarkNotice(upper);
    },
    [handleAddSavedSwatch, showMarkNotice]
  );

  // Editing Engine Handlers (zero double-click friction or modal pop-ups)
  const openBookmarkInspector = useCallback(
    async (pageNum: number) => {
      if (!user?.id) {
        openAuthModal('signin');
        return;
      }
      setIsSettingsOpen(false);
      setIsSearchOpen(false);
      setColorPickerOpen(false);
      setActiveInspector({ mode: 'bookmark', pageNum });

      const existing = bookmarksByPage[pageNum] || null;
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
          pushMarkHistory({ type: 'create', mark: saved });
          showMarkNotice(t.reader.markSavedNotice);
        } catch {
          setPageMarks((prev) => prev.filter((m) => m.id !== tempId));
        }
      }
    },
    [user?.id, openAuthModal, bookmarksByPage, activeHighlightColor, book.id, pushMarkHistory, showMarkNotice, t.reader.markSavedNotice]
  );

  const handleCreateAnnotation = useCallback(
    async (pageNum: number, rect: NormalizedRect) => {
      if (!user?.id) {
        openAuthModal('signin');
        return;
      }
      const bucketColor = hexToMarkBucket(rect.hex || activeHex);
      const tempId = `temp-hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const now = new Date().toISOString();
      const optimistic: PageMark = {
        id: tempId,
        user_id: user.id,
        book_id: book.id,
        page_number: pageNum,
        mark_type: 'highlight',
        color: bucketColor,
        note: null,
        rect,
        created_at: now,
        updated_at: now,
      };
      setPageMarks((prev) => [...prev, optimistic]);

      const shouldAutoInspect = rect.kind === 'text' || rect.kind === 'sticky';
      if (shouldAutoInspect) {
        setIsSettingsOpen(false);
        setIsSearchOpen(false);
        setColorPickerOpen(false);
        setActiveInspector({ mode: 'highlight', mark: optimistic });
      }
      if (rect.kind === 'signature') {
        setEditingTool('select');
      }

      try {
        const saved = await createPageHighlight(
          user.id,
          book.id,
          pageNum,
          bucketColor,
          rect,
          null
        );
        setPageMarks((prev) => prev.map((m) => (m.id === tempId ? saved : m)));
        setActiveInspector((cur) =>
          cur && cur.mode === 'highlight' && cur.mark.id === tempId
            ? { mode: 'highlight', mark: saved }
            : cur
        );
        pushMarkHistory({ type: 'create', mark: saved });
      } catch {
        setPageMarks((prev) => prev.filter((m) => m.id !== tempId));
        setActiveInspector((cur) =>
          cur && cur.mode === 'highlight' && cur.mark.id === tempId ? null : cur
        );
        showMarkNotice(lang === 'bn' ? 'মার্ক সংরক্ষণ হয়নি' : 'Could not save mark');
      }
    },
    [user?.id, openAuthModal, activeHex, book.id, pushMarkHistory, showMarkNotice, lang]
  );

  const handleSelectMark = useCallback((mark: PageMark) => {
    setIsSettingsOpen(false);
    setIsSearchOpen(false);
    setColorPickerOpen(false);
    setActiveInspector({ mode: 'highlight', mark });
  }, []);

  const handleMoveMark = useCallback(
    async (mark: PageMark, nextRect: NormalizedRect) => {
      if (!user?.id) return;
      const optimistic: PageMark = { ...mark, rect: nextRect };
      setPageMarks((prev) => prev.map((m) => (m.id === mark.id ? optimistic : m)));
      setActiveInspector((cur) =>
        cur && cur.mode === 'highlight' && cur.mark.id === mark.id
          ? { mode: 'highlight', mark: optimistic }
          : cur
      );
      try {
        const updated = await updatePageMark(user.id, book.id, mark.id, { rect: nextRect });
        setPageMarks((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        pushMarkHistory({ type: 'update', before: mark, after: updated });
      } catch {
        setPageMarks((prev) => prev.map((m) => (m.id === mark.id ? mark : m)));
        showMarkNotice(lang === 'bn' ? 'সরানো যায়নি' : 'Could not move mark');
      }
    },
    [user?.id, book.id, pushMarkHistory, showMarkNotice, lang]
  );

  const handleSaveInspector = async (
    nextColor: PageMarkColor,
    nextNote: string,
    patch?: {
      hex?: string;
      text?: string;
      fontSize?: number;
      bold?: boolean;
      italic?: boolean;
      filled?: boolean;
    }
  ) => {
    if (!user?.id || !activeInspector) return;
    setSavingMark(true);
    try {
      if (activeInspector.mode === 'bookmark') {
        const prevMark = bookmarksByPage[activeInspector.pageNum] || null;
        const saved = await upsertPageBookmark(
          user.id,
          book.id,
          activeInspector.pageNum,
          nextColor,
          nextNote
        );
        setPageMarks((prev) => {
          const idx = prev.findIndex(
            (m) => m.mark_type === 'bookmark' && m.page_number === activeInspector.pageNum
          );
          if (idx >= 0) {
            const copy = prev.slice();
            copy[idx] = saved;
            return copy;
          }
          return [...prev, saved];
        });
        if (prevMark) {
          pushMarkHistory({ type: 'update', before: prevMark, after: saved });
        }
        setActiveInspector(null);
        showMarkNotice(t.reader.markSavedNotice);
      } else {
        const target =
          pageMarksRef.current.find((m) => m.id === activeInspector.mark.id) || activeInspector.mark;
        const nextRect: NormalizedRect | null = target.rect
          ? {
              ...target.rect,
              ...(patch?.hex ? { hex: patch.hex } : {}),
              ...(patch?.text !== undefined ? { text: patch.text } : {}),
              ...(patch?.fontSize !== undefined ? { fontSize: patch.fontSize } : {}),
              ...(patch?.bold !== undefined ? { bold: patch.bold } : {}),
              ...(patch?.italic !== undefined ? { italic: patch.italic } : {}),
              ...(patch?.filled !== undefined ? { filled: patch.filled } : {}),
            }
          : null;
        const resolvedColor = patch?.hex ? hexToMarkBucket(patch.hex) : nextColor;
        const updated = await updatePageMark(user.id, book.id, target.id, {
          color: resolvedColor,
          note: nextNote,
          ...(nextRect ? { rect: nextRect } : {}),
        });
        setPageMarks((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        pushMarkHistory({ type: 'update', before: target, after: updated });
        setActiveInspector(null);
        showMarkNotice(t.reader.markSavedNotice);
      }
    } catch {
      showMarkNotice(lang === 'bn' ? 'সংরক্ষণ করা যায়নি' : 'Could not save mark');
    } finally {
      setSavingMark(false);
    }
  };

  const handleDeleteMarkInstant = useCallback(
    async (target: PageMark) => {
      if (!user?.id) return;
      if (!pageMarksRef.current.some((m) => m.id === target.id)) return;
      setSavingMark(true);
      setPageMarks((prev) => prev.filter((m) => m.id !== target.id));
      if (
        activeInspectorRef.current &&
        ((activeInspectorRef.current.mode === 'highlight' &&
          activeInspectorRef.current.mark.id === target.id) ||
          (activeInspectorRef.current.mode === 'bookmark' &&
            target.mark_type === 'bookmark' &&
            activeInspectorRef.current.pageNum === target.page_number))
      ) {
        setActiveInspector(null);
      }
      try {
        await deletePageMark(user.id, book.id, target.id);
        pushMarkHistory({ type: 'delete', mark: target });
        showMarkNotice(t.reader.markDeletedNotice);
      } catch {
        setPageMarks((prev) => [...prev, target]);
        showMarkNotice(lang === 'bn' ? 'মুছে ফেলা যায়নি' : 'Could not delete mark');
      } finally {
        setSavingMark(false);
      }
    },
    [user?.id, book.id, pushMarkHistory, showMarkNotice, t.reader.markDeletedNotice, lang]
  );

  const handleClearPageNotebook = useCallback(
    async (_pageNum: number, targetMarks: PageMark[]) => {
      if (!user?.id || targetMarks.length === 0) return;
      const targetIds = new Set(targetMarks.map((m) => m.id));
      setPageMarks((prev) => prev.filter((m) => !targetIds.has(m.id)));
      pushMarkHistory({ type: 'batch', deleted: targetMarks, updated: [], created: [] });
      try {
        await Promise.all(
          targetMarks
            .filter((m) => !m.id.startsWith('temp-'))
            .map((m) => deletePageMark(user.id, book.id, m.id))
        );
        showMarkNotice(lang === 'bn' ? 'নোটবুক পৃষ্ঠা পরিষ্কার করা হয়েছে' : 'Notebook page cleared');
      } catch {
        showMarkNotice(lang === 'bn' ? 'মুছে ফেলা যায়নি' : 'Could not clear page');
      }
    },
    [user?.id, book.id, pushMarkHistory, showMarkNotice, lang]
  );

  const handleCyclePaperStyle = useCallback(() => {
    const order: NotebookPaperStyle[] = ['blank', 'ruled', 'grid', 'dot'];
    setPaperStyle((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      const labels: Record<NotebookPaperStyle, string> = lang === 'bn'
        ? { blank: 'পৃষ্ঠা: সাদা', ruled: 'পৃষ্ঠা: রুল খাতা', grid: 'পৃষ্ঠা: গ্রিড খাতা', dot: 'পৃষ্ঠা: ডট খাতা' }
        : { blank: 'Paper: Plain', ruled: 'Paper: Ruled', grid: 'Paper: Grid', dot: 'Paper: Dotted' };
      showMarkNotice(labels[next]);
      return next;
    });
  }, [lang, showMarkNotice]);

  const handleExportAnnotatedPage = useCallback(async () => {
    const p = currentPageRef.current;
    const effRot = (((rotation + (pageRotations[p] || 0)) % 360) as PageRotation);
    const filterCss = buildPageFilter(readerTheme, invertInDark);
    const ok = await exportAnnotatedPagePng(
      p,
      highlightsByPage[p] || [],
      resolvedMeta.title || book.title,
      effRot,
      filterCss
    );
    showMarkNotice(
      ok
        ? lang === 'bn'
          ? `পৃষ্ঠা ${formatNumber(p)} PNG সংরক্ষিত`
          : `Saved Page ${formatNumber(p)} PNG`
        : lang === 'bn'
          ? 'আগে পৃষ্ঠাটি লোড হতে দিন'
          : 'Wait for page to finish rendering'
    );
  }, [rotation, pageRotations, readerTheme, invertInDark, highlightsByPage, resolvedMeta.title, book.title, lang, formatNumber, showMarkNotice]);

  const handleCommitEraseBatch = useCallback(
    async (_pageNum: number, diff: EraseBatchDiff) => {
      if (!user?.id) return;
      if (diff.deleted.length === 0 && diff.updated.length === 0 && diff.created.length === 0) return;

      const now = new Date().toISOString();
      const optimisticCreated: PageMark[] = diff.created.map((item, idx) => ({
        id: `temp-erase-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        user_id: user.id,
        book_id: book.id,
        page_number: item.pageNum,
        mark_type: 'highlight',
        color: item.color,
        note: null,
        rect: item.rect,
        created_at: now,
        updated_at: now,
      }));

      const deletedIds = new Set(diff.deleted.map((d) => d.id));
      const updatedMap = new Map(diff.updated.map((u) => [u.after.id, u.after]));

      setPageMarks((prev) => [
        ...prev.filter((m) => !deletedIds.has(m.id)).map((m) => updatedMap.get(m.id) || m),
        ...optimisticCreated,
      ]);

      if (
        activeInspectorRef.current?.mode === 'highlight' &&
        deletedIds.has(activeInspectorRef.current.mark.id)
      ) {
        setActiveInspector(null);
      }

      pushMarkHistory({
        type: 'batch',
        deleted: diff.deleted,
        updated: diff.updated,
        created: optimisticCreated,
      });

      try {
        await Promise.all([
          ...diff.deleted
            .filter((d) => !d.id.startsWith('temp-'))
            .map((d) => deletePageMark(user.id, book.id, d.id)),
          ...diff.updated
            .filter((u) => !u.after.id.startsWith('temp-'))
            .map((u) =>
              updatePageMark(user.id, book.id, u.after.id, {
                color: u.after.color,
                ...(u.after.rect ? { rect: u.after.rect } : {}),
              })
            ),
          ...optimisticCreated.map(async (temp) => {
            if (!temp.rect) return;
            const saved = await createPageHighlight(
              user.id,
              book.id,
              temp.page_number,
              temp.color,
              temp.rect,
              null
            );
            remapMarkId(temp.id, saved);
          }),
        ]);
      } catch {
        showMarkNotice(lang === 'bn' ? 'ইরেজার পরিবর্তন সেভ হয়নি' : 'Could not sync eraser changes');
      }
    },
    [user?.id, book.id, pushMarkHistory, remapMarkId, showMarkNotice, lang]
  );

  const handleUndo = useCallback(async () => {
    if (!user?.id || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-39), entry]);

    try {
      if (entry.type === 'create') {
        setPageMarks((prev) => prev.filter((m) => m.id !== entry.mark.id));
        if (activeInspectorRef.current?.mode === 'highlight' && activeInspectorRef.current.mark.id === entry.mark.id) {
          setActiveInspector(null);
        }
        await deletePageMark(user.id, book.id, entry.mark.id);
      } else if (entry.type === 'delete') {
        const m = entry.mark;
        setPageMarks((prev) => [...prev, m]);
        const saved = m.rect
          ? await createPageHighlight(user.id, book.id, m.page_number, m.color, m.rect, m.note)
          : await upsertPageBookmark(user.id, book.id, m.page_number, m.color, m.note);
        remapMarkId(m.id, saved);
      } else if (entry.type === 'update') {
        setPageMarks((prev) => prev.map((m) => (m.id === entry.after.id ? entry.before : m)));
        await updatePageMark(user.id, book.id, entry.before.id, {
          color: entry.before.color,
          note: entry.before.note || '',
          ...(entry.before.rect ? { rect: entry.before.rect } : {}),
        });
      } else {
        const createdIds = new Set(entry.created.map((c) => c.id));
        const restoreMap = new Map(entry.updated.map((u) => [u.after.id, u.before]));
        setPageMarks((prev) => [
          ...prev.filter((m) => !createdIds.has(m.id)).map((m) => restoreMap.get(m.id) || m),
          ...entry.deleted,
        ]);
        await Promise.all([
          ...entry.created
            .filter((c) => !c.id.startsWith('temp-'))
            .map((c) => deletePageMark(user.id, book.id, c.id)),
          ...entry.updated
            .filter((u) => !u.before.id.startsWith('temp-'))
            .map((u) =>
              updatePageMark(user.id, book.id, u.before.id, {
                color: u.before.color,
                note: u.before.note || '',
                ...(u.before.rect ? { rect: u.before.rect } : {}),
              })
            ),
          ...entry.deleted.map(async (d) => {
            const saved = d.rect
              ? await createPageHighlight(user.id, book.id, d.page_number, d.color, d.rect, d.note)
              : await upsertPageBookmark(user.id, book.id, d.page_number, d.color, d.note);
            remapMarkId(d.id, saved);
          }),
        ]);
      }
    } catch {
      showMarkNotice(lang === 'bn' ? 'আনডু করা যায়নি' : 'Undo failed');
    }
  }, [user?.id, undoStack, book.id, remapMarkId, showMarkNotice, lang]);

  const handleRedo = useCallback(async () => {
    if (!user?.id || redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-39), entry]);

    try {
      if (entry.type === 'create') {
        const m = entry.mark;
        setPageMarks((prev) => [...prev, m]);
        const saved = m.rect
          ? await createPageHighlight(user.id, book.id, m.page_number, m.color, m.rect, m.note)
          : await upsertPageBookmark(user.id, book.id, m.page_number, m.color, m.note);
        remapMarkId(m.id, saved);
      } else if (entry.type === 'delete') {
        setPageMarks((prev) => prev.filter((m) => m.id !== entry.mark.id));
        await deletePageMark(user.id, book.id, entry.mark.id);
      } else if (entry.type === 'update') {
        setPageMarks((prev) => prev.map((m) => (m.id === entry.before.id ? entry.after : m)));
        await updatePageMark(user.id, book.id, entry.after.id, {
          color: entry.after.color,
          note: entry.after.note || '',
          ...(entry.after.rect ? { rect: entry.after.rect } : {}),
        });
      } else {
        const deletedIds = new Set(entry.deleted.map((d) => d.id));
        const applyMap = new Map(entry.updated.map((u) => [u.before.id, u.after]));
        setPageMarks((prev) => [
          ...prev.filter((m) => !deletedIds.has(m.id)).map((m) => applyMap.get(m.id) || m),
          ...entry.created,
        ]);
        await Promise.all([
          ...entry.deleted
            .filter((d) => !d.id.startsWith('temp-'))
            .map((d) => deletePageMark(user.id, book.id, d.id)),
          ...entry.updated
            .filter((u) => !u.after.id.startsWith('temp-'))
            .map((u) =>
              updatePageMark(user.id, book.id, u.after.id, {
                color: u.after.color,
                note: u.after.note || '',
                ...(u.after.rect ? { rect: u.after.rect } : {}),
              })
            ),
          ...entry.created.map(async (c) => {
            if (!c.rect) return;
            const saved = await createPageHighlight(user.id, book.id, c.page_number, c.color, c.rect, c.note);
            remapMarkId(c.id, saved);
          }),
        ]);
      }
    } catch {
      showMarkNotice(lang === 'bn' ? 'রিডু করা যায়নি' : 'Redo failed');
    }
  }, [user?.id, redoStack, book.id, remapMarkId, showMarkNotice, lang]);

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

  // Memory-safe, batched in-book text search (calls page.cleanup() on every page!)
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
        let page: PDFPageProxy | null = null;
        try {
          page = await doc.getPage(p);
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
          }
        } catch {
          // Skip transient page extraction error
        } finally {
          if (page) {
            try {
              page.cleanup();
            } catch {}
            page = null;
          }
        }

        if (p % 6 === 0 || p === doc.numPages || hits.length >= 60) {
          setSearchResults([...hits]);
          setSearchScannedPages(p);
          if (hits.length >= 60) break;
          await new Promise((r) => setTimeout(r, 12));
        }
      }
      if (!searchCancelRef.current && totalItemsObserved === 0) {
        setSearchNoTextLayer(true);
      }
    } finally {
      if (!searchCancelRef.current) setSearching(false);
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
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (editEngineOpen || notebookOpen) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (editEngineOpen || notebookOpen) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (e.key === 'Escape') {
        if (signatureModalOpen) setSignatureModalOpen(false);
        else if (colorPickerOpen) setColorPickerOpen(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isSearchOpen) {
          searchCancelRef.current = true;
          setSearching(false);
          setIsSearchOpen(false);
        } else if (activeInspector) setActiveInspector(null);
        else if (spotlightOpen) setSpotlightOpen(false);
        else if (isTocOpen) setIsTocOpen(false);
        else if (notebookOpen) setNotebookOpen(false);
        else if (editEngineOpen) setEditEngineOpen(false);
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
        viewportRef.current?.animateZoomTo(getSteppedZoom(zoom, 1));
      } else if (e.key === '-') {
        e.preventDefault();
        viewportRef.current?.animateZoomTo(getSteppedZoom(zoom, -1));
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
    signatureModalOpen,
    colorPickerOpen,
    isSettingsOpen,
    isSearchOpen,
    activeInspector,
    spotlightOpen,
    notebookOpen,
    isTocOpen,
    editEngineOpen,
    loadingStage,
    zoom,
    rotatePage,
    rotateAllPages,
    toggleFullscreen,
    handleUndo,
    handleRedo,
  ]);

  const showEditToolbar =
    loadingStage === 'ready' &&
    editEngineOpen &&
    chromeVisible &&
    !activeInspector &&
    !isSettingsOpen &&
    !isSearchOpen &&
    (isRevealingReader || !isOpeningOverlayVisible);
  const showTopPageMenu =
    loadingStage === 'ready' &&
    numPages > 0 &&
    !editEngineOpen &&
    !isSettingsOpen &&
    (isRevealingReader || !isOpeningOverlayVisible);
  const hasPlaylistTopStrip = Boolean(playlist && playlist.items.length > 1 && onSwitchPlaylistBook);
  const effectiveEditingTool: EditingTool =
    loadingStage === 'ready' && editEngineOpen && !isSettingsOpen && !colorPickerOpen && !signatureModalOpen
      ? editingTool
      : 'select';
  const popoverTopCls = showEditToolbar
    ? 'top-[6.35rem] sm:top-[6.75rem]'
    : showTopPageMenu
      ? hasPlaylistTopStrip
        ? 'top-[10.4rem]'
        : 'top-[8.3rem]'
      : 'top-14';
  const hasAnyRotation = rotation !== 0 || Object.keys(pageRotations).length > 0;
  const currentPageEffectiveRot = (((rotation + (pageRotations[currentPage] || 0)) % 360) as PageRotation);

  const sliderStyle = {
    '--slider-track': palette.isDark ? 'rgba(255,255,255,0.18)' : 'rgba(24,24,27,0.16)',
    '--slider-thumb-ring': palette.isDark ? '#17171a' : '#ffffff',
  } as React.CSSProperties;

  const railBg = palette.isDark ? 'bg-white/[0.07]' : 'bg-black/[0.05]';
  const activeSegBg = palette.isDark
    ? 'bg-white/[0.15] text-white shadow-xs'
    : 'bg-white text-[#1b1a17] shadow-xs';
  const activeIconCls = palette.isDark
    ? 'bg-white/[0.12] text-[var(--brand)]'
    : 'bg-black/[0.07] text-[var(--brand)]';

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-50 h-dvh w-full flex flex-col select-none transition-colors duration-200 ${palette.bg} ${palette.ink}`}
    >
      {/* Top Hairline Progress */}
      {loadingStage === 'ready' && numPages > 0 && (
        <div
          className={`fixed top-0 inset-x-0 z-50 h-[2px] bg-black/8 dark:bg-white/8 pointer-events-none transition-opacity duration-300 ${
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

      {/* Coordinated Top Stack: Edge-to-edge Header + Docked Edit Strip + Notification */}
      <div
        className={`fixed top-0 inset-x-0 z-30 pointer-events-none flex flex-col items-center transition-transform duration-200 ${
          chromeVisible || loadingStage !== 'ready' ? '' : '-translate-y-full'
        }`}
      >
        <header
          style={{ touchAction: 'manipulation' }}
          className={`pointer-events-auto w-full h-12 sm:h-[52px] px-2 sm:px-4 border-b flex items-center justify-between gap-2 ${palette.barBg} ${palette.border}`}
        >
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              aria-label={t.reader.close}
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${palette.hoverBg}`}
            >
              <ArrowLeft className="w-[18px] h-[18px]" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-[13px] sm:text-sm font-display font-semibold truncate leading-tight">
                {resolvedMeta.title || book.title}
              </h1>
              <div className="flex items-center gap-1.5 min-w-0">
                {loadingStage === 'ready' && numPages > 0 && (
                  <p
                    className={`text-[11px] font-mono tabular-nums truncate transition-opacity duration-300 ${palette.muted} ${
                      isRevealingReader || !isOpeningOverlayVisible ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    {formatNumber(displayPage)}/{formatNumber(numPages)} · {formatNumber(Math.round(progressPct))}%
                    {isZoomed ? ` · ${Math.round((sliderZoom ?? zoom) * 100)}%` : ''}
                  </p>
                )}
                {progressSaved && (
                  <Check className="w-3 h-3 text-[var(--brand)] shrink-0" aria-hidden="true" />
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {connectionState === 'offline' && (
              <span
                title={lang === 'bn' ? 'অফলাইন' : 'Offline'}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-amber-500"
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
                      setIsSettingsOpen(false);
                      setIsSearchOpen(false);
                      setActiveInspector(null);
                      if (isTocOpen && tocTab === 'playlist') setIsTocOpen(false);
                      else {
                        setTocTab('playlist');
                        setIsTocOpen(true);
                      }
                    }}
                    aria-label={t.collections.playlistQueue}
                    title={t.collections.playlistQueue}
                    aria-pressed={isTocOpen && tocTab === 'playlist'}
                    className={`w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                      isTocOpen && tocTab === 'playlist' ? activeIconCls : palette.hoverBg
                    }`}
                  >
                    <ListVideo className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsSearchOpen((v) => !v);
                    setIsSettingsOpen(false);
                    setIsTocOpen(false);
                    setActiveInspector(null);
                  }}
                  aria-label={t.reader.searchInBook}
                  title={t.reader.searchInBook}
                  aria-pressed={isSearchOpen}
                  className={`w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                    isSearchOpen ? activeIconCls : palette.hoverBg
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsSettingsOpen(false);
                    setIsSearchOpen(false);
                    setActiveInspector(null);
                    if (isTocOpen && (tocTab === 'contents' || tocTab === 'marks')) {
                      setIsTocOpen(false);
                    } else {
                      setTocTab(pageMarks.length > 0 && outline.length === 0 ? 'marks' : 'contents');
                      setIsTocOpen(true);
                    }
                  }}
                  aria-label={t.reader.contentsAndMarks}
                  title={t.reader.contentsAndMarks}
                  aria-pressed={isTocOpen && (tocTab === 'contents' || tocTab === 'marks')}
                  className={`relative w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                    isTocOpen && (tocTab === 'contents' || tocTab === 'marks')
                      ? activeIconCls
                      : palette.hoverBg
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>

                {/* Companion Class Notebook Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      openAuthModal('signin');
                      return;
                    }
                    setNotebookOpen((v) => !v);
                    setIsSettingsOpen(false);
                    setIsSearchOpen(false);
                    setIsTocOpen(false);
                  }}
                  aria-label={lang === 'bn' ? 'ক্লাস নোটবুক' : 'Class Notebook'}
                  title={lang === 'bn' ? 'ক্লাস নোটবুক' : 'Class Notebook'}
                  aria-pressed={notebookOpen}
                  className={`relative w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                    notebookOpen ? activeIconCls : palette.hoverBg
                  }`}
                >
                  <BookOpen className="w-4 h-4" />
                  {(notebookMarksByPage[currentPage]?.length || 0) > 0 && !notebookOpen && (
                    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--brand)]" />
                  )}
                </button>

                {/* Separate Editing / Annotation Engine Layer Trigger */}
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      openAuthModal('signin');
                      return;
                    }
                    setEditEngineOpen((v) => !v);
                    setIsSettingsOpen(false);
                    setIsSearchOpen(false);
                    setIsTocOpen(false);
                    setColorPickerOpen(false);
                    setSignatureModalOpen(false);
                  }}
                  aria-label={lang === 'bn' ? 'মার্কআপ এডিটর' : 'Markup Editor'}
                  title={lang === 'bn' ? 'মার্কআপ এডিটর' : 'Markup Editor'}
                  aria-pressed={editEngineOpen}
                  className={`w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                    editEngineOpen ? activeIconCls : palette.hoverBg
                  }`}
                >
                  <Pencil className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !isSettingsOpen;
                    setIsSettingsOpen(next);
                    if (next) {
                      setIsTocOpen(false);
                      setIsSearchOpen(false);
                      setActiveInspector(null);
                      setColorPickerOpen(false);
                      setSignatureModalOpen(false);
                    }
                  }}
                  aria-label={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
                  title={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
                  aria-pressed={isSettingsOpen}
                  className={`w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                    isSettingsOpen ? activeIconCls : palette.hoverBg
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>

                {fullscreenSupported && (
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
                    title={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
                    aria-pressed={isFullscreen}
                    className={`hidden sm:inline-flex w-9 h-9 rounded-lg items-center justify-center cursor-pointer transition-colors ${
                      isFullscreen ? activeIconCls : palette.hoverBg
                    }`}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-4 h-4" />
                    ) : (
                      <Maximize2 className="w-4 h-4" />
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </header>

        {/* Docked Separate Apple PencilKit Editing Strip */}
        <PdfEditingToolbar
          visible={showEditToolbar}
          tool={editingTool}
          activeShape={activeShape}
          shapeFilled={shapeFilled}
          activeHex={activeHex}
          activeOpacity={activeOpacity}
          activeStrokeW={activeStrokeW}
          rulerOpen={rulerOpen}
          smartShapeEnabled={smartShapeEnabled}
          notebookOpen={notebookOpen}
          notebookPageCount={(notebookMarksByPage[currentPage] || []).length}
          paperStyle={paperStyle}
          spotlightOpen={spotlightOpen}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          currentPageBookmark={currentPageBookmark}
          totalMarksCount={pageMarks.length}
          lang={lang}
          palette={palette}
          formatNumber={formatNumber}
          onUndo={() => void handleUndo()}
          onRedo={() => void handleRedo()}
          onSetTool={(nextTool) => {
            if (nextTool === 'eraser' && editingTool === 'eraser') {
              const sizes = [2, 4, 7, 12];
              const idx = sizes.findIndex((s) => Math.abs(s - activeStrokeW) < 1);
              const nextW = sizes[(idx + 1) % sizes.length];
              setActiveStrokeW(nextW);
              const labels = lang === 'bn' ? ['ছোট', 'মাঝারি', 'বড়', 'অতিরিক্ত বড়'] : ['Small', 'Medium', 'Large', 'Extra Large'];
              const nextLabel = labels[(idx + 1) % sizes.length];
              showMarkNotice(lang === 'bn' ? `ইরেজার: ${nextLabel}` : `Eraser: ${nextLabel}`);
              return;
            }
            setEditingTool(nextTool);
            if (nextTool === 'marker' && activeOpacity === 1) {
              setActiveOpacity(0.45);
            } else if ((nextTool === 'pen' || nextTool === 'fountain') && activeOpacity < 0.6) {
              setActiveOpacity(1);
            }
          }}
          onQuickColor={(hex) => {
            setActiveHex(hex);
            if (editingTool === 'select' || editingTool === 'eraser' || editingTool === 'lasso' || editingTool === 'laser') {
              setEditingTool('pen');
            }
          }}
          onSelectShape={(shape) => {
            setActiveShape(shape);
            setEditingTool('shape');
          }}
          onToggleShapeFilled={() => setShapeFilled((v) => !v)}
          onToggleRuler={() => setRulerOpen((v) => !v)}
          onToggleSmartShape={() => setSmartShapeEnabled((v) => !v)}
          onToggleNotebook={() => {
            if (!user) {
              openAuthModal('signin');
              return;
            }
            setNotebookOpen((v) => !v);
          }}
          onCyclePaperStyle={handleCyclePaperStyle}
          onToggleSpotlight={() => setSpotlightOpen((v) => !v)}
          onExportPage={() => void handleExportAnnotatedPage()}
          onOpenColorPicker={() => setColorPickerOpen((v) => !v)}
          onOpenSignature={() => setSignatureModalOpen(true)}
          onTogglePageBookmark={() => openBookmarkInspector(currentPage)}
          onOpenMarksList={() => {
            setTocTab('marks');
            setIsTocOpen(true);
            setIsSettingsOpen(false);
            setIsSearchOpen(false);
            setColorPickerOpen(false);
          }}
          onClose={() => {
            setEditEngineOpen(false);
            setActiveInspector(null);
            setColorPickerOpen(false);
            setSignatureModalOpen(false);
          }}
        />

        {/* Top Scrollable Page Menu (Swiped from Bottom to Top) */}
        {showTopPageMenu && (
          <TopScrollablePageBar
            numPages={numPages}
            currentPage={currentPage}
            displayPage={displayPage}
            bookmarksByPage={bookmarksByPage}
            highlightsByPage={highlightsByPage}
            scrubberTickPages={scrubberTickPages}
            playlist={playlist}
            lang={lang}
            palette={palette}
            sliderStyle={sliderStyle}
            formatNumber={formatNumber}
            onStepPage={(dir) => stepPage(dir)}
            onGoToPage={(p, smooth) => goToPage(p, smooth)}
            onScrubChange={(val) => {
              setScrubPage(val);
              setPageInput(String(val));
            }}
            onScrubCommit={commitScrub}
            onOpenContents={() => {
              setTocTab('contents');
              setIsTocOpen(true);
              setIsSettingsOpen(false);
            }}
            onOpenPlaylist={() => {
              setTocTab('playlist');
              setIsTocOpen(true);
              setIsSettingsOpen(false);
            }}
            onSwitchPlaylistBook={onSwitchPlaylistBook}
            jumpToPageTitle={t.reader.jumpToPage}
            prevPartLabel={t.collections.prevPart}
            nextPartLabel={t.collections.nextPart}
            partOfProgress={t.collections.partOfProgress}
          />
        )}

        {/* Single Stacked Notification / Banner Slot (Zero Overlap) */}
        {inlineBanner && loadingStage === 'ready' ? (
          <div className="pt-2 px-3 flex justify-center w-full">
            <div
              role="alert"
              className={`pointer-events-auto max-w-md w-full rounded-xl border px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2.5 text-xs ${palette.panelBg} ${palette.border}`}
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
        ) : marksFeedback ? (
          <div className="pt-2 px-3 flex justify-center w-full">
            <div
              className={`rounded-lg border px-3 py-1.5 shadow-md text-xs font-medium ${palette.panelBg} ${palette.border}`}
            >
              {marksFeedback}
            </div>
          </div>
        ) : null}
      </div>

      {/* On-Demand In-Book Text Search Popover */}
      {isSearchOpen && (
        <>
          <div
            className="fixed inset-0 z-35 bg-black/20 sm:bg-transparent"
            onClick={() => {
              searchCancelRef.current = true;
              setSearching(false);
              setIsSearchOpen(false);
            }}
            aria-hidden="true"
          />
          <div
            role="dialog"
            style={{ touchAction: 'manipulation' }}
            aria-label={t.reader.searchInBook}
            className={`fixed ${popoverTopCls} inset-x-3 sm:inset-x-auto sm:right-4 z-40 sm:w-[340px] max-h-[65dvh] rounded-xl border shadow-2xl p-3.5 flex flex-col gap-3 ${palette.panelBg} ${palette.border}`}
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
                {formatNumber(searchScannedPages)} / {formatNumber(numPages)}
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

      {/* Streamlined Display Settings (Bottom Sheet on Mobile, Crisp Popover on Desktop) */}
      {isSettingsOpen && (
        <>
          <div
            className="fixed inset-0 z-35 bg-black/35 sm:bg-transparent"
            onClick={() => setIsSettingsOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            style={{ touchAction: 'manipulation' }}
            aria-label={lang === 'bn' ? 'পড়ার সেটিংস' : 'Display settings'}
            className={`fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-auto sm:top-14 sm:right-4 z-40 w-full sm:w-[320px] max-h-[82dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-xl border-t sm:border shadow-2xl px-5 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-4 flex flex-col gap-4 ${palette.panelBg} ${palette.border}`}
          >
            <div
              className={`sm:hidden w-9 h-1 rounded-full mx-auto ${
                palette.isDark ? 'bg-white/20' : 'bg-black/15'
              }`}
              aria-hidden="true"
            />

            {/* Theme Swatches */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className={`text-xs font-medium ${palette.muted}`}>
                  {lang === 'bn' ? 'পৃষ্ঠার রঙ' : 'Theme'}
                </span>
                {palette.isDark && (
                  <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                    <span className={palette.muted}>
                      {lang === 'bn' ? 'ডার্ক ইনভার্ট' : 'Invert pages'}
                    </span>
                    <input
                      type="checkbox"
                      checked={invertInDark}
                      onChange={(e) => setInvertInDark(e.target.checked)}
                      className="accent-[var(--brand)] w-3.5 h-3.5 cursor-pointer"
                    />
                  </label>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(['paper', 'sepia', 'slate', 'night'] as ReaderTheme[]).map((key) => {
                  const s = READER_THEMES[key];
                  const active = readerTheme === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReaderTheme(key)}
                      className={`flex flex-col items-center gap-1.5 py-2 px-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        active ? railBg : palette.hoverBg
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full border transition-transform ${s.swatch} ${s.swatchRing} ${
                          active ? 'ring-2 ring-[var(--brand)] ring-offset-2 scale-105' : ''
                        }`}
                      />
                      <span className="truncate max-w-full">
                        {lang === 'bn' ? s.labelBn : s.labelEn}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* View Layout (Guaranteed Single-Line Non-Overflowing Labels) */}
            <div className="flex flex-col gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {lang === 'bn' ? 'পড়ার ধরন' : 'Layout'}
              </span>
              <div className={`grid grid-cols-3 gap-1 p-1 rounded-lg ${railBg}`}>
                <button
                  type="button"
                  onClick={() => setViewMode('scroll')}
                  className={`min-w-0 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'scroll' ? activeSegBg : `${palette.muted}`
                  }`}
                >
                  <ScrollText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{lang === 'bn' ? 'স্ক্রল' : 'Scroll'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('single')}
                  className={`min-w-0 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'single' ? activeSegBg : `${palette.muted}`
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{lang === 'bn' ? 'একক' : 'Page'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('spread')}
                  className={`min-w-0 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'spread' ? activeSegBg : `${palette.muted}`
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{lang === 'bn' ? 'যুগল' : 'Spread'}</span>
                </button>
              </div>
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* Zoom & Fit */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className={`font-medium ${palette.muted}`}>
                  {lang === 'bn' ? 'জুম' : 'Zoom'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSliderZoom(null);
                    viewportRef.current?.animateZoomTo(1);
                  }}
                  className="font-mono tabular-nums text-[11px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                >
                  {Math.round((sliderZoom ?? zoom) * 100)}%
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => viewportRef.current?.animateZoomTo(getSteppedZoom(zoom, -1))}
                  aria-label={t.reader.zoomOut}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${railBg}`}
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={MIN_ZOOM}
                  max={MAX_ZOOM}
                  step={0.05}
                  value={sliderZoom ?? zoom}
                  style={sliderStyle}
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
                  className="reader-slider flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={() => viewportRef.current?.animateZoomTo(getSteppedZoom(zoom, 1))}
                  aria-label={t.reader.zoomIn}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${railBg}`}
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>

              <div className={`grid grid-cols-5 gap-1 p-1 rounded-lg ${railBg} text-[11px]`}>
                {[0.5, 1, 2, 4, 8].map((presetZoom) => {
                  const activePreset = Math.abs((sliderZoom ?? zoom) - presetZoom) < 0.08;
                  return (
                    <button
                      key={presetZoom}
                      type="button"
                      onClick={() => {
                        setSliderZoom(null);
                        viewportRef.current?.animateZoomTo(presetZoom);
                      }}
                      className={`py-1 rounded-md font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                        activePreset ? activeSegBg : palette.muted
                      }`}
                    >
                      {Math.round(presetZoom * 100)}%
                    </button>
                  );
                })}
              </div>

              <div className={`grid grid-cols-2 gap-1 p-1 rounded-lg ${railBg} text-xs`}>
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('width');
                    setZoom(1);
                  }}
                  className={`py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer truncate ${
                    fitMode === 'width' ? activeSegBg : palette.muted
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
                  className={`py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer truncate ${
                    fitMode === 'page' ? activeSegBg : palette.muted
                  }`}
                >
                  {lang === 'bn' ? 'পৃষ্ঠা ফিট' : 'Fit page'}
                </button>
              </div>
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* Clean Inline Rotate Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`text-xs font-medium ${palette.muted}`}>
                  {lang === 'bn' ? 'ঘোরান' : 'Rotate'}
                </span>
                {hasAnyRotation && (
                  <button
                    type="button"
                    onClick={resetAllRotations}
                    className="text-[11px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                  >
                    {lang === 'bn' ? 'রিসেট' : 'Reset'}
                  </button>
                )}
              </div>
              <div className={`flex items-center gap-1 p-1 rounded-lg ${railBg}`}>
                <button
                  type="button"
                  onClick={() => rotatePage(currentPage, 270)}
                  aria-label={lang === 'bn' ? 'বামে ৯০°' : 'Rotate left 90°'}
                  className={`w-8 h-7 rounded-md flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => rotatePage(currentPage, 90)}
                  aria-label={lang === 'bn' ? 'ডানে ৯০°' : 'Rotate right 90°'}
                  className={`h-7 px-2 rounded-md inline-flex items-center gap-1 text-xs font-mono tabular-nums font-medium cursor-pointer ${
                    currentPageEffectiveRot !== 0 ? activeSegBg : palette.hoverBg
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>{currentPageEffectiveRot}°</span>
                </button>
                <button
                  type="button"
                  onClick={rotateAllPages}
                  className={`h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer ${palette.hoverBg}`}
                >
                  {lang === 'bn' ? 'সব' : 'All'}
                </button>
              </div>
            </div>

            <div className={`border-t ${palette.border}`} />

            {/* Notebook Paper Lines & Keep Screen Awake */}
            <div className="flex flex-col gap-2.5">
              <span className={`text-xs font-medium ${palette.muted}`}>
                {lang === 'bn' ? 'খাতার কাগজ (নোটবুক)' : 'Notebook Ruling'}
              </span>
              <div className={`grid grid-cols-4 gap-1 p-1 rounded-lg ${railBg} text-xs`}>
                {(
                  [
                    { id: 'blank', bn: 'সাদা', en: 'Plain' },
                    { id: 'ruled', bn: 'রুল', en: 'Ruled' },
                    { id: 'grid', bn: 'গ্রিড', en: 'Grid' },
                    { id: 'dot', bn: 'ডট', en: 'Dot' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaperStyle(opt.id)}
                    className={`py-1.5 px-1.5 rounded-md font-medium transition-colors cursor-pointer truncate ${
                      paperStyle === opt.id ? activeSegBg : palette.muted
                    }`}
                  >
                    {lang === 'bn' ? opt.bn : opt.en}
                  </button>
                ))}
              </div>

              <label className="flex items-center justify-between text-xs cursor-pointer pt-0.5">
                <span className={palette.muted}>
                  {lang === 'bn' ? 'ক্লাস চলাকালীন স্ক্রিন চালু রাখুন' : 'Keep screen awake while teaching'}
                </span>
                <input
                  type="checkbox"
                  checked={wakeLockActive}
                  onChange={(e) => setWakeLockActive(e.target.checked)}
                  className="accent-[var(--brand)] w-3.5 h-3.5 cursor-pointer"
                />
              </label>
            </div>
          </div>
        </>
      )}

      {/* Slide-over Contents, Marks & Playlist Drawer */}
      {isTocOpen && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="flex-1 bg-black/40"
            onClick={() => setIsTocOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-label={t.reader.contentsAndMarks}
            className={`w-[336px] max-w-[90vw] h-full border-l shadow-2xl flex flex-col ${palette.panelBg} ${palette.border}`}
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
                          <BookOpen className="w-3.5 h-3.5 inline" />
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
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 flex flex-col gap-1.5">
                {sortedMarks.length === 0 ? (
                  <div className="py-12 px-3 text-center flex flex-col items-center gap-2">
                    <Bookmark className={`w-7 h-7 opacity-40 ${palette.muted}`} />
                    <p className="text-xs font-semibold">{t.reader.noMarksYet}</p>
                  </div>
                ) : (
                  sortedMarks.map((mark) => {
                    const markHex = resolveMarkHex(mark);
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
                              if (mark.rect?.surface === 'notebook') {
                                setNotebookOpen(true);
                              }
                              setIsTocOpen(false);
                            }}
                            className="flex-1 min-w-0 text-left flex items-start gap-2 cursor-pointer"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full mt-1 shrink-0 border border-black/15"
                              style={{ backgroundColor: markHex }}
                            />
                            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                              <div className="flex items-center gap-1.5 text-xs font-semibold">
                                {mark.mark_type === 'bookmark' ? (
                                  <Bookmark className="w-3 h-3 shrink-0" />
                                ) : mark.rect?.surface === 'notebook' ? (
                                  <BookOpen className="w-3 h-3 shrink-0 text-[var(--brand)]" />
                                ) : (
                                  <Highlighter className="w-3 h-3 shrink-0" />
                                )}
                                <span className="font-mono tabular-nums">
                                  {lang === 'bn'
                                    ? `পৃষ্ঠা ${formatNumber(mark.page_number)}`
                                    : `Page ${formatNumber(mark.page_number)}`}
                                </span>
                                {mark.rect?.surface === 'notebook' && (
                                  <span className={`text-[10px] font-medium ${palette.muted}`}>
                                    · {lang === 'bn' ? 'নোটবুক' : 'Notebook'}
                                  </span>
                                )}
                              </div>
                              {(mark.rect?.text || mark.note) && !isEditing && (
                                <p className={`text-xs leading-snug break-words ${palette.muted}`}>
                                  {mark.rect?.text || mark.note}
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
                              onClick={() => handleDeleteMarkInstant(mark)}
                              aria-label={t.reader.removeMark}
                              className="p-1.5 rounded-md text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
                    numPages > 1 && (
                      <div className="p-3 grid grid-cols-3 gap-2">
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
                                {formatNumber(target)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* Main Core Reader Viewport + Companion Teacher Notebook Split */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {loadingStage === 'ready' && renderQueue && numPages > 0 ? (
          <div
            className={`flex-1 min-h-0 flex flex-col md:flex-row transition-opacity duration-300 ease-out ${
              isRevealingReader || !isOpeningOverlayVisible
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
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
                lang={lang}
                topOffsetPx={
                  showEditToolbar
                    ? 104
                    : showTopPageMenu
                      ? hasPlaylistTopStrip
                        ? 162
                        : 130
                      : 60
                }
                onPageChange={handleViewportPageChange}
                onZoomChange={setZoom}
                onToggleChrome={handleToggleChrome}
                onDismissPopovers={handleDismissPopovers}
                onPagePainted={(pageNum) => {
                  if (pageNum === initialStartPage || Math.abs(pageNum - currentPageRef.current) <= 1) {
                    setIsFirstPagePainted(true);
                  }
                }}
                bookmarksByPage={bookmarksByPage}
                highlightsByPage={highlightsByPage}
                editingTool={effectiveEditingTool}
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
                selectedMarkId={
                  activeInspector?.mode === 'highlight' ? activeInspector.mark.id : null
                }
                onSelectMark={handleSelectMark}
                onBookmarkRibbonClick={(p) => openBookmarkInspector(p)}
                onCreateAnnotation={handleCreateAnnotation}
                onDeleteMark={handleDeleteMarkInstant}
                onCommitEraseBatch={handleCommitEraseBatch}
                onMoveMark={handleMoveMark}
                onEyedropColor={handleEyedropColor}
              />
            </div>

            <TeacherNotebookSheet
              open={notebookOpen}
              currentPage={currentPage}
              numPages={numPages}
              notebookMarksByPage={notebookMarksByPage}
              paperStyle={paperStyle}
              activeHex={activeHex}
              activeStrokeW={activeStrokeW}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              lang={lang}
              palette={palette}
              formatNumber={formatNumber}
              onChangePaperStyle={setPaperStyle}
              onChangeHex={setActiveHex}
              onGoToPage={(p) => goToPage(p, false)}
              onCreateNotebookMark={handleCreateAnnotation}
              onSelectMark={handleSelectMark}
              onDeleteMark={handleDeleteMarkInstant}
              onCommitEraseBatch={handleCommitEraseBatch}
              onClearPageNotebook={(p, ms) => void handleClearPageNotebook(p, ms)}
              onUndo={() => void handleUndo()}
              onRedo={() => void handleRedo()}
              onClose={() => setNotebookOpen(false)}
              desktopTopOffsetPx={
                !chromeVisible
                  ? 0
                  : showEditToolbar
                    ? 100
                    : showTopPageMenu
                      ? hasPlaylistTopStrip
                        ? 156
                        : 124
                      : 52
              }
            />
          </div>
        ) : (
          (loadingStage === 'auth' || loadingStage === 'error') && (
            <div className="flex-1 min-h-0 flex items-center justify-center px-4 pt-14">
              {loadingStage === 'auth' && (
                <div className="flex flex-col items-center text-center gap-3.5 max-w-sm">
                  <div className="w-12 h-12 rounded-full bg-[var(--brand)]/12 text-[var(--brand)] flex items-center justify-center">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg sm:text-xl font-display font-bold">{t.book.loginToRead}</h2>
                  <div className="flex items-center gap-2.5 pt-1">
                    <Button
                      variant="primary"
                      onClick={() => openAuthModal('signin')}
                      icon={<LogIn className="w-4 h-4" />}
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
                    <AlertTriangle className="w-6 h-6" />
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

      {/* Compact Reset Zoom when Chrome Hidden */}
      {loadingStage === 'ready' && !isOpeningOverlayVisible && isZoomed && !chromeVisible && !activeInspector && (
        <button
          type="button"
          onClick={() => viewportRef.current?.animateZoomTo(1)}
          aria-label={t.reader.resetZoom}
          className={`fixed bottom-4 right-4 z-30 h-9 px-3 rounded-lg border shadow-md flex items-center gap-1.5 text-xs font-mono tabular-nums font-medium cursor-pointer ${palette.panelBg} ${palette.border}`}
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--brand)]" />
          <span>{Math.round(zoom * 100)}%</span>
        </button>
      )}

      {/* Contextual Bottom Mark Inspector Sheet (Bottom Page Menu moved to Top Scrollable Bar) */}
      {loadingStage === 'ready' && numPages > 0 && (isRevealingReader || !isOpeningOverlayVisible) && activeInspector && (
        <div className="fixed bottom-0 sm:bottom-4 inset-x-0 z-35 sm:px-6 pointer-events-none">
          <PdfEditingInspector
            mode={activeInspector.mode}
            pageNum={
              activeInspector.mode === 'bookmark'
                ? activeInspector.pageNum
                : activeInspector.mark.page_number
            }
            mark={
              activeInspector.mode === 'bookmark'
                ? bookmarksByPage[activeInspector.pageNum] || null
                : activeInspector.mark
            }
            defaultColor={activeHighlightColor}
            defaultHex={activeHex}
            saving={savingMark}
            lang={lang}
            palette={palette}
            formatNumber={formatNumber}
            placeholderText={t.reader.markNotePlaceholder}
            onSave={handleSaveInspector}
            onDelete={handleDeleteMarkInstant}
            onClose={() => setActiveInspector(null)}
          />
        </div>
      )}

      {/* Apple iPadOS Color Picker & Stroke/Eraser Size Sheet */}
      <PdfAppleColorPicker
        open={colorPickerOpen}
        hex={activeHex}
        opacity={activeOpacity}
        strokeWidth={activeStrokeW}
        showStrokeControls={
          editingTool === 'pen' ||
          editingTool === 'fountain' ||
          editingTool === 'pencil' ||
          editingTool === 'marker' ||
          editingTool === 'crayon' ||
          editingTool === 'shape' ||
          editingTool === 'eraser'
        }
        isEraser={editingTool === 'eraser'}
        savedSwatches={savedSwatches}
        lang={lang}
        palette={palette}
        onChangeHex={setActiveHex}
        onChangeOpacity={setActiveOpacity}
        onChangeStrokeWidth={setActiveStrokeW}
        onAddSavedSwatch={handleAddSavedSwatch}
        onStartEyedropper={() => {
          setEditingTool('eyedropper');
          showMarkNotice(lang === 'bn' ? 'রঙ নিতে পৃষ্ঠায় ট্যাপ করুন' : 'Tap page to pick color');
        }}
        onClose={() => setColorPickerOpen(false)}
      />

      {/* Apple Notes / Preview Signature Pad Modal */}
      <PdfSignatureModal
        open={signatureModalOpen}
        inkHex={activeHex === '#FFCC00' ? '#1C1C1E' : activeHex}
        lang={lang}
        palette={palette}
        onSelectSignature={(paths) => {
          setPendingSignaturePaths(paths);
          setSignatureModalOpen(false);
          setEditingTool('signature');
          showMarkNotice(
            lang === 'bn' ? 'স্বাক্ষর বসাতে পৃষ্ঠায় ট্যাপ করুন' : 'Tap page to place signature'
          );
        }}
        onClose={() => setSignatureModalOpen(false)}
      />
    </div>
  );
};
