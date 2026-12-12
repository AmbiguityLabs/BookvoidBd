/**
 * Multi-tier Client Caching Layer for OpenShelf
 * - L1: True LRU in-memory Map (MAX_ENTRIES = 300)
 * - In-flight request deduplication (prevents stampedes / duplicate concurrent RPCs)
 * - SWR (Stale-While-Revalidate) for instant UI response + silent background refresh
 * - L2: Optional localStorage persistence for public catalog & taxonomy (safe quota eviction)
 * - Cross-tab synchronization via BroadcastChannel
 */

interface CacheEntry<T = unknown> {
  t: number;
  v: T;
}

export interface CacheOptions<T = unknown> {
  /** Persist non-sensitive public data across page reloads in localStorage */
  persistL2?: boolean;
  /** Serve stale data for up to this many ms past ttlMs while refreshing in background */
  staleWhileRevalidateMs?: number;
  /** Optional predicate to skip caching empty/fallback payloads */
  shouldCache?: (value: T) => boolean;
}

const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const subscribers = new Map<string, Set<(value: unknown) => void>>();
const MAX_ENTRIES = 300;
const L2_PREFIX = 'ebookbd_l2_v1:';
const L2_MAX_ITEM_CHARS = 180_000;

let activeAuthScope = 'anon';

export function getAuthCacheScope(): string {
  return activeAuthScope;
}

export function setAuthCacheScope(userId: string | null | undefined): boolean {
  const next = userId || 'anon';
  if (next === activeAuthScope) return false;
  activeAuthScope = next;
  return true;
}

const CATALOG_INVALIDATE_PREFIXES = [
  'search:',
  'home:',
  'book:',
  'related:',
  'trending:',
  'featured',
  'categories',
  'tags',
  'admin:pending:',
  'admin:stats',
  'uploader:',
  'collections:',
  'authors:',
  'editions:',
];

let channel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    channel = new BroadcastChannel('ebookbd_cache');
    channel.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'invalidate' && typeof msg.prefix === 'string') {
        invalidate(msg.prefix, false);
      } else if (msg.type === 'invalidate_catalog') {
        invalidateCatalogCaches(false);
      }
    };
  } catch {
    channel = null;
  }
}

function notifyKeySubscribers<T>(key: string, value: T): void {
  const listeners = subscribers.get(key);
  if (!listeners || listeners.size === 0) return;
  for (const cb of [...listeners]) {
    try {
      cb(value);
    } catch {
      // ignore subscriber callback failures
    }
  }
}

/**
 * Subscribe to background revalidations or primeCache updates for a specific cache key.
 */
export function subscribeCacheKey<T>(key: string, listener: (value: T) => void): () => void {
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  const wrapped = listener as (value: unknown) => void;
  set.add(wrapped);
  return () => {
    const cur = subscribers.get(key);
    if (!cur) return;
    cur.delete(wrapped);
    if (cur.size === 0) {
      subscribers.delete(key);
    }
  };
}

function l1Get<T>(key: string): CacheEntry<T> | undefined {
  const hit = store.get(key) as CacheEntry<T> | undefined;
  if (!hit) return undefined;
  // Promote to MRU position
  store.delete(key);
  store.set(key, hit);
  return hit;
}

function l1Set<T>(key: string, entry: CacheEntry<T>): void {
  if (store.has(key)) store.delete(key);
  store.set(key, entry);
  while (store.size > MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

function l2Get<T>(key: string): CacheEntry<T> | undefined {
  if (typeof window === 'undefined' || !window.localStorage) return undefined;
  try {
    const raw = window.localStorage.getItem(L2_PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.t !== 'number' || !('v' in parsed)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function evictOldestL2(count = 5): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const entries: { k: string; t: number }[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(L2_PREFIX)) continue;
      let t = 0;
      try {
        const parsed = JSON.parse(window.localStorage.getItem(k) || '{}');
        t = typeof parsed.t === 'number' ? parsed.t : 0;
      } catch {
        t = 0;
      }
      entries.push({ k, t });
    }
    entries.sort((a, b) => a.t - b.t);
    for (let i = 0; i < Math.min(count, entries.length); i++) {
      window.localStorage.removeItem(entries[i].k);
    }
  } catch {
    // ignore storage access errors
  }
}

function l2Set<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  // Security guardrail: never persist user-scoped, quota, or admin-scoped payloads in localStorage
  if (key.startsWith('u:') || key.startsWith('admin:') || key.startsWith('quota:')) return;
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length > L2_MAX_ITEM_CHARS) return;
    window.localStorage.setItem(L2_PREFIX + key, serialized);
  } catch {
    // QuotaExceededError fallback: evict oldest L2 entries and retry once
    evictOldestL2(8);
    try {
      const serialized = JSON.stringify(entry);
      if (serialized.length <= L2_MAX_ITEM_CHARS) {
        window.localStorage.setItem(L2_PREFIX + key, serialized);
      }
    } catch {
      // ignore if still full or storage disabled
    }
  }
}

