import React, { useEffect, useState } from 'react';
import type { Book, Category, ContinueReadingItem, BookRequest } from '../../types';
import {
  getFeaturedBooks,
  getTrendingBooks,
  getCategories,
  getContinueReading,
  searchBooks,
  getTopRequests,
  voteRequest,
  unvoteRequest,
} from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { BookCard } from '../ui/BookCard';
import { BookListSkeleton, EmptyState, ErrorState } from '../ui/States';
import { Button } from '../ui/Button';
import { VoteButton } from '../ui/VoteButton';
import { bn, formatNumber } from '../../i18n/bn';

interface HomeScreenProps {
  onSelectBook: (book: Book) => void;
  onOpenReader: (book: Book, startPage?: number) => void;
  onNavigateToCategory: (category: string) => void;
  onNavigateToBrowse: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectBook,
  onOpenReader,
  onNavigateToCategory,
  onNavigateToBrowse,
}) => {
  const { user, openAuthModal } = useAuth();
  const { bengaliDigits } = useTheme();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [featured, setFeatured] = useState<Book[]>([]);
  const [trending, setTrending] = useState<Book[]>([]);
  const [latest, setLatest] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [continueReading, setContinueReading] = useState<ContinueReadingItem[]>([]);
  const [topRequests, setTopRequests] = useState<BookRequest[]>([]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [featData, trendData, latestData, catsData, crData, reqsData] = await Promise.all([
        getFeaturedBooks(),
        getTrendingBooks(7, 6),
        searchBooks({ sort: 'newest', limit: 6 }),
        getCategories(),
        user ? getContinueReading(user.id) : Promise.resolve([]),
        getTopRequests({ limit: 2, status: 'open', sort: 'votes' }),
      ]);

      setFeatured(featData);
      setTrending(trendData);
      setLatest(latestData);
      setCategories(catsData);
      setContinueReading(crData);
      setTopRequests(reqsData);
    } catch (err: any) {
      setError(err?.message || 'হোমপেজের তথ্য লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  const handleVoteToggle = async (req: BookRequest) => {
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const previousVoted = req.i_voted;
    const previousCount = req.vote_count;

    setTopRequests((prev) =>
      prev.map((item) => {
        if (item.id === req.id) {
          return {
            ...item,
            i_voted: !previousVoted,
            vote_count: previousVoted ? Math.max(0, previousCount - 1) : previousCount + 1,
          };
        }
        return item;
      })
    );

    try {
      if (previousVoted) {
        await unvoteRequest(req.id, user.id);
      } else {
        await voteRequest(req.id, user.id);
      }
    } catch (err) {
      setTopRequests((prev) =>
        prev.map((item) => {
          if (item.id === req.id) {
            return {
              ...item,
              i_voted: previousVoted,
              vote_count: previousCount,
            };
          }
          return item;
        })
      );
    }
  };

  useEffect(() => {
    loadData();
    const handleBooksChanged = () => loadData();
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
  }, [user?.id]);

  if (error) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8">
        <ErrorState message={error} onRetry={loadData} />
      </div>
    );
  }

  const primaryFeatured = featured[0];

  return (
    <div className="flex flex-col gap-8 pb-16 sm:pb-12">
      {/* 1. Hero Spotlight Section */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[var(--brand-900)]/8 via-neutral-100/40 to-transparent dark:from-[var(--brand-950)]/30 dark:via-neutral-900/40 dark:to-transparent border-b border-neutral-200/60 dark:border-neutral-800/60 py-8 sm:py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left Content */}
            <div className="lg:col-span-7 flex flex-col gap-4">
              <span className="text-xs font-semibold tracking-wider text-[var(--brand-700)] dark:text-[var(--brand-200)] uppercase">
                {bn.app.tagline}
              </span>
              <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold text-neutral-950 dark:text-neutral-50 tracking-tight leading-tight [text-wrap:balance]">
                {bn.home.heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-xl">
                {bn.home.heroDesc}
              </p>
              
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button
                  size="md"
                  variant="primary"
                  onClick={onNavigateToBrowse}
                  icon={
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  }
                >
                  বই খুঁজুন
                </Button>
                {primaryFeatured && (
                  <Button
                    size="md"
                    variant="secondary"
                    onClick={() => onSelectBook(primaryFeatured)}
                  >
                    নির্বাচিত বই পড়ুন
                  </Button>
                )}
              </div>
            </div>

            {/* Right: Featured Book Banner Card */}
            {primaryFeatured && (
              <div className="lg:col-span-5 flex justify-center lg:justify-end">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectBook(primaryFeatured)}
                  className="w-full max-w-sm p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-md flex gap-4 cursor-pointer hover:shadow-lg transition-all touch-press"
                >
                  <div className="w-28 sm:w-32 aspect-[2/3] shrink-0 rounded-xl overflow-hidden bg-gradient-to-br from-[var(--brand-900)] via-[var(--brand-800)] to-slate-950 text-white flex flex-col justify-between p-2 shadow-xs">
                    <span className="text-[10px] text-white/70">নির্বাচিত</span>
                    <div className="text-3xl font-serif text-center font-bold">
                      {primaryFeatured.title.charAt(0)}
                    </div>
                    <span className="text-[10px] line-clamp-1 text-white/80">
                      {primaryFeatured.title}
                    </span>
                  </div>
                  <div className="flex flex-col justify-between py-1">
                    <div>
                      <span className="text-xs text-[var(--brand-600)] dark:text-[var(--brand-200)] font-medium">
                        {primaryFeatured.category}
                      </span>
                      <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 line-clamp-2 mt-0.5">
                        {primaryFeatured.title}
                      </h3>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
                        {primaryFeatured.author}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-neutral-500 mt-3">
                      <span className="text-amber-500">★ {formatNumber(primaryFeatured.rating_avg.toFixed(1), bengaliDigits)}</span>
                      <span>·</span>
                      <span>{formatNumber(primaryFeatured.pages || 0, bengaliDigits)} পৃষ্ঠা</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col gap-10 w-full">
        {/* 2. Continue Reading Strip (if available) */}
        {continueReading.length > 0 && (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100">
                {bn.home.continueReading}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {continueReading.map((item) => (
                <div
                  key={item.book_id}
                  onClick={() => {
                    const matchedBook = featured.concat(trending, latest).find(b => b.id === item.book_id) || {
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
                    onOpenReader(matchedBook as Book, item.last_page);
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs cursor-pointer hover:border-[var(--brand-600)]/40 transition-colors touch-press"
                >
                  <div className="w-12 h-16 rounded-lg bg-[var(--brand-900)] text-white flex items-center justify-center font-bold font-serif text-lg shrink-0">
                    {item.title.charAt(0)}
                  </div>
                  <div className="flex flex-col flex-1 min-w-0">
                    <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {item.title}
                    </h4>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                      {item.author}
                    </p>
                    <div className="flex items-center justify-between text-xs text-[var(--brand-700)] dark:text-[var(--brand-300)] mt-1">
                      <span>পৃষ্ঠা: {formatNumber(item.last_page, bengaliDigits)}</span>
                      <span className="font-medium hover:underline">পড়ুন →</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 3. Categories Quick Strip */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100">
              {bn.home.categories}
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {categories.slice(0, 8).map((cat) => (
              <button
                key={cat.slug}
                onClick={() => onNavigateToCategory(cat.name)}
                className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 hover:border-[var(--brand-600)]/40 text-left transition-colors touch-press shadow-2xs"
              >
                <div className="flex flex-col min-w-0 pr-1">
                  <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                    {cat.name}
                  </span>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    {formatNumber(cat.book_count || 0, bengaliDigits)} {bn.home.bookCountSuffix}
                  </span>
                </div>
                <span className="text-neutral-400 text-sm">→</span>
              </button>
            ))}
          </div>
        </section>

        {/* 4. Demand & Voting Preview (top_requests limit 2) */}
        {topRequests.length > 0 && (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100">
                  {bn.demand.title}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {bn.demand.subtitle}
                </p>
              </div>
              <button
                onClick={() => {
                  window.location.hash = '#/demand';
                }}
                className="text-xs sm:text-sm font-medium text-[var(--brand-600)] dark:text-[var(--brand-300)] hover:underline min-h-[44px] flex items-center shrink-0"
              >
                {bn.demand.newRequestBtn} →
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {topRequests.map((req, idx) => {
                const isTop = idx === 0 && req.vote_count > 0;
                return (
                  <div
                    key={req.id}
                    className={`p-4 rounded-xl bg-white dark:bg-neutral-900 border transition-all flex items-center justify-between gap-3 ${
                      isTop
                        ? 'border-[var(--brand)] shadow-xs'
                        : 'border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="flex flex-col min-w-0 flex-1 pr-2">
                      <div className="flex items-center gap-2 mb-1">
                        {isTop && (
                          <span className="text-[10px] font-bold text-[var(--brand)] bg-[var(--brand-50)] dark:bg-[var(--brand-950)] px-1.5 py-0.5 rounded">
                            {bn.demand.topBadge}
                          </span>
                        )}
                        {req.category_name && (
                          <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                            {req.category_name}
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-bold text-neutral-900 dark:text-neutral-100 line-clamp-1">
                        {req.title}
                      </h4>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5 truncate">
                        লেখক: {req.author}
                      </p>
                    </div>

                    <div className="shrink-0">
                      <VoteButton
                        count={req.vote_count}
                        iVoted={!!req.i_voted}
                        onToggle={() => handleVoteToggle(req)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 5. Trending Books */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100">
                {bn.home.trending}
              </h2>
            </div>
            <button
              onClick={onNavigateToBrowse}
              className="text-xs sm:text-sm font-medium text-[var(--brand-600)] dark:text-[var(--brand-300)] hover:underline min-h-[44px] flex items-center"
            >
              {bn.home.viewAll} →
            </button>
          </div>

          {loading ? (
            <BookListSkeleton count={5} />
          ) : trending.length === 0 ? (
            <EmptyState description="কোনো জনপ্রিয় বই পাওয়া যায়নি" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
              {trending.map((book) => (
                <BookCard key={book.id} book={book} onClick={onSelectBook} />
              ))}
            </div>
          )}
        </section>

        {/* 5. Latest Additions */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100">
              {bn.home.latest}
            </h2>
            <button
              onClick={onNavigateToBrowse}
              className="text-xs sm:text-sm font-medium text-[var(--brand-600)] dark:text-[var(--brand-300)] hover:underline min-h-[44px] flex items-center"
            >
              {bn.home.viewAll} →
            </button>
          </div>

          {loading ? (
            <BookListSkeleton count={5} />
          ) : latest.length === 0 ? (
            <EmptyState description="কোনো নতুন বই পাওয়া যায়নি" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
              {latest.map((book) => (
                <BookCard key={book.id} book={book} onClick={onSelectBook} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
