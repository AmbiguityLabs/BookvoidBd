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
    { id: 'browse', label: t.nav.browse, icon: Compass, motion: 'sway' },
    { id: 'collections', label: t.nav.collections, icon: Layers, motion: 'float' },
    { id: 'demand', label: t.nav.demand, icon: Flame, motion: 'pulse' },
    { id: 'library', label: t.nav.library, icon: Library, motion: 'flutter' },
    { id: 'profile', label: t.nav.profile, icon: User, motion: 'pop' },
    ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck, motion: 'pop' as IconMotion }] : []),
  ];

  const prefetchTab = (tab: string) => {
    switch (tab) {
      case 'browse':
        import('../screens/BrowseScreen').catch(() => {});
        break;
      case 'collections':
        import('../screens/CollectionsScreen').catch(() => {});
        break;
      case 'demand':
        import('../screens/DemandScreen').catch(() => {});
        break;
      case 'library':
        import('../screens/LibraryScreen').catch(() => {});
        break;
      case 'profile':
        import('../screens/ProfileScreen').catch(() => {});
        break;
      case 'admin':
        import('../screens/AdminScreen').catch(() => {});
        break;
    }
  };

  return (
    <nav
      aria-label={t.nav.mobileAria}
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--line-subtle)] px-2 pb-[max(env(safe-area-inset-bottom),0.3rem)] pt-1.5"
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
              onTouchStart={() => prefetchTab(item.id)}
              onMouseEnter={() => prefetchTab(item.id)}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              title={item.label}
              className={`group touch-press min-h-[44px] h-11 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer min-w-0 ${
                isActive
                  ? 'flex-[2] px-3 bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                  : 'flex-1 px-0 text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <AnimatedIcon
                icon={Icon}
                motion={isActive ? 'pop' : item.motion}
                hoverOnly={!isActive}
                strokeWidth={isActive ? 2.2 : 1.75}
                className="w-[19px] h-[19px] shrink-0"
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
