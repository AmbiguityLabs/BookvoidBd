/**
 * Worker API Integration Client (PDFGate v4.8.1)
 * - Integrates /app/config, /me/quota, /download/ticket, /upload/init, /upload/part, /upload/complete, /admin/*
 * - Eliminates repeated Turnstile verification and duplicate ticket requests via expiry-aware ticket caching & single-flight locks
 */

import { WORKER_BASE_URL } from './config';
import { WorkerApiError } from './errors';
import { cached, invalidate, invalidateCatalogCaches, primeCache, userCacheKey } from './cache';
import { getTurnstileToken } from '../utils/turnstile';
import type { UploadInitResponse, UploadCompleteResponse, UploadPlanSingle, UploadPlanMulti } from '../types';

export { WorkerApiError };

export interface WorkerAppConfig {
  ok: boolean;
  version: string;
  max_upload_mb: number;
  proxy_max_mb: number;
  allow_anon: boolean;
  turnstile_sitekey: string | null;
  turnstile_download: boolean;
  turnstile_upload: boolean;
  quotas: {
    dl_per_day: number | null;
    view_per_day: number | null;
    uploads_per_user_day: number;
    max_pending: number;
  };
  embed?: {
    enabled: boolean;
    guest_ready: boolean;
  };
}

export interface UserQuota {
  ok: boolean;
  user_id: string;
  role: string;
  banned: boolean;
  unlimited: boolean;
  downloads: { used: number; limit: number | null };
  views: { used: number; limit: number | null };
  uploads: { used: number; limit: number | null };
  pending: { count: number; limit: number | null };
}

export interface PdfTicketResponse {
  ok?: boolean;
  exp?: number;
  url: string;
}

export interface AcquiredPdfTicket {
  url: string;
  exp: number;
  fromCache: boolean;
}

const DEFAULT_APP_CONFIG: WorkerAppConfig = {
  ok: true,
  version: 'PDFGate v4.8.1',
  max_upload_mb: 250,
  proxy_max_mb: 95,
  allow_anon: false,
  turnstile_sitekey:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_TURNSTILE_SITEKEY) || null,
  turnstile_download: true,
  turnstile_upload: false,
  quotas: {
    dl_per_day: 30,
    view_per_day: 100,
    uploads_per_user_day: 20,
    max_pending: 10,
  },
};

const TICKET_SAFETY_BUFFER_SEC = 20;
const TICKET_STORAGE_PREFIX = 'ebookbd_ticket_v1:';
const memoryTickets = new Map<string, { url: string; exp: number }>();
const inflightTicketAcquisitions = new Map<string, Promise<AcquiredPdfTicket>>();

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const url = `${WORKER_BASE_URL.replace(/\/$/, '')}${path}`;
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
    });

    if (!res.ok) {
      let detail = `অনুরোধ ব্যর্থ হয়েছে (${res.status})`;
      try {
        const errorJson = await res.json();
        if (errorJson.detail) {
          detail = errorJson.detail;
        } else if (errorJson.message) {
          detail = errorJson.message;
        }
      } catch {
        if (res.status === 401) detail = 'লগইন সেশন মেয়াদোত্তীর্ণ বা লগইন করা নেই।';
        else if (res.status === 403) detail = 'এই কাজের অনুমতি নেই অথবা যাচাই ব্যর্থ হয়েছে।';
        else if (res.status === 409) detail = 'এই বইটি ইতোমধ্যে লাইব্রেরিতে বিদ্যমান।';
        else if (res.status === 413) detail = 'ফাইলের আকার অনুমোদিত সীমার চেয়ে বেশি।';
        else if (res.status === 415) detail = 'শুধুমাত্র পিডিএফ ফাইল অনুমোদিত।';
        else if (res.status === 422) detail = 'পিডিএফ ফাইলটি অসম্পূর্ণ বা ক্ষতিগ্রস্ত।';
        else if (res.status === 429) detail = 'দৈনিক সীমা শেষ হয়ে গেছে, অনুগ্রহ করে কিছুক্ষণ পর বা আগামীকাল চেষ্টা করুন।';
        else if (res.status >= 500) detail = 'সার্ভারে সাময়িক ত্রুটি দেখা দিয়েছে।';
      }
      throw new WorkerApiError(res.status, detail);
    }

    return (await res.json()) as T;
  } catch (err: any) {
    if (err instanceof WorkerApiError) throw err;
    if (err?.name === 'AbortError') throw err;
    throw new WorkerApiError(0, err.message || 'নেটওয়ার্ক সংযোগ ব্যর্থ হয়েছে।');
  }
}

