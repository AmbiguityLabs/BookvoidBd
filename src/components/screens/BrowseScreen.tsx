import React, { useState, useEffect } from 'react';
import type { Book, Category, Tag } from '../../types';
import { searchBooks, getCategories, getTags } from '../../api/supabase';
import { BookCard } from '../ui/BookCard';
import { BookListSkeleton, EmptyState, ErrorState } from '../ui/States';
import { Button } from '../ui/Button';
import { useTheme } from '../../context/ThemeContext';
import { bn, formatNumber } from '../../i18n/bn';

interface BrowseScreenProps {
  initialCategory?: string;
  onSelectBook: (book: Book) => void;
}

export const BrowseScreen: React.FC<BrowseScreenProps> = ({
  initialCategory = '',
  onSelectBook,
}) => {
  const { bengaliDigits } = useTheme();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'downloads' | 'rating' | 'relevance'>('newest');

  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const PAGE_SIZE = 20;

  // 300ms search debounce per performance budget
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setOffset(0);
      if (query.trim()) {
        setSortBy('relevance');
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Load categories and tags
  useEffect(() => {
    getCategories().then(setCategories).catch(console.warn);
    getTags().then(setTags).catch(console.warn);
  }, []);

  // Update selectedCategory if prop changes
  useEffect(() => {
    if (initialCategory) {
      setSelectedCategory(initialCategory);
      setOffset(0);
    }
  }, [initialCategory]);

  // Fetch books
  useEffect(() => {
    let active = true;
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
          if (offset === 0) {
            setBooks(results);
          } else {
            setBooks((prev) => [...prev, ...results]);
          }
          setHasMore(results.length === PAGE_SIZE);
        }
      } catch (err: any) {
        if (active) {
          setError(err?.message || 'বই অনুসন্ধান করতে সমস্যা হয়েছে।');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchList();
    return () => {
      active = false;
    };
  }, [debouncedQuery, selectedCategory, selectedTag, sortBy, offset]);

  useEffect(() => {
    const handleBooksChanged = () => {
      setOffset(0);
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
  }, []);

  const handleClearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setSelectedCategory('');
    setSelectedTag('');
    setSortBy('newest');
    setOffset(0);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-20 sm:pb-12 flex flex-col gap-6">
      {/* Search Bar & Primary Filters */}
      <div className="flex flex-col gap-3">
        {/* Search Input */}
        <div className="relative w-full">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={bn.browse.searchPlaceholder}
            className="w-full min-h-[48px] pl-11 pr-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-600)] focus:border-transparent text-base transition-colors"
          />
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 p-1 min-h-[36px] min-w-[36px] flex items-center justify-center"
              aria-label="অনুসন্ধান মুছুন"
            >
              ✕
            </button>
          )}
        </div>

        {/* Categories Horizontal Scroller */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 scrollbar-none select-none">
          <button
            onClick={() => {
              setSelectedCategory('');
              setOffset(0);
            }}
            className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors shrink-0 whitespace-nowrap ${
              selectedCategory === ''
                ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
            }`}
          >
            {bn.browse.allCategories}
          </button>
          {categories.map((cat) => {
            const isActive = selectedCategory === cat.name;
            return (
              <button
                key={cat.slug}
                onClick={() => {
                  setSelectedCategory(cat.name);
                  setOffset(0);
                }}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors shrink-0 whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--brand-600)] text-white shadow-xs'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {/* Tag Chips Strip (subject/topic facets) */}
        {tags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none select-none text-xs">
            <span className="text-neutral-400 font-medium shrink-0 mr-1">ট্যাগ:</span>
            {selectedTag && (
              <button
                onClick={() => {
                  setSelectedTag('');
                  setOffset(0);
                }}
                className="px-2.5 py-1 rounded-full bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-300 font-medium shrink-0 flex items-center gap-1 min-h-[36px]"
              >
                <span>✕ সব ট্যাগ</span>
              </button>
            )}
            {tags.map((t) => {
              const isSelected = selectedTag === t.slug;
              return (
                <button
                  key={t.id || t.slug}
                  onClick={() => {
                    setSelectedTag(isSelected ? '' : t.slug);
                    setOffset(0);
                  }}
                  className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-medium transition-colors shrink-0 whitespace-nowrap ${
                    isSelected
                      ? 'bg-[var(--brand)] text-white shadow-2xs font-semibold'
                      : 'bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 hover:border-[var(--brand)]'
                  }`}
                >
                  #{t.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Sort & Result Count Bar */}
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-neutral-200/60 dark:border-neutral-800/60">
          <span className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 tabular-nums">
            {loading && offset === 0 ? 'অনুসন্ধান চলছে...' : bn.browse.resultsCount(formatNumber(books.length, bengaliDigits))}
          </span>

          <div className="flex items-center gap-2">
            <label htmlFor="sort-select" className="text-xs text-neutral-500 whitespace-nowrap hidden sm:inline">
              {bn.browse.sort}:
            </label>
            <select
              id="sort-select"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as any);
                setOffset(0);
              }}
              className="min-h-[40px] px-2.5 py-1 text-xs sm:text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-[var(--brand-600)]"
            >
              <option value="newest">{bn.browse.sortNewest}</option>
              <option value="relevance">{bn.browse.sortRelevance}</option>
              <option value="popular">{bn.browse.sortPopular}</option>
              <option value="downloads">{bn.browse.sortDownloads}</option>
              <option value="rating">{bn.browse.sortRating}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {error ? (
        <ErrorState message={error} onRetry={() => setOffset(0)} />
      ) : loading && offset === 0 ? (
        <BookListSkeleton count={10} />
      ) : books.length === 0 ? (
        <EmptyState
          title={bn.browse.noResults}
          description={bn.browse.noResultsAction}
          actionText={bn.browse.clearFilters}
          onAction={handleClearFilters}
        />
      ) : (
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {books.map((book) => (
              <BookCard key={book.id} book={book} onClick={onSelectBook} />
            ))}
          </div>

          {/* Pagination / Load more */}
          {hasMore && (
            <div className="flex justify-center pt-4">
              <Button
                variant="secondary"
                size="md"
                loading={loading}
                onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              >
                {bn.browse.loadMore}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
