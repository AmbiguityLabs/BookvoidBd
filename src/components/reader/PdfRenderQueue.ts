/**
 * Priority-based PDF.js Render Queue optimized for both high-end and low-RAM mobile devices.
 *
 * Key guarantees:
 *  - Renders visible page first before prefetch neighbors.
 *  - Calls page.cleanup() in finally so PDF.js releases decoded font/image caches cleanly (prevents OOM).
 *  - Caps DPR and backing canvas pixels dynamically via getReaderPerfProfile().
 *  - Zeroes offscreen canvas buffers immediately after synchronous drawImage handoff.
 */

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { getReaderPerfProfile, type PageRotation } from './types';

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
  priority: number;
  onComplete: (result: RenderResult) => void;
  onError: (err: unknown) => void;
}

interface InternalJob extends RenderJobRequest {
  id: number;
  cancelled: boolean;
  cancelTask?: () => void;
}

function getDefaultConcurrency(): number {
  const profile = getReaderPerfProfile();
  if (profile.isLowEnd) return 1;
  if (typeof navigator === 'undefined') return 1;
  return (navigator.hardwareConcurrency || 4) >= 6 ? 2 : 1;
}

export class PdfRenderQueue {
  private readonly pdfDoc: PDFDocumentProxy;
  private readonly maxConcurrent: number;
  private readonly pending = new Map<number, InternalJob>();
  private readonly active = new Map<number, InternalJob>();
  private nextJobId = 1;
  private disposed = false;

  constructor(pdfDoc: PDFDocumentProxy, maxConcurrent = getDefaultConcurrency()) {
    this.pdfDoc = pdfDoc;
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  enqueue(req: RenderJobRequest): () => void {
    if (this.disposed) return () => {};

    const prevPending = this.pending.get(req.pageNum);
    if (prevPending) {
      prevPending.cancelled = true;
      this.pending.delete(req.pageNum);
    }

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

  reprioritize(centerPage: number): void {
    this.pending.forEach((job) => {
      const dist = Math.abs(job.pageNum - centerPage);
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
      let page: PDFPageProxy | null = null;
      try {
        if (job.cancelled || this.disposed) return;

        page = await this.pdfDoc.getPage(job.pageNum);
        if (job.cancelled || this.disposed) return;

        const baseViewport = page.getViewport({ scale: 1, rotation: job.rotation });
        const safeBaseW = baseViewport.width > 0 ? baseViewport.width : 595;
        const safeBaseH = baseViewport.height > 0 ? baseViewport.height : 842;
        const aspectRatio = safeBaseH / safeBaseW;

        const cssScale = Math.max(0.05, job.renderWidth / safeBaseW);
        const viewport = page.getViewport({ scale: cssScale, rotation: job.rotation });

        const profile = getReaderPerfProfile();
        const rawDpr = Math.min(
          typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
          profile.maxDpr
        );
        const isPrimaryPage = job.priority === 0;
        const maxPixels = isPrimaryPage
          ? profile.maxCanvasPixels
          : Math.min(profile.maxCanvasPixels, 4_800_000);
        const maxSide = isPrimaryPage
          ? profile.maxCanvasSide
          : Math.min(profile.maxCanvasSide, 2400);
        const baseArea = Math.max(1, viewport.width * viewport.height);
        const dprByArea = Math.sqrt(maxPixels / baseArea);
        const dprBySide = maxSide / Math.max(1, viewport.width, viewport.height);
        const dpr = Math.max(0.15, Math.min(rawDpr, dprByArea, dprBySide));

        const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
        const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));

        offscreen = document.createElement('canvas');
        offscreen.width = pixelWidth;
        offscreen.height = pixelHeight;

        const ctx = offscreen.getContext('2d', { alpha: false });
        if (!ctx || job.cancelled || this.disposed) return;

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
        if (page) {
          try {
            page.cleanup();
          } catch {}
          page = null;
        }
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
