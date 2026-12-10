import React, { useState, useEffect, useRef } from 'react';
import {
  Sun,
  Moon,
  Upload,
  User,
  Home,
  Compass,
  Layers,
  Flame,
  Library,
  ShieldCheck,
  Search,
  X,
  Globe,
  LogIn,
  PenLine,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../context/I18nContext';
import { AnimatedIcon, type IconMotion } from '../ui/AnimatedIcon';

interface HeaderProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
  onOpenNotifications?: () => void;
  unreadCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  onNavigate,
}) => {
  const { user, isAdminOrMod, openAuthModal } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { t, lang, toggleLang } = useI18n();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [spotlightQuery, setSpotlightQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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

  const prefetchTab = (tab: string) => {
    switch (tab) {
      case 'browse':
        import('../screens/BrowseScreen').catch(() => {});
        break;
      case 'authors':
        import('../screens/AuthorsScreen').catch(() => {});
        break;
      case 'collections':
        import('../screens/CollectionsScreen').catch(() => {});
        break;
      case 'demand':
        import('../screens/DemandScreen').catch(() => {});
        break;
      case 'library':
        import('../screens/LibraryScreen').catch(() => {});
        break;
      case 'upload':
        import('../screens/UploadScreen').catch(() => {});
        break;
      case 'profile':
        import('../screens/ProfileScreen').catch(() => {});
        break;
      case 'admin':
        import('../screens/AdminScreen').catch(() => {});
        break;
    }
  };

  const navItems: Array<{ id: string; label: string; icon: LucideIcon; motion: IconMotion }> = [
    { id: 'home', label: t.nav.home, icon: Home, motion: 'bounce' },
    { id: 'browse', label: t.nav.browse, icon: Compass, motion: 'sway' },
    { id: 'authors', label: t.nav.authors, icon: PenLine, motion: 'wiggle' },
    { id: 'collections', label: t.nav.collections, icon: Layers, motion: 'float' },
    { id: 'demand', label: t.nav.demand, icon: Flame, motion: 'pulse' },
    { id: 'library', label: t.nav.library, icon: Library, motion: 'flutter' },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck, motion: 'pop' as IconMotion }] : []),
  ];

  const isUploadActive = currentTab === 'upload';

  return (
    <header className="sticky top-0 z-30 w-full bg-[var(--surface)] border-b border-[var(--line)]">
      <div className="w-full max-w-6xl mx-auto px-3.5 sm:px-6 h-14 flex items-center justify-between gap-3 sm:gap-6 min-w-0 relative">
        {isSearchOpen ? (
          /* Expanding Spotlight Search Overlay inside Header */
          <form
            onSubmit={handleSpotlightSubmit}
            className="flex items-center gap-2 w-full min-w-0 animate-fade-in"
            role="search"
          >
            <div className="relative flex-1 min-w-0 flex items-center">
              <Search
                className="w-4 h-4 text-[var(--brand)] absolute left-3.5 pointer-events-none shrink-0"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={spotlightQuery}
                onChange={(e) => setSpotlightQuery(e.target.value)}
                placeholder={t.home.heroSearchPlaceholder}
                aria-label={t.home.heroSearchPlaceholder}
                className="w-full h-10 pl-10 pr-9 rounded-full border border-[var(--brand)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden shadow-2xs"
              />
              {spotlightQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSpotlightQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label={t.browse.clearFilters}
                  className="absolute right-2.5 w-6 h-6 rounded-full text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="submit"
              aria-label={t.nav.browse}
              className="touch-press min-h-[40px] px-4 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="hidden sm:inline">{t.nav.browse}</span>
              <Search className="w-4 h-4 sm:hidden" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setIsSearchOpen(false)}
              aria-label={t.states.close}
              title={t.states.close}
              className="touch-press w-10 h-10 rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        ) : (
          <>
            {/* Zone 1: Editorial Wordmark */}
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="touch-press text-lg sm:text-xl font-bold tracking-tight text-[var(--ink)] font-display leading-none whitespace-nowrap shrink-0 cursor-pointer hover:text-[var(--brand)] transition-colors"
            >
              {t.app.name}
            </button>

            {/* Zone 2: Minimalistic Icon-First Nav (only active item reveals label) */}
            <nav
              aria-label={t.nav.primaryAria}
              className="hidden md:flex items-center gap-1.5 min-w-0"
            >
              {navItems.map((item) => {
                const isActive = currentTab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    onMouseEnter={() => prefetchTab(item.id)}
                    onFocus={() => prefetchTab(item.id)}
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    title={item.label}
                    className={`group touch-press min-h-[38px] rounded-full inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
                      isActive
                        ? 'px-3.5 bg-[var(--surface-subtle)] text-[var(--ink)] font-semibold'
                        : 'w-[38px] px-0 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]/70'
                    }`}
                  >
                    <AnimatedIcon
                      icon={Icon}
                      motion={isActive ? 'pop' : item.motion}
                      hoverOnly={!isActive}
                      strokeWidth={isActive ? 2.15 : 1.75}
                      className={`w-[17px] h-[17px] shrink-0 ${
                        isActive ? 'text-[var(--brand)]' : ''
                      }`}
                    />
                    {isActive && (
                      <span className="text-xs whitespace-nowrap ml-1.5 animate-fade-in">
                        {item.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Animated Icon Utilities + Search Trigger */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 flex-nowrap">
              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                aria-label={t.home.heroSearchPlaceholder}
                title={t.home.heroSearchPlaceholder}
                className="group touch-press w-9 h-9 rounded-full text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <AnimatedIcon icon={Search} motion="pop" hoverOnly className="w-[17px] h-[17px]" />
              </button>

              <button
                type="button"
                onClick={toggleLang}
                className="group touch-press w-9 h-9 rounded-full text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                title={lang === 'en' ? t.profile.languageBn : t.profile.languageEn}
                aria-label={t.profile.language}
              >
                <AnimatedIcon icon={Globe} motion="sway" hoverOnly className="w-[17px] h-[17px]" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? t.profile.lightTheme : t.profile.darkTheme}
                title={isDark ? t.profile.lightTheme : t.profile.darkTheme}
                className="group touch-press w-9 h-9 rounded-full text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                {isDark ? (
                  <AnimatedIcon icon={Sun} motion="sway" hoverOnly className="w-[17px] h-[17px] text-amber-400" />
                ) : (
                  <AnimatedIcon icon={Moon} motion="sway" hoverOnly className="w-[17px] h-[17px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('upload')}
                onMouseEnter={() => prefetchTab('upload')}
                onFocus={() => prefetchTab('upload')}
                onTouchStart={() => prefetchTab('upload')}
                aria-label={t.nav.upload}
                title={t.nav.upload}
                className={`group touch-press min-h-[36px] rounded-full inline-flex items-center justify-center bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity shrink-0 cursor-pointer ${
                  isUploadActive ? 'px-3.5' : 'w-9 px-0'
                }`}
              >
                <AnimatedIcon icon={Upload} motion="float" hoverOnly className="w-4 h-4 shrink-0" />
                {isUploadActive && (
                  <span className="text-xs font-semibold whitespace-nowrap ml-1.5 animate-fade-in">
                    {t.nav.upload}
                  </span>
                )}
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  onMouseEnter={() => prefetchTab('profile')}
                  onFocus={() => prefetchTab('profile')}
                  onTouchStart={() => prefetchTab('profile')}
                  title={user.display_name}
                  aria-label={user.display_name}
                  className={`touch-press ml-0.5 rounded-full inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    currentTab === 'profile'
                      ? 'pl-1 pr-2.5 py-0.5 bg-[var(--surface-subtle)]'
                      : 'p-0.5 hover:opacity-90'
                  }`}
                >
                  {user.avatar_url ? (
                    <img
                      src={user.avatar_url}
                      alt={user.display_name}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-[var(--surface-subtle)] text-[var(--ink)] font-semibold text-xs flex items-center justify-center shrink-0">
                      {user.display_name?.charAt(0) || user.username?.charAt(0) || <User className="w-3.5 h-3.5" />}
                    </div>
                  )}
                  {currentTab === 'profile' && (
                    <span className="text-xs font-semibold text-[var(--ink)] whitespace-nowrap ml-1.5 animate-fade-in">
                      {t.nav.profile}
                    </span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  aria-label={t.profile.login}
                  title={t.profile.login}
                  className="group touch-press w-9 h-9 rounded-full text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <AnimatedIcon icon={LogIn} motion="bounce" hoverOnly className="w-4 h-4" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </header>
  );
};
