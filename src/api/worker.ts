/**
 * PDFGate v5.1.0 Worker API Integration Client
 * Base: WORKER_BASE_URL (default: https://e-bookbdbackend.pasamaraooo49.workers.dev)
 * Handles /app/config, /me/quota, /download/ticket, /book/event,
 * /book/visibility, /book/delete,
 * resumable /upload/init -> direct/proxy PUT -> /upload/complete,
 * and /admin/* endpoints.
 */

import { WORKER_BASE_URL } from './config';
import { cached, getAuthCacheScope, invalidate, invalidateCatalogCaches } from './cache';
import { supabase } from './supabase';
import { getActiveLang, sanitizeReadableDetail, toUserFriendlyError } from '../utils/errorMessage';
import { makePortraitCover } from '../utils/image';
import type {
  AppConfig,
  UserQuota,
  PdfTicketResponse,
  UploadInitResponse,
  UploadCompleteResponse,
  UploadPlanSingle,
  UploadPlanMulti,
  HfAccount,
} from '../types';

export const DEFAULT_APP_CONFIG: AppConfig = {
  ok: true,
  version: 'PDFGate v5.1.0',
  max_upload_mb: 500,
  proxy_max_mb: 95,
  allow_anon: false,
  edge_cache: false,
  device_cache_sec: 604800,
  turnstile_sitekey:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_TURNSTILE_SITEKEY) ||
    '0x4AAAAAAFn18Pcbur-M0UOb',
  turnstile_download: true,
  turnstile_upload: false,
  resumable: {
    upload_ttl_sec: 21600,
    download_ttl_sec: 43200,
  },
  read: {
    strict_range: true,
    max_chunk_mb: 2,
    ticket_ttl_sec: 7200,
  },
  quotas: {
    dl_per_day: 30,
    view_per_day: 100,
    uploads_per_user_day: 20,
    max_pending: 10,
  },
  embed: {
    enabled: true,
    guest_ready: true,
  },
};

export class WorkerApiError extends Error {
  status: number;
  private _detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'WorkerApiError';
    this.status = status;
    this._detail = detail;
  }
  get detail(): string {
    return this._detail;
  }
  set detail(val: string) {
    this._detail = val;
    this.message = val;
  }
}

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
      const lang = getActiveLang();
      let detail = '';
      try {
        const errorJson = await res.json();
        detail =
          sanitizeReadableDetail(errorJson.detail, lang) ||
          sanitizeReadableDetail(errorJson.message, lang) ||
          '';
      } catch {}

      if (!detail) {
        if (res.status === 400) {
          detail = lang === 'bn' ? 'অনুগ্রহ করে প্রদত্ত তথ্যগুলো যাচাই করে আবার চেষ্টা করুন।' : 'Please check your input and try again.';
        } else if (res.status === 401) {
          detail = lang === 'bn' ? 'আপনার লগইন সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার সাইন ইন করুন।' : 'Your session has expired. Please sign in again.';
        } else if (res.status === 403) {
          detail = lang === 'bn' ? 'এই কাজটির অনুমতি নেই বা নিরাপত্তা যাচাই ব্যর্থ হয়েছে।' : 'Permission denied or verification failed.';
        } else if (res.status === 404) {
          detail = lang === 'bn' ? 'কাঙ্ক্ষিত বই বা ফাইলটি পাওয়া যায়নি।' : 'The requested book or file was not found.';
        } else if (res.status === 409) {
          detail = lang === 'bn' ? 'এই বইটি ইতিমধ্যেই লাইব্রেরিতে রয়েছে।' : 'This book already exists in the library.';
        } else if (res.status === 410) {
          detail = lang === 'bn' ? 'সেশন বা টিকেটের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Session expired. Please try again.';
        } else if (res.status === 413) {
          detail = lang === 'bn' ? 'ফাইলের আকার অনুমোদিত সীমার (৫০০ MB) চেয়ে বেশি।' : 'File exceeds the 500 MB limit.';
        } else if (res.status === 415) {
          detail = lang === 'bn' ? 'শুধুমাত্র পিডিএফ ফাইল আপলোড করা যাবে।' : 'Only PDF files are supported.';
        } else if (res.status === 422) {
          detail = lang === 'bn' ? 'পিডিএফ ফাইলটি অসম্পূর্ণ বা ক্ষতিগ্রস্ত হতে পারে।' : 'The PDF file appears incomplete or damaged.';
        } else if (res.status === 429) {
          detail = lang === 'bn' ? 'দৈনিক সীমা শেষ হয়ে গেছে। অনুগ্রহ করে কিছুক্ষণ পর বা আগামীকাল চেষ্টা করুন।' : 'Daily limit reached. Please try again later.';
        } else if (res.status >= 500) {
          detail = lang === 'bn' ? 'সার্ভারে সাময়িক সমস্যা দেখা দিয়েছে। অনুগ্রহ করে একটু পর চেষ্টা করুন।' : 'Temporary server issue. Please try again shortly.';
        } else {
          detail = toUserFriendlyError({ status: res.status }, lang);
        }
      }
      throw new WorkerApiError(res.status, detail);
    }

    return (await res.json()) as T;
  } catch (err: any) {
    if (err instanceof WorkerApiError) throw err;
    const lang = getActiveLang();
    throw new WorkerApiError(
      0,
      toUserFriendlyError(
        err,
        lang,
        lang === 'bn' ? 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না। ইন্টারনেট সংযোগ পরীক্ষা করুন।' : 'Could not reach the server. Please check your connection.'
      )
    );
  }
}

