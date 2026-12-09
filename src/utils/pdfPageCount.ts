/**
 * Fast, low-memory PDF page count extractor for local File objects.
 * Uses a quick head/tail trailer scan first, then falls back to pdfjs-dist
 * range transport so even large PDFs never load fully into RAM.
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export interface PdfPageEstimate {
  pages: number;
  exact: boolean;
}

let workerConfigured = false;
function ensurePdfWorker() {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

/**
 * Fallback heuristic based on typical Bengali/scanned PDF density (~155 KB/page).
 */
export function estimatePagesFromSize(sizeBytes: number): number {
  const mb = Math.max(0.1, sizeBytes / (1024 * 1024));
  return Math.max(8, Math.min(1800, Math.round(mb * 6.5)));
}

/**
 * Quick binary scan of head & tail chunks for `/Type /Pages ... /Count N`.
 */
async function scanHeaderTailForCount(file: File): Promise<number | null> {
  const CHUNK = 256 * 1024;
  const slices: Blob[] = [file.slice(0, Math.min(file.size, CHUNK))];
  if (file.size > CHUNK) {
    slices.push(file.slice(Math.max(CHUNK, file.size - CHUNK), file.size));
  }

  const decoder = new TextDecoder('latin1');
  let bestCount: number | null = null;

  for (const slice of slices) {
    const buf = await slice.arrayBuffer();
    const text = decoder.decode(buf);
    const regex = /\/Type\s*\/Pages\b[\s\S]{0,240}?\/Count\s+(\d+)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const count = parseInt(match[1], 10);
      if (Number.isFinite(count) && count > 0 && count < 50000) {
        if (bestCount === null || count > bestCount) {
          bestCount = count;
        }
      }
    }
  }

  return bestCount;
}

/**
 * Extract exact PDF page count using pdfjs-dist range transport over File.slice()
 * (only reads the xref & catalog bytes), with timeout + MB heuristic fallback.
 */
export async function detectPdfPageCount(file: File): Promise<PdfPageEstimate> {
  const fallback = estimatePagesFromSize(file.size);

  try {
    const fastCount = await scanHeaderTailForCount(file);
    if (fastCount && fastCount > 0) {
      return { pages: fastCount, exact: true };
    }
  } catch {
    // Continue to pdfjs range transport
  }

  try {
    ensurePdfWorker();
    const CHUNK_SIZE = 65536;
    const rangeTransport = new pdfjsLib.PDFDataRangeTransport(file.size, null);
    rangeTransport.requestDataRange = (begin: number, end: number) => {
      const clampedEnd = Math.min(file.size, end);
      file
        .slice(begin, clampedEnd)
        .arrayBuffer()
        .then((buf) => {
          rangeTransport.onDataRange(begin, new Uint8Array(buf));
        })
        .catch(() => {
          rangeTransport.abort();
        });
    };

    const loadingTask = pdfjsLib.getDocument({
      range: rangeTransport,
      rangeChunkSize: CHUNK_SIZE,
      disableAutoFetch: true,
      disableStream: true,
    });

    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), 2500);
    });

    const doc = await Promise.race([loadingTask.promise, timeoutPromise]);
    if (doc && typeof doc.numPages === 'number' && doc.numPages > 0) {
      const pages = doc.numPages;
      loadingTask.destroy().catch(() => {});
      return { pages, exact: true };
    }
    loadingTask.destroy().catch(() => {});
  } catch {
    // Graceful heuristic fallback
  }

  return { pages: fallback, exact: false };
}
