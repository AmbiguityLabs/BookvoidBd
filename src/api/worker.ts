/**
 * Worker API Integration Client
 * Base: https://e-bookbdbackend.pasamaraooo49.workers.dev
 * Handles upload/init, upload/complete, admin/approve, admin/reject, book/event
 */

import { WORKER_BASE_URL } from './config';
import type { UploadInitResponse, UploadCompleteResponse } from '../types';

export class WorkerApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'WorkerApiError';
    this.status = status;
    this.detail = detail;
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
        if (res.status === 401) detail = 'লগইন সেশন মেয়াদোত্তীর্ণ বা অবৈধ।';
        else if (res.status === 403) detail = 'এই কাজের অনুমতি আপনার নেই।';
        else if (res.status === 409) detail = 'এই বইটি ইতোমধ্যে লাইব্রেরিতে বিদ্যমান।';
        else if (res.status === 413) detail = 'ফাইলের আকার অনুমোদিত সীমার চেয়ে বেশি।';
        else if (res.status === 415) detail = 'শুধুমাত্র পিডিএফ ফাইল অনুমোদিত।';
        else if (res.status === 422) detail = 'পিডিএফ ফাইলটি অসম্পূর্ণ বা ক্ষতিগ্রস্ত।';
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
}

/**
 * Step 1: Initialize upload session with the Worker
 */
export async function initUpload(
  payload: UploadInitPayload,
  token?: string | null
): Promise<UploadInitResponse> {
  return request<UploadInitResponse>('/upload/init', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

/**
 * Step 2: Upload direct to Hugging Face per plan with progress tracking
 */
export async function uploadToHuggingFace(
  file: File,
  plan: UploadInitResponse['plan'],
  onProgress?: (percent: number, speedMBps: number) => void,
  abortSignal?: AbortSignal
): Promise<string[]> {
  if (plan.mode === 'exists') {
    if (onProgress) onProgress(100, 0);
    return [];
  }

  const startTime = Date.now();
  let uploadedBytes = 0;

  if (plan.mode === 'single') {
    const xhr = new XMLHttpRequest();
    return new Promise((resolve, reject) => {
      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          xhr.abort();
          reject(new Error('আপলোড বাতিল করা হয়েছে'));
        });
      }

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = Math.round((e.loaded / e.total) * 100);
          const elapsedSec = (Date.now() - startTime) / 1000;
          const speedMBps = elapsedSec > 0 ? (e.loaded / (1024 * 1024)) / elapsedSec : 0;
          if (onProgress) onProgress(percent, speedMBps);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve([]);
        } else {
          reject(new Error(`হাগিং ফেস ফাইল সংরক্ষণ ব্যর্থ হয়েছে (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('ফাইল ক্লাউডে আপলোডের সময় নেটওয়ার্ক সংযোগ বিচ্ছিন্ন হয়েছে।'));

      // Proxy through full-stack backend endpoint to bypass Hugging Face CORS 403 preflight restriction
      const proxyUploadUrl = `/api/proxy-upload?targetUrl=${encodeURIComponent(plan.url)}`;
      xhr.open('PUT', proxyUploadUrl);
      if (plan.headers) {
        xhr.setRequestHeader('x-forward-headers', JSON.stringify(plan.headers));
      }
      xhr.send(file);
    });
  }

  if (plan.mode === 'multi') {
    const etags: string[] = [];
    const chunkSize = plan.chunk;
    const totalParts = plan.urls.length;

    for (let i = 0; i < totalParts; i++) {
      if (abortSignal?.aborted) {
        throw new Error('আপলোড বাতিল করা হয়েছে');
      }

      const start = i * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const chunkBlob = file.slice(start, end);
      const targetUrl = plan.urls[i];
      const proxyUploadUrl = `/api/proxy-upload?targetUrl=${encodeURIComponent(targetUrl)}`;

      const etag = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        if (abortSignal) {
          abortSignal.addEventListener('abort', () => xhr.abort());
        }

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            uploadedBytes += (end - start);
            const totalPercent = Math.round((uploadedBytes / file.size) * 100);
            const elapsedSec = (Date.now() - startTime) / 1000;
            const speed = elapsedSec > 0 ? (uploadedBytes / (1024 * 1024)) / elapsedSec : 0;
            if (onProgress) onProgress(totalPercent, speed);

            const rawEtag = xhr.getResponseHeader('ETag') || '';
            const cleanEtag = rawEtag.replace(/^"|"$/g, '');
            resolve(cleanEtag);
          } else {
            reject(new Error(`পার্ট ${i + 1} আপলোড ব্যর্থ হয়েছে (${xhr.status})`));
          }
        };

        xhr.onerror = () => reject(new Error(`পার্ট ${i + 1} আপলোডে নেটওয়ার্ক সংযোগ বিচ্ছিন্ন হয়েছে`));
        xhr.open('PUT', proxyUploadUrl);
        xhr.send(chunkBlob);
      });

      etags.push(etag);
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
  return request<UploadCompleteResponse>('/upload/complete', {
    method: 'POST',
    body: JSON.stringify({ token, etags }),
  }, authToken);
}

/**
 * Admin / Moderator: Approve book
 */
export async function adminApproveBook(bookId: string, token: string): Promise<{ ok: boolean; book_id: string; status: string }> {
  return request('/admin/approve', {
    method: 'POST',
    body: JSON.stringify({ book_id: bookId }),
  }, token);
}

/**
 * Admin / Moderator: Reject book
 */
export async function adminRejectBook(bookId: string, reason: string, token: string): Promise<{ ok: boolean; book_id: string; status: string }> {
  return request('/admin/reject', {
    method: 'POST',
    body: JSON.stringify({ book_id: bookId, reason }),
  }, token);
}

/**
 * Send reading or download event to Worker
 * action: 'view' | 'download' | 'read'
 * last_page required when action === 'read'
 */
export async function reportBookEvent(
  params: { book_id: string; action: 'view' | 'download' | 'read'; last_page?: number },
  token?: string | null
): Promise<void> {
  if (!token) return; // Worker requires authentication for /book/event
  try {
    await request('/book/event', {
      method: 'POST',
      body: JSON.stringify(params),
    }, token);
  } catch (err) {
    console.warn('Could not record book event:', err);
  }
}