/**
 * Check Worker health
 */
export async function checkWorkerHealth(): Promise<boolean> {
  try {
    const data = await request<{ ok: boolean }>('/health', { method: 'GET' });
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

/**
 * Fetch public Worker configuration (max upload MB, Turnstile flags/sitekey, quotas).
 * Cached 5 minutes in memory & localStorage with SWR so callers never spam /app/config.
 */
export async function getAppConfig(forceRefresh = false): Promise<WorkerAppConfig> {
  const key = 'worker:app_config';
  if (forceRefresh) invalidate(key, false);

  try {
    return await cached(
      key,
      5 * 60_000,
      async () => {
        const res = await request<WorkerAppConfig>('/app/config', { method: 'GET' });
        return {
          ...DEFAULT_APP_CONFIG,
          ...res,
          quotas: {
            ...DEFAULT_APP_CONFIG.quotas,
            ...(res?.quotas || {}),
          },
        };
      },
      { persistL2: true, staleWhileRevalidateMs: 10 * 60_000 }
    );
  } catch (err) {
    console.warn('Could not load /app/config, using fallback defaults:', err);
    return DEFAULT_APP_CONFIG;
  }
}

/**
 * Fetch current authenticated user's daily quota & pending count (/me/quota).
 * Cached in memory for 60s with in-flight deduplication.
 */
export async function getMyQuota(
  authToken?: string | null,
  userId?: string | null,
  forceRefresh = false
): Promise<UserQuota | null> {
  if (!authToken) return null;

  const uidScope = userId || authToken.slice(-12);
  const key = userCacheKey(uidScope, 'worker:quota');
  if (forceRefresh) invalidate(key, false);

  try {
    return await cached(
      key,
      60_000,
      () => request<UserQuota>('/me/quota', { method: 'GET' }, authToken),
      { persistL2: false }
    );
  } catch (err) {
    console.warn('Could not load /me/quota:', err);
    return null;
  }
}

/**
 * Keep cached /me/quota synchronized locally right after an action succeeds
 * without issuing an extra network round-trip.
 */
export function recordQuotaUsage(
  userId: string | null | undefined,
  kind: 'download' | 'view' | 'upload'
): void {
  if (!userId) return;
  const key = userCacheKey(userId, 'worker:quota');
  cached<UserQuota | null>(
    key,
    60_000,
    () => Promise.resolve(null),
    { persistL2: false }
  )
    .then((current) => {
      if (!current || !current.ok) return;
      const next: UserQuota = {
        ...current,
        downloads: { ...current.downloads },
        views: { ...current.views },
        uploads: { ...current.uploads },
        pending: { ...current.pending },
      };
      if (kind === 'download') {
        next.downloads.used += 1;
      } else if (kind === 'view') {
        next.views.used += 1;
      } else if (kind === 'upload') {
        next.uploads.used += 1;
        next.pending.count += 1;
      }
      primeCache(key, next, false);
    })
    .catch(() => {});
}

export function invalidateMyQuota(userId?: string | null): void {
  if (userId) {
    invalidate(userCacheKey(userId, 'worker:quota'), false);
  } else {
    invalidate('u:', false);
  }
}

// ───────── Signed PDF Ticket Cache Helpers ─────────

function ticketKey(userId: string | null | undefined, bookId: string, scope: 'download' | 'read'): string {
  return `${userId || 'anon'}:${bookId.toLowerCase()}:${scope}`;
}

function readStoredTicket(key: string): { url: string; exp: number } | null {
  const mem = memoryTickets.get(key);
  const nowSec = Math.floor(Date.now() / 1000);
  if (mem) {
    if (mem.exp > nowSec + TICKET_SAFETY_BUFFER_SEC) return mem;
    memoryTickets.delete(key);
  }

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(TICKET_STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as { url?: string; exp?: number };
        if (
          typeof parsed.url === 'string' &&
          typeof parsed.exp === 'number' &&
          parsed.exp > nowSec + TICKET_SAFETY_BUFFER_SEC
        ) {
          const valid = { url: parsed.url, exp: parsed.exp };
          memoryTickets.set(key, valid);
          return valid;
        }
        window.sessionStorage.removeItem(TICKET_STORAGE_PREFIX + key);
      }
    } catch {
      // ignore sessionStorage restrictions
    }
  }
  return null;
}

