import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshCw,
  Download,
  Star,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  Info,
} from 'lucide-react';
import type { Book, BookCollection, Category, BookRequest, ContinueReadingItem } from '../../types';
import {
  getCategories,
  getTopDownloadedBooks,
  getRecentlyAddedBooks,
  getTopRequests,
  getTopRequestsCacheKey,
  getContinueReading,
  prefetchBookDetail,
} from '../../api/supabase';
import {
  getPublicCollections,
  buildCatalogPreviewCollections,
} from '../../api/collections';
import { subscribeCacheKey } from '../../api/cache';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { CollectionCard } from '../ui/CollectionCard';
import { BookCardSkeleton } from '../ui/States';

interface HomeScreenProps {
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onNavigateToCategory: (category: string) => void;
  onNavigateToBrowse: () => void;
}

interface CategoryGroup {
  root: Category;
  children: Category[];
  totalCount: number;
}

/**
 * Scroll-triggered compositor-only section reveal.
 * Below-the-fold sections transition smoothly into view on scroll without layout shift.
 */
const RevealSection: React.FC<{
  children: React.ReactNode;
  className?: string;
  ariaLabelledBy?: string;
}> = ({ children, className = '', ariaLabelledBy }) => {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (typeof IntersectionObserver === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin: '0px 0px -36px 0px', threshold: 0.04 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <section
      ref={ref}
      aria-labelledby={ariaLabelledBy}
      className={`scroll-reveal ${visible ? 'scroll-reveal-visible' : ''} ${className}`}
    >
      {children}
    </section>
  );
};

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectBook,
  onQuickRead,
  onNavigateToCategory,
  onNavigateToBrowse,
}) => {
  const { user, isLoading: authLoading } = useAuth();
  const uid = user?.id;
  const { t, lang, formatNumber } = useI18n();

  // 1. Top 10 Trending by Download Count
  const [trendingBooks, setTrendingBooks] = useState<Book[]>([]);
  const [trendingLoading, setTrendingLoading] = useState<boolean>(true);
  const [trendingError, setTrendingError] = useState<boolean>(false);

  // 2. Finish My Reading (Middle section between Top 10 & Newly Added)
  const [continueItems, setContinueItems] = useState<ContinueReadingItem[]>([]);

  // 3. Newly Added Books & Requests
  const [latestBooks, setLatestBooks] = useState<Book[]>([]);
  const [latestLoading, setLatestLoading] = useState<boolean>(true);
  const [latestError, setLatestError] = useState<boolean>(false);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [requestsError, setRequestsError] = useState<boolean>(false);

  // 4. Comprehensive Categories Directory (moved cleanly into structured index below)
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [catsLoading, setCatsLoading] = useState<boolean>(true);
  const [catsError, setCatsError] = useState<boolean>(false);

  // 5. Featured Booklists & Franchises
  const [featuredCollections, setFeaturedCollections] = useState<BookCollection[]>([]);

  // Cinematic Ambient Hero Carousel + Zero-Rerender Touch Swipe Gesture State
  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [heroPaused, setHeroPaused] = useState<boolean>(false);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetXRef = useRef<number>(0);
  const touchGestureRef = useRef<{
    startX: number;
    startY: number;
    lock: 'x' | 'y' | null;
    active: boolean;
  }>({ startX: 0, startY: 0, lock: null, active: false });

  // Scroll affordances (subtle scroll-to-top)
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        if (mountedRef.current) {
          setShowScrollTop(window.scrollY > 420);
        }
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const loadTrending = useCallback(async () => {
    setTrendingLoading(true);
    setTrendingError(false);
    try {
      const top = await getTopDownloadedBooks(10);
      if (mountedRef.current) setTrendingBooks(top);
    } catch (err) {
      console.warn('Top downloaded books fetch error:', err);
      if (mountedRef.current) setTrendingError(true);
    } finally {
      if (mountedRef.current) setTrendingLoading(false);
    }
  }, []);

  const loadCategories = useCallback(async () => {
    setCatsLoading(true);
    setCatsError(false);
    try {
      const data = await getCategories();
      if (mountedRef.current) setAllCategories(data);
    } catch (err) {
      console.warn('Categories load error:', err);
      if (mountedRef.current) setCatsError(true);
    } finally {
      if (mountedRef.current) setCatsLoading(false);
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
    loadTrending();
    loadLatestBooks();
    loadCategories();

    const unsubTrending = subscribeCacheKey<Book[]>('home:trending:downloads:10', (fresh) => {
      if (mountedRef.current) setTrendingBooks(fresh);
    });
    const unsubCats = subscribeCacheKey<Category[]>('categories', (fresh) => {
      if (mountedRef.current) setAllCategories(fresh);
    });
    const unsubNewest = subscribeCacheKey<Book[]>('home:newest:8', (fresh) => {
      if (mountedRef.current) setLatestBooks(fresh);
    });

    const handleBooksChanged = () => {
      loadTrending();
      loadCategories();
      loadLatestBooks();
      loadCollections();
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => {
      unsubTrending();
      unsubCats();
      unsubNewest();
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
    };
  }, [loadTrending, loadCategories, loadLatestBooks, loadCollections]);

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

  // Finish My Reading items
  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      setContinueItems([]);
      return;
    }
    let active = true;
    getContinueReading(uid, { limit: 6 })
      .then((items) => {
        if (active) setContinueItems(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authLoading, uid]);

  // Structured Comprehensive Category Directory (parents with nested subtopics + custom categories)
  const categoryDirectory = useMemo<{
    groups: CategoryGroup[];
    standalone: Category[];
  }>(() => {
    const byId = new Map<number, Category>();
    const childrenMap = new Map<number, Category[]>();

    for (const c of allCategories) {
      if (c.id != null) byId.set(c.id, c);
    }

    const roots: Category[] = [];
    for (const c of allCategories) {
      if (c.parent_id != null && byId.has(c.parent_id) && c.parent_id !== c.id) {
        const list = childrenMap.get(c.parent_id) || [];
        list.push(c);
        childrenMap.set(c.parent_id, list);
      } else {
        roots.push(c);
      }
    }

    roots.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

    const groups: CategoryGroup[] = [];
    const standalone: Category[] = [];

    for (const root of roots) {
      const children = (root.id != null ? childrenMap.get(root.id) || [] : [])
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

      const direct = root.total_book_count ?? root.book_count ?? 0;
      const childSum = children.reduce(
        (acc, ch) => acc + (ch.total_book_count ?? ch.book_count ?? 0),
        0
      );
      const totalCount = direct > 0 ? direct : childSum;

      if (children.length > 0 || root.description) {
        groups.push({ root, children, totalCount });
      } else {
        standalone.push({ ...root, total_book_count: totalCount });
      }
    }

    return { groups, standalone };
  }, [allCategories]);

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

  // Keep heroIndex safely within loaded trendingBooks
  useEffect(() => {
    if (trendingBooks.length > 0 && heroIndex >= trendingBooks.length) {
      setHeroIndex(0);
    }
  }, [trendingBooks.length, heroIndex]);

  const goNextHero = useCallback(() => {
    if (trendingBooks.length <= 1) return;
    setSlideDir('next');
    setHeroIndex((prev) => (prev + 1) % trendingBooks.length);
  }, [trendingBooks.length]);

  const goPrevHero = useCallback(() => {
    if (trendingBooks.length <= 1) return;
    setSlideDir('prev');
    setHeroIndex((prev) => (prev - 1 + trendingBooks.length) % trendingBooks.length);
  }, [trendingBooks.length]);

  // Subtle auto-advance for Ambient Hero spotlight
  useEffect(() => {
    if (trendingBooks.length <= 1 || heroPaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setSlideDir('next');
      setHeroIndex((prev) => (prev + 1) % trendingBooks.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [trendingBooks.length, heroPaused]);

  const handleHeroTouchStart = (e: React.TouchEvent) => {
    if (trendingBooks.length <= 1) return;
    const t0 = e.touches[0];
    if (!t0) return;
    setHeroPaused(true);
    dragOffsetXRef.current = 0;
    touchGestureRef.current = {
      startX: t0.clientX,
      startY: t0.clientY,
      lock: null,
      active: true,
    };
  };

  const handleHeroTouchMove = (e: React.TouchEvent) => {
    const g = touchGestureRef.current;
    if (!g.active || trendingBooks.length <= 1) return;
    const t0 = e.touches[0];
    if (!t0) return;
    const dx = t0.clientX - g.startX;
    const dy = t0.clientY - g.startY;
    if (!g.lock) {
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        g.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
    }
    if (g.lock === 'x' && heroStageRef.current) {
      const clamped = Math.max(-88, Math.min(88, dx * 0.6));
      dragOffsetXRef.current = clamped;
      heroStageRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
    }
  };

  const handleHeroTouchEnd = () => {
    const g = touchGestureRef.current;
    if (!g.active) return;
    g.active = false;
    const finalOffset = dragOffsetXRef.current;
    if (heroStageRef.current) {
      heroStageRef.current.style.transform = '';
    }
    if (g.lock === 'x') {
      if (finalOffset < -34) {
        goNextHero();
      } else if (finalOffset > 34) {
        goPrevHero();
      }
    }
    g.lock = null;
    dragOffsetXRef.current = 0;
  };

  const activeHeroBook = trendingBooks[heroIndex] || trendingBooks[0] || null;
  const isHeroSwapped = heroIndex % 2 === 1;

  return (
    <div className="w-full min-w-0 bg-[var(--bg)] text-[var(--ink)]">
      <div className="w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-7 pb-24 sm:pb-16 flex flex-col gap-10">

        {/* ═════════════════════════════════════════════════════════════
            1. SWIPEABLE AMBIENT HERO (Dynamic Alternating L/R Position Swap)
           ═════════════════════════════════════════════════════════════ */}
        <section aria-labelledby="section-trending-hero" className="flex flex-col gap-3 min-w-0">
          <h1 id="section-trending-hero" className="sr-only">
            {t.home.trendingHeroTitle}
          </h1>

          {trendingLoading ? (
            <div className="w-full h-[360px] sm:h-[430px] rounded-2xl border border-[var(--line)] bg-[var(--surface-subtle)] shimmer-paper" />
          ) : trendingError ? (
            <div className="py-12 border border-[var(--line)] rounded-2xl bg-[var(--surface)] flex flex-col items-center justify-center text-center gap-2.5">
              <p className="text-sm text-[var(--danger)]">{t.home.errLatest}</p>
              <button
                type="button"
                onClick={loadTrending}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                {t.states.retry}
              </button>
            </div>
          ) : !activeHeroBook ? (
            <div className="py-12 border border-[var(--line)] rounded-2xl bg-[var(--surface)] text-center">
              <p className="text-sm text-[var(--muted)]">{t.home.emptyBooks}</p>
            </div>
          ) : (
            <div
              onMouseEnter={() => {
                setHeroPaused(true);
                prefetchBookDetail(activeHeroBook);
              }}
              onMouseLeave={() => setHeroPaused(false)}
              onTouchStart={handleHeroTouchStart}
              onTouchMove={handleHeroTouchMove}
              onTouchEnd={handleHeroTouchEnd}
              onTouchCancel={handleHeroTouchEnd}
              style={{ touchAction: 'pan-y' }}
              className="relative w-full min-w-0 max-w-full rounded-2xl overflow-hidden bg-[#080B0A] text-white border border-black/15 dark:border-white/10 shadow-card select-none"
            >
              {/* Lightweight Zero-Blur Atmospheric Backdrop + Adaptive Directional Scrims */}
              <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                {activeHeroBook.cover_url ? (
                  <img
                    key={`bg-${activeHeroBook.id}`}
                    src={activeHeroBook.cover_url}
                    alt=""
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center opacity-[0.16]"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] via-[#0B2B26] to-[#060908] opacity-90" />
                )}

                {/* Scrim shifts direction dynamically with the alternating hero layout */}
                <div
                  className={`absolute inset-0 ${
                    isHeroSwapped
                      ? 'bg-gradient-to-l from-[#070A09] via-[#070A09]/90 to-[#070A09]/55'
                      : 'bg-gradient-to-r from-[#070A09] via-[#070A09]/90 to-[#070A09]/55'
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#070A09] via-[#070A09]/40 to-black/30" />

                {/* Zero-blur soft radial aura gliding via compositor transform */}
                <div
                  className={`hidden sm:block absolute -top-16 right-0 w-96 h-96 rounded-full opacity-35 transition-transform duration-300 ease-out ${
                    isHeroSwapped ? '-translate-x-[140%]' : 'translate-x-0'
                  }`}
                  style={{ background: 'radial-gradient(circle, var(--brand) 0%, transparent 68%)' }}
                />
              </div>

              {/* Minimal Top Controls inside Hero (No label clutter) */}
              {trendingBooks.length > 1 && (
                <div className="relative z-10 flex items-center justify-end gap-1.5 px-4 sm:px-8 pt-3.5 sm:pt-5">
                  <span className="text-[11px] font-mono text-white/65 tabular-nums mr-1">
                    {formatNumber(heroIndex + 1).padStart(2, '0')} / {formatNumber(trendingBooks.length).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setHeroPaused(true);
                      goPrevHero();
                    }}
                    aria-label={lang === 'bn' ? 'আগের বই' : 'Previous featured book'}
                    className="w-8 h-8 rounded-full bg-white/12 hover:bg-white/22 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHeroPaused(true);
                      goNextHero();
                    }}
                    aria-label={lang === 'bn' ? 'পরের বই' : 'Next featured book'}
                    className="w-8 h-8 rounded-full bg-white/12 hover:bg-white/22 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Main Swipeable Hero Stage with Dynamic Alternating Left/Right Position Swap */}
              <div
                ref={heroStageRef}
                key={`stage-${activeHeroBook.id}-${heroIndex}`}
                className={`relative z-10 px-4 sm:px-8 ${trendingBooks.length > 1 ? 'pt-3' : 'pt-6'} pb-5 sm:py-8 grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-8 items-center min-w-0 ${
                  slideDir === 'next' ? 'animate-hero-next' : 'animate-hero-prev'
                }`}
              >
                {/* Editorial Info Block (Swaps Left <-> Right dynamically on odd slides) */}
                <div
                  className={`md:col-span-7 lg:col-span-8 min-w-0 flex flex-col gap-3 sm:gap-4 order-2 ${
                    isHeroSwapped ? 'md:order-2 md:items-end md:text-right' : 'md:order-1'
                  }`}
                >
                  <div
                    className={`flex items-center gap-2 text-xs font-semibold tabular-nums flex-wrap ${
                      isHeroSwapped ? 'md:justify-end' : ''
                    }`}
                  >
                    <span className="text-amber-400">
                      {t.home.heroTrendingRank(formatNumber(heroIndex + 1))}
                    </span>
                    {activeHeroBook.category && (
                      <>
                        <span className="text-white/40" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => onNavigateToCategory(activeHeroBook.category)}
                          className="text-white/90 hover:text-white hover:underline cursor-pointer"
                        >
                          {activeHeroBook.category}
                        </button>
                      </>
                    )}
                    {activeHeroBook.rating_avg > 0 && (
                      <>
                        <span className="text-white/40" aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                          <span>{activeHeroBook.rating_avg.toFixed(1)}</span>
                        </span>
                      </>
                    )}
                    {activeHeroBook.pages ? (
                      <>
                        <span className="text-white/40" aria-hidden="true">·</span>
                        <span className="text-white/75">
                          {formatNumber(activeHeroBook.pages)} {t.book.pages}
                        </span>
                      </>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectBook(activeHeroBook)}
                    className={`group cursor-pointer ${isHeroSwapped ? 'md:text-right text-left' : 'text-left'}`}
                  >
                    <h2 className="text-2xl sm:text-4xl lg:text-[40px] font-display font-bold text-white tracking-tight leading-[1.1] line-clamp-2 drop-shadow-xs group-hover:text-white/90 transition-colors">
                      {activeHeroBook.title}
                    </h2>
                  </button>

                  <div
                    className={`flex items-center gap-2.5 text-xs sm:text-sm text-white/80 tabular-nums flex-wrap ${
                      isHeroSwapped ? 'md:justify-end' : ''
                    }`}
                  >
                    <span className="font-medium text-white/95">
                      {activeHeroBook.author || t.book.unknownAuthor}
                    </span>
                    <span className="text-white/40" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {t.home.downloadsCountLabel(formatNumber(activeHeroBook.download_count || 0))}
                      </span>
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-white/75 leading-relaxed line-clamp-2 sm:line-clamp-3 max-w-2xl">
                    {activeHeroBook.description?.trim()
                      ? activeHeroBook.description.trim()
                      : lang === 'bn'
                      ? `${activeHeroBook.category || 'উন্মুক্ত পাঠাগার'} বিভাগের পাঠকদের মধ্যে সর্বাধিক ডাউনলোডকৃত জনপ্রিয় ই-বুক। সরাসরি অনলাইনে পড়ুন বা বিনামূল্যে পিডিএফ সংরক্ষণ করুন।`
                      : `Top community-downloaded open-access title in ${activeHeroBook.category || 'our digital library'}. Start reading instantly online or save the PDF.`}
                  </p>

                  {/* Minimalistic Hero Action Buttons */}
                  <div
                    className={`flex flex-wrap items-center gap-2.5 pt-1 ${
                      isHeroSwapped ? 'md:justify-end' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onQuickRead ? onQuickRead(activeHeroBook) : onSelectBook(activeHeroBook)
                      }
                      className="min-h-[44px] px-5 sm:px-6 py-2.5 rounded-full bg-white text-zinc-950 hover:bg-white/90 text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-md transition-all cursor-pointer active:scale-[0.98]"
                    >
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      <span>{t.home.readNow}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectBook(activeHeroBook)}
                      aria-label={t.home.heroMoreInfo}
                      title={t.home.heroMoreInfo}
                      className="w-11 h-11 rounded-full bg-white/14 hover:bg-white/24 border border-white/20 text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Elevated 3D Cover Spotlight (Swaps Right <-> Left dynamically on odd slides) */}
                <div
                  className={`md:col-span-5 lg:col-span-4 flex items-center justify-center order-1 ${
                    isHeroSwapped ? 'md:order-1 md:justify-start' : 'md:order-2 md:justify-end'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectBook(activeHeroBook)}
                    aria-label={activeHeroBook.title}
                    className={`group relative w-32 sm:w-44 lg:w-52 aspect-[2/3] rounded-r-xl rounded-l-[3px] overflow-hidden border border-white/25 shadow-lg bg-zinc-900 shrink-0 cursor-pointer transition-transform duration-200 hover:scale-[1.02] ${
                      isHeroSwapped ? 'md:-rotate-2 hover:rotate-0' : 'md:rotate-2 hover:rotate-0'
                    }`}
                  >
                    <BookCoverVisual book={activeHeroBook} size="lg" priority />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/15 pointer-events-none"
                    />
                  </button>
                </div>
              </div>

              {/* Clean Minimal Indicator Dots (Zero cramped text clutter) */}
              {trendingBooks.length > 1 && (
                <div className="relative z-10 pb-4 px-4 sm:px-8 flex items-center justify-center gap-1.5">
                  {trendingBooks.map((item, idx) => {
                    const active = idx === heroIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setHeroPaused(true);
                          setSlideDir(idx >= heroIndex ? 'next' : 'prev');
                          setHeroIndex(idx);
                        }}
                        aria-label={`${t.home.heroTrendingRank(idx + 1)}: ${item.title}`}
                        className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                          active ? 'w-7 bg-white' : 'w-2 bg-white/35 hover:bg-white/60'
                        }`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* ═════════════════════════════════════════════════════════════
            2. BOLD TOP-10 TRENDING POSTER SHELF (Calculated by Downloads)
           ═════════════════════════════════════════════════════════════ */}
        {!trendingLoading && !trendingError && trendingBooks.length > 0 && (
          <section aria-labelledby="section-top-10" className="flex flex-col gap-4 min-w-0">
            <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
              <div className="flex flex-col gap-0.5 min-w-0">
                <h2
                  id="section-top-10"
                  className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
                >
                  {t.home.trendingHeroTitle}
                </h2>
                <p className="text-xs text-[var(--muted)]">{t.home.trendingHeroSubtitle}</p>
              </div>
              <a
                href="#/browse?sort=downloads"
                className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
              >
                {t.home.viewAll} →
              </a>
            </div>

            <div className="flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory pb-3 -mx-4 px-4 sm:mx-0 sm:px-0 no-scrollbar">
              {trendingBooks.map((book, idx) => (
                <article
                  key={book.id}
                  className="w-[152px] sm:w-[186px] lg:w-[202px] shrink-0 snap-start flex flex-col gap-2.5 group"
                >
                  <button
                    type="button"
                    onClick={() => onSelectBook(book)}
                    className="relative w-full aspect-[2/3] rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect border border-[var(--line)] bg-[var(--surface-subtle)] cursor-pointer text-left"
                    aria-label={book.title}
                  >
                    <BookCoverVisual book={book} size="lg" priority={idx < 4} />

                    {/* Editorial Bottom Rank Number */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none"
                    />
                    <span className="absolute bottom-2 left-3 font-display font-bold text-3xl sm:text-4xl leading-none text-white drop-shadow-md tabular-nums">
                      {formatNumber(idx + 1).padStart(2, '0')}
                    </span>
                  </button>

                  <div className="flex flex-col gap-0.5 min-w-0 px-0.5">
                    <button
                      type="button"
                      onClick={() => onSelectBook(book)}
                      className="text-left text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug cursor-pointer"
                    >
                      {book.title}
                    </button>
                    <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums min-w-0">
                      <span className="truncate">{book.author || t.book.unknownAuthor}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand)] tabular-nums">
                      <Download className="w-3 h-3" aria-hidden="true" />
                      <span>{t.home.downloadsCountLabel(formatNumber(book.download_count || 0))}</span>
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ═════════════════════════════════════════════════════════════
            2. MIDDLE SECTION (Between Hero & Newly Added): FINISH MY READING
           ═════════════════════════════════════════════════════════════ */}
        {continueItems.length > 0 && (
          <section
            aria-labelledby="section-finish-reading"
            className="flex flex-col gap-4 min-w-0"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] pb-2.5">
              <div className="flex flex-col gap-0.5 min-w-0">
                <h2
                  id="section-finish-reading"
                  className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight inline-flex items-center gap-2"
                >
                  <Clock className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                  <span>{t.home.finishReadingTitle}</span>
                </h2>
                <p className="text-xs text-[var(--muted)]">{t.home.finishReadingSubtitle}</p>
              </div>
              <a
                href="#/library"
                className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
              >
                {t.nav.library} →
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
              {continueItems.map((item) => {
                const progressPct =
                  item.pages && item.pages > 0
                    ? Math.min(100, Math.max(4, Math.round((item.last_page / item.pages) * 100)))
                    : null;

                return (
                  <button
                    key={item.book_id}
                    type="button"
                    onClick={() => handleResumeContinueItem(item)}
                    className="group w-full min-w-0 text-left rounded-xl border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)] p-3.5 flex items-center gap-3.5 transition-colors cursor-pointer"
                  >
                    <div className="w-12 aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden border border-[var(--line)] bg-[var(--surface-subtle)] shrink-0">
                      <BookCoverVisual
                        book={{
                          title: item.title,
                          author: item.author,
                          category: item.category,
                          cover_url: item.cover_url,
                          language: 'bn',
                          pages: item.pages,
                        }}
                        size="sm"
                      />
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                      <h3 className="text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] truncate transition-colors">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[var(--muted)] truncate">
                        {item.author || t.book.unknownAuthor}
                      </p>

                      {progressPct !== null && (
                        <div className="w-full h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--brand)] rounded-full transition-all"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                        <span className="text-[var(--text-muted)]">
                          {t.reader.jumpToPage} {formatNumber(item.last_page)}
                          {item.pages ? ` / ${formatNumber(item.pages)}` : ''}
                        </span>
                        <span className="font-semibold text-[var(--brand)] shrink-0">
                          {t.home.readNow} →
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* ═════════════════════════════════════════════════════════════
            3. NEWLY ADDED BOOKS & QUIET COMMUNITY SIDE RAIL
           ═════════════════════════════════════════════════════════════ */}
        <RevealSection className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start min-w-0">
          <div aria-labelledby="section-newest" className="lg:col-span-8 min-w-0 w-full flex flex-col gap-5">
            <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
              <h2
                id="section-newest"
                className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
              >
                {t.home.newlyAddedTitle}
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
          </div>

          {/* Side Rail: Top Requests & Contribute */}
          <aside className="lg:col-span-4 min-w-0 w-full flex flex-col gap-6">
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
        </RevealSection>

        {/* ═════════════════════════════════════════════════════════════
            4. COMPREHENSIVE CATEGORIES DIRECTORY (Structured Subject Grid)
           ═════════════════════════════════════════════════════════════ */}
        <RevealSection
          ariaLabelledBy="section-categories-directory"
          className="flex flex-col gap-5 min-w-0 pt-2"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] pb-2.5">
            <div className="flex flex-col gap-0.5 min-w-0">
              <h2
                id="section-categories-directory"
                className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight"
              >
                {t.home.categoriesDirectoryTitle}
              </h2>
              <p className="text-xs text-[var(--muted)]">{t.home.categoriesDirectorySubtitle}</p>
            </div>
            <button
              type="button"
              onClick={onNavigateToBrowse}
              className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.browse.allCategories} →
            </button>
          </div>

          {catsLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-28 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] shimmer-paper"
                />
              ))}
            </div>
          ) : catsError ? (
            <div className="py-8 border border-[var(--line)] rounded-xl bg-[var(--surface)] flex flex-col items-center justify-center text-center gap-2.5">
              <p className="text-sm text-[var(--danger)]">{t.home.errCategories}</p>
              <button
                type="button"
                onClick={loadCategories}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                {t.states.retry}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-5 min-w-0">
              {/* Parent Categories with Nested Subcategories */}
              {categoryDirectory.groups.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
                  {categoryDirectory.groups.map(({ root, children, totalCount }) => (
                    <div
                      key={root.id ?? root.slug ?? root.name}
                      className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5 flex flex-col gap-3 min-w-0"
                    >
                      <button
                        type="button"
                        onClick={() => onNavigateToCategory(root.slug || root.name)}
                        className="flex items-baseline justify-between gap-2 text-left group cursor-pointer w-full min-w-0"
                      >
                        <span className="text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                          {root.name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                          {totalCount > 0 && <span>{formatNumber(totalCount)}</span>}
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                        </span>
                      </button>

                      {root.description && (
                        <p className="text-xs text-[var(--muted)] line-clamp-2 leading-relaxed">
                          {root.description}
                        </p>
                      )}

                      {children.length > 0 && (
                        <div className="pt-2.5 border-t border-[var(--line-subtle)] flex flex-wrap gap-1.5">
                          {children.map((child) => {
                            const count = child.total_book_count ?? child.book_count ?? 0;
                            return (
                              <button
                                key={child.id ?? child.slug ?? child.name}
                                type="button"
                                onClick={() => onNavigateToCategory(child.slug || child.name)}
                                className="min-h-[30px] px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface-subtle)]/70 hover:border-[var(--brand)] hover:text-[var(--brand)] text-xs text-[var(--ink)] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <span>{child.name}</span>
                                {count > 0 && (
                                  <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                    {formatNumber(count)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Standalone & Custom Reader-Created Categories */}
              {categoryDirectory.standalone.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 min-w-0">
                  {categoryDirectory.standalone.map((cat) => {
                    const count = cat.total_book_count ?? cat.book_count ?? 0;
                    return (
                      <button
                        key={cat.id ?? cat.slug ?? cat.name}
                        type="button"
                        onClick={() => onNavigateToCategory(cat.slug || cat.name)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)] px-3.5 py-3 flex items-center justify-between gap-2 text-left transition-colors group cursor-pointer min-w-0"
                      >
                        <span className="text-sm font-medium text-[var(--ink)] group-hover:text-[var(--brand)] truncate">
                          {cat.name}
                        </span>
                        <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                          {count > 0 ? formatNumber(count) : '→'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </RevealSection>

        {/* ═════════════════════════════════════════════════════════════
            5. FEATURED BOOKLISTS & FRANCHISES
           ═════════════════════════════════════════════════════════════ */}
        {featuredCollections.length > 0 && (
          <RevealSection
            ariaLabelledBy="section-somogro"
            className="flex flex-col gap-5 pt-2 min-w-0"
          >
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

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 min-w-0">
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
          </RevealSection>
        )}

      </div>

      {/* Smooth Scroll-to-Top Button (appears quietly on deep scroll) */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label={t.home.backToTop}
          title={t.home.backToTop}
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-30 w-10 h-10 rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:text-[var(--brand)] hover:border-[var(--brand)] shadow-elevated flex items-center justify-center transition-colors animate-scale-in cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
