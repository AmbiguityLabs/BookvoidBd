import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Book, Category, BookRequest } from '../../types';
import { getCategories, getRecentlyAddedBooks, getTopRequests } from '../../api/supabase';
import { useI18n } from '../../context/I18nContext';
import { BookCard } from '../ui/BookCard';
import { BookCardSkeleton, BookOpeningLoader } from '../ui/States';

interface HomeScreenProps {
  onSelectBook: (book: Book) => void;
  onNavigateToCategory: (category: string) => void;
  onNavigateToBrowse: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectBook,
  onNavigateToCategory,
  onNavigateToBrowse,
}) => {
  const { t, formatNumber, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;

  // Category Shelves
  const [chips, setChips] = useState<Category[]>([]);
  const [chipsLoading, setChipsLoading] = useState<boolean>(true);
  const [chipsError, setChipsError] = useState<string | null>(null);

  // Top Demands / Book Requests
  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);

  // Recently Added Books
  const [latestBooks, setLatestBooks] = useState<Book[]>([]);
  const [latestLoading, setLatestLoading] = useState<boolean>(true);
  const [latestError, setLatestError] = useState<string | null>(null);

  // Class-wise / Academic Categories
  const [classBooks, setClassBooks] = useState<Category[]>([]);
  const [classLoading, setClassLoading] = useState<boolean>(true);
  const [classError, setClassError] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setChipsLoading(true);
    setClassLoading(true);
    setChipsError(null);
    setClassError(null);

    try {
      const allCategories = await getCategories();

      const topLevel = allCategories.filter(
        (c) => c.parent_id === null || c.parent_id === undefined
      );
      setChips(topLevel);

      const classParent = allCategories.find((c) => c.slug === 'class-books');
      if (classParent && classParent.id) {
        const children = allCategories.filter((c) => c.parent_id === classParent.id);
        setClassBooks(children);
      } else {
        setClassBooks([]);
      }
    } catch (err) {
      console.warn('Categories load error:', err);
      setChipsError(langRef.current === 'bn' ? 'ক্যাটাগরি তালিকা লোড করা যায়নি।' : 'Could not load categories.');
      setClassError(langRef.current === 'bn' ? 'শ্রেণিভিত্তিক তালিকা লোড করা যায়নি।' : 'Could not load academic levels.');
    } finally {
      setChipsLoading(false);
      setClassLoading(false);
    }
  }, []);

  const loadTopRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(null);

    try {
      const data = await getTopRequests({ status: 'open', sort: 'votes', limit: 3, offset: 0 });
      setRequests(data);
    } catch (err) {
      console.warn('Top requests fetch error:', err);
      setRequestsError(langRef.current === 'bn' ? 'চাহিদার তালিকা লোড করতে সমস্যা হয়েছে।' : 'Could not load requests.');
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  const loadNewestBooks = useCallback(async () => {
    setLatestLoading(true);
    setLatestError(null);

    try {
      const data = await getRecentlyAddedBooks(8);
      setLatestBooks(data);
    } catch (err) {
      console.warn('Newest books fetch error:', err);
      setLatestError(langRef.current === 'bn' ? 'নতুন সংযোজিত বই লোড করা যায়নি।' : 'Could not load recent books.');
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

    const handleRefetch = () => {
      fetchAllData();
    };

    window.addEventListener('ebookbd:books_changed', handleRefetch);

    return () => {
      window.removeEventListener('ebookbd:books_changed', handleRefetch);
    };
  }, [fetchAllData]);

  const handleCategoryClick = (catName?: string) => {
    if (catName) {
      onNavigateToCategory(catName);
    } else {
      onNavigateToBrowse();
    }
  };

  const handleSearchFieldClick = () => {
    onNavigateToBrowse();
  };

  return (
    <div className="w-full bg-[var(--bg)] text-[var(--ink)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24 sm:pb-16 flex flex-col gap-8">

        {/* Editorial Masthead & Catalog Search */}
        <section aria-label="Catalog Introduction" className="border-b border-[var(--line)] pb-7 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-4xl font-display font-bold tracking-tight text-[var(--ink)] leading-[1.2]">
              {lang === 'bn'
                ? 'বাংলা ও বিশ্বসাহিত্যের উন্মুক্ত গ্রন্থাগার'
                : 'An Open Archive for Bengali & Literary Volumes'}
            </h1>
          </div>

          <button
            type="button"
            onClick={handleSearchFieldClick}
            className="group w-full lg:w-[380px] min-h-[46px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] flex items-center gap-3 text-[var(--muted)] transition-colors text-left shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press"
          >
            <svg
              className="w-4 h-4 text-[var(--muted)] group-hover:text-[var(--brand)] transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-6 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <span className="text-sm truncate">
              {t.home.heroSearchPlaceholder}
            </span>
          </button>
        </section>

        {/* Category Shelves Bar */}
        <section aria-label="Category Navigation" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[var(--muted)]">
              {t.home.categories}
            </h2>
            <button
              type="button"
              onClick={() => handleCategoryClick()}
              className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
            >
              <span>{t.home.viewAll}</span>
              <span className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true">→</span>
            </button>
          </div>

          {chipsLoading ? (
            <div className="flex items-center gap-2 overflow-x-auto py-1 no-scrollbar select-none">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-9 w-24 rounded-lg bg-[var(--surface-subtle)] shimmer-paper shrink-0"
                />
              ))}
            </div>
          ) : chipsError ? (
            <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-xs">
              <span className="text-[var(--danger)]">{chipsError}</span>
              <button
                type="button"
                onClick={loadCategories}
                className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
              >
                {t.states.retry}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 overflow-x-auto py-0.5 no-scrollbar scroll-smooth">
              <button
                type="button"
                onClick={() => handleCategoryClick()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-pointer"
              >
                {lang === 'bn' ? 'সকল বই' : 'All Volumes'}
              </button>

              {chips.map((cat) => (
                <button
                  key={cat.id || cat.slug}
                  type="button"
                  onClick={() => handleCategoryClick(cat.name)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-pointer"
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Main Catalog Grid & Community Demands Rail */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">

          {/* Main Area: Recently Added Books & Curriculums */}
          <div className="lg:col-span-8 flex flex-col gap-10">

            {/* Section: Recently Added */}
            <section aria-labelledby="section-newest" className="flex flex-col gap-5">
              <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-3">
                <h2
                  id="section-newest"
                  className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] tracking-tight"
                >
                  {t.home.latest}
                </h2>
                <a
                  href="#/browse?sort=newest"
                  className="text-xs sm:text-sm font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
                >
                  {t.home.viewAll} →
                </a>
              </div>

              {latestLoading ? (
                <div className="relative py-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5 opacity-35 pointer-events-none" aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                      <BookCardSkeleton key={i} />
                    ))}
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="p-5 rounded-2xl bg-[var(--surface)]/85 backdrop-blur-xs border border-[var(--line)] shadow-elevated">
                      <BookOpeningLoader size="md" />
                    </div>
                  </div>
                </div>
              ) : latestError ? (
                <div className="p-6 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex flex-col items-center justify-center text-center gap-3">
                  <p className="text-sm text-[var(--danger)]">{latestError}</p>
                  <button
                    type="button"
                    onClick={loadNewestBooks}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    {t.states.retry}
                  </button>
                </div>
              ) : latestBooks.length === 0 ? (
                <div className="p-10 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-center flex flex-col items-center justify-center gap-2">
                  <p className="text-sm font-medium text-[var(--muted)]">
                    {lang === 'bn' ? 'এখনো কোনো বই যোগ হয়নি।' : 'No books have been published yet.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5 items-start">
                  {latestBooks.map((book, index) => (
                    <BookCard
                      key={book.id}
                      book={book}
                      onClick={onSelectBook}
                      priority={index < 4}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Section: Academic Levels / Class-Wise */}
            {(!classLoading && classBooks.length > 0) || classLoading || classError ? (
              <section aria-labelledby="section-classes" className="flex flex-col gap-4">
                <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-3">
                  <h2
                    id="section-classes"
                    className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] tracking-tight"
                  >
                    {lang === 'bn' ? 'শ্রেণি ও পরীক্ষার প্রস্তুতি' : 'Academic & Exam Curriculums'}
                  </h2>
                </div>

                {classLoading ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="h-16 rounded-xl bg-[var(--surface)] border border-[var(--line)] shimmer-paper"
                      />
                    ))}
                  </div>
                ) : classError ? (
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-xs">
                    <span className="text-[var(--danger)]">{classError}</span>
                    <button
                      type="button"
                      onClick={loadCategories}
                      className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      {t.states.retry}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {classBooks.map((cat) => (
                      <button
                        key={cat.id || cat.slug}
                        type="button"
                        onClick={() => handleCategoryClick(cat.name)}
                        className="min-h-[56px] px-4 py-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] text-left transition-colors flex items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press group cursor-pointer"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-semibold text-[var(--ink)] truncate group-hover:text-[var(--brand)] transition-colors">
                            {cat.name}
                          </span>
                          <span className="text-xs text-[var(--muted)] tabular-nums">
                            {formatNumber(cat.book_count || 0)} {t.home.bookCountSuffix}
                          </span>
                        </div>
                        <span className="text-sm text-[var(--muted)] group-hover:text-[var(--brand)] group-hover:translate-x-0.5 transition-all shrink-0" aria-hidden="true">
                          →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>

          {/* Side Column: Community Demands & Contribution */}
          <aside className="lg:col-span-4 flex flex-col gap-6">

            {/* Top Demands List (Single surface, hairline dividers, zero nested cards) */}
            <div className="rounded-xl bg-[var(--surface)] border border-[var(--line)] p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-3">
                <h3 className="text-lg font-display font-bold text-[var(--ink)] tracking-tight">
                  {t.demand.title}
                </h3>
                <a
                  href="#/demand"
                  className="text-xs font-semibold text-[var(--vote)] hover:underline whitespace-nowrap"
                >
                  {t.home.viewAll} →
                </a>
              </div>

              {requestsLoading ? (
                <div className="py-6 flex items-center justify-center">
                  <BookOpeningLoader size="sm" />
                </div>
              ) : requestsError ? (
                <div className="p-3 rounded-lg bg-[var(--surface-subtle)] text-xs text-[var(--danger)]">
                  {requestsError}
                </div>
              ) : requests.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--muted)]">
                  {t.demand.emptyTitle}
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line)]">
                  {requests.map((req, idx) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-3 group"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums pt-0.5 shrink-0">
                          {formatNumber(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="flex flex-col min-w-0">
                          <h4 className="text-sm font-semibold text-[var(--ink)] line-clamp-1 group-hover:text-[var(--brand)] transition-colors">
                            {req.title}
                          </h4>
                          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] truncate mt-0.5">
                            {req.author && <span className="truncate">{req.author}</span>}
                            {req.author && idx === 0 && <span aria-hidden="true">·</span>}
                            {idx === 0 && (
                              <span className="text-[11px] font-medium text-[var(--vote)] shrink-0">
                                {t.demand.topBadge}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 text-xs font-semibold text-[var(--vote)] tabular-nums shrink-0 pt-0.5">
                        <svg className="w-3.5 h-3.5 transition-transform duration-150 group-hover:-translate-y-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M5 15l7-7 7 7" />
                        </svg>
                        <span>{formatNumber(req.vote_count)}</span>
                      </div>
                    </a>
                  ))}
                </div>
              )}

              <a
                href="#/demand"
                className="group w-full min-h-[40px] py-2 px-4 rounded-lg text-xs font-semibold bg-[var(--vote-bg)] text-[var(--vote)] border border-[var(--vote)]/20 text-center hover:bg-[var(--vote)] hover:text-white transition-colors flex items-center justify-center gap-1.5 touch-press"
              >
                <svg className="w-3.5 h-3.5 transition-transform duration-200 group-hover:rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
                </svg>
                <span>{t.demand.newRequestBtn}</span>
              </a>
            </div>

            {/* Grounded Editorial Contribution Action */}
            <a
              href="#/upload"
              className="rounded-xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] p-4 sm:p-5 flex items-center justify-between gap-3 transition-colors group touch-press"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-lg bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5">
                  <svg className="w-4 h-4 transition-transform duration-200 group-hover:-translate-y-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                </span>
                <span className="text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                  {lang === 'bn' ? 'নতুন বই আপলোড করুন' : 'Contribute a Book'}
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
