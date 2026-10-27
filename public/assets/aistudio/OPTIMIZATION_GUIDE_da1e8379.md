# e-bookBd — Site-Wide Optimization Guide

**For the implementing assistant.** Every item below was found by reading the actual code in `BookvoidBd-main`. Do the phases **in order**. Each phase lists the file, the problem, and the exact change. 

**Hard rule: the UI, text, routes, and behavior must stay identical.** Only speed, memory, and weight change. Do not add new libraries except where a phase says so.

---

## What was found (and why it matters)

| # | Finding (verified in code) | Cost | Phase |
|---|---|---|---|
| 1 | `App.tsx` statically imports **all 8 screens** (Admin 52KB, Profile 55KB, Upload 43KB, BookDetail 32KB…) + `CoverEditorModal` 40KB. Every visitor downloads admin/upload code on the home page. | Large first-load JS | 1 |
| 2 | `motion`, `@google/genai`, `autoprefixer` are in `package.json` but **never imported** in `src/`. | Dead weight / slower installs | 1 |
| 3 | Fonts: 4 render-blocking Google families incl. Literata `opsz` axis + Noto Sans Bengali (redundant with Hind Siliguri). | Slower first paint | 2 |
| 4 | Turnstile `<script>` loads on **every page** in `index.html`, but `utils/turnstile.ts` already has an on-demand loader. | Wasted 3rd-party request | 2 |
| 5 | `HomeScreen` refetches categories + requests + books on **every window `focus`**. `getCategories/getTags` are re-queried by Home, Browse, Demand, Upload separately. | Redundant Supabase calls | 3 |
| 6 | Contexts (`Auth`, `I18n`, `Theme`) pass a **new object every render** → whole app re-renders on any change. `handleSelectBook` is recreated each render → `BookCard` can't be memoized. | Needless re-renders | 3 |
| 7 | Cover/avatar `<img>` lack `decoding="async"`, dimensions, priority hints; uploads have **no cache-control**. Avatar is uploaded **raw (up to 2MB)**; editor preview uses sync `toDataURL`. | Slow images, high memory | 4, 5 |
| 8 | Server: `/api/proxy-upload` forwards to **any URL** (open relay), no compression, static assets not cached, PDF stream doesn't stop when the client disconnects. | Bandwidth + security | 6 |

---

## Phase 1 — Cut the JavaScript bundle (biggest win)

### 1.1 Remove unused dependencies
```bash
npm uninstall motion @google/genai autoprefixer
```
(Tailwind v4 via `@tailwindcss/vite` does not need `autoprefixer`.)

### 1.2 Lazy-load screens — `src/App.tsx`
Keep `HomeScreen` static (first screen). Replace the other screen imports.

**Remove** these lines:
```tsx
import { BrowseScreen } from './components/screens/BrowseScreen';
import { BookDetailScreen } from './components/screens/BookDetailScreen';
import { UploadScreen } from './components/screens/UploadScreen';
import { LibraryScreen } from './components/screens/LibraryScreen';
import { DemandScreen } from './components/screens/DemandScreen';
import { ProfileScreen } from './components/screens/ProfileScreen';
import { AdminScreen } from './components/screens/AdminScreen';
```

**Add** (and change the first React import to include `Suspense, lazy, useCallback`):
```tsx
import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';

const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(() => f().then((m) => ({ default: m[k] })));

const BrowseScreen     = lz(() => import('./components/screens/BrowseScreen'), 'BrowseScreen');
const BookDetailScreen = lz(() => import('./components/screens/BookDetailScreen'), 'BookDetailScreen');
const UploadScreen     = lz(() => import('./components/screens/UploadScreen'), 'UploadScreen');
const LibraryScreen    = lz(() => import('./components/screens/LibraryScreen'), 'LibraryScreen');
const DemandScreen     = lz(() => import('./components/screens/DemandScreen'), 'DemandScreen');
const ProfileScreen    = lz(() => import('./components/screens/ProfileScreen'), 'ProfileScreen');
const AdminScreen      = lz(() => import('./components/screens/AdminScreen'), 'AdminScreen');
```

