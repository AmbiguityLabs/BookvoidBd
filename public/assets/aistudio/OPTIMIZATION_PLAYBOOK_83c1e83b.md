# e-bookBd — Strategic Optimization Playbook (v2)

> **এই ফাইলটা implementing assistant-এর জন্য নির্দেশনা।** প্রতিটি আইটেম `BookvoidBd-main` কোড পড়ে পাওয়া। ক্রমানুসারে করবে, কিছু বাদ দেবে না, নিজের থেকে কিছু যোগ করবে না।
> আগের `OPTIMIZATION_GUIDE` (Phase 1–6) এর অনেকটা কোডে ইতিমধ্যে প্রয়োগ করা আছে (§2)। এই v2 শুধু **বাকি আসল সমস্যাগুলো** ধরে।

---

## 0. লোহার নিয়ম (এগুলো ভাঙা যাবে না)

1. **UI, টেক্সট, রুট, ডিজাইন অপরিবর্তিত।** যেখানে আচরণ ইচ্ছাকৃতভাবে বদলায় সেখানে ⚠️ দেওয়া আছে। ⚠️ ছাড়া কিছু বদলালে সেটা বাগ।
2. **ক্রম মানবে:** Phase 0 → 1 → 2 → 3 → 4 → 5 → 6। প্রতিটি আইটেম **আলাদা commit**। প্রতিটি ফেজের শেষে **Gate** পাস না হলে পরের ফেজে যাবে না।
3. **নতুন লাইব্রেরি যোগ করবে না** (react-query, zustand ইত্যাদি নয়)। `src/api/cache.ts` যথেষ্ট।
4. **না মেপে কিছু "অপটিমাইজ" করবে না।** Phase 0-র baseline আগে, প্রতিটি ফেজের পরে আবার।
5. **`VERIFY` ট্যাগ মানে:** আগে নিজে যাচাই করো (Network ট্যাব, কোড grep, বা Supabase/Cloudflare ড্যাশবোর্ড)। যাচাই করতে না পারলে সেই আইটেম **skip করে রিপোর্টে লেখো**। অনুমানে করবে না।
6. **Worker ও DB পরিবর্তন:** আগে ডিপ্লয়ড সোর্সের কপি/ব্যাকআপ নাও (§S6, Phase 5)। production-এ সরাসরি পরীক্ষা নয়।
7. প্রতিটি আইটেমের পর `npm run lint` (`tsc --noEmit`) ও `npm run build` পাস করতে হবে।
8. প্রতিটি আইটেম শেষে রিপোর্ট: **ID · ফাইল · কী বদলেছে · before/after সংখ্যা**।

---

## 1. অডিটের পরিধি ও সীমা (সৎভাবে)

**পড়েছি:** `server.ts`, `worker.js`, `src/api/*`, `App.tsx`, তিনটি Context, `HomeScreen`, `BrowseScreen`, `BookDetailScreen`, `LibraryScreen` ও `ProfileScreen`-এর ডেটা-লোডিং অংশ, `UploadScreen`-এর আপলোড ফ্লো, `AdminScreen`-এর কোয়েরি, `BookCard`, `utils/*`, এবং `e-bookBd-MASTER` ডকের SQL স্কিমা (ইনডেক্স, RLS, `search_books`)।

**করিনি:** `npm install`, `npm run build`, Lighthouse, ব্রাউজারে রান। এই সেশনে নেটওয়ার্ক বন্ধ ছিল। তাই **কোনো bundle-size বা মিলিসেকেন্ড সংখ্যা দাবি করছি না**। সংখ্যা Phase 0 থেকে আসবে।
`ProfileScreen`, `AdminScreen`, `UploadScreen`-এর UI/JSX অংশ পুরোটা পড়িনি।

---

## 2. ইতিমধ্যে সম্পন্ন (কোডে যাচাই করা — আবার করবে না)

| আইটেম | প্রমাণ |
|---|---|
| ৭টি স্ক্রিন lazy-load, Home static | `App.tsx` (`lz`, `Suspense`, idle warm-up) |
| অব্যবহৃত dep (`motion`, `@google/genai`, `autoprefixer`) সরানো | `package.json` |
| `cached()` + in-flight dedupe; categories/tags/announcement/site_settings ক্যাশড | `api/cache.ts`, `api/supabase.ts` |
| Home-এর `focus` refetch সরানো | কোনো `focus` listener নেই |
| তিন Context-এর `value` memoized | `useMemo` আছে |
| `BookCard` memo + `priority`/`fetchPriority`/`decoding` | `ui/BookCard.tsx` |
| `handleSelectBook` stable | `App.tsx` |
| Turnstile on-demand লোড | `utils/turnstile.ts`, `index.html`-এ গ্লোবাল স্ক্রিপ্ট নেই |
| ফন্ট non-blocking লোড | `index.html` |
| SHA-256 Web Worker-এ, স্ট্রিমিং | `utils/hash.worker.ts` |
| ইমেজ এডিটর: `createImageBitmap` + `toBlob` | `utils/image.ts` |
| আপলোডে `cacheControl: 31536000` | `UploadScreen`, `BookDetailScreen` |
| `compression`, hashed asset-এ `immutable`, `index.html` no-cache | `server.ts` |
| PDF স্ট্রিমে client disconnect-এ abort | `server.ts` `/api/file` |
| DB ইনডেক্স ও `(select auth.uid())` RLS প্যাটার্ন | MASTER doc SQL — ডিজাইন ভালো, DB-তে বড় পরিবর্তন লাগবে না |

> **`manualChunks` যোগ করবে না** (Vite 8 + lazy screens-এ অপ্রয়োজনীয়)।

---

## 3. ফাইন্ডিংস (গুরুত্ব অনুযায়ী)

