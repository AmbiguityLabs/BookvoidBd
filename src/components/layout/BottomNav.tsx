import React from 'react';
import {
  Home,
  Search,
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
    { id: 'browse', label: t.nav.browse, icon: Search },
    { id: 'collections', label: t.nav.collections, icon: Layers },
    { id: 'demand', label: t.nav.demand, icon: Flame },
    { id: 'library', label: t.nav.library, icon: Library },
    { id: 'profile', label: t.nav.profile, icon: User },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck }] : []),
  ];

  return (
    <nav
      aria-label={t.nav.mobileAria}
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface)]/95 backdrop-blur-xs border-t border-[var(--line)] px-1.5 pb-[max(env(safe-area-inset-bottom),0.25rem)] pt-1 transition-colors"
    >
      <div className="flex items-center justify-around max-w-lg mx-auto">
        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex flex-col items-center justify-center flex-1 min-h-[44px] py-0.5 px-1 relative transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--brand)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-0.5 bg-[var(--brand)]"
                />
              )}
              <Icon
                strokeWidth={isActive ? 2.15 : 1.75}
                className="w-5 h-5"
                aria-hidden="true"
              />
              <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-[60px] whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