/**
 * GET /app/config (Public)
 * Fetch live server limits, Turnstile flags, cache TTL, and feature flags.
 */
export async function getAppConfig(): Promise<AppConfig> {
  try {
    return await cached(
      'app_config',
      5 * 60_000,
      async () => {
        const data = await request<Partial<AppConfig>>('/app/config', { method: 'GET' });
        return {
          ...DEFAULT_APP_CONFIG,
          ...data,
          resumable: {
            ...DEFAULT_APP_CONFIG.resumable,
            ...(data.resumable || {}),
          },
          read: {
            ...DEFAULT_APP_CONFIG.read,
            ...(data.read || {}),
          },
          quotas: {
            ...DEFAULT_APP_CONFIG.quotas,
            ...(data.quotas || {}),
          },
          embed: {
            ...DEFAULT_APP_CONFIG.embed,
            ...(data.embed || {}),
          },
        };
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('[PDFGate] Failed to fetch /app/config, using defaults:', err);
    return DEFAULT_APP_CONFIG;
  }
}

/**
 * GET /me/quota (Auth)
 * Fetch authenticated user's daily download, view, upload, and pending quotas.
 */
export async function getMyQuota(token: string): Promise<UserQuota> {
  const scope = getAuthCacheScope();
  return cached(`quota:${scope}`, 30_000, () =>
    request<UserQuota>('/me/quota', { method: 'GET' }, token)
  );
}

/**
 * Check Worker health
 */
export async function checkWorkerHealth(healthKey?: string): Promise<boolean> {
  try {
    const query = healthKey ? `?k=${encodeURIComponent(healthKey)}` : '';
    const data = await request<{ ok: boolean }>(`/health${query}`, { method: 'GET' });
    return Boolean(data.ok);
  } catch {
    return false;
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
  is_private?: boolean;
  turnstile?: string;
}

/**
 * Step 1: Initialize upload session with the Worker
 */
export async function initUpload(
  payload: UploadInitPayload,
  token?: string | null
): Promise<UploadInitResponse> {
  const t0 = performance.now();
  const resp = await request<UploadInitResponse>(
    '/upload/init',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
  const elapsed = Math.round(performance.now() - t0);
  if (import.meta.env.DEV) {
    console.log(`[Upload Timing] /upload/init: ${elapsed}ms (Plan: ${resp.plan.mode})`);
  }
  return resp;
}

/**
 * Build Worker streaming proxy URL (/upload/part) for CORS fallback when plan.canProxy is true.
 */
function buildProxyUrl(plan: UploadPlanSingle | UploadPlanMulti, index: number): string | null {
  const target = plan.mode === 'multi' ? plan.urls[index] : plan.url;
  const sig = plan.mode === 'multi' ? plan.psigs?.[index] : plan.psig;
  if (plan.canProxy && sig && plan.pexp) {
    const base = WORKER_BASE_URL.replace(/\/$/, '');
    return `${base}/upload/part?u=${encodeURIComponent(target)}&s=${encodeURIComponent(sig)}&e=${plan.pexp}`;
  }
  return null;
}

function normalizeEtag(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed;
  return `"${trimmed.replace(/^"|"$/g, '')}"`;
}

function sendXhrPut(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (loaded: number) => void,
  abortSignal?: AbortSignal
): Promise<{ status: number; etag: string }> {
  return new Promise((resolve, reject) => {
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
        onProgress(e.loaded);
      }
    };

    xhr.onload = () => {
      if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(body.size);
        let etag = xhr.getResponseHeader('ETag') || '';
        if (!etag && xhr.responseText) {
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (parsed && typeof parsed.etag === 'string') {
              etag = parsed.etag;
            }
          } catch {
            // Non-JSON 2xx body is fine
          }
        }
        resolve({ status: xhr.status, etag: normalizeEtag(etag) });
      } else {
        const lang = getActiveLang();
        const err = new Error(
          lang === 'bn'
            ? 'ফাইল আপলোড সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
            : 'Could not complete file transfer. Please try again.'
        ) as Error & { status?: number };
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
      const lang = getActiveLang();
      const err = new Error(
        lang === 'bn'
          ? 'নেটওয়ার্ক সংযোগ বিঘ্নিত হয়েছে। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।'
          : 'Network connection interrupted. Please check your connection and retry.'
      ) as Error & {
        status?: number;
        isNetworkOrCors?: boolean;
      };
      err.status = 0;
      err.isNetworkOrCors = true;
      reject(err);
    };

    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) {
      if (/^(content-length|host)$/i.test(k)) continue;
      xhr.setRequestHeader(k, String(v));
    }
    xhr.send(body);
  });
}

