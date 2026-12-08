/**
 * Worker API Integration Client
 * Base: https://e-bookbdbackend.pasamaraooo49.workers.dev
 * Handles upload/init, upload/complete, admin/approve, admin/reject, book/event
 */

import { WORKER_BASE_URL } from './config';
import { invalidate, invalidateCatalogCaches } from './cache';
import type { UploadInitResponse, UploadCompleteResponse, UploadPlanSingle, UploadPlanMulti } from '../types';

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
      let detail = `অনুরোধ ব্যর্থ হয়েছে (${res.status})`;
      try {
        const errorJson = await res.json();
        if (errorJson.detail) {
          detail = errorJson.detail;
        } else if (errorJson.message) {
          detail = errorJson.message;
        }
      } catch {
        // Fallback for non-JSON response
        if (res.status === 401) detail = 'লগইন সেশন মেয়াদোত্তীর্ণ বা লগইন করা নেই।';
        else if (res.status === 403) detail = 'ভেরিফিকেশন ব্যর্থ হয়েছে (Turnstile), আবার চেষ্টা করুন।';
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
}

/**
 * Step 1: Initialize upload session with the Worker
 */
export async function initUpload(
  payload: UploadInitPayload,
  token?: string | null
): Promise<UploadInitResponse> {
  const t0 = performance.now();
  const resp = await request<UploadInitResponse>('/upload/init', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
  const elapsed = Math.round(performance.now() - t0);
  if (import.meta.env.DEV) {
    console.log(`[Upload Timing] /upload/init: ${elapsed}ms (Plan: ${resp.plan.mode})`);
  }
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
 * Helper to upload an individual part with isolated 5x retry & exponential backoff
 */
async function uploadPartWithRetry(
  partIndex: number,
  chunkBlob: Blob,
  endpoint: { url: string; viaWorker: boolean },
  onPartProgress: (loaded: number) => void,
  abortSignal?: AbortSignal,
  maxRetries = 5
): Promise<string> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (abortSignal?.aborted) {
      throw new Error('আপলোড বাতিল করা হয়েছে');
    }

    if (attempt > 0) {
      const backoff = 500 * Math.pow(2, attempt - 1) + Math.random() * 200;
      console.warn(`[Upload Retry] Part ${partIndex + 1} failed. Retrying attempt ${attempt}/${maxRetries} after ${Math.round(backoff)}ms...`);
      await new Promise((res, rej) => {
        const timer = setTimeout(res, backoff);
        if (abortSignal) {
          abortSignal.addEventListener('abort', () => {
            clearTimeout(timer);
            rej(new Error('আপলোড বাতিল করা হয়েছে'));
          }, { once: true });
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

  throw lastError || new Error(`পার্ট ${partIndex + 1} আপলোড ৩ বার চেষ্টার পরও ব্যর্থ হয়েছে`);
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
  const t0 = performance.now();

  // 1. Plan mode === 'exists': Skip uploading entirely
  if (plan.mode === 'exists') {
    if (onProgress) onProgress(100, file.size, file.size);
    if (import.meta.env.DEV) {
      console.log(`[Upload Timing] Part Upload skipped: File already exists on storage.`);
    }
    return [];
  }

  // 2. Plan mode === 'single': Upload full file with headers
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

    const elapsed = Math.round(performance.now() - t0);
    if (import.meta.env.DEV) {
      console.log(`[Upload Timing] Single Part Upload: ${elapsed}ms`);
    }
    return etags;
  }

  // 3. Plan mode === 'multi': Parallel upload pool (Concurrency 4) with independent retries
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
        // Zero-copy slice: creates a light Blob chunk without reading entire file into RAM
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
          5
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

    const elapsed = Math.round(performance.now() - t0);
    if (import.meta.env.DEV) {
      console.log(`[Upload Timing] Part Upload (${totalParts} parts, concurrency ${CONCURRENCY}): ${elapsed}ms`);
    }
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
  const t0 = performance.now();
  const resp = await request<UploadCompleteResponse>('/upload/complete', {
    method: 'POST',
    body: JSON.stringify({ token, etags }),
  }, authToken);
  const elapsed = Math.round(performance.now() - t0);
  if (import.meta.env.DEV) {
    console.log(`[Upload Timing] /upload/complete: ${elapsed}ms`);
  }
  invalidateCatalogCaches(true);
  return resp;
}

/**
 * Admin / Moderator: Approve book
 */
export async function adminApproveBook(bookId: string, token: string): Promise<{ ok: boolean; book_id: string; status: string }> {
  const res = await request<{ ok: boolean; book_id: string; status: string }>('/admin/approve', {
    method: 'POST',
    body: JSON.stringify({ book_id: bookId }),
  }, token);
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  return res;
}

/**
 * Admin / Moderator: Reject book
 */
export async function adminRejectBook(bookId: string, reason: string, token: string): Promise<{ ok: boolean; book_id: string; status: string }> {
  const res = await request<{ ok: boolean; book_id: string; status: string }>('/admin/reject', {
    method: 'POST',
    body: JSON.stringify({ book_id: bookId, reason }),
  }, token);
  invalidate(`book:${bookId}`);
  invalidateCatalogCaches(true);
  return res;
}

export interface PdfTicketResponse {
  url: string;
}

/**
 * Request a temporary secure ticket before serving any PDF.
 * POST WORKER_URL/download/ticket
 * Body: { book_id, scope: 'download' | 'read', turnstile: '<token>' }
 * Response: { url: string }
 *
 * Scope "download" expires in ~5 minutes; scope "read" expires in ~2 hours.
 */
export async function requestPdfTicket(
  bookId: string,
  scope: 'download' | 'read',
  authToken?: string | null,
  turnstileToken?: string
): Promise<string> {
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
      throw new Error('সার্ভার থেকে ফাইলের লিংক পাওয়া যায়নি।');
    }

    return res.url;
  } catch (err: any) {
    if (err instanceof WorkerApiError) {
      if (err.status === 401) {
        err.detail = 'ডাউনলোড করার জন্য প্রথমে লগইন করুন।';
      } else if (
        err.status === 403 ||
        err.status === 400 ||
        (err.detail && err.detail.includes('বট যাচাই')) ||
        (err.message && err.message.includes('বট যাচাই'))
      ) {
        err.detail = 'ভেরিফিকেশন ব্যর্থ হয়েছে (Turnstile), আবার চেষ্টা করুন।';
      } else if (err.status === 429) {
        err.detail = 'দৈনিক সীমা শেষ হয়ে গেছে, অনুগ্রহ করে কিছুক্ষণ পর বা আগামীকাল চেষ্টা করুন।';
      }
      throw err;
    }
    throw new WorkerApiError(0, err.message || 'পিডিএফ টিকেট অনুরোধে সমস্যা দেখা দিয়েছে।');
  }
}

/**
 * Send reading progress event to Worker.
 * Server now records 'view' and 'download' automatically via ticket issuance.
 * Client only reports 'read' along with last_page for page progress.
 */
export async function reportBookEvent(
  params: { book_id: string; action: 'view' | 'download' | 'read'; last_page?: number },
  token?: string | null
): Promise<void> {
  // Only action "read" with last_page is sent from client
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

