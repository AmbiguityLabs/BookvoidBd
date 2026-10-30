/**
 * Home Screen for e-bookBd
 * Redesigned with softer literary aesthetics, animated assets, and English default.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Book, Category, BookRequest } from '../../types';
import { supabase, getCategories } from '../../api/supabase';
import { cached } from '../../api/cache';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { CircularLoader, BookCardSkeleton } from '../ui/States';

interface HomeScreenProps {
  onSelectBook: (book: Book) => void;
  onNavigateToCategory: (category: string) => void;
  onNavigateToBrowse: () => void;
}

interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectBook,
  onNavigateToBrowse,
}) => {
  const { user } = useAuth();
  const uid = user?.id;
  const { t, formatNumber, formatDate, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;

  // Notifications State
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifsLoading, setNotifsLoading] = useState<boolean>(false);

  // Category Chips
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

  // Unread notifications
  const fetchUnreadCount = useCallback(async () => {
    if (!uid) {
      setUnreadCount(0);
      return;
    }
    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', uid)
        .eq('is_read', false);

      if (!error && count !== null) {
        setUnreadCount(count);
      }
    } catch (err) {
      console.warn('Unread notifications fetch exception:', err);
    }
  }, [uid]);

  // Separate effect for unread count so auth changes do not trigger books/categories refetch
  useEffect(() => {
    fetchUnreadCount();
  }, [fetchUnreadCount]);

  const loadNotifications = async () => {
    if (!user) return;
    setNotifsLoading(true);
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) throw error;
      setNotifications((data || []) as NotificationItem[]);
    } catch (err) {
      console.error('Load notifications error:', err);
    } finally {
      setNotifsLoading(false);
    }
  };

  const handleOpenNotifications = () => {
    setIsNotifOpen(true);
    loadNotifications();
  };

  const handleMarkAllRead = async () => {
    if (!user || notifications.length === 0) return;
    try {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user.id);

      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error('Mark notifications read error:', err);
    }
  };

  // Categories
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

  // Top Demands
  const loadTopRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(null);

    try {
      const data = await cached('home:requests', 60_000, async () => {
        const { data, error } = await supabase.rpc('top_requests', { p_limit: 3 });
        if (error) throw error;
        return (data || []) as BookRequest[];
      });
      setRequests(data);
    } catch (err) {
      console.warn('Top requests fetch error:', err);
      setRequestsError(langRef.current === 'bn' ? 'চাহিদার তালিকা লোড করতে সমস্যা হয়েছে।' : 'Could not load requests.');
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  // Newest Books
  const loadNewestBooks = useCallback(async () => {
    setLatestLoading(true);
    setLatestError(null);

    try {
      const data = await cached('home:newest', 60_000, async () => {
        const { data, error } = await supabase.rpc('search_books', {
          p_sort: 'newest',
          p_limit: 6,
        });

        if (error) throw error;
        return (data || []) as Book[];
      });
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

  const handleCategoryClick = (catId?: number) => {
    if (catId) {
      window.location.hash = `#/browse?cat=${catId}`;
    } else {
      window.location.hash = '#/browse';
    }
  };

  const handleSearchFieldClick = () => {
    if (onNavigateToBrowse) {
      onNavigateToBrowse();
    } else {
      window.location.hash = '#/browse';
    }
  };

  return (
    <div className="w-full min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-28 sm:pb-20 flex flex-col gap-6 sm:gap-8">

        {/* Search Bar */}
        <section aria-label="Search Catalog" className="w-full">
          <div
            role="button"
            tabIndex={0}
            onClick={handleSearchFieldClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSearchFieldClick();
              }
            }}
            className="w-full h-12 sm:h-14 px-4 sm:px-5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-[var(--muted)] cursor-pointer select-none hover:border-[var(--brand)] transition-colors shadow-2xs group focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <svg
                className="w-5 h-5 text-[var(--muted)] group-hover:text-[var(--brand)] transition-colors shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.2"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <span className="text-sm font-normal truncate">
                {t.home.heroSearchPlaceholder}
              </span>
            </div>

            <div className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--bg)] border border-[var(--line)] text-[10px] font-mono text-[var(--muted)] shrink-0">
              <span>⌘K</span>
            </div>
          </div>
        </section>

        {/* 2. Category Shelves (Top-Level Categories) */}
        <section aria-label="Category Navigation" className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
              {t.home.categories}
            </h2>
            <button
              onClick={() => handleCategoryClick()}
              className="text-xs font-semibold text-[var(--brand)] hover:underline"
            >
              {t.home.viewAll} →
            </button>
          </div>

          {chipsLoading ? (
            <div className="flex items-center gap-2 overflow-x-auto py-1 no-scrollbar select-none">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] shrink-0 text-xs text-[var(--muted)] shadow-2xs">
                <CircularLoader size="xs" strokeWidth={2} className="text-[var(--brand)] shrink-0" />
                <span className="font-medium">{lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}</span>
              </div>
              {[1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-10 w-28 rounded-xl bg-[var(--surface)] border border-[var(--line)] animate-pulse shrink-0"
                />
              ))}
            </div>
          ) : chipsError ? (
            <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-xs">
              <span className="text-[var(--danger)]">{chipsError}</span>
              <button
                type="button"
                onClick={loadCategories}
                className="text-xs font-semibold text-[var(--brand)] hover:underline"
              >
                {t.states.retry}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 overflow-x-auto py-1 no-scrollbar scroll-smooth">
              {/* "All" Shelf */}
              <button
                type="button"
                onClick={() => handleCategoryClick()}
                className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap bg-[var(--brand)] text-[var(--brand-ink)] shadow-xs hover:opacity-95 transition-all shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press"
              >
                {lang === 'bn' ? 'সকল বই' : 'All Volumes'}
              </button>

              {/* Dynamic Categories */}
              {chips.map((cat) => (
                <button
                  key={cat.id || cat.slug}
                  type="button"
                  onClick={() => handleCategoryClick(cat.id)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-medium whitespace-nowrap bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:border-[var(--brand)]/60 hover:text-[var(--brand)] transition-all shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press"
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 3. Main Catalog Grid (Recently Added Books) & Community Demands Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Main Area: Recently Added Books (8 cols on desktop) */}
          <div className="lg:col-span-8 flex flex-col gap-8 order-1 lg:order-1">

            {/* Section: Recently Added */}
            <section aria-labelledby="section-newest" className="flex flex-col gap-4">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-[var(--brand)]" />
                  <h2
                    id="section-newest"
                    className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
                  >
                    {t.home.latest}
                  </h2>
                </div>
                <a
                  href="#/browse?sort=newest"
                  className="text-xs sm:text-sm font-semibold text-[var(--brand)] hover:underline flex items-center gap-1"
                >
                  <span>{t.home.viewAll}</span>
                  <span>→</span>
                </a>
              </div>

              {latestLoading ? (
                <div className="flex flex-col gap-4 animate-fade-in">
                  {/* Circular standard loader alongside the skeleton book cards */}
                  <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs w-fit select-none">
                    <CircularLoader size="sm" strokeWidth={2} className="text-[var(--brand)] shrink-0" />
                    <span className="text-xs font-medium text-[var(--muted)]">
                      {lang === 'bn' ? 'নতুন প্রকাশিত বই লোড হচ্ছে...' : 'Loading recent catalog volumes...'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <BookCardSkeleton key={i} />
                    ))}
                  </div>
                </div>
              ) : latestError ? (
                <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--line)] flex flex-col items-center justify-center text-center gap-2">
                  <p className="text-sm text-[var(--danger)]">{latestError}</p>
                  <button
                    type="button"
                    onClick={loadNewestBooks}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity"
                  >
                    {t.states.retry}
                  </button>
                </div>
              ) : latestBooks.length === 0 ? (
                <div className="p-10 rounded-2xl bg-[var(--surface)] border border-[var(--line)] text-center flex flex-col items-center justify-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--muted)]">
                    📖
                  </div>
                  <p className="text-sm font-medium text-[var(--muted)]">
                    {lang === 'bn' ? 'এখনো কোনো বই যোগ হয়নি।' : 'No books have been published yet.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 items-start">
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
                <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    <h2
                      id="section-classes"
                      className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
                    >
                      {lang === 'bn' ? 'শ্রেণি ও পরীক্ষার প্রস্তুতি' : 'Academic & Exam Curriculums'}
                    </h2>
                  </div>
                </div>

                {classLoading ? (
                  <div className="flex flex-col gap-3 animate-fade-in">
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] w-fit text-xs text-[var(--muted)] shadow-2xs select-none">
                      <CircularLoader size="xs" strokeWidth={2} className="text-amber-500 shrink-0" />
                      <span className="font-medium">{lang === 'bn' ? 'পাঠ্যক্রমের তালিকা লোড হচ্ছে...' : 'Loading curriculums...'}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {[1, 2, 3, 4].map((i) => (
                        <div
                          key={i}
                          className="h-16 rounded-xl bg-[var(--surface)] border border-[var(--line)] p-3 animate-pulse"
                        />
                      ))}
                    </div>
                  </div>
                ) : classError ? (
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-xs">
                    <span className="text-[var(--danger)]">{classError}</span>
                    <button
                      type="button"
                      onClick={loadCategories}
                      className="text-xs font-semibold text-[var(--brand)] hover:underline"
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
                        onClick={() => handleCategoryClick(cat.id)}
                        className="min-h-[56px] p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)]/60 text-left transition-all duration-200 flex items-center justify-between gap-3 shadow-2xs hover:shadow-sm focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press group"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-semibold text-[var(--ink)] truncate group-hover:text-[var(--brand)] transition-colors">
                            {cat.name}
                          </span>
                          <span className="text-xs text-[var(--muted)]">
                            {formatNumber(cat.book_count || 0)} {t.home.bookCountSuffix}
                          </span>
                        </div>
                        <div className="w-7 h-7 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--muted)] group-hover:text-[var(--brand)] group-hover:bg-[var(--brand)]/10 transition-colors shrink-0">
                          <svg
                            className="w-4 h-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 5l7 7-7 7" />
                          </svg>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>

          {/* Side Column: Community Demands & Requests (4 cols on desktop) */}
          <aside className="lg:col-span-4 flex flex-col gap-6 order-2 lg:order-2">
            
            {/* Top Demands Card */}
            <div className="rounded-3xl bg-[var(--surface)] border border-[var(--line)] p-5 sm:p-6 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--vote)]" />
                  <h3 className="text-base font-display font-bold text-[var(--ink)] tracking-tight">
                    {t.demand.title}
                  </h3>
                </div>
                <a
                  href="#/demand"
                  className="text-xs font-semibold text-[var(--vote)] hover:underline"
                >
                  {t.home.viewAll} →
                </a>
              </div>

              <p className="text-xs text-[var(--muted)] leading-relaxed">
                {t.demand.subtitle}
              </p>

              {requestsLoading ? (
                <div className="flex flex-col gap-3">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-20 rounded-xl bg-[var(--surface-subtle)] animate-pulse"
                    />
                  ))}
                </div>
              ) : requestsError ? (
                <div className="p-3 rounded-xl bg-[var(--surface-subtle)] text-xs text-[var(--danger)]">
                  {requestsError}
                </div>
              ) : requests.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--surface-subtle)] text-center text-xs text-[var(--muted)]">
                  {t.demand.emptyTitle}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {requests.map((req, idx) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--line)] flex items-start justify-between gap-3 transition-colors hover:border-[var(--vote)]/40"
                    >
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="text-[10px] font-mono font-bold text-[var(--vote)]">
                            #{idx + 1}
                          </span>
                          {idx === 0 && (
                            <span className="text-[9px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 px-1.5 py-0.2 rounded">
                              {t.demand.topBadge}
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-semibold text-[var(--ink)] line-clamp-1">
                          {req.title}
                        </h4>
                        {req.author && (
                          <p className="text-[11px] text-[var(--muted)] truncate">
                            {req.author}
                          </p>
                        )}
                      </div>

                      {/* Vote Count indicator */}
                      <div className="flex flex-col items-center justify-center px-2 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] shrink-0 min-w-[44px]">
                        <svg className="w-3.5 h-3.5 text-[var(--vote)]" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z" clipRule="evenodd" />
                        </svg>
                        <span className="text-xs font-mono font-bold text-[var(--ink)]">
                          {formatNumber(req.vote_count)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <a
                href="#/demand"
                className="w-full py-2.5 rounded-xl text-xs font-semibold bg-[var(--vote-bg)] text-[var(--vote)] border border-[var(--vote)]/20 text-center hover:bg-[var(--vote)] hover:text-white transition-colors duration-200 touch-press"
              >
                + {t.demand.newRequestBtn}
              </a>
            </div>

            {/* Quick Reader Notice / Open Knowledge Note */}
            <div className="rounded-3xl bg-gradient-to-br from-[var(--brand)]/10 via-[var(--surface)] to-[var(--surface)] border border-[var(--brand)]/20 p-5 sm:p-6 shadow-sm flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <span className="text-lg">🌿</span>
                <h4 className="text-sm font-display font-bold text-[var(--ink)]">
                  {lang === 'bn' ? 'মুক্ত জ্ঞান ও গবেষণা' : 'Open Knowledge for Everyone'}
                </h4>
              </div>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                {lang === 'bn'
                  ? 'ই-বুকবিডি বাংলা ভাষাভাষী গবেষক, শিক্ষার্থী ও পাঠকদের জন্য একটি উন্মুক্ত ভাণ্ডার। আপনার কোনো বিরল প্রকাশনা থাকলে আপলোড করে সাহায্য করুন।'
                  : 'e-bookBd is a dedicated digital sanctuary for researchers, students, and readers worldwide. Have rare or open-access volumes? Share them with the community.'}
              </p>
            </div>
          </aside>
        </div>

      </div>

      {/* Notifications Modal */}
      {isNotifOpen && (
        <Modal
          isOpen={isNotifOpen}
          onClose={() => setIsNotifOpen(false)}
          title={t.nav.notifications}
        >
          <div className="flex flex-col gap-4 max-h-[70vh] overflow-y-auto pr-1">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
              <span className="text-xs text-[var(--muted)]">
                {unreadCount > 0
                  ? `${formatNumber(unreadCount)} ${lang === 'bn' ? 'টি অপঠিত' : 'unread'}`
                  : lang === 'bn' ? 'সব পড়া হয়েছে' : 'All caught up'}
              </span>
              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-[var(--brand)] hover:underline"
                >
                  {lang === 'bn' ? 'সব পড়া হিসেবে চিহ্নিত করুন' : 'Mark all as read'}
                </button>
              )}
            </div>

            {notifsLoading ? (
              <div className="flex flex-col gap-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-[var(--surface-subtle)] animate-pulse" />
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--muted)]">
                {lang === 'bn' ? 'কোনো নোটিফিকেশন নেই' : 'No notifications yet'}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-3 rounded-xl border transition-colors ${
                      n.is_read
                        ? 'bg-[var(--surface)] border-[var(--line)] text-[var(--muted)]'
                        : 'bg-[var(--brand)]/5 border-[var(--brand)]/30 text-[var(--ink)] font-medium'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <h4 className="text-xs font-semibold">{n.title}</h4>
                      <span className="text-[10px] text-[var(--text-muted)] shrink-0 font-mono">
                        {formatDate(n.created_at)}
                      </span>
                    </div>
                    {n.body && <p className="text-xs mt-1 leading-relaxed opacity-85">{n.body}</p>}
                    {n.link && (
                      <a
                        href={`#${n.link}`}
                        onClick={() => setIsNotifOpen(false)}
                        className="inline-block mt-2 text-xs font-semibold text-[var(--brand)] hover:underline"
                      >
                        {lang === 'bn' ? 'দেখুন →' : 'View volume →'}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