/**
 * Helper to upload an individual part with Direct-first + Worker Proxy fallback
 * and isolated retry with exponential backoff.
 */
async function uploadPartWithRetry(
  partIndex: number,
  chunkBlob: Blob,
  directUrl: string,
  proxyUrl: string | null,
  preferProxy: { value: boolean },
  onPartProgress: (loaded: number) => void,
  abortSignal?: AbortSignal,
  forwardHeaders?: Record<string, string>,
  maxRetries = 4
): Promise<string> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (abortSignal?.aborted) {
      throw new Error('আপলোড বাতিল করা হয়েছে');
    }

    if (attempt > 0) {
      const backoff = 500 * Math.pow(2, attempt - 1) + Math.random() * 200;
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

    const useProxy = Boolean(proxyUrl && preferProxy.value);
    const targetUrl = useProxy && proxyUrl ? proxyUrl : directUrl;
    const headers: Record<string, string> = {};
    if (forwardHeaders) {
      if (useProxy) {
        headers['X-Forward-Headers'] = JSON.stringify(forwardHeaders);
      } else {
        Object.assign(headers, forwardHeaders);
      }
    }

    try {
      const { etag } = await sendXhrPut(targetUrl, chunkBlob, headers, onPartProgress, abortSignal);
      return etag;
    } catch (err: any) {
      if (abortSignal?.aborted) throw err;

      // Direct PUT failed due to CORS/network -> immediately fall back to Worker proxy for this and future parts
      if (!useProxy && proxyUrl && (err?.isNetworkOrCors || err?.status === 0 || err?.status === 403)) {
        preferProxy.value = true;
        onPartProgress(0);
        try {
          const proxyHeaders: Record<string, string> = {};
          if (forwardHeaders) {
            proxyHeaders['X-Forward-Headers'] = JSON.stringify(forwardHeaders);
          }
          const { etag } = await sendXhrPut(proxyUrl, chunkBlob, proxyHeaders, onPartProgress, abortSignal);
          return etag;
        } catch (proxyErr: any) {
          if (abortSignal?.aborted) throw proxyErr;
          lastError = proxyErr;
          continue;
        }
      }

      // Expired signed URL (410) — don't spin retries
      if (err?.status === 410) {
        throw new WorkerApiError(410, 'আপলোড সেশনের মেয়াদ শেষ হয়ে গেছে। নতুন করে আপলোড শুরু করুন।');
      }

      lastError = err;
    }
  }

  throw lastError || new Error(`পার্ট ${partIndex + 1} আপলোড ব্যর্থ হয়েছে।`);
}

export interface UploadTransferOptions {
  /** Pre-uploaded part ETags for resuming an interrupted multipart upload */
  initialEtags?: Record<number, string>;
  /** Fired immediately after each part succeeds so caller can persist resume state */
  onPartUploaded?: (partIndex: number, etag: string) => void;
}

/**
 * Step 2: Resumable upload per PDFGate v4.9.1 plan.
 * Tries Direct PUT first; falls back automatically to Worker proxy (/upload/part) on CORS error.
 * Skips any multipart indices already present in options.initialEtags.
 */