| ID | সমস্যা | কোথায় | প্রভাব |
|---|---|---|---|
| **S1** | প্রতি টোকেন-রিফ্রেশ/ট্যাব-রিফোকাসে নতুন `user` অবজেক্ট → সব স্ক্রিন refetch; startup-এ প্রোফাইল দুবার লোড | `AuthContext.tsx` | বড় (রিফেচ ঝড়) |
| **S2** | `syncHash` effect-এর deps-এ `selectedBook`, `user` → প্রতি পরিবর্তনে listener রি-রেজিস্টার; বই খুললে সম্ভাব্য বাড়তি `getBookById` | `App.tsx` | মাঝারি |
| **S3** | Browse debounce মাউন্টের 300ms পরে `setCurrentPage(1)` করে → URL-এর `?page=N` নষ্ট + বাড়তি fetch | `BrowseScreen.tsx` | বাগ |
| **S4** | `searchBooks` ফেইল করলে `[]` ফেরত দেয় (error UI কখনো দেখা যায় না); fallback `.or()` ফিল্টারে ইউজার ইনপুট escape নেই (`,` `(` `)` ভাঙে) | `supabase.ts` | বাগ + ক্যাশ-বিষ |
| **S5** | (a) প্রোডাকশনেও `vite` টপ-লেভেল import (b) rate-limiter-এর Map কখনো পরিষ্কার হয় না, `x-forwarded-for` স্পুফযোগ্য, আপলোডের প্রতিটি পার্ট গণনায় আসে (c) `/api/proxy-upload` যেকোনো পাবলিক HTTPS হোস্টে রিলে করে (d) ৪×চাঙ্ক RAM-এ বাফার, কনকারেন্সি সীমা নেই | `server.ts` | স্টেবিলিটি |
| **S6** | **রিপোর `worker.js`-এ `/download/ticket` নেই, কিন্তু ক্লায়েন্ট সেটা কল করে।** মানে রিপোর Worker ≠ ডিপ্লয়ড Worker | `worker.js` vs `api/worker.ts` | **ঝুঁকিপূর্ণ** |
| **S7** | ব্যাকআপ এক্সপোর্ট নীরবে ১০০০ বইয়ে কেটে যায় | `adminExportCatalogBackup` | ডেটা-লস ঝুঁকি |
| **S8** | `getTopRequests` fallback `user_id` সিলেক্ট করে; আসল কলাম `requester_id` | `supabase.ts` | ঘুমন্ত বাগ |
| **N1** | `cached()`-এর আকার সীমাহীন; বই বদলালে search/home ক্যাশ invalidate হয় না | `cache.ts` | — |
| **N2** | Home: `lang` ও `user` deps-এ থাকায় ভাষা বদলালে/লগইনে ৪টি কোয়েরি আবার; Home ট্যাবে ক্লিক করলে ক্যাশ নষ্ট | `HomeScreen.tsx`, `App.tsx` | মাঝারি |
| **N3** | Browse: `lang` dep-এ; বই খুলে Back করলে ফিল্টার/পেজ/স্ক্রল হারায়, পুরো রিলোড | `BrowseScreen.tsx` | বড় UX |
| **N4** | বই খুললে ৫টি আলাদা রিকোয়েস্ট, কোনোটাই ক্যাশড নয় | `BookDetailScreen.tsx` | মাঝারি |
| **N5** | Like/Bookmark: ২–৩টি সিরিয়াল রাউন্ড-ট্রিপ, ফল আসা পর্যন্ত UI অপেক্ষা করে | `supabase.ts` | মাঝারি UX |
| **N6** | Profile `[user, lang]` dep → ~৮ কোয়েরি রিফেচ; "continue reading" শুধু **গণনার** জন্য পুরো রো+জয়েন আনে; Library `[user]` dep | `ProfileScreen.tsx`, `LibraryScreen.tsx` | মাঝারি |
| **N7** | `category_tree` ভিউ `anon`-এর জন্য revoke করা (MASTER doc) → লগইন ছাড়া ভিজিটরের ক্যাটাগরি লোডে ২টি রিকোয়েস্ট হতে পারে | `getCategories` | **VERIFY** |
| **N8** | সীমাহীন লিস্ট: reviews, reports, pending books | `supabase.ts` | ভবিষ্যৎ স্কেল |
| **B1–B5** | AuthModal/মডাল স্ট্যাটিক import, Supabase-এ preconnect নেই, ফন্ট থার্ড-পার্টি, স্ট্যাটিক ফাইল Node থেকে | §Phase 3 | মাঝারি |
| **W1–W3** | Worker: আপলোড init-এ ৪–৫টি সিরিয়াল Supabase কল; প্রতি রিকোয়েস্টে `/auth/v1/user`; প্রতিটি PDF Range রিকোয়েস্টে Supabase লুকআপ | `worker.js` | মাঝারি |
| **D2** | `search_books`-এর `ORDER BY CASE…` ইনডেক্স ব্যবহার করতে পারে না | SQL | **স্কেলে** বড় |
| **H1–H4** | Toast timer লিক ও ওভারল্যাপ বাগ; `BookCard`-এ প্রতি রেন্ডারে অ্যারে তৈরি; প্রোডে `console.log`; Node ভার্সন লক নেই | বিভিন্ন | ছোট |

---

## Phase 0 — Baseline (কোড বদলের আগে)

```bash
npm ci
npm run lint
npm run build
ls -lh dist/assets | sort -k5 -h          # সব JS/CSS চাঙ্কের সাইজ
gzip -c dist/assets/index-*.js | wc -c    # মূল এন্ট্রি gzip সাইজ
npx vite-bundle-visualizer                # একবারের জন্য, dep হিসেবে যোগ করবে না
npm start & npx lighthouse http://localhost:3000 --preset=perf --form-factor=mobile --output=json --output-path=./lh-before.json
```

**Network ট্যাব বেজলাইন** (ফিল্টার: `supabase.co`, Disable cache, Fast 4G):

| # | পরিস্থিতি | রেকর্ড করবে |
|---|---|---|
| a | Home cold load, লগইন ছাড়া | মোট রিকোয়েস্ট সংখ্যা, `profiles` কল সংখ্যা |
| b | Home cold load, লগইন করা | রিকোয়েস্ট সংখ্যা, `profiles` কল সংখ্যা |
| c | একটি বই খোলা | রিকোয়েস্ট সংখ্যা (`books?id=eq…` কতবার) |
| d | বই থেকে Back to Browse | রিকোয়েস্ট সংখ্যা, ফিল্টার টিকল কিনা |
| e | অন্য ট্যাবে গিয়ে ফিরে আসা ×৩ | রিকোয়েস্ট সংখ্যা |
| f | Browse-এ `?page=3` ডিপ-লিংক খোলা | কোন পেজ দেখাচ্ছে |

**সব সংখ্যা `BASELINE.md`-তে লিখবে।** Lighthouse-এর LCP, TBT, JS transferred ও রাখবে।

---

## Phase 1 — স্টেবিলিটি ফিক্স (বাগ ও রিফেচ ঝড়)

### S1 — Auth: একবার প্রোফাইল লোড, রিফ্রেশে কিছুই রিফেচ নয়
**ফাইল:** `src/context/AuthContext.tsx`

**১. `loadProfile` কে in-flight dedupe করো** (`initSession` + listener + `signIn` একসাথে কল করলেও একটাই রিকোয়েস্ট):
```tsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';

const inflightRef = useRef<Map<string, Promise<void>>>(new Map());
const currentUidRef = useRef<string | null>(null);

const loadProfile = useCallback((userId: string, email?: string, userMetadata?: any): Promise<void> => {
  const hit = inflightRef.current.get(userId);
  if (hit) return hit;
  const p = (async () => {
    /* …আগের loadProfile-এর পুরো বডি অপরিবর্তিত… */
  })().finally(() => inflightRef.current.delete(userId));
  inflightRef.current.set(userId, p);
  return p;
}, []);
```

