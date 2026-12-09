import React from 'react';
import {
  Home,
  Compass,
  Layers,
  Flame,
  Library,
  User,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';

interface BottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onNavigate }) => {
  const { isAdminOrMod } = useAuth();
  const { t } = useI18n();

  const navItems: Array<{ id: string; label: string; icon: LucideIcon }> = [
    { id: 'home', label: t.nav.home, icon: Home },
    { id: 'browse', label: t.nav.browse, icon: Compass },
    { id: 'collections', label: t.nav.collections, icon: Layers },
    { id: 'demand', label: t.nav.demand, icon: Flame },
    { id: 'library', label: t.nav.library, icon: Library },
    { id: 'profile', label: t.nav.profile, icon: User },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck }] : []),
  ];

  return (
    <nav
      aria-label={t.nav.mobileAria}
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface)] border-t border-[var(--line)] px-2 pb-[max(env(safe-area-inset-bottom),0.3rem)] pt-1.5"
    >
      <div className="flex items-center justify-between gap-1 max-w-lg mx-auto min-w-0">
        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              title={item.label}
              className={`min-h-[44px] h-11 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer min-w-0 ${
                isActive
                  ? 'flex-[2] px-3 bg-[var(--brand-50)] text-[var(--brand)] font-semibold border border-[var(--brand)]/25'
                  : 'flex-1 px-0 text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon
                strokeWidth={isActive ? 2.2 : 1.75}
                className="w-[19px] h-[19px] shrink-0"
                aria-hidden="true"
              />
              {isActive && (
                <span className="text-[11px] tracking-tight whitespace-nowrap ml-1.5 animate-fade-in">
                  {item.label}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