export async function uploadToHuggingFace(
  file: File,
  plan: UploadInitResponse['plan'],
  onProgress?: (percent: number, loaded: number, total: number) => void,
  abortSignal?: AbortSignal,
  options?: UploadTransferOptions
): Promise<string[]> {
  const t0 = performance.now();

  // 1. Plan mode === 'exists': Skip uploading entirely
  if (plan.mode === 'exists') {
    onProgress?.(100, file.size, file.size);
    return [];
  }

  const preferProxy = { value: false };

  // 2. Plan mode === 'single': Upload full file (direct first, proxy fallback if canProxy & size <= proxyMax)
  if (plan.mode === 'single') {
    const canUseProxy =
      Boolean(plan.canProxy) && (!plan.proxyMax || file.size <= plan.proxyMax);
    const proxyUrl = canUseProxy ? buildProxyUrl(plan, 0) : null;

    const etag = await uploadPartWithRetry(
      0,
      file,
      plan.url,
      proxyUrl,
      preferProxy,
      (loaded) => {
        const percent = file.size > 0 ? Math.min(100, Math.round((loaded / file.size) * 100)) : 100;
        onProgress?.(percent, loaded, file.size);
      },
      abortSignal,
      plan.headers,
      3
    );

    if (etag) {
      options?.onPartUploaded?.(0, etag);
    }

    if (import.meta.env.DEV) {
      console.log(`[Upload Timing] Single Part Upload: ${Math.round(performance.now() - t0)}ms`);
    }
    return etag ? [etag] : [];
  }

  // 3. Plan mode === 'multi': Parallel resumable pool (Concurrency 4)
  if (plan.mode === 'multi') {
    const multiPlan = plan;
    const CONCURRENCY = 4;
    const { chunk: chunkSize, urls: partUrls } = multiPlan;
    const totalParts = partUrls.length;
    const etags: string[] = new Array(totalParts);
    const loadedBytesPerPart: number[] = new Array(totalParts).fill(0);
    const initialEtags = options?.initialEtags || {};

    // Pre-populate already uploaded parts so they are skipped
    const pendingIndices: number[] = [];
    for (let i = 0; i < totalParts; i++) {
      const start = i * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const partSize = Math.max(0, end - start);
      if (initialEtags[i]) {
        etags[i] = normalizeEtag(initialEtags[i]);
        loadedBytesPerPart[i] = partSize;
      } else {
        pendingIndices.push(i);
      }
    }

    const updateOverallProgress = () => {
      if (!onProgress) return;
      const currentTotalLoaded = loadedBytesPerPart.reduce((acc, bytes) => acc + bytes, 0);
      const percent =
        file.size > 0 ? Math.min(100, Math.round((currentTotalLoaded / file.size) * 100)) : 100;
      onProgress(percent, currentTotalLoaded, file.size);
    };

    // Emit initial resumed progress immediately
    updateOverallProgress();

    if (pendingIndices.length === 0) {
      return etags;
    }

    let cursor = 0;

    async function workerThread() {
      while (cursor < pendingIndices.length) {
        if (abortSignal?.aborted) {
          throw new Error('আপলোড বাতিল করা হয়েছে');
        }

        const i = pendingIndices[cursor++];
        const start = i * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const chunkBlob = file.slice(start, end);
        const directUrl = multiPlan.urls[i];
        const canUseProxy =
          Boolean(multiPlan.canProxy) && (!multiPlan.proxyMax || chunkBlob.size <= multiPlan.proxyMax);
        const proxyUrl = canUseProxy ? buildProxyUrl(multiPlan, i) : null;

        const etag = await uploadPartWithRetry(
          i,
          chunkBlob,
          directUrl,
          proxyUrl,
          preferProxy,
          (partLoaded) => {
            loadedBytesPerPart[i] = partLoaded;
            updateOverallProgress();
          },
          abortSignal,
          undefined,
          4
        );

        etags[i] = etag;
        loadedBytesPerPart[i] = chunkBlob.size;
        options?.onPartUploaded?.(i, etag);
        updateOverallProgress();
      }
    }

    const workerPool = Array.from(
      { length: Math.min(CONCURRENCY, pendingIndices.length) },
      () => workerThread()
    );

    await Promise.all(workerPool);

    if (import.meta.env.DEV) {
      console.log(
        `[Upload Timing] Multipart (${pendingIndices.length}/${totalParts} uploaded, concurrency ${CONCURRENCY}): ${Math.round(performance.now() - t0)}ms`
      );
    }
    return etags;
  }

  return [];
}

/**
 * Step 3: Finalize upload session with the Worker (idempotent)
 */