**২. `onAuthStateChange` listener বদলাও** — একই ইউজারের ইভেন্টে (টোকেন রিফ্রেশ, ট্যাব ফোকাস) শুধু টোকেন আপডেট হবে:
```tsx
const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
  if (!mounted) return;

  if (!session?.user) {
    currentUidRef.current = null;
    setSupabaseUser(null); setUser(null); setToken(null); setIsLoading(false);
    return;
  }

  setToken(session.access_token);                       // সস্তা: শুধু টোকেন
  if (currentUidRef.current === session.user.id) {      // একই ইউজার → আর কিছু নয়
    setIsLoading(false);
    return;
  }
  currentUidRef.current = session.user.id;
  setSupabaseUser(session.user);

  // supabase-js callback-এর ভেতরে await করা নিষেধ (ডেডলক ঝুঁকি) → পরে চালাও
  setTimeout(async () => {
    if (!mounted) return;
    await loadProfile(session.user.id, session.user.email, session.user.user_metadata);
    if (mounted) setIsLoading(false);
  }, 0);
});
```
`initSession` এ session পেলে `currentUidRef.current = session.user.id;` সেট করবে, বাকি অপরিবর্তিত। `signIn`-এও `data.user` পেলে একই ref সেট করবে।

**৩. স্ক্রিনের dependency `user` থেকে `user?.id`-তে নামাও** (এই ফিক্সের ফল পুরোটা পেতে):
- `HomeScreen.fetchUnreadCount`: `[user]` → `const uid = user?.id;` ব্যবহার করে `[uid]`
- `LibraryScreen.loadLibraryData`: `[user]` → `[user?.id]`
- `ProfileScreen.fetchProfileData`: `[user, lang]` → `[user?.id]` (`lang` শুধু এরর টেক্সটে; `langRef` ব্যবহার করো)

**যাচাই:** Baseline (e) এ রিকোয়েস্ট ০; (b) এ `profiles` কল ঠিক ১টি।

---

### S2 — `App.tsx`: hash listener একবার রেজিস্টার, বাড়তি fetch নয়
**সমস্যা:** effect-এর deps `[user, isAdminOrMod, authLoading, openAuthModal, selectedBook]`। প্রতিটির পরিবর্তনে listener খুলে-লাগে, `syncHash()` ও `getActiveAnnouncement()` আবার চলে। বই ক্লিক → `setSelectedBook` → hash বদল → পুরনো closure-এ `selectedBook` null হলে অতিরিক্ত `getBookById`।

**সমাধান:** ref দিয়ে সর্বশেষ মান পড়ো, effect একবারই রেজিস্টার হবে।
```tsx
const selectedBookRef = useRef<Book | null>(null);
selectedBookRef.current = selectedBook;
const authRef = useRef({ user, isAdminOrMod, authLoading });
authRef.current = { user, isAdminOrMod, authLoading };
```
- `syncHash`-এর ভেতরে `selectedBook` → `selectedBookRef.current`; `user`/`isAdminOrMod`/`authLoading` → `authRef.current.*`
- মূল effect-এর deps → `[openAuthModal]`
- `getActiveAnnouncement().then(setAnnouncement)` আলাদা `useEffect(…, [])`-এ সরাও
- অ্যাডমিন গার্ড আলাদা effect-এ (auth লোড শেষে চালানোর জন্য):
```tsx
useEffect(() => {
  if (currentTab !== 'admin' || authLoading) return;
  if (!user) openAuthModal('signin');
  if (!user || !isAdminOrMod) {
    setCurrentTab('home');
    window.location.hash = '#/';
  }
}, [currentTab, authLoading, user?.id, isAdminOrMod, openAuthModal]);
```
- `useRef` import যোগ করো।

**যাচাই:** (c) এ `books?id=eq.…` ঠিক ০ বার (কার্ড থেকে খুললে ডেটা আছে) এবং ডিপ-লিংক `#/book/<id>` এ ঠিক ১ বার। `#/admin` ডিপ-লিংক: নন-অ্যাডমিন হোমে ফিরে যায়, লগআউট থাকলে সাইন-ইন মডাল খোলে।

---

### S3 — Browse: মাউন্টে পেজ রিসেট বন্ধ
**ফাইল:** `BrowseScreen.tsx`
```tsx
const lastQ = useRef('');
useEffect(() => {
  const timer = setTimeout(() => {
    setDebouncedQuery(query);
    if (query !== lastQ.current) {          // শুধু আসল পরিবর্তনে পেজ ১
      lastQ.current = query;
      setCurrentPage(1);
      if (query.trim()) setSortBy('relevance');
    }
  }, 300);
  return () => clearTimeout(timer);
}, [query]);
```
fetch effect-এর deps থেকে `lang` সরাও (ফলাফল ভাষা-নিরপেক্ষ)।

**যাচাই:** (f) এ `?page=3` খুললে ৩ নম্বর পেজই থাকে, রিকোয়েস্ট ১টি।

---

### S4 — `searchBooks`: ফিল্টার escape + ব্যর্থতা লুকানো বন্ধ
**ফাইল:** `src/api/supabase.ts`
1. fallback `.or()`-এ ইনপুট স্যানিটাইজ করো এবং **`description` ilike বাদ দাও** (RPC-তে নেই, ব্যয়বহুল):
```ts
const safe = q.trim().replace(/[%,()\\*]/g, ' ').trim();
if (safe) query = query.or(`title.ilike.%${safe}%,author.ilike.%${safe}%`);
```
2. ফাংশনের নাম `searchBooksUncached` করো। শেষের `catch` এ `return []` এর বদলে `throw err`। তারপর:
```ts
export function searchBooks(options: SearchOptions = {}): Promise<Book[]> {
  return cached('search:' + JSON.stringify(options), 60_000, () => searchBooksUncached(options));
}
```
⚠️ **আচরণ বদল (ইচ্ছাকৃত):** নেটওয়ার্ক/ডিবি এরর হলে Browse এখন বিদ্যমান `ErrorState` দেখাবে, ফাঁকা লিস্ট নয়। `cached()` rejection ক্যাশ করে না, তাই ব্যর্থ ফল আটকে থাকবে না।

---

### S5 — `server.ts` কঠিনীকরণ
**(a) প্রোডে `vite` লোড বন্ধ।** টপের `import { createServer as createViteServer } from 'vite';` মুছে দাও:
```ts
if (!isProd) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
} else { /* অপরিবর্তিত */ }
```

**(b) Rate limiter।**
```ts
app.set('trust proxy', 1);   // VERIFY: আপনার সামনে আসলে কয়টি প্রক্সি (Cloud Run=1; Cloudflare+Cloud Run=2). ভুল হলে সবাই এক IP বা স্পুফ।

const hits = new Map<string, { count: number; resetAt: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (now > v.resetAt) hits.delete(k);
}, 60_000).unref();

app.use('/api/', (req, res, next) => {
  if (req.path === '/proxy-upload') return next();     // আলাদা লিমিটার নিচে
  const ip = req.ip || 'unknown';
  /* …আগের লজিক, শুধু ip এখান থেকে আসবে… */
});
```

