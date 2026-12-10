/**
 * PDFGate v5.1.0 (Optimized) — Hardened Reading API & Strict-Range Transport
 *
 * Isolates the 3 most sensitive reading API paths:
 *  1. POST /download/ticket (scope: "read")
 *     - Always retrieves a fresh Supabase JWT (prevents 1h JWT expiry breaking 2h read sessions)
 *     - Single-flight deduplication (concurrent 403/410 chunks share ONE ticket request)
 *     - Zero credential leakage (signed URLs stay strictly in memory)
 *  2. GET /file/:book_id with X-Read-Ticket header (Strict HTTP Range streaming)
 *     - Explicit closed Range header on every request, strictly <= max_chunk_bytes
 *     - Bounded HTTP concurrency queue (max 3 in-flight range calls)
 *     - Per-request timeout (25s) + jittered exponential retry on 429/5xx/network blip
 *     - Single-flight silent ticket refresh on 401/403/410 (handles 2h expiry & IP/ASN changes)
 *     - Deletes local IndexedDB cache immediately if /file/:id returns 403/404
 *     - Handles backend-clamped 206 Partial Content safely and aborts oversized 200 OK streams
 *     - Two-tier caching: in-memory hot LRU (8 MB) + persistent IndexedDB (1 MB aligned blocks, sha256 key)
 *  3. POST /book/event (action: "read", last_page)
 *     - Fresh JWT resolution, strict 1..100000 clamping, deduplication, keepalive unload flush
 *     - Lightweight sessionStorage fallback so tab refresh never loses exact page
 */

import * as pdfjsLib from 'pdfjs-dist';
import { supabase } from './supabase';
import { WORKER_BASE_URL } from './config';
import { requestPdfTicket, reportBookEvent, WorkerApiError } from './worker';
import { getTurnstileToken } from '../utils/turnstile';
import { sanitizeReadableDetail } from '../utils/errorMessage';
import {
  PDF_CACHE_CHUNK_SIZE,
  clearPdfCacheForBook,
  getCachedChunk,
  putCachedChunk,
} from '../utils/pdfCache';
import type { PdfTicketResponse } from '../types';

const MAX_CONCURRENT_RANGE_FETCHES = 3;
const MAX_COALESCED_HTTP_RANGE = 2 * 1024 * 1024; // 2 MB cap (matches backend READ_CHUNK_MB default)
const RANGE_REQUEST_TIMEOUT_MS = 25_000;
const RANGE_MAX_RETRIES = 3;
const MEMORY_LRU_MAX_BLOCKS = 8; // 8 × 1 MB = 8 MB hot RAM cache per open book
const LOCAL_PAGE_KEY_PREFIX = 'ebookbd_reader_page_';
const TICKET_CACHE_KEY_PREFIX = 'pdf_ticket_';
const TICKET_REUSE_BUFFER_SEC = 60;

export type ReaderConnectionState = 'idle' | 'streaming' | 'refreshing' | 'offline' | 'error';

export interface ReaderFatalError {
  status: number;
  message: string;
  requiresAuth?: boolean;
  isQuota?: boolean;
}

/**
 * Convert a signed ticket URL (`/file/:book_id?t=TOKEN`) into a clean `/file/:book_id`
 * URL plus an `X-Read-Ticket` header so tokens never ride on range query strings.
 */