export async function completeUpload(
  token: string,
  etags: string[] = [],
  authToken?: string | null
): Promise<UploadCompleteResponse> {
  const t0 = performance.now();
  const resp = await request<UploadCompleteResponse>(
    '/upload/complete',
    {
      method: 'POST',
      body: JSON.stringify({ token, etags }),
    },
    authToken
  );
  const elapsed = Math.round(performance.now() - t0);
  if (import.meta.env.DEV) {
    console.log(`[Upload Timing] /upload/complete: ${elapsed}ms`);
  }
  invalidateCatalogCaches(true);
  invalidate('quota:', false);
  return resp;
}

export interface CoverUploadResponse {
  ok: boolean;
  book_id: string;
  cover_url: string;
  content_type: string;
  size: number;
}

/**
 * Upload or replace a book cover image in private R2 storage via Worker (POST /cover/upload).
 * Resizes & compresses to 400x600 (2:3 portrait) WebP before upload; backend updates Supabase books.cover_url.
 */
export async function uploadBookCover(
  accessToken: string,
  bookId: string,
  imageFile: Blob
): Promise<string> {
  const blob = await makePortraitCover(imageFile, 400, 600);
  if (blob.size > 5 * 1024 * 1024) {
    const lang = getActiveLang();
    throw new WorkerApiError(
      413,
      lang === 'bn'
        ? 'কভার ছবির সাইজ সর্বোচ্চ ৫ MB হতে পারবে।'
        : 'Cover image must be under 5 MB.'
    );
  }

  const fd = new FormData();
  fd.append('book_id', bookId);
  fd.append('file', blob, blob.type === 'image/webp' ? 'cover.webp' : 'cover.jpg');

  const data = await request<CoverUploadResponse>(
    '/cover/upload',
    {
      method: 'POST',
      body: fd,
    },
    accessToken
  );

  if (!data?.cover_url) {
    const lang = getActiveLang();
    throw new WorkerApiError(
      500,
      lang === 'bn' ? 'কভার আপলোড সম্পন্ন হয়নি।' : 'Cover upload failed.'
    );
  }

  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  invalidate('uploader:', false);
  invalidate('authors:', false);
  invalidate('editions:', false);
  invalidate('collections:', false);
  return data.cover_url;
}

/**
 * Delete only the book cover image from R2 & clear books.cover_url via Worker (POST /cover/delete).
 */
export async function deleteBookCover(
  accessToken: string,
  bookId: string
): Promise<{ ok: boolean; book_id?: string }> {
  let data: { ok: boolean; book_id?: string };
  try {
    data = await request<{ ok: boolean; book_id?: string }>(
      '/cover/delete',
      {
        method: 'POST',
        body: JSON.stringify({ book_id: bookId }),
      },
      accessToken
    );
  } catch (err: any) {
    if (err instanceof WorkerApiError && (err.status === 404 || err.status === 405)) {
      const { error } = await supabase.from('books').update({ cover_url: null }).eq('id', bookId);
      if (error) throw err;
      data = { ok: true, book_id: bookId };
    } else {
      throw err;
    }
  }

  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  invalidate('uploader:', false);
  invalidate('authors:', false);
  invalidate('editions:', false);
  invalidate('collections:', false);
  return data;
}

/**
 * Admin / Moderator: Approve book
 */
export async function adminApproveBook(
  bookId: string,
  token: string
): Promise<{ ok: boolean; book_id: string; status: string }> {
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
  invalidate('quota:', false);
  return res;
}

/**
 * Admin / Moderator: Reject book
 */
export async function adminRejectBook(
  bookId: string,
  reason: string,
  token: string
): Promise<{ ok: boolean; book_id: string; status: string }> {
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
  invalidate('quota:', false);
  return res;
}

/**
 * Owner / Admin: Toggle private/public visibility of a book (POST /book/visibility).
 */
export async function setBookVisibility(
  bookId: string,
  isPrivate: boolean,
  token: string
): Promise<{ ok: boolean; book_id?: string; is_private: boolean }> {
  let res: { ok: boolean; book_id?: string; is_private: boolean };
  try {
    res = await request<{ ok: boolean; book_id?: string; is_private: boolean }>(
      '/book/visibility',
      {
        method: 'POST',
        body: JSON.stringify({ book_id: bookId, is_private: isPrivate }),
      },
      token
    );
  } catch (err: any) {
    if (err instanceof WorkerApiError && (err.status === 404 || err.status === 405)) {
      const { data, error } = await supabase
        .from('books')
        .update({ is_private: isPrivate })
        .eq('id', bookId)
        .select('is_private')
        .single();
      if (error) throw err;
      res = { ok: true, book_id: bookId, is_private: Boolean(data?.is_private ?? isPrivate) };
    } else {
      throw err;
    }
  }
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  invalidate('uploader:', false);
  invalidate('libcounts', false);
  return res;
}