function fetchAndStore<T>(
  key: string,
  fn: () => Promise<T>,
  persistL2 = false,
  shouldCache?: (value: T) => boolean,
  notifyOnResolve = false
): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const p = fn()
    .then((v) => {
      if (!shouldCache || shouldCache(v)) {
        const entry: CacheEntry<T> = { t: Date.now(), v };
        l1Set(key, entry);
        if (persistL2) l2Set(key, entry);
        if (notifyOnResolve) {
          notifyKeySubscribers(key, v);
        }
      }
      return v;
    })
    .finally(() => inflight.delete(key));

  inflight.set(key, p);
  return p;
}

export function cached<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
  options: CacheOptions<T> = {}
): Promise<T> {
  const { persistL2 = false, staleWhileRevalidateMs = 0, shouldCache } = options;
  const now = Date.now();

  const hit = l1Get<T>(key);
  if (hit) {
    const age = now - hit.t;
    if (age < ttlMs) return Promise.resolve(hit.v);
    if (staleWhileRevalidateMs > 0 && age < ttlMs + staleWhileRevalidateMs) {
      fetchAndStore(key, fn, persistL2, shouldCache, true).catch(() => {});
      return Promise.resolve(hit.v);
    }
  }

  if (persistL2) {
    const l2Hit = l2Get<T>(key);
    if (l2Hit) {
      const age = now - l2Hit.t;
      if (age < ttlMs) {
        l1Set(key, l2Hit);
        return Promise.resolve(l2Hit.v);
      }
      if (staleWhileRevalidateMs > 0 && age < ttlMs + staleWhileRevalidateMs) {
        l1Set(key, l2Hit);
        fetchAndStore(key, fn, persistL2, shouldCache, true).catch(() => {});
        return Promise.resolve(l2Hit.v);
      }
    }
  }

  return fetchAndStore(key, fn, persistL2, shouldCache, false);
}

export function cachedSWR<T>(
  key: string,
  freshTtlMs: number,
  staleTtlMs: number,
  fn: () => Promise<T>,
  options: Omit<CacheOptions<T>, 'staleWhileRevalidateMs'> = {}
): Promise<T> {
  return cached(key, freshTtlMs, fn, {
    ...options,
    staleWhileRevalidateMs: staleTtlMs,
  });
}

/**
 * Synchronously peek cached value from L1 (or L2 localStorage) for instant 0ms first-render hydration.
 */
export function peekCached<T>(key: string, maxAgeMs = 30 * 60_000): T | undefined {
  const now = Date.now();
  const hit = l1Get<T>(key);
  if (hit && now - hit.t < maxAgeMs) {
    return hit.v;
  }
  const l2Hit = l2Get<T>(key);
  if (l2Hit && now - l2Hit.t < maxAgeMs) {
    l1Set(key, l2Hit);
    return l2Hit.v;
  }
  return undefined;
}

/**
 * Directly seed or update an entry in L1 (and optionally L2) after mutations or list hydration
 */
export function primeCache<T>(key: string, value: T, persistL2 = false): void {
  const entry: CacheEntry<T> = { t: Date.now(), v: value };
  l1Set(key, entry);
  if (persistL2) l2Set(key, entry);
  notifyKeySubscribers(key, value);
}

/**
 * Deduplicated non-blocking prefetch: skips work if entry is already fresh in L1/L2 or in-flight
 */