Wrap the content inside `<main>` with Suspense (same `main` element, same classes):
```tsx
<main className="flex-1 w-full" id="main-content">
  <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
    {selectedBook ? ( /* …unchanged… */ ) : ( /* …unchanged… */ )}
  </Suspense>
</main>
```

Warm the two most likely next screens when the browser is idle (add inside `MainApp`, after the first `useEffect`):
```tsx
useEffect(() => {
  const warm = () => {
    import('./components/screens/BrowseScreen');
    import('./components/screens/BookDetailScreen');
  };
  const id = 'requestIdleCallback' in window
    ? (window as any).requestIdleCallback(warm, { timeout: 4000 })
    : setTimeout(warm, 2500);
  return () => ('cancelIdleCallback' in window ? (window as any).cancelIdleCallback(id) : clearTimeout(id));
}, []);
```

### 1.3 Stable handler — `src/App.tsx`
`handleSelectBook` only uses setters, so memoize it (needed for Phase 3.3):
```tsx
const handleSelectBook = useCallback((book: Book) => {
  setSelectedBook(book);
  document.title = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
  window.location.hash = `#/book/${book.id}`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}, []);
```

> Do **not** add `manualChunks` to `vite.config.ts` (Vite 8 uses Rolldown; it is unnecessary once screens are lazy).

---

## Phase 2 — Faster first paint (`index.html`)

### 2.1 Non-blocking, slimmer fonts
Replace the two `preconnect` lines + the fonts `<link>` with:
```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style"
  href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Literata:ital,wght@0,400;0,500;0,600;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap">
<link rel="stylesheet" media="print" onload="this.media='all'"
  href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Literata:ital,wght@0,400;0,500;0,600;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap">
<noscript>
  <link rel="stylesheet"
    href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Literata:ital,wght@0,400;0,500;0,600;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap">
</noscript>
```
What changed: dropped Literata's `opsz` axis and `Noto Sans Bengali` (Hind Siliguri already covers Bengali; the CSS stack still lists Noto as a system fallback). Weights/italic used by the app are kept, so the look is unchanged.

### 2.2 Remove the global Turnstile script
Delete this line from `index.html`:
```html
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
```
Then in `src/utils/turnstile.ts`, make sure `getTurnstileToken` loads it on demand — first line of the function body:
```ts
export async function getTurnstileToken(action: 'download' | 'read' = 'download'): Promise<string> {
  await ensureTurnstileLoaded();   // ← add if not already the first statement
  // …existing code…
}
```

---

## Phase 3 — Fewer requests, fewer re-renders

### 3.1 Tiny cache with in-flight de-duplication — new file `src/api/cache.ts`
```ts
const store = new Map<string, { t: number; v: unknown }>();
const inflight = new Map<string, Promise<unknown>>();

