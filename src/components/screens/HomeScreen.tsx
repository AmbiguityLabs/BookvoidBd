import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Search, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import type { Book, BookCollection, Category, BookRequest, ContinueReadingItem } from '../../types';
import {
  getCategories,
  getRecentlyAddedBooks,
  getTopRequests,
  getTopRequestsCacheKey,
  getContinueReading,
} from '../../api/supabase';
import {
  getPublicCollections,
  buildCatalogPreviewCollections,
} from '../../api/collections';
import { subscribeCacheKey } from '../../api/cache';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard } from '../ui/BookCard';
import { CollectionCard } from '../ui/CollectionCard';
import { BookCardSkeleton } from '../ui/States';

interface HomeScreenProps {
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onNavigateToCategory: (category: string) => void;
  onNavigateToBrowse: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectBook,
  onQuickRead,
  onNavigateToCategory,
  onNavigateToBrowse,
}) => {
  const { user, isLoading: authLoading } = useAuth();
  const uid = user?.id;
  const { t, lang, formatNumber } = useI18n();

  const [searchInput, setSearchInput] = useState('');
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [chipsLoading, setChipsLoading] = useState<boolean>(true);
  const [chipsError, setChipsError] = useState<boolean>(false);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [requestsError, setRequestsError] = useState<boolean>(false);

  const [latestBooks, setLatestBooks] = useState<Book[]>([]);
  const [latestLoading, setLatestLoading] = useState<boolean>(true);
  const [latestError, setLatestError] = useState<boolean>(false);

  const [continueItems, setContinueItems] = useState<ContinueReadingItem[]>([]);
  const [continueExpanded, setContinueExpanded] = useState<boolean>(false);
  const [featuredCollections, setFeaturedCollections] = useState<BookCollection[]>([]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCategories = useCallback(async () => {
    setChipsLoading(true);
    setChipsError(false);
    try {
      const data = await getCategories();
      if (mountedRef.current) setAllCategories(data);
    } catch (err) {
      console.warn('Categories load error:', err);
      if (mountedRef.current) setChipsError(true);
    } finally {
      if (mountedRef.current) setChipsLoading(false);
    }
  }, []);

  const loadTopRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(false);
    try {
      const data = await getTopRequests({ status: 'open', sort: 'votes', limit: 3, offset: 0 });
      if (mountedRef.current) setRequests(data);
    } catch (err) {
      console.warn('Top requests fetch error:', err);
      if (mountedRef.current) setRequestsError(true);
    } finally {
      if (mountedRef.current) setRequestsLoading(false);
    }
  }, []);

  const loadLatestBooks = useCallback(async () => {
    setLatestLoading(true);
    setLatestError(false);
    try {
      const newest = await getRecentlyAddedBooks(8);
      if (mountedRef.current) setLatestBooks(newest);
    } catch (err) {
      console.warn('Latest books fetch error:', err);
      if (mountedRef.current) setLatestError(true);
    } finally {
      if (mountedRef.current) setLatestLoading(false);
    }
  }, []);

  const loadCollections = useCallback(async () => {
    try {
      const live = await getPublicCollections({ sort: 'popular', limit: 3 });
      if (!mountedRef.current) return;
      if (live.length > 0) {
        setFeaturedCollections(live.slice(0, 3));
      } else {
        const preview = await buildCatalogPreviewCollections();
        if (mountedRef.current) setFeaturedCollections(preview.slice(0, 3));
      }
    } catch {
      if (mountedRef.current) setFeaturedCollections([]);
    }
  }, []);

  // Public catalog data + SWR subscriptions
  useEffect(() => {
    loadCategories();
    loadLatestBooks();

    const unsubCats = subscribeCacheKey<Category[]>('categories', (fresh) => {
      if (mountedRef.current) setAllCategories(fresh);
    });
    const unsubNewest = subscribeCacheKey<Book[]>('home:newest:8', (fresh) => {
      if (mountedRef.current) setLatestBooks(fresh);
    });

    const handleBooksChanged = () => {
      loadCategories();
      loadLatestBooks();
      loadCollections();
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => {
      unsubCats();
      unsubNewest();
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
    };
  }, [loadCategories, loadLatestBooks, loadCollections]);

  // Auth-aware sections: top requests + collections
  useEffect(() => {
    if (authLoading) return;
    loadTopRequests();
    loadCollections();

    const reqKey = getTopRequestsCacheKey({ status: 'open', sort: 'votes', limit: 3, offset: 0 });
    const unsubReq = subscribeCacheKey<BookRequest[]>(reqKey, (fresh) => {
      if (mountedRef.current) setRequests(fresh);
    });

    const onReqChanged = () => loadTopRequests();
    const onCollChanged = () => loadCollections();
    window.addEventListener('ebookbd:requests_changed', onReqChanged);
    window.addEventListener('ebookbd:collections_changed', onCollChanged);
    return () => {
      unsubReq();
      window.removeEventListener('ebookbd:requests_changed', onReqChanged);
      window.removeEventListener('ebookbd:collections_changed', onCollChanged);
    };
  }, [authLoading, uid, loadTopRequests, loadCollections]);

  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      setContinueItems([]);
      setContinueExpanded(false);
      return;
    }
    let active = true;
    getContinueReading(uid, { limit: 4 })
      .then((items) => {
        if (active) setContinueItems(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authLoading, uid]);

  const topLevelCategories = useMemo(
    () =>
      allCategories
        .filter((c) => c.parent_id === null || c.parent_id === undefined)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    [allCategories]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed) {
      window.location.hash = `#/browse?q=${encodeURIComponent(trimmed)}&sort=relevance`;
    } else {
      onNavigateToBrowse();
    }
  };

  const handleResumeContinueItem = (item: ContinueReadingItem) => {
    const bookProxy: Book = {
      id: item.book_id,
      title: item.title,
      author: item.author,
      category: item.category,
      description: null,
      language: 'bn',
      pages: item.pages,
      size_bytes: 0,
      sha256: '',
      file_url: item.file_url,
      cover_url: item.cover_url,
      status: 'approved',
      reject_reason: null,
      uploader_id: '',
      is_featured: false,
      featured_order: null,
      view_count: 0,
      download_count: 0,
      like_count: 0,
      bookmark_count: 0,
      rating_count: 0,
      rating_avg: 0,
      created_at: item.updated_at,
    };
    if (onQuickRead) onQuickRead(bookProxy);
    else onSelectBook(bookProxy);
  };

  const primaryContinue = continueItems[0] || null;
  const extraContinue = continueItems.slice(1);

  return (
    <div className="w-full bg-[var(--bg)] text-[var(--ink)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-7 sm:pt-10 pb-24 sm:pb-16 flex flex-col gap-8">

        {/* 1. Editorial Masthead & Direct Search */}
        <section className="flex flex-col gap-5 pb-6 border-b border-[var(--line)]">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col gap-1 max-w-xl">
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
                {t.home.heroTitle}
              </h1>
              <p className="text-sm text-[var(--muted)]">
                {t.home.heroDesc}
              </p>
            </div>

            <form onSubmit={handleSearchSubmit} className="relative w-full md:w-[340px] shrink-0">
              <Search
                className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.home.heroSearchPlaceholder}
                aria-label={t.home.heroSearchPlaceholder}
                className="w-full min-h-[42px] pl-10 pr-4 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden focus:border-[var(--brand)] transition-colors"
              />
            </form>
          </div>

          {/* Unboxed Typographic Subject Links */}
          <nav aria-label={t.home.categories}>
            {chipsLoading ? (
              <div className="flex items-center gap-4 py-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className="h-4 w-16 rounded bg-[var(--surface-subtle)] shimmer-paper"
                  />
                ))}
              </div>
            ) : chipsError ? (
              <div className="flex items-center gap-3 text-xs text-[var(--danger)]">
                <span>{t.home.errCategories}</span>
                <button
                  type="button"
                  onClick={loadCategories}
                  className="inline-flex items-center gap-1 font-medium text-[var(--brand)] hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  {t.states.retry}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-x-5 gap-y-2 flex-wrap text-sm">
                <button
                  type="button"
                  onClick={onNavigateToBrowse}
                  className="font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer"
                >
                  {t.browse.allCategories}
                </button>

                {topLevelCategories.map((cat) => (
                  <button
                    key={cat.id ?? cat.slug}
                    type="button"
                    onClick={() => onNavigateToCategory(cat.slug || cat.name)}
                    className="text-[var(--muted)] hover:text-[var(--ink)] hover:underline underline-offset-4 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}
          </nav>

          {/* Folded Continue Reading Bar (Single Compact Row, Expandable) */}
          {primaryContinue && (
            <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
                  <span className="text-[var(--muted)] shrink-0">{t.home.continueReading}:</span>
                  <button
                    type="button"
                    onClick={() => handleResumeContinueItem(primaryContinue)}
                    className="font-semibold text-[var(--ink)] hover:text-[var(--brand)] truncate cursor-pointer text-left"
                  >
                    {primaryContinue.title}
                  </button>
                  <span className="text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                    · {t.reader.jumpToPage} {formatNumber(primaryContinue.last_page)}
                    {primaryContinue.pages ? `/${formatNumber(primaryContinue.pages)}` : ''}
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0 ml-auto">
                  {extraContinue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setContinueExpanded((v) => !v)}
                      aria-expanded={continueExpanded}
                      className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--ink)] tabular-nums cursor-pointer"
                    >
                      <span>+{formatNumber(extraContinue.length)}</span>
                      {continueExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleResumeContinueItem(primaryContinue)}
                    className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {t.home.readNow} →
                  </button>
                </div>
              </div>

              {continueExpanded && extraContinue.length > 0 && (
                <div className="pt-2 border-t border-[var(--line-subtle)] flex flex-col divide-y divide-[var(--line-subtle)]">
                  {extraContinue.map((item) => (
                    <div
                      key={item.book_id}
                      className="py-1.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => handleResumeContinueItem(item)}
                        className="font-medium text-[var(--ink)] hover:text-[var(--brand)] truncate text-left cursor-pointer"
                      >
                        {item.title}
                      </button>
                      <span className="text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                        {t.reader.jumpToPage} {formatNumber(item.last_page)}
                        {item.pages ? `/${formatNumber(item.pages)}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. Latest Books & Quiet Community Side Column */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <section aria-labelledby="section-newest" className="lg:col-span-8 flex flex-col gap-5">
            <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
              <h2
                id="section-newest"
                className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
              >
                {t.home.latest}
              </h2>
              <a
                href="#/browse?sort=newest"
                className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
              >
                {t.home.viewAll} →
              </a>
            </div>

            {latestLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-5">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <BookCardSkeleton key={i} />
                ))}
              </div>
            ) : latestError ? (
              <div className="py-10 border border-[var(--line)] rounded-lg bg-[var(--surface)] flex flex-col items-center justify-center text-center gap-2.5">
                <p className="text-sm text-[var(--danger)]">{t.home.errLatest}</p>
                <button
                  type="button"
                  onClick={loadLatestBooks}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {t.states.retry}
                </button>
              </div>
            ) : latestBooks.length === 0 ? (
              <div className="py-10 border border-[var(--line)] rounded-lg bg-[var(--surface)] text-center">
                <p className="text-sm text-[var(--muted)]">{t.home.emptyBooks}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-5 items-start">
                {latestBooks.map((book, index) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    onClick={onSelectBook}
                    onQuickRead={onQuickRead}
                    priority={index < 4}
                  />
                ))}
              </div>
            )}
          </section>

          {/* 3. Side Rail: Top Requests & Contribute */}
          <aside className="lg:col-span-4 flex flex-col gap-6">
            <div className="border border-[var(--line)] rounded-lg bg-[var(--surface)] p-5 flex flex-col gap-4">
              <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
                <h3 className="text-base font-display font-bold text-[var(--ink)]">
                  {t.demand.title}
                </h3>
                <a
                  href="#/demand"
                  className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap"
                >
                  {t.home.viewAll} →
                </a>
              </div>

              {requestsLoading ? (
                <div className="flex flex-col gap-3 py-1">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-9 rounded bg-[var(--surface-subtle)] shimmer-paper" />
                  ))}
                </div>
              ) : requestsError ? (
                <p className="text-xs text-[var(--danger)]">{t.home.errRequests}</p>
              ) : requests.length === 0 ? (
                <p className="text-xs text-[var(--muted)] py-2">{t.demand.emptyTitle}</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
                  {requests.map((req, idx) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-baseline gap-2.5 min-w-0 flex-1">
                        <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                          {formatNumber(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="flex flex-col min-w-0">
                          <h4 className="text-sm font-medium text-[var(--ink)] line-clamp-1 group-hover:text-[var(--brand)] transition-colors">
                            {req.title}
                          </h4>
                          {req.author && (
                            <span className="text-xs text-[var(--muted)] truncate">
                              {req.author}
                            </span>
                          )}
                        </div>
                      </div>

                      <span className="text-xs font-medium text-[var(--muted)] tabular-nums shrink-0">
                        {formatNumber(req.vote_count)}
                      </span>
                    </a>
                  ))}
                </div>
              )}

              <a
                href="#/demand"
                className="w-full min-h-[38px] px-4 rounded-lg text-xs font-semibold border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] hover:text-[var(--brand)] transition-colors flex items-center justify-center"
              >
                {t.demand.newRequestBtn}
              </a>
            </div>

            <a
              href="#/upload"
              className="border border-[var(--line)] rounded-lg bg-[var(--surface)] hover:border-[var(--brand)] px-5 py-4 flex items-center justify-between gap-3 transition-colors group"
            >
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors">
                  {t.home.contributeCta}
                </span>
                <span className="text-xs text-[var(--muted)] truncate">
                  {lang === 'bn' ? 'লাইব্রেরিতে নতুন বই যোগ করুন' : 'Contribute a book to the library'}
                </span>
              </div>
              <span className="text-sm font-medium text-[var(--brand)] shrink-0" aria-hidden="true">
                →
              </span>
            </a>
          </aside>
        </div>

        {/* 4. Curated Somogro Collections Band */}
        {featuredCollections.length > 0 && (
          <section aria-labelledby="section-somogro" className="flex flex-col gap-5 pt-2">
            <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
              <h2
                id="section-somogro"
                className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
              >
                {t.collections.homeSectionTitle}
              </h2>
              <a
                href="#/collections"
                className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
              >
                {t.home.viewAll} →
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {featuredCollections.map((coll) => (
                <CollectionCard
                  key={coll.id}
                  collection={coll}
                  onSelect={(c) => {
                    window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
                  }}
                />
              ))}
            </div>
          </section>
        )}

      </div>
    </div>
  );
};
