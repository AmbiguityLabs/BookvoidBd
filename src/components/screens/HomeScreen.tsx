import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshCw,
  Download,
  Star,
  ArrowUp,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Clock,
  BookOpen,
  Info,
  Flame,
  Sparkles,
  Compass,
  ListVideo,
  Upload,
  Plus,
  PenLine,
  Crown,
  Medal,
  Award,
} from 'lucide-react';
import type { AuthorSummary, Book, BookCollection, Category, BookRequest, ContinueReadingItem } from '../../types';
import {
  getCategories,
  getTopDownloadedBooks,
  getRecentlyAddedBooks,
  getTopRequests,
  getTopRequestsCacheKey,
  getContinueReading,
  prefetchBookDetail,
  getAuthorsDirectory,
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
  onSelectAuthor?: (authorName: string) => void;
  onNavigateToAuthors?: () => void;
}

interface CategoryGroup {
  root: Category;
  children: Category[];
  totalCount: number;
}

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
      { rootMargin: '80px 0px 80px 0px', threshold: 0.01 }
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

const HERO_AUTO_ADVANCE_MS = 4000;

interface HeroPosterCarouselProps {
  posters: Book[];
  activeIndex: number;
  onChangeIndex: (nextIndex: number) => void;
  onSelectBook: (book: Book) => void;
  ariaLabel: string;
}