**(c) আপলোড প্রক্সি: কনকারেন্সি সীমা + হোস্ট allowlist।**
```ts
let activeUploads = 0;
const MAX_ACTIVE_UPLOADS = Number(process.env.MAX_ACTIVE_UPLOADS) || 6;
// নিয়ম: MAX_ACTIVE_UPLOADS × (HF chunk size) × 2 < কনটেইনার RAM-এর ~60%

const ALLOWED_HOSTS = (process.env.PROXY_ALLOWED_HOSTS || 'huggingface.co,hf.co,amazonaws.com,cloudfront.net')
  .split(',').map((s) => s.trim());
const ENFORCE_ALLOWLIST = process.env.PROXY_ENFORCE === 'true';

function hostAllowed(h: string) {
  return ALLOWED_HOSTS.some((a) => h === a || h.endsWith('.' + a));
}

app.put('/api/proxy-upload',
  (req, res, next) => {
    const sfs = req.headers['sec-fetch-site'];
    if (sfs && sfs !== 'same-origin') return res.status(403).json({ error: 'Forbidden' });
    if (activeUploads >= MAX_ACTIVE_UPLOADS) {
      res.setHeader('Retry-After', '3');
      return res.status(503).json({ error: 'busy' });
    }
    activeUploads++;
    let done = false;
    const release = () => { if (!done) { done = true; activeUploads--; } };
    res.on('finish', release); res.on('close', release);
    next();
  },
  express.raw({ limit: '128mb', type: () => true }),
  async (req, res) => { /* আগের হ্যান্ডলার */ }
);
```
`isSafeTarget`-এর ভেতরে `hostAllowed` চেক যোগ করো:
```ts
if (!hostAllowed(h)) {
  console.warn('[proxy-upload] host not in allowlist:', h);
  if (ENFORCE_ALLOWLIST) return false;
}
```
**রোলআউট (দুই ধাপ):** (১) `PROXY_ENFORCE` ছাড়া ডিপ্লয় → ৪৮ ঘণ্টা লগ দেখে আসল হোস্টগুলো `PROXY_ALLOWED_HOSTS`-এ ঢোকাও → (২) `PROXY_ENFORCE=true`। সরাসরি enforce করলে আপলোড ভাঙতে পারে।

**ক্লায়েন্ট (`src/api/worker.ts`):** `uploadPartWithRetry` এ `maxRetries` ৩ → ৫ করো, কারণ সার্ভার ব্যস্ত হলে 503 + `Retry-After` দেয়। `single` মোডেও একই retry দরকার কিনা **VERIFY** (HF বাস্তবে `single` প্ল্যান দেয় কিনা `[Upload Timing]` লগ দেখে)। `single` মোডে ফাইল ১২৮MB-র বেশি হলে প্রক্সি 413 দেবে।

**(d) মৃত কোড:** ক্লায়েন্ট কোথাও `/api/file/:bookId` ব্যবহার করে না (grep: শূন্য)। প্রথমে রুটের শুরুতে `console.warn('[deprecated] /api/file hit')` বসাও। **৭ দিন শূন্য হিট** থাকলে রুটটি মুছে দাও। তার আগে মুছবে না।

---

### S6 — ⚠️ `worker.js` ড্রিফট (এটা আগে সামলাও)
রিপোর `worker.js` (PDFGate v4.1)-এ `/download/ticket` রুট **নেই**, অথচ `api/worker.ts` `requestPdfTicket` দিয়ে সেটাই কল করে। অর্থাৎ **ডিপ্লয়ড Worker রিপোর চেয়ে নতুন।**

1. Cloudflare ড্যাশবোর্ড থেকে ডিপ্লয়ড Worker-এর বর্তমান সোর্স কপি করে রিপোর `worker.js`-এ বসাও এবং আলাদা commit করো: `chore: sync worker.js with deployed version`।
2. **রিপোর পুরনো `worker.js` কখনো সরাসরি ডিপ্লয় করবে না।** করলে ডাউনলোড ভেঙে যাবে।
3. §Phase 4 (W1–W3) শুধু এই সিঙ্ক-করা সোর্সের ওপর প্রয়োগ করবে। ফাংশনের নাম আলাদা হলে সমতুল্য ফাংশন খুঁজে নাও।

---

### S7 — ব্যাকআপ কেটে যাওয়া
`adminExportCatalogBackup` এ `.limit(1000)`। এটা আসল ব্যাকআপ নয়। পেজিনেট করো:
```ts
async function fetchAllRows<T>(table: string, cols: string, page = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase.from(table).select(cols).order('id').range(from, from + page - 1);
    if (error) throw error;
    out.push(...((data || []) as T[]));
    if (!data || data.length < page) break;
  }
  return out;
}
```
`books` (কলাম তালিকা আগেরটাই) ও `book_requests` এ ব্যবহার করো; `counts` সত্যিকারের দৈর্ঘ্য থেকে নাও।

### S8 — `getTopRequests` fallback কলাম
`select(...)`-এ `user_id` → `requester_id`, ম্যাপিং-এ `user_id: r.requester_id`। (RPC ঠিক থাকলে কখনো চলে না, তাই ঘুমন্ত বাগ।)

**🚦 Gate 1:** Baseline (b), (c), (e), (f) আগের চেয়ে ভালো বা সমান; `npm run build` পাস; আপলোড একটি আসল ফাইল দিয়ে end-to-end কাজ করে (cover সহ); লগইন/লগআউট/অ্যাডমিন ডিপ-লিংক ঠিক।

---

## Phase 2 — রিকোয়েস্ট কমানো (ক্যাশ ও ডুপ্লিকেট)

### N1 — `cache.ts` সীমাবদ্ধ + invalidation
```ts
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

// বই যোগ/অনুমোদন/কভার বদলালে লিস্ট-ক্যাশ বাতিল (এই ফাইল সবার আগে লোড হয়, তাই listener-ও আগে চলে)
if (typeof window !== 'undefined') {
  window.addEventListener('ebookbd:books_changed', () => {
    invalidate('search:'); invalidate('home:'); invalidate('book:'); invalidate('related:');
  });
}
```