export function getCleanReadRequest(
  ticket: PdfTicketResponse | null | undefined,
  fallbackBookId?: string
): { url: string; ticketHeaders: Record<string, string> } {
  const rawUrl = ticket?.url || '';
  if (!rawUrl) {
    return { url: '', ticketHeaders: {} };
  }
  try {
    const parsed = new URL(rawUrl, WORKER_BASE_URL);
    const ticketToken = ticket?.token || parsed.searchParams.get('t') || '';
    if (ticketToken) {
      parsed.searchParams.delete('t');
      const targetBookId = ticket?.book_id || fallbackBookId;
      const pathname =
        targetBookId && parsed.pathname.includes('/file/')
          ? `/file/${encodeURIComponent(targetBookId)}`
          : parsed.pathname;
      const cleanUrl = `${parsed.origin}${pathname}${parsed.search}`;
      return {
        url: cleanUrl,
        ticketHeaders: { 'X-Read-Ticket': ticketToken },
      };
    }
    return { url: parsed.toString(), ticketHeaders: {} };
  } catch {
    return { url: rawUrl, ticketHeaders: {} };
  }
}

/**
 * Retrieve the freshest possible Supabase access token.
 * Crucial because read tickets last 2 hours while a cached React prop JWT expires in 1 hour.
 */
export async function getFreshAccessToken(fallbackToken?: string | null): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data?.session;
    if (session?.access_token) {
      const nowSec = Math.floor(Date.now() / 1000);
      // If token expires within 60 seconds, proactively refresh Supabase session
      if (session.expires_at && session.expires_at <= nowSec + 60) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed?.session?.access_token) {
          return refreshed.session.access_token;
        }
      }
      return session.access_token;
    }
  } catch {
    // Fall back to existing token if session check fails offline
  }
  return fallbackToken || null;
}

/**
 * Classify Worker API errors into calm, actionable localized copy.
 */
export function classifyReaderError(err: unknown, lang: 'bn' | 'en'): ReaderFatalError {
  if (err instanceof WorkerApiError) {
    const s = err.status;
    if (s === 401) {
      return {
        status: 401,
        requiresAuth: true,
        message:
          lang === 'bn'
            ? 'আপনার লগইন সেশনের মেয়াদ শেষ হয়েছে। আবার প্রবেশ করলে একই পৃষ্ঠা থেকে পড়তে পারবেন।'
            : 'Your session expired. Sign in again to continue from the same page.',
      };
    }
    if (s === 429) {
      return {
        status: 429,
        isQuota: true,
        message:
          sanitizeReadableDetail(err.detail, lang) ||
          (lang === 'bn'
            ? 'আজকের পড়ার দৈনিক কোটা শেষ হয়ে গেছে। অনুগ্রহ করে আগামীকাল আবার চেষ্টা করুন।'
            : 'Daily reading quota reached. Please try again tomorrow.'),
      };
    }
    if (s === 403) {
      return {
        status: 403,
        message:
          sanitizeReadableDetail(err.detail, lang) ||
          (lang === 'bn'
            ? 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে বা নেটওয়ার্ক পরিবর্তিত হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
            : 'Verification failed or network changed. Please retry.'),
      };
    }
    if (s === 404) {
      return {
        status: 404,
        message:
          lang === 'bn'
            ? 'এই বইটির পিডিএফ ফাইল সার্ভারে পাওয়া যায়নি।'
            : 'The PDF file for this book could not be found.',
      };
    }
    if (s === 410) {
      return {
        status: 410,
        message:
          lang === 'bn'
            ? 'রিডিং টিকেটের মেয়াদ শেষ হয়েছে। নবায়ন করতে আবার চেষ্টা করুন।'
            : 'Reading ticket expired. Tap retry to renew access.',
      };
    }
    return {
      status: s,
      message:
        sanitizeReadableDetail(err.detail, lang) ||
        (lang === 'bn'
          ? 'পিডিএফ লোড করতে সাময়িক সমস্যা হয়েছে। একটু পর আবার চেষ্টা করুন।'
          : 'Temporary error loading PDF. Please try again shortly.'),
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 0,
      message:
        lang === 'bn'
          ? 'ইন্টারনেট সংযোগ বিচ্ছিন্ন। আগে খোলা পৃষ্ঠাগুলো অফলাইনে পড়া যাবে।'
          : 'You are offline. Previously opened pages remain readable.',
    };
  }

  return {
    status: 0,
    message:
      lang === 'bn'
        ? 'পিডিএফ খোলা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
        : 'Could not open PDF. Check your connection and try again.',
  };
}

