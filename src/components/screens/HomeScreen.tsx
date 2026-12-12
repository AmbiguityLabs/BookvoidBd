import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowUp,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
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
  getHomeAuthorsSummary,
} from '../../api/supabase';
import {
  getPublicCollections,
  buildCatalogPreviewCollections,
} from '../../api/collections';
import { peekCached, subscribeCacheKey } from '../../api/cache';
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
}> = ({ children, className = '', ariaLabelledBy }) => (
  <section
    aria-labelledby={ariaLabelledBy}
    className={`perf-section ${className}`}
  >
    {children}
  </section>
);

const HERO_AUTO_ADVANCE_MS = 4000;

interface HeroPosterCarouselProps {
  posters: Book[];
  activeIndex: number;
  onChangeIndex: (nextIndex: number) => void;
  onSelectBook: (book: Book) => void;
  rankById?: Map<string, number>;
  ariaLabel: string;
}

const HeroPosterCarousel: React.FC<HeroPosterCarouselProps> = React.memo(
  ({ posters, activeIndex, onChangeIndex, onSelectBook, rankById, ariaLabel }) => {
    const { formatNumber } = useI18n();
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const [isCardHovered, setIsCardHovered] = useState<boolean>(false);
    const [isInViewport, setIsInViewport] = useState<boolean>(true);
    const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
      typeof document !== 'undefined' ? document.hidden : false
    );
    const heroRootRef = useRef<HTMLDivElement | null>(null);
    const deckRef = useRef<HTMLDivElement | null>(null);
    const dragStartXRef = useRef<number | null>(null);
    const dragLastDxRef = useRef<number>(0);
    const dragMovedRef = useRef<boolean>(false);

    const safeIndex = posters.length > 0 ? Math.min(activeIndex, posters.length - 1) : 0;
    const activeBook = posters[safeIndex] || null;
    const isAutoSlidePaused = isDragging || isCardHovered || isTabHidden || !isInViewport;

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
      const el = heroRootRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries[0]) setIsInViewport(entries[0].isIntersecting);
        },
        { threshold: 0.05 }
      );
      obs.observe(el);
      return () => obs.disconnect();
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
        ref={heroRootRef}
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
          <div
            aria-hidden="true"
            style={{ contain: 'strict' }}
            className="absolute inset-0 pointer-events-none select-none overflow-hidden"
          >
            <img
              src={activeBook.cover_url}
              alt=""
              width={400}
              height={600}
              draggable={false}
              loading="eager"
              fetchPriority="low"
              decoding="async"
              className="w-full h-full object-cover blur-sm scale-105 opacity-[0.12] dark:opacity-[0.18]"
            />
          </div>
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

            const rankNum = rankById?.get(posterBook.id);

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
                className={`absolute w-[182px] sm:w-[235px] md:w-[272px] lg:w-[300px] aspect-[2/3] rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] transition-[transform,opacity] duration-260 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
                  isCenter ? 'shadow-2xl' : 'hover:opacity-95'
                }`}
              >
                <BookCoverVisual book={posterBook} size="lg" priority={absRel <= 1} />
                {rankNum !== undefined && (
                  <>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/75 via-black/25 to-transparent z-10"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-2.5 left-3.5 z-20 font-display font-extrabold text-3xl sm:text-4xl leading-none tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] tabular-nums select-none"
                    >
                      {formatNumber(rankNum)}
                    </span>
                  </>
                )}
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