function writeStoredTicket(key: string, ticket: { url: string; exp: number }): void {
  memoryTickets.set(key, ticket);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.setItem(TICKET_STORAGE_PREFIX + key, JSON.stringify(ticket));
    } catch {
      // ignore quota/privacy errors
    }
  }
}

export function peekCachedPdfTicket(
  userId: string | null | undefined,
  bookId: string,
  scope: 'download' | 'read' = 'download'
): { url: string; exp: number; remainingSec: number } | null {
  if (!userId || !bookId) return null;
  const hit = readStoredTicket(ticketKey(userId, bookId, scope));
  if (!hit) return null;
  const remainingSec = Math.max(0, hit.exp - Math.floor(Date.now() / 1000));
  return { ...hit, remainingSec };
}

export function invalidatePdfTicket(
  userId: string | null | undefined,
  bookId: string,
  scope: 'download' | 'read' = 'download'
): void {
  const key = ticketKey(userId, bookId, scope);
  memoryTickets.delete(key);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(TICKET_STORAGE_PREFIX + key);
    } catch {
      // ignore
    }
  }
}

export function clearAllPdfTickets(): void {
  memoryTickets.clear();
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(TICKET_STORAGE_PREFIX)) {
          window.sessionStorage.removeItem(k);
        }
      }
    } catch {
      // ignore
    }
  }
}

export interface UploadInitPayload {
  name: string;
  size: number;
  sha256: string;
  rights_confirmed: boolean;
  head?: string;
  title?: string;
  author?: string;
  category?: string;
  category_id?: number;
  tag_ids?: number[];
  description?: string;
  cover_url?: string;
  turnstile?: string;
}

/**
 * Step 1: Initialize upload session with the Worker
 */
export async function initUpload(
  payload: UploadInitPayload,
  token?: string | null
): Promise<UploadInitResponse> {
  const resp = await request<UploadInitResponse>(
    '/upload/init',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
  return resp;
}

/**
 * Decide where a part goes: through the Worker's streaming proxy (/upload/part, signed ticket
 * from /upload/init) when the Worker allows it, otherwise straight to the storage URL.
 */
function partEndpoint(plan: UploadPlanSingle | UploadPlanMulti, index: number): { url: string; viaWorker: boolean } {
  const target = plan.mode === 'multi' ? plan.urls[index] : plan.url;
  const sig = plan.mode === 'multi' ? plan.psigs?.[index] : plan.psig;
  if (plan.canProxy && sig && plan.pexp) {
    const base = WORKER_BASE_URL.replace(/\/$/, '');
    return {
      url: `${base}/upload/part?u=${encodeURIComponent(target)}&s=${encodeURIComponent(sig)}&e=${plan.pexp}`,
      viaWorker: true,
    };
  }
  return { url: target, viaWorker: false };
}

/**
 * Helper to upload an individual part with isolated retry & exponential backoff
 */
async function uploadPartWithRetry(
  partIndex: number,
  chunkBlob: Blob,
  endpoint: { url: string; viaWorker: boolean },
  onPartProgress: (loaded: number) => void,
  abortSignal?: AbortSignal,
  maxRetries = 3
): Promise<string> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (abortSignal?.aborted) {
      throw new Error('আপলোড বাতিল করা হয়েছে');
    }

    if (attempt > 0) {
      const backoff = 600 * Math.pow(2, attempt - 1) + Math.random() * 200;
      await new Promise((res, rej) => {
        const timer = setTimeout(res, backoff);
        if (abortSignal) {
          abortSignal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              rej(new Error('আপলোড বাতিল করা হয়েছে'));
            },
            { once: true }
          );
        }
      });
    }

    try {
      const etag = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        const onAbort = () => {
          xhr.abort();
          reject(new Error('আপলোড বাতিল করা হয়েছে'));
        };

        if (abortSignal) {
          if (abortSignal.aborted) {
            return reject(new Error('আপলোড বাতিল করা হয়েছে'));
          }
          abortSignal.addEventListener('abort', onAbort, { once: true });
        }

        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            onPartProgress(e.loaded);
          }
        };

        xhr.onload = () => {
          if (abortSignal) {
            abortSignal.removeEventListener('abort', onAbort);
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            onPartProgress(chunkBlob.size);
            const rawEtag = xhr.getResponseHeader('ETag') || '';
            const cleanEtag = rawEtag.replace(/^"|"$/g, '');
            resolve(cleanEtag);
          } else {
            reject(new Error(`পার্ট ${partIndex + 1} আপলোড ব্যর্থ হয়েছে (${xhr.status})`));
          }
        };

        xhr.onerror = () => {
          if (abortSignal) {
            abortSignal.removeEventListener('abort', onAbort);
          }
          reject(new Error(`ইন্টারনেট সংযোগে ত্রুটি দেখা দিয়েছে (পার্ট ${partIndex + 1})`));
        };

        xhr.open('PUT', endpoint.url);
        xhr.send(chunkBlob);
      });

      return etag;
    } catch (err: any) {
      if (abortSignal?.aborted) throw err;
      lastError = err;
    }
  }

  throw lastError || new Error(`পার্ট ${partIndex + 1} আপলোড ব্যর্থ হয়েছে`);
}

