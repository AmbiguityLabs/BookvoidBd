import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../context/I18nContext';
import { IconButton } from '../ui/IconButton';
import type { PaletteTheme } from '../../types';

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
  const { isDark, toggleTheme, palette, setPalette } = useTheme();
  const { t, lang, toggleLang } = useI18n();
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);

  const palettes: { id: PaletteTheme; label: string; color: string }[] = [
    { id: 'teal', label: lang === 'bn' ? 'বনানী টিয়াল' : 'Forest Teal', color: '#0F5E54' },
    { id: 'indigo', label: lang === 'bn' ? 'রয়্যাল ইন্ডিগো' : 'Royal Indigo', color: '#364FC7' },
    { id: 'crimson', label: lang === 'bn' ? 'ওয়াইন ক্রিমসন' : 'Wine Crimson', color: '#A61E4D' },
    { id: 'amber', label: lang === 'bn' ? 'অ্যাম্বার গোল্ড' : 'Warm Amber', color: '#B45309' },
  ];

  return (
    <header className="sticky top-0 z-30 w-full bg-[var(--surface)]/95 dark:bg-[var(--surface)]/90 backdrop-blur-md border-b border-[var(--line)] transition-colors">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6 flex-nowrap min-w-0">
        
        {/* Zone 1: Brand Wordmark with Soft Tactile Book Icon */}
        <button
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2 sm:gap-3 text-left focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-xl shrink min-w-0 whitespace-nowrap group select-none"
        >
          <div className="relative w-8 h-8 sm:w-8.5 sm:h-8.5 rounded-xl bg-[var(--brand)] flex items-center justify-center text-white shadow-xs group-hover:scale-105 transition-transform duration-200 shrink-0">
            {/* Soft decorative book page curve */}
            <svg
              className="w-4 h-4 sm:w-4.5 sm:h-4.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.1"
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
            <div className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 border border-[var(--surface)]" />
          </div>

          <div className="flex flex-col min-w-0">
            <span className="text-base sm:text-lg font-bold tracking-tight text-[var(--ink)] font-display flex items-center gap-1.5 leading-none">
              {t.app.name}
            </span>
            <span className="text-[10px] font-medium text-[var(--muted)] tracking-wider uppercase mt-0.5 hidden md:inline">
              {lang === 'bn' ? 'বাংলা ই-বুক লাইব্রেরি' : 'Digital Library'}
            </span>
          </div>
        </button>

        {/* Zone 2: Navigation Links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--muted)]">
          <button
            onClick={() => onNavigate('home')}
            className={`whitespace-nowrap transition-colors py-1 relative ${
              currentTab === 'home'
                ? 'text-[var(--brand)] font-semibold'
                : 'hover:text-[var(--ink)]'
            }`}
          >
            {t.nav.home}
            {currentTab === 'home' && (
              <span className="absolute -bottom-2 left-0 right-0 h-0.5 bg-[var(--brand)] rounded-full" />
            )}
          </button>

          <button
            onClick={() => onNavigate('browse')}
            className={`whitespace-nowrap transition-colors py-1 relative ${
              currentTab === 'browse'
                ? 'text-[var(--brand)] font-semibold'
                : 'hover:text-[var(--ink)]'
            }`}
          >
            {t.nav.browse}
            {currentTab === 'browse' && (
              <span className="absolute -bottom-2 left-0 right-0 h-0.5 bg-[var(--brand)] rounded-full" />
            )}
          </button>

          <button
            onClick={() => onNavigate('demand')}
            className={`whitespace-nowrap transition-colors py-1 relative flex items-center gap-1.5 ${
              currentTab === 'demand'
                ? 'text-[var(--brand)] font-semibold'
                : 'hover:text-[var(--ink)]'
            }`}
          >
            <span>{t.nav.demand}</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--vote)]" />
            {currentTab === 'demand' && (
              <span className="absolute -bottom-2 left-0 right-0 h-0.5 bg-[var(--brand)] rounded-full" />
            )}
          </button>

          <button
            onClick={() => onNavigate('library')}
            className={`whitespace-nowrap transition-colors py-1 relative ${
              currentTab === 'library'
                ? 'text-[var(--brand)] font-semibold'
                : 'hover:text-[var(--ink)]'
            }`}
          >
            {t.nav.library}
            {currentTab === 'library' && (
              <span className="absolute -bottom-2 left-0 right-0 h-0.5 bg-[var(--brand)] rounded-full" />
            )}
          </button>

          {isAdminOrMod && (
            <button
              onClick={() => onNavigate('admin')}
              className={`whitespace-nowrap transition-colors py-1 relative ${
                currentTab === 'admin'
                  ? 'text-[var(--brand)] font-semibold'
                  : 'hover:text-[var(--ink)]'
              }`}
            >
              {t.nav.admin}
              {currentTab === 'admin' && (
                <span className="absolute -bottom-2 left-0 right-0 h-0.5 bg-[var(--brand)] rounded-full" />
              )}
            </button>
          )}
        </nav>

        {/* Zone 3: Language Toggle, Palette Switcher, Theme Toggle, Upload CTA, User Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 flex-nowrap min-w-0">
          
          {/* Language Switcher Button (Desktop only to prevent mobile header overflow) */}
          <button
            onClick={toggleLang}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--brand)]/40 transition-all touch-press"
            title={lang === 'en' ? 'Switch to বাংলা (Bengali)' : 'Switch to English'}
            aria-label="Language selector"
          >
            <span className="text-[11px] font-mono tracking-wider">
              {lang === 'en' ? '🌐 EN' : '🌐 বাং'}
            </span>
          </button>

          {/* Quick Palette Switcher (Mobile & Desktop) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setPaletteMenuOpen(!paletteMenuOpen)}
              className="p-1.5 sm:p-2 rounded-xl text-[var(--muted)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-all focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press border border-[var(--line)]/60 bg-[var(--surface)] shadow-2xs"
              aria-label={lang === 'bn' ? 'কালার প্যালেট পরিবর্তন' : 'Change color theme'}
              title={lang === 'bn' ? 'কালার প্যালেট' : 'Change color palette'}
            >
              <span
                className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full border-2 border-white dark:border-black shadow-xs ring-1 ring-[var(--line)]"
                style={{ backgroundColor: 'var(--brand)' }}
              />
            </button>

            {paletteMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setPaletteMenuOpen(false)}
                />
                <div className="absolute right-0 top-12 z-50 p-2.5 bg-[var(--surface)] rounded-2xl shadow-elevated border border-[var(--line)] flex flex-col gap-1.5 min-w-[170px] animate-scale-in">
                  <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider px-2 py-0.5">
                    {lang === 'bn' ? 'ডিজাইন কালার' : 'Theme Accent'}
                  </span>
                  {palettes.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPalette(p.id);
                        setPaletteMenuOpen(false);
                      }}
                      className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-colors text-left ${
                        palette === p.id
                          ? 'bg-[var(--brand)]/10 text-[var(--brand)] font-bold'
                          : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0 shadow-2xs border border-white/50"
                          style={{ backgroundColor: p.color }}
                        />
                        <span>{p.label}</span>
                      </div>
                      {palette === p.id && (
                        <svg className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Theme toggle (Mobile & Desktop) */}
          <div className="flex">
            <IconButton
              icon={
                isDark ? (
                  <svg
                    className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-amber-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-[var(--muted)]"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                    />
                  </svg>
                )
              }
              aria-label={isDark ? 'Light mode' : 'Dark mode'}
              onClick={toggleTheme}
            />
          </div>

          {/* Upload Button */}
          <button
            onClick={() => onNavigate('upload')}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] shadow-xs hover:opacity-95 transition-all touch-press focus-visible:outline-2 focus-visible:outline-[var(--brand)] shrink-0"
          >
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
            </svg>
            <span className="hidden sm:inline">{t.nav.upload}</span>
            <span className="sm:hidden">{lang === 'bn' ? 'আপলোড' : 'Upload'}</span>
          </button>

          {/* User Profile or Login Button */}
          {user ? (
            <button
              onClick={() => onNavigate('profile')}
              title={user.display_name}
              className="flex items-center gap-2 pl-1 sm:pl-2 border-l border-[var(--line)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-lg py-1 touch-press shrink-0"
            >
              <div className="w-8 h-8 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] font-semibold text-xs flex items-center justify-center shadow-xs shrink-0">
                {user.display_name?.charAt(0) || user.username?.charAt(0) || 'U'}
              </div>
              <span className="hidden lg:inline text-xs font-medium text-[var(--ink)] max-w-[100px] truncate">
                {user.display_name}
              </span>
            </button>
          ) : (
            <button
              onClick={() => openAuthModal('signin')}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--surface-subtle)] hover:bg-[var(--line)] text-[var(--ink)] border border-[var(--line)] flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press shrink-0"
            >
              <svg className="w-3.5 h-3.5 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
              </svg>
              <span>{lang === 'bn' ? 'লগইন' : 'Sign In'}</span>
            </button>
          )}
        </div>

      </div>
    </header>
  );
};
