/**
 * Priority-based PDF.js Render Queue (modeled after Mozilla PDF.js PDFRenderingQueue).
 *
 * Why this exists:
 *  - Ensures the page currently being read renders FIRST before adjacent prefetch pages.
 *  - Prevents 5 simultaneous high-DPI renders from starving the main thread / mobile GPU.
 *  - Renders every job onto an isolated offscreen <canvas>, completely eliminating PDF.js's
 *    "Cannot use the same canvas during multiple render() operations" race condition.
 *  - Dynamically caps backing DPR so 300% zoom stays crisp without hitting mobile GPU ceilings.
 *  - Immediately releases offscreen buffers (width = height = 0) on completion or cancellation.
 */

import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  type PageRotation,
} from './types';

export interface RenderResult {
  pageNum: number;
  renderWidth: number;
  rotation: PageRotation;
  aspectRatio: number;
  pixelWidth: number;
  pixelHeight: number;
  /** Caller must drawImage() synchronously inside onComplete; buffer is zeroed immediately after. */
  bitmapCanvas: HTMLCanvasElement;
}

export interface RenderJobRequest {
  pageNum: number;
  renderWidth: number;
  rotation: PageRotation;
  priority: number; // Lower number = higher priority (0 = active page)
  onComplete: (result: RenderResult) => void;
  onError: (err: unknown) => void;
}

interface InternalJob extends RenderJobRequest {
  id: number;
  cancelled: boolean;
  cancelTask?: () => void;
}

function getDefaultConcurrency(): number {
  if (typeof navigator === 'undefined') return 1;
  const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  if (isTouch) return 1;
  return (navigator.hardwareConcurrency || 4) >= 6 ? 2 : 1;
}

export class PdfRenderQueue {
  private readonly pdfDoc: PDFDocumentProxy;
  private readonly maxConcurrent: number;
  private readonly pending = new Map<number, InternalJob>(); // keyed by pageNum
  private readonly active = new Map<number, InternalJob>();  // keyed by pageNum
  private nextJobId = 1;
  private disposed = false;

  constructor(pdfDoc: PDFDocumentProxy, maxConcurrent = getDefaultConcurrency()) {
    this.pdfDoc = pdfDoc;
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  /**
   * Schedule or supersede a render job for `pageNum`.
   * Returns an unsubscribe/cancel function for React effect cleanup.
   */
  enqueue(req: RenderJobRequest): () => void {
    if (this.disposed) return () => {};

    // Cancel any existing pending job for this page
    const prevPending = this.pending.get(req.pageNum);
    if (prevPending) {
      prevPending.cancelled = true;
      this.pending.delete(req.pageNum);
    }

    // Cancel any in-flight job for this page if target width or rotation changed
    const prevActive = this.active.get(req.pageNum);
    if (prevActive) {
      prevActive.cancelled = true;
      try {
        prevActive.cancelTask?.();
      } catch {}
    }

    const job: InternalJob = {
      ...req,
      id: this.nextJobId++,
      cancelled: false,
    };
    this.pending.set(req.pageNum, job);
    this.pump();

    return () => {
      job.cancelled = true;
      if (this.pending.get(req.pageNum)?.id === job.id) {
        this.pending.delete(req.pageNum);
      }
      const running = this.active.get(req.pageNum);
      if (running?.id === job.id) {
        try {
          running.cancelTask?.();
        } catch {}
      }
    };
  }

  /**
   * Update priority order when currentPage changes without cancelling active renders.
   */
  reprioritize(centerPage: number): void {
    this.pending.forEach((job) => {
      const dist = Math.abs(job.pageNum - centerPage);
      // Slight preference for next page (+1) over previous page (-1) while reading forward
      job.priority = dist === 0 ? 0 : dist * 2 + (job.pageNum < centerPage ? 1 : 0);
    });
  }

  private pump(): void {
    if (this.disposed) return;

    while (this.active.size < this.maxConcurrent && this.pending.size > 0) {
      let best: InternalJob | null = null;
      for (const job of this.pending.values()) {
        if (job.cancelled) {
          this.pending.delete(job.pageNum);
          continue;
        }
        // Wait if an older job for this same page is still winding down
        if (this.active.has(job.pageNum)) continue;
        if (!best || job.priority < best.priority) {
          best = job;
        }
      }
      if (!best) break;

      this.pending.delete(best.pageNum);
      this.runJob(best);
    }
  }

  private runJob(job: InternalJob): void {
    this.active.set(job.pageNum, job);

    (async () => {
      let offscreen: HTMLCanvasElement | null = null;
      try {
        if (job.cancelled || this.disposed) return;

        const page = await this.pdfDoc.getPage(job.pageNum);
        if (job.cancelled || this.disposed) return;

        const baseViewport = page.getViewport({ scale: 1, rotation: job.rotation });
        const safeBaseW = baseViewport.width > 0 ? baseViewport.width : 595;
        const safeBaseH = baseViewport.height > 0 ? baseViewport.height : 842;
        const aspectRatio = safeBaseH / safeBaseW;

        const cssScale = Math.max(0.05, job.renderWidth / safeBaseW);
        const viewport = page.getViewport({ scale: cssScale, rotation: job.rotation });

        // True native DPR (up to 3x for crisp Bengali typography on modern Android/iOS screens)
        // safely bounded by per-page GPU pixel and texture dimension ceilings.
        const rawDpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 3);
        const baseArea = Math.max(1, viewport.width * viewport.height);
        const dprByArea = Math.sqrt(MAX_CANVAS_PIXELS / baseArea);
        const dprBySide = MAX_CANVAS_SIDE / Math.max(1, viewport.width, viewport.height);
        const dpr = Math.max(0.75, Math.min(rawDpr, dprByArea, dprBySide));

        const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
        const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));

        offscreen = document.createElement('canvas');
        offscreen.width = pixelWidth;
        offscreen.height = pixelHeight;

        const ctx = offscreen.getContext('2d', { alpha: false });
        if (!ctx || job.cancelled || this.disposed) return;

        // Fill crisp paper-white base before rasterizing (prevents black fringe on transparent PDFs)
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pixelWidth, pixelHeight);

        const task = page.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
          canvas: offscreen,
        });
        job.cancelTask = () => task.cancel();

        await task.promise;
        if (job.cancelled || this.disposed) return;

        job.onComplete({
          pageNum: job.pageNum,
          renderWidth: job.renderWidth,
          rotation: job.rotation,
          aspectRatio,
          pixelWidth,
          pixelHeight,
          bitmapCanvas: offscreen,
        });
      } catch (err: any) {
        if (job.cancelled || this.disposed || err?.name === 'RenderingCancelledException') {
          return;
        }
        job.onError(err);
      } finally {
        if (offscreen) {
          offscreen.width = 0;
          offscreen.height = 0;
          offscreen = null;
        }
        if (this.active.get(job.pageNum)?.id === job.id) {
          this.active.delete(job.pageNum);
        }
        this.pump();
      }
    })();
  }

  dispose(): void {
    this.disposed = true;
    this.pending.forEach((job) => {
      job.cancelled = true;
    });
    this.pending.clear();
    this.active.forEach((job) => {
      job.cancelled = true;
      try {
        job.cancelTask?.();
      } catch {}
    });
    this.active.clear();
  }
}
