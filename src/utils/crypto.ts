/**
 * Cryptographic utility for computing SHA-256 with progress reporting
 * Provides full compatibility with modern Web Crypto API.
 */

export async function computeSHA256(
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const chunkSize = 2 * 1024 * 1024; // 2MB chunk
  const totalChunks = Math.ceil(file.size / chunkSize);

  // If file is small (<= 16MB), compute directly with subtle.digest
  if (file.size <= 16 * 1024 * 1024) {
    if (onProgress) onProgress(20);
    const buffer = await file.arrayBuffer();
    if (onProgress) onProgress(60);
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    if (onProgress) onProgress(100);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // For larger files, read chunks and track progress
  // Since SubtleCrypto doesn't provide an incremental streaming API in browser standard,
  // we read the ArrayBuffer with chunked progress feedback, then hash.
  const reader = file.stream().getReader();
  let receivedBytes = 0;
  const chunks: Uint8Array[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    receivedBytes += value.length;
    if (onProgress) {
      const pct = Math.min(90, Math.round((receivedBytes / file.size) * 90));
      onProgress(pct);
    }
  }

  // Combine chunks into single ArrayBuffer for digest
  const combined = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  if (onProgress) onProgress(95);
  const hashBuffer = await crypto.subtle.digest('SHA-256', combined.buffer);
  if (onProgress) onProgress(100);

  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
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
