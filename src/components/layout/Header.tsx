import React, { useState, useEffect, useRef } from 'react';
import { Search, X, ArrowRight } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import { AnimatedIcon } from '../ui/AnimatedIcon';

interface HeaderProps {
  currentTab?: string;
  onNavigate: (tab: string) => void;
  onOpenNotifications?: () => void;
  unreadCount?: number;
}

export const Header: React.FC<HeaderProps> = ({ onNavigate }) => {
  const { t } = useI18n();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [spotlightQuery, setSpotlightQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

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
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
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
    <header className="fixed top-3 left-0 right-0 z-30 flex justify-center px-3 pointer-events-none">
      <div
        ref={dockRef}
        className={`pointer-events-auto rounded-full backdrop-blur-xl bg-[var(--surface)]/75 dark:bg-[#141716]/78 border border-black/10 dark:border-white/15 shadow-[0_8px_28px_rgba(0,0,0,0.14)] dark:shadow-[0_10px_32px_rgba(0,0,0,0.48)] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isSearchOpen ? 'w-full max-w-md p-1.5' : 'p-1.5'
        }`}
      >
        {isSearchOpen ? (
          <form
            onSubmit={handleSpotlightSubmit}
            className="flex items-center gap-1.5 w-full min-w-0 animate-fade-in"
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
                className="w-full h-10 pl-9 pr-8 rounded-full bg-transparent text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden"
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
              className="touch-press w-10 h-10 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setIsSearchOpen(false)}
              aria-label={t.states.close}
              title={t.states.close}
              className="touch-press w-10 h-10 rounded-full text-[var(--muted)] hover:text-[var(--ink)] hover:bg-black/6 dark:hover:bg-white/10 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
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
            className="group touch-press w-10 h-10 rounded-full text-[var(--ink)] hover:bg-black/8 dark:hover:bg-white/12 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <AnimatedIcon icon={Search} motion="pop" hoverOnly className="w-[18px] h-[18px]" />
          </button>
        )}
      </div>
    </header>
  );
};
