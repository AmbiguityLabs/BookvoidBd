/**
 * e-bookBd — Strict-Range PDF Reader Screen (PDFGate v4.9.1)
 *
 * Strictly complies with PDFGate v4.9.1 backend rules:
 *  - NEVER uses <iframe>, <embed>, <object>, or direct full GET without Range.
 *  - Always authenticates & verifies quota via POST /download/ticket (scope: "read").
 *  - Uses PDF.js PDFDataRangeTransport with disableAutoFetch: true, disableStream: true,
 *    and 128 KB (131072 B) aligned byte-range requests (strictly <= max_chunk_bytes).
 *  - Caches fetched 128 KB chunks persistently in IndexedDB keyed by `book_id:sha256`
 *    with `device_cache_sec` TTL for near-instant reloads.
 *  - Lazy <canvas> rendering: keeps only `currentPage ± 2` pages rendered in memory
 *    and frees distant canvases (`canvas.width = 0; canvas.height = 0`).
 *  - Auto-refreshes signed ticket ~5 minutes before `ticket.exp` seamlessly in-place.
 *  - Inline page-by-page Ad Slots (<ReaderAdSlot />) every 3 pages.
 *  - Opens at `ticket.last_page` and debounces `POST /book/event` (`action: "read"`).
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  Sun,
  Moon,
  BookOpen,
  ScrollText,
  FileText,
  HardDrive,
  RefreshCw,
  Check,
  RotateCcw,
  Download,
} from 'lucide-react';
import type { Book, PdfTicketResponse } from '../../types';
import { requestPdfTicket, reportBookEvent, WorkerApiError } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import {
  PDF_CACHE_CHUNK_SIZE,
  makePdfCacheKey,
  getCachedChunk,
  putCachedChunk,
  getBookCacheMeta,
} from '../../utils/pdfCache';
import { Button } from '../ui/Button';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import { ReaderAdSlot, type ReaderTheme } from '../ui/ReaderAdSlot';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const RENDER_WINDOW = 2; // Render currentPage ± 2 pages only
const AD_EVERY_N_PAGES = 3; // Inline ad slot after every 3rd page
const MAX_SINGLE_HTTP_RANGE = 2097152; // 2 MB coalesced cap (always <= backend READ_CHUNK_MB / 4 MB)

type ViewMode = 'scroll' | 'single';

interface PdfReaderScreenProps {
  book: Book;
  onClose: () => void;
  onRequestDownload?: () => void;
}

/**
 * Custom PDF.js Range Transport that:
 * 1. Serves aligned 128 KB blocks from IndexedDB when available.
 * 2. Fetches missing blocks via strict HTTP `Range: bytes=start-end` requests.
 * 3. Transparently swaps signed ticket URLs on auto-refresh or 410 expiry.
 */
class CachedStrictRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  private readonly totalLength: number;
  private readonly cacheKey: string;
  private readonly bookMeta: {
    bookId: string;
    sha256: string;
    title: string;
    author: string;
    sizeBytes: number;
    ttlSec: number;
  };
  private readonly maxHttpRange: number;
  private readonly getTicketUrl: () => string;
  private readonly refreshTicket: () => Promise<string | null>;
  private readonly onCacheActivity: (cachedDelta: number, fromCache: boolean) => void;
  private readonly inFlight = new Map<number, Promise<Uint8Array>>();
  private readonly abortControllers = new Set<AbortController>();
  private aborted = false;

  constructor(params: {
    totalLength: number;
    cacheKey: string;
    bookMeta: {
      bookId: string;
      sha256: string;
      title: string;
      author: string;
      sizeBytes: number;
      ttlSec: number;
    };
    maxChunkBytes: number;
    getTicketUrl: () => string;
    refreshTicket: () => Promise<string | null>;
    onCacheActivity: (cachedDelta: number, fromCache: boolean) => void;
  }) {
    super(params.totalLength, null as unknown as Uint8Array, true);
    this.totalLength = params.totalLength;
    this.cacheKey = params.cacheKey;
    this.bookMeta = params.bookMeta;
    this.maxHttpRange = Math.max(
      PDF_CACHE_CHUNK_SIZE,
      Math.min(params.maxChunkBytes || 4194304, MAX_SINGLE_HTTP_RANGE)
    );
    this.getTicketUrl = params.getTicketUrl;
    this.refreshTicket = params.refreshTicket;
    this.onCacheActivity = params.onCacheActivity;
  }

  private async fetchRangeBytes(
    start: number,
    endInclusive: number,
    allowRefresh = true
  ): Promise<Uint8Array> {
    if (this.aborted) {
      throw new Error('Reader closed');
    }

    const controller = new AbortController();
    this.abortControllers.add(controller);

    try {
      const url = this.getTicketUrl();
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Range: `bytes=${start}-${endInclusive}`,
        },
        signal: controller.signal,
      });

      // Refresh ticket automatically on expiry (410/401) OR IP/ASN network change (403)
      if ((res.status === 410 || res.status === 401 || res.status === 403) && allowRefresh) {
        const refreshed = await this.refreshTicket();
        if (refreshed) {
          return this.fetchRangeBytes(start, endInclusive, false);
        }
      }

      if (res.status !== 206 && res.status !== 200) {
        throw new Error(`HTTP Range error (${res.status})`);
      }

      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const expected = endInclusive - start + 1;
      // Guard against servers returning full 200 on tiny files
      if (res.status === 200 && bytes.byteLength > expected) {
        return bytes.subarray(start, endInclusive + 1);
      }
      return bytes;
    } finally {
      this.abortControllers.delete(controller);
    }
  }

  private async loadAlignedChunk(chunkIndex: number): Promise<Uint8Array> {
    const existing = this.inFlight.get(chunkIndex);
    if (existing) return existing;

    const promise = (async () => {
      const cached = await getCachedChunk(this.cacheKey, chunkIndex);
      if (cached) {
        this.onCacheActivity(0, true);
        return cached;
      }

      const start = chunkIndex * PDF_CACHE_CHUNK_SIZE;
      const endInclusive = Math.min(this.totalLength - 1, start + PDF_CACHE_CHUNK_SIZE - 1);
      const bytes = await this.fetchRangeBytes(start, endInclusive);

      // Persist asynchronously to IndexedDB
      putCachedChunk(
        {
          cacheKey: this.cacheKey,
          ...this.bookMeta,
        },
        chunkIndex,
        bytes
      ).catch(() => {});

      this.onCacheActivity(bytes.byteLength, false);
      return bytes;
    })();

    this.inFlight.set(chunkIndex, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(chunkIndex);
    }
  }

  private async fetchMissingContiguousChunks(indices: number[]): Promise<Map<number, Uint8Array>> {
    const result = new Map<number, Uint8Array>();
    if (indices.length === 0) return result;

    const maxBlocksPerReq = Math.max(1, Math.floor(this.maxHttpRange / PDF_CACHE_CHUNK_SIZE));
    let cursor = 0;

    while (cursor < indices.length) {
      const startIdx = indices[cursor];
      let endIdx = startIdx;
      while (
        cursor + 1 < indices.length &&
        indices[cursor + 1] === endIdx + 1 &&
        endIdx - startIdx + 1 < maxBlocksPerReq
      ) {
        cursor++;
        endIdx = indices[cursor];
      }
      cursor++;

      if (startIdx === endIdx) {
        const bytes = await this.loadAlignedChunk(startIdx);
        result.set(startIdx, bytes);
      } else {
        const byteStart = startIdx * PDF_CACHE_CHUNK_SIZE;
        const byteEndInclusive = Math.min(
          this.totalLength - 1,
          (endIdx + 1) * PDF_CACHE_CHUNK_SIZE - 1
        );
        const combined = await this.fetchRangeBytes(byteStart, byteEndInclusive);

        for (let idx = startIdx; idx <= endIdx; idx++) {
          const relStart = (idx - startIdx) * PDF_CACHE_CHUNK_SIZE;
          const expectedBlockLen = Math.min(
            PDF_CACHE_CHUNK_SIZE,
            this.totalLength - idx * PDF_CACHE_CHUNK_SIZE
          );
          if (relStart >= combined.byteLength) {
            // Backend clamped this 206 response (READ_CHUNK_MB); fetch remaining chunk individually
            const remainder = await this.loadAlignedChunk(idx);
            result.set(idx, remainder);
            continue;
          }
          const relEnd = Math.min(combined.byteLength, relStart + expectedBlockLen);
          const block = combined.slice(relStart, relEnd);
          if (block.byteLength < expectedBlockLen) {
            const remainder = await this.loadAlignedChunk(idx);
            result.set(idx, remainder);
            continue;
          }
          result.set(idx, block);

          if (this.bookMeta.ttlSec > 0) {
            putCachedChunk(
              {
                cacheKey: this.cacheKey,
                ...this.bookMeta,
              },
              idx,
              block
            ).catch(() => {});
          }
          this.onCacheActivity(this.bookMeta.ttlSec > 0 ? block.byteLength : 0, false);
        }
      }
    }

    return result;
  }

  requestDataRange(begin: number, end: number): void {
    if (this.aborted) return;

    const safeBegin = Math.max(0, begin);
    const safeEnd = Math.min(this.totalLength, end);
    if (safeEnd <= safeBegin) {
      this.onDataRange(safeBegin, new Uint8Array(0));
      return;
    }

    const firstChunk = Math.floor(safeBegin / PDF_CACHE_CHUNK_SIZE);
    const lastChunk = Math.floor((safeEnd - 1) / PDF_CACHE_CHUNK_SIZE);

    (async () => {
      try {
        const chunkMap = new Map<number, Uint8Array>();
        const missing: number[] = [];

        // Check IndexedDB first in parallel
        await Promise.all(
          Array.from({ length: lastChunk - firstChunk + 1 }, async (_, offset) => {
            const idx = firstChunk + offset;
            const cached = await getCachedChunk(this.cacheKey, idx);
            if (cached) {
              chunkMap.set(idx, cached);
              this.onCacheActivity(0, true);
            } else {
              missing.push(idx);
            }
          })
        );

        if (this.aborted) return;

        if (missing.length > 0) {
          missing.sort((a, b) => a - b);
          const fetched = await this.fetchMissingContiguousChunks(missing);
          fetched.forEach((bytes, idx) => chunkMap.set(idx, bytes));
        }

        if (this.aborted) return;

        const out = new Uint8Array(safeEnd - safeBegin);
        let writeOffset = 0;
        for (let idx = firstChunk; idx <= lastChunk; idx++) {
          const block = chunkMap.get(idx);
          if (!block) continue;
          const blockStart = idx * PDF_CACHE_CHUNK_SIZE;
          const sliceStart = Math.max(0, safeBegin - blockStart);
          const sliceEnd = Math.min(block.byteLength, safeEnd - blockStart);
          if (sliceEnd > sliceStart) {
            out.set(block.subarray(sliceStart, sliceEnd), writeOffset);
            writeOffset += sliceEnd - sliceStart;
          }
        }

        this.onDataRange(safeBegin, out);
      } catch (err) {
        if (!this.aborted) {
          console.warn(`[PdfReader] Range ${safeBegin}-${safeEnd} failed:`, err);
        }
      }
    })();
  }

  abort(): void {
    this.aborted = true;
    this.abortControllers.forEach((c) => c.abort());
    this.abortControllers.clear();
    this.inFlight.clear();
  }
}

