import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../context/I18nContext';
import { IconButton } from '../ui/IconButton';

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

  const navItems = [
    { id: 'home', label: t.nav.home },
    { id: 'browse', label: t.nav.browse },
    { id: 'demand', label: t.nav.demand },
    { id: 'library', label: t.nav.library },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin }] : []),
  ];

  return (
    <header className="sticky top-0 z-30 w-full bg-[var(--surface)]/95 backdrop-blur-xs border-b border-[var(--line)] transition-colors">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 h-15 sm:h-16 flex items-center justify-between gap-4 sm:gap-8 min-w-0">

        {/* Zone 1: Clean Single-Line Editorial Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="group flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-full shrink-0 whitespace-nowrap select-none cursor-pointer"
        >
          <span className="w-8 h-8 rounded-full bg-[var(--brand)] flex items-center justify-center text-[var(--brand-ink)] shrink-0 transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3">
            <svg
              className="w-4 h-4 transition-transform duration-200 group-hover:scale-110"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
          </span>
          <span className="text-lg sm:text-xl font-bold tracking-tight text-[var(--ink)] font-display leading-none whitespace-nowrap">
            {t.app.name}
          </span>
        </button>

        {/* Zone 2: Clean Typographic Navigation Links */}
        <nav
          aria-label={lang === 'bn' ? 'প্রধান নেভিগেশন' : 'Primary Navigation'}
          className="hidden md:flex items-center gap-6 lg:gap-8 text-sm font-medium text-[var(--muted)]"
        >
          {navItems.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`whitespace-nowrap shrink-0 py-1.5 relative transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[var(--ink)] font-semibold'
                    : 'hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="nav-indicator-in absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--brand)] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Utility Controls & Primary Action */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 flex-nowrap">
          <button
            type="button"
            onClick={toggleLang}
            className="hidden sm:inline-flex items-center justify-center min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold border border-[var(--line)]/80 bg-[var(--surface-subtle)]/60 text-[var(--ink)] hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-press"
            title={lang === 'en' ? 'Switch to বাংলা (Bengali)' : 'Switch to English'}
            aria-label="Language selector"
          >
            {lang === 'en' ? 'বাং' : 'EN'}
          </button>

          <IconButton
            icon={
              isDark ? (
                <svg className="w-4 h-4 text-amber-400 transition-transform duration-300 group-hover:rotate-45 animate-icon-pop" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
              ) : (
                <svg className="w-4 h-4 text-[var(--muted)] transition-transform duration-300 group-hover:-rotate-12 animate-icon-pop" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              )
            }
            aria-label={isDark ? 'Light mode' : 'Dark mode'}
            onClick={toggleTheme}
            className="group !min-h-[38px] !min-w-[38px]"
          />

          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="group inline-flex items-center gap-1.5 min-h-[38px] px-3.5 sm:px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity touch-press focus-visible:outline-2 focus-visible:outline-[var(--brand)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <svg className="w-3.5 h-3.5 transition-transform duration-200 group-hover:rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
            </svg>
            <span>{t.nav.upload}</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              title={user.display_name}
              aria-label={user.display_name}
              className="flex items-center gap-2 pl-2 border-l border-[var(--line)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-lg py-1 touch-press shrink-0 cursor-pointer"
            >
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.display_name}
                  className="w-7 h-7 rounded-full object-cover border border-[var(--line)] shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] font-semibold text-xs flex items-center justify-center shrink-0">
                  {user.display_name?.charAt(0) || user.username?.charAt(0) || 'U'}
                </div>
              )}
              <span className="hidden lg:inline text-xs font-medium text-[var(--ink)] max-w-[100px] truncate whitespace-nowrap">
                {user.display_name}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="min-h-[38px] px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--surface-subtle)]/70 hover:bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)]/80 flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{lang === 'bn' ? 'লগইন' : 'Sign In'}</span>
            </button>
          )}
        </div>

      </div>
    </header>
  );
};
