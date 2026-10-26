/**
 * Home Screen for e-bookBd
 * Mobile-first (390px), container up to 1200px on desktop.
 * Strictly uses global CSS variables (zero hard-coded colors) for full light/dark theme support.
 * RPC-driven data fetches, independent section loading, and event-based refetching.
 */

import React, { useState, useEffect, useCallback } from 'react';
import type { Book, Category, BookRequest } from '../../types';
import { supabase } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { BookCard } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { bn, formatNumber, formatDate } from '../../i18n/bn';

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
  onNavigateToCategory,
  onNavigateToBrowse,
}) => {
  const { user } = useAuth();
  const { bengaliDigits } = useTheme();

  // Top Bar Notification State
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifsLoading, setNotifsLoading] = useState<boolean>(false);

  // Section 3: Category Chips
  const [chips, setChips] = useState<Category[]>([]);
  const [chipsLoading, setChipsLoading] = useState<boolean>(true);
  const [chipsError, setChipsError] = useState<string | null>(null);

  // Section 4: Top Demands (সবচেয়ে বেশি চাওয়া বই)
  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);

  // Section 5: Recently Added Books (নতুন যোগ হয়েছে)
  const [latestBooks, setLatestBooks] = useState<Book[]>([]);
  const [latestLoading, setLatestLoading] = useState<boolean>(true);
  const [latestError, setLatestError] = useState<string | null>(null);

  // Section 6: Class-wise Categories (শ্রেণি অনুযায়ী)
  const [classBooks, setClassBooks] = useState<Category[]>([]);
  const [classLoading, setClassLoading] = useState<boolean>(true);
  const [classError, setClassError] = useState<string | null>(null);

  // 1. Fetch unread notifications count
  const fetchUnreadCount = useCallback(async () => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_read', false);

      if (error) {
        console.error('Fetch unread notifications count error:', error);
        return;
      }
      setUnreadCount(count ?? 0);
    } catch (err) {
      console.error('Unread notifications fetch exception:', err);
    }
  }, [user]);

  // Load notifications for modal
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

  // 3 & 6. Fetch Categories (Top-level chips & Class-books children)
  const loadCategories = useCallback(async () => {
    setChipsLoading(true);
    setClassLoading(true);
    setChipsError(null);
    setClassError(null);

    try {
      const { data, error } = await supabase
        .from('category_tree')
        .select('*')
        .order('sort_order', { ascending: true });

      if (error) {
        console.error('Fetch category_tree error:', error);
        throw error;
      }

      const allCategories = (data || []) as Category[];

      // Top-level categories: parent_id is null
      const topLevel = allCategories.filter(
        (c) => c.parent_id === null || c.parent_id === undefined
      );
      setChips(topLevel);

      // Section 6: Children of category with slug 'class-books'
      const classParent = allCategories.find((c) => c.slug === 'class-books');
      if (classParent && classParent.id) {
        const children = allCategories.filter((c) => c.parent_id === classParent.id);
        setClassBooks(children);
      } else {
        setClassBooks([]);
      }
    } catch (err) {
      console.error('Categories load error:', err);
      setChipsError('ক্যাটাগরি তালিকা লোড করা যায়নি।');
      setClassError('শ্রেণিভিত্তিক তালিকা লোড করা যায়নি।');
    } finally {
      setChipsLoading(false);
      setClassLoading(false);
    }
  }, []);

  // 4. Fetch Top Demands via RPC top_requests
  const loadTopRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(null);

    try {
      const { data, error } = await supabase.rpc('top_requests', { p_limit: 2 });
      if (error) {
        console.error('RPC top_requests error:', error);
        throw error;
      }
      setRequests((data || []) as BookRequest[]);
    } catch (err) {
      console.error('Top requests fetch error:', err);
      setRequestsError('চাহিদার তালিকা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  // 5. Fetch Newest Books via RPC search_books (Strictly no direct books table query)
  const loadNewestBooks = useCallback(async () => {
    setLatestLoading(true);
    setLatestError(null);

    try {
      const { data, error } = await supabase.rpc('search_books', {
        p_sort: 'newest',
        p_limit: 6,
      });

      if (error) {
        console.error('RPC search_books newest error:', error);
        throw error;
      }
      setLatestBooks((data || []) as Book[]);
    } catch (err) {
      console.error('Newest books fetch error:', err);
      setLatestError('নতুন সংযোজিত বই লোড করা যায়নি।');
    } finally {
      setLatestLoading(false);
    }
  }, []);

  // Combined fetch for initial load & refetching
  const fetchAllData = useCallback(() => {
    fetchUnreadCount();
    loadCategories();
    loadTopRequests();
    loadNewestBooks();
  }, [fetchUnreadCount, loadCategories, loadTopRequests, loadNewestBooks]);

  useEffect(() => {
    fetchAllData();

    // Event listeners to refetch when returning to the page or upon book updates
    const handleRefetch = () => {
      fetchAllData();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleRefetch();
      }
    };

    window.addEventListener('ebookbd:books_changed', handleRefetch);
    window.addEventListener('focus', handleRefetch);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('ebookbd:books_changed', handleRefetch);
      window.removeEventListener('focus', handleRefetch);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchAllData]);

  // Navigate to Browse screen with optional category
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
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-4 pb-24 sm:pb-16 flex flex-col gap-6">

        {/* 1. Top Bar: Wordmark & Notification Bell Button */}
        <header className="flex items-center justify-between min-h-[44px]">
          {/* "e-bookBd" Wordmark */}
          <div className="flex items-center gap-2.5 select-none">
            <div className="w-9 h-9 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] font-bold text-lg flex items-center justify-center shadow-xs">
              ই
            </div>
            <span className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink)]">
              e-bookBd
            </span>
          </div>

          {/* Notification Bell Button */}
          <button
            type="button"
            aria-label="নোটিফিকেশন"
            onClick={handleOpenNotifications}
            className="relative min-w-[44px] min-h-[44px] p-2.5 rounded-full text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)] transition-colors flex items-center justify-center focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
              />
            </svg>
            {user && unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center leading-none">
                {formatNumber(unreadCount, bengaliDigits)}
              </span>
            )}
          </button>
        </header>

        {/* 2. Search Field (Readonly look, 48px high) */}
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
          className="w-full h-12 px-4 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] flex items-center gap-3 text-[var(--muted)] cursor-pointer select-none shadow-2xs hover:border-[var(--brand)]/60 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
        >
          <svg
            className="w-5 h-5 text-[var(--muted)] shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          <span className="text-sm sm:text-base font-normal truncate">
            বইয়ের নাম, লেখক বা বিষয় লিখে খুঁজুন...
          </span>
        </div>

        {/* 3. Category Chips ("সব" + top-level categories, horizontal scroll, min 44px height) */}
        <section aria-label="ক্যাটাগরি তালিকা">
          {chipsLoading ? (
            <div className="flex items-center gap-2 overflow-x-auto py-1 no-scrollbar">
              {[1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-11 w-24 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--line)] animate-pulse shrink-0"
                />
              ))}
            </div>
          ) : chipsError ? (
            <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-xs">
              <span className="text-[var(--danger)]">{chipsError}</span>
              <button
                type="button"
                onClick={loadCategories}
                className="text-xs font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden"
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 overflow-x-auto py-1 no-scrollbar scroll-smooth">
              {/* "সব" Chip */}
              <button
                type="button"
                onClick={() => handleCategoryClick()}
                className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] text-sm font-semibold whitespace-nowrap bg-[var(--brand)] text-[var(--brand-ink)] shadow-2xs hover:opacity-95 transition-all shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
              >
                সব
              </button>

              {/* Dynamic Top-Level Categories */}
              {chips.map((cat) => (
                <button
                  key={cat.id || cat.slug}
                  type="button"
                  onClick={() => handleCategoryClick(cat.id)}
                  className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] text-sm font-medium whitespace-nowrap bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:border-[var(--brand)]/60 hover:text-[var(--brand)] transition-all shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Desktop 2-Column Responsive Container (Main Column + Side Column) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Main Area: Newest Books & Class Books (8 cols on desktop) */}
          <div className="lg:col-span-8 flex flex-col gap-6 order-2 lg:order-1">

            {/* 5. Section "নতুন যোগ হয়েছে" */}
            <section aria-labelledby="section-newest" className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2
                  id="section-newest"
                  className="text-base sm:text-lg font-bold text-[var(--ink)]"
                >
                  নতুন যোগ হয়েছে
                </h2>
                <a
                  href="#/browse?sort=newest"
                  className="text-xs sm:text-sm font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden"
                >
                  সব দেখুন
                </a>
              </div>

              {latestLoading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div
                      key={i}
                      className="flex flex-col gap-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] p-2 animate-pulse"
                    >
                      <div className="w-full aspect-[2/3] bg-[var(--line)]/50 rounded-lg" />
                      <div className="h-4 bg-[var(--line)]/50 rounded w-4/5" />
                      <div className="h-3 bg-[var(--line)]/40 rounded w-3/5" />
                    </div>
                  ))}
                </div>
              ) : latestError ? (
                <div className="p-5 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] flex flex-col items-center justify-center text-center gap-2">
                  <p className="text-sm text-[var(--danger)]">{latestError}</p>
                  <button
                    type="button"
                    onClick={loadNewestBooks}
                    className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
                  >
                    আবার চেষ্টা করুন
                  </button>
                </div>
              ) : latestBooks.length === 0 ? (
                <div className="p-8 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] text-center flex flex-col items-center justify-center gap-2">
                  <p className="text-sm font-medium text-[var(--muted)]">
                    এখনো কোনো বই যোগ হয়নি।
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                  {latestBooks.map((book) => (
                    <BookCard
                      key={book.id}
                      book={book}
                      onClick={onSelectBook}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* 6. Section "শ্রেণি অনুযায়ী" (Children of 'class-books' category) */}
            {(!classLoading && classBooks.length > 0) || classLoading || classError ? (
              <section aria-labelledby="section-classes" className="flex flex-col gap-3">
                <h2
                  id="section-classes"
                  className="text-base sm:text-lg font-bold text-[var(--ink)]"
                >
                  শ্রেণি অনুযায়ী
                </h2>

                {classLoading ? (
                  <div className="grid grid-cols-2 gap-3">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="h-16 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] p-3 animate-pulse"
                      />
                    ))}
                  </div>
                ) : classError ? (
                  <div className="p-4 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 text-xs">
                    <span className="text-[var(--danger)]">{classError}</span>
                    <button
                      type="button"
                      onClick={loadCategories}
                      className="text-xs font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden"
                    >
                      আবার চেষ্টা করুন
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {classBooks.map((cat) => (
                      <button
                        key={cat.id || cat.slug}
                        type="button"
                        onClick={() => handleCategoryClick(cat.id)}
                        className="min-h-[52px] p-3 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)]/60 text-left transition-colors flex items-center justify-between gap-2 shadow-2xs focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-bold text-[var(--ink)] truncate">
                            {cat.name}
                          </span>
                          <span className="text-xs text-[var(--muted)]">
                            {formatNumber(cat.book_count || 0, bengaliDigits)} টি বই
                          </span>
                        </div>
                        <svg
                          className="w-4 h-4 text-[var(--muted)] shrink-0"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M9 5l7 7-7 7"
                          />
                        </svg>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : null}

          </div>

          {/* Side Area: Top Demands (সবচেয়ে বেশি চাওয়া বই) (4 cols on desktop) */}
          <div className="lg:col-span-4 flex flex-col gap-3 order-1 lg:order-2">

            {/* 4. Section "সবচেয়ে বেশি চাওয়া বই" */}
            <section aria-labelledby="section-top-demands" className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2
                  id="section-top-demands"
                  className="text-base sm:text-lg font-bold text-[var(--ink)]"
                >
                  সবচেয়ে বেশি চাওয়া বই
                </h2>
                <a
                  href="#/demand"
                  className="text-xs sm:text-sm font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden"
                >
                  সব দেখুন
                </a>
              </div>

              {requestsLoading ? (
                <div className="flex flex-col gap-2.5">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-18 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] p-3 animate-pulse"
                    />
                  ))}
                </div>
              ) : requestsError ? (
                <div className="p-4 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] flex flex-col items-center justify-center text-center gap-2">
                  <p className="text-sm text-[var(--danger)]">{requestsError}</p>
                  <button
                    type="button"
                    onClick={loadTopRequests}
                    className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
                  >
                    আবার চেষ্টা করুন
                  </button>
                </div>
              ) : requests.length === 0 ? (
                <div className="p-5 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] text-center flex flex-col items-center justify-center gap-3">
                  <p className="text-sm text-[var(--muted)] leading-relaxed">
                    এখনো কোনো চাহিদা নেই। প্রথম চাহিদাটি আপনি দিন।
                  </p>
                  <a
                    href="#/demand"
                    className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] inline-flex items-center justify-center hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
                  >
                    নতুন বই চান
                  </a>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {requests.map((req, index) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="min-h-[56px] p-3.5 rounded-[var(--radius)] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)]/60 transition-colors flex items-center justify-between gap-3 shadow-2xs group focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Rank (Bengali Numeral) */}
                        <div className="w-8 h-8 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] font-bold text-sm flex items-center justify-center shrink-0">
                          {formatNumber(index + 1, true)}
                        </div>

                        <div className="flex flex-col min-w-0">
                          <h3 className="text-sm font-bold text-[var(--ink)] truncate group-hover:text-[var(--brand)] transition-colors">
                            {req.title}
                          </h3>
                          {req.author && (
                            <p className="text-xs text-[var(--muted)] truncate">
                              {req.author}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Vote Count with Intl bn-BD */}
                      <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--vote-bg)] text-[var(--vote)] border border-[var(--vote)]/20 text-xs font-bold">
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2.5"
                            d="M5 15l7-7 7 7"
                          />
                        </svg>
                        <span>{formatNumber(req.vote_count || 0, true)}</span>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </section>

          </div>

        </div>

      </div>

      {/* Notifications Modal */}
      <Modal
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
        title="বিজ্ঞপ্তি ও নোটিফিকেশন"
        maxWidth="md"
      >
        <div className="flex flex-col gap-3">
          {notifications.some((n) => !n.is_read) && (
            <div className="flex justify-end pb-1 border-b border-[var(--line)]">
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden"
              >
                সব পঠিত চিহ্নিত করুন
              </button>
            </div>
          )}

          {notifsLoading ? (
            <div className="flex flex-col gap-2.5 py-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-[var(--surface)] border border-[var(--line)] animate-pulse"
                />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-full bg-[var(--line)]/30 text-[var(--muted)] flex items-center justify-center">
                <svg
                  className="w-6 h-6"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                  />
                </svg>
              </div>
              <p className="text-sm font-medium text-[var(--muted)]">
                আপনার কোনো নতুন নোটিফিকেশন নেই।
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[60vh] overflow-y-auto pr-1">
              {notifications.map((notif) => (
                <div
                  key={notif.id}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    notif.is_read
                      ? 'bg-[var(--surface)] border-[var(--line)]'
                      : 'bg-[var(--brand)]/5 border-[var(--brand)]/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                      {notif.title}
                    </h4>
                    <span className="text-[10px] text-[var(--muted)] shrink-0">
                      {formatDate(notif.created_at, bengaliDigits)}
                    </span>
                  </div>
                  {notif.body && (
                    <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed whitespace-pre-line">
                      {notif.body}
                    </p>
                  )}
                  {notif.link && (
                    <a
                      href={`#${notif.link}`}
                      onClick={() => setIsNotifOpen(false)}
                      className="inline-block mt-1.5 text-xs font-semibold text-[var(--brand)] hover:underline"
                    >
                      বিস্তারিত দেখুন &rarr;
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
