/**
 * IndexedDB Device Cache for PDFGate v5.1.0
 * Stores 1 MB aligned PDF byte-range chunks keyed by `sha256` (falling back to `bookId`).
 * Enables near-instant reloads & zero redundant bandwidth while still verifying
 * auth & daily quota via POST /download/ticket before opening a book.
 */

const DB_NAME = 'ebookbd_pdf_device_cache_v3';
const DB_VERSION = 1;
const STORE_CHUNKS = 'chunks';
const STORE_META = 'books';

export const PDF_CACHE_CHUNK_SIZE = 1048576; // 1 MB balanced rangeChunkSize

export interface CachedBookMeta {
  cacheKey: string; // `${bookId}:${sha256}`
  bookId: string;
  sha256: string;
  title: string;
  author: string;
  sizeBytes: number;
  cachedBytes: number;
  chunkCount: number;
  updatedAt: number;
  expiresAt: number;
}

interface CachedChunkRecord {
  id: string; // `${cacheKey}:${chunkIndex}`
  cacheKey: string;
  chunkIndex: number;
  data: ArrayBuffer;
  expiresAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
          const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'id' });
          chunkStore.createIndex('cacheKey', 'cacheKey', { unique: false });
          chunkStore.createIndex('expiresAt', 'expiresAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'cacheKey' });
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        console.warn('[PdfCache] IndexedDB unavailable:', req.error);
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export function makePdfCacheKey(bookId: string, sha256?: string | null): string {
  const cleanSha = (sha256 || '').trim();
  if (cleanSha && cleanSha !== 'default') {
    return cleanSha.slice(0, 64);
  }
  return `book:${bookId}`;
}

export async function getCachedChunk(
  cacheKey: string,
  chunkIndex: number
): Promise<Uint8Array | null> {
  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHUNKS, 'readonly');
      const store = tx.objectStore(STORE_CHUNKS);
      const req = store.get(`${cacheKey}:${chunkIndex}`);
      req.onsuccess = () => {
        const record = req.result as CachedChunkRecord | undefined;
        if (!record) return resolve(null);
        if (record.expiresAt && record.expiresAt < Date.now()) {
          return resolve(null);
        }
        resolve(new Uint8Array(record.data));
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putCachedChunk(
  params: {
    cacheKey: string;
    bookId: string;
    sha256: string;
    title: string;
    author: string;
    sizeBytes: number;
    ttlSec: number;
  },
  chunkIndex: number,
  bytes: Uint8Array
): Promise<void> {
  if (params.ttlSec <= 0) return; // Respect DEVICE_CACHE_SEC=0 (no-store)
  const db = await openDb();
  if (!db) return;

  const now = Date.now();
  const expiresAt = now + Math.max(60, params.ttlSec) * 1000;
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const recordId = `${params.cacheKey}:${chunkIndex}`;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_CHUNKS, STORE_META], 'readwrite');
      const chunkStore = tx.objectStore(STORE_CHUNKS);
      const metaStore = tx.objectStore(STORE_META);

      const existsReq = chunkStore.getKey(recordId);
      existsReq.onsuccess = () => {
        const alreadyExists = Boolean(existsReq.result);
        chunkStore.put({
          id: recordId,
          cacheKey: params.cacheKey,
          chunkIndex,
          data: copy,
          expiresAt,
        } satisfies CachedChunkRecord);

        const metaReq = metaStore.get(params.cacheKey);
        metaReq.onsuccess = () => {
          const prev = metaReq.result as CachedBookMeta | undefined;
          const nextMeta: CachedBookMeta = {
            cacheKey: params.cacheKey,
            bookId: params.bookId,
            sha256: params.sha256,
            title: params.title,
            author: params.author,
            sizeBytes: params.sizeBytes,
            cachedBytes: (prev?.cachedBytes || 0) + (alreadyExists ? 0 : copy.byteLength),
            chunkCount: (prev?.chunkCount || 0) + (alreadyExists ? 0 : 1),
            updatedAt: now,
            expiresAt,
          };
          metaStore.put(nextMeta);
        };
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getBookCacheMeta(cacheKey: string): Promise<CachedBookMeta | null> {
  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(cacheKey);
      req.onsuccess = () => {
        const meta = req.result as CachedBookMeta | undefined;
        if (!meta || (meta.expiresAt && meta.expiresAt < Date.now())) {
          resolve(null);
          return;
        }
        resolve(meta);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getPdfCacheSummary(): Promise<{
  books: CachedBookMeta[];
  totalBytes: number;
}> {
  const db = await openDb();
  if (!db) return { books: [], totalBytes: 0 };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => {
        const now = Date.now();
        const rows = ((req.result as CachedBookMeta[]) || [])
          .filter((m) => !m.expiresAt || m.expiresAt > now)
          .sort((a, b) => b.updatedAt - a.updatedAt);
        const totalBytes = rows.reduce((sum, r) => sum + (r.cachedBytes || 0), 0);
        resolve({ books: rows, totalBytes });
      };
      req.onerror = () => resolve({ books: [], totalBytes: 0 });
    } catch {
      resolve({ books: [], totalBytes: 0 });
    }
  });
}

export async function clearBookPdfCache(cacheKey: string): Promise<void> {
  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_CHUNKS, STORE_META], 'readwrite');
      const chunkStore = tx.objectStore(STORE_CHUNKS);
      const idx = chunkStore.index('cacheKey');
      const range = IDBKeyRange.only(cacheKey);
      const cursorReq = idx.openKeyCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          chunkStore.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.objectStore(STORE_META).delete(cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Remove all locally cached PDF chunks/metadata matching either bookId or sha256
 * (used on 403/404 revocation and permanent book deletion).
 */
export async function clearPdfCacheForBook(
  bookId?: string | null,
  sha256?: string | null
): Promise<void> {
  const db = await openDb();
  if (!db) return;

  const candidateKeys = new Set<string>();
  const cleanSha = (sha256 || '').trim();
  if (bookId) {
    candidateKeys.add(makePdfCacheKey(bookId, sha256));
    candidateKeys.add(`book:${bookId}`);
    if (cleanSha) candidateKeys.add(`${bookId}:${cleanSha.slice(0, 64)}`);
    candidateKeys.add(`${bookId}:default`);
  }
  if (cleanSha && cleanSha !== 'default') {
    candidateKeys.add(cleanSha.slice(0, 64));
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_CHUNKS, STORE_META], 'readwrite');
      const metaStore = tx.objectStore(STORE_META);
      const chunkStore = tx.objectStore(STORE_CHUNKS);
      const chunkIdx = chunkStore.index('cacheKey');

      const deleteKey = (key: string) => {
        if (!key) return;
        const cursorReq = chunkIdx.openKeyCursor(IDBKeyRange.only(key));
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            chunkStore.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        metaStore.delete(key);
      };

      const allMetaReq = metaStore.getAll();
      allMetaReq.onsuccess = () => {
        const metas = (allMetaReq.result as CachedBookMeta[]) || [];
        for (const m of metas) {
          if (
            (bookId && m.bookId === bookId) ||
            (cleanSha && cleanSha !== 'default' && m.sha256 === cleanSha)
          ) {
            candidateKeys.add(m.cacheKey);
          }
        }
        candidateKeys.forEach(deleteKey);
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllPdfCache(): Promise<void> {
  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_CHUNKS, STORE_META], 'readwrite');
      tx.objectStore(STORE_CHUNKS).clear();
      tx.objectStore(STORE_META).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