export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return Promise.resolve(hit.v as T);
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const p = fn()
    .then((v) => { store.set(key, { t: Date.now(), v }); return v; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const invalidate = (prefix = '') => {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
};
```

### 3.2 Use it — `src/api/supabase.ts`
Add `import { cached } from './cache';` then wrap the **bodies** of these existing functions (signatures unchanged, so no caller changes):

```ts
export function getCategories(): Promise<Category[]> {
  return cached('categories', 10 * 60_000, async () => {
    /* …existing body of getCategories, unchanged… */
  });
}

export function getTags(): Promise<Tag[]> {
  return cached('tags', 10 * 60_000, async () => {
    /* …existing body… */
  });
}

export function getSiteSettings(): Promise<SiteSettings> {
  return cached('site_settings', 5 * 60_000, async () => {
    /* …existing body… */
  });
}

export function getActiveAnnouncement(): Promise<Announcement | null> {
  return cached('announcement', 5 * 60_000, async () => {
    /* …existing body… */
  });
}
```
In `AdminScreen`, wherever site settings or announcements are saved, call `invalidate('site_settings')` / `invalidate('announcement')` right after the successful save.

**HomeScreen reuses the cache** — in `loadCategories` (`HomeScreen.tsx`) replace the direct query:
```ts
// BEFORE
const { data, error } = await supabase.from('category_tree').select('*').order('sort_order', { ascending: true });
if (error) throw error;
const allCategories = (data || []) as Category[];

// AFTER
const allCategories = await getCategories();   // import { getCategories } from '../../api/supabase'
```
(Keep everything after it — `topLevel`, `classParent`, `children` — unchanged.)

### 3.3 Stop refetch storms — `HomeScreen.tsx`
In the `useEffect` that calls `fetchAllData`, **remove the `focus` listener** (every tab switch re-ran 4 queries). Keep `ebookbd:books_changed`.
```tsx
useEffect(() => {
  fetchAllData();
  const handleRefetch = () => fetchAllData();
  window.addEventListener('ebookbd:books_changed', handleRefetch);
  return () => window.removeEventListener('ebookbd:books_changed', handleRefetch);
}, [fetchAllData]);
```
Because categories are now cached, the `[lang]` dependency no longer causes extra network calls.

### 3.4 Memoize context values
Wrap each provider's `value` so consumers re-render only when something really changed. Any function in the list that is a plain `function`/arrow declared in the component body must first be wrapped in `useCallback` (otherwise memoizing does nothing).

`src/context/I18nContext.tsx`:
```tsx
const value = useMemo(
  () => ({ lang, setLang, toggleLang, t, formatNumber, formatDate, formatFileSize }),
  [lang, setLang, toggleLang, t, formatNumber, formatDate, formatFileSize]
);
return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
```
`src/context/ThemeContext.tsx`:
```tsx
const value = useMemo(
  () => ({ themeMode, setThemeMode, isDark, toggleTheme, bengaliDigits, toggleBengaliDigits, palette, setPalette }),
  [themeMode, setThemeMode, isDark, toggleTheme, bengaliDigits, toggleBengaliDigits, palette, setPalette]
);
return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
```
`src/context/AuthContext.tsx`:
```tsx
const value = useMemo(
  () => ({
    user, supabaseUser, token, role, isAdminOrMod, isAdmin, isLoading,
    isAuthModalOpen, authModalMode, openAuthModal, closeAuthModal,
    signIn, signUp, signOut, updatePreferences, updateProfileDetails, refreshProfile,
  }),
  [user, supabaseUser, token, role, isAdminOrMod, isAdmin, isLoading,
   isAuthModalOpen, authModalMode, openAuthModal, closeAuthModal,
   signIn, signUp, signOut, updatePreferences, updateProfileDetails, refreshProfile]
);
return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
```
Add `useMemo` to each file's React import.

### 3.5 Memoize the card — `src/components/ui/BookCard.tsx`
Book grids re-render all cards on any parent state change. With `handleSelectBook` now stable (1.3):
```tsx
// BEFORE: export const BookCard = (props) => { … }
// AFTER:
const BookCardBase = (/* existing props/signature unchanged */) => { /* existing body */ };
export const BookCard = React.memo(BookCardBase);
```
(If it is currently `React.FC<…>`, keep the type on `BookCardBase`.)

---

## Phase 4 — Faster, lighter images

### 4.1 `BookCard.tsx` — the `<img>` (line ~43)
Add a `priority?: boolean` prop (default `false`). Pass `priority` only for the first 4 cards of the first visible grid on Home/Browse (`index < 4`).
```tsx
<img
  src={book.cover_url}
  alt={book.title}
  width={400}
  height={600}
  loading={priority ? 'eager' : 'lazy'}
  fetchPriority={priority ? 'high' : 'auto'}
  decoding="async"
  referrerPolicy="no-referrer"
  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-102"
  onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
/>
```
Width/height only reserve the 2:3 ratio (CSS `w-full h-full` still controls the real size) → no layout shift.

### 4.2 `BookDetailScreen.tsx` — main cover (line ~344) is the page's LCP image
```tsx
<img
  src={currentCoverUrl}
  alt={book.title}
  width={600}
  height={900}
  fetchPriority="high"
  decoding="async"
  className="w-full h-full object-cover"
  referrerPolicy="no-referrer"
/>
```

### 4.3 Small list images
In `LibraryScreen.tsx:277` and `ProfileScreen.tsx:737`, add `loading="lazy" decoding="async"` to the `<img>`.

### 4.4 Long-term browser caching for uploads
File names are unique (`Date.now()`), so cache them for a year. In **both** `UploadScreen.tsx` (cover upload, ~line 216) and `ProfileScreen.tsx` (avatar upload, ~line 265) change the options:
```ts
.upload(path, file, { upsert: true, cacheControl: '31536000', contentType: file.type })
```

---

## Phase 5 — Universal Image Editor (implements your `implementation_plan.md`, optimized)

Goal: replace `CoverEditorModal.tsx` (40KB, 3D preview, `toDataURL`) with one light `ImageEditorModal` for **covers (2:3 → 600×900 WebP)** and **avatars (1:1 → 384×384 WebP)**. The visual layout, ratios and Compare feature follow the plan exactly. Three efficiency rules make it fast:

1. **One draw function** renders both the on-screen preview and the final export (what you see = what you save, no duplicate logic).
2. **No base64.** Use `toBlob` + `URL.createObjectURL` (base64 `dataUrl` costs +33% memory and blocks the main thread). Result field is renamed `previewUrl`.
3. **`createImageBitmap`** decodes off the main thread and fixes EXIF rotation from phones.

### 5.1 New file `src/utils/image.ts`
```ts
export interface ImageEditorResult {
  file: File;
  blob: Blob;
  previewUrl: string;   // object URL — caller must URL.revokeObjectURL when replaced
  width: number;
  height: number;
}

export const decodeImage = (src: Blob) =>
  createImageBitmap(src, { imageOrientation: 'from-image' });

/** WebP first, JPEG fallback (old Safari). */
export async function canvasToResult(
  canvas: HTMLCanvasElement,
  baseName: string,
  quality: number
): Promise<ImageEditorResult> {
  const toBlob = (type: string) =>
    new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  if (!blob) throw new Error('Image export failed');

  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return {
    file: new File([blob], `${baseName}_${Date.now()}.${ext}`, { type: blob.type }),
    blob,
    previewUrl: URL.createObjectURL(blob),
    width: canvas.width,
    height: canvas.height,
  };
}

export interface View { zoom: number; panX: number; panY: number; rotation: 0 | 90 | 180 | 270 }

/** Single renderer for preview AND export. pan is normalized (fraction of output size). */
export function drawCrop(
  ctx: CanvasRenderingContext2D,
  img: ImageBitmap,
  outW: number,
  outH: number,
  v: View
) {
  const rot90 = v.rotation % 180 !== 0;
  const iw = rot90 ? img.height : img.width;
  const ih = rot90 ? img.width : img.height;
  const scale = Math.max(outW / iw, outH / ih) * v.zoom;           // always covers the frame
  const maxX = Math.max(0, (iw * scale - outW) / 2);
  const maxY = Math.max(0, (ih * scale - outH) / 2);
  const px = Math.min(maxX, Math.max(-maxX, v.panX * outW));
  const py = Math.min(maxY, Math.max(-maxY, v.panY * outH));

  ctx.clearRect(0, 0, outW, outH);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(outW / 2 + px, outH / 2 + py);
  ctx.rotate((v.rotation * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  ctx.restore();
}

export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

/** One-call centered crop — used as the guaranteed fallback & for any future upload point. */
export async function quickCrop(
  file: Blob, outW: number, outH: number, quality: number, baseName: string
) {
  const img = await decodeImage(file);
  const c = document.createElement('canvas');
  c.width = outW; c.height = outH;
  drawCrop(c.getContext('2d')!, img, outW, outH, { zoom: 1, panX: 0, panY: 0, rotation: 0 });
  img.close();
  return canvasToResult(c, baseName, quality);
}
```

### 5.2 New file `src/components/ui/ImageEditorModal.tsx`
**Props (contract):**
```ts
interface ImageEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (r: ImageEditorResult) => void;
  initialImageFile?: File | null;
  mode?: 'cover' | 'avatar' | 'general';   // cover → 2:3 · avatar → 1:1 + circle guide
}
```
**Constants**
```ts
const RATIOS = { '2:3': 2 / 3, '3:4': 3 / 4, '1:1': 1, free: 0 } as const;
const OUT = {                      // export size + quality per mode
  cover:   { w: 600, h: 900, q: 0.88, name: 'cover' },
  avatar:  { w: 384, h: 384, q: 0.85, name: 'avatar' },
  general: { w: 800, h: 800, q: 0.88, name: 'image' },
};
```
For `free` use the source's aspect, capped so the longest side ≤ 1200.

**State (nothing else):** `ratio`, `zoom` (1–3), `panX`, `panY`, `rotation`, `showCompare`, `busy`, `img: ImageBitmap | null`, `origUrl: string | null`.

**Load / cleanup**
```tsx
useEffect(() => {
  if (!isOpen || !initialImageFile) return;
  let alive = true, bmp: ImageBitmap | null = null;
  const url = URL.createObjectURL(initialImageFile);
  setOrigUrl(url);
  decodeImage(initialImageFile).then((b) => { if (alive) { bmp = b; setImg(b); } else b.close(); });
  return () => { alive = false; bmp?.close(); URL.revokeObjectURL(url); setImg(null); setOrigUrl(null); };
}, [isOpen, initialImageFile]);
```

**Preview canvas** — size = container width × ratio, DPR capped at 2; redraw in `requestAnimationFrame` whenever `zoom/panX/panY/rotation/ratio` change:
```tsx
useEffect(() => {
  const c = canvasRef.current; if (!c || !img) return;
  const id = requestAnimationFrame(() =>
    drawCrop(c.getContext('2d')!, img, c.width, c.height, { zoom, panX, panY, rotation }));
  return () => cancelAnimationFrame(id);
}, [img, zoom, panX, panY, rotation, ratio, size]);
```
Canvas element must have `style={{ touchAction: 'none' }}`.

**Gestures (drag + pinch, ~20 lines, no library)**
```tsx
const pts = useRef(new Map<number, { x: number; y: number }>());
const lastDist = useRef(0);

const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
  e.currentTarget.setPointerCapture(e.pointerId);
  pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
};
const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
  const prev = pts.current.get(e.pointerId); if (!prev) return;
  pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.current.size === 1) {
    const r = e.currentTarget.getBoundingClientRect();
    setPanX((p) => p + (e.clientX - prev.x) / r.width);
    setPanY((p) => p + (e.clientY - prev.y) / r.height);
  } else if (pts.current.size === 2) {
    const [a, b] = [...pts.current.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastDist.current) setZoom((z) => clamp((z * d) / lastDist.current, 1, 3));
    lastDist.current = d;
  }
};
const onPointerUp = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); lastDist.current = 0; };
// onWheel: setZoom(z => clamp(z - e.deltaY * 0.002, 1, 3))
```
Attach `onPointerDown / onPointerMove / onPointerUp / onPointerCancel / onWheel`.

**Compare (replaces 3D shelf):** when `showCompare` is true render `<img src={origUrl} className="w-full h-full object-contain" />` in place of the canvas (or half/half). No extra rendering work.

**Avatar guide:** an overlay `div` above the canvas, `pointer-events-none`, only when `mode === 'avatar'`:
```tsx
<div className="absolute inset-[6%] rounded-full pointer-events-none"
     style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,.5)', outline: '2px solid rgba(255,255,255,.85)' }} />
