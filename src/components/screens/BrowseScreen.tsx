import React, { useState, useEffect, useRef } from 'react';
import type { Book, Category, Tag } from '../../types';
import { searchBooks, getCategories, getTags } from '../../api/supabase';
import { BookCard } from '../ui/BookCard';
import { BookListSkeleton, EmptyState, ErrorState, CircularLoader } from '../ui/States';
import { Button } from '../ui/Button';
import { Pagination } from '../ui/Pagination';
import { useI18n } from '../../context/I18nContext';

interface BrowseScreenProps {
  initialCategory?: string;
  onSelectBook: (book: Book) => void;
}

// Module-scoped filter, page and scroll position cache (preserved across navigation)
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

  const [currentPage, setCurrentPage] = useState<number>(getInitialPage);
  const [hasMore, setHasMore] = useState(false);
  const PAGE_SIZE = 20;

  // Persist current browse state into module scope
  useEffect(() => {
    saved.q = query;
    saved.cat = selectedCategory;
    saved.tag = selectedTag;
    saved.sort = sortBy;
    saved.page = currentPage;
  }, [query, selectedCategory, selectedTag, sortBy, currentPage]);

  // Save scroll position on unmount
  useEffect(() => {
    return () => {
      saved.scrollY = window.scrollY;
    };
  }, []);

  // Restore scroll position after initial data load if returning to browse
  const restoredScroll = useRef(false);
  useEffect(() => {
    if (!loading && books.length > 0 && !restoredScroll.current && saved.scrollY > 0) {
      restoredScroll.current = true;
      requestAnimationFrame(() => window.scrollTo(0, saved.scrollY));
    }
  }, [loading, books.length]);

  // S3: 300ms search debounce that only resets page to 1 when query actually changes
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

  // Load categories and tags
  useEffect(() => {
    getCategories().then(setCategories).catch(console.warn);
    getTags().then(setTags).catch(console.warn);
  }, []);

  // Handle explicit initialCategory reset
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

  // Fetch books for current page (lang removed from deps, uses langRef for errors)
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
          limit: PAGE_SIZE,
          offset,
        });

        if (active) {
          setBooks(results);
          setHasMore(results.length === PAGE_SIZE);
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Search Bar & Primary Filters */}
      <div className="flex flex-col gap-4">
        {/* Search Input */}
        <div className="relative w-full">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.browse.searchPlaceholder}
            className="w-full min-h-[50px] pl-11 pr-10 rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)] text-base transition-colors shadow-2xs"
          />
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--ink)] p-1.5 rounded-lg flex items-center justify-center transition-colors"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        {/* Categories Horizontal Scroller */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 select-none no-scrollbar">
          <button
            onClick={() => {
              setSelectedCategory('');
              setCurrentPage(1);
            }}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 whitespace-nowrap touch-press ${
              selectedCategory === ''
                ? 'bg-[var(--brand)] text-[var(--brand-ink)] shadow-xs'
                : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--line)] hover:border-[var(--brand)]/50 hover:text-[var(--ink)]'
            }`}
          >
            {t.browse.allCategories}
          </button>
          {categories.map((cat) => {
            const isActive = selectedCategory === cat.name;
            return (
              <button
                key={cat.slug}
                onClick={() => {
                  setSelectedCategory(cat.name);
                  setCurrentPage(1);
                }}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-medium transition-all shrink-0 whitespace-nowrap touch-press ${
                  isActive
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold shadow-xs'
                    : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--line)] hover:border-[var(--brand)]/50 hover:text-[var(--ink)]'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {/* Tag Filters Strip */}
        {tags.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 select-none no-scrollbar text-xs">
            <span className="text-[var(--text-muted)] font-mono font-medium shrink-0 uppercase text-[11px]">
              {lang === 'bn' ? 'টপিক:' : 'Topics:'}
            </span>
            {selectedTag && (
              <button
                onClick={() => {
                  setSelectedTag('');
                  setCurrentPage(1);
                }}
                className="px-3 py-1 rounded-lg bg-[var(--danger-bg)] text-[var(--danger)] font-semibold shrink-0 flex items-center gap-1.5 min-h-[36px]"
              >
                <span>✕ {lang === 'bn' ? 'সব ট্যাগ' : 'Clear Topic'}</span>
              </button>
            )}
            {tags.map((tg) => {
              const isSelected = selectedTag === tg.slug;
              return (
                <button
                  key={tg.id || tg.slug}
                  onClick={() => {
                    setSelectedTag(isSelected ? '' : tg.slug);
                    setCurrentPage(1);
                  }}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs transition-colors shrink-0 whitespace-nowrap ${
                    isSelected
                      ? 'bg-[var(--ink)] text-[var(--bg)] font-semibold shadow-xs'
                      : 'bg-[var(--surface-subtle)] text-[var(--muted)] border border-[var(--line)] hover:text-[var(--ink)]'
                  }`}
                >
                  #{tg.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Sort & Result Count Bar */}
        <div className="flex items-center justify-between gap-4 pt-2 border-t border-[var(--line)]">
          <div className="flex items-center gap-2 text-xs text-[var(--muted)] font-mono">
            {loading && (
              <CircularLoader size="xs" strokeWidth={2} className="text-[var(--brand)] shrink-0" />
            )}
            <span>
              {loading
                ? (lang === 'bn' ? 'অনুসন্ধান চলছে...' : 'Searching catalog...')
                : t.browse.resultsCount(formatNumber(books.length))}
            </span>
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
              className="min-h-[38px] px-3 py-1 text-xs rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] focus:outline-hidden focus:ring-1 focus:ring-[var(--brand)] font-medium"
            >
              <option value="newest">{t.browse.sortNewest}</option>
              <option value="popular">{t.browse.sortPopular}</option>
              <option value="downloads">{t.browse.sortDownloads}</option>
              <option value="rating">{t.browse.sortRating}</option>
              {query && <option value="relevance">{t.browse.sortRelevance}</option>}
            </select>
          </div>
        </div>
      </div>

      {/* Main Catalog Book Grid */}
      {loading ? (
        <BookListSkeleton
          count={10}
          label={lang === 'bn' ? 'ক্যাটালগ থেকে বই লোড হচ্ছে...' : 'Loading catalog volumes...'}
          showSpinner={true}
        />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setCurrentPage(1)} />
      ) : books.length === 0 ? (
        <EmptyState
          title={t.browse.noResults}
          description={t.browse.noResultsAction}
          actionLabel={t.browse.clearFilters}
          onAction={handleClearFilters}
        />
      ) : (
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
            {books.map((book, index) => (
              <BookCard
                key={book.id}
                book={book}
                onClick={onSelectBook}
                priority={index < 4}
              />
            ))}
          </div>

          {/* Catalog Pagination */}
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
  );
};