### N2 — Home
**ফাইল:** `HomeScreen.tsx`, `App.tsx`
1. `loadTopRequests` ও `loadNewestBooks` এর RPC কল `cached` দিয়ে মোড়াও:
```ts
const data = await cached('home:requests', 60_000, async () => {
  const { data, error } = await supabase.rpc('top_requests', { p_limit: 3 });
  if (error) throw error;
  return (data || []) as BookRequest[];
});
```
(`'home:newest'` একইভাবে, `search_books` দিয়ে।)
2. দুটোর `useCallback` deps থেকে `lang` সরাও (শুধু এরর টেক্সটে লাগে → `langRef.current`)।
3. `fetchUnreadCount` আলাদা effect-এ (`[uid]`) রাখো, যাতে লগইন/লগআউটে বই ও চাহিদা আবার না আসে।
4. `App.tsx` `handleTabChange`-এ:
```tsx
if (tab === 'home' && currentTab === 'home') {   // শুধু Home-এ থেকে Home ট্যাপ = রিফ্রেশ
  window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
}
```
**কেন:** এখন অন্য ট্যাব থেকে Home-এ গেলেও ইভেন্ট ক্যাশ মুছে দেয়, তাই ক্যাশ কখনো কাজ করে না।
⚠️ **আচরণ:** Home ডেটা সর্বোচ্চ ৬০ সেকেন্ড পুরনো হতে পারে (আপলোড/অনুমোদনে `books_changed` ইভেন্টে সাথে সাথে বাতিল হয়)।

### N3 — Browse: Back-এ অবস্থা অক্ষুণ্ণ
`BrowseScreen` বই খুললে আনমাউন্ট হয়। ফলে ফিরলে ফিল্টার, পেজ, স্ক্রল সব যায়। `searchBooks` ক্যাশ (S4) ফলাফল তাৎক্ষণিক আনবে। অবস্থা ধরে রাখতে মডিউল-স্কোপ ভ্যারিয়েবল ব্যবহার করো:
```tsx
const saved = { q: '', cat: '', tag: '', sort: 'newest' as const, page: 1, scrollY: 0 };   // ফাইলের টপ-লেভেলে

// state ইনিশিয়ালাইজেশনে saved.* থেকে পড়ো (URL-এর ?page থাকলে সেটা অগ্রাধিকার পাবে);
// প্রতিটি পরিবর্তনে saved.* আপডেট করো;
// ক্লিনআপে: saved.scrollY = window.scrollY;  মাউন্টে ডেটা এলে window.scrollTo(0, saved.scrollY)
```
`initialCategory` প্রপ এলে (`handleNavigateToCategory`) `saved` রিসেট করবে। Home থেকে ক্যাটাগরি ক্লিকের আচরণ অপরিবর্তিত থাকতে হবে।
⚠️ **আচরণ (উন্নতি):** বই থেকে Back করলে আগের ফিল্টার/পেজ/স্ক্রলে ফেরে।

### N4 — Book Detail: ক্যাশড ফেচ
`getBookById`, `getRelatedBooks`, `getReviews`, `getPublicProfile` কে `cached` দিয়ে মোড়াও। **প্যাটার্ন (null/[] ক্যাশ হওয়া এড়াতে এরর ভেতরে throw করো):**
```ts
export async function getBookById(id: string): Promise<Book | null> {
  try {
    return await cached(`book:${id}`, 60_000, async () => {
      const { data, error } = await supabase.from('books').select('*').eq('id', id).single();
      if (error) throw error;
      return data as Book;
    });
  } catch (err) {
    console.warn('getBookById error:', err);
    return null;
  }
}
```
| ফাংশন | key | TTL | invalidate |
|---|---|---|---|
| `getBookById` | `book:<id>` | 60s | `books_changed` |
| `getRelatedBooks` | `related:<id>` | 120s | `books_changed` |
| `getReviews` | `reviews:<id>` | 30s | `addReview` সফল হলে `invalidate('reviews:'+bookId)` |
| `getPublicProfile` | `profile:<id>` | 300s | — (`PublicProfileModal`ও একই ফাংশন ব্যবহার করে, তাই ডুপ্লিকেট ফেচ যায়) |

`isBookmarked`/`isLiked` ইউজার-নির্ভর ও সস্তা — **ক্যাশ করবে না**।

### N5 — Like/Bookmark: একটি রাউন্ড-ট্রিপ + আশাবাদী UI
**নতুন ফাংশন যোগ করো** (পুরনো `toggleLike`/`toggleBookmark` মুছবে না):
```ts
export async function setBookmark(userId: string, bookId: string, on: boolean): Promise<void> {
  if (on) {
    const { error } = await supabase.from('bookmarks').insert({ user_id: userId, book_id: bookId });
    if (error && error.code !== '23505') throw error;     // 23505 = আগেই আছে → সফল ধরো
  } else {
    const { error } = await supabase.from('bookmarks').delete().eq('user_id', userId).eq('book_id', bookId);
    if (error) throw error;
  }
}
export async function setLike(userId: string, bookId: string, on: boolean): Promise<void> {
  /* book_likes-এ একই প্যাটার্ন */
}
```
`BookDetailScreen`-এর হ্যান্ডলারে: `next = !state` → **সাথে সাথে** state বদলাও → `await setX(...)` → ব্যর্থ হলে state রিভার্ট। Like কাউন্ট: `setLikeCount(c => c + (next ? 1 : -1))`। সার্ভারের ট্রিগার `like_count` ঠিক রাখে (MASTER doc: কাউন্টার ক্লায়েন্ট লেখে না), তাই পুনরায় SELECT লাগবে না।
**VERIFY:** `book_likes`-এ কাউন্ট-আপডেট ট্রিগার আছে (`grep -n "like_count" MASTER doc` → ৪৭৪ লাইনে রি-কাউন্ট ফাংশন)। না পেলে কাউন্ট রি-ফেচ রাখো।

### N6 — Profile / Library
1. `getContinueReading` শুধু গণনার জন্য ডাকা হচ্ছে। বদলে:
```ts
supabase.from('reading_progress').select('*', { count: 'exact', head: true }).eq('user_id', user.id)
```
এবং `setReadingCount(res.count ?? 0)`।
2. স্টাফ হলে `pendingCount` কোয়েরি `Promise.all`-এর ভেতরে নাও (এখন পরে সিরিয়ালি চলে)।
3. dep ফিক্স S1-এ করা হয়েছে।

### N7 — লগইন ছাড়া ক্যাটাগরি (VERIFY)
Network ট্যাবে লগআউট অবস্থায় Home খুলে দেখো `category_tree` 401/403 দেয় কিনা। দিলে `getCategories`-এ সেশন না থাকলে সরাসরি `categories` টেবিল থেকে আনো (`is_active = true`) এবং `category_tree` ধাপ এড়াও। না দিলে এই আইটেম skip।

### N8 — সীমাহীন লিস্টে সীমা ⚠️
`getReviews`: দুটি কোয়েরিতেই `.limit(50)`। `getReports`: `.limit(200)`। `getPendingBooks`: `.limit(100)`।
⚠️ **ট্রেড-অফ:** সীমার পরের আইটেম প্রসেস করার আগে দেখা যাবে না (প্রসেস করলে রিফেচে পরেরগুলো আসে)। সংখ্যা কম থাকলে এই আইটেম পিছিয়ে রাখা যায়। `adminGetAllUsers` **এখন ছোঁবে না** (সার্চ বক্স যোগ করা UI পরিবর্তন)। ইউজার ২০০০ ছাড়ালে আলাদা কাজ হিসেবে রিপোর্ট করবে।

