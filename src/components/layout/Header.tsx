import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X, ArrowRight, BookOpen, RefreshCw } from 'lucide-react';
import type { Book } from '../../types';
import { searchBooks, prefetchBookDetail } from '../../api/supabase';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { BookCoverVisual } from '../ui/BookCard';
import { BrandLogo } from '../ui/BrandLogo';
import { PWAInstallButton } from '../ui/PWAInstallButton';

interface HeaderProps {
  currentTab?: string;
  hidden?: boolean;
  onNavigate: (tab: string) => void;
  onSelectBook?: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onOpenNotifications?: () => void;
  unreadCount?: number;
  onRefreshApp?: () => Promise<void> | void;
}

interface TapRipple {
  bookId: string;
  x: number;
  y: number;
  key: number;
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span className="text-[var(--brand)] font-bold">{text.slice(idx, idx + q.length)}</span>
      {text.slice(idx + q.length)}
    </>
  );
}

export const Header: React.FC<HeaderProps> = React.memo(({
  currentTab,
  hidden = false,
  onNavigate,
  onSelectBook,
  onQuickRead,
  onRefreshApp,
}) => {
  const { t, lang, formatNumber } = useI18n();
  const { siteSettings } = useAppConfig();
  const { isInstalled } = usePWAInstall();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [spotlightQuery, setSpotlightQuery] = useState('');
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Instant tiny-book live search state
  const [liveResults, setLiveResults] = useState<Book[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [resultBatchId, setResultBatchId] = useState(0);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  // Keystroke & tap ripple animation state
  const [typeRipples, setTypeRipples] = useState<number[]>([]);
  const [tapRipple, setTapRipple] = useState<TapRipple | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchReqIdRef = useRef(0);
  const rippleCounterRef = useRef(0);
  const rippleTimersRef = useRef<number[]>([]);

  const brandName = siteSettings.site_name?.trim() || t.app.name;
  const brandLogoUrl = siteSettings.site_logo_url?.trim() || '';
  const showCustomLogo = Boolean(brandLogoUrl) && !logoLoadError;
  const showBrandTitle = !(siteSettings.site_hide_title && showCustomLogo);

  useEffect(() => {
    setLogoLoadError(false);
  }, [brandLogoUrl]);

  useEffect(() => {
    return () => {
      rippleTimersRef.current.forEach((id) => window.clearTimeout(id));
      rippleTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (isSearchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isSearchOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSearchOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [isSearchOpen]);

  // Debounced live tiny-book search on every keystroke
  useEffect(() => {
    if (!isSearchOpen) return;
    const trimmed = spotlightQuery.trim();
    if (!trimmed) {
      searchReqIdRef.current += 1;
      setLiveResults([]);
      setIsSearching(false);
      setHasSearched(false);
      setHighlightedIndex(-1);
      return;
    }

    const reqId = ++searchReqIdRef.current;
    setIsSearching(true);
    setHighlightedIndex(-1);

    const timer = window.setTimeout(() => {
      searchBooks({ q: trimmed, sort: 'popular', limit: 6, offset: 0 })
        .then((books) => {
          if (searchReqIdRef.current !== reqId) return;
          setLiveResults(books.slice(0, 6));
          setHasSearched(true);
          setResultBatchId((b) => b + 1);
        })
        .catch(() => {
          if (searchReqIdRef.current !== reqId) return;
          setLiveResults([]);
          setHasSearched(true);
        })
        .finally(() => {
          if (searchReqIdRef.current === reqId) {
            setIsSearching(false);
          }
        });
    }, 150);

    return () => window.clearTimeout(timer);
  }, [spotlightQuery, isSearchOpen]);

  const spawnTypeRipple = useCallback(() => {
    const id = ++rippleCounterRef.current;
    setTypeRipples((prev) => [...prev.slice(-2), id]);
    const tid = window.setTimeout(() => {
      setTypeRipples((prev) => prev.filter((item) => item !== id));
    }, 520);
    rippleTimersRef.current.push(tid);
  }, []);

  const handleQueryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSpotlightQuery(e.target.value);
    spawnTypeRipple();
  };

  const openBookFromSearch = useCallback(
    (book: Book) => {
      setIsSearchOpen(false);
      if (onSelectBook) {
        onSelectBook(book);
      } else {
        window.location.hash = `#/book/${book.id}`;
      }
    },
    [onSelectBook]
  );

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>, bookId: string) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const key = ++rippleCounterRef.current;
    setTapRipple({ bookId, x, y, key });
    const tid = window.setTimeout(() => {
      setTapRipple((prev) => (prev && prev.key === key ? null : prev));
    }, 450);
    rippleTimersRef.current.push(tid);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!liveResults.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % liveResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? liveResults.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && liveResults[highlightedIndex]) {
      e.preventDefault();
      openBookFromSearch(liveResults[highlightedIndex]);
    }
  };

  const handleSpotlightSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = spotlightQuery.trim();
    setIsSearchOpen(false);
    if (trimmed) {
      window.location.hash = `#/browse?q=${encodeURIComponent(trimmed)}&sort=relevance`;
    } else {
      onNavigate('browse');
    }
  };

  const showLivePanel = isSearchOpen && spotlightQuery.trim().length > 0;
  const chromeHidden = hidden && !isSearchOpen;

  return (
    <header className="sticky top-0 left-0 right-0 z-30 h-14 sm:h-16 pointer-events-none">
      {/* Ultra-clean feather scrim (no heavy full-width bar/border), hides smoothly on scroll */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 will-change-transform bg-gradient-to-b from-[var(--bg)]/88 via-[var(--bg)]/48 to-transparent transition-[transform,opacity] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          chromeHidden ? '-translate-y-full opacity-0' : 'translate-y-0 opacity-100'
        }`}
      />

      <div className="relative z-10 max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
        {/* Left Zone: Persistent Circular B Emblem + Scroll-away Single-Line Brand */}
        <div
          className={`min-w-0 items-center gap-2.5 ${
            isSearchOpen ? 'hidden sm:flex' : 'flex'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (currentTab === 'home' && window.scrollY > 40) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              } else {
                onNavigate('home');
              }
            }}
            aria-label={brandName}
            title={brandName}
            className="pointer-events-auto group touch-press w-10 h-10 sm:w-11 sm:h-11 liquid-glass-orb flex items-center justify-center shrink-0 cursor-pointer overflow-hidden"
          >
            {showCustomLogo ? (
              <img
                src={brandLogoUrl}
                alt={brandName}
                decoding="async"
                onError={() => setLogoLoadError(true)}
                className="w-6 h-6 sm:w-7 sm:h-7 object-contain rounded-full shrink-0"
              />
            ) : (
              <BrandLogo
                variant="mark"
                title={brandName}
                className="w-[22px] h-[22px] sm:w-6 sm:h-6 shrink-0 drop-shadow-[0_1px_4px_rgba(18,59,255,0.22)] transition-transform duration-150 group-hover:scale-105"
              />
            )}
          </button>

          {showBrandTitle && (
            <button
              type="button"
              onClick={() => onNavigate('home')}
              tabIndex={chromeHidden ? -1 : 0}
              aria-hidden={chromeHidden}
              className={`flex items-center text-left min-w-0 cursor-pointer transition-[transform,opacity] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                chromeHidden
                  ? '-translate-y-2.5 opacity-0 pointer-events-none'
                  : 'translate-y-0 opacity-100 pointer-events-auto hover:opacity-80'
              }`}
            >
              <span className="font-display font-bold text-[15px] sm:text-base tracking-tight text-[var(--ink)] whitespace-nowrap truncate">
                {brandName}
              </span>
            </button>
          )}
        </div>

        {/* Right Zone: Scroll-away Secondary Actions + Persistent Circular Search Orb */}
        <div
          ref={searchBoxRef}
          className={`relative flex items-center justify-end gap-2 ${
            isSearchOpen ? 'w-full sm:w-[360px] md:w-[430px] pointer-events-auto' : 'shrink-0'
          }`}
        >
          {!isSearchOpen && (
            <div
              aria-hidden={chromeHidden}
              className={`flex items-center gap-2 transition-[transform,opacity] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                chromeHidden
                  ? '-translate-y-2.5 opacity-0 pointer-events-none'
                  : 'translate-y-0 opacity-100 pointer-events-auto'
              }`}
            >
              {isInstalled && onRefreshApp && (
                <button
                  type="button"
                  disabled={isRefreshing || chromeHidden}
                  tabIndex={chromeHidden ? -1 : 0}
                  onClick={async () => {
                    if (isRefreshing) return;
                    setIsRefreshing(true);
                    try {
                      await onRefreshApp();
                    } finally {
                      window.setTimeout(() => setIsRefreshing(false), 320);
                    }
                  }}
                  aria-label={lang === 'bn' ? 'অ্যাপ রিফ্রেশ করুন' : 'Refresh app'}
                  title={lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
                  className="touch-press w-10 h-10 sm:w-11 sm:h-11 liquid-glass-orb flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[var(--brand)]' : ''}`} aria-hidden="true" />
                </button>
              )}
              <PWAInstallButton variant="header" />
            </div>
          )}
          {isSearchOpen ? (
            <form
              onSubmit={handleSpotlightSubmit}
              className="pointer-events-auto relative overflow-hidden flex items-center gap-1 w-full min-w-0 p-1 rounded-full liquid-glass-bar animate-scale-in"
              role="search"
            >
              {/* Concentric keystroke ripple rings centered around the search icon */}
              <div className="relative flex-1 min-w-0 flex items-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5"
                >
                  {typeRipples.map((rid) => (
                    <span
                      key={rid}
                      className="absolute left-0 top-1/2 w-5 h-5 rounded-full border border-[var(--brand)]/60 bg-[var(--brand)]/12 animate-search-type-ripple"
                    />
                  ))}
                </span>

                <Search
                  className="w-4 h-4 text-[var(--brand)] absolute left-3 pointer-events-none shrink-0 z-10"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={spotlightQuery}
                  onChange={handleQueryChange}
                  onKeyDown={handleInputKeyDown}
                  placeholder={t.home.heroSearchPlaceholder}
                  aria-label={t.home.heroSearchPlaceholder}
                  aria-expanded={showLivePanel}
                  aria-autocomplete="list"
                  className="relative z-10 w-full h-9 pl-9 pr-8 rounded-full bg-transparent text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden"
                />
                {spotlightQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSpotlightQuery('');
                      setLiveResults([]);
                      setHasSearched(false);
                      searchInputRef.current?.focus();
                    }}
                    aria-label={t.browse.clearFilters}
                    className="relative z-10 right-1 w-6 h-6 rounded-full text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                aria-label={t.nav.browse}
                title={t.nav.browse}
                className="touch-press w-9 h-9 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setIsSearchOpen(false)}
                aria-label={t.states.close}
                title={t.states.close}
                className="touch-press w-9 h-9 vector-dock-item flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-label={t.home.heroSearchPlaceholder}
              title={t.home.heroSearchPlaceholder}
              className="pointer-events-auto group touch-press w-10 h-10 sm:w-11 sm:h-11 liquid-glass-orb flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Search className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          )}

          {/* Live Tiny Book Preview Dropdown with Ripple Cascade */}
          {showLivePanel && (
            <div
              role="listbox"
              aria-label={t.nav.browse}
              className="fixed inset-x-3 top-[60px] sm:inset-x-auto sm:absolute sm:right-0 sm:top-[calc(100%+10px)] sm:w-[400px] md:w-[440px] z-50 rounded-2xl backdrop-blur-md bg-[var(--surface)]/95 dark:bg-[#141716]/95 border border-black/10 dark:border-white/15 shadow-[0_18px_46px_rgba(0,0,0,0.22)] dark:shadow-[0_20px_52px_rgba(0,0,0,0.65)] overflow-hidden animate-fade-in"
            >
              <div className="max-h-[58vh] overflow-y-auto p-2 flex flex-col gap-1.5">
                {isSearching && liveResults.length === 0 ? (
                  <div className="flex flex-col gap-1.5" aria-busy="true">
                    {[0, 1, 2].map((skeletonIdx) => (
                      <div
                        key={skeletonIdx}
                        style={{ animationDelay: `${skeletonIdx * 40}ms` }}
                        className="vector-subcard p-2 flex items-center gap-2.5 animate-ripple-in"
                      >
                        <div className="w-8 aspect-[2/3] rounded-[3px] bg-[var(--surface-subtle)] shimmer-paper shrink-0" />
                        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                          <div className="h-3 w-3/4 rounded bg-[var(--surface-subtle)] shimmer-paper" />
                          <div className="h-2.5 w-1/2 rounded bg-[var(--surface-subtle)] shimmer-paper" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : liveResults.length > 0 ? (
                  <div
                    key={`batch-${resultBatchId}`}
                    className="flex flex-col gap-1.5"
                  >
                    {liveResults.map((book, idx) => {
                      const isActive = idx === highlightedIndex;
                      const activeTap = tapRipple && tapRipple.bookId === book.id ? tapRipple : null;
                      return (
                        <div
                          key={book.id}
                          role="option"
                          aria-selected={isActive}
                          tabIndex={0}
                          style={{ animationDelay: `${idx * 35}ms` }}
                          onPointerDown={(e) => handleRowPointerDown(e, book.id)}
                          onMouseEnter={() => {
                            setHighlightedIndex(idx);
                            prefetchBookDetail(book);
                          }}
                          onTouchStart={() => prefetchBookDetail(book)}
                          onClick={() => openBookFromSearch(book)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openBookFromSearch(book);
                            }
                          }}
                          className={`group relative overflow-hidden rounded-xl border px-2.5 py-2 flex items-center gap-2.5 cursor-pointer transition-colors animate-ripple-in ${
                            isActive
                              ? 'bg-[var(--surface)] border-[var(--brand)]/60 shadow-[var(--shadow-card)]'
                              : 'bg-[var(--surface-subtle)]/55 border-[var(--line-subtle)] hover:bg-[var(--surface)] hover:border-[var(--brand)]/45'
                          }`}
                        >
                          {/* Pointer tap radial water ripple */}
                          {activeTap && (
                            <span
                              key={activeTap.key}
                              aria-hidden="true"
                              style={{ left: activeTap.x, top: activeTap.y }}
                              className="pointer-events-none absolute w-24 h-24 rounded-full bg-[var(--brand)]/25 animate-search-tap-ripple"
                            />
                          )}

                          {/* Tiny standing book cover */}
                          <div className="relative z-10 w-8 aspect-[2/3] rounded-r-[4px] rounded-l-[2px] overflow-hidden book-spine-effect bg-[var(--surface-subtle)] border border-black/10 dark:border-white/10 shadow-xs shrink-0">
                            <BookCoverVisual book={book} size="sm" />
                          </div>

                          {/* Compact 2-line tiny metadata */}
                          <div className="relative z-10 flex-1 min-w-0 flex flex-col gap-0.5 text-left">
                            <h4 className="text-xs sm:text-[13px] font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] truncate leading-snug transition-colors">
                              {highlightMatch(book.title, spotlightQuery)}
                            </h4>
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] truncate tabular-nums">
                              <span className="truncate">
                                {highlightMatch(book.author || t.book.unknownAuthor, spotlightQuery)}
                              </span>
                              {book.category && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[120px]">{book.category}</span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Quick-Read frosted dock orb */}
                          {onQuickRead && book.status !== 'pending' && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsSearchOpen(false);
                                onQuickRead(book);
                              }}
                              title={t.book.readOnline}
                              aria-label={`${t.book.readOnline}: ${book.title}`}
                              className="relative z-10 touch-press w-8 h-8 vector-dock-control flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : hasSearched && !isSearching ? (
                  <div className="py-5 px-3 text-center flex flex-col items-center gap-1.5 animate-ripple-in">
                    <p className="text-xs font-medium text-[var(--muted)]">
                      {t.browse.noResults}
                    </p>
                  </div>
                ) : null}
              </div>

              {/* Footer Action to view full catalog search */}
              <div className="border-t border-[var(--line-subtle)] px-3 py-2 bg-[var(--surface-subtle)]/40 flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
                  {isSearching
                    ? t.states.loading
                    : liveResults.length > 0
                      ? `${formatNumber(liveResults.length)} ${t.browse.modeBooks}`
                      : t.browse.allCategories}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = spotlightQuery.trim();
                    setIsSearchOpen(false);
                    if (trimmed) {
                      window.location.hash = `#/browse?q=${encodeURIComponent(trimmed)}&sort=relevance`;
                    } else {
                      onNavigate('browse');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-[var(--brand)] hover:bg-[var(--brand-50)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{t.home.viewAll}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
