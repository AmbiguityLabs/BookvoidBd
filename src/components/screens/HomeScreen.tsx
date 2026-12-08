import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Library,
  Search,
  Sparkles,
  Flame,
  GraduationCap,
  ChevronUp,
  Plus,
  Upload,
  RefreshCw,
  AlertTriangle,
  BookOpen,
} from 'lucide-react';
import type { Book, Category, BookRequest } from '../../types';
import { getCategories, getRecentlyAddedBooks, getTopRequests } from '../../api/supabase';
import { useI18n } from '../../context/I18nContext';
import { BookCard } from '../ui/BookCard';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import { BookCardSkeleton, BookOpeningLoader } from '../ui/States';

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
  const { t, formatNumber } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;

  const [chips, setChips] = useState<Category[]>([]);
  const [chipsLoading, setChipsLoading] = useState<boolean>(true);
  const [chipsError, setChipsError] = useState<boolean>(false);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [requestsError, setRequestsError] = useState<boolean>(false);

  const [latestBooks, setLatestBooks] = useState<Book[]>([]);
  const [latestLoading, setLatestLoading] = useState<boolean>(true);
  const [latestError, setLatestError] = useState<boolean>(false);

  const [classBooks, setClassBooks] = useState<Category[]>([]);
  const [classLoading, setClassLoading] = useState<boolean>(true);
  const [classError, setClassError] = useState<boolean>(false);

  const loadCategories = useCallback(async () => {
    setChipsLoading(true);
    setClassLoading(true);
    setChipsError(false);
    setClassError(false);

    try {
      const allCategories = await getCategories();
      const topLevel = allCategories.filter(
        (c) => c.parent_id === null || c.parent_id === undefined
      );
      setChips(topLevel);

      const classParent = allCategories.find((c) => c.slug === 'class-books');
      if (classParent && classParent.id) {
        setClassBooks(allCategories.filter((c) => c.parent_id === classParent.id));
      } else {
        setClassBooks([]);
      }
    } catch (err) {
      console.warn('Categories load error:', err);
      setChipsError(true);
      setClassError(true);
    } finally {
      setChipsLoading(false);
      setClassLoading(false);
    }
  }, []);

  const loadTopRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(false);
    try {
      const data = await getTopRequests({ status: 'open', sort: 'votes', limit: 3, offset: 0 });
      setRequests(data);
    } catch (err) {
      console.warn('Top requests fetch error:', err);
      setRequestsError(true);
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  const loadNewestBooks = useCallback(async () => {
    setLatestLoading(true);
    setLatestError(false);
    try {
      const data = await getRecentlyAddedBooks(8);
      setLatestBooks(data);
    } catch (err) {
      console.warn('Newest books fetch error:', err);
      setLatestError(true);
    } finally {
      setLatestLoading(false);
    }
  }, []);

  const fetchAllData = useCallback(() => {
    loadCategories();
    loadTopRequests();
    loadNewestBooks();
  }, [loadCategories, loadTopRequests, loadNewestBooks]);

  useEffect(() => {
    fetchAllData();
    const handleRefetch = () => fetchAllData();
    window.addEventListener('ebookbd:books_changed', handleRefetch);
    return () => window.removeEventListener('ebookbd:books_changed', handleRefetch);
  }, [fetchAllData]);

  const handleCategoryClick = (catName?: string) => {
    if (catName) onNavigateToCategory(catName);
    else onNavigateToBrowse();
  };

  return (
    <div className="w-full bg-[var(--bg)] text-[var(--ink)]">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-5 pb-22 sm:pb-12 flex flex-col gap-4 sm:gap-6">

        {/* Compact Above-the-Fold Search & Quick Title Row */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <AnimatedIcon icon={Library} motion="flutter" className="w-5 h-5 sm:w-6 sm:h-6 text-[var(--brand)]" />
            <h1 className="text-lg sm:text-2xl font-display font-bold tracking-tight text-[var(--ink)] truncate">
              {t.home.heroTitle}
            </h1>
          </div>

          <button
            type="button"
            onClick={onNavigateToBrowse}
            className="group w-full sm:w-[340px] lg:w-[380px] min-h-[40px] sm:min-h-[42px] px-4 rounded-full folio-blend border border-[var(--line)]/80 hover:border-[var(--brand)] flex items-center gap-2.5 text-[var(--muted)] transition-colors text-left shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press"
          >
            <AnimatedIcon icon={Search} motion="wiggle" hoverOnly className="w-4 h-4 text-[var(--muted)] group-hover:text-[var(--brand)]" />
            <span className="text-xs sm:text-sm truncate">
              {t.home.heroSearchPlaceholder}
            </span>
          </button>
        </section>

        {/* Horizontal One-Tap Category Bar */}
        <section aria-label={t.home.categories}>
          {chipsLoading ? (
            <div className="flex items-center gap-2 overflow-x-auto py-0.5 no-scrollbar select-none">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-8 w-20 rounded-full bg-[var(--surface-subtle)] shimmer-paper shrink-0"
                />
              ))}
            </div>
          ) : chipsError ? (
            <div className="p-2.5 folio-slice-sm folio-blend flex items-center justify-between gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[var(--danger)]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {t.home.errCategories}
              </span>
              <button
                type="button"
                onClick={loadCategories}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                {t.states.retry}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto py-0.5 no-scrollbar scroll-smooth">
              <button
                type="button"
                onClick={() => handleCategoryClick()}
                className="group inline-flex items-center gap-1.5 min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-pointer"
              >
                <AnimatedIcon icon={Sparkles} motion="pulse" className="w-3.5 h-3.5" />
                <span>{t.home.allBooks}</span>
              </button>

              {chips.map((cat) => (
                <button
                  key={cat.id || cat.slug}
                  type="button"
                  onClick={() => handleCategoryClick(cat.name)}
                  className="min-h-[34px] px-3.5 py-1 rounded-full text-xs font-medium whitespace-nowrap bg-[var(--surface)]/85 text-[var(--ink)] border border-[var(--line)]/75 hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-pointer"
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Main Book Grid & Compact Demands Rail */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">

          <div className="lg:col-span-8 flex flex-col gap-7">
            {/* Latest Books — Immediately visible above the fold */}
            <section aria-labelledby="section-newest" className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
                <h2
                  id="section-newest"
                  className="inline-flex items-center gap-2 text-base sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
                >
                  <AnimatedIcon icon={Sparkles} motion="float" className="w-4.5 h-4.5 text-[var(--brand)]" />
                  <span>{t.home.latest}</span>
                </h2>
                <a
                  href="#/browse?sort=newest"
                  className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
                >
                  {t.home.viewAll} →
                </a>
              </div>

              {latestLoading ? (
                <div className="relative py-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5 opacity-35 pointer-events-none" aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                      <BookCardSkeleton key={i} />
                    ))}
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="p-6 rounded-full folio-halo">
                      <BookOpeningLoader size="md" />
                    </div>
                  </div>
                </div>
              ) : latestError ? (
                <div className="p-5 folio-slice folio-blend flex flex-col items-center justify-center text-center gap-2.5">
                  <AnimatedIcon icon={AlertTriangle} motion="wiggle" className="w-6 h-6 text-[var(--danger)]" />
                  <p className="text-xs sm:text-sm text-[var(--danger)]">{t.home.errLatest}</p>
                  <button
                    type="button"
                    onClick={loadNewestBooks}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    {t.states.retry}
                  </button>
                </div>
              ) : latestBooks.length === 0 ? (
                <div className="p-8 folio-slice folio-blend text-center flex flex-col items-center justify-center gap-2">
                  <AnimatedIcon icon={BookOpen} motion="float" className="w-7 h-7 text-[var(--muted)]" />
                  <p className="text-sm font-medium text-[var(--muted)]">{t.home.emptyBooks}</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5 items-start">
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

            {/* Academic / Class-Wise */}
            {(!classLoading && classBooks.length > 0) || classLoading || classError ? (
              <section aria-labelledby="section-classes" className="flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
                  <h2
                    id="section-classes"
                    className="inline-flex items-center gap-2 text-base sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
                  >
                    <AnimatedIcon icon={GraduationCap} motion="float" className="w-4.5 h-4.5 text-[var(--brand)]" />
                    <span>{t.home.academic}</span>
                  </h2>
                </div>

                {classLoading ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="h-14 folio-leaf-sm folio-blend border border-[var(--line)]/65 shimmer-paper"
                      />
                    ))}
                  </div>
                ) : classError ? (
                  <div className="p-3 folio-slice-sm folio-blend flex items-center justify-between gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[var(--danger)]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {t.home.errAcademic}
                    </span>
                    <button
                      type="button"
                      onClick={loadCategories}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      {t.states.retry}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {classBooks.map((cat) => (
                      <button
                        key={cat.id || cat.slug}
                        type="button"
                        onClick={() => handleCategoryClick(cat.name)}
                        className="min-h-[50px] px-3.5 py-2.5 folio-leaf-sm folio-blend border border-[var(--line)]/70 hover:border-[var(--brand)] text-left transition-colors flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press group cursor-pointer"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs sm:text-sm font-semibold text-[var(--ink)] truncate group-hover:text-[var(--brand)] transition-colors">
                            {cat.name}
                          </span>
                          <span className="text-[11px] text-[var(--muted)] tabular-nums">
                            {formatNumber(cat.book_count || 0)} {t.home.bookCountSuffix}
                          </span>
                        </div>
                        <span className="text-xs text-[var(--muted)] group-hover:text-[var(--brand)] group-hover:translate-x-0.5 transition-all shrink-0" aria-hidden="true">
                          →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>

          {/* Side Column: Top Requests & Share PDF */}
          <aside className="lg:col-span-4 flex flex-col gap-4">
            <div className="folio-slice folio-blend p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[var(--line)]/75 pb-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-base font-display font-bold text-[var(--ink)] tracking-tight">
                  <AnimatedIcon icon={Flame} motion="pulse" className="w-4.5 h-4.5 text-[var(--vote)]" />
                  <span>{t.demand.title}</span>
                </h3>
                <a
                  href="#/demand"
                  className="text-xs font-semibold text-[var(--vote)] hover:underline whitespace-nowrap"
                >
                  {t.home.viewAll} →
                </a>
              </div>

              {requestsLoading ? (
                <div className="py-5 flex items-center justify-center">
                  <BookOpeningLoader size="sm" />
                </div>
              ) : requestsError ? (
                <div className="p-2.5 folio-slice-sm bg-[var(--surface-subtle)] text-xs text-[var(--danger)] inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {t.home.errRequests}
                </div>
              ) : requests.length === 0 ? (
                <div className="py-3 text-center text-xs text-[var(--muted)]">
                  {t.demand.emptyTitle}
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line)]/65">
                  {requests.map((req, idx) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="py-2.5 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2.5 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="text-[11px] font-mono font-semibold text-[var(--text-muted)] tabular-nums shrink-0">
                          {formatNumber(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="flex flex-col min-w-0">
                          <h4 className="text-xs sm:text-sm font-semibold text-[var(--ink)] line-clamp-1 group-hover:text-[var(--brand)] transition-colors">
                            {req.title}
                          </h4>
                          {req.author && (
                            <span className="text-[11px] text-[var(--muted)] truncate">
                              {req.author}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 text-xs font-semibold text-[var(--vote)] tabular-nums shrink-0">
                        <ChevronUp className="w-3.5 h-3.5 transition-transform duration-150 group-hover:-translate-y-0.5" aria-hidden="true" />
                        <span>{formatNumber(req.vote_count)}</span>
                      </div>
                    </a>
                  ))}
                </div>
              )}

              <a
                href="#/demand"
                className="group w-full min-h-[38px] py-1.5 px-4 rounded-full text-xs font-semibold bg-[var(--vote-bg)] text-[var(--vote)] text-center hover:bg-[var(--vote)] hover:text-white transition-colors flex items-center justify-center gap-1.5 touch-press"
              >
                <AnimatedIcon icon={Plus} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                <span>{t.demand.newRequestBtn}</span>
              </a>
            </div>

            <a
              href="#/upload"
              className="folio-slice-sm folio-blend hover:bg-[var(--surface)] p-3.5 sm:p-4 flex items-center justify-between gap-3 transition-colors group touch-press"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center shrink-0">
                  <AnimatedIcon icon={Upload} motion="float" className="w-4 h-4" />
                </span>
                <span className="text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                  {t.home.contributeCta}
                </span>
              </div>
              <span className="text-sm font-semibold text-[var(--brand)] group-hover:translate-x-1 transition-transform shrink-0" aria-hidden="true">
                →
              </span>
            </a>
          </aside>
        </div>

      </div>
    </div>
  );
};