**🚦 Gate 2:** Baseline (c) ≤ ৪ রিকোয়েস্ট (প্রোফাইল ক্যাশড); (d) এ ৬০ সেকেন্ডের মধ্যে ০ রিকোয়েস্ট ও ফিল্টার টিকে থাকে; Like/Bookmark ক্লিকে UI তাৎক্ষণিক বদলায়; বই আপলোড/অনুমোদনের পর Home ও Browse নতুন বই দেখায়।

---

## Phase 3 — ফার্স্ট লোড ও বান্ডল

### B3 — Supabase-এ preconnect (সবচেয়ে সস্তা জয়)
`index.html`-এর ফন্ট preconnect-এর পাশে (Home-এর প্রথম ডেটা কল Supabase-এ যায়, তাই DNS+TLS আগে সেরে রাখা):
```html
<link rel="preconnect" href="https://msuetondmaoivismldpy.supabase.co" crossorigin>
```
(`config.ts`-এর ডিফল্ট URL-এর সাথে মেলাও। Worker-এ preconnect দেবে না — শুধু আপলোড/ডাউনলোডে লাগে।)

### B1 — `AuthModal` lazy (VERIFY আগে)
`AuthModal.tsx:48` এ একটা `setInterval` আছে। **যদি এটা রিসেন্ড-কুলডাউন হয়** তবে মডাল আনমাউন্ট করলে টাইমার রিসেট হয়ে কুলডাউন এড়ানো যায় — তখন এই আইটেম **skip করো**। নির্দোষ হলে:
```tsx
// src/utils/lazy.ts — App.tsx-এর লোকাল lz এখানে সরাও, দুই জায়গা থেকে import করো
import { lazy } from 'react';
export const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(() => f().then((m) => ({ default: m[k] })));

// App.tsx
const AuthModal = lz(() => import('./components/auth/AuthModal'), 'AuthModal');
const { isAuthModalOpen /* + আগের গুলো */ } = useAuth();
{isAuthModalOpen && <Suspense fallback={null}><AuthModal /></Suspense>}
```

### B2 — ভারী মডাল খোলার সময় লোড
`ImageEditorModal` (সোর্স ২৩KB; Upload/Profile/BookDetail-এ ৪ জায়গায়), `ShareModal` (১৬KB), `PublicProfileModal` (১৮KB) — তিনটিই `BookDetailScreen`-এ স্ট্যাটিক import।
```tsx
const ShareModal = lz(() => import('../ui/ShareModal'), 'ShareModal');
...
{isShareOpen && (
  <Suspense fallback={null}>
    <ShareModal isOpen onClose={() => setIsShareOpen(false)} /* বাকি props অপরিবর্তিত */ />
  </Suspense>
)}
```
**VERIFY:** `ui/Modal.tsx`-এ ক্লোজ-অ্যানিমেশন আছে কিনা। থাকলে আনমাউন্টে অ্যানিমেশন কেটে যাবে — তখন শুধু `ImageEditorModal`-এ প্রয়োগ করো। `ImageEditorModal`-এর ক্ষেত্রে `initialImageFile` ফাইল-পিক করার সাথে সাথেই `isOpen=true` হয়, তাই লোড-ডিলে প্রায় অদৃশ্য।

### B4 — ফন্ট (শুধু মাপার পর)
এখন থার্ড-পার্টি ফন্ট non-blocking, তাই জরুরি নয়। যদি Baseline-এ মোবাইল 4G LCP > 2.5s এবং waterfall-এ `fonts.gstatic.com` দায়ী দেখা যায়, তবেই: Hind Siliguri (বাংলা) ও Plus Jakarta Sans-এর woff2 সাবসেট সেলফ-হোস্ট করে `/public/fonts`-এ রাখো, `<link rel="preload" as="font" crossorigin>` দাও। `font-display: swap` রাখো। অন্যথায় skip।

### B5 — স্ট্যাটিক ফাইল CDN থেকে (ঐচ্ছিক, অবকাঠামো)
Worker আগে থেকেই Cloudflare-এ। `dist/` Cloudflare Pages (বা সামনে CDN) থেকে দিলে Node সার্ভার শুধু `/api/proxy-upload` সামলাবে। ফলে Node-এর CPU/RAM ও ভিড় কমে। **এটা সিদ্ধান্তের বিষয় — মালিকের অনুমোদন ছাড়া করবে না।** এটা করলে `server.ts`-এর compression/static অংশ আর লাগবে না।

**🚦 Gate 3:** Lighthouse মোবাইলে `lh-before.json`-এর চেয়ে LCP/TBT খারাপ না; মূল এন্ট্রি JS gzip সাইজ আগের চেয়ে ছোট বা সমান; সব মডাল (Auth, Share, ProfileModal, ImageEditor) খুলে-বন্ধ করে কাজ করে।

---

## Phase 4 — Worker (শুধু S6-এ সিঙ্ক করা সোর্সে)

### W1 — `uploadInit`: সিরিয়াল কলগুলো সমান্তরালে
এখন `findBySha` → ক্যাটাগরি → ট্যাগ → প্রোফাইল → পেন্ডিং গণনা সবই একটার পর একটা (৪–৫ রাউন্ড-ট্রিপ)। আকৃতি-যাচাই (sync) আগে, ডিবি-কল একসাথে, তারপর **আগের একই ক্রমে** এরর ছোড়ো:
```js
let cidIn = null;
if (b.category_id !== undefined && b.category_id !== null) {
  if (!Number.isInteger(b.category_id) || b.category_id <= 0) throw new HttpError(400, "category_id ভুল");
  cidIn = b.category_id;
}
let tids = [];
if (b.tag_ids !== undefined && b.tag_ids !== null) {
  if (!Array.isArray(b.tag_ids) || b.tag_ids.length > 5 || !b.tag_ids.every((n) => Number.isInteger(n) && n > 0)) {
    throw new HttpError(400, "tag_ids ভুল (সর্বোচ্চ ৫টি)");
  }
  tids = [...new Set(b.tag_ids)];
}
const maxPending = parseInt(env.MAX_PENDING) || 10;
const named = uid !== "anon";

const [dup, catRows, tagRows, meRows, pendRows] = await Promise.all([
  findBySha(env, oid),
  cidIn !== null ? sbGet(env, `categories?id=eq.${cidIn}&is_active=eq.true&select=id,name&limit=1`) : [],
  tids.length ? sbGet(env, `tags?id=in.(${tids.join(",")})&select=id`) : [],
  named ? sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`) : [],
  named ? sbGet(env, `books?uploader_id=eq.${uid}&status=eq.pending&select=id&limit=${maxPending}`) : [],
]);