const HeroPosterCarousel: React.FC<HeroPosterCarouselProps> = React.memo(
  ({ posters, activeIndex, onChangeIndex, onSelectBook, ariaLabel }) => {
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const [isCardHovered, setIsCardHovered] = useState<boolean>(false);
    const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
      typeof document !== 'undefined' ? document.hidden : false
    );
    const deckRef = useRef<HTMLDivElement | null>(null);
    const dragStartXRef = useRef<number | null>(null);
    const dragLastDxRef = useRef<number>(0);
    const dragMovedRef = useRef<boolean>(false);

    const safeIndex = posters.length > 0 ? Math.min(activeIndex, posters.length - 1) : 0;
    const activeBook = posters[safeIndex] || null;
    const isAutoSlidePaused = isDragging || isCardHovered || isTabHidden;

    const step = useCallback(
      (delta: number) => {
        if (posters.length <= 1) return;
        onChangeIndex((safeIndex + delta + posters.length) % posters.length);
      },
      [posters.length, safeIndex, onChangeIndex]
    );

    useEffect(() => {
      const handleVisibilityChange = () => {
        setIsTabHidden(document.hidden);
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, []);

    useEffect(() => {
      if (isAutoSlidePaused || posters.length <= 1) return;
      const timer = window.setTimeout(() => {
        onChangeIndex((safeIndex + 1) % posters.length);
      }, HERO_AUTO_ADVANCE_MS);
      return () => window.clearTimeout(timer);
    }, [isAutoSlidePaused, posters.length, safeIndex, onChangeIndex]);

    const applyDeckDragTransform = (dx: number, dragging: boolean) => {
      const el = deckRef.current;
      if (!el) return;
      el.style.transition = dragging
        ? 'none'
        : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = dx ? `translate3d(${Math.round(dx * 0.38)}px, 0, 0)` : 'translate3d(0, 0, 0)';
    };

    const handlePointerEnd = useCallback(() => {
      if (dragStartXRef.current === null) {
        setIsDragging(false);
        return;
      }
      const dx = dragLastDxRef.current;
      dragStartXRef.current = null;
      dragLastDxRef.current = 0;
      applyDeckDragTransform(0, false);
      setIsDragging(false);
      if (dx <= -40) {
        step(1);
      } else if (dx >= 40) {
        step(-1);
      }
      window.setTimeout(() => {
        dragMovedRef.current = false;
      }, 60);
    }, [step]);

    useEffect(() => {
      if (!isDragging) return;
      const onWinUp = () => handlePointerEnd();
      window.addEventListener('pointerup', onWinUp);
      window.addEventListener('pointercancel', onWinUp);
      window.addEventListener('blur', onWinUp);
      return () => {
        window.removeEventListener('pointerup', onWinUp);
        window.removeEventListener('pointercancel', onWinUp);
        window.removeEventListener('blur', onWinUp);
      };
    }, [isDragging, handlePointerEnd]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button[data-hero-nav="true"]')) return;
      dragStartXRef.current = e.clientX;
      dragLastDxRef.current = 0;
      dragMovedRef.current = false;
      setIsDragging(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragStartXRef.current === null) return;
      const rawDx = e.clientX - dragStartXRef.current;
      const clampedDx = Math.max(-160, Math.min(160, rawDx));
      if (Math.abs(rawDx) > 6) {
        dragMovedRef.current = true;
      }
      dragLastDxRef.current = clampedDx;
      applyDeckDragTransform(clampedDx, true);
    };

    if (!activeBook) return null;

    return (
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            step(-1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            step(1);
          }
        }}
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label={ariaLabel}
        className="group/hero relative w-full h-[310px] sm:h-[395px] md:h-[455px] lg:h-[500px] overflow-hidden select-none touch-pan-y cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-2xl"
      >
        {activeBook.cover_url && (
          <img
            src={activeBook.cover_url}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-[0.20] dark:opacity-[0.28] transition-opacity duration-200 pointer-events-none select-none will-change-[opacity]"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[var(--bg)]/45 via-transparent to-[var(--bg)] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[var(--bg)] via-transparent to-[var(--bg)] opacity-85 pointer-events-none"
        />

        {/* Interactive Centered Poster Deck */}
        <div
          ref={deckRef}
          className="relative z-10 w-full h-full flex items-center justify-center pb-5 will-change-transform"
        >
          {posters.map((posterBook, idx) => {
            const total = posters.length;
            let rel = idx - safeIndex;
            if (total > 2) {
              if (rel > total / 2) rel -= total;
              if (rel < -total / 2) rel += total;
            }
            const absRel = Math.abs(rel);
            if (absRel > 2) return null;

            const isCenter = rel === 0;
            const scale = isCenter ? 1 : absRel === 1 ? 0.8 : 0.64;
            const opacity = isCenter ? 1 : absRel === 1 ? 0.82 : 0.44;
            const zIndex = isCenter ? 30 : absRel === 1 ? 20 : 10;
            const translatePct = rel * 76;

            return (
              <button
                key={posterBook.id}
                type="button"
                aria-label={posterBook.title}
                onMouseEnter={() => {
                  prefetchBookDetail(posterBook);
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse' && isCenter) setIsCardHovered(true);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === 'mouse') setIsCardHovered(false);
                }}
                onClick={() => {
                  if (dragMovedRef.current) return;
                  if (isCenter) {
                    onSelectBook(posterBook);
                  } else {
                    onChangeIndex(idx);
                  }
                }}
                style={{
                  transform: `translate3d(${translatePct}%, 0, 0) scale3d(${scale}, ${scale}, 1)`,
                  opacity,
                  zIndex,
                }}
                className={`absolute w-[182px] sm:w-[235px] md:w-[272px] lg:w-[300px] aspect-[2/3] rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] transition-[transform,opacity] duration-260 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,opacity] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
                  isCenter ? 'shadow-2xl' : 'hover:opacity-95'
                }`}
              >
                <BookCoverVisual book={posterBook} size="lg" priority={absRel <= 1} />
              </button>
            );
          })}
        </div>

        {/* Subtle Edge Arrows (desktop hover + mobile accessible) */}
        {posters.length > 1 && (
          <>
            <button
              type="button"
              data-hero-nav="true"
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setIsCardHovered(true);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') setIsCardHovered(false);
              }}
              onClick={(e) => {
                e.stopPropagation();
                step(-1);
              }}
              aria-label="Previous poster"
              className="touch-press absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-40 w-9 h-9 sm:w-10 sm:h-10 vector-dock-control inline-flex items-center justify-center sm:opacity-0 sm:group-hover/hero:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              data-hero-nav="true"
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setIsCardHovered(true);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') setIsCardHovered(false);
              }}
              onClick={(e) => {
                e.stopPropagation();
                step(1);
              }}
              aria-label="Next poster"
              className="touch-press absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-40 w-9 h-9 sm:w-10 sm:h-10 vector-dock-control inline-flex items-center justify-center sm:opacity-0 sm:group-hover/hero:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {/* Minimal Interactive Slide Dots with Live Auto-Advance Progress */}
            <div
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setIsCardHovered(true);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') setIsCardHovered(false);
              }}
              className="absolute bottom-1.5 inset-x-0 z-40 flex items-center justify-center gap-1.5 px-4"
            >
              {posters.map((item, idx) => {
                const isActiveDot = idx === safeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-hero-nav="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangeIndex(idx);
                    }}
                    aria-label={item.title}
                    aria-current={isActiveDot ? 'true' : undefined}
                    className={`h-1.5 rounded-full overflow-hidden transition-[width,background-color] duration-200 cursor-pointer ${
                      isActiveDot
                        ? 'w-7 bg-[var(--muted)]/25'
                        : 'w-1.5 bg-[var(--muted)]/40 hover:bg-[var(--muted)]/80'
                    }`}
                  >
                    {isActiveDot && (
                      <span
                        key={`progress-${safeIndex}-${isAutoSlidePaused ? 'paused' : 'active'}`}
                        className={`block h-full w-full origin-left bg-[var(--brand)] rounded-full ${
                          isAutoSlidePaused ? '' : 'hero-dot-progress'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }
);

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectBook,
  onQuickRead,
  onNavigateToCategory,
  onNavigateToBrowse,
  onSelectAuthor,
  onNavigateToAuthors,
}) => {
  const { user, isLoading: authLoading } = useAuth();
  const uid = user?.id;
  const { t, lang, formatNumber } = useI18n();

  // 1. Top 10 Trending by Download Count + Interactive Poster Hero
  const [trendingBooks, setTrendingBooks] = useState<Book[]>([]);
  const [trendingLoading, setTrendingLoading] = useState<boolean>(true);
  const [trendingError, setTrendingError] = useState<boolean>(false);
  const [heroIndex, setHeroIndex] = useState<number>(0);

  // 2. Finish My Reading (Folded by default)
  const [continueItems, setContinueItems] = useState<ContinueReadingItem[]>([]);

  // 3. Newly Added Books & Requests
  const [latestBooks, setLatestBooks] = useState<Book[]>([]);
  const [latestLoading, setLatestLoading] = useState<boolean>(true);
  const [latestError, setLatestError] = useState<boolean>(false);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [requestsError, setRequestsError] = useState<boolean>(false);

  // 4. Categories Directory (all category descriptions folded initially)
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [catsLoading, setCatsLoading] = useState<boolean>(true);
  const [catsError, setCatsError] = useState<boolean>(false);
  const [dirSubtitleOpen, setDirSubtitleOpen] = useState<boolean>(false);
  const [openCatDescKeys, setOpenCatDescKeys] = useState<Record<string, boolean>>({});

  // 5. Featured Booklists & Franchises + Authors Showcase
  const [featuredCollections, setFeaturedCollections] = useState<BookCollection[]>([]);
  const [featuredAuthors, setFeaturedAuthors] = useState<AuthorSummary[]>([]);

  // Scroll affordance
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);

  // Folded Continue Reading strip (collapsed by default)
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

  const toggleCatDesc = useCallback((key: string) => {
    setOpenCatDescKeys((prev) => ({ ...prev, [key]: !prev[key] }));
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

  const loadAuthors = useCallback(async () => {
    try {
      const list = await getAuthorsDirectory();
      if (mountedRef.current) setFeaturedAuthors(list.slice(0, 10));
    } catch {
      if (mountedRef.current) setFeaturedAuthors([]);
    }
  }, []);

  // Public catalog data + SWR subscriptions
  useEffect(() => {
    loadTrending();
    loadLatestBooks();
    loadCategories();
    loadAuthors();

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
      loadAuthors();
    };
    const handleCategoriesChanged = () => {
      loadCategories();
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    window.addEventListener('ebookbd:categories_changed', handleCategoriesChanged);
    return () => {
      unsubTrending();
      unsubCats();
      unsubNewest();
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
      window.removeEventListener('ebookbd:categories_changed', handleCategoriesChanged);
    };
  }, [loadTrending, loadCategories, loadLatestBooks, loadCollections, loadAuthors]);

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

  // Structured Category Directory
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

  const heroPosters = useMemo(() => {
    const withCovers = trendingBooks.filter((b) => Boolean(b.cover_url));
    return withCovers.length > 0 ? withCovers : trendingBooks;
  }, [trendingBooks]);

  // Keep hero poster index valid
  useEffect(() => {
    if (heroPosters.length > 0 && heroIndex >= heroPosters.length) {
      setHeroIndex(0);
    }
  }, [heroPosters.length, heroIndex]);

  const activeHeroIndex = heroPosters.length > 0 ? Math.min(heroIndex, heroPosters.length - 1) : 0;
  const activeHeroBook = heroPosters[activeHeroIndex] || null;
  const activeTrendingHighlightId = activeHeroBook?.id || null;

  const firstContinueItem = continueItems[0] || null;
  const firstContinuePct =
    firstContinueItem && firstContinueItem.pages && firstContinueItem.pages > 0
      ? Math.min(100, Math.max(4, Math.round((firstContinueItem.last_page / firstContinueItem.pages) * 100)))
      : null;

  return (
    <div className="w-full min-w-0 bg-[var(--bg)] text-[var(--ink)]">
      <div className="w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 pt-3 sm:pt-5 pb-20 sm:pb-12 flex flex-col gap-6 sm:gap-7">

        {/* ═════════════════════════════════════════════════════════════
            1. LARGE INTERACTIVE POSTER-ONLY HERO SLIDER (No descriptions/text)
           ═════════════════════════════════════════════════════════════ */}
        <section aria-label={t.home.trendingHeroTitle} className="min-w-0 flex flex-col gap-5">
          {trendingLoading ? (
            <div className="flex flex-col gap-5">
              <div className="w-full h-[300px] sm:h-[380px] md:h-[440px] flex items-center justify-center gap-4 overflow-hidden">
                <div className="hidden sm:block w-36 md:w-44 aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/55 shimmer-paper opacity-70" />
                <div className="w-48 sm:w-56 md:w-64 aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/80 shimmer-paper" />
                <div className="hidden sm:block w-36 md:w-44 aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/55 shimmer-paper opacity-70" />
              </div>
              <div className="vector-panel p-4 flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-28 rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper" />
                  ))}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {[4, 5, 6, 7, 8, 9, 10].map((i) => (
                    <div key={i} className="h-32 rounded-xl bg-[var(--surface-subtle)]/55 shimmer-paper" />
                  ))}
                </div>
              </div>
            </div>
          ) : trendingError ? (
            <div className="py-8 flex flex-col items-center justify-center text-center gap-2.5">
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
          ) : heroPosters.length === 0 || !activeHeroBook ? (
            <div className="py-6 text-center">
              <p className="text-sm text-[var(--muted)]">{t.home.emptyBooks}</p>
            </div>
          ) : (
            <>
              <HeroPosterCarousel
                posters={heroPosters}
                activeIndex={activeHeroIndex}
                onChangeIndex={setHeroIndex}
                onSelectBook={onSelectBook}
                ariaLabel={t.home.trendingHeroTitle}
              />

              {/* Self-Explanatory Top 10 Ranked Bookshelf Leaderboard */}
              {(() => {
                const topTen = trendingBooks.slice(0, 10);
                const podiumBooks = topTen.slice(0, 3);
                const shelfBooks = topTen.slice(3, 10);
                const maxDownloads = Math.max(
                  1,
                  ...topTen.map((b) => b.download_count || 0)
                );

                return (
                  <div className="vector-panel overflow-hidden min-w-0">
                    {/* Shelf Header Explaining Rank Basis Immediately */}
                    <div className="px-4 sm:px-5 py-3 border-b border-[var(--line-subtle)] bg-[var(--surface-subtle)]/35 flex items-center justify-between gap-3 min-w-0">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[var(--vote-bg)] border border-[var(--vote)]/20 text-[var(--vote)] flex items-center justify-center shrink-0">
                          <AnimatedIcon icon={Flame} motion="pulse" className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex flex-col">
                          <div className="flex items-center gap-2 min-w-0">
                            <h2 className="text-sm sm:text-base font-display font-bold text-[var(--ink)] tracking-tight truncate">
                              {t.home.trendingHeroTitle}
                            </h2>
                            <span className="text-xs font-bold text-[var(--vote)] tabular-nums shrink-0">
                              #1–{formatNumber(topTen.length)}
                            </span>
                          </div>
                          <p className="text-[11px] sm:text-xs text-[var(--muted)] truncate">
                            {t.home.trendingHeroSubtitle}
                          </p>
                        </div>
                      </div>

                      <a
                        href="#/browse?sort=downloads"
                        aria-label={t.home.viewAll}
                        title={t.home.viewAll}
                        className="group inline-flex items-center gap-1 px-3 py-1.5 rounded-full vector-dock-item text-xs font-semibold text-[var(--brand)] whitespace-nowrap shrink-0"
                      >
                        <span className="hidden sm:inline">{t.home.viewAll}</span>
                        <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4" />
                      </a>
                    </div>

                    {/* Tier 1: Podium Top 3 Leaders (#1 Gold, #2 Silver, #3 Bronze) */}
                    <div className="p-3 sm:p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5 min-w-0">
                      {podiumBooks.map((book, idx) => {
                        const isFirst = idx === 0;
                        const isActive = book.id === activeTrendingHighlightId;
                        const heroMatchIdx = heroPosters.findIndex((p) => p.id === book.id);
                        const ratio = Math.max(0.14, (book.download_count || 0) / maxDownloads);

                        const medalConfig =
                          idx === 0
                            ? {
                                Icon: Crown,
                                ring: 'border-amber-500/45 bg-gradient-to-br from-amber-500/[0.08] via-[var(--surface)] to-[var(--surface)]',
                                crest: 'text-amber-600 dark:text-amber-400',
                                bar: 'bg-amber-500',
                              }
                            : idx === 1
                              ? {
                                  Icon: Medal,
                                  ring: 'border-slate-400/45 dark:border-slate-500/45 bg-[var(--surface)]',
                                  crest: 'text-slate-600 dark:text-slate-300',
                                  bar: 'bg-[var(--brand)]',
                                }
                              : {
                                  Icon: Award,
                                  ring: 'border-orange-500/35 bg-[var(--surface)]',
                                  crest: 'text-orange-700 dark:text-orange-400',
                                  bar: 'bg-[var(--brand)]/85',
                                };

                        const CrestIcon = medalConfig.Icon;

                        return (
                          <div
                            key={book.id}
                            role="button"
                            tabIndex={0}
                            onMouseEnter={() => prefetchBookDetail(book)}
                            onClick={() => onSelectBook(book)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectBook(book);
                              }
                            }}
                            className={`group relative rounded-xl border p-3 sm:p-3.5 flex items-end gap-3 transition-all cursor-pointer min-w-0 shadow-[var(--shadow-card)] hover:border-[var(--brand)]/60 ${
                              isFirst ? 'col-span-2 sm:col-span-1' : ''
                            } ${medalConfig.ring} ${
                              isActive ? 'ring-2 ring-[var(--brand)] border-[var(--brand)]' : ''
                            }`}
                          >
                            {/* Standing Physical Book Cover Resting on Shelf Ledge */}
                            <div className="flex flex-col items-center shrink-0">
                              <div
                                className={`${
                                  isFirst ? 'w-16 sm:w-[70px]' : 'w-12 sm:w-[60px]'
                                } aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)]`}
                              >
                                <BookCoverVisual book={book} size="sm" priority />
                              </div>
                              <div
                                aria-hidden="true"
                                className="w-[112%] h-[3px] rounded-full bg-gradient-to-b from-[var(--border-strong)]/85 to-[var(--border-strong)]/30 mt-0.5 shadow-[0_2px_4px_rgba(0,0,0,0.18)]"
                              />
                            </div>

                            {/* Rank Crest, Title, Author & Download Demand Gauge */}
                            <div className="flex-1 min-w-0 flex flex-col justify-between gap-2 self-stretch">
                              <div className="flex items-start justify-between gap-1.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (heroMatchIdx >= 0) setHeroIndex(heroMatchIdx);
                                  }}
                                  title={t.home.heroTrendingRank(idx + 1)}
                                  className={`inline-flex items-center gap-1 text-xs font-display font-bold tabular-nums cursor-pointer hover:opacity-80 ${medalConfig.crest}`}
                                >
                                  <CrestIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>#{formatNumber(idx + 1)}</span>
                                </button>

                                {onQuickRead && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onQuickRead(book);
                                    }}
                                    title={t.home.readNow}
                                    aria-label={`${t.home.readNow}: ${book.title}`}
                                    className="touch-press w-7 h-7 vector-dock-control inline-flex items-center justify-center shrink-0 cursor-pointer"
                                  >
                                    <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="min-w-0 flex flex-col gap-0.5">
                                <h3 className="text-xs sm:text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] line-clamp-2 leading-snug transition-colors">
                                  {book.title}
                                </h3>
                                <p className="text-[11px] text-[var(--muted)] truncate">
                                  {book.author || t.book.unknownAuthor}
                                </p>
                              </div>

                              {/* Proportional Download Meter Showing Rank Order */}
                              <div className="flex flex-col gap-1 min-w-0">
                                <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-[var(--ink)] tabular-nums">
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <Download className="w-3 h-3 text-[var(--brand)] shrink-0" aria-hidden="true" />
                                    <span>{t.home.downloadsCountLabel(formatNumber(book.download_count || 0))}</span>
                                  </span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                                  <div
                                    className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${medalConfig.bar}`}
                                    style={{ transform: `scaleX(${ratio})` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Tier 2: Ranks #4 – #10 Standing Shelf Ledge */}
                    {shelfBooks.length > 0 && (
                      <div className="border-t border-[var(--line-subtle)] px-3 sm:px-4 pt-3.5 pb-3.5 bg-[var(--surface-subtle)]/20">
                        <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory -mx-3 px-3 sm:mx-0 sm:px-0 pb-1 lg:grid lg:grid-cols-7 lg:gap-2.5 lg:overflow-visible no-scrollbar min-w-0">
                          {shelfBooks.map((book, offsetIdx) => {
                            const rank = offsetIdx + 4;
                            const isActive = book.id === activeTrendingHighlightId;
                            const heroMatchIdx = heroPosters.findIndex((p) => p.id === book.id);
                            const ratio = Math.max(0.1, (book.download_count || 0) / maxDownloads);

                            return (
                              <div
                                key={book.id}
                                role="button"
                                tabIndex={0}
                                onMouseEnter={() => prefetchBookDetail(book)}
                                onClick={() => onSelectBook(book)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelectBook(book);
                                  }
                                }}
                                className={`group w-[134px] sm:w-[146px] lg:w-auto shrink-0 snap-start vector-card p-2.5 flex flex-col justify-between gap-2 cursor-pointer min-w-0 ${
                                  isActive ? 'ring-2 ring-[var(--brand)] border-[var(--brand)]' : ''
                                }`}
                              >
                                {/* Rank index + quick read orb */}
                                <div className="flex items-center justify-between gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (heroMatchIdx >= 0) setHeroIndex(heroMatchIdx);
                                    }}
                                    title={t.home.heroTrendingRank(rank)}
                                    className={`text-xs font-display font-bold tabular-nums cursor-pointer ${
                                      isActive ? 'text-[var(--brand)]' : 'text-[var(--text-muted)] hover:text-[var(--brand)]'
                                    }`}
                                  >
                                    #{formatNumber(rank).padStart(2, '0')}
                                  </button>

                                  {onQuickRead && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onQuickRead(book);
                                      }}
                                      title={t.home.readNow}
                                      aria-label={`${t.home.readNow}: ${book.title}`}
                                      className="touch-press w-6 h-6 vector-dock-control inline-flex items-center justify-center shrink-0 cursor-pointer"
                                    >
                                      <BookOpen className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>

                                {/* Upright Standing Book Cover on Shelf Ledge */}
                                <div className="flex flex-col items-center my-0.5">
                                  <div className="w-14 sm:w-16 aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)]">
                                    <BookCoverVisual book={book} size="sm" />
                                  </div>
                                  <div
                                    aria-hidden="true"
                                    className="w-4/5 h-[3px] rounded-full bg-gradient-to-b from-[var(--border-strong)]/80 to-transparent mt-0.5 shadow-[0_2px_4px_rgba(0,0,0,0.16)]"
                                  />
                                </div>

                                {/* Title + Proportional Download Meter */}
                                <div className="flex flex-col gap-1 min-w-0">
                                  <h3
                                    className={`text-xs font-semibold line-clamp-1 leading-snug transition-colors ${
                                      isActive
                                        ? 'text-[var(--brand)]'
                                        : 'text-[var(--ink)] group-hover:text-[var(--brand)]'
                                    }`}
                                  >
                                    {book.title}
                                  </h3>
                                  <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] tabular-nums min-w-0">
                                    <span className="truncate">{book.author || t.book.unknownAuthor}</span>
                                    <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--ink)] shrink-0">
                                      <Download className="w-2.5 h-2.5 text-[var(--brand)]" aria-hidden="true" />
                                      <span>{formatNumber(book.download_count || 0)}</span>
                                    </span>
                                  </div>
                                  <div className="w-full h-1 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                                    <div
                                      className="h-full w-full origin-left rounded-full bg-[var(--brand)]/75"
                                      style={{ transform: `scaleX(${ratio})` }}
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </section>

        {/* ═════════════════════════════════════════════════════════════
            2. FOLDED CONTINUE READING STRIP (Unified Card Vector)
           ═════════════════════════════════════════════════════════════ */}
        {continueItems.length > 0 && (
          <section
            aria-labelledby="section-finish-reading"
            className="vector-panel px-4 py-3 flex flex-col min-w-0"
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
                        {formatNumber(firstContinueItem.last_page)}
                        {firstContinueItem.pages ? `/${formatNumber(firstContinueItem.pages)}` : ''}
                        {firstContinuePct !== null ? ` (${formatNumber(firstContinuePct)}%)` : ''}
                      </span>
                      <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href="#/library"
                  aria-label={t.nav.library}
                  title={t.nav.library}
                  className="hidden md:inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0"
                >
                  <span>{t.nav.library}</span>
                  <ArrowRight className="w-3 h-3" />
                </a>

                <button
                  type="button"
                  onClick={toggleContinueExpanded}
                  aria-expanded={continueExpanded}
                  aria-label={continueExpanded ? t.home.continueFold : t.home.continueExpand}
                  title={continueExpanded ? t.home.continueFold : t.home.continueExpand}
                  className="group w-8 h-8 vector-dock-control inline-flex items-center justify-center shrink-0 cursor-pointer touch-press"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      continueExpanded ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {!continueExpanded && firstContinueItem && (
              <button
                type="button"
                onClick={() => handleResumeContinueItem(firstContinueItem)}
                className="sm:hidden mt-2 pt-2 border-t border-[var(--line-subtle)]/70 flex items-center justify-between gap-2 text-left min-w-0 cursor-pointer"
              >
                <span className="text-xs font-medium text-[var(--ink)] truncate">
                  {firstContinueItem.title}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand)] tabular-nums whitespace-nowrap shrink-0">
                  <span>{formatNumber(firstContinueItem.last_page)}</span>
                  <BookOpen className="w-3.5 h-3.5" />
                </span>
              </button>
            )}

            {continueExpanded && (
              <div className="mt-3 pt-3 border-t border-[var(--line-subtle)]/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 min-w-0 animate-fade-in">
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
                      className="group w-full min-w-0 text-left vector-subcard hover:border-[var(--brand)]/50 hover:bg-[var(--surface)] p-2.5 flex items-center gap-2.5 transition-colors cursor-pointer"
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
                          <div className="w-full h-1 rounded-full bg-[var(--surface)] overflow-hidden">
                            <div
                              className="h-full w-full origin-left bg-[var(--brand)] rounded-full transition-transform duration-200 ease-out"
                              style={{ transform: `scaleX(${progressPct / 100})` }}
                            />
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums">
                          <span className="text-[var(--text-muted)]">
                            {formatNumber(item.last_page)}
                            {item.pages ? `/${formatNumber(item.pages)}` : ''}
                          </span>
                          <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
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
            3. NEWLY ADDED BOOKS & ICON-LED COMMUNITY SIDE RAIL
           ═════════════════════════════════════════════════════════════ */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start min-w-0">
          <div aria-labelledby="section-newest" className="lg:col-span-8 min-w-0 w-full flex flex-col gap-3.5">
            <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <AnimatedIcon icon={Sparkles} motion="pulse" className="w-4 h-4 text-[var(--brand)] shrink-0" />
                <h2
                  id="section-newest"
                  className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
                >
                  {t.home.newlyAddedTitle}
                </h2>
              </div>
              <a
                href="#/browse?sort=newest"
                aria-label={t.home.viewAll}
                title={t.home.viewAll}
                className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4" />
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

          {/* Unified Showcase Side Rail: Requests & Upload */}
          <aside className="lg:col-span-4 min-w-0 w-full flex flex-col gap-4">
            <div className="vector-panel p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <AnimatedIcon icon={Flame} motion="pulse" className="w-4 h-4 text-[var(--vote)] shrink-0" />
                  <h3 className="text-base font-display font-bold text-[var(--ink)] truncate">
                    {t.demand.title}
                  </h3>
                </div>
                <a
                  href="#/demand"
                  aria-label={t.home.viewAll}
                  title={t.home.viewAll}
                  className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
                >
                  <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4" />
                </a>
              </div>

              {requestsLoading ? (
                <div className="flex flex-col gap-2 py-1">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-10 rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper" />
                  ))}
                </div>
              ) : requestsError ? (
                <p className="text-xs text-[var(--danger)]">{t.home.errRequests}</p>
              ) : requests.length === 0 ? (
                <p className="text-xs text-[var(--muted)] py-1">{t.demand.emptyTitle}</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {requests.map((req, idx) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="vector-subcard p-2.5 hover:border-[var(--brand)]/50 hover:bg-[var(--surface)] transition-colors flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {req.cover_url ? (
                          <div className="w-7 aspect-[2/3] rounded-[3px] overflow-hidden bg-[var(--surface-subtle)] border border-[var(--line)]/70 shrink-0">
                            <img
                              src={req.cover_url}
                              alt={req.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums shrink-0 w-7 text-center">
                            {formatNumber(idx + 1).padStart(2, '0')}
                          </span>
                        )}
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

                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--vote)] tabular-nums shrink-0">
                        <AnimatedIcon icon={ArrowUp} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                        <span>{formatNumber(req.vote_count)}</span>
                      </span>
                    </a>
                  ))}
                </div>
              )}

              <a
                href="#/demand?new=1"
                className="group w-full min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/55 hover:border-[var(--brand)] hover:text-[var(--brand)] text-xs font-semibold text-[var(--ink)] transition-colors flex items-center justify-center gap-1.5"
              >
                <AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-3.5 h-3.5" />
                <span>{t.demand.newRequestBtn}</span>
              </a>

              <a
                href="#/upload"
                className="pt-2.5 border-t border-[var(--line-subtle)] flex items-center justify-between gap-3 transition-colors group"
              >
                <span className="inline-flex items-center gap-2 text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors min-w-0 truncate">
                  <AnimatedIcon icon={Upload} motion="float" hoverOnly className="w-4 h-4 text-[var(--brand)] shrink-0" />
                  <span className="truncate">{t.home.contributeCta}</span>
                </span>
                <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4 text-[var(--brand)] shrink-0" />
              </a>
            </div>
          </aside>
        </section>

        {/* ═════════════════════════════════════════════════════════════
            4. FRAMELESS CATEGORIES DIRECTORY (All descriptions folded by default)
           ═════════════════════════════════════════════════════════════ */}
        <RevealSection
          ariaLabelledBy="section-categories-directory"
          className="flex flex-col gap-4 min-w-0"
        >
          <div className="flex flex-col gap-1.5 border-b border-[var(--line-subtle)] pb-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AnimatedIcon icon={Compass} motion="sway" className="w-4 h-4 text-[var(--brand)] shrink-0" />
                <h2
                  id="section-categories-directory"
                  className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
                >
                  {t.home.categoriesDirectoryTitle}
                </h2>
                {t.home.categoriesDirectorySubtitle && (
                  <button
                    type="button"
                    onClick={() => setDirSubtitleOpen((v) => !v)}
                    aria-expanded={dirSubtitleOpen}
                    aria-label={lang === 'bn' ? 'পরিচিতি' : 'Info'}
                    title={lang === 'bn' ? 'পরিচিতি' : 'Info'}
                    className="group p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--brand)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer shrink-0"
                  >
                    <AnimatedIcon icon={Info} motion="pulse" hoverOnly className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onNavigateToBrowse}
                aria-label={t.browse.allCategories}
                title={t.browse.allCategories}
                className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="hidden sm:inline">{t.browse.allCategories}</span>
                <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4" />
              </button>
            </div>

            {dirSubtitleOpen && t.home.categoriesDirectorySubtitle && (
              <p className="text-xs text-[var(--muted)] animate-fade-in">
                {t.home.categoriesDirectorySubtitle}
              </p>
            )}
          </div>

          {catsLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-16 rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper"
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
              {categoryDirectory.groups.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-5 min-w-0">
                  {categoryDirectory.groups.map(({ root, children, totalCount }) => {
                    const catKey = String(root.id ?? root.slug ?? root.name);
                    const isDescOpen = !!openCatDescKeys[catKey];
                    return (
                      <div key={catKey} className="flex flex-col gap-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--line-subtle)] min-w-0">
                          <button
                            type="button"
                            onClick={() => onNavigateToCategory(root.slug || root.name)}
                            className="flex items-baseline justify-between gap-2 text-left group cursor-pointer flex-1 min-w-0"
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
                            <button
                              type="button"
                              onClick={() => toggleCatDesc(catKey)}
                              aria-expanded={isDescOpen}
                              aria-label={root.name}
                              className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--brand)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer shrink-0"
                            >
                              <Info className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {root.description && isDescOpen && (
                          <p className="text-xs text-[var(--muted)] leading-relaxed animate-fade-in">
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
                    );
                  })}
                </div>
              )}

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
            5. FEATURED BOOKLISTS & FRANCHISES
           ═════════════════════════════════════════════════════════════ */}
        {featuredCollections.length > 0 && (
          <RevealSection
            ariaLabelledBy="section-somogro"
            className="flex flex-col gap-4 min-w-0"
          >
            <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <AnimatedIcon icon={ListVideo} motion="float" className="w-4 h-4 text-[var(--brand)] shrink-0" />
                <h2
                  id="section-somogro"
                  className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
                >
                  {t.collections.homeSectionTitle}
                </h2>
              </div>
              <a
                href="#/collections"
                aria-label={t.home.viewAll}
                title={t.home.viewAll}
                className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 min-w-0">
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

        {/* ═════════════════════════════════════════════════════════════
            6. BROWSE BY AUTHOR SHOWCASE
           ═════════════════════════════════════════════════════════════ */}
        {featuredAuthors.length > 0 && (
          <RevealSection
            ariaLabelledBy="section-authors"
            className="flex flex-col gap-4 min-w-0"
          >
            <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <AnimatedIcon icon={PenLine} motion="wiggle" className="w-4 h-4 text-[var(--brand)] shrink-0" />
                <h2
                  id="section-authors"
                  className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
                >
                  {t.authors.homeSectionTitle}
                </h2>
              </div>
              <a
                href="#/authors"
                onClick={(e) => {
                  if (onNavigateToAuthors) {
                    e.preventDefault();
                    onNavigateToAuthors();
                  }
                }}
                aria-label={t.home.viewAll}
                title={t.home.viewAll}
                className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <AnimatedIcon icon={ArrowRight} motion="bounce" hoverOnly className="w-4 h-4" />
              </a>
            </div>

            <div className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-3 md:grid-cols-5 sm:gap-3.5 no-scrollbar min-w-0">
              {featuredAuthors.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    if (onSelectAuthor) onSelectAuthor(item.name);
                    else window.location.hash = `#/author/${encodeURIComponent(item.name)}`;
                  }}
                  className="group w-[148px] sm:w-auto shrink-0 snap-start vector-card p-3 flex flex-col items-center text-center gap-2 cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-full overflow-hidden border border-[var(--line)] bg-[var(--brand-50)] text-[var(--brand)] font-display font-bold text-base flex items-center justify-center shrink-0">
                    {item.avatar_url ? (
                      <img
                        src={item.avatar_url}
                        alt={item.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span>{item.name.charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="flex flex-col min-w-0 w-full">
                    <span className="text-xs sm:text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] truncate transition-colors">
                      {item.name}
                    </span>
                    <span className="text-[11px] text-[var(--muted)] tabular-nums truncate">
                      {formatNumber(item.book_count)} {lang === 'bn' ? 'টি বই' : 'books'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </RevealSection>
        )}

      </div>

      {/* Scroll-to-Top Frosted Dock Orb */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label={t.home.backToTop}
          title={t.home.backToTop}
          className="group fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-30 w-10 h-10 vector-dock-control flex items-center justify-center animate-scale-in cursor-pointer"
        >
          <AnimatedIcon icon={ArrowUp} motion="float" hoverOnly className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
