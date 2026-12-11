import React from 'react';
import {
  Home,
  Compass,
  Layers,
  Upload,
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
  const { user, isAdminOrMod } = useAuth();
  const { t } = useI18n();

  const navItems: Array<{ id: string; label: string; icon: LucideIcon; motion: IconMotion }> = [
    { id: 'home', label: t.nav.home, icon: Home, motion: 'bounce' },
    { id: 'browse', label: t.nav.browse, icon: Compass, motion: 'sway' },
    { id: 'collections', label: t.nav.collections, icon: Layers, motion: 'float' },
    { id: 'upload', label: t.nav.upload, icon: Upload, motion: 'float' },
    { id: 'demand', label: t.nav.demand, icon: Flame, motion: 'pulse' },
    { id: 'library', label: t.nav.library, icon: Library, motion: 'flutter' },
    ...(isAdminOrMod
      ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck, motion: 'pop' as IconMotion }]
      : []),
  ];

  const prefetchTab = (tab: string) => {
    switch (tab) {
      case 'browse':
        import('../screens/BrowseScreen').catch(() => {});
        break;
      case 'collections':
        import('../screens/CollectionsScreen').catch(() => {});
        break;
      case 'upload':
        import('../screens/UploadScreen').catch(() => {});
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

  const isProfileActive = currentTab === 'profile';

  return (
    <nav
      aria-label={t.nav.mobileAria}
      className="fixed bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-0 right-0 z-30 flex justify-center px-3 pointer-events-none"
    >
      <div className="pointer-events-auto inline-flex items-center gap-0.5 sm:gap-1.5 p-1.5 rounded-full backdrop-blur-xl bg-[var(--surface)]/75 dark:bg-[#141716]/78 border border-black/10 dark:border-white/15 shadow-[0_10px_34px_rgba(0,0,0,0.16)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.52)] max-w-full">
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
              className={`group touch-press w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-black/10 dark:bg-white/18 text-[var(--ink)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-black/6 dark:hover:bg-white/10'
              }`}
            >
              <AnimatedIcon
                icon={Icon}
                motion={isActive ? 'pop' : item.motion}
                hoverOnly={!isActive}
                strokeWidth={isActive ? 2.25 : 1.75}
                className={`w-[19px] h-[19px] shrink-0 ${isActive ? 'text-[var(--ink)]' : ''}`}
              />
            </button>
          );
        })}

        {/* Profile / Account Circle Emblem on right end of dock */}
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          onTouchStart={() => prefetchTab('profile')}
          onMouseEnter={() => prefetchTab('profile')}
          aria-label={t.nav.profile}
          aria-current={isProfileActive ? 'page' : undefined}
          title={user?.display_name || t.nav.profile}
          className={`group touch-press w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
            isProfileActive
              ? 'bg-black/10 dark:bg-white/18'
              : 'hover:bg-black/6 dark:hover:bg-white/10'
          }`}
        >
          {user?.avatar_url ? (
            <img
              src={user.avatar_url}
              alt={user.display_name}
              referrerPolicy="no-referrer"
              className={`w-7 h-7 sm:w-7.5 sm:h-7.5 rounded-full object-cover shrink-0 transition-transform ${
                isProfileActive ? 'ring-2 ring-[var(--brand)] scale-105' : ''
              }`}
            />
          ) : (
            <div
              className={`w-7 h-7 sm:w-7.5 sm:h-7.5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                isProfileActive
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                  : 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
              }`}
            >
              {user?.display_name?.charAt(0)?.toUpperCase() ||
                user?.username?.charAt(0)?.toUpperCase() || (
                  <User className="w-3.5 h-3.5" />
                )}
            </div>
          )}
        </button>
      </div>
    </nav>
  );
};
