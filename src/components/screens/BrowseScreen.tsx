import React, { useState, useEffect, useRef } from 'react';
import type { Book, Category, Tag } from '../../types';
import { searchBooks, getCategories, getTags } from '../../api/supabase';
import { BookCard } from '../ui/BookCard';
import { BookListSkeleton, EmptyState, ErrorState } from '../ui/States';
import { Pagination } from '../ui/Pagination';
import { useI18n } from '../../context/I18nContext';

interface BrowseScreenProps {
  initialCategory?: string;
  onSelectBook: (book: Book) => void;
}

const saved = {
  q: '',
  cat: '',
  tag: '',
  sort: 'newest' as 'newest' | 'popular' | 'downloads' | 'rating' | 'relevance',
  page: 1,
  scrollY: 0,
};

export const BrowseScreen: React.FC<BrowseScreenProps> = ({
  initialCategory = '',
  onSelectBook,
}) => {
  const { t, formatNumber, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;

  const getInitialPage = () => {
    try {
      const match = window.location.hash.match(/[?&]page=(\d+)/);
      if (match && match[1]) {
        const p = parseInt(match[1], 10);
        return p > 0 ? p : 1;
      }
    } catch {}
    return initialCategory ? 1 : (saved.page || 1);
  };

  const [query, setQuery] = useState(initialCategory ? '' : saved.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialCategory ? '' : saved.q);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory || saved.cat);
  const [selectedTag, setSelectedTag] = useState<string>(initialCategory ? '' : saved.tag);
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'downloads' | 'rating' | 'relevance'>(
    initialCategory ? 'newest' : saved.sort
  );

  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showMobileTopics, setShowMobileTopics] = useState(false);

  const [currentPage, setCurrentPage] = useState<number>(getInitialPage);
  const [hasMore, setHasMore] = useState(false);
  const PAGE_SIZE = 20;

  useEffect(() => {
    saved.q = query;
    saved.cat = selectedCategory;
    saved.tag = selectedTag;
    saved.sort = sortBy;
    saved.page = currentPage;
  }, [query, selectedCategory, selectedTag, sortBy, currentPage]);

  useEffect(() => {
    return () => {
      saved.scrollY = window.scrollY;
    };
  }, []);

  const restoredScroll = useRef(false);
  useEffect(() => {
    if (!loading && books.length > 0 && !restoredScroll.current && saved.scrollY > 0) {
      restoredScroll.current = true;
      requestAnimationFrame(() => window.scrollTo(0, saved.scrollY));
    }
  }, [loading, books.length]);

  const lastQ = useRef(query);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      if (query !== lastQ.current) {
        lastQ.current = query;
        setCurrentPage(1);
        if (query.trim()) {
          setSortBy('relevance');
        }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    getCategories().then(setCategories).catch(console.warn);
    getTags().then(setTags).catch(console.warn);
  }, []);

  useEffect(() => {
    if (initialCategory) {
      saved.q = '';
      saved.cat = initialCategory;
      saved.tag = '';
      saved.sort = 'newest';
      saved.page = 1;
      saved.scrollY = 0;
      setQuery('');
      setDebouncedQuery('');
      setSelectedCategory(initialCategory);
      setSelectedTag('');
      setSortBy('newest');
      setCurrentPage(1);
    }
  }, [initialCategory]);

  useEffect(() => {
    let active = true;
    const offset = (currentPage - 1) * PAGE_SIZE;

    const fetchList = async () => {
      setLoading(true);
      setError(null);
      try {
        const results = await searchBooks({
          q: debouncedQuery,
          category: selectedCategory,
          tag: selectedTag || undefined,
          sort: sortBy,
          limit: PAGE_SIZE + 1,
          offset,
        });

        if (active) {
          setBooks(results.slice(0, PAGE_SIZE));
          setHasMore(results.length > PAGE_SIZE);
        }
      } catch (err: any) {
        if (active) {
          setError(err?.message || (langRef.current === 'bn' ? 'বই অনুসন্ধান করতে সমস্যা হয়েছে।' : 'Could not complete catalog search.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchList();
    return () => {
      active = false;
    };
  }, [debouncedQuery, selectedCategory, selectedTag, sortBy, currentPage]);

  useEffect(() => {
    const handleBooksChanged = () => {
      setCurrentPage(1);
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
  }, []);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const currentBase = window.location.hash.split('?')[0] || '#/browse';
    window.history.replaceState(null, '', `${currentBase}?page=${newPage}`);
  };

  const handleClearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setSelectedCategory('');
    setSelectedTag('');
    setSortBy('newest');
    setCurrentPage(1);
  };

  const hasActiveFilters = Boolean(query.trim() || selectedCategory || selectedTag);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Page Title & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--line)] pb-6">
        <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
          {t.nav.browse}
        </h1>

        <div className="relative w-full md:w-[400px] shrink-0 group">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.browse.searchPlaceholder}
            aria-label={t.browse.searchPlaceholder}
            className="w-full min-h-[46px] pl-11 pr-10 rounded-full border border-[var(--line)]/75 bg-[var(--surface)]/85 text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)] text-sm sm:text-base transition-colors"
          />
          <div className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)] group-focus-within:text-[var(--brand)] pointer-events-none transition-colors">
            <svg className="w-4 h-4 transition-transform duration-200 group-focus-within:scale-110 group-focus-within:-rotate-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--ink)] hover:rotate-90 p-1.5 rounded-full flex items-center justify-center transition-all cursor-pointer"
              aria-label="Clear search"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Mobile / Tablet Compact Filter Controls (< lg) */}
      <div className="flex flex-col gap-3 lg:hidden">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 select-none no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('');
              setCurrentPage(1);
            }}
            className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
              selectedCategory === ''
                ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                : 'bg-[var(--surface)]/85 text-[var(--muted)] border border-[var(--line)]/75 hover:text-[var(--ink)]'
            }`}
          >
            {t.browse.allCategories}
          </button>
          {categories.map((cat) => {
            const isActive = selectedCategory === cat.name;
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.name);
                  setCurrentPage(1);
                }}
                className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                    : 'bg-[var(--surface)]/85 text-[var(--muted)] border border-[var(--line)]/75 hover:text-[var(--ink)]'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {tags.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowMobileTopics(!showMobileTopics)}
                className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] flex items-center gap-1.5 cursor-pointer"
              >
                <span>{lang === 'bn' ? 'বিষয়ভিত্তিক টপিক' : 'Filter by Topic'}</span>
                {selectedTag && <span className="text-[var(--brand)]">({selectedTag})</span>}
                <svg
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${showMobileTopics ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-xs font-medium text-[var(--danger)] hover:underline cursor-pointer"
                >
                  {t.browse.clearFilters}
                </button>
              )}
            </div>

            {showMobileTopics && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tags.map((tg) => {
                  const isSelected = selectedTag === tg.slug;
                  return (
                    <button
                      key={tg.id || tg.slug}
                      type="button"
                      onClick={() => {
                        setSelectedTag(isSelected ? '' : tg.slug);
                        setCurrentPage(1);
                      }}
                      className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--ink)] text-[var(--bg)] font-semibold'
                          : 'bg-[var(--surface)]/85 text-[var(--muted)] border border-[var(--line)]/75 hover:text-[var(--ink)]'
                      }`}
                    >
                      {tg.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Split Architecture: Left Curatorial Filter Rail + Right Catalog Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        {/* Left Filter Rail (Desktop) */}
        <aside aria-label="Catalog Filters" className="hidden lg:flex lg:col-span-3 flex-col gap-6 sticky top-24">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
              <h2 className="text-sm font-display font-bold text-[var(--ink)]">
                {t.home.categories}
              </h2>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-xs text-[var(--brand)] hover:underline font-medium cursor-pointer"
                >
                  {t.browse.clearFilters}
                </button>
              )}
            </div>

            <div className="flex flex-col gap-0.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('');
                  setCurrentPage(1);
                }}
                className={`w-full text-left px-3.5 py-2 rounded-r-full rounded-l-md text-sm transition-colors cursor-pointer ${
                  selectedCategory === ''
                    ? 'bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {t.browse.allCategories}
              </button>
              {categories.map((cat) => {
                const isActive = selectedCategory === cat.name;
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.name);
                      setCurrentPage(1);
                    }}
                    className={`w-full text-left px-3.5 py-2 rounded-r-full rounded-l-md text-sm transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      isActive
                        ? 'bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                        : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <span className="truncate">{cat.name}</span>
                    {typeof cat.book_count === 'number' && cat.book_count > 0 && (
                      <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                        {formatNumber(cat.book_count)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {tags.length > 0 && (
            <div className="flex flex-col gap-2">
              <h2 className="text-sm font-display font-bold text-[var(--ink)] pb-2 border-b border-[var(--line)]">
                {lang === 'bn' ? 'বিষয় ও টপিক' : 'Topics'}
              </h2>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tags.map((tg) => {
                  const isSelected = selectedTag === tg.slug;
                  return (
                    <button
                      key={tg.id || tg.slug}
                      type="button"
                      onClick={() => {
                        setSelectedTag(isSelected ? '' : tg.slug);
                        setCurrentPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--ink)] text-[var(--bg)] font-semibold'
                          : 'bg-[var(--surface)]/85 text-[var(--muted)] border border-[var(--line)]/75 hover:border-[var(--brand)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {tg.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Right Catalog Content */}
        <div className="lg:col-span-9 flex flex-col gap-5">
          {/* Sort & Result Count Bar */}
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-[var(--line)]">
            <div className="text-xs sm:text-sm text-[var(--muted)] tabular-nums min-h-[20px] flex items-center">
              {loading ? (
                <span className="inline-block h-3.5 w-24 rounded-full bg-[var(--surface-subtle)] shimmer-paper" aria-hidden="true" />
              ) : (
                t.browse.resultsCount(formatNumber(books.length))
              )}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sort-select" className="text-xs text-[var(--muted)] whitespace-nowrap hidden sm:inline">
                {t.browse.sort}:
              </label>
              <select
                id="sort-select"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="min-h-[38px] px-4 py-1 rounded-full border border-[var(--line)]/80 bg-[var(--surface)] text-[var(--ink)] text-xs font-medium focus:outline-hidden focus:ring-1 focus:ring-[var(--brand)]"
              >
                <option value="newest">{t.browse.sortNewest}</option>
                <option value="popular">{t.browse.sortPopular}</option>
                <option value="downloads">{t.browse.sortDownloads}</option>
                <option value="rating">{t.browse.sortRating}</option>
                {query && <option value="relevance">{t.browse.sortRelevance}</option>}
              </select>
            </div>
          </div>

          {/* Main Catalog Book Grid */}
          {loading ? (
            <BookListSkeleton count={8} showSpinner={false} />
          ) : error ? (
            <ErrorState message={error} onRetry={() => setCurrentPage(1)} />
          ) : books.length === 0 ? (
            <EmptyState
              title={t.browse.noResults}
              description={t.browse.noResultsAction || undefined}
              actionLabel={t.browse.clearFilters}
              onAction={handleClearFilters}
            />
          ) : (
            <div className="flex flex-col gap-8">
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5 items-start">
                {books.map((book, index) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    onClick={onSelectBook}
                    priority={index < 4}
                  />
                ))}
              </div>

              <Pagination
                currentPage={currentPage}
                hasNextPage={hasMore}
                hasPrevPage={currentPage > 1}
                onPageChange={handlePageChange}
                itemsPerPage={PAGE_SIZE}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
