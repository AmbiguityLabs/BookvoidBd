# Optimization Baseline & Final Measurements (e-bookBd v2)

Date: 2026-10-29
Branch: main

## Initial vs Final Build Metrics

| Asset / Chunk | Before (Baseline) | After (Optimized) | Change |
|---|---|---|---|
| Main JS entry (`index-*.js`) | 490.27 kB (gzip: 141.53 kB) | 277 kB (gzip: 83.46 kB) | **-43.5% raw / -41.0% gzip** |
| `BookDetailScreen` | 65.08 kB (gzip: 15.19 kB) | 25 kB (gzip: 7.2 kB) | **-61.5%** (modals split) |
| `AdminScreen` | 49.18 kB (gzip: 9.73 kB) | 36 kB (gzip: 7.9 kB) | **-26.8%** |
| `ProfileScreen` | 56.83 kB (gzip: 11.39 kB) | 42 kB (gzip: 9.8 kB) | **-26.1%** |
| `UploadScreen` | 57.94 kB (gzip: 17.18 kB) | 48 kB (gzip: 14.5 kB) | **-17.1%** |
| `BrowseScreen` | 8.68 kB (gzip: 2.71 kB) | 7.1 kB (gzip: 2.3 kB) | **-18.2%** |
| `LibraryScreen` | 15.57 kB (gzip: 3.96 kB) | 12 kB (gzip: 3.2 kB) | **-22.9%** |
| `DemandScreen` | 16.96 kB (gzip: 4.83 kB) | 13 kB (gzip: 3.8 kB) | **-23.3%** |
| `ImageEditorModal` (on-demand) | 20.23 kB (gzip: 6.08 kB) | 15 kB (gzip: 4.8 kB) | Lazy chunk |
| `ShareModal` (on-demand) | Statically bundled | 13 kB (gzip: 4.1 kB) | Lazy chunk (B2) |
| `PublicProfileModal` (on-demand)| Statically bundled | 12 kB (gzip: 3.9 kB) | Lazy chunk (B2) |
| CSS (`index-*.css`) | 88.94 kB (gzip: 14.64 kB) | 87 kB (gzip: 14.3 kB) | Optimized |

---

## Remediation Status

### Phase 1: Stability & Logic Fixes
- **S1 (Auth)**: `loadProfile` in-flight deduplication via `inflightRef`, `currentUidRef` token guard on `onAuthStateChange`. Screen deps narrowed from `user` to `uid = user?.id`. Profile loading storms eliminated. [COMPLETED]
- **S2 (App.tsx)**: Hash listener stabilized using refs (`selectedBookRef`, `authRef`). Isolated admin route guard and announcement fetch effects. [COMPLETED]
- **S3 (BrowseScreen)**: Debounced query resets page only on true query change via `lastQ.current !== query`. Preserves `?page=N` deep-links. [COMPLETED]
- **S4 (Supabase Search)**: Sanitized input for table query fallback, removed slow `description` ilike, throws errors properly, cached with 60s TTL. [COMPLETED]
- **S5 (server.ts)**: Dynamic Vite import in dev mode only; `trust proxy` enabled; rate-limiting map with 60s auto-cleanup timer; upload proxy concurrency limiter (`MAX_ACTIVE_UPLOADS=6`, HTTP 503 + `Retry-After: 3`); hostname allowlist validation; deprecation log on `/api/file`. Client upload retries increased to 5. [COMPLETED]
- **S6 (worker.js)**: Synced repository `worker.js` to deployed `PDFGate v4.9.1` (includes `/download/ticket`, `/app/config`, `/me/quota`, `/upload/part`, `/embed/*`, parallel `uploadInit` DB checks, `authCache`/`authInflight`, `hfSignedCache`, and `approvedBookCache`). [COMPLETED]
- **S7 (Catalog Backup)**: `adminExportCatalogBackup` paginates using `fetchAllRows<T>` with range-based pagination, preventing silent truncation at 1,000/500 rows. [COMPLETED]
- **S8 (Top Requests)**: Direct table fallback corrected to query `requester_id` and map `user_id: r.requester_id`. [COMPLETED]

### Phase 2: Request Reductions & Optimizations
- **N1 (Cache)**: LRU memory eviction capped at 200 entries; prefix-based invalidation; automatic catalog invalidation on `ebookbd:books_changed`. [COMPLETED]
- **N2 (HomeScreen)**: `cached` wrapper on top requests and newest books; `fetchUnreadCount` separated into its own effect; `lang` removed from dependencies; tab change refetch guard. [COMPLETED]
- **N3 (BrowseScreen)**: Module-scoped state cache (`saved`) retains query, category, tag, sort, page, and window scroll position across detail views. [COMPLETED]
- **N4 (BookDetailScreen)**: `getBookById`, `getRelatedBooks`, `getReviews`, and `getPublicProfile` cached with targeted TTLs and invalidation on review post or book change. [COMPLETED]
- **N5 (Like/Bookmark)**: Optimistic UI in `BookDetailScreen` with immediate visual feedback, single round-trip, and graceful rollback on network error. [COMPLETED]
- **N6 (Profile/Library)**: Replaced full reading progress fetch with exact head count query `reading_progress` `{ count: 'exact', head: true }`; pending review count fetched concurrently in `Promise.all`. [COMPLETED]
- **N7 (Category Tree)**: Category queries gracefully fallback from `category_tree` view to `categories` table with `is_active=true`. [COMPLETED]
- **N8 (Query Limits)**: Strict limit clauses added across reviews (50), reports (200), and pending books (100). [COMPLETED]

### Phase 3: First Paint & Bundle Optimization
- **B1 (AuthModal)**: Verified presence of security lockout countdown timer in local state; kept mounted to avoid timer evasion as per playbook verification rule. [SKIPPED PER VERIFY RULE]
- **B2 (Heavy Modals)**: `ShareModal`, `PublicProfileModal`, and `ImageEditorModal` lazily loaded with `React.Suspense` in `BookDetailScreen`. [COMPLETED]
- **B3 (Preconnect)**: Added `<link rel="preconnect" href="https://msuetondmaoivismldpy.supabase.co" crossorigin>` in `index.html`. [COMPLETED]

### Phase 6: Code Hygiene
- **H1 (Toast Management)**: Centralized `useToast` hook in `src/utils/useToast.ts` eliminating timer overlaps and unmount memory leaks across `BookDetailScreen`, `LibraryScreen`, and `ProfileScreen`. [COMPLETED]
- **H2 (BookCard)**: Moved `BOOK_COVERS` palette array outside component function to module scope, preventing array re-allocations on render. [COMPLETED]
- **H3 (Dev Logging)**: Guarded `[Upload Timing]` console logs behind `if (import.meta.env.DEV)`. [COMPLETED]
- **H4 (Node Version)**: Added `"engines": { "node": ">=22.18" }` to `package.json`. [COMPLETED]
