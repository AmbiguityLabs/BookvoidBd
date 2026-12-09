import React from 'react';
import { Sun, Moon, Upload, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../context/I18nContext';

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

  const navItems: Array<{ id: string; label: string }> = [
    { id: 'home', label: t.nav.home },
    { id: 'browse', label: t.nav.browse },
    { id: 'collections', label: t.nav.collections },
    { id: 'demand', label: t.nav.demand },
    { id: 'library', label: t.nav.library },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin }] : []),
  ];

  return (
    <header className="sticky top-0 z-30 w-full bg-[var(--surface)]/95 backdrop-blur-xs border-b border-[var(--line)] transition-colors">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8 min-w-0">

        {/* Zone 1: Editorial Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="text-lg sm:text-xl font-bold tracking-tight text-[var(--ink)] font-display leading-none whitespace-nowrap shrink-0 cursor-pointer hover:text-[var(--brand)] transition-colors"
        >
          {t.app.name}
        </button>

        {/* Zone 2: Clean Single-Line Typographic Nav */}
        <nav
          aria-label={t.nav.primaryAria}
          className="hidden md:flex items-center gap-7 text-sm text-[var(--muted)]"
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
                    : 'font-medium hover:text-[var(--ink)]'
                }`}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--brand)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Quiet Utilities & Primary Action */}
        <div className="flex items-center gap-2 shrink-0 flex-nowrap">
          <button
            type="button"
            onClick={toggleLang}
            className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title={lang === 'en' ? t.profile.languageBn : t.profile.languageEn}
            aria-label={t.profile.language}
          >
            {lang === 'en' ? 'বাংলা' : 'EN'}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? t.profile.lightTheme : t.profile.darkTheme}
            title={isDark ? t.profile.lightTheme : t.profile.darkTheme}
            className="w-[34px] h-[34px] rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            {isDark ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('upload')}
            aria-label={t.nav.upload}
            title={t.nav.upload}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.nav.upload}</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              title={user.display_name}
              aria-label={user.display_name}
              className="flex items-center gap-1.5 pl-2 ml-0.5 border-l border-[var(--line)] py-0.5 shrink-0 cursor-pointer group"
            >
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.display_name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover border border-[var(--line)] shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] font-semibold text-xs flex items-center justify-center shrink-0">
                  {user.display_name?.charAt(0) || user.username?.charAt(0) || <User className="w-3.5 h-3.5" />}
                </div>
              )}
              <span className="hidden lg:inline text-xs font-medium text-[var(--muted)] group-hover:text-[var(--ink)] max-w-[90px] truncate whitespace-nowrap transition-colors">
                {user.display_name}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium text-[var(--ink)] border border-[var(--line)] hover:border-[var(--brand)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.profile.login}
            </button>
          )}
        </div>

      </div>
    </header>
  );
};
