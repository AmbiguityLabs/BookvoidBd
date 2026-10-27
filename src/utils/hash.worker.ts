import { createSHA256 } from 'hash-wasm';

/**
 * Web Worker for streaming SHA-256 computation using hash-wasm
 * Runs on a background thread so UI never freezes and memory stays low.
 */

self.onmessage = async (e: MessageEvent<{ file: File; chunkSize?: number }>) => {
  const { file, chunkSize = 2 * 1024 * 1024 } = e.data;

  try {
    const hasher = await createSHA256();
    hasher.init();

    const totalBytes = file.size;
    let offset = 0;

    while (offset < totalBytes) {
      const slice = file.slice(offset, offset + chunkSize);
      const buffer = await slice.arrayBuffer();
      hasher.update(new Uint8Array(buffer));
      offset += slice.size;

      const percent = totalBytes > 0 ? Math.min(100, Math.round((offset / totalBytes) * 100)) : 100;
      self.postMessage({
        type: 'progress',
        percent,
        processedBytes: offset,
        totalBytes,
      });
    }

    const sha256 = hasher.digest('hex');
    self.postMessage({
      type: 'done',
      sha256,
    });
  } catch (err: any) {
    self.postMessage({
      type: 'error',
      error: err?.message || 'Failed to compute SHA-256 hash in worker',
    });
  }
};
