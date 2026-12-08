import React from 'react';
import {
  Home,
  Search,
  Flame,
  Library,
  User,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { AnimatedIcon, type IconMotion } from '../ui/AnimatedIcon';

interface BottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onNavigate }) => {
  const { isAdminOrMod } = useAuth();
  const { t } = useI18n();

  const navItems: Array<{ id: string; label: string; icon: LucideIcon; motion: IconMotion }> = [
    { id: 'home', label: t.nav.home, icon: Home, motion: 'bounce' },
    { id: 'browse', label: t.nav.browse, icon: Search, motion: 'wiggle' },
    { id: 'demand', label: t.nav.demand, icon: Flame, motion: 'pulse' },
    { id: 'library', label: t.nav.library, icon: Library, motion: 'flutter' },
    { id: 'profile', label: t.nav.profile, icon: User, motion: 'float' },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck, motion: 'sway' as IconMotion }] : []),
  ];

  return (
    <nav
      aria-label={t.nav.mobileAria}
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface)]/95 backdrop-blur-xs border-t border-[var(--line)] px-1.5 pb-[max(env(safe-area-inset-bottom),0.25rem)] pt-1 transition-colors"
    >
      <div className="flex items-center justify-around max-w-lg mx-auto">
        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`group flex flex-col items-center justify-center flex-1 min-h-[44px] py-0.5 px-1 relative transition-colors touch-press cursor-pointer ${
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
              <AnimatedIcon
                icon={item.icon}
                motion={isActive ? item.motion : 'none'}
                strokeWidth={isActive ? 2.2 : 1.75}
                className="w-5 h-5"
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