export function prefetch<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
  options: Pick<CacheOptions<T>, 'persistL2' | 'shouldCache'> = {}
): void {
  const { persistL2 = false, shouldCache } = options;
  const now = Date.now();

  const hit = l1Get<T>(key);
  if (hit && now - hit.t < ttlMs) return;

  if (persistL2) {
    const l2Hit = l2Get<T>(key);
    if (l2Hit && now - l2Hit.t < ttlMs) {
      l1Set(key, l2Hit);
      return;
    }
  }

  if (inflight.has(key)) return;
  fetchAndStore(key, fn, persistL2, shouldCache, false).catch(() => {});
}

/**
 * Remove stale L2 localStorage entries older than maxAgeMs so browser storage stays lean
 */
function pruneExpiredL2(maxAgeMs = 45 * 60_000): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const cutoff = Date.now() - maxAgeMs;
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(L2_PREFIX)) continue;
      try {
        const parsed = JSON.parse(window.localStorage.getItem(k) || '{}') as Partial<CacheEntry>;
        if (typeof parsed.t !== 'number' || parsed.t < cutoff) {
          window.localStorage.removeItem(k);
        }
      } catch {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage access errors
  }
}

export function userCacheKey(userId: string, scope: string): string {
  return `u:${userId}:${scope}`;
}

export const invalidate = (prefix = '', broadcast = true) => {
  for (const k of [...store.keys()]) {
    if (!prefix || k.startsWith(prefix)) store.delete(k);
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const target = L2_PREFIX + prefix;
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(target)) {
          window.localStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  if (broadcast && channel) {
    try {
      channel.postMessage({ type: 'invalidate', prefix });
    } catch {
      // ignore
    }
  }
};

const invalidateMatching = (predicate: (key: string) => boolean) => {
  for (const k of [...store.keys()]) {
    if (predicate(k)) store.delete(k);
  }
};

export const invalidateUserCaches = (userId?: string) => {
  if (userId) {
    invalidate(`u:${userId}:`, false);
    invalidate(`quota:${userId}`, false);
  } else {
    invalidate('u:', false);
    invalidate('quota:', false);
  }
  invalidate('admin:', false);
  invalidate('requests:', false);
  invalidate('home:requests', false);
  invalidate('collections:', false);
};

export const invalidateCatalogCaches = (broadcast = true) => {
  for (const prefix of CATALOG_INVALIDATE_PREFIXES) {
    invalidate(prefix, false);
  }
  invalidateMatching((k) => /^u:[^:]+:(uploads:|stats|libcounts)/.test(k));
  if (broadcast && channel) {
    try {
      channel.postMessage({ type: 'invalidate_catalog' });
    } catch {
      // ignore
    }
  }
};

export const emitBooksChanged = () => {
  invalidateCatalogCaches(true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('ebookbd:books_changed', { detail: { invalidated: true } })
    );
  }
};

export const emitRequestsChanged = () => {
  invalidate('requests:', true);
  invalidate('home:requests', true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ebookbd:requests_changed'));
  }
};

export const emitCollectionsChanged = () => {
  invalidate('collections:', true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ebookbd:collections_changed'));
  }
};

export const emitCategoriesChanged = () => {
  invalidate('categories', true);
  invalidate('admin:categories', true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ebookbd:categories_changed'));
  }
};

export const emitSiteSettingsChanged = () => {
  invalidate('site_settings', true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ebookbd:site_settings_changed'));
  }
};

export const clearAllClientCaches = () => {
  store.clear();
  inflight.clear();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(L2_PREFIX)) {
          window.localStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage errors
    }
  }
};

// Invalidate catalog caches when external callers manually dispatch books_changed,
// purge stale L2 entries on explicit browser reload, and prune expired L2 entries on idle
if (typeof window !== 'undefined') {
  try {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (navEntries[0]?.type === 'reload') {
      clearAllClientCaches();
    }
  } catch {
    // ignore unsupported performance API
  }

  window.addEventListener('ebookbd:books_changed', (ev: Event) => {
    const detail = (ev as CustomEvent<{ invalidated?: boolean }>)?.detail;
    if (!detail?.invalidated) {
      invalidateCatalogCaches(true);
    }
  });

  const runPrune = () => pruneExpiredL2();
  if ('requestIdleCallback' in window) {
    (window as any).requestIdleCallback(runPrune, { timeout: 5000 });
  } else {
    setTimeout(runPrune, 3500);
  }
}
