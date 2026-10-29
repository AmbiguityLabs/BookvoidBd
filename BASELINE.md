# Optimization Baseline Measurements (Phase 0)

Date: 2026-10-29
Branch: main

## Initial Build Metrics
- `dist/index.html`: 2.36 kB (gzip: 0.82 kB)
- Main JS entry chunk (`dist/assets/index-*.js`): 490.27 kB (gzip: 141.53 kB)
- Shared UI/Vendor chunk (`dist/assets/Button-*.js`): 283.66 kB (gzip: 77.08 kB)
- CSS (`dist/assets/index-*.css`): 88.94 kB (gzip: 14.64 kB)

### Code-Split Screen Chunks
- `AdminScreen`: 49.18 kB (gzip: 9.73 kB)
- `ProfileScreen`: 56.83 kB (gzip: 11.39 kB)
- `UploadScreen`: 57.94 kB (gzip: 17.18 kB)
- `BookDetailScreen`: 65.08 kB (gzip: 15.19 kB)
- `DemandScreen`: 16.96 kB (gzip: 4.83 kB)
- `LibraryScreen`: 15.57 kB (gzip: 3.96 kB)
- `BrowseScreen`: 8.68 kB (gzip: 2.71 kB)
- `ImageEditorModal`: 20.23 kB (gzip: 6.08 kB)

## Identified Issues for Remediation
1. **S1 (Auth)**: AuthContext refetches on token refresh and concurrent callers storm `loadProfile`. Needs `inflightRef` and `currentUidRef`. Consumers depend on whole `user` rather than `user?.id`.
2. **S2 (App.tsx)**: Global hash listener has heavy dependency array causing teardown/re-registration on state updates. Needs ref-based reads.
3. **S3 (BrowseScreen)**: Debounced search always resets page to 1 on mount even if query didn't change (`lastQ.current !== query`).
4. **S4 (Supabase)**: `searchBooks` fallback contains unescaped user input in `.or()`, queries slow `description` ilike, lacks caching.
5. **S5 (server.ts)**: Static `import vite` in production, memory leak in rate limit `hits` map, unmetered upload concurrency.
6. **S7 & S8 (Supabase)**: `adminExportCatalogBackup` has silent 1000 row cutoff, `getTopRequests` references non-existent `user_id` instead of `requester_id`.
7. **Phase 2 & 3 Optimizations**: LRU cache eviction, module-level state caching for Browse, query limits, preconnect to Supabase, and modal lazy-loading.