```
The exported file stays a full square (the circle is only a guide; the avatar `<img>` elements already use `rounded-full`).

**Apply**
```tsx
const handleApply = async () => {
  if (!img) return;
  setBusy(true);
  try {
    const cfg = OUT[mode];
    const [w, h] = ratio === 'free'
      ? fitFree(img, 1200)                 // longest side ≤ 1200, keeps source aspect
      : [cfg.w, Math.round(cfg.w / RATIOS[ratio])];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    drawCrop(c.getContext('2d')!, img, w, h, { zoom, panX, panY, rotation });
    onApply(await canvasToResult(c, cfg.name, cfg.q));
    onClose();
  } catch (e) {
    console.error(e);
    alert(lang === 'bn' ? 'ছবি প্রক্রিয়া করতে সমস্যা হয়েছে।' : 'Failed to process image.');
  } finally { setBusy(false); }
};
```
(When ratio is 2:3 export width is 600 → height 900; for avatar 1:1 → 384×384. For 3:4 → 600×800.)

**UI:** use the plan's layout and the existing `Modal`, `Button`, `IconButton` components and tokens (`var(--brand)`, `var(--surface)`, `var(--ink)`, `var(--line)`). All touch targets ≥ 44px. No subtitles or helper paragraphs. Initial ratio: `mode === 'avatar' ? '1:1' : '2:3'`; hide ratio buttons that don't apply (avatar shows only `1:1`).

### 5.3 Wire the cover flow — `UploadScreen.tsx`
```tsx
// import
- import { CoverEditorModal, type CroppedCoverResult } from '../ui/CoverEditorModal';
+ import { ImageEditorModal } from '../ui/ImageEditorModal';
+ import type { ImageEditorResult } from '../../utils/image';
```
- Change the `coverResult` state type from `CroppedCoverResult` to `ImageEditorResult`.
- Replace `coverResult.dataUrl` with `coverResult.previewUrl` (lines ~580 and ~966).
- Replace the JSX at the bottom of the file:
```tsx
<ImageEditorModal
  isOpen={isCoverEditorOpen}
  mode="cover"
  initialImageFile={coverFileForEditor}
  onClose={() => setIsCoverEditorOpen(false)}
  onApply={(r) => {
    if (coverResult?.previewUrl) URL.revokeObjectURL(coverResult.previewUrl);
    setCoverResult(r);
    setIsCoverEditorOpen(false);
  }}