const TrendingShowcase: React.FC<{
  trendingBooks: Book[];
  trendingLoading: boolean;
  trendingError: boolean;
  onRetry: () => void;
  onSelectBook: (book: Book) => void;
}> = React.memo(({
  trendingBooks,
  trendingLoading,
  trendingError,
  onRetry,
  onSelectBook,
}) => {
  const { t, lang, formatNumber } = useI18n();
  const [heroIndex, setHeroIndex] = useState<number>(0);

  const heroPosters = useMemo(() => {
    const withCovers = trendingBooks.filter((b) => Boolean(b.cover_url));
    return withCovers.length > 0 ? withCovers : trendingBooks;
  }, [trendingBooks]);

  useEffect(() => {
    if (heroPosters.length > 0 && heroIndex >= heroPosters.length) {
      setHeroIndex(0);
    }
  }, [heroPosters.length, heroIndex]);

  const activeHeroIndex = heroPosters.length > 0 ? Math.min(heroIndex, heroPosters.length - 1) : 0;
  const activeHeroBook = heroPosters[activeHeroIndex] || null;
  const activeTrendingHighlightId = activeHeroBook?.id || null;

  const topTen = useMemo(() => trendingBooks.slice(0, 10), [trendingBooks]);
  const rankById = useMemo(() => {
    const map = new Map<string, number>();
    topTen.forEach((b, i) => map.set(b.id, i + 1));
    return map;
  }, [topTen]);
  const podiumBooks = useMemo(() => topTen.slice(0, 3), [topTen]);
  const shelfBooks = useMemo(() => topTen.slice(3, 10), [topTen]);

  return (
    <section aria-label={t.nav.browse} className="min-w-0 flex flex-col gap-5">
      {trendingLoading ? (
        <div className="flex flex-col gap-5">
          <div className="w-full h-[300px] sm:h-[380px] md:h-[440px] flex items-center justify-center gap-4 overflow-hidden">
            <div className="hidden sm:block w-36 md:w-44 aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/55 shimmer-paper opacity-70" />
            <div className="w-48 sm:w-56 md:w-64 aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/80 shimmer-paper" />
            <div className="hidden sm:block w-36 md:w-44 aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/55 shimmer-paper opacity-70" />
          </div>
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-3 sm:gap-5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper" />
              ))}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {[4, 5, 6, 7, 8, 9, 10].map((i) => (
                <div key={i} className="aspect-[2/3] rounded-xl bg-[var(--surface-subtle)]/55 shimmer-paper" />
              ))}
            </div>
          </div>
        </div>
      ) : trendingError ? (
        <div className="py-8 flex flex-col items-center justify-center text-center gap-2.5">
          <p className="text-sm text-[var(--danger)]">{t.home.errLatest}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center px-4 py-1.5 liquid-glass-cta text-xs cursor-pointer"
          >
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
            rankById={rankById}
            ariaLabel={t.nav.browse}
          />

          {/* Top 10 Frameless Poster Chart */}
          <div className="flex flex-col gap-4 min-w-0">
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-baseline gap-2 min-w-0">
                <h2 className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate">
                  {lang === 'bn' ? 'শীর্ষ ১০' : 'Top 10'}
                </h2>
                <span className="text-xs text-[var(--text-muted)] truncate">
                  {t.home.trending}
                </span>
              </div>
              <a
                href="#/browse?sort=downloads"
                aria-label={t.home.viewAll}
                title={t.home.viewAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>

            {/* Ranks 1–3 Prominent Frameless Posters */}
            <div className="grid grid-cols-3 gap-3 sm:gap-5 min-w-0">
              {podiumBooks.map((book, idx) => {
                const isActive = book.id === activeTrendingHighlightId;
                const rankNum = idx + 1;

                return (
                  <div
                    key={book.id}
                    role="button"
                    tabIndex={0}
                    onMouseEnter={() => prefetchBookDetail(book)}
                    onTouchStart={() => prefetchBookDetail(book)}
                    onClick={() => onSelectBook(book)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectBook(book);
                      }
                    }}
                    className="group touch-press flex flex-col gap-2 cursor-pointer min-w-0 select-none focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-xl"
                  >
                    <div
                      className={`relative w-full aspect-[2/3] rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] transition-shadow duration-150 ${
                        isActive
                          ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--bg)]'
                          : ''
                      }`}
                    >
                      <BookCoverVisual book={book} size="md" priority />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 via-black/28 to-transparent z-10"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-1.5 sm:bottom-2 left-2.5 sm:left-3 z-20 font-display font-extrabold text-3xl sm:text-5xl leading-none tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] tabular-nums select-none"
                      >
                        {formatNumber(rankNum)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-0.5 min-w-0 px-0.5">
                      <h3
                        className={`text-xs sm:text-sm font-display font-bold line-clamp-2 leading-snug transition-colors ${
                          isActive
                            ? 'text-[var(--brand)]'
                            : 'text-[var(--ink)] group-hover:text-[var(--brand)]'
                        }`}
                      >
                        {book.title}
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {book.author || t.book.unknownAuthor}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Ranks 4–10 Frameless Poster Strip */}
            {shelfBooks.length > 0 && (
              <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory -mx-4 px-4 sm:mx-0 sm:px-0 pb-1.5 lg:grid lg:grid-cols-7 lg:gap-3.5 lg:overflow-visible no-scrollbar min-w-0">
                {shelfBooks.map((book, idx) => {
                  const isActive = book.id === activeTrendingHighlightId;
                  const rankNum = idx + 4;

                  return (
                    <div
                      key={book.id}
                      role="button"
                      tabIndex={0}
                      onMouseEnter={() => prefetchBookDetail(book)}
                      onTouchStart={() => prefetchBookDetail(book)}
                      onClick={() => onSelectBook(book)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBook(book);
                        }
                      }}
                      className="group touch-press w-[110px] sm:w-[130px] lg:w-auto shrink-0 snap-start flex flex-col gap-2 cursor-pointer min-w-0 select-none focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-xl"
                    >
                      <div
                        className={`relative w-full aspect-[2/3] rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] transition-shadow duration-150 ${
                          isActive
                            ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--bg)]'
                            : ''
                        }`}
                      >
                        <BookCoverVisual book={book} size="md" />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 via-black/28 to-transparent z-10"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-1.5 left-2 z-20 font-display font-extrabold text-2xl sm:text-3xl leading-none tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] tabular-nums select-none"
                        >
                          {formatNumber(rankNum)}
                        </span>
                      </div>

                      <div className="flex flex-col gap-0.5 min-w-0 px-0.5">
                        <h3
                          className={`text-xs font-semibold line-clamp-2 leading-snug transition-colors ${
                            isActive
                              ? 'text-[var(--brand)]'
                              : 'text-[var(--ink)] group-hover:text-[var(--brand)]'
                          }`}
                        >
                          {book.title}
                        </h3>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {book.author || t.book.unknownAuthor}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
});

const ScrollToTopButton: React.FC<{ label: string }> = React.memo(({ label }) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        setVisible(window.scrollY > 420);
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label={label}
      title={label}
      className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-30 w-10 h-10 vector-dock-control flex items-center justify-center animate-scale-in cursor-pointer"
    >
      <ArrowUp className="w-4 h-4" aria-hidden="true" />
    </button>
  );
});

export const HomeScreen: React.FC<HomeScreenProps> = React.memo(({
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

  const initialTrending = useMemo(() => peekCached<Book[]>('home:trending:downloads:10', 30 * 60_000) ?? [], []);
  const initialLatest = useMemo(() => peekCached<Book[]>('home:newest:8', 30 * 60_000) ?? [], []);
  const initialCategories = useMemo(() => peekCached<Category[]>('categories', 45 * 60_000) ?? [], []);
  const initialRequests = useMemo(
    () => peekCached<BookRequest[]>(getTopRequestsCacheKey({ status: 'open', sort: 'votes', limit: 3, offset: 0 }), 15 * 60_000),
    []
  );
  const initialCollections = useMemo(
    () => (peekCached<BookCollection[]>('collections:pub:anon:all::0:popular:3:0', 30 * 60_000) ?? []).slice(0, 3),
    []
  );
  const initialAuthors = useMemo(
    () => (peekCached<AuthorSummary[]>('authors:home:10', 45 * 60_000) ?? []).slice(0, 10),
    []
  );

  // 1. Top 10 Trending by Download Count + Interactive Poster Hero
  const [trendingBooks, setTrendingBooks] = useState<Book[]>(initialTrending);
  const [trendingLoading, setTrendingLoading] = useState<boolean>(initialTrending.length === 0);
  const [trendingError, setTrendingError] = useState<boolean>(false);

  // 2. Finish My Reading (Folded by default)
  const [continueItems, setContinueItems] = useState<ContinueReadingItem[]>([]);

  // 3. Newly Added Books & Requests
  const [latestBooks, setLatestBooks] = useState<Book[]>(initialLatest);
  const [latestLoading, setLatestLoading] = useState<boolean>(initialLatest.length === 0);
  const [latestError, setLatestError] = useState<boolean>(false);

  const [requests, setRequests] = useState<BookRequest[]>(initialRequests ?? []);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(initialRequests === undefined);
  const [requestsError, setRequestsError] = useState<boolean>(false);

  // 4. Categories Directory (all category descriptions folded initially)
  const [allCategories, setAllCategories] = useState<Category[]>(initialCategories);
  const [catsLoading, setCatsLoading] = useState<boolean>(initialCategories.length === 0);
  const [catsError, setCatsError] = useState<boolean>(false);

  // 5. Featured Booklists & Franchises + Authors Showcase
  const [featuredCollections, setFeaturedCollections] = useState<BookCollection[]>(initialCollections);
  const [featuredAuthors, setFeaturedAuthors] = useState<AuthorSummary[]>(initialAuthors);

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

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const trendingCountRef = useRef(trendingBooks.length);
  trendingCountRef.current = trendingBooks.length;
  const catsCountRef = useRef(allCategories.length);
  catsCountRef.current = allCategories.length;
  const latestCountRef = useRef(latestBooks.length);
  latestCountRef.current = latestBooks.length;
  const requestsLoadedRef = useRef(initialRequests !== undefined);

  const loadTrending = useCallback(async () => {
    if (trendingCountRef.current === 0) setTrendingLoading(true);
    setTrendingError(false);
    try {
      const top = await getTopDownloadedBooks(10);
      if (mountedRef.current) setTrendingBooks(top);
    } catch (err) {
      console.warn('Top downloaded books fetch error:', err);
      if (mountedRef.current && trendingCountRef.current === 0) setTrendingError(true);
    } finally {
      if (mountedRef.current) setTrendingLoading(false);
    }
  }, []);

  const loadCategories = useCallback(async () => {
    if (catsCountRef.current === 0) setCatsLoading(true);
    setCatsError(false);
    try {
      const data = await getCategories();
      if (mountedRef.current) setAllCategories(data);
    } catch (err) {
      console.warn('Categories load error:', err);
      if (mountedRef.current && catsCountRef.current === 0) setCatsError(true);
    } finally {
      if (mountedRef.current) setCatsLoading(false);
    }
  }, []);

  const loadTopRequests = useCallback(async () => {
    if (!requestsLoadedRef.current) setRequestsLoading(true);
    setRequestsError(false);
    try {
      const data = await getTopRequests({ status: 'open', sort: 'votes', limit: 3, offset: 0 });
      requestsLoadedRef.current = true;
      if (mountedRef.current) setRequests(data);
    } catch (err) {
      console.warn('Top requests fetch error:', err);
      if (mountedRef.current && !requestsLoadedRef.current) setRequestsError(true);
    } finally {
      if (mountedRef.current) setRequestsLoading(false);
    }
  }, []);

  const loadLatestBooks = useCallback(async () => {
    if (latestCountRef.current === 0) setLatestLoading(true);
    setLatestError(false);
    try {
      const newest = await getRecentlyAddedBooks(8);
      if (mountedRef.current) setLatestBooks(newest);
    } catch (err) {
      console.warn('Latest books fetch error:', err);
      if (mountedRef.current && latestCountRef.current === 0) setLatestError(true);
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
      if (mountedRef.current) setFeaturedCollections((prev) => (prev.length > 0 ? prev : []));
    }
  }, []);

  const loadAuthors = useCallback(async () => {
    try {
      const list = await getHomeAuthorsSummary(10);
      if (mountedRef.current) setFeaturedAuthors(list.slice(0, 10));
    } catch {
      if (mountedRef.current) setFeaturedAuthors((prev) => (prev.length > 0 ? prev : []));
    }
  }, []);

  // Public catalog data + SWR subscriptions (runs immediately without auth waterfall)
  useEffect(() => {
    loadTrending();
    loadLatestBooks();
    loadCategories();
    loadTopRequests();
    loadCollections();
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
    const reqKey = getTopRequestsCacheKey({ status: 'open', sort: 'votes', limit: 3, offset: 0 });
    const unsubReq = subscribeCacheKey<BookRequest[]>(reqKey, (fresh) => {
      if (mountedRef.current) setRequests(fresh);
    });

    const handleBooksChanged = () => {
      loadTrending();
      loadCategories();
      loadLatestBooks();
      loadCollections();
      loadAuthors();
    };
    const handleCategoriesChanged = () => loadCategories();
    const onReqChanged = () => loadTopRequests();
    const onCollChanged = () => loadCollections();

    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    window.addEventListener('ebookbd:categories_changed', handleCategoriesChanged);
    window.addEventListener('ebookbd:requests_changed', onReqChanged);
    window.addEventListener('ebookbd:collections_changed', onCollChanged);
    return () => {
      unsubTrending();
      unsubCats();
      unsubNewest();
      unsubReq();
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
      window.removeEventListener('ebookbd:categories_changed', handleCategoriesChanged);
      window.removeEventListener('ebookbd:requests_changed', onReqChanged);
      window.removeEventListener('ebookbd:collections_changed', onCollChanged);
    };
  }, [loadTrending, loadCategories, loadLatestBooks, loadTopRequests, loadCollections, loadAuthors]);

  // Refresh personalized feeds when authenticated user resolves/changes
  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      setContinueItems([]);
      return;
    }
    loadTopRequests();
    loadCollections();
    let active = true;
    getContinueReading(uid, { limit: 6 })
      .then((items) => {
        if (active) setContinueItems(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authLoading, uid, loadTopRequests, loadCollections]);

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

  const handleResumeContinueItem = useCallback((item: ContinueReadingItem) => {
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
  }, [onQuickRead, onSelectBook]);

  const handleSelectCollection = useCallback((c: BookCollection) => {
    window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
  }, []);

  const firstContinueItem = continueItems[0] || null;
  const firstContinuePct =
    firstContinueItem && firstContinueItem.pages && firstContinueItem.pages > 0
      ? Math.min(100, Math.max(4, Math.round((firstContinueItem.last_page / firstContinueItem.pages) * 100)))
      : null;

  return (
    <div className="w-full min-w-0 bg-[var(--bg)] text-[var(--ink)]">
      <div className="w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 pt-3 sm:pt-5 pb-20 sm:pb-12 flex flex-col gap-6 sm:gap-7">

        <TrendingShowcase
          trendingBooks={trendingBooks}
          trendingLoading={trendingLoading}
          trendingError={trendingError}
          onRetry={loadTrending}
          onSelectBook={onSelectBook}
        />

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
                <span className="text-[11px] font-semibold text-[var(--brand)] tabular-nums whitespace-nowrap shrink-0">
                  {formatNumber(firstContinueItem.last_page)}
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
                        <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                          {formatNumber(item.last_page)}
                          {item.pages ? `/${formatNumber(item.pages)}` : ''}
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
            3. NEWLY ADDED BOOKS & COMMUNITY SIDE RAIL
           ═════════════════════════════════════════════════════════════ */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start min-w-0">
          <div aria-labelledby="section-newest" className="lg:col-span-8 min-w-0 w-full flex flex-col gap-3.5">
            <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2">
              <h2
                id="section-newest"
                className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
              >
                {t.home.newlyAddedTitle}
              </h2>
              <a
                href="#/browse?sort=newest"
                aria-label={t.home.viewAll}
                title={t.home.viewAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                  className="inline-flex items-center px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity cursor-pointer"
                >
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
                <h3 className="text-base font-display font-bold text-[var(--ink)] truncate">
                  {t.demand.title}
                </h3>
                <a
                  href="#/demand"
                  aria-label={t.home.viewAll}
                  title={t.home.viewAll}
                  className="inline-flex items-center text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
                >
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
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
                  {requests.map((req) => (
                    <a
                      key={req.id}
                      href="#/demand"
                      className="vector-subcard p-2.5 hover:border-[var(--brand)]/50 hover:bg-[var(--surface)] transition-colors flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {req.cover_url && (
                          <div className="w-7 aspect-[2/3] rounded-[3px] overflow-hidden bg-[var(--surface-subtle)] border border-[var(--line)]/70 shrink-0">
                            <img
                              src={req.cover_url}
                              alt={req.title}
                              width={28}
                              height={42}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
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

                      <span className="text-xs font-semibold text-[var(--vote)] tabular-nums shrink-0">
                        {formatNumber(req.vote_count)}
                      </span>
                    </a>
                  ))}
                </div>
              )}

              <a
                href="#/demand?new=1"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/55 hover:border-[var(--brand)] hover:text-[var(--brand)] text-xs font-semibold text-[var(--ink)] transition-colors flex items-center justify-center"
              >
                {t.demand.newRequestBtn}
              </a>

              <a
                href="#/upload"
                className="pt-2.5 border-t border-[var(--line-subtle)] flex items-center justify-between gap-3 transition-colors group"
              >
                <span className="text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors min-w-0 truncate">
                  {t.home.contributeCta}
                </span>
                <ArrowRight className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
              </a>
            </div>
          </aside>
        </section>

        {/* ═════════════════════════════════════════════════════════════
            4. FRAMELESS CATEGORIES DIRECTORY
           ═════════════════════════════════════════════════════════════ */}
        <RevealSection
          ariaLabelledBy="section-categories-directory"
          className="flex flex-col gap-4 min-w-0"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line-subtle)] pb-2">
            <h2
              id="section-categories-directory"
              className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
            >
              {t.home.categoriesDirectoryTitle}
            </h2>

            <button
              type="button"
              onClick={onNavigateToBrowse}
              aria-label={t.browse.allCategories}
              title={t.browse.allCategories}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="hidden sm:inline">{t.browse.allCategories}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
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
                className="inline-flex items-center px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 cursor-pointer"
              >
                {t.states.retry}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-5 min-w-0">
              {categoryDirectory.groups.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-5 min-w-0">
                  {categoryDirectory.groups.map(({ root, children, totalCount }) => {
                    const catKey = String(root.id ?? root.slug ?? root.name);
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
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                            </span>
                          </button>
                        </div>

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
              <h2
                id="section-somogro"
                className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
              >
                {t.collections.homeSectionTitle}
              </h2>
              <a
                href="#/collections"
                aria-label={t.home.viewAll}
                title={t.home.viewAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 min-w-0">
              {featuredCollections.map((coll) => (
                <CollectionCard
                  key={coll.id}
                  collection={coll}
                  onSelect={handleSelectCollection}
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
              <h2
                id="section-authors"
                className="text-base sm:text-lg font-display font-bold text-[var(--ink)] tracking-tight truncate"
              >
                {t.authors.homeSectionTitle}
              </h2>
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:opacity-85 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{t.home.viewAll}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                        width={48}
                        height={48}
                        className="w-full h-full object-cover"
                        loading="lazy"
                        decoding="async"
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

      {/* Scroll-to-Top Frosted Dock Orb (isolated state so scrolling never re-renders HomeScreen) */}
      <ScrollToTopButton label={t.home.backToTop} />
    </div>
  );
});