interface LazyPdfPageProps {
  pdfDoc: PDFDocumentProxy;
  pageNum: number;
  shouldRender: boolean;
  displayWidth: number;
  defaultAspectRatio: number;
  theme: ReaderTheme;
  invertInDark: boolean;
  onRegisterRef: (pageNum: number, el: HTMLDivElement | null) => void;
  onRetryTrigger?: number;
}

const LazyPdfPage: React.FC<LazyPdfPageProps> = React.memo(
  ({
    pdfDoc,
    pageNum,
    shouldRender,
    displayWidth,
    defaultAspectRatio,
    theme,
    invertInDark,
    onRegisterRef,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
    const [aspectRatio, setAspectRatio] = useState<number>(defaultAspectRatio);
    const [status, setStatus] = useState<'idle' | 'rendering' | 'done' | 'error'>('idle');
    const [retryCount, setRetryCount] = useState(0);

    const estHeight = Math.max(200, Math.round(displayWidth * aspectRatio));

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
        setStatus('idle');
        return;
      }

      if (!canvas) return;
      let cancelled = false;
      setStatus('rendering');

      (async () => {
        try {
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) return;

          const baseViewport = page.getViewport({ scale: 1 });
          if (baseViewport.width > 0 && baseViewport.height > 0) {
            const ratio = baseViewport.height / baseViewport.width;
            setAspectRatio(ratio);
          }

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssScale = displayWidth / baseViewport.width;
          const scaledViewport = page.getViewport({ scale: cssScale * dpr });

          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx || cancelled) return;

          if (renderTaskRef.current) {
            try {
              renderTaskRef.current.cancel();
            } catch {}
          }

          canvas.width = Math.floor(scaledViewport.width);
          canvas.height = Math.floor(scaledViewport.height);
          canvas.style.width = `${Math.floor(displayWidth)}px`;
          canvas.style.height = `${Math.floor(displayWidth * (baseViewport.height / baseViewport.width))}px`;

          const task = page.render({
            canvasContext: ctx,
            viewport: scaledViewport,
            canvas,
          });
          renderTaskRef.current = task;

          await task.promise;
          if (!cancelled) {
            setStatus('done');
          }
        } catch (err: any) {
          if (cancelled || err?.name === 'RenderingCancelledException') return;
          console.warn(`[PdfReader] Error rendering page ${pageNum}:`, err);
          setStatus('error');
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
    }, [pdfDoc, pageNum, shouldRender, displayWidth, retryCount]);

    const filterClass =
      theme === 'dark' && invertInDark
        ? 'invert-[0.88] hue-rotate-180 contrast-[0.95]'
        : theme === 'sepia'
        ? 'sepia-[0.22] contrast-[0.98]'
        : '';

    const placeholderBg =
      theme === 'dark'
        ? 'bg-[#171A21] border-[#252A33]'
        : theme === 'sepia'
        ? 'bg-[#F5ECD7] border-[#DCCBA6]'
        : 'bg-white border-[#E4E1D9]';

    return (
      <div
        ref={(el) => onRegisterRef(pageNum, el)}
        data-page-number={pageNum}
        className={`relative mx-auto overflow-hidden rounded-sm border shadow-md transition-shadow ${placeholderBg}`}
        style={{
          width: `${Math.floor(displayWidth)}px`,
          minHeight: `${estHeight}px`,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          className={`block mx-auto select-none transition-opacity duration-150 ${filterClass} ${
            status === 'done' ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {status !== 'done' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs opacity-60">
            {status === 'error' ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRetryCount((c) => c + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>পৃষ্ঠা {pageNum} আবার চেষ্টা</span>
              </button>
            ) : shouldRender ? (
              <>
                <div className="w-6 h-6 rounded-full border-2 border-[var(--brand)] border-t-transparent animate-spin" />
                <span className="tabular-nums text-[11px]">{pageNum}</span>
              </>
            ) : (
              <span className="tabular-nums text-xs opacity-45">{pageNum}</span>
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

  const [loadingStage, setLoadingStage] = useState<'auth' | 'ticket' | 'document' | 'ready' | 'error'>('ticket');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(book.pages || 0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageInput, setPageInput] = useState<string>('1');
  const [defaultAspectRatio, setDefaultAspectRatio] = useState<number>(1.414); // A4 default

  // Reader UI Preferences
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(() => {
    try {
      const saved = localStorage.getItem('ebookbd_reader_theme') as ReaderTheme | null;
      if (saved === 'light' || saved === 'sepia' || saved === 'dark') return saved;
    } catch {}
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });
  const [invertInDark, setInvertInDark] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<ViewMode>('scroll');
  const [zoom, setZoom] = useState<number>(1);
  const [chromeVisible, setChromeVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Device cache & sync indicators
  const [cachedBytes, setCachedBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(book.size_bytes || 0);
  const [usedDeviceCache, setUsedDeviceCache] = useState<boolean>(false);
  const [progressSaved, setProgressSaved] = useState<boolean>(false);
  const [singlePageTurns, setSinglePageTurns] = useState<number>(0);

  // Responsive container width
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(
    typeof window !== 'undefined' ? window.innerWidth : 900
  );

  // Refs for lifecycle & auto-refresh
  const ticketRef = useRef<PdfTicketResponse | null>(null);
  const ticketUrlRef = useRef<string>('');
  const refreshTimerRef = useRef<number | null>(null);
  const refreshingPromiseRef = useRef<Promise<string | null> | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const currentPageRef = useRef<number>(1);
  const lastReportedPageRef = useRef<number>(0);
  const suppressObserverRef = useRef<boolean>(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  currentPageRef.current = currentPage;

  // Save theme preference
  useEffect(() => {
    try {
      localStorage.setItem('ebookbd_reader_theme', readerTheme);
    } catch {}
  }, [readerTheme]);

  // Track viewport width for crisp responsive page sizing
  useEffect(() => {
    const updateWidth = () => {
      const containerW = scrollContainerRef.current?.clientWidth || window.innerWidth;
      setViewportWidth(containerW);
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Issue or refresh a read ticket (shared by initial boot, auto-refresh timer, and 410 retry)
  const acquireReadTicket = useCallback(async (): Promise<PdfTicketResponse> => {
    if (!token) {
      throw new WorkerApiError(401, 'বই পড়ার জন্য প্রথমে লগইন করুন।');
    }
    let turnstileToken = '';
    if (config.turnstile_download) {
      turnstileToken = await getTurnstileToken('read', config.turnstile_sitekey);
    }
    const ticket = await requestPdfTicket(book.id, 'read', token, turnstileToken);
    ticketRef.current = ticket;
    ticketUrlRef.current = ticket.url;
    return ticket;
  }, [book.id, token, config.turnstile_download, config.turnstile_sitekey]);

  const scheduleTicketAutoRefresh = useCallback(
    (expSec?: number) => {
      if (refreshTimerRef.current) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      if (!expSec) return;
      const nowMs = Date.now();
      // Refresh ~5 minutes before ticket expires (min 60s)
      const refreshAtMs = expSec * 1000 - 5 * 60 * 1000;
      const delayMs = Math.max(60_000, refreshAtMs - nowMs);
      refreshTimerRef.current = window.setTimeout(async () => {
        try {
          const next = await acquireReadTicket();
          scheduleTicketAutoRefresh(next.exp);
        } catch (err) {
          console.warn('[PdfReader] Background ticket auto-refresh failed:', err);
        }
      }, delayMs);
    },
    [acquireReadTicket]
  );

  const refreshTicketInFlight = useCallback(async (): Promise<string | null> => {
    if (refreshingPromiseRef.current) return refreshingPromiseRef.current;
    refreshingPromiseRef.current = (async () => {
      try {
        const next = await acquireReadTicket();
        scheduleTicketAutoRefresh(next.exp);
        return next.url;
      } catch (err) {
        console.warn('[PdfReader] Ticket refresh error:', err);
        return null;
      } finally {
        refreshingPromiseRef.current = null;
      }
    })();
    return refreshingPromiseRef.current;
  }, [acquireReadTicket, scheduleTicketAutoRefresh]);

  // Main boot effect: verify auth -> POST /download/ticket -> PDF.js strict-range + IndexedDB
  useEffect(() => {
    if (!user || !token) {
      setLoadingStage('auth');
      return;
    }

    let cancelled = false;
    let activeDoc: PDFDocumentProxy | null = null;
    let activeTransport: CachedStrictRangeTransport | null = null;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

    (async () => {
      try {
        setLoadingStage('ticket');
        setErrorMsg(null);
        setPdfDoc(null);

        const ticket = await acquireReadTicket();
        if (cancelled) return;

        scheduleTicketAutoRefresh(ticket.exp);

        const resolvedSize = ticket.size_bytes || book.size_bytes || 0;
        const resolvedSha = ticket.sha256 || book.sha256 || 'default';
        const resolvedTtl =
          ticket.device_cache_sec ?? config.device_cache_sec ?? 604800;
        const maxChunkBytes =
          ticket.max_chunk_bytes || (config.read.max_chunk_mb || 4) * 1024 * 1024;
        const cacheKey = makePdfCacheKey(book.id, resolvedSha);

        setTotalBytes(resolvedSize);

        // Preload existing device cache stats for this book (only when device cache is enabled)
        if (resolvedTtl > 0) {
          const existingMeta = await getBookCacheMeta(cacheKey);
          if (!cancelled && existingMeta) {
            setCachedBytes(Math.min(resolvedSize || existingMeta.sizeBytes, existingMeta.cachedBytes));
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
            getTicketUrl: () => ticketUrlRef.current,
            refreshTicket: refreshTicketInFlight,
            onCacheActivity: (delta, fromCache) => {
              if (cancelled) return;
              if (fromCache) setUsedDeviceCache(true);
              if (delta > 0) {
                setCachedBytes((prev) => Math.min(resolvedSize, prev + delta));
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

        // Determine page 1 aspect ratio for accurate lazy-scroll placeholders
        try {
          const firstPage = await doc.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0 && !cancelled) {
            setDefaultAspectRatio(vp.height / vp.width);
          }
        } catch {}

        const startPage = Math.max(1, Math.min(doc.numPages, ticket.last_page || 1));
        setCurrentPage(startPage);
        setPageInput(String(startPage));
        lastReportedPageRef.current = startPage;
        setLoadingStage('ready');

        // Scroll to saved `last_page` once slots mount
        if (startPage > 1) {
          window.setTimeout(() => {
            const el = pageElsRef.current.get(startPage);
            if (el) {
              suppressObserverRef.current = true;
              el.scrollIntoView({ behavior: 'auto', block: 'start' });
              window.setTimeout(() => {
                suppressObserverRef.current = false;
              }, 350);
            }
          }, 120);
        }
      } catch (err: any) {
        if (cancelled) return;
        console.error('[PdfReader] Boot error:', err);
        let msg =
          lang === 'bn'
            ? 'পিডিএফ লোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
            : 'Could not open PDF. Please try again.';
        if (err instanceof WorkerApiError && err.detail) {
          msg = err.detail;
        } else if (err?.message && !/worker|cors|fetch/i.test(err.message)) {
          msg = err.message;
        }
        setErrorMsg(msg);
        setLoadingStage('error');
      }
    })();

    return () => {
      cancelled = true;
      if (refreshTimerRef.current) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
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
    token,
    reloadNonce,
    acquireReadTicket,
    scheduleTicketAutoRefresh,
    refreshTicketInFlight,
    config.device_cache_sec,
    config.read.max_chunk_mb,
    lang,
  ]);

  // Debounced POST /book/event (4s after page change per PDFGate v4.9.1 Optimized)
  useEffect(() => {
    if (loadingStage !== 'ready' || !token || currentPage < 1) return;
    if (currentPage === lastReportedPageRef.current) return;

    const timer = window.setTimeout(() => {
      const targetPage = currentPage;
      reportBookEvent({ book_id: book.id, action: 'read', last_page: targetPage }, token).then(
        () => {
          lastReportedPageRef.current = targetPage;
          setProgressSaved(true);
          window.setTimeout(() => setProgressSaved(false), 1800);
        }
      );
    }, 4000);

    return () => window.clearTimeout(timer);
  }, [currentPage, loadingStage, book.id, token]);

  // Flush unsaved last_page on unmount / visibility hidden
  useEffect(() => {
    const flushProgress = () => {
      if (token && currentPageRef.current > 0 && currentPageRef.current !== lastReportedPageRef.current) {
        lastReportedPageRef.current = currentPageRef.current;
        reportBookEvent(
          { book_id: book.id, action: 'read', last_page: currentPageRef.current },
          token,
          { keepalive: true }
        );
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushProgress();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      flushProgress();
    };
  }, [book.id, token]);

  // Keep page input synced
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Track visible page in scroll mode via IntersectionObserver
  useEffect(() => {
    if (loadingStage !== 'ready' || viewMode !== 'scroll' || numPages <= 0) return;
    const rootEl = scrollContainerRef.current;
    if (!rootEl) return;

    const ratios = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        if (suppressObserverRef.current) return;
        for (const entry of entries) {
          const num = Number((entry.target as HTMLElement).dataset.pageNumber);
          if (!num) continue;
          if (entry.isIntersecting) {
            ratios.set(num, entry.intersectionRatio);
          } else {
            ratios.delete(num);
          }
        }
        let bestPage = currentPageRef.current;
        let bestRatio = -1;
        ratios.forEach((r, p) => {
          if (r > bestRatio) {
            bestRatio = r;
            bestPage = p;
          }
        });
        if (bestRatio > 0 && bestPage !== currentPageRef.current) {
          setCurrentPage(bestPage);
        }
      },
      {
        root: rootEl,
        threshold: [0.1, 0.25, 0.5, 0.75],
      }
    );

    pageElsRef.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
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
      if (viewMode === 'single') {
        setSinglePageTurns((n) => n + 1);
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      } else {
        const el = pageElsRef.current.get(clamped);
        if (el) {
          suppressObserverRef.current = true;
          el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
          window.setTimeout(() => {
            suppressObserverRef.current = false;
          }, 420);
        }
      }
    },
    [numPages, viewMode]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToPage(currentPageRef.current + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(currentPageRef.current - 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPage, onClose]);

  const toggleFullscreen = () => {
    if (!rootRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      rootRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!isNaN(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  // Compute crisp responsive canvas width
  const basePageWidth = Math.min(820, Math.max(260, viewportWidth - (viewportWidth < 640 ? 24 : 64)));
  const displayWidth = Math.round(basePageWidth * zoom);

  const cachedPct =
    totalBytes > 0 ? Math.min(100, Math.round((cachedBytes / totalBytes) * 100)) : 0;

  const bgClass =
    readerTheme === 'dark'
      ? 'bg-[#0C0E12] text-[#E6E8EC]'
      : readerTheme === 'sepia'
      ? 'bg-[#EADFC5] text-[#2F2618]'
      : 'bg-[#ECEAE3] text-[#18181B]';

  const barClass =
    readerTheme === 'dark'
      ? 'bg-[#12151B]/95 border-[#242933] text-[#E6E8EC]'
      : readerTheme === 'sepia'
      ? 'bg-[#F3E9D2]/95 border-[#D7C6A2] text-[#2F2618]'
      : 'bg-[#FFFFFF]/95 border-[#DFDCD3] text-[#18181B]';

  const pillBtnClass =
    readerTheme === 'dark'
      ? 'hover:bg-[#222732] text-[#C5CBD4]'
      : readerTheme === 'sepia'
      ? 'hover:bg-[#E2D3B1] text-[#4C3D25]'
      : 'hover:bg-[#F1EFEA] text-[#45474C]';

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden transition-colors duration-200 ${bgClass}`}
    >
      {/* Top Reader Toolbar */}
      <header
        className={`shrink-0 border-b backdrop-blur-md transition-transform duration-200 z-20 ${barClass} ${
          chromeVisible ? 'translate-y-0' : '-translate-y-full absolute top-0 inset-x-0'
        }`}
      >
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 h-14 flex items-center justify-between gap-2">
          {/* Left: Back + Title */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${pillBtnClass}`}
              aria-label={t.reader.close}
              title={t.reader.close}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex flex-col">
              <h1 className="text-xs sm:text-sm font-display font-bold truncate leading-tight">
                {book.title}
              </h1>
              <div className="flex items-center gap-2 text-[11px] opacity-70 truncate">
                <span className="truncate">{book.author}</span>
                {usedDeviceCache && cachedPct > 0 && (
                  <span
                    className="hidden sm:inline-flex items-center gap-1 text-[10px] font-medium text-[var(--brand)] shrink-0"
                    title={
                      lang === 'bn'
                        ? `ডিভাইস ক্যাশে ${formatFileSize(cachedBytes)} সংরক্ষিত আছে`
                        : `${formatFileSize(cachedBytes)} cached on device`
                    }
                  >
                    <HardDrive className="w-3 h-3" />
                    {formatNumber(cachedPct)}%
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Reader Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {/* View Mode Toggle: Scroll / Single Page */}
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'scroll' ? 'single' : 'scroll'))}
              className={`p-2 rounded-full transition-colors cursor-pointer ${pillBtnClass}`}
              title={
                viewMode === 'scroll'
                  ? lang === 'bn'
                    ? 'একক পৃষ্ঠা মোড'
                    : 'Single page mode'
                  : lang === 'bn'
                  ? 'স্ক্রোল মোড'
                  : 'Vertical scroll mode'
              }
            >
              {viewMode === 'scroll' ? (
                <FileText className="w-4 h-4" />
              ) : (
                <ScrollText className="w-4 h-4" />
              )}
            </button>

            {/* Zoom Controls (desktop + tablet) */}
            <div className="hidden sm:flex items-center gap-0.5 border-x border-current/10 px-1 mx-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${pillBtnClass}`}
                title={t.reader.zoomOut}
                aria-label={t.reader.zoomOut}
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className={`px-1.5 py-1 text-[11px] font-mono tabular-nums rounded-md transition-colors cursor-pointer ${pillBtnClass}`}
                title={t.reader.resetZoom}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${pillBtnClass}`}
                title={t.reader.zoomIn}
                aria-label={t.reader.zoomIn}
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            {/* Theme Cycle: Light -> Sepia -> Dark */}
            <div className="flex items-center gap-0.5 bg-current/5 rounded-full p-0.5">
              <button
                type="button"
                onClick={() => setReaderTheme('light')}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  readerTheme === 'light'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'opacity-65 hover:opacity-100'
                }`}
                title={t.reader.themeLight}
                aria-label={t.reader.themeLight}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setReaderTheme('sepia')}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  readerTheme === 'sepia'
                    ? 'bg-[#F3E2BA] text-[#433319] shadow-xs'
                    : 'opacity-65 hover:opacity-100'
                }`}
                title={t.reader.themeSepia}
                aria-label={t.reader.themeSepia}
              >
                <BookOpen className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (readerTheme === 'dark') {
                    setInvertInDark((v) => !v);
                  } else {
                    setReaderTheme('dark');
                  }
                }}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  readerTheme === 'dark'
                    ? 'bg-[#262C38] text-amber-300 shadow-xs'
                    : 'opacity-65 hover:opacity-100'
                }`}
                title={
                  readerTheme === 'dark'
                    ? lang === 'bn'
                      ? 'ডার্ক পেজ ইনভার্ট টগল করুন'
                      : 'Toggle dark page inversion'
                    : t.reader.themeDark
                }
                aria-label={t.reader.themeDark}
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>

            {onRequestDownload && (
              <button
                type="button"
                onClick={onRequestDownload}
                className={`hidden md:inline-flex p-2 rounded-full transition-colors cursor-pointer ${pillBtnClass}`}
                title={t.book.downloadPdf}
                aria-label={t.book.downloadPdf}
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`hidden sm:inline-flex p-2 rounded-full transition-colors cursor-pointer ${pillBtnClass}`}
              title={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
              aria-label={isFullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto relative px-3 sm:px-6 py-4 sm:py-6"
        onClick={(e) => {
          if (loadingStage !== 'ready') return;
          const target = e.target as HTMLElement;
          if (target.closest('button, input, aside, a')) return;
          if (viewMode === 'single') {
            const rect = scrollContainerRef.current?.getBoundingClientRect();
            if (rect) {
              const relX = (e.clientX - rect.left) / rect.width;
              if (relX < 0.22 && currentPage > 1) {
                goToPage(currentPage - 1);
                return;
              }
              if (relX > 0.78 && currentPage < numPages) {
                goToPage(currentPage + 1);
                return;
              }
            }
          }
          setChromeVisible((v) => !v);
        }}
        onTouchStart={(e) => {
          if (viewMode !== 'single' || e.touches.length !== 1) return;
          touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          if (viewMode !== 'single' || !touchStartRef.current || e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
          const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            if (dx < 0 && currentPage < numPages) goToPage(currentPage + 1);
            else if (dx > 0 && currentPage > 1) goToPage(currentPage - 1);
          }
        }}
      >
        {/* State: Sign-in Required */}
        {loadingStage === 'auth' && (
          <div className="min-h-[65vh] flex flex-col items-center justify-center text-center gap-4 max-w-md mx-auto">
            <BookOpeningLoader size="md" />
            <h2 className="text-lg sm:text-xl font-display font-bold">
              {lang === 'bn' ? 'বই পড়তে লগইন করুন' : 'Sign in to read online'}
            </h2>
            <p className="text-xs sm:text-sm opacity-75">
              {lang === 'bn'
                ? 'আপনার পঠন অগ্রগতি সংরক্ষণ ও নিরাপদ স্ট্রিমিংয়ের জন্য অ্যাকাউন্টে প্রবেশ প্রয়োজন।'
                : 'Sign in to stream pages securely and sync your reading progress.'}
            </p>
            <div className="flex items-center gap-3 pt-1">
              <Button variant="primary" onClick={() => openAuthModal('signin')}>
                {t.profile.login}
              </Button>
              <Button variant="ghost" onClick={onClose}>
                {t.reader.close}
              </Button>
            </div>
          </div>
        )}

        {/* State: Ticket / Document Loading */}
        {(loadingStage === 'ticket' || loadingStage === 'document') && (
          <div className="min-h-[65vh] flex flex-col items-center justify-center text-center gap-4 max-w-sm mx-auto">
            <BookOpeningLoader size="lg" />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-display font-semibold">
                {loadingStage === 'ticket'
                  ? lang === 'bn'
                    ? 'নিরাপদ রিডিং টিকেট প্রস্তুত হচ্ছে…'
                    : 'Verifying reading access…'
                  : lang === 'bn'
                  ? 'পৃষ্ঠাগুলো সাজানো হচ্ছে…'
                  : 'Opening volume…'}
              </p>
              {usedDeviceCache && (
                <span className="text-xs text-[var(--brand)] font-medium">
                  {lang === 'bn' ? 'ডিভাইস ক্যাশ থেকে দ্রুত লোড হচ্ছে' : 'Loading from device cache'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* State: Error */}
        {loadingStage === 'error' && (
          <div className="min-h-[65vh] flex flex-col items-center justify-center text-center gap-4 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-full bg-[var(--danger-bg)] text-[var(--danger)] flex items-center justify-center font-bold text-lg">
              !
            </div>
            <h2 className="text-base sm:text-lg font-display font-bold">
              {lang === 'bn' ? 'পিডিএফ খোলা যায়নি' : 'Could not open PDF'}
            </h2>
            <p className="text-xs sm:text-sm opacity-80 leading-relaxed">{errorMsg}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setReloadNonce((n) => n + 1)}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                {t.states.retry}
              </Button>
              {onRequestDownload && (
                <Button variant="secondary" size="sm" onClick={onRequestDownload}>
                  {t.book.downloadPdf}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t.reader.close}
              </Button>
            </div>
          </div>
        )}

        {/* State: Ready — Vertical Continuous Scroll with Lazy Canvas & Inline Ad Slots */}
        {loadingStage === 'ready' && pdfDoc && viewMode === 'scroll' && (
          <div className="flex flex-col items-center gap-4 pb-16">
            {Array.from({ length: numPages }, (_, idx) => {
              const pageNum = idx + 1;
              const shouldRender = Math.abs(pageNum - currentPage) <= RENDER_WINDOW;
              const showAdAfter = pageNum % AD_EVERY_N_PAGES === 0 && pageNum < numPages;
              return (
                <React.Fragment key={pageNum}>
                  <LazyPdfPage
                    pdfDoc={pdfDoc}
                    pageNum={pageNum}
                    shouldRender={shouldRender}
                    displayWidth={displayWidth}
                    defaultAspectRatio={defaultAspectRatio}
                    theme={readerTheme}
                    invertInDark={invertInDark}
                    onRegisterRef={registerPageRef}
                  />
                  {showAdAfter && (
                    <ReaderAdSlot
                      slotIndex={Math.floor(pageNum / AD_EVERY_N_PAGES)}
                      afterPage={pageNum}
                      theme={readerTheme}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {/* State: Ready — Single Page Mode */}
        {loadingStage === 'ready' && pdfDoc && viewMode === 'single' && (
          <div className="flex flex-col items-center justify-center min-h-full gap-4 pb-16">
            <LazyPdfPage
              pdfDoc={pdfDoc}
              pageNum={currentPage}
              shouldRender
              displayWidth={displayWidth}
              defaultAspectRatio={defaultAspectRatio}
              theme={readerTheme}
              invertInDark={invertInDark}
              onRegisterRef={registerPageRef}
            />
            {singlePageTurns > 0 && currentPage % AD_EVERY_N_PAGES === 0 && (
              <ReaderAdSlot
                slotIndex={Math.floor(currentPage / AD_EVERY_N_PAGES)}
                afterPage={currentPage}
                theme={readerTheme}
                compact
              />
            )}
          </div>
        )}
      </div>

      {/* Bottom Navigation & Scrubber Bar */}
      {loadingStage === 'ready' && numPages > 0 && (
        <footer
          className={`shrink-0 border-t backdrop-blur-md transition-transform duration-200 z-20 ${barClass} ${
            chromeVisible ? 'translate-y-0' : 'translate-y-full absolute bottom-0 inset-x-0'
          }`}
        >
          <div className="max-w-4xl mx-auto px-3 sm:px-5 py-2.5 flex flex-col gap-2">
            {/* Page Scrubber Slider */}
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={numPages}
                value={currentPage}
                onChange={(e) => goToPage(Number(e.target.value), false)}
                aria-label={t.reader.jumpToPage}
                className="flex-1 accent-[var(--brand)] h-1.5 cursor-pointer"
              />
              {progressSaved && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ok)] shrink-0">
                  <Check className="w-3 h-3" />
                  {lang === 'bn' ? 'সংরক্ষিত' : 'Saved'}
                </span>
              )}
            </div>

            {/* Bottom Controls Row */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${pillBtnClass}`}
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">{lang === 'bn' ? 'পূর্ববর্তী' : 'Prev'}</span>
              </button>

              <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5 text-xs tabular-nums">
                <span className="opacity-70">{lang === 'bn' ? 'পৃষ্ঠা' : 'Page'}</span>
                <input
                  type="number"
                  min={1}
                  max={numPages}
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => {
                    const parsed = parseInt(pageInput, 10);
                    if (!isNaN(parsed) && parsed !== currentPage) goToPage(parsed);
                    else setPageInput(String(currentPage));
                  }}
                  className="w-14 text-center px-2 py-1 rounded-md border border-current/20 bg-transparent text-xs font-semibold focus:outline-hidden focus:border-[var(--brand)]"
                />
                <span className="opacity-70">/ {formatNumber(numPages)}</span>
              </form>

              {/* Mobile quick zoom */}
              <div className="flex sm:hidden items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                  className={`p-1.5 rounded-full ${pillBtnClass}`}
                  aria-label={t.reader.zoomOut}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                  className={`p-1.5 rounded-full ${pillBtnClass}`}
                  aria-label={t.reader.zoomIn}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={currentPage >= numPages}
                onClick={() => goToPage(currentPage + 1)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${pillBtnClass}`}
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