/**
 * Owner only: Permanently delete own book from Supabase, R2, active tickets, and HF Git/LFS history (POST /book/delete).
 */
export async function deleteOwnBook(
  bookId: string,
  token: string
): Promise<{ ok?: boolean; deleted?: boolean; book_id?: string }> {
  const res = await request<{ ok?: boolean; deleted?: boolean; book_id?: string }>(
    '/book/delete',
    {
      method: 'POST',
      body: JSON.stringify({ book_id: bookId }),
    },
    token
  );
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  invalidate('uploader:', false);
  invalidate('libcounts', false);
  invalidate('quota:', false);
  return res;
}

/**
 * Admin only: Permanently delete a book from Supabase, R2, and HF storage (POST /admin/delete).
 */
export async function adminDeleteBook(
  bookId: string,
  token: string
): Promise<{ ok?: boolean; deleted?: boolean; book_id?: string }> {
  const res = await request<{ ok?: boolean; deleted?: boolean; book_id?: string }>(
    '/admin/delete',
    {
      method: 'POST',
      body: JSON.stringify({ book_id: bookId }),
    },
    token
  );
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  invalidate('uploader:', false);
  invalidate('libcounts', false);
  invalidate('quota:', false);
  return res;
}

/**
 * Admin only: Fetch configured multi-HF storage accounts
 */
export async function adminGetHfAccounts(token: string): Promise<HfAccount[]> {
  const res = await request<{ ok?: boolean; accounts?: HfAccount[] } | HfAccount[]>(
    '/admin/hf-accounts',
    { method: 'GET' },
    token
  );
  if (Array.isArray(res)) return res;
  return res.accounts || [];
}

/**
 * Admin only: Create or update an HF storage account
 */
export async function adminSaveHfAccount(
  payload: Record<string, unknown>,
  token: string
): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(
    '/admin/hf-account',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

/**
 * POST /download/ticket (Auth + Turnstile)
 * Returns the full PDFGate v4.9.1 ticket metadata:
 * { ok, scope, book_id, title, author, size_bytes, sha256, last_page, read_strict, max_chunk_bytes, device_cache_sec, exp, url }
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
      throw new WorkerApiError(500, 'সার্ভার থেকে ফাইলের লিংক পাওয়া যায়নি।');
    }

    invalidate('quota:', false);
    return res;
  } catch (err: any) {
    if (err instanceof WorkerApiError) {
      if (err.status === 401 && !err.detail) {
        err.detail = 'পড়া বা ডাউনলোড করার জন্য প্রথমে লগইন করুন।';
      } else if (err.status === 410) {
        err.detail = err.detail || 'টিকেটের মেয়াদ শেষ হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।';
      } else if (err.status === 429 && !err.detail) {
        err.detail = 'দৈনিক সীমা শেষ হয়ে গেছে, অনুগ্রহ করে কিছুক্ষণ পর বা আগামীকাল চেষ্টা করুন।';
      }
      throw err;
    }
    throw new WorkerApiError(
      0,
      toUserFriendlyError(
        err,
        getActiveLang(),
        getActiveLang() === 'bn'
          ? 'পিডিএফ খোলার অনুরোধ সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Could not prepare the PDF right now. Please try again.'
      )
    );
  }
}

/**
 * POST /book/event (Auth)
 * Send debounced reading progress (`last_page`) to Worker.
 */
export async function reportBookEvent(
  params: { book_id: string; action: 'view' | 'download' | 'read'; last_page?: number },
  token?: string | null,
  options?: { keepalive?: boolean }
): Promise<void> {
  if (params.action !== 'read' || !params.last_page || params.last_page < 1 || !token) {
    return;
  }

  const safePage = Math.max(1, Math.min(100000, Math.floor(params.last_page)));

  try {
    await request(
      '/book/event',
      {
        method: 'POST',
        keepalive: options?.keepalive,
        body: JSON.stringify({
          book_id: params.book_id,
          action: 'read',
          last_page: safePage,
        }),
      },
      token
    );
  } catch (err) {
    console.warn('Could not record reading progress event:', err);
  }
}

export type { PdfTicketResponse };
