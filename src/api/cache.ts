const store = new Map<string, { t: number; v: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_ENTRIES = 200;

export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return Promise.resolve(hit.v as T);
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const p = fn()
    .then((v) => {
      store.set(key, { t: Date.now(), v });
      if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string);
      return v;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const invalidate = (prefix = '') => {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
};

// Invalidate catalog caches when books are added, approved, or modified
if (typeof window !== 'undefined') {
  window.addEventListener('ebookbd:books_changed', () => {
    invalidate('search:');
    invalidate('home:');
    invalidate('book:');
    invalidate('related:');
  });
}
