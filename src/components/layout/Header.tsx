import React, { useState, useEffect, useRef } from 'react';
import { Search, X, ArrowRight, BookOpen } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { AnimatedIcon } from '../ui/AnimatedIcon';

interface HeaderProps {
  currentTab?: string;
  onNavigate: (tab: string) => void;
  onOpenNotifications?: () => void;
  unreadCount?: number;
}

export const Header: React.FC<HeaderProps> = ({ onNavigate }) => {
  const { t } = useI18n();
  const { siteSettings } = useAppConfig();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [spotlightQuery, setSpotlightQuery] = useState('');
  const [logoLoadError, setLogoLoadError] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const brandName = siteSettings.site_name?.trim() || t.app.name;
  const brandLogoUrl = siteSettings.site_logo_url?.trim() || '';
  const brandTagline = siteSettings.site_tagline?.trim() || '';
  const showCustomLogo = Boolean(brandLogoUrl) && !logoLoadError;
  const showBrandTitle = !(siteSettings.site_hide_title && showCustomLogo);

  useEffect(() => {
    setLogoLoadError(false);
  }, [brandLogoUrl]);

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

  return (
    <header className="sticky top-0 left-0 right-0 z-30 h-14 sm:h-16 bg-[var(--bg)]/92 backdrop-blur-sm border-b border-[var(--line-subtle)]">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
        {/* Left Zone: Brand Identity (Logo / Monogram + Brand Name) */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          aria-label={brandName}
          title={brandName}
          className={`group touch-press min-h-[44px] min-w-0 items-center gap-2.5 rounded-xl pr-2 -ml-1 pl-1 transition-opacity hover:opacity-85 cursor-pointer ${
            isSearchOpen ? 'hidden sm:inline-flex' : 'inline-flex'
          }`}
        >
          {showCustomLogo ? (
            <img
              src={brandLogoUrl}
              alt={brandName}
              onError={() => setLogoLoadError(true)}
              className="h-8 sm:h-9 w-auto max-w-[148px] object-contain rounded-lg shrink-0"
            />
          ) : (
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center shadow-xs shrink-0">
              <BookOpen className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
            </span>
          )}

          {showBrandTitle && (
            <span className="flex flex-col text-left min-w-0 leading-tight">
              <span className="font-display font-bold text-[15px] sm:text-base tracking-tight text-[var(--ink)] truncate">
                {brandName}
              </span>
              {brandTagline && (
                <span className="hidden sm:block text-[11px] font-medium text-[var(--muted)] truncate">
                  {brandTagline}
                </span>
              )}
            </span>
          )}
        </button>

        {/* Right Zone: Right-Anchored Search Trigger / Expanding Spotlight Bar */}
        <div
          ref={searchBoxRef}
          className={`flex items-center justify-end transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isSearchOpen ? 'w-full sm:w-[340px] md:w-[400px]' : 'shrink-0'
          }`}
        >
          {isSearchOpen ? (
            <form
              onSubmit={handleSpotlightSubmit}
              className="flex items-center gap-1 w-full min-w-0 p-1 rounded-full bg-[var(--surface)] border border-[var(--line)] shadow-sm animate-fade-in"
              role="search"
            >
              <div className="relative flex-1 min-w-0 flex items-center">
                <Search
                  className="w-4 h-4 text-[var(--brand)] absolute left-3 pointer-events-none shrink-0"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={spotlightQuery}
                  onChange={(e) => setSpotlightQuery(e.target.value)}
                  placeholder={t.home.heroSearchPlaceholder}
                  aria-label={t.home.heroSearchPlaceholder}
                  className="w-full h-9 pl-9 pr-8 rounded-full bg-transparent text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden"
                />
                {spotlightQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSpotlightQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label={t.browse.clearFilters}
                    className="absolute right-1.5 w-6 h-6 rounded-full text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center cursor-pointer"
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
                className="touch-press w-9 h-9 rounded-full text-[var(--muted)] hover:text-[var(--ink)] hover:bg-black/6 dark:hover:bg-white/10 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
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
              className="group touch-press w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[var(--surface)]/85 border border-[var(--line)]/80 text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <AnimatedIcon icon={Search} motion="pop" hoverOnly className="w-[18px] h-[18px]" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