if (dup) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");
let cid = null, cname = null;
if (cidIn !== null) {
  const cat = catRows[0];
  if (!cat) throw new HttpError(400, "ক্যাটাগরি পাওয়া যায়নি");
  cid = cat.id; cname = cat.name;
}
if (tids.length && tagRows.length !== tids.length) throw new HttpError(400, "কোনো ট্যাগ পাওয়া যায়নি");
if (named) {
  const me = meRows[0];
  if (me && me.banned) throw new HttpError(403, "আপনার অ্যাকাউন্ট নিষিদ্ধ");
  if (!me || !["admin", "moderator"].includes(me.role)) {
    if (pendRows.length >= maxPending) throw new HttpError(429, `অনুমোদনের অপেক্ষায় ${maxPending}টি বই আছে; অনুমোদন হলে আবার আপলোড করুন`);
  }
}
// এরপর যেমন ছিল: const o = await lfsBatch(c, oid, size); …
```
`lfsBatch` (HF কল) **সব যাচাইয়ের পরেই** থাকবে — বাতিল আপলোডে HF-কে ডাকা যাবে না।

### W2 — `authUser`: ৬০ সেকেন্ডের isolate-লোকাল ক্যাশ
প্রতি রিকোয়েস্টে Supabase `/auth/v1/user` কল হয়।
```js
const AUTH_CACHE = new Map();   // isolate-লোকাল; হারালে ক্ষতি নেই

// authUser-এর ভেতরে, `const auth = …` এর পরে:
const hit = AUTH_CACHE.get(auth);
if (hit && hit.exp > Date.now()) return hit.uid;
// …আগের fetch + যাচাই…
AUTH_CACHE.set(auth, { uid: u.id, exp: Date.now() + 60_000 });
if (AUTH_CACHE.size > 500) AUTH_CACHE.delete(AUTH_CACHE.keys().next().value);
return u.id;
```
⚠️ **ট্রেড-অফ:** লগআউট/রিভোক হওয়া টোকেন ওই isolate-এ সর্বোচ্চ ৬০ সেকেন্ড কাজ করতে পারে। ব্যান চেক আলাদা (`profiles.banned`), তাই ব্যান-বাইপাস হয় না। মালিক না মানলে এই আইটেম skip।

### W3 — PDF স্ট্রিম: বই-রো লুকআপ ক্যাশ
PDF ভিউয়ার/ডাউনলোডার একটি ফাইলের জন্য একাধিক Range রিকোয়েস্ট পাঠায়; প্রতিটিতে Supabase লুকআপ হয়।
```js
const BOOK_CACHE = new Map();
async function getBookRow(env, bookId) {
  const hit = BOOK_CACHE.get(bookId);
  if (hit && hit.exp > Date.now()) return hit.row;
  const [row] = await sbGet(env, `books?id=eq.${bookId}&select=id,title,status,hf_repo,hf_path,file_url,size_bytes,uploader_id&limit=1`);
  if (row && row.status === "approved") {               // শুধু approved ক্যাশ
    BOOK_CACHE.set(bookId, { row, exp: Date.now() + 60_000 });
    if (BOOK_CACHE.size > 500) BOOK_CACHE.delete(BOOK_CACHE.keys().next().value);
  }
  return row;
}
```
TTL ইচ্ছে করেই ৬০s (৫ মিনিট নয়) — `removed` করা বই (টেকডাউন) যেন দ্রুত বন্ধ হয়। টিকিট যাচাইয়ের লজিক যেখানে আছে সেটা **অপরিবর্তিত** রাখো; ক্যাশ শুধু বই-রো লুকআপে।

**🚦 Gate 4:** আসল ফাইল আপলোড (single ও multi-part) সফল; ডুপ্লিকেট SHA → 409; ব্যান করা ইউজার → 403; ক্যাটাগরি ভুল → 400; PDF ডাউনলোড ও Range সিক কাজ করে; অ্যাডমিন approve/reject কাজ করে। **staging Worker-এ আগে, পরে production-এ।**

---

## Phase 5 — ডাটাবেস (যাচাই-প্রথম, পরিবর্তন শেষে)

স্কিমা ইতিমধ্যে ভালো (`books_status_created_idx`, পার্শিয়াল ইনডেক্স, trigram, `(select auth.uid())`)। তাই **ইনডেক্স যোগ করার আগে প্রমাণ চাই।**

**D1 — ডিপ্লয়ড DB স্কিমার সাথে ডকের মিল যাচাই** (SQL Editor):
```sql
select tablename, indexname from pg_indexes
where schemaname = 'public'
  and tablename in ('books','history','bookmarks','book_reviews','notifications','book_requests','reading_progress')