/>
```
- If the user re-opens the editor on an already-edited cover and `coverFileForEditor` is null, pass `coverResult.file` instead (`initialImageFile={coverFileForEditor ?? coverResult?.file ?? null}`).

### 5.4 Wire the avatar flow — `ProfileScreen.tsx`
Avatars were uploaded raw (≤2MB). Now the editor shrinks them to ~25–40KB, so allow bigger *input* files and check the *output*.

```tsx
import { ImageEditorModal } from '../ui/ImageEditorModal';
const [avatarSource, setAvatarSource] = useState<File | null>(null);

const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
  const file = e.target.files?.[0];
  e.target.value = '';                                   // allow re-picking same file
  if (!file) return;

  if (file.size > 15 * 1024 * 1024) {                    // was 2 MB — input only
    setEditError(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.');
    return;
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    setEditError(lang === 'bn' ? 'শুধুমাত্র JPG, PNG বা WebP ছবি গ্রহণযোগ্য।' : 'Only JPG, PNG or WebP images are allowed.');
    return;
  }
  setEditError(null);
  setAvatarSource(file);                                 // opens editor
};
```
Render once near the other modals:
```tsx
<ImageEditorModal
  isOpen={!!avatarSource}
  mode="avatar"
  initialImageFile={avatarSource}
  onClose={() => setAvatarSource(null)}
  onApply={(r) => {
    if (avatarPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(avatarPreviewUrl);
    setAvatarFile(r.file);
    setAvatarPreviewUrl(r.previewUrl);
    setAvatarSource(null);
  }}
/>
```
`handleSaveProfile` stays as is (it already uploads `avatarFile`, now a ~30KB WebP) — only add `cacheControl` from Phase 4.4.

### 5.5 Delete the old editor
After both flows compile:
```bash
grep -rn "CoverEditorModal" src     # must return nothing
git rm src/components/ui/CoverEditorModal.tsx
```

---

## Phase 6 — Server (`server.ts`)

### 6.1 Close the open relay on `/api/proxy-upload`
Right now any visitor can make your server PUT up to 1GB to **any** URL. Add before the `try` in the handler:
```ts
import net from 'net';

function isSafeTarget(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (net.isIP(h)) return false;                       // no raw IPs (blocks 127.*, 10.*, 169.254.* …)
    return true;
  } catch { return false; }
}