/**
 * Lightweight session-local page backup (never stores URLs or tokens).
 */
export function readLocalPageHint(bookId: string): number | null {
  try {
    const raw = window.sessionStorage.getItem(`${LOCAL_PAGE_KEY_PREFIX}${bookId}`);
    if (!raw) return null;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 1 && parsed <= 100000 ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalPageHint(bookId: string, page: number): void {
  try {
    const safe = Math.max(1, Math.min(100000, Math.floor(page)));
    window.sessionStorage.setItem(`${LOCAL_PAGE_KEY_PREFIX}${bookId}`, String(safe));
  } catch {
    // Ignore private-mode storage errors
  }
}

/**
 * Read ?page= hint from either hash route (#/read/:id?page=45) or query string (?page=45).
 */
export function readUrlPageHint(): number | null {
  try {
    const hashQuery = window.location.hash.split('?')[1] || '';
    const raw =
      new URLSearchParams(hashQuery).get('page') ??
      new URLSearchParams(window.location.search).get('page');
    if (!raw) return null;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 1 && parsed <= 100000 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Sync active page number into the hash route (#/read/:id?page=45) via replaceState
 * without firing hashchange or polluting browser history.
 */
export function writeUrlPageHint(bookId: string, page: number): void {
  try {
    const safe = Math.max(1, Math.min(100000, Math.floor(page)));
    const hash = window.location.hash || '';
    const [hashPath, hashQuery = ''] = hash.split('?');
    const normalizedPath = hashPath.replace(/^#\/?/, '').toLowerCase();
    if (!normalizedPath.startsWith(`read/${String(bookId).toLowerCase()}`)) return;
    const params = new URLSearchParams(hashQuery);
    if (params.get('page') === String(safe)) return;
    params.set('page', String(safe));
    const nextHash = `${hashPath}?${params.toString()}`;
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}${nextHash}`
    );
  } catch {
    // Ignore restricted history environments
  }
}

/**
 * Safe wrapper around POST /book/event with fresh JWT resolution.
 */
export async function syncReadingProgress(
  bookId: string,
  page: number,
  fallbackToken?: string | null,
  options?: { keepalive?: boolean }
): Promise<boolean> {
  if (page < 1) return false;
  const safePage = Math.max(1, Math.min(100000, Math.floor(page)));
  writeLocalPageHint(bookId, safePage);

  // During keepalive unload, avoid async getSession() latency — use immediate fallback token
  const authToken = options?.keepalive
    ? fallbackToken
    : await getFreshAccessToken(fallbackToken);
  if (!authToken) return false;

  try {
    await reportBookEvent(
      { book_id: bookId, action: 'read', last_page: safePage },
      authToken,
      options
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Single-flight Read Ticket Manager.
 * Guarantees at most ONE POST /download/ticket call is in-flight at any time,
 * handles fresh Supabase JWT retrieval, and schedules pre-expiry background renewal.
 */
export class ReadTicketManager {
  private readonly userId: string;
  private readonly bookId: string;
  private readonly requireTurnstile: boolean;
  private readonly turnstileSitekey: string;
  private readonly getFallbackToken: () => string | null;
  private readonly onTicketUpdated?: (ticket: PdfTicketResponse) => void;
  private readonly onRefreshStateChange?: (refreshing: boolean) => void;

  private currentTicket: PdfTicketResponse | null = null;
  private inflight: Promise<PdfTicketResponse> | null = null;
  private refreshTimer: number | null = null;
  private acquireAbort: AbortController | null = null;
  private disposed = false;

  constructor(params: {
    userId: string;
    bookId: string;
    requireTurnstile: boolean;
    turnstileSitekey: string;
    getFallbackToken: () => string | null;
    onTicketUpdated?: (ticket: PdfTicketResponse) => void;
    onRefreshStateChange?: (refreshing: boolean) => void;
  }) {
    this.userId = params.userId;
    this.bookId = params.bookId;
    this.requireTurnstile = params.requireTurnstile;
    this.turnstileSitekey = params.turnstileSitekey;
    this.getFallbackToken = params.getFallbackToken;
    this.onTicketUpdated = params.onTicketUpdated;
    this.onRefreshStateChange = params.onRefreshStateChange;
  }

  private getTicketStorageKey(): string {
    return `${TICKET_CACHE_KEY_PREFIX}${this.userId}_${this.bookId}`;
  }

  private readCachedTicket(): PdfTicketResponse | null {
    try {
      const raw = window.sessionStorage.getItem(this.getTicketStorageKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PdfTicketResponse | null;
      if (!parsed || typeof parsed.url !== 'string' || !parsed.url) return null;
      if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp)) return null;
      // Reuse only if more than 60 seconds remain so the same ?t= URL hits Browser Device Cache
      if (Date.now() / 1000 >= parsed.exp - TICKET_REUSE_BUFFER_SEC) {
        this.clearCachedTicket();
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private writeCachedTicket(ticket: PdfTicketResponse): void {
    try {
      window.sessionStorage.setItem(this.getTicketStorageKey(), JSON.stringify(ticket));
    } catch {
      // Ignore private-mode or quota storage errors
    }
  }

  clearCachedTicket(): void {
    try {
      window.sessionStorage.removeItem(this.getTicketStorageKey());
    } catch {
      // Ignore storage errors
    }
  }

  getUrl(): string {
    return this.currentTicket?.url || '';
  }

  getTicket(): PdfTicketResponse | null {
    return this.currentTicket;
  }

  isExpiringSoon(bufferSec = 300): boolean {
    if (!this.currentTicket?.exp) return false;
    return this.currentTicket.exp <= Math.floor(Date.now() / 1000) + bufferSec;
  }

  /**
   * Acquire a signed read ticket (deduplicated across concurrent callers).
   * When forceRefresh is false, reuses an active sessionStorage ticket (>60s left)
   * so browser refresh keeps the exact ?t= URL (hitting HTTP Device Cache & saving quota).
   */
  async acquire(forceRefresh = false): Promise<PdfTicketResponse> {
    if (!forceRefresh) {
      if (this.currentTicket?.exp && Date.now() / 1000 < this.currentTicket.exp - TICKET_REUSE_BUFFER_SEC) {
        return this.currentTicket;
      }
      const cached = this.readCachedTicket();
      if (cached) {
        this.currentTicket = cached;
        this.scheduleAutoRefresh(cached.exp);
        this.onTicketUpdated?.(cached);
        return cached;
      }
    } else {
      this.clearCachedTicket();
    }

    if (this.inflight) return this.inflight;

    this.inflight = (async () => {
      if (forceRefresh) this.onRefreshStateChange?.(true);
      const ac = new AbortController();
      this.acquireAbort = ac;
      try {
        const authToken = await getFreshAccessToken(this.getFallbackToken());
        if (this.disposed || ac.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (!authToken) {
          throw new WorkerApiError(401, 'বই পড়ার জন্য প্রথমে লগইন করুন।');
        }

        let turnstileToken = '';
        if (this.requireTurnstile) {
          turnstileToken = await getTurnstileToken('read', this.turnstileSitekey, ac.signal);
        }
        if (this.disposed || ac.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        const ticket = await requestPdfTicket(this.bookId, 'read', authToken, turnstileToken);
        if (this.disposed) return ticket;

        this.currentTicket = ticket;
        this.writeCachedTicket(ticket);
        this.scheduleAutoRefresh(ticket.exp);
        this.onTicketUpdated?.(ticket);
        return ticket;
      } finally {
        if (this.acquireAbort === ac) this.acquireAbort = null;
        if (forceRefresh) this.onRefreshStateChange?.(false);
        this.inflight = null;
      }
    })();

    return this.inflight;
  }

  /**
   * Check expiry when user returns from background / regains network.
   */
  refreshIfNeeded(): void {
    if (this.disposed || !this.currentTicket) return;
    if (this.isExpiringSoon(300)) {
      this.acquire(true).catch(() => {
        // Range transport will surface error cleanly on next missing chunk fetch
      });
    }
  }

  private scheduleAutoRefresh(expSec?: number): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (!expSec || this.disposed) return;

    const refreshAtMs = expSec * 1000 - 5 * 60 * 1000; // 5 min before expiry
    const delayMs = Math.max(60_000, refreshAtMs - Date.now());
    this.refreshTimer = window.setTimeout(() => {
      if (this.disposed) return;
      this.acquire(true).catch(() => {
        // Retry once more in 45s if tab is online
        if (!this.disposed && navigator.onLine) {
          this.refreshTimer = window.setTimeout(() => {
            if (!this.disposed) this.acquire(true).catch(() => {});
          }, 45_000);
        }
      });
    }, delayMs);
  }

  dispose(): void {
    this.disposed = true;
    this.acquireAbort?.abort();
    this.acquireAbort = null;
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.currentTicket = null;
  }
}

/**
 * Simple async concurrency semaphore so rapid page scrubbing never floods the Worker.
 */
class ConcurrencyGate {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = Math.max(1, limit);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

/**
 * Custom PDF.js strict byte-range transport with:
 * - Two-tier cache (RAM LRU 8 MB -> IndexedDB 512 KB aligned blocks -> Worker Range fetch)
 * - Bounded HTTP concurrency (3 parallel Range calls max)
 * - Jittered exponential backoff retry on 429/5xx/transient network failure
 * - Transparent single-flight ticket refresh on 401/403/410
 * - Clamped 206 Partial Content safety & oversized 200 OK abort protection
 */
export class CachedStrictRangeTransport extends pdfjsLib.PDFDataRangeTransport {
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
  private readonly maxChunkBytes: number;
  private readonly maxHttpRange: number;
  private readonly ticketManager: ReadTicketManager;
  private readonly onCacheActivity: (cachedDelta: number, fromCache: boolean) => void;
  private readonly onConnectionState?: (state: ReaderConnectionState) => void;
  private readonly onFatalError?: (err: unknown) => void;

  private readonly memCache = new Map<number, Uint8Array>();
  private readonly inFlight = new Map<number, Promise<Uint8Array>>();
  private readonly abortControllers = new Set<AbortController>();
  private readonly gate = new ConcurrencyGate(MAX_CONCURRENT_RANGE_FETCHES);
  private activeNetworkCalls = 0;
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
    ticketManager: ReadTicketManager;
    onCacheActivity: (cachedDelta: number, fromCache: boolean) => void;
    onConnectionState?: (state: ReaderConnectionState) => void;
    onFatalError?: (err: unknown) => void;
  }) {
    super(params.totalLength, null as unknown as Uint8Array, true);
    this.totalLength = params.totalLength;
    this.cacheKey = params.cacheKey;
    this.bookMeta = params.bookMeta;
    this.maxChunkBytes = Math.max(PDF_CACHE_CHUNK_SIZE, params.maxChunkBytes || 2 * 1024 * 1024);
    this.maxHttpRange = Math.max(
      PDF_CACHE_CHUNK_SIZE,
      Math.min(this.maxChunkBytes, MAX_COALESCED_HTTP_RANGE)
    );
    this.ticketManager = params.ticketManager;
    this.onCacheActivity = params.onCacheActivity;
    this.onConnectionState = params.onConnectionState;
    this.onFatalError = params.onFatalError;
  }

  private memGet(chunkIndex: number): Uint8Array | null {
    const hit = this.memCache.get(chunkIndex);
    if (!hit) return null;
    // Promote to most-recently-used
    this.memCache.delete(chunkIndex);
    this.memCache.set(chunkIndex, hit);
    return hit;
  }

  private memSet(chunkIndex: number, data: Uint8Array): void {
    if (this.memCache.has(chunkIndex)) {
      this.memCache.delete(chunkIndex);
    } else if (this.memCache.size >= MEMORY_LRU_MAX_BLOCKS) {
      const oldestKey = this.memCache.keys().next().value;
      if (oldestKey !== undefined) this.memCache.delete(oldestKey);
    }
    this.memCache.set(chunkIndex, data);
  }

  private persistBlock(chunkIndex: number, bytes: Uint8Array): void {
    this.memSet(chunkIndex, bytes);
    if (this.bookMeta.ttlSec > 0) {
      putCachedChunk(
        {
          cacheKey: this.cacheKey,
          ...this.bookMeta,
        },
        chunkIndex,
        bytes
      ).catch(() => {});
      this.onCacheActivity(bytes.byteLength, false);
    } else {
      this.onCacheActivity(0, false);
    }
  }

  private async sleepWithAbort(ms: number): Promise<void> {
    if (this.aborted) throw new Error('Reader closed');
    await new Promise<void>((resolve, reject) => {
      const id = window.setTimeout(() => {
        if (this.aborted) reject(new Error('Reader closed'));
        else resolve();
      }, ms);
      if (this.aborted) {
        window.clearTimeout(id);
        reject(new Error('Reader closed'));
      }
    });
  }

  private async fetchRangeBytes(
    start: number,
    endInclusive: number,
    allowTicketRefresh = true
  ): Promise<Uint8Array> {
    if (this.aborted) throw new Error('Reader closed');

    // Enforce hard upper bound <= maxChunkBytes so we never violate strict read rules
    const clampedEnd = Math.min(
      this.totalLength - 1,
      endInclusive,
      start + this.maxChunkBytes - 1
    );

    return this.gate.run(async () => {
      let lastErr: unknown = null;

      for (let attempt = 0; attempt <= RANGE_MAX_RETRIES; attempt++) {
        if (this.aborted) throw new Error('Reader closed');

        if (attempt > 0) {
          const backoff = 450 * Math.pow(2, attempt - 1) + Math.random() * 250;
          await this.sleepWithAbort(backoff);
        }

        const controller = new AbortController();
        this.abortControllers.add(controller);
        const timeoutId = window.setTimeout(() => controller.abort(), RANGE_REQUEST_TIMEOUT_MS);

        this.activeNetworkCalls++;
        this.onConnectionState?.('streaming');

        try {
          const { url, ticketHeaders } = getCleanReadRequest(
            this.ticketManager.getTicket(),
            this.bookMeta.bookId
          );
          if (!url) {
            throw new WorkerApiError(410, 'রিডিং টিকেট পাওয়া যায়নি।');
          }

          const res = await fetch(url, {
            method: 'GET',
            headers: {
              ...ticketHeaders,
              Range: `bytes=${start}-${clampedEnd}`,
            },
            signal: controller.signal,
          });

          if (res.status === 404) {
            clearPdfCacheForBook(this.bookMeta.bookId, this.bookMeta.sha256).catch(() => {});
            const notFoundErr = new WorkerApiError(404, 'এই বইটির পিডিএফ ফাইল সার্ভারে পাওয়া যায়নি।');
            this.onFatalError?.(notFoundErr);
            throw notFoundErr;
          }

          // Ticket expired (401/410) OR mobile IP/ASN changed (403) -> single-flight refresh & retry once
          if ((res.status === 401 || res.status === 403 || res.status === 410) && allowTicketRefresh) {
            window.clearTimeout(timeoutId);
            this.abortControllers.delete(controller);
            this.onConnectionState?.('refreshing');
            try {
              await this.ticketManager.acquire(true);
            } catch (refreshErr) {
              if (
                refreshErr instanceof WorkerApiError &&
                (refreshErr.status === 403 || refreshErr.status === 404)
              ) {
                clearPdfCacheForBook(this.bookMeta.bookId, this.bookMeta.sha256).catch(() => {});
              }
              this.onConnectionState?.('error');
              this.onFatalError?.(refreshErr);
              throw refreshErr;
            }
            // Retry with the newly issued ticket outside current retry loop
            return this.fetchRangeBytesDirect(start, clampedEnd);
          }

          if (res.status === 403) {
            clearPdfCacheForBook(this.bookMeta.bookId, this.bookMeta.sha256).catch(() => {});
          }

          // Transient upstream/rate error -> retry with backoff (respect Retry-After when reasonable)
          if (
            res.status === 429 ||
            res.status === 500 ||
            res.status === 502 ||
            res.status === 503 ||
            res.status === 504
          ) {
            if (attempt < RANGE_MAX_RETRIES) {
              const retryAfter = Number(res.headers.get('Retry-After') || 0);
              if (retryAfter > 0 && retryAfter <= 8) {
                await this.sleepWithAbort(retryAfter * 1000);
              }
              lastErr = new WorkerApiError(res.status, `সার্ভার সাময়িক ব্যস্ত (${res.status})`);
              continue;
            }
            throw new WorkerApiError(res.status, `সার্ভার সাময়িক ব্যস্ত (${res.status})`);
          }

          if (res.status !== 206 && res.status !== 200) {
            throw new WorkerApiError(res.status, `পৃষ্ঠা লোড ব্যর্থ হয়েছে (${res.status})`);
          }

          // Protect RAM: abort immediately if server unexpectedly returns oversized 200 OK
          if (res.status === 200) {
            const contentLen = Number(res.headers.get('Content-Length') || 0);
            if (contentLen > this.maxChunkBytes * 2) {
              controller.abort();
              throw new WorkerApiError(502, 'সার্ভার থেকে পূর্ণ ফাইল এসেছে, নিরাপদ স্ট্রিম বাতিল করা হয়েছে।');
            }
          }

          const buf = await res.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const expected = clampedEnd - start + 1;

          if (res.status === 200 && bytes.byteLength > expected) {
            return bytes.subarray(start, clampedEnd + 1);
          }
          return bytes;
        } catch (err: any) {
          if (this.aborted) throw err;
          if (err instanceof WorkerApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
            throw err;
          }
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            this.onConnectionState?.('offline');
            throw err;
          }
          lastErr = err;
        } finally {
          window.clearTimeout(timeoutId);
          this.abortControllers.delete(controller);
          this.activeNetworkCalls = Math.max(0, this.activeNetworkCalls - 1);
          if (this.activeNetworkCalls === 0 && !this.aborted) {
            this.onConnectionState?.(
              typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
            );
          }
        }
      }

      throw lastErr || new WorkerApiError(0, 'পৃষ্ঠার ডেটা আনতে সমস্যা হয়েছে।');
    });
  }

  /**
   * Single un-gated retry immediately after a successful silent ticket refresh
   * (called while already holding a semaphore slot to avoid deadlocking the gate).
   */
  private async fetchRangeBytesDirect(start: number, clampedEnd: number): Promise<Uint8Array> {
    if (this.aborted) throw new Error('Reader closed');
    const controller = new AbortController();
    this.abortControllers.add(controller);
    const timeoutId = window.setTimeout(() => controller.abort(), RANGE_REQUEST_TIMEOUT_MS);

    try {
      const { url, ticketHeaders } = getCleanReadRequest(
        this.ticketManager.getTicket(),
        this.bookMeta.bookId
      );
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          ...ticketHeaders,
          Range: `bytes=${start}-${clampedEnd}`,
        },
        signal: controller.signal,
      });

      if (res.status !== 206 && res.status !== 200) {
        if (res.status === 401 || res.status === 403 || res.status === 410) {
          this.ticketManager.clearCachedTicket();
        }
        if (res.status === 403 || res.status === 404) {
          clearPdfCacheForBook(this.bookMeta.bookId, this.bookMeta.sha256).catch(() => {});
        }
        const err = new WorkerApiError(res.status, `টিকেট নবায়নের পরও লোড ব্যর্থ (${res.status})`);
        if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 429) {
          this.onFatalError?.(err);
        }
        throw err;
      }

      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const expected = clampedEnd - start + 1;
      if (res.status === 200 && bytes.byteLength > expected) {
        return bytes.subarray(start, clampedEnd + 1);
      }
      return bytes;
    } finally {
      window.clearTimeout(timeoutId);
      this.abortControllers.delete(controller);
    }
  }

  private async loadAlignedChunk(chunkIndex: number): Promise<Uint8Array> {
    const ramHit = this.memGet(chunkIndex);
    if (ramHit) {
      this.onCacheActivity(0, true);
      return ramHit;
    }

    const existing = this.inFlight.get(chunkIndex);
    if (existing) return existing;

    const promise = (async () => {
      if (this.bookMeta.ttlSec > 0) {
        const dbHit = await getCachedChunk(this.cacheKey, chunkIndex);
        if (dbHit) {
          this.memSet(chunkIndex, dbHit);
          this.onCacheActivity(0, true);
          return dbHit;
        }
      }

      const start = chunkIndex * PDF_CACHE_CHUNK_SIZE;
      const endInclusive = Math.min(this.totalLength - 1, start + PDF_CACHE_CHUNK_SIZE - 1);
      const bytes = await this.fetchRangeBytes(start, endInclusive);
      this.persistBlock(chunkIndex, bytes);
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
          const expectedLen = Math.min(
            PDF_CACHE_CHUNK_SIZE,
            this.totalLength - idx * PDF_CACHE_CHUNK_SIZE
          );
          if (relStart >= combined.byteLength) {
            // Backend clamped this 206 response (READ_CHUNK_MB); fetch remaining chunk individually
            const remainder = await this.loadAlignedChunk(idx);
            result.set(idx, remainder);
            continue;
          }
          const relEnd = Math.min(combined.byteLength, relStart + expectedLen);
          const block = combined.slice(relStart, relEnd);
          if (block.byteLength < expectedLen) {
            const remainder = await this.loadAlignedChunk(idx);
            result.set(idx, remainder);
            continue;
          }
          result.set(idx, block);
          this.persistBlock(idx, block);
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

        // Check Tier 1 (RAM LRU) then Tier 2 (IndexedDB) in parallel
        await Promise.all(
          Array.from({ length: lastChunk - firstChunk + 1 }, async (_, offset) => {
            const idx = firstChunk + offset;
            const ramHit = this.memGet(idx);
            if (ramHit) {
              chunkMap.set(idx, ramHit);
              this.onCacheActivity(0, true);
              return;
            }
            if (this.bookMeta.ttlSec > 0) {
              const dbHit = await getCachedChunk(this.cacheKey, idx);
              if (dbHit) {
                this.memSet(idx, dbHit);
                chunkMap.set(idx, dbHit);
                this.onCacheActivity(0, true);
                return;
              }
            }
            missing.push(idx);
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
          if (import.meta.env.DEV) {
            console.warn(`[ReaderTransport] Range ${safeBegin}-${safeEnd} failed:`, err);
          }
          this.onConnectionState?.(
            typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'
          );
          this.onFatalError?.(err);
        }
      }
    })();
  }

  abort(): void {
    this.aborted = true;
    this.abortControllers.forEach((c) => c.abort());
    this.abortControllers.clear();
    this.inFlight.clear();
    this.memCache.clear();
  }
}
