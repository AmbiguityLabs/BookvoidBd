/**
 * Cryptographic utility for computing SHA-256 with streaming and progress reporting
 * Uses hash-wasm in a dedicated Web Worker to prevent UI freezes and memory bloat.
 */

import { createSHA256 } from 'hash-wasm';

export async function computeSHA256(
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const startTime = performance.now();

  // Method 1: Web Worker execution (UI thread completely free)
  if (typeof Worker !== 'undefined') {
    try {
      const hash = await new Promise<string>((resolve, reject) => {
        const worker = new Worker(new URL('./hash.worker.ts', import.meta.url), {
          type: 'module',
        });

        worker.onmessage = (e) => {
          const { type, percent, sha256, error } = e.data;
          if (type === 'progress') {
            onProgress?.(percent);
          } else if (type === 'done') {
            worker.terminate();
            resolve(sha256);
          } else if (type === 'error') {
            worker.terminate();
            reject(new Error(error || 'Worker hashing failed'));
          }
        };

        worker.onerror = (err) => {
          worker.terminate();
          reject(err);
        };

        worker.postMessage({ file, chunkSize: 2 * 1024 * 1024 });
      });

      const elapsed = Math.round(performance.now() - startTime);
      if (import.meta.env.DEV) {
        console.log(`[Upload Timing] SHA-256 Hash (Worker): ${elapsed}ms (${(file.size / (1024 * 1024)).toFixed(2)} MB)`);
      }
      return hash;
    } catch (workerErr) {
      console.warn('Web Worker hashing failed or was blocked, falling back to main-thread streaming hash-wasm:', workerErr);
    }
  }

  // Method 2: Fallback to main-thread streaming with hash-wasm (still chunked, zero whole-file RAM bloat)
  const chunkSize = 2 * 1024 * 1024;
  const hasher = await createSHA256();
  hasher.init();

  let offset = 0;
  const totalBytes = file.size;

  while (offset < totalBytes) {
    const slice = file.slice(offset, offset + chunkSize);
    const buffer = await slice.arrayBuffer();
    hasher.update(new Uint8Array(buffer));
    offset += slice.size;

    const percent = totalBytes > 0 ? Math.min(100, Math.round((offset / totalBytes) * 100)) : 100;
    onProgress?.(percent);
  }

  const hash = hasher.digest('hex');
  const elapsed = Math.round(performance.now() - startTime);
  if (import.meta.env.DEV) {
    console.log(`[Upload Timing] SHA-256 Hash (Main Thread Stream): ${elapsed}ms`);
  }
  return hash;
}

/**
 * Quick base64 head snippet of the first ~1KB to verify PDF "%PDF-" header
 */
export async function getFileHeadBase64(file: File, bytesToRead = 1024): Promise<string> {
  const slice = file.slice(0, Math.min(file.size, bytesToRead));
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