order by 1, 2;
```
ডকে থাকা ইনডেক্স না পেলে রিপোর্ট করো — নিজে বানাবে না।

**D2 — `search_books`-এর সর্ট (শুধু বই ~১০,০০০ ছাড়ালে)**
ফাংশনের `ORDER BY CASE … END` ইনডেক্স ব্যবহার করতে পারে না — ফিল্টারে মেলা সব রো সর্ট করে তারপর `LIMIT`। প্রথমে প্রমাণ করো:
```sql
explain (analyze, buffers) select * from public.search_books(null,null,'bn',null,'newest',20,0,null);
explain (analyze, buffers) select * from public.search_books('রবীন্দ্র',null,'bn',null,'relevance',20,0,null);
```
**`Sort` নোডে বড় সময়/`Rows Removed` দেখা গেলে** তবেই `p_sort` অনুযায়ী `IF/ELSIF` শাখায় ভাগ করে প্রতিটিতে একটি সরল `ORDER BY` দাও (সর্ট-কলাম অনুযায়ী ইনডেক্স আছে)। **staging-এ, আগে-পরে `EXPLAIN` সহ।** ফাংশনের সিগনেচার ও রিটার্ন টাইপ একটুও বদলাবে না (ক্লায়েন্ট ভাঙবে)।

**D3 — পেলোড:** `search_books` `setof books` ফেরত দেয় (`description`, `sha256`, `file_url`, `hf_*` সহ)। কার্ড লিস্টের জন্য অপ্রয়োজনীয়। **মাপো:** Browse-এর একটি `search_books` রেসপন্সের gzip সাইজ DevTools-এ দেখো। ২০ কার্ডে < ~২০KB হলে **কিছু করবে না**। বেশি হলে একটি হালকা RPC (`search_books_cards`) প্রস্তাব করে রিপোর্ট দাও; **বই খোলার সময় `getBookById` পূর্ণ রো আনে**, তাই ডিটেইল স্ক্রিন ভাঙবে না এমন নিশ্চয়তা দিয়ে।

**D4 — Supabase Advisors:** Dashboard → Advisors → Performance ও Security রিপোর্ট চালাও; ফলাফল রিপোর্টে সংযুক্ত করো। সুপারিশ নিজে প্রয়োগ করবে না, তালিকা দেবে।

---

## Phase 6 — হাইজিন

### H1 — Toast: একটি হুক, ওভারল্যাপ বাগ বন্ধ
`BookDetailScreen`-এ ১৫টি `setTimeout(() => setToastMessage(null), …)`। পুরনো টাইমার নতুন টোস্ট আগেই মুছে দেয়, আনমাউন্টের পরেও চলে।
```ts
// src/utils/useToast.ts
import { useCallback, useEffect, useRef, useState } from 'react';
export function useToast(defaultMs = 3000) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((m: string, ms = defaultMs) => {
    clearTimeout(timer.current);
    setMsg(m);
    timer.current = setTimeout(() => setMsg(null), ms);
  }, [defaultMs]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [msg, show] as const;
}
```
প্রতিটি `setToastMessage(x); setTimeout(…)` জোড়া → `showToast(x, ms)`। `LibraryScreen` ও `ProfileScreen`-এও (তাদের টোস্ট state আছে) একই।

### H2 — `BookCard`: প্রতি রেন্ডারে অ্যারে তৈরি
`bookCovers` অ্যারে কম্পোনেন্টের বাইরে (মডিউল স্কোপে) সরাও। লজিক অপরিবর্তিত।

### H3 — প্রোডে লগ
`api/worker.ts` ও `utils/crypto.ts`-এর `console.log('[Upload Timing]…')` কে `if (import.meta.env.DEV)` গার্ডে রাখো।

### H4 — Node ভার্সন
`package.json`-এ `"engines": { "node": ">=22.18" }` যোগ করো। `"start": "node server.ts"` টাইপ-স্ট্রিপিংয়ের ওপর নির্ভর করে, যা Node 22.18+ এ ডিফল্ট। হোস্টিংয়ে ভার্সন মিলিয়ে নাও (**VERIFY**)।

**🚦 Gate 5 (চূড়ান্ত):** নিচের §5-এর চেকলিস্ট।

---

## 4. যা করবে না (ইচ্ছাকৃত বাদ)

- `manualChunks`, service worker/PWA API-ক্যাশ, SSR/prerender মাইগ্রেশন — এখন নয়।
- react-query/SWR ইত্যাদি নতুন dep।
- `select('*')` → কলাম-তালিকা: **মাপার আগে নয়**। ডিটেইল স্ক্রিন `description` চায়, কার্ড থেকে খোলার সময় আংশিক রো গেলে ভেঙে যাবে।
- অব্যবহৃত এক্সপোর্ট মুছা (`getTrendingBooks`, `getFeaturedBooks`, `getRecentlyAddedBooks`, `saveReadingProgress`, `adminSetUserRole`, `reportBookEvent`): Vite এগুলো tree-shake করে, বান্ডলে খরচ শূন্য। শুধু রিপোর্টে তালিকা দাও।
- অ্যাডমিন ইউজার-লিস্টে পেজিনেশন/সার্চ (UI পরিবর্তন লাগে)।
- রিপোর `worker.js` সরাসরি ডিপ্লয় (S6)।
- ডেটাবেসে `EXPLAIN` প্রমাণ ছাড়া ইনডেক্স/ফাংশন পরিবর্তন।
- কোনো UI স্ট্রিং, রঙ, লেআউট বা রুট বদল।

> **নোট (SEO):** রাউটিং `#/book/<id>` হ্যাশ-ভিত্তিক, তাই বইয়ের পেজ সার্চ ইঞ্জিন/শেয়ার-প্রিভিউতে আলাদা মেটা পায় না। এটা পারফরম্যান্স নয়, **প্রোডাক্ট সিদ্ধান্ত** — পরে আলাদা প্রজেক্ট হিসেবে আলোচনা করবে, এখন ছোঁবে না।

---

## 5. চূড়ান্ত গ্রহণ-চেকলিস্ট (সবগুলো ✅ না হলে "শেষ" বলবে না)

**স্বয়ংক্রিয়**
- [ ] `npm run lint` ও `npm run build` পাস
- [ ] `BASELINE.md`-এর প্রতিটি সারির পাশে after-সংখ্যা

**রিকোয়েস্ট (Network, `supabase.co` ফিল্টার)**
- [ ] লগইন Home cold: `profiles` ঠিক ১ কল
- [ ] ট্যাব বদলে ফেরা ×৩: ০ ডেটা-কোয়েরি
- [ ] কার্ড থেকে বই খোলা: `books?id=eq…` ০ কল
- [ ] Back to Browse (৬০s-এর মধ্যে): ০ কল, ফিল্টার/পেজ টিকে আছে
- [ ] `#/browse?page=3` ডিপ-লিংক: পেজ ৩, ১ কল
- [ ] Like/Bookmark ক্লিক: UI তাৎক্ষণিক, ১ নেটওয়ার্ক কল

**ফাংশনাল (হাতে পরীক্ষা)**
- [ ] সাইন-ইন / সাইন-আউট / সাইন-আপ
- [ ] `#/admin` ডিপ-লিংক: ইউজার→হোম, লগআউট→মডাল, অ্যাডমিন→প্যানেল
- [ ] PDF আপলোড (ছোট ও বড়/মাল্টি-পার্ট), কভারসহ; ডুপ্লিকেট → ডুপ্লিকেট স্ক্রিন
- [ ] ডাউনলোড (Turnstile + টিকিট) কাজ করে
- [ ] নতুন বই অনুমোদনের পর Home/Browse-এ আসে
- [ ] সব মডাল খোলে/বন্ধ হয়
- [ ] ব্যাকআপ এক্সপোর্ট ১০০০-র বেশি বই ধরে (টেস্ট ডেটা থাকলে)

**সার্ভার**
- [ ] `/api/health` OK; প্রোড বুটে `vite` লোড হয় না (RSS মাপো, before/after)
- [ ] ১৫+ মিনিট আপলোড লোডে RSS স্থির, OOM নেই
- [ ] `PROXY_ENFORCE=true` করার পর আসল আপলোড চলে

## 6. রোলব্যাক

প্রতিটি আইটেম আলাদা commit বলে `git revert <commit>`। Worker পরিবর্তনের আগে ডিপ্লয়ড সংস্করণ Cloudflare-এ "Rollback" দিয়ে ফেরত আনা যায়। DB ফাংশন বদলালে আগের `create or replace` স্ক্রিপ্ট সংরক্ষণ করে রাখো।

## 7. রিপোর্ট ফরম্যাট (প্রতিটি ফেজ শেষে)

```
Phase N — সম্পন্ন
- S1: AuthContext.tsx — dedupe + uid guard. profiles কল: 2 → 1. ট্যাব-রিফোকাস কোয়েরি: 4 → 0.
- S4: ...
স্কিপ করা (কারণসহ): N7 (category_tree anon-এ 200 দেয়, দরকার নেই)
আচরণ-বদল ⚠️: ...
নতুন ঝুঁকি/প্রশ্ন: ...
```