// inside the handler, after reading targetUrl:
if (!targetUrl || !isSafeTarget(targetUrl)) {
  return res.status(400).json({ error: 'Invalid upload target' });
}
```
Also lower `limit: '1024mb'` to the real maximum chunk size your Worker issues (the upload plan's `chunk` value) — e.g. `'128mb'` — so one request cannot hold 1GB in memory.

### 6.2 Compression + correct caching (production branch)
```bash
npm i compression && npm i -D @types/compression
```
```ts
import compression from 'compression';

// near the top of startServer(), before routes:
app.use(compression({
  filter: (req, res) => !req.path.startsWith('/api/') && compression.filter(req, res), // never touch PDF/range streams
}));

// replace the isProd static block:
const distPath = path.resolve(__dirname, 'dist');
app.use(express.static(distPath, {
  index: false,
  setHeaders: (res, p) => {
    res.setHeader(
      'Cache-Control',
      p.includes(`${path.sep}assets${path.sep}`)
        ? 'public, max-age=31536000, immutable'   // hashed filenames
        : 'public, max-age=3600'
    );
  },
}));
app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');      // index.html must always revalidate
  res.sendFile(path.resolve(distPath, 'index.html'));
});
```

### 6.3 Stop streaming when the reader leaves — `/api/file/:bookId`
Add an abort so the Worker request is cancelled if the user closes the tab or seeks:
```ts
const ac = new AbortController();
req.on('close', () => ac.abort());

