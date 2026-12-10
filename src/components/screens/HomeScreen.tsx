import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshCw,
  Download,
  Star,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Clock,
  BookOpen,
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
import { AnimatedIcon } from '../ui/AnimatedIcon';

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

  // Folded Continue Reading strip (collapsed by default so everything fits under eye)
  const [continueExpanded, setContinueExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ebookbd:continue_expanded') === '1';
    } catch {
      return false;
    }
  });
  const toggleContinueExpanded = useCallback(() => {
    setContinueExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ebookbd:continue_expanded', next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);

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

  const firstContinueItem = continueItems[0] || null;
  const firstContinuePct =
    firstContinueItem && firstContinueItem.pages && firstContinueItem.pages > 0
      ? Math.min(100, Math.max(4, Math.round((firstContinueItem.last_page / firstContinueItem.pages) * 100)))
      : null;

  return (
    <div className="w-full min-w-0 bg-[var(--bg)] text-[var(--ink)]">
      <div className="w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-20 sm:pb-12 flex flex-col gap-6 sm:gap-7">

        {/* ═════════════════════════════════════════════════════════════
            1. BLENDED HERO SPOTLIGHT + FRAMELESS TOP 10 TRENDING SHELF
           ═════════════════════════════════════════════════════════════ */}
        <section aria-labelledby="section-trending-hero" className="min-w-0">
          <h1 id="section-trending-hero" className="sr-only">
            {t.home.trendingHeroTitle}
          </h1>

          {trendingLoading ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start min-w-0">
              <div className="lg:col-span-5 h-[168px] sm:h-[188px] rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper" />
              <div className="lg:col-span-7 h-[168px] sm:h-[188px] rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper" />
            </div>
          ) : trendingError ? (
            <div className="py-6 flex flex-col items-center justify-center text-center gap-2.5">
              <p className="text-sm text-[var(--danger)]">{t.home.errLatest}</p>
              <button
                type="button"
                onClick={loadTrending}
                className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <AnimatedIcon icon={RefreshCw} motion="sway" hoverOnly className="w-3.5 h-3.5" />
                {t.states.retry}
              </button>
            </div>
          ) : !activeHeroBook ? (
            <div className="py-6 text-center">
              <p className="text-sm text-[var(--muted)]">{t.home.emptyBooks}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-start min-w-0">
              {/* Frameless Ambient Hero Spotlight (Blends directly into page background) */}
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
                className="lg:col-span-5 relative w-full min-w-0 select-none flex flex-col justify-between gap-2.5 py-1"
              >
                {/* Soft radial ambient glow fading completely into --bg (zero rectangular edges) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-x-6 -inset-y-4 opacity-50 dark:opacity-35"
                  style={{
                    background:
                      'radial-gradient(closest-side at 28% 54%, var(--brand-100) 0%, transparent 100%)',
                  }}
                />

                {/* Minimal Top Meta + Borderless Prev/Next Controls */}
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums min-w-0 truncate">
                    <span className="text-[var(--vote)] shrink-0">
                      {t.home.heroTrendingRank(formatNumber(heroIndex + 1))}
                    </span>
                    {activeHeroBook.category && (
                      <>
                        <span className="text-[var(--muted)]/50" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => onNavigateToCategory(activeHeroBook.category)}
                          className="text-[var(--muted)] hover:text-[var(--ink)] hover:underline truncate cursor-pointer"
                        >
                          {activeHeroBook.category}
                        </button>
                      </>
                    )}
                    {activeHeroBook.rating_avg > 0 && (
                      <>
                        <span className="text-[var(--muted)]/50 shrink-0" aria-hidden="true">·</span>
                      <span className="group inline-flex items-center gap-0.5 text-[var(--ink)] shrink-0">
                        <AnimatedIcon icon={Star} motion="pulse" hoverOnly fill="currentColor" className="w-3 h-3 text-amber-500" />
                        <span>{activeHeroBook.rating_avg.toFixed(1)}</span>
                      </span>
                    </>
                  )}
                </div>

                {trendingBooks.length > 1 && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <span className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums mr-1">
                      {formatNumber(heroIndex + 1).padStart(2, '0')}/{formatNumber(trendingBooks.length).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setHeroPaused(true);
                        goPrevHero();
                      }}
                      aria-label={lang === 'bn' ? 'আগের বই' : 'Previous featured book'}
                      className="group w-7 h-7 rounded-full hover:bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <AnimatedIcon icon={ChevronLeft} motion="bounce" hoverOnly className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeroPaused(true);
                        goNextHero();
                      }}
                      aria-label={lang === 'bn' ? 'পরের বই' : 'Next featured book'}
                      className="group w-7 h-7 rounded-full hover:bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-4 h-4" />
                    </button>
                  </div>
                )}
                </div>

                {/* Blended Spotlight Content */}
                <div
                  ref={heroStageRef}
                  key={`stage-${activeHeroBook.id}-${heroIndex}`}
                  className={`relative z-10 flex items-center gap-3.5 sm:gap-4 min-w-0 ${
                    slideDir === 'next' ? 'animate-hero-next' : 'animate-hero-prev'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectBook(activeHeroBook)}
                    aria-label={activeHeroBook.title}
                    className="group relative w-20 sm:w-24 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] shrink-0 cursor-pointer transition-transform duration-200 hover:scale-[1.03]"
                  >
                    <BookCoverVisual book={activeHeroBook} size="md" priority />
                  </button>

                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => onSelectBook(activeHeroBook)}
                      className="group text-left cursor-pointer"
                    >
                      <h2 className="text-base sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight leading-snug line-clamp-2 group-hover:text-[var(--brand)] transition-colors">
                        {activeHeroBook.title}
                      </h2>
                    </button>

                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[var(--muted)] tabular-nums flex-wrap">
                      <span className="font-medium text-[var(--ink)]/90 truncate max-w-[160px]">
                        {activeHeroBook.author || t.book.unknownAuthor}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-[var(--brand)] font-semibold shrink-0">
                        <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3 h-3" />
                        <span>
                          {t.home.downloadsCountLabel(formatNumber(activeHeroBook.download_count || 0))}
                        </span>
                      </span>
                      {activeHeroBook.pages ? (
                        <>
                          <span className="hidden sm:inline" aria-hidden="true">·</span>
                          <span className="hidden sm:inline text-[var(--text-muted)] shrink-0">
                            {formatNumber(activeHeroBook.pages)} {t.book.pages}
                          </span>
                        </>
                      ) : null}
                    </div>

                    <p className="text-xs text-[var(--muted)] leading-snug line-clamp-1">
                      {activeHeroBook.description?.trim()
                        ? activeHeroBook.description.trim()
                        : lang === 'bn'
                        ? `${activeHeroBook.category || 'উন্মুক্ত পাঠাগার'} বিভাগের সর্বাধিক ডাউনলোডকৃত জনপ্রিয় ই-বুক।`
                        : `Top community-downloaded title in ${activeHeroBook.category || 'our digital library'}.`}
                    </p>

                    {/* Read CTA + Unboxed Info Action + Inline Dots */}
                    <div className="flex items-center justify-between gap-2 pt-1.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onQuickRead ? onQuickRead(activeHeroBook) : onSelectBook(activeHeroBook)
                          }
                          className="group min-h-[34px] px-4 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer active:scale-[0.98]"
                        >
                          <AnimatedIcon icon={BookOpen} motion="flutter" className="w-3.5 h-3.5 shrink-0" />
                          <span>{t.home.readNow}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectBook(activeHeroBook)}
                          aria-label={t.home.heroMoreInfo}
                          title={t.home.heroMoreInfo}
                          className="group min-h-[34px] px-2.5 rounded-full hover:bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <AnimatedIcon icon={Info} motion="pop" hoverOnly className="w-3.5 h-3.5 shrink-0" />
                          <span className="hidden sm:inline">{t.home.heroMoreInfo}</span>
                        </button>
                      </div>

                      {trendingBooks.length > 1 && (
                        <div className="hidden sm:flex items-center gap-1">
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
                                className={`h-1 rounded-full transition-all duration-200 cursor-pointer ${
                                  active
                                    ? 'w-4 bg-[var(--brand)]'
                                    : 'w-1.5 bg-[var(--muted)]/30 hover:bg-[var(--muted)]/55'
                                }`}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Frameless Top-10 Trending Shelf Beside Hero (Pure background, zero box) */}
              <div
                aria-labelledby="section-top-10"
                className="lg:col-span-7 min-w-0 flex flex-col justify-between gap-2.5 py-1"
              >
                <div className="flex items-baseline justify-between gap-2 border-b border-[var(--line-subtle)] pb-1.5">
                  <h2
                    id="section-top-10"
                    className="text-sm sm:text-base font-display font-bold text-[var(--ink)] tracking-tight truncate"
                  >
                    {t.home.trendingHeroTitle}
                  </h2>
                  <a
                    href="#/browse?sort=downloads"
                    className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
                  >
                    {t.home.viewAll} →
                  </a>
                </div>

                <div className="flex gap-3 sm:gap-3.5 overflow-x-auto snap-x snap-mandatory pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 no-scrollbar items-start">
                  {trendingBooks.map((book, idx) => (
                    <article
                      key={book.id}
                      onMouseEnter={() => prefetchBookDetail(book)}
                      className="w-[82px] sm:w-[92px] shrink-0 snap-start flex flex-col gap-1 group"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectBook(book)}
                        className="relative w-full aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] cursor-pointer text-left"
                        aria-label={book.title}
                      >
                        <BookCoverVisual book={book} size="md" priority={idx < 5} />
                        <div
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none"
                        />
                        <span className="absolute bottom-1 left-2 font-display font-bold text-xl sm:text-2xl leading-none text-white drop-shadow-md tabular-nums">
                          {formatNumber(idx + 1).padStart(2, '0')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectBook(book)}
                        className="text-left text-[11px] sm:text-xs font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-1 leading-tight cursor-pointer"
                      >
                        {book.title}
                      </button>
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--text-muted)] tabular-nums truncate">
                        <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-2.5 h-2.5 shrink-0" />
                        <span>{formatNumber(book.download_count || 0)}</span>
                      </span>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* ═════════════════════════════════════════════════════════════
            2. FOLDABLE FINISH MY READING STRIP (Frameless Hairline Row)
           ═════════════════════════════════════════════════════════════ */}
        {continueItems.length > 0 && (
          <section
            aria-labelledby="section-finish-reading"
            className="border-y border-[var(--line-subtle)] py-2 flex flex-col min-w-0"
          >
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <AnimatedIcon icon={Clock} motion="sway" className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                <h2
                  id="section-finish-reading"
                  className="text-xs sm:text-sm font-display font-bold text-[var(--ink)] tracking-tight whitespace-nowrap shrink-0"
                >
                  {t.home.finishReadingTitle}
                </h2>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                  ({formatNumber(continueItems.length)})
                </span>

                {!continueExpanded && firstContinueItem && (
                  <>
                    <span className="text-[var(--line)] hidden sm:inline" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => handleResumeContinueItem(firstContinueItem)}
                      className="hidden sm:inline-flex items-center gap-2 min-w-0 text-left hover:text-[var(--brand)] transition-colors cursor-pointer group"
                    >
                      <span className="w-5 aspect-[2/3] rounded-[2px] overflow-hidden bg-[var(--surface-subtle)] shrink-0 inline-block">
                        <BookCoverVisual
                          book={{
                            title: firstContinueItem.title,
                            author: firstContinueItem.author,
                            category: firstContinueItem.category,
                            cover_url: firstContinueItem.cover_url,
                            language: 'bn',
                            pages: firstContinueItem.pages,
                          }}
                          size="sm"
                        />
                      </span>
                      <span className="text-xs font-medium text-[var(--ink)] group-hover:text-[var(--brand)] truncate max-w-[200px] md:max-w-[280px]">
                        {firstContinueItem.title}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                        {t.reader.jumpToPage} {formatNumber(firstContinueItem.last_page)}
                        {firstContinueItem.pages ? `/${formatNumber(firstContinueItem.pages)}` : ''}
                        {firstContinuePct !== null ? ` (${formatNumber(firstContinuePct)}%)` : ''}
                      </span>
                      <span className="text-xs font-semibold text-[var(--brand)] whitespace-nowrap shrink-0">
                        {t.home.readNow} →
                      </span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href="#/library"
                  className="hidden md:inline text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
                >
                  {t.nav.library} →
                </a>

                <button
                  type="button"
                  onClick={toggleContinueExpanded}
                  aria-expanded={continueExpanded}
                  className="group min-h-[30px] px-2 rounded-md hover:bg-[var(--surface-subtle)] text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{continueExpanded ? t.home.continueFold : t.home.continueExpand}</span>
                  {continueExpanded ? (
                    <AnimatedIcon icon={ChevronUp} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                  ) : (
                    <AnimatedIcon icon={ChevronDown} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {!continueExpanded && firstContinueItem && (
              <button
                type="button"
                onClick={() => handleResumeContinueItem(firstContinueItem)}
                className="sm:hidden mt-1.5 pt-1.5 border-t border-[var(--line-subtle)]/70 flex items-center justify-between gap-2 text-left min-w-0 cursor-pointer"
              >
                <span className="text-xs font-medium text-[var(--ink)] truncate">
                  {firstContinueItem.title}
                </span>
                <span className="text-[11px] font-semibold text-[var(--brand)] tabular-nums whitespace-nowrap shrink-0">
                  {t.reader.jumpToPage} {formatNumber(firstContinueItem.last_page)} · {t.home.readNow} →
                </span>
              </button>
            )}

            {continueExpanded && (
              <div className="mt-2.5 pt-2.5 border-t border-[var(--line-subtle)]/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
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
                      className="group w-full min-w-0 text-left rounded-lg hover:bg-[var(--surface-subtle)]/70 p-1.5 -m-1.5 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <div className="w-9 aspect-[2/3] rounded-r-sm rounded-l-[2px] overflow-hidden bg-[var(--surface-subtle)] shrink-0">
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

                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <h3 className="text-xs font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] truncate transition-colors">
                          {item.title}
                        </h3>
                        {progressPct !== null && (
                          <div className="w-full h-1 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                            <div
                              className="h-full bg-[var(--brand)] rounded-full transition-all"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums">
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
            )}
          </section>
        )}

        {/* ═════════════════════════════════════════════════════════════
            3. NEWLY ADDED BOOKS & FRAMELESS COMMUNITY SIDE RAIL
           ═════════════════════════════════════════════════════════════ */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start min-w-0">
          <div aria-labelledby="section-newest" className="lg:col-span-8 min-w-0 w-full flex flex-col gap-3.5">
            <div className="flex items-baseline justify-between border-b border-[var(--line-subtle)] pb-2">
              <h2
                id="section-newest"
                className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight"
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
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <BookCardSkeleton key={i} />
                ))}
              </div>
            ) : latestError ? (
              <div className="py-8 flex flex-col items-center justify-center text-center gap-2.5">
                <p className="text-sm text-[var(--danger)]">{t.home.errLatest}</p>
                <button
                  type="button"
                  onClick={loadLatestBooks}
                  className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <AnimatedIcon icon={RefreshCw} motion="sway" hoverOnly className="w-3.5 h-3.5" />
                  {t.states.retry}
                </button>
              </div>
            ) : latestBooks.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm text-[var(--muted)]">{t.home.emptyBooks}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4 items-start">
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

          {/* Frameless Side Rail: Top Requests & Contribute */}
          <aside className="lg:col-span-4 min-w-0 w-full flex flex-col gap-5">
            <div className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between border-b border-[var(--line-subtle)] pb-2">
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
                <div className="flex flex-col gap-2.5 py-1">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-8 rounded bg-[var(--surface-subtle)]/70 shimmer-paper" />
                  ))}
                </div>
              ) : requestsError ? (
                <p className="text-xs text-[var(--danger)]">{t.home.errRequests}</p>
              ) : requests.length === 0 ? (
                <p className="text-xs text-[var(--muted)] py-1">{t.demand.emptyTitle}</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
                  {requests.map((req, idx) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 group"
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
                className="w-full min-h-[36px] px-3 rounded-full text-xs font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--brand-50)] text-[var(--ink)] hover:text-[var(--brand)] transition-colors flex items-center justify-center"
              >
                {t.demand.newRequestBtn}
              </a>
            </div>

            <a
              href="#/upload"
              className="pt-3 border-t border-[var(--line-subtle)] flex items-center justify-between gap-3 transition-colors group"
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
        </section>

        {/* ═════════════════════════════════════════════════════════════
            4. FRAMELESS CATEGORIES DIRECTORY (Clean Typography on Background)
           ═════════════════════════════════════════════════════════════ */}
        <RevealSection
          ariaLabelledBy="section-categories-directory"
          className="flex flex-col gap-4 min-w-0"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-subtle)] pb-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <h2
                id="section-categories-directory"
                className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight"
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-20 rounded-lg bg-[var(--surface-subtle)]/70 shimmer-paper"
                />
              ))}
            </div>
          ) : catsError ? (
            <div className="py-6 flex flex-col items-center justify-center text-center gap-2.5">
              <p className="text-sm text-[var(--danger)]">{t.home.errCategories}</p>
              <button
                type="button"
                onClick={loadCategories}
                className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 cursor-pointer"
              >
                <AnimatedIcon icon={RefreshCw} motion="sway" hoverOnly className="w-3.5 h-3.5" />
                {t.states.retry}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-5 min-w-0">
              {/* Parent Categories with Inline Subcategories (Zero rectangular frames) */}
              {categoryDirectory.groups.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-5 min-w-0">
                  {categoryDirectory.groups.map(({ root, children, totalCount }) => (
                    <div
                      key={root.id ?? root.slug ?? root.name}
                      className="flex flex-col gap-1.5 min-w-0"
                    >
                      <button
                        type="button"
                        onClick={() => onNavigateToCategory(root.slug || root.name)}
                        className="flex items-baseline justify-between gap-2 text-left group cursor-pointer w-full min-w-0 pb-1 border-b border-[var(--line-subtle)]"
                      >
                        <span className="text-sm sm:text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                          {root.name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                          {totalCount > 0 && <span>{formatNumber(totalCount)}</span>}
                          <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)]" />
                        </span>
                      </button>

                      {root.description && (
                        <p className="text-xs text-[var(--muted)] line-clamp-1 leading-relaxed">
                          {root.description}
                        </p>
                      )}

                      {children.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs">
                          {children.map((child, childIdx) => {
                            const count = child.total_book_count ?? child.book_count ?? 0;
                            return (
                              <React.Fragment key={child.id ?? child.slug ?? child.name}>
                                {childIdx > 0 && (
                                  <span className="text-[var(--line)]" aria-hidden="true">·</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onNavigateToCategory(child.slug || child.name)}
                                  className="text-[var(--muted)] hover:text-[var(--brand)] hover:underline transition-colors inline-flex items-baseline gap-1 cursor-pointer"
                                >
                                  <span>{child.name}</span>
                                  {count > 0 && (
                                    <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                      ({formatNumber(count)})
                                    </span>
                                  )}
                                </button>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Standalone & Custom Reader-Created Categories (Clean unboxed directory rows) */}
              {categoryDirectory.standalone.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-5 gap-y-1 min-w-0">
                  {categoryDirectory.standalone.map((cat) => {
                    const count = cat.total_book_count ?? cat.book_count ?? 0;
                    return (
                      <button
                        key={cat.id ?? cat.slug ?? cat.name}
                        type="button"
                        onClick={() => onNavigateToCategory(cat.slug || cat.name)}
                        className="py-2 border-b border-[var(--line-subtle)]/70 flex items-center justify-between gap-2 text-left transition-colors group cursor-pointer min-w-0"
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
            5. FEATURED BOOKLISTS & FRANCHISES (Frameless Playlist Shelf)
           ═════════════════════════════════════════════════════════════ */}
        {featuredCollections.length > 0 && (
          <RevealSection
            ariaLabelledBy="section-somogro"
            className="flex flex-col gap-4 min-w-0"
          >
            <div className="flex items-baseline justify-between border-b border-[var(--line-subtle)] pb-2">
              <h2
                id="section-somogro"
                className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight"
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
                  frameless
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
          className="group fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-30 w-10 h-10 rounded-full bg-[var(--surface-elevated)]/95 text-[var(--ink)] hover:text-[var(--brand)] shadow-elevated flex items-center justify-center transition-colors animate-scale-in cursor-pointer"
        >
          <AnimatedIcon icon={ArrowUp} motion="float" hoverOnly className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
