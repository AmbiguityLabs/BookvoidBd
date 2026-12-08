import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';

interface BottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onNavigate }) => {
  const { isAdminOrMod } = useAuth();
  const { t } = useI18n();

  const navItems = [
    {
      id: 'home',
      label: t.nav.home,
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 transition-colors ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.75'}
            d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
          />
        </svg>
      ),
    },
    {
      id: 'browse',
      label: t.nav.browse,
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 transition-colors ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2.2' : '1.75'}
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
      ),
    },
    {
      id: 'demand',
      label: t.nav.demand,
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 transition-colors ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2.2' : '1.75'}
            d="M5 15l7-7 7 7"
          />
        </svg>
      ),
    },
    {
      id: 'library',
      label: t.nav.library,
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 transition-colors ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.75'}
            d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
          />
        </svg>
      ),
    },
    {
      id: 'profile',
      label: t.nav.profile,
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 transition-colors ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.75'}
            d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
          />
        </svg>
      ),
    },
  ];

  if (isAdminOrMod) {
    navItems.push({
      id: 'admin',
      label: t.nav.admin,
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 transition-colors ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.75'}
            d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
          />
        </svg>
      ),
    });
  }

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface)]/95 backdrop-blur-xs border-t border-[var(--line)] px-2 pb-[max(env(safe-area-inset-bottom),0.35rem)] pt-1 transition-colors"
    >
      <div className="flex items-center justify-around max-w-lg mx-auto">
        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`group flex flex-col items-center justify-center flex-1 min-h-[44px] py-1 px-1 relative transition-colors touch-press cursor-pointer ${
                isActive
                  ? 'text-[var(--brand)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="nav-indicator-in absolute top-0 left-1/2 -translate-x-1/2 w-6 h-0.5 bg-[var(--brand)] rounded-full"
                />
              )}
              <span className={isActive ? 'animate-icon-pop' : 'transition-transform duration-150 group-hover:-translate-y-0.5'}>
                {item.icon(isActive)}
              </span>
              <span className="text-[10px] mt-1 tracking-tight truncate max-w-[64px] whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
