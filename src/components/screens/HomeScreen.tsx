import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Book, Category, BookRequest } from '../../types';
import { supabase, getCategories } from '../../api/supabase';
import { cached } from '../../api/cache';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { BookCardSkeleton } from '../ui/States';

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
  const uid = user?.id;
  const { t, formatNumber, formatDate, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;

  // Notifications State
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifsLoading, setNotifsLoading] = useState<boolean>(false);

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

  const loadNewestBooks = useCallback(async () => {
    setLatestLoading(true);
    setLatestError(null);

    try {
      const data = await cached('home:newest:8', 60_000, async () => {
        const { data, error } = await supabase.rpc('search_books', {
          p_sort: 'newest',
          p_limit: 8,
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
          <div className="flex flex-col gap-2 max-w-2xl">
            <h1 className="text-2xl sm:text-4xl font-display font-bold tracking-tight text-[var(--ink)] leading-[1.2]">
              {lang === 'bn'
                ? 'বাংলা ও বিশ্বসাহিত্যের উন্মুক্ত গ্রন্থাগার'
                : 'An Open Archive for Bengali & Literary Volumes'}
            </h1>
            <p className="text-sm sm:text-base text-[var(--muted)] leading-relaxed">
              {t.app.tagline}
            </p>
          </div>

          <button
            type="button"
            onClick={handleSearchFieldClick}
            className="w-full lg:w-[380px] min-h-[46px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] flex items-center gap-3 text-[var(--muted)] transition-colors text-left shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
          >
            <svg
              className="w-4 h-4 text-[var(--muted)] shrink-0"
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
              className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
            >
              {t.home.viewAll} →
            </button>
          </div>

          {chipsLoading ? (
            <div className="flex items-center gap-2 overflow-x-auto py-1 no-scrollbar select-none">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-9 w-24 rounded-lg bg-[var(--surface-subtle)] animate-pulse shrink-0"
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
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <BookCardSkeleton key={i} />
                  ))}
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
                        className="h-16 rounded-xl bg-[var(--surface)] border border-[var(--line)] animate-pulse"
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

              <p className="text-xs text-[var(--muted)] leading-relaxed">
                {t.demand.subtitle}
              </p>

              {requestsLoading ? (
                <div className="flex flex-col divide-y divide-[var(--line)]">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="py-3 first:pt-1 last:pb-1">
                      <div className="h-4 w-3/4 bg-[var(--surface-subtle)] rounded animate-pulse mb-2" />
                      <div className="h-3 w-1/2 bg-[var(--surface-subtle)] rounded animate-pulse" />
                    </div>
                  ))}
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
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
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
                className="w-full min-h-[40px] py-2 px-4 rounded-lg text-xs font-semibold bg-[var(--vote-bg)] text-[var(--vote)] border border-[var(--vote)]/20 text-center hover:bg-[var(--vote)] hover:text-white transition-colors flex items-center justify-center touch-press"
              >
                + {t.demand.newRequestBtn}
              </a>
            </div>

            {/* Grounded Editorial Contribution Callout */}
            <div className="rounded-xl bg-[var(--surface)] border border-[var(--line)] p-5 sm:p-6 flex flex-col gap-2.5">
              <h4 className="text-base font-display font-bold text-[var(--ink)]">
                {lang === 'bn' ? 'সংগ্রহশালায় অবদান রাখুন' : 'Contribute to the Archive'}
              </h4>
              <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                {lang === 'bn'
                  ? 'দুর্লভ বা উন্মুক্ত প্রবেশাধিকারসম্পন্ন বাংলা বইয়ের পিডিএফ শেয়ার করে শিক্ষার্থী ও গবেষকদের সহায়তা করুন।'
                  : 'Share open-access or public-domain PDFs so readers, students, and researchers can access them freely.'}
              </p>
              <a
                href="#/upload"
                className="text-xs font-semibold text-[var(--brand)] hover:underline self-start mt-1"
              >
                {lang === 'bn' ? 'নতুন বই আপলোড করুন →' : 'Submit a volume →'}
              </a>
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
              <span className="text-xs text-[var(--muted)] tabular-nums">
                {unreadCount > 0
                  ? `${formatNumber(unreadCount)} ${lang === 'bn' ? 'টি অপঠিত' : 'unread'}`
                  : lang === 'bn' ? 'সব পড়া হয়েছে' : 'All caught up'}
              </span>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                >
                  {lang === 'bn' ? 'সব পড়া হিসেবে চিহ্নিত করুন' : 'Mark all as read'}
                </button>
              )}
            </div>

            {notifsLoading ? (
              <div className="flex flex-col gap-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 rounded-lg bg-[var(--surface-subtle)] animate-pulse" />
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--muted)]">
                {lang === 'bn' ? 'কোনো নোটিফিকেশন নেই' : 'No notifications yet'}
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--line)]">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`py-3 transition-colors ${
                      n.is_read ? 'text-[var(--muted)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <h4 className={`text-xs ${n.is_read ? 'font-medium' : 'font-semibold'}`}>{n.title}</h4>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                        {formatDate(n.created_at)}
                      </span>
                    </div>
                    {n.body && <p className="text-xs mt-1 leading-relaxed opacity-85">{n.body}</p>}
                    {n.link && (
                      <a
                        href={`#${n.link}`}
                        onClick={() => setIsNotifOpen(false)}
                        className="inline-block mt-1.5 text-xs font-semibold text-[var(--brand)] hover:underline"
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
