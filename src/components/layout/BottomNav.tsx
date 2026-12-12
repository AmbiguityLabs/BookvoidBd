import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Home,
  Layers,
  Library,
  User,
  LayoutGrid,
  Upload,
  Flame,
  Users,
  Compass,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useTheme } from '../../context/ThemeContext';

interface BottomNavProps {
  currentTab: string;
  hidden?: boolean;
  onNavigate: (tab: string) => void;
}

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
    case 'authors':
      import('../screens/AuthorsScreen').catch(() => {});
      break;
    case 'profile':
      import('../screens/ProfileScreen').catch(() => {});
      break;
    case 'admin':
      import('../screens/AdminScreen').catch(() => {});
      break;
  }
};

interface DragScrubState {
  pointerId: number;
  innerLeft: number;
  slotWidth: number;
  startX: number;
  startY: number;
  activeSlot: number;
  moved: boolean;
  cancelled: boolean;
  holdTimer: number | null;
}

export const BottomNav: React.FC<BottomNavProps> = React.memo(({
  currentTab,
  hidden = false,
  onNavigate,
}) => {
  const { user, isAdminOrMod } = useAuth();
  const { t } = useI18n();
  const { showNavLabels } = useTheme();
  const [hubOpen, setHubOpen] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [showHoldPopup, setShowHoldPopup] = useState(false);
  const [scrubSlot, setScrubSlot] = useState<number | null>(null);
  const [isHubPressed, setIsHubPressed] = useState(false);

  const hubRef = useRef<HTMLDivElement | null>(null);
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLSpanElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragScrubState | null>(null);
  const dragFloatRef = useRef<number | null>(null);
  const dragMovedRef = useRef(false);
  const skipNextClickRef = useRef(false);

  const mainItems = useMemo<Array<{ id: string; label: string; icon: LucideIcon }>>(
    () => [
      { id: 'home', label: t.nav.home, icon: Home },
      { id: 'upload', label: t.nav.upload, icon: Upload },
      { id: 'library', label: t.nav.library, icon: Library },
      { id: 'profile', label: t.nav.profile, icon: User },
    ],
    [t.nav.home, t.nav.upload, t.nav.library, t.nav.profile]
  );

  const hubItems = useMemo<Array<{ id: string; label: string; icon: LucideIcon }>>(
    () => [
      { id: 'collections', label: t.nav.collections, icon: Layers },
      { id: 'demand', label: t.nav.demand, icon: Flame },
      { id: 'authors', label: t.nav.authors, icon: Users },
      { id: 'browse', label: t.nav.browse, icon: Compass },
      ...(isAdminOrMod ? [{ id: 'admin', label: t.nav.admin, icon: ShieldCheck }] : []),
    ],
    [t.nav.collections, t.nav.demand, t.nav.authors, t.nav.browse, t.nav.admin, isAdminOrMod]
  );

  const activeMainIndex = mainItems.findIndex((item) => item.id === currentTab);
  const visualMainIndex = scrubSlot !== null ? scrubSlot : activeMainIndex;
  const activeHubItem = hubItems.find((item) => item.id === currentTab) || null;
  const HubIcon = activeHubItem ? activeHubItem.icon : LayoutGrid;
  const hubLabel = activeHubItem ? activeHubItem.label : t.nav.more;
  const isHubActive = Boolean(activeHubItem) || hubOpen || isHubPressed;

  const cleanupScrub = useCallback(() => {
    const d = dragRef.current;
    if (d?.holdTimer) {
      window.clearTimeout(d.holdTimer);
    }
    dragRef.current = null;
    dragFloatRef.current = null;
    dragMovedRef.current = false;
    setIsScrubbing(false);
    setShowHoldPopup(false);
    setScrubSlot(null);
  }, []);

  useEffect(() => {
    if (hidden) {
      setHubOpen(false);
      cleanupScrub();
    }
  }, [hidden, cleanupScrub]);

  useEffect(() => cleanupScrub, [cleanupScrub]);

  useEffect(() => {
    if (!hubOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHubOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (hubRef.current && !hubRef.current.contains(e.target as Node)) {
        setHubOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [hubOpen]);

  // Global window listeners while holding/sliding across the liquid-glass capsule
  useEffect(() => {
    if (!isScrubbing) return;

    const handlePointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;

      if (Math.abs(e.clientY - d.startY) > 84) {
        if (!d.cancelled) {
          d.cancelled = true;
          if (d.holdTimer) {
            window.clearTimeout(d.holdTimer);
            d.holdTimer = null;
          }
          dragFloatRef.current = null;
          dragMovedRef.current = false;
          setShowHoldPopup(false);
          setScrubSlot(null);
          setIsScrubbing(false);
        }
        return;
      }

      if (d.cancelled) return;

      const dx = Math.abs(e.clientX - d.startX);
      if (!d.moved && dx > 6) {
        d.moved = true;
        dragMovedRef.current = true;
        if (d.holdTimer) {
          window.clearTimeout(d.holdTimer);
          d.holdTimer = null;
        }
        setShowHoldPopup(true);
      }

      const relSlots = (e.clientX - d.innerLeft) / d.slotWidth;
      const slotIdx = Math.max(0, Math.min(3, Math.floor(relSlots)));
      const slotFloat = d.moved
        ? Math.max(0, Math.min(3, relSlots - 0.5))
        : slotIdx;
      dragFloatRef.current = slotFloat;

      if (lensRef.current) {
        lensRef.current.style.transition = d.moved
          ? 'none'
          : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease';
        lensRef.current.style.opacity = '1';
        lensRef.current.style.transform = `translate3d(${slotFloat * 100}%, -3px, 0) scale3d(1.13, 1.15, 1)`;
      }
      if (popupRef.current) {
        popupRef.current.style.transition = d.moved
          ? 'none'
          : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)';
        popupRef.current.style.transform = `translate3d(${slotFloat * 100}%, 0, 0)`;
      }

      if (slotIdx !== d.activeSlot) {
        d.activeSlot = slotIdx;
        setScrubSlot(slotIdx);
        prefetchTab(mainItems[slotIdx].id);
        try {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(5);
          }
        } catch {}
      }
    };

    const handlePointerFinish = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;

      const targetIdx = d.activeSlot;
      const wasCancelled = d.cancelled || e.type === 'pointercancel';
      const targetTab = mainItems[targetIdx]?.id;

      skipNextClickRef.current = true;
      window.setTimeout(() => {
        skipNextClickRef.current = false;
      }, 120);

      cleanupScrub();

      if (!wasCancelled && targetTab) {
        setHubOpen(false);
        onNavigate(targetTab);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerFinish);
    window.addEventListener('pointercancel', handlePointerFinish);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerFinish);
      window.removeEventListener('pointercancel', handlePointerFinish);
    };
  }, [isScrubbing, cleanupScrub, onNavigate, mainItems]);

  const handleCapsulePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hidden) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const rect = capsuleRef.current?.getBoundingClientRect();
    if (!rect) return;

    const innerLeft = rect.left + 4;
    const slotWidth = Math.max(1, (rect.width - 8) / 4);
    const relSlots = (e.clientX - innerLeft) / slotWidth;
    const initialSlot = Math.max(0, Math.min(3, Math.floor(relSlots)));

    setHubOpen(false);
    prefetchTab(mainItems[initialSlot].id);

    const holdTimer = window.setTimeout(() => {
      if (dragRef.current && !dragRef.current.cancelled) {
        setShowHoldPopup(true);
        try {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(6);
          }
        } catch {}
      }
    }, 85);

    dragRef.current = {
      pointerId: e.pointerId,
      innerLeft,
      slotWidth,
      startX: e.clientX,
      startY: e.clientY,
      activeSlot: initialSlot,
      moved: false,
      cancelled: false,
      holdTimer,
    };
    dragFloatRef.current = initialSlot;
    dragMovedRef.current = false;

    setScrubSlot(initialSlot);
    setIsScrubbing(true);
  };

  const activeScrubItem = scrubSlot !== null ? mainItems[scrubSlot] : null;
  const ActivePopupIcon = activeScrubItem ? activeScrubItem.icon : Home;
  const liveFloat = dragFloatRef.current ?? (visualMainIndex >= 0 ? visualMainIndex : 0);

  return (
    <nav
      aria-label={t.nav.mobileAria}
      aria-hidden={hidden}
      className={`fixed bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-0 right-0 z-30 flex justify-center px-3 pointer-events-none will-change-transform transition-[transform,opacity] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        hidden ? 'translate-y-[calc(100%+2rem)] opacity-0' : 'translate-y-0 opacity-100'
      }`}
    >
      <div
        className={`inline-flex items-center gap-2.5 max-w-full ${
          hidden ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      >
        {/* Main 4-Tab Liquid-Glass Capsule with Hold Pop-up & Finger Slide Scrub */}
        <div
          ref={capsuleRef}
          onPointerDown={handleCapsulePointerDown}
          style={{ touchAction: 'none' }}
          className="relative grid grid-cols-4 items-center p-1 rounded-full liquid-glass-bar w-[min(296px,calc(100vw-88px))] sm:w-[328px] select-none"
        >
          {/* Floating Liquid-Glass Hold / Slide Pop-Up Pill */}
          {showHoldPopup && activeScrubItem && (
            <div
              ref={popupRef}
              aria-hidden="true"
              style={{
                transform: `translate3d(${liveFloat * 100}%, 0, 0)`,
                transition: dragMovedRef.current
                  ? 'none'
                  : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="pointer-events-none absolute -top-12 left-1 w-[calc((100%-8px)/4)] flex justify-center z-40"
            >
              <div className="liquid-glass-popup px-3 py-1.5 inline-flex items-center gap-1.5 text-[var(--brand)] font-semibold animate-scale-in">
                <ActivePopupIcon className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span className="text-xs leading-none whitespace-nowrap">
                  {activeScrubItem.label}
                </span>
              </div>
            </div>
          )}

          {/* Gliding Liquid-Glass Active Lens (continuous during slide + spring-snap on release) */}
          <span
            ref={lensRef}
            aria-hidden="true"
            style={{
              transform: isScrubbing
                ? `translate3d(${liveFloat * 100}%, -3px, 0) scale3d(1.13, 1.15, 1)`
                : visualMainIndex >= 0
                ? `translate3d(${visualMainIndex * 100}%, 0, 0)`
                : 'translate3d(0, 0, 0) scale3d(0.9, 0.9, 1)',
              opacity: isScrubbing || visualMainIndex >= 0 ? 1 : 0,
              transition: isScrubbing
                ? dragMovedRef.current
                  ? 'none'
                  : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease'
                : 'transform 220ms cubic-bezier(0.34, 1.45, 0.64, 1), opacity 150ms ease',
            }}
            className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/4)] ${
              isScrubbing ? 'liquid-glass-lens-held' : 'liquid-glass-lens'
            }`}
          />

          {mainItems.map((item, idx) => {
            const isHighlighted = isScrubbing
              ? scrubSlot === idx
              : currentTab === item.id;
            const isHeldTarget = isScrubbing && scrubSlot === idx;
            const Icon = item.icon;
            const isProfile = item.id === 'profile';

            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  if (skipNextClickRef.current && e.detail !== 0) return;
                  setHubOpen(false);
                  onNavigate(item.id);
                }}
                onMouseEnter={() => prefetchTab(item.id)}
                aria-label={item.label}
                aria-current={currentTab === item.id ? 'page' : undefined}
                title={item.label}
                className={`relative z-10 ${
                  showNavLabels ? 'h-[50px] sm:h-[52px] gap-0.5' : 'h-[44px] sm:h-[46px]'
                } min-w-0 px-1 flex flex-col items-center justify-center rounded-full select-none cursor-pointer transition-[transform,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isHeldTarget
                    ? 'scale-105 -translate-y-0.5 text-[var(--brand)] font-semibold'
                    : isHighlighted
                    ? 'text-[var(--brand)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {isProfile && user?.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.display_name || item.label}
                    referrerPolicy="no-referrer"
                    className={`${
                      showNavLabels ? 'w-[20px] h-[20px]' : 'w-[22px] h-[22px]'
                    } rounded-full object-cover shrink-0 transition-transform duration-150 ${
                      isHighlighted ? 'ring-1.5 ring-[var(--brand)] scale-105' : ''
                    }`}
                  />
                ) : (
                  <Icon
                    strokeWidth={isHighlighted ? 2.25 : 1.85}
                    className={`${showNavLabels ? 'w-[19px] h-[19px]' : 'w-[20px] h-[20px]'} shrink-0`}
                    aria-hidden="true"
                  />
                )}
                {showNavLabels && (
                  <span className="text-[10.5px] leading-none tracking-tight whitespace-nowrap truncate max-w-full">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Detached Right Circular Liquid-Glass Orb + Quick Hub Popover */}
        <div ref={hubRef} className="relative shrink-0">
          {hubOpen && (
            <div
              role="menu"
              aria-label={t.nav.more}
              className="absolute bottom-[calc(100%+10px)] right-0 min-w-[184px] p-1.5 rounded-2xl liquid-glass-bar flex flex-col gap-0.5 animate-sheet-up z-40"
            >
              {hubItems.map((item) => {
                const active = currentTab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHubOpen(false);
                      onNavigate(item.id);
                    }}
                    onTouchStart={() => prefetchTab(item.id)}
                    onMouseEnter={() => prefetchTab(item.id)}
                    className={`touch-press min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-xs sm:text-sm font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[var(--brand)]/12 text-[var(--brand)] font-semibold'
                        : 'text-[var(--ink)] hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onPointerDown={() => setIsHubPressed(true)}
            onPointerUp={() => setIsHubPressed(false)}
            onPointerCancel={() => setIsHubPressed(false)}
            onPointerLeave={() => setIsHubPressed(false)}
            onClick={() => setHubOpen((prev) => !prev)}
            onTouchStart={() => {
              hubItems.forEach((h) => prefetchTab(h.id));
            }}
            onMouseEnter={() => {
              hubItems.forEach((h) => prefetchTab(h.id));
            }}
            aria-label={hubLabel}
            aria-expanded={hubOpen}
            aria-haspopup="menu"
            title={hubLabel}
            className={`relative ${
              showNavLabels
                ? 'w-[58px] h-[58px] sm:w-[60px] sm:h-[60px] gap-0.5'
                : 'w-[52px] h-[52px] sm:w-[54px] sm:h-[54px]'
            } rounded-full liquid-glass-bar flex flex-col items-center justify-center select-none cursor-pointer transition-[transform,color] duration-150 ease-[cubic-bezier(0.34,1.45,0.64,1)] ${
              isHubPressed ? 'scale-105 -translate-y-0.5' : ''
            } ${
              isHubActive
                ? 'text-[var(--brand)] font-semibold'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {isHubActive && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-1 ${
                  isHubPressed ? 'liquid-glass-lens-held' : 'liquid-glass-lens animate-scale-in'
                }`}
              />
            )}
            <HubIcon
              strokeWidth={isHubActive ? 2.25 : 1.85}
              className={`relative z-10 ${showNavLabels ? 'w-[19px] h-[19px]' : 'w-[20px] h-[20px]'} shrink-0`}
              aria-hidden="true"
            />
            {showNavLabels && (
              <span className="relative z-10 text-[10.5px] leading-none tracking-tight whitespace-nowrap truncate max-w-[48px]">
                {hubLabel}
              </span>
            )}
          </button>
        </div>
      </div>
    </nav>
  );
});
