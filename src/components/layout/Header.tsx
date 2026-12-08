import React from 'react';
import {
  BookOpen,
  Home,
  Search,
  Flame,
  Library,
  ShieldCheck,
  Globe,
  Sun,
  Moon,
  Upload,
  LogIn,
  User,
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

  const navItems: Array<{ id: string; label: string; icon: LucideIcon; motion: IconMotion }> = [
    { id: 'home', label: t.nav.home, icon: Home, motion: 'bounce' },
    { id: 'browse', label: t.nav.browse, icon: Search, motion: 'wiggle' },
    { id: 'demand', label: t.nav.demand, icon: Flame, motion: 'pulse' },
    { id: 'library', label: t.nav.library, icon: Library, motion: 'flutter' },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck, motion: 'sway' as IconMotion }] : []),
  ];

  return (
    <header className="sticky top-0 z-30 w-full bg-[var(--surface)]/95 backdrop-blur-xs border-b border-[var(--line)] transition-colors">
      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 h-13 sm:h-14 flex items-center justify-between gap-2 sm:gap-6 min-w-0">

        {/* Brand */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="group flex items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-full shrink-0 whitespace-nowrap select-none cursor-pointer"
        >
          <span className="w-8 h-8 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
            <AnimatedIcon icon={BookOpen} motion="flutter" className="w-4 h-4" />
          </span>
          <span className="text-base sm:text-lg font-bold tracking-tight text-[var(--ink)] font-display leading-none whitespace-nowrap">
            {t.app.name}
          </span>
        </button>

        {/* Desktop Icon-First Navigation */}
        <nav
          aria-label={t.nav.primaryAria}
          className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium text-[var(--muted)]"
        >
          {navItems.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`group inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 py-1.5 relative transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[var(--ink)] font-semibold'
                    : 'hover:text-[var(--ink)]'
                }`}
              >
                <AnimatedIcon
                  icon={item.icon}
                  motion={item.motion}
                  hoverOnly={!isActive}
                  className={`w-4 h-4 ${isActive ? 'text-[var(--brand)]' : ''}`}
                />
                <span>{item.label}</span>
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

        {/* Compact Utility Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-nowrap">
          <button
            type="button"
            onClick={toggleLang}
            className="group inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-full text-xs font-semibold border border-[var(--line)]/80 bg-[var(--surface-subtle)]/70 text-[var(--ink)] hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-press"
            title={lang === 'en' ? t.profile.languageBn : t.profile.languageEn}
            aria-label={t.profile.language}
          >
            <AnimatedIcon icon={Globe} motion="sway" hoverOnly className="w-3.5 h-3.5 text-[var(--muted)] group-hover:text-[var(--brand)]" />
            <span>{lang === 'en' ? 'বাং' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? t.profile.lightTheme : t.profile.darkTheme}
            title={isDark ? t.profile.lightTheme : t.profile.darkTheme}
            className="group w-[34px] h-[34px] rounded-full border border-[var(--line)]/70 bg-[var(--surface-subtle)]/60 hover:border-[var(--brand)] flex items-center justify-center transition-colors shrink-0 cursor-pointer touch-press"
          >
            <AnimatedIcon
              key={isDark ? 'sun' : 'moon'}
              icon={isDark ? Sun : Moon}
              motion="float"
              className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-[var(--muted)]'}`}
            />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('upload')}
            aria-label={t.nav.upload}
            title={t.nav.upload}
            className="group inline-flex items-center gap-1.5 min-h-[34px] px-2.5 sm:px-3.5 py-1 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity touch-press focus-visible:outline-2 focus-visible:outline-[var(--brand)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AnimatedIcon icon={Upload} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.nav.upload}</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              title={user.display_name}
              aria-label={user.display_name}
              className="flex items-center gap-1.5 pl-1.5 border-l border-[var(--line)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-lg py-0.5 touch-press shrink-0 cursor-pointer"
            >
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.display_name}
                  className="w-7 h-7 rounded-full object-cover border border-[var(--line)] shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] font-semibold text-xs flex items-center justify-center shrink-0">
                  {user.display_name?.charAt(0) || user.username?.charAt(0) || <User className="w-3.5 h-3.5" />}
                </div>
              )}
              <span className="hidden lg:inline text-xs font-medium text-[var(--ink)] max-w-[90px] truncate whitespace-nowrap">
                {user.display_name}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="group min-h-[34px] px-2.5 sm:px-3.5 py-1 rounded-full text-xs font-semibold bg-[var(--surface-subtle)]/75 hover:bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)]/80 flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)] touch-press whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AnimatedIcon icon={LogIn} motion="bounce" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>{t.profile.login}</span>
            </button>
          )}
        </div>

      </div>
    </header>
  );
};
