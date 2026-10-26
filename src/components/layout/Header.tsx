import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { bn } from '../../i18n/bn';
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
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);

  const palettes: { id: PaletteTheme; label: string; color: string }[] = [
    { id: 'indigo', label: 'রয়্যাল ইন্ডিগো', color: '#4f46e5' },
    { id: 'crimson', label: 'ওয়াইন ক্রিমসন', color: '#e11d48' },
    { id: 'amber', label: 'অ্যাম্বার গোল্ড', color: '#d97706' },
    { id: 'teal', label: 'বনানী টিয়াল', color: '#0d9488' },
  ];

  return (
    <header className="sticky top-0 z-30 w-full bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
        
        {/* Zone 1: Single text element wordmark */}
        <button
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-[var(--brand-600)] rounded-lg shrink-0 whitespace-nowrap group select-none"
        >
          <div className="w-8 h-8 rounded-lg bg-[var(--brand-600)] flex items-center justify-center text-white shadow-xs group-hover:opacity-90 transition-opacity">
            <svg
              className="w-4 h-4"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.2"
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
          </div>
          <span className="text-lg sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
            {bn.app.name}
          </span>
        </button>

        {/* Zone 2: Clean single-line text navigation links on desktop */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-600 dark:text-neutral-300">
          <button
            onClick={() => onNavigate('home')}
            className={`whitespace-nowrap transition-colors hover:text-neutral-900 dark:hover:text-white py-1 ${
              currentTab === 'home'
                ? 'text-[var(--brand-600)] dark:text-[var(--brand-200)] font-semibold border-b-2 border-[var(--brand-600)]'
                : ''
            }`}
          >
            {bn.nav.home}
          </button>
          <button
            onClick={() => onNavigate('browse')}
            className={`whitespace-nowrap transition-colors hover:text-neutral-900 dark:hover:text-white py-1 ${
              currentTab === 'browse'
                ? 'text-[var(--brand)] font-semibold border-b-2 border-[var(--brand)]'
                : ''
            }`}
          >
            {bn.nav.browse}
          </button>
          <button
            onClick={() => onNavigate('demand')}
            className={`whitespace-nowrap transition-colors hover:text-neutral-900 dark:hover:text-white py-1 ${
              currentTab === 'demand'
                ? 'text-[var(--brand)] font-semibold border-b-2 border-[var(--brand)]'
                : ''
            }`}
          >
            চাহিদা
          </button>
          <button
            onClick={() => onNavigate('library')}
            className={`whitespace-nowrap transition-colors hover:text-neutral-900 dark:hover:text-white py-1 ${
              currentTab === 'library'
                ? 'text-[var(--brand)] font-semibold border-b-2 border-[var(--brand)]'
                : ''
            }`}
          >
            {bn.nav.library}
          </button>
          {isAdminOrMod && (
            <button
              onClick={() => onNavigate('admin')}
              className={`whitespace-nowrap transition-colors hover:text-neutral-900 dark:hover:text-white py-1 ${
                currentTab === 'admin'
                  ? 'text-[var(--brand-600)] dark:text-[var(--brand-200)] font-semibold border-b-2 border-[var(--brand-600)]'
                  : ''
              }`}
            >
              {bn.nav.admin}
            </button>
          )}
        </nav>

        {/* Zone 3: Actions zone (Palette selector, Theme toggle, primary CTA) */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Quick Palette Switcher */}
          <div className="relative">
            <button
              onClick={() => setPaletteMenuOpen(!paletteMenuOpen)}
              className="min-h-[44px] min-w-[44px] p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand-600)] touch-press"
              aria-label="কালার প্যালেট পরিবর্তন করুন"
              title="থিম কালার পরিবর্তন"
            >
              <span
                className="w-4 h-4 rounded-full border border-white dark:border-neutral-900 shadow-2xs"
                style={{ backgroundColor: 'var(--brand-600)' }}
              />
            </button>

            {paletteMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setPaletteMenuOpen(false)}
                />
                <div className="absolute right-0 top-12 z-50 p-2 bg-white dark:bg-neutral-900 rounded-xl shadow-lg border border-neutral-200 dark:border-neutral-800 flex flex-col gap-1 min-w-[150px] animate-in fade-in zoom-in-95 duration-100">
                  <span className="text-[11px] font-semibold text-neutral-400 px-2 py-1">
                    ডিজাইন কালার
                  </span>
                  {palettes.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        setPalette(p.id);
                        setPaletteMenuOpen(false);
                      }}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors text-left ${
                        palette === p.id
                          ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100'
                          : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-850'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 shadow-2xs"
                        style={{ backgroundColor: p.color }}
                      />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Theme toggle */}
          <IconButton
            icon={
              isDark ? (
                <svg
                  className="w-5 h-5 text-amber-400"
                  xmlns="http://www.w3.org/2000/svg"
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
                  className="w-5 h-5 text-neutral-600"
                  xmlns="http://www.w3.org/2000/svg"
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
            aria-label={isDark ? 'লাইট মোডে পরিবর্তন করুন' : 'ডার্ক মোডে পরিবর্তন করুন'}
            onClick={toggleTheme}
          />

          {/* Upload Button */}
          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigate('upload')}
            icon={
              <svg
                className="w-4 h-4"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
              </svg>
            }
          >
            <span className="hidden sm:inline">{bn.nav.upload}</span>
            <span className="sm:hidden">আপলোড</span>
          </Button>

          {/* User Profile or Login Button */}
          {user ? (
            <button
              onClick={() => onNavigate('profile')}
              title={user.display_name}
              className="flex items-center gap-2 pl-2 border-l border-neutral-200 dark:border-neutral-800 focus-visible:outline-2 focus-visible:outline-[var(--brand-600)] rounded-lg py-1 touch-press"
            >
              <div className="w-8 h-8 rounded-full bg-[var(--brand-600)] text-white font-semibold text-xs flex items-center justify-center shadow-2xs">
                {user.display_name?.charAt(0) || user.username?.charAt(0) || 'প'}
              </div>
              <span className="hidden lg:inline text-xs font-medium text-neutral-800 dark:text-neutral-200 max-w-[100px] truncate">
                {user.display_name}
              </span>
            </button>
          ) : (
            <button
              onClick={() => openAuthModal('signin')}
              className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand-600)] touch-press"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
              </svg>
              <span>লগইন</span>
            </button>
          )}
        </div>

      </div>
    </header>
  );
};