/**
 * Step 2: Upload direct to Hugging Face per plan with parallel pool and progress tracking
 */
export async function uploadToHuggingFace(
  file: File,
  plan: UploadInitResponse['plan'],
  onProgress?: (percent: number, loaded: number, total: number) => void,
  abortSignal?: AbortSignal
): Promise<string[]> {
  if (plan.mode === 'exists') {
    if (onProgress) onProgress(100, file.size, file.size);
    return [];
  }

  if (plan.mode === 'single') {
    const xhr = new XMLHttpRequest();
    const etags = await new Promise<string[]>((resolve, reject) => {
      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          xhr.abort();
          reject(new Error('আপলোড বাতিল করা হয়েছে'));
        });
      }

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = Math.min(100, Math.max(0, Math.round((e.loaded / e.total) * 100)));
          if (onProgress) onProgress(percent, e.loaded, e.total);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve([]);
        } else {
          reject(new Error(`ফাইল আপলোড ব্যর্থ হয়েছে (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('ইন্টারনেট সংযোগে ত্রুটি দেখা দিয়েছে।'));

      const ep = partEndpoint(plan, 0);
      xhr.open('PUT', ep.url);
      if (plan.headers) {
        if (ep.viaWorker) {
          xhr.setRequestHeader('x-forward-headers', JSON.stringify(plan.headers));
        } else {
          for (const [k, v] of Object.entries(plan.headers)) {
            if (/^(content-length|host)$/i.test(k)) continue;
            xhr.setRequestHeader(k, String(v));
          }
        }
      }
      xhr.send(file);
    });

    return etags;
  }

  if (plan.mode === 'multi') {
    const multiPlan = plan;
    const CONCURRENCY = 4;
    const { chunk: chunkSize, urls: partUrls } = plan;
    const totalParts = partUrls.length;
    const etags: string[] = new Array(totalParts);
    const loadedBytesPerPart: number[] = new Array(totalParts).fill(0);

    const updateOverallProgress = () => {
      if (!onProgress) return;
      const currentTotalLoaded = loadedBytesPerPart.reduce((acc, bytes) => acc + bytes, 0);
      const percent = file.size > 0 ? Math.min(100, Math.round((currentTotalLoaded / file.size) * 100)) : 100;
      onProgress(percent, currentTotalLoaded, file.size);
    };

    let nextIndex = 0;

    async function workerThread() {
      while (nextIndex < totalParts) {
        if (abortSignal?.aborted) {
          throw new Error('আপলোড বাতিল করা হয়েছে');
        }

        const i = nextIndex++;
        const start = i * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const chunkBlob = file.slice(start, end);
        const endpoint = partEndpoint(multiPlan, i);

        const etag = await uploadPartWithRetry(
          i,
          chunkBlob,
          endpoint,
          (partLoaded) => {
            loadedBytesPerPart[i] = partLoaded;
            updateOverallProgress();
          },
          abortSignal,
          3
        );

        etags[i] = etag;
        loadedBytesPerPart[i] = chunkBlob.size;
        updateOverallProgress();
      }
    }

    const workerPool = Array.from(
      { length: Math.min(CONCURRENCY, totalParts) },
      () => workerThread()
    );

    await Promise.all(workerPool);
    return etags;
  }

  return [];
}

/**
 * Step 3: Finalize upload session with the Worker
 */
export async function completeUpload(
  token: string,
  etags: string[] = [],
  authToken?: string | null
): Promise<UploadCompleteResponse> {
  const resp = await request<UploadCompleteResponse>(
    '/upload/complete',
    {
      method: 'POST',
      body: JSON.stringify({ token, etags }),
    },
    authToken
  );
  invalidateCatalogCaches(true);
  return resp;
}

/**
 * Admin / Moderator: Approve book
 */
export async function adminApproveBook(bookId: string, token: string): Promise<{ ok: boolean; book_id: string; status: string }> {
  const res = await request<{ ok: boolean; book_id: string; status: string }>(
    '/admin/approve',
    {
      method: 'POST',
      body: JSON.stringify({ book_id: bookId }),
    },
    token
  );
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  return res;
}

/**
 * Admin / Moderator: Reject book
 */
export async function adminRejectBook(bookId: string, reason: string, token: string): Promise<{ ok: boolean; book_id: string; status: string }> {
  const res = await request<{ ok: boolean; book_id: string; status: string }>(
    '/admin/reject',
    {
      method: 'POST',
      body: JSON.stringify({ book_id: bookId, reason }),
    },
    token
  );
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  return res;
}

/**
 * Admin only: Permanently delete book across Supabase, R2, Edge Cache & Hugging Face
 */
export async function adminDeleteBook(
  bookId: string,
  token: string
): Promise<{ ok: boolean; book_id: string; deleted: boolean; hf_deleted: boolean }> {
  const res = await request<{ ok: boolean; book_id: string; deleted: boolean; hf_deleted: boolean }>(
    '/admin/delete',
    {
      method: 'POST',
      body: JSON.stringify({ book_id: bookId }),
    },
    token
  );
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  return res;
}

/**
 * Low-level ticket issuer: POST /download/ticket.
 * Preserves exact server error details rather than masking 403/400 as Turnstile errors.
 */
export async function requestPdfTicket(
  bookId: string,
  scope: 'download' | 'read',
  authToken?: string | null,
  turnstileToken?: string
): Promise<PdfTicketResponse> {
  if (!authToken) {
    throw new WorkerApiError(401, 'ডাউনলোড বা পড়ার জন্য প্রথমে লগইন করুন।');
  }

  const payload = {
    book_id: bookId,
    scope,
    turnstile: turnstileToken || '',
  };

  try {
    const res = await request<PdfTicketResponse>(
      '/download/ticket',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      authToken
    );

    if (!res || !res.url) {
      throw new WorkerApiError(502, 'সার্ভার থেকে ফাইলের লিংক পাওয়া যায়নি।');
    }

    const fallbackExp = Math.floor(Date.now() / 1000) + (scope === 'download' ? 300 : 7200);
    return {
      ok: res.ok ?? true,
      url: res.url,
      exp: typeof res.exp === 'number' ? res.exp : fallbackExp,
    };
  } catch (err: any) {
    if (err instanceof WorkerApiError) {
      if (err.status === 401) {
        err.detail = 'ডাউনলোড করার জন্য প্রথমে লগইন করুন।';
      } else if (err.detail && err.detail.includes('বট যাচাই')) {
        err.detail = 'নিরাপত্তা যাচাই (Turnstile) সম্পন্ন হয়নি, অনুগ্রহ করে আবার চেষ্টা করুন।';
      } else if (err.status === 429 && !err.detail) {
        err.detail = 'দৈনিক সীমা শেষ হয়ে গেছে, অনুগ্রহ করে আগামীকাল চেষ্টা করুন।';
      }
      throw err;
    }
    throw new WorkerApiError(0, err.message || 'পিডিএফ টিকেট অনুরোধে সমস্যা দেখা দিয়েছে।');
  }
}

export interface AcquirePdfTicketParams {
  bookId: string;
  scope: 'download' | 'read';
  authToken?: string | null;
  userId?: string | null;
  forceNew?: boolean;
  signal?: AbortSignal;
  onStageChange?: (stage: 'cached' | 'verifying' | 'issuing') => void;
}

/**
 * Config-, Quota-, and Ticket-Cache-Aware Ticket Acquisition.
 * 1. Returns a valid cached signed ticket immediately (zero Turnstile / zero quota burn).
 * 2. Deduplicates concurrent in-flight requests for the same (user, book, scope).
 * 3. Checks cached /me/quota before invoking Turnstile so exhausted/banned users aren't forced through verification.
 * 4. Skips Turnstile completely when /app/config says turnstile_download === false.
 */
export async function acquirePdfTicket({
  bookId,
  scope,
  authToken,
  userId,
  forceNew = false,
  signal,
  onStageChange,
}: AcquirePdfTicketParams): Promise<AcquiredPdfTicket> {
  if (!authToken) {
    throw new WorkerApiError(401, 'ডাউনলোড বা পড়ার জন্য প্রথমে লগইন করুন।');
  }
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const key = ticketKey(userId, bookId, scope);

  if (!forceNew && userId) {
    const cachedTicket = readStoredTicket(key);
    if (cachedTicket) {
      onStageChange?.('cached');
      return { url: cachedTicket.url, exp: cachedTicket.exp, fromCache: true };
    }
  } else if (forceNew) {
    invalidatePdfTicket(userId, bookId, scope);
  }

  const existingInflight = inflightTicketAcquisitions.get(key);
  if (existingInflight) {
    return existingInflight;
  }

  const promise = (async (): Promise<AcquiredPdfTicket> => {
    const [config, quota] = await Promise.all([
      getAppConfig(),
      getMyQuota(authToken, userId),
    ]);

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // Fail fast on known account restrictions or exhausted quota BEFORE triggering Turnstile
    if (quota) {
      if (quota.banned) {
        throw new WorkerApiError(403, 'আপনার অ্যাকাউন্টটি সীমিত করা হয়েছে।');
      }
      if (!quota.unlimited) {
        if (
          scope === 'download' &&
          quota.downloads.limit !== null &&
          quota.downloads.used >= quota.downloads.limit
        ) {
          throw new WorkerApiError(429, 'আজকের ডাউনলোড সীমা শেষ হয়ে গেছে, আগামীকাল আবার চেষ্টা করুন।');
        }
        if (
          scope === 'read' &&
          quota.views.limit !== null &&
          quota.views.used >= quota.views.limit
        ) {
          throw new WorkerApiError(429, 'আজকের পড়া সীমা শেষ হয়ে গেছে, আগামীকাল আবার চেষ্টা করুন।');
        }
      }
    }

    let turnstileToken = '';
    if (config.turnstile_download && config.turnstile_sitekey) {
      onStageChange?.('verifying');
      turnstileToken = await getTurnstileToken(scope, {
        sitekey: config.turnstile_sitekey,
        signal,
      });
    }

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    onStageChange?.('issuing');
    const issued = await requestPdfTicket(bookId, scope, authToken, turnstileToken);
    const exp = issued.exp || Math.floor(Date.now() / 1000) + (scope === 'download' ? 300 : 7200);

    if (userId) {
      writeStoredTicket(key, { url: issued.url, exp });
      recordQuotaUsage(userId, scope === 'download' ? 'download' : 'view');
    }

    return {
      url: issued.url,
      exp,
      fromCache: false,
    };
  })().finally(() => {
    inflightTicketAcquisitions.delete(key);
  });

  inflightTicketAcquisitions.set(key, promise);
  return promise;
}

/**
 * Send reading progress event to Worker.
 */
export async function reportBookEvent(
  params: { book_id: string; action: 'view' | 'download' | 'read'; last_page?: number },
  token?: string | null
): Promise<void> {
  if (params.action !== 'read' || !params.last_page || !token) {
    return;
  }

  try {
    await request(
      '/book/event',
      {
        method: 'POST',
        body: JSON.stringify({
          book_id: params.book_id,
          action: 'read',
          last_page: params.last_page,
        }),
      },
      token
    );
  } catch (err) {
    console.warn('Could not record reading progress event:', err);
  }
}
