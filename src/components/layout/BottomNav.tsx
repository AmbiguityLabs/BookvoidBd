import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { bn } from '../../i18n/bn';

interface BottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onNavigate }) => {
  const { isAdminOrMod } = useAuth();

  const navItems = [
    {
      id: 'home',
      label: 'হোম',
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 ${active ? 'text-[var(--brand)]' : 'text-neutral-500'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.8'}
            d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
          />
        </svg>
      ),
    },
    {
      id: 'browse',
      label: 'খোঁজ',
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 ${active ? 'text-[var(--brand)]' : 'text-neutral-500'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2.5' : '1.8'}
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
      ),
    },
    {
      id: 'demand',
      label: 'চাহিদা',
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 ${active ? 'text-[var(--brand)]' : 'text-neutral-500'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2.2' : '1.8'}
            d="M5 15l7-7 7 7"
          />
        </svg>
      ),
    },
    {
      id: 'library',
      label: 'লাইব্রেরি',
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 ${active ? 'text-[var(--brand)]' : 'text-neutral-500'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.8'}
            d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
          />
        </svg>
      ),
    },
    {
      id: 'profile',
      label: 'প্রোফাইল',
      icon: (active: boolean) => (
        <svg
          className={`w-5 h-5 ${active ? 'text-[var(--brand)]' : 'text-neutral-500'}`}
          fill={active ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={active ? '2' : '1.8'}
            d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
          />
        </svg>
      ),
    },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 transition-colors"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="grid grid-cols-5 items-center h-15 px-1">
        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="flex flex-col items-center justify-center min-h-[48px] py-1 select-none touch-press focus-visible:outline-none"
            >
              {item.icon(isActive)}
              <span
                className={`text-[11px] mt-1 transition-colors leading-tight ${
                  isActive
                    ? 'font-bold text-[var(--brand)]'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