const workerRes = await fetch(targetUrl, { method: 'GET', headers: fetchHeaders, signal: ac.signal });
```
and in the `catch` ignore aborts: `if (err.name === 'AbortError') return;`.

---

## Phase 7 — Finish

1. `npm run lint` (TypeScript) must pass with zero errors.
2. `npm run build` must succeed. In the build output, confirm: the main entry chunk is **much smaller** than before and `AdminScreen`, `ProfileScreen`, `UploadScreen`, `BookDetailScreen` appear as **separate chunks**.
3. `grep -rn "motion\|@google/genai\|CoverEditorModal" src package.json` returns nothing.

## Expected result

| Area | Before | After |
|---|---|---|
| Home first-load JS | All screens + 40KB editor | Home + shell only; others on demand |
| Supabase calls on Home | 4 queries on load **and** every tab focus | 2–3 on load, categories cached 10 min |
| Context re-renders | Whole tree on any context change | Only real consumers of changed values |
| Cover upload | WebP 600×900, base64 preview, 3D preview | Same output, blob preview, no 3D |
| Avatar upload | Raw file up to 2MB | ~25–40KB WebP, 384×384 |
| Images | No caching header, no priority hints | 1-year cache, LCP cover prioritized |
| Server | Open relay, uncompressed, no asset caching | Restricted, gzip/br, immutable assets |
