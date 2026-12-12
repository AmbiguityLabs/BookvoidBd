import React, { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  ChevronRight,
  Compass,
  Download,
  EyeOff,
  Globe,
  Hash,
  Layers,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Tag,
  Type,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import { useTheme } from '../../context/ThemeContext';
import { useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { Switch } from '../ui/Switch';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import {
  clearAllClientCaches,
  emitBooksChanged,
  emitCategoriesChanged,
  emitCollectionsChanged,
  emitRequestsChanged,
} from '../../api/cache';
import type {
  CornerStyleMode,
  FontScaleMode,
  PaletteTheme,
  Profile,
  SurfaceStyleMode,
} from '../../types';

export type BrowserSettingsCategory = 'appearance' | 'language' | 'app' | 'account';

interface BrowserSettingsPanelProps {
  user: Profile | null;
  roleLabel?: string;
  isAdminOrMod: boolean;
  unreadCount: number;
  pendingBooksCount: number;
  onOpenNotifications: () => void;
  onOpenEditProfile: () => void;
  onRequestSignOut: () => void;
  onOpenAuthModal: (mode: 'signin' | 'signup') => void;
}

interface SearchableRowSpec {
  id: string;
  category: BrowserSettingsCategory;
  searchText: string;
}

const PALETTE_SWATCHES: Array<{
  id: PaletteTheme;
  en: string;
  bn: string;
  swatch: string;
}> = [
  { id: 'teal', en: 'Teal', bn: 'টিয়াল', swatch: '#0F5E54' },
  { id: 'cobalt', en: 'Cobalt', bn: 'কোবাল্ট', swatch: '#0369A1' },
  { id: 'indigo', en: 'Indigo', bn: 'ইন্ডিগো', swatch: '#364FC7' },
  { id: 'plum', en: 'Plum', bn: 'প্লাম', swatch: '#6D28D9' },
  { id: 'crimson', en: 'Crimson', bn: 'ক্রিমসন', swatch: '#9F1239' },
  { id: 'amber', en: 'Amber', bn: 'অ্যাম্বার', swatch: '#B45309' },
];

export const BrowserSettingsPanel: React.FC<BrowserSettingsPanelProps> = ({
  user,
  roleLabel,
  isAdminOrMod,
  unreadCount,
  pendingBooksCount,
  onOpenNotifications,
  onOpenEditProfile,
  onRequestSignOut,
  onOpenAuthModal,
}) => {
  const { t, lang, setLang, formatNumber } = useI18n();
  const {
    themeMode,
    setThemeMode,
    bengaliDigits,
    toggleBengaliDigits,
    palette,
    setPalette,
    showNavLabels,
    setShowNavLabels,
    autoHideNav,
    setAutoHideNav,
    fontScale,
    setFontScale,
    cornerStyle,
    setCornerStyle,
    surfaceStyle,
    setSurfaceStyle,
    reduceMotion,
    setReduceMotion,
    resetAppearance,
  } = useTheme();

  const { isArmed, trigger: triggerDouble, onDoubleClick: onDoubleTrigger } =
    useDoubleClickConfirm();

  const [activeCategory, setActiveCategory] = useState<BrowserSettingsCategory>('appearance');
  const [searchQuery, setSearchQuery] = useState('');
  const [resetSuccess, setResetSuccess] = useState(false);
  const [cacheRefreshed, setCacheRefreshed] = useState(false);

  const st = t.settings;

  const categories: Array<{
    id: BrowserSettingsCategory;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'appearance', label: st.catAppearance, icon: Palette },
    { id: 'language', label: st.catLanguage, icon: Globe },
    { id: 'app', label: st.catApp, icon: Download },
    { id: 'account', label: st.catAccount, icon: UserIcon },
  ];

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const searchableRows = useMemo<SearchableRowSpec[]>(
    () => [
      {
        id: 'theme',
        category: 'appearance',
        searchText: `${t.profile.themeMode} ${st.themeDesc} ${t.profile.systemTheme} ${t.profile.lightTheme} ${t.profile.darkTheme} appearance dark light`,
      },
      {
        id: 'accent',
        category: 'appearance',
        searchText: `${st.accentLabel} ${st.accentDesc} palette color teal cobalt indigo plum crimson amber`,
      },
      {
        id: 'navLabels',
        category: 'appearance',
        searchText: `${st.showNavLabels} ${st.showNavLabelsDesc} show labels bottom bar dock navigation`,
      },
      {
        id: 'autoHideNav',
        category: 'appearance',
        searchText: `${st.autoHideNav} ${st.autoHideNavDesc} scroll hide top bottom dock`,
      },
      {
        id: 'surfaceStyle',
        category: 'appearance',
        searchText: `${st.surfaceStyle} ${st.surfaceStyleDesc} ${st.surfaceGlass} ${st.surfaceSolid} blur liquid glass`,
      },
      {
        id: 'fontScale',
        category: 'appearance',
        searchText: `${st.fontScale} ${st.fontScaleDesc} ${st.scaleCompact} ${st.scaleDefault} ${st.scaleLarge} size density zoom`,
      },
      {
        id: 'cornerStyle',
        category: 'appearance',
        searchText: `${st.cornerStyle} ${st.cornerStyleDesc} ${st.cornerSharp} ${st.cornerBalanced} ${st.cornerRounded} radius`,
      },
      {
        id: 'reduceMotion',
        category: 'appearance',
        searchText: `${st.reduceMotion} ${st.reduceMotionDesc} animation transition speed`,
      },
      {
        id: 'resetAppearance',
        category: 'appearance',
        searchText: `${st.resetAppearance} ${st.resetAppearanceDesc} default restore`,
      },
      {
        id: 'language',
        category: 'language',
        searchText: `${t.profile.language} ${st.languageDesc} english bangla বাংলা`,
      },
      {
        id: 'bengaliDigits',
        category: 'language',
        searchText: `${t.profile.bengaliDigits} ${t.profile.bengaliDigitsDesc} numerals digits সংখ্যা`,
      },
      {
        id: 'pwaInstall',
        category: 'app',
        searchText: 'install app pwa offline home screen অ্যাপ ইনস্টল',
      },
      {
        id: 'clearCache',
        category: 'app',
        searchText: `${st.clearCacheLabel} ${st.clearCacheDesc} ${st.clearCacheBtn} cache refresh reload`,
      },
      {
        id: 'accountRow',
        category: 'account',
        searchText: `${st.accountIdentity} ${st.guestAccountTitle} ${t.profile.customizeChannel} ${t.profile.logout} ${t.profile.login} notifications moderation`,
      },
    ],
    [t, st]
  );

  const visibleRowIds = useMemo(() => {
    if (!isSearching) return null;
    const set = new Set<string>();
    for (const r of searchableRows) {
      if (r.searchText.toLowerCase().includes(normalizedQuery)) {
        set.add(r.id);
      }
    }
    return set;
  }, [isSearching, normalizedQuery, searchableRows]);

  const showRow = (id: string) => (visibleRowIds ? visibleRowIds.has(id) : true);
  const showSection = (cat: BrowserSettingsCategory) => {
    if (!isSearching) return activeCategory === cat;
    return searchableRows.some((r) => r.category === cat && visibleRowIds?.has(r.id));
  };

  const handleResetAppearance = () => {
    resetAppearance();
    setResetSuccess(true);
    window.setTimeout(() => setResetSuccess(false), 1800);
  };

  const handleClearCache = () => {
    clearAllClientCaches();
    emitBooksChanged();
    emitCollectionsChanged();
    emitRequestsChanged();
    emitCategoriesChanged();
    setCacheRefreshed(true);
    window.setTimeout(() => setCacheRefreshed(false), 1800);
  };

  const anySearchMatch = !isSearching || (visibleRowIds ? visibleRowIds.size > 0 : true);

  return (
    <div className="w-full min-w-0 flex flex-col gap-5 animate-fade-in">
      {/* Browser Settings Header Strip: Title + Live Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <SlidersHorizontal className="w-5 h-5 text-[var(--brand)] shrink-0" aria-hidden="true" />
          <h2 className="text-lg sm:text-xl font-bold font-display text-[var(--ink)] tracking-tight truncate">
            {st.title}
          </h2>
        </div>

        <div className="relative w-full sm:w-72 md:w-80 shrink-0">
          <Search
            className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={st.searchPlaceholder}
            aria-label={st.searchPlaceholder}
            className="w-full h-10 pl-10 pr-9 rounded-full bg-[var(--surface)] border border-[var(--line)] text-sm text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand)] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={st.clearSearch}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Responsive Two-Column Browser Settings Shell */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start min-w-0">
        {/* Left Navigation Rail (Desktop) / Horizontal Scroll Tabs (Mobile) */}
        <aside
          aria-label={st.title}
          className="lg:col-span-3 lg:sticky lg:top-20 min-w-0"
        >
          <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
            {categories.map((cat) => {
              const Icon = cat.icon;
              const isActive = !isSearching && activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory(cat.id);
                  }}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left ${
                    isActive
                      ? 'bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                      : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]/75'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Browser Settings Content Column */}
        <div className="lg:col-span-9 min-w-0 flex flex-col gap-6">
          {!anySearchMatch && (
            <div className="vector-panel p-8 text-center flex flex-col items-center gap-3">
              <Search className="w-6 h-6 text-[var(--muted)]" aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--muted)]">{st.noSearchMatches}</p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="min-h-[40px] px-4 rounded-full text-xs font-semibold text-[var(--brand)] bg-[var(--brand-50)] hover:opacity-90 cursor-pointer"
              >
                {st.clearSearch}
              </button>
            </div>
          )}

          {/* =============================================================== */}
          {/* SECTION 1: APPEARANCE (Theme, Colors, Show Labels, Layout)      */}
          {/* =============================================================== */}
          {showSection('appearance') && (
            <section aria-label={st.catAppearance} className="flex flex-col gap-4">
              {/* Group 1A: Theme & Color */}
              {(showRow('theme') || showRow('accent')) && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[var(--muted)] px-1">
                    {st.groupThemeColor}
                  </h3>
                  <div className="vector-panel overflow-hidden divide-y divide-[var(--line-subtle)]">
                    {showRow('theme') && (
                      <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <Sun className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {t.profile.themeMode}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{st.themeDesc}</span>
                          </div>
                        </div>

                        <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
                          {(
                            [
                              { id: 'system', label: t.profile.systemTheme, icon: Monitor },
                              { id: 'light', label: t.profile.lightTheme, icon: Sun },
                              { id: 'dark', label: t.profile.darkTheme, icon: Moon },
                            ] as const
                          ).map((opt) => {
                            const Icon = opt.icon;
                            const active = themeMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setThemeMode(opt.id)}
                                className={`min-h-[34px] px-3 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {showRow('accent') && (
                      <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                        <div className="flex items-start gap-3 min-w-0">
                          <Palette className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {st.accentLabel}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{st.accentDesc}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {PALETTE_SWATCHES.map((p) => {
                            const active = palette === p.id;
                            const label = lang === 'bn' ? p.bn : p.en;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setPalette(p.id)}
                                title={label}
                                aria-label={label}
                                aria-pressed={active}
                                className={`min-h-[38px] px-2.5 rounded-full inline-flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'border-[var(--brand)] bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                                    : 'border-[var(--line)] bg-[var(--surface-subtle)]/65 text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                <span
                                  className="w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: p.swatch }}
                                >
                                  {active && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                                </span>
                                <span>{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Group 1B: Navigation & Layout (Includes Show Navigation Labels!) */}
              {(showRow('navLabels') ||
                showRow('autoHideNav') ||
                showRow('surfaceStyle') ||
                showRow('fontScale') ||
                showRow('cornerStyle') ||
                showRow('reduceMotion') ||
                showRow('resetAppearance')) && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[var(--muted)] px-1">
                    {st.groupLayoutNav}
                  </h3>
                  <div className="vector-panel overflow-hidden divide-y divide-[var(--line-subtle)]">
                    {/* Show Navigation Labels Option in Appearance */}
                    {showRow('navLabels') && (
                      <div className="px-4 sm:px-5 py-1.5">
                        <div className="flex items-center gap-3">
                          <Tag className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                          <div className="flex-1 min-w-0">
                            <Switch
                              label={st.showNavLabels}
                              description={st.showNavLabelsDesc}
                              checked={showNavLabels}
                              onChange={setShowNavLabels}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {showRow('autoHideNav') && (
                      <div className="px-4 sm:px-5 py-1.5">
                        <div className="flex items-center gap-3">
                          <Compass className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                          <div className="flex-1 min-w-0">
                            <Switch
                              label={st.autoHideNav}
                              description={st.autoHideNavDesc}
                              checked={autoHideNav}
                              onChange={setAutoHideNav}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {showRow('surfaceStyle') && (
                      <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <Layers className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {st.surfaceStyle}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{st.surfaceStyleDesc}</span>
                          </div>
                        </div>

                        <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
                          {(
                            [
                              { id: 'glass', label: st.surfaceGlass },
                              { id: 'solid', label: st.surfaceSolid },
                            ] as Array<{ id: SurfaceStyleMode; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSurfaceStyle(opt.id)}
                              className={`min-h-[34px] px-3 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                surfaceStyle === opt.id
                                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {showRow('fontScale') && (
                      <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <Type className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {st.fontScale}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{st.fontScaleDesc}</span>
                          </div>
                        </div>

                        <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
                          {(
                            [
                              { id: 'compact', label: st.scaleCompact },
                              { id: 'default', label: st.scaleDefault },
                              { id: 'comfortable', label: st.scaleLarge },
                            ] as Array<{ id: FontScaleMode; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setFontScale(opt.id)}
                              className={`min-h-[34px] px-3 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                fontScale === opt.id
                                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {showRow('cornerStyle') && (
                      <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <Square className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {st.cornerStyle}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{st.cornerStyleDesc}</span>
                          </div>
                        </div>

                        <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
                          {(
                            [
                              { id: 'sharp', label: st.cornerSharp },
                              { id: 'balanced', label: st.cornerBalanced },
                              { id: 'rounded', label: st.cornerRounded },
                            ] as Array<{ id: CornerStyleMode; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setCornerStyle(opt.id)}
                              className={`min-h-[34px] px-3 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                cornerStyle === opt.id
                                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {showRow('reduceMotion') && (
                      <div className="px-4 sm:px-5 py-1.5">
                        <div className="flex items-center gap-3">
                          <EyeOff className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                          <div className="flex-1 min-w-0">
                            <Switch
                              label={st.reduceMotion}
                              description={st.reduceMotionDesc}
                              checked={reduceMotion}
                              onChange={setReduceMotion}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {showRow('resetAppearance') && (
                      <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <Sparkles className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {st.resetAppearance}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{st.resetAppearanceDesc}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleResetAppearance}
                          className="min-h-[38px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/75 hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                        >
                          {resetSuccess ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[var(--ok)]" aria-hidden="true" />
                              <span className="text-[var(--ok)]">{st.resetDone}</span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{st.resetBtn}</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* =============================================================== */}
          {/* SECTION 2: LANGUAGE & REGION                                    */}
          {/* =============================================================== */}
          {showSection('language') && (
            <section aria-label={st.catLanguage} className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[var(--muted)] px-1">
                {st.catLanguage}
              </h3>
              <div className="vector-panel overflow-hidden divide-y divide-[var(--line-subtle)]">
                {showRow('language') && (
                  <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <Globe className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium text-[var(--ink)]">
                          {t.profile.language}
                        </span>
                        <span className="text-xs text-[var(--muted)]">{st.languageDesc}</span>
                      </div>
                    </div>

                    <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
                      <button
                        type="button"
                        onClick={() => setLang('bn')}
                        className={`min-h-[34px] px-3 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          lang === 'bn'
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        বাংলা
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang('en')}
                        className={`min-h-[34px] px-3 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          lang === 'en'
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        English
                      </button>
                    </div>
                  </div>
                )}

                {showRow('bengaliDigits') && (
                  <div className="px-4 sm:px-5 py-1.5">
                    <div className="flex items-center gap-3">
                      <Hash className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                      <div className="flex-1 min-w-0">
                        <Switch
                          label={t.profile.bengaliDigits}
                          description={t.profile.bengaliDigitsDesc}
                          checked={bengaliDigits}
                          onChange={() => toggleBengaliDigits()}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* =============================================================== */}
          {/* SECTION 3: APP & OFFLINE STORAGE                                */}
          {/* =============================================================== */}
          {showSection('app') && (
            <section aria-label={st.catApp} className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[var(--muted)] px-1">
                {st.catApp}
              </h3>
              <div className="vector-panel overflow-hidden divide-y divide-[var(--line-subtle)]">
                {showRow('pwaInstall') && (
                  <div className="px-4 sm:px-5 py-1">
                    <PWAInstallButton variant="card" />
                  </div>
                )}

                {showRow('clearCache') && (
                  <div className="px-4 sm:px-5 py-3.5 min-h-[60px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <RefreshCw className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium text-[var(--ink)]">
                          {st.clearCacheLabel}
                        </span>
                        <span className="text-xs text-[var(--muted)]">{st.clearCacheDesc}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleClearCache}
                      className="min-h-[38px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/75 hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      {cacheRefreshed ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[var(--ok)]" aria-hidden="true" />
                          <span className="text-[var(--ok)]">{st.cacheCleared}</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{st.clearCacheBtn}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* =============================================================== */}
          {/* SECTION 4: ACCOUNT & CHANNEL                                    */}
          {/* =============================================================== */}
          {showSection('account') && (
            <section aria-label={st.catAccount} className="flex flex-col gap-3">
              <h3 className="text-xs font-semibold text-[var(--muted)] px-1">
                {st.catAccount}
              </h3>

              {user ? (
                <div className="vector-panel overflow-hidden divide-y divide-[var(--line-subtle)]">
                  <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserIcon className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium text-[var(--ink)] truncate">
                          {user.display_name || user.username}
                        </span>
                        <span className="text-xs text-[var(--muted)] truncate font-mono">
                          {user.email || `@${user.username}`}
                        </span>
                      </div>
                    </div>
                    {roleLabel && (
                      <span className="text-xs font-semibold text-[var(--brand)] whitespace-nowrap shrink-0">
                        {roleLabel}
                      </span>
                    )}
                  </div>

                  {isAdminOrMod && (
                    <a
                      href="#/admin"
                      className="px-4 sm:px-5 py-3.5 min-h-[54px] flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/65 transition-colors"
                    >
                      <span className="flex items-center gap-3 text-sm font-medium text-[var(--ink)]">
                        <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                        <span>{lang === 'bn' ? 'মডারেশন প্যানেল' : 'Moderation Console'}</span>
                      </span>
                      <span className="flex items-center gap-2 tabular-nums text-xs text-[var(--muted)]">
                        <span>
                          {formatNumber(pendingBooksCount)} {lang === 'bn' ? 'অপেক্ষমাণ' : 'pending'}
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                      </span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={onOpenNotifications}
                    className="w-full px-4 sm:px-5 py-3.5 min-h-[54px] flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/65 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3 text-sm font-medium text-[var(--ink)]">
                      <Bell className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                      <span>{lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}</span>
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      {unreadCount > 0 && (
                        <span className="text-xs font-bold text-[var(--brand)]">
                          {formatNumber(unreadCount)} {lang === 'bn' ? 'নতুন' : 'unread'}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenEditProfile}
                    className="w-full px-4 sm:px-5 py-3.5 min-h-[54px] flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/65 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3 text-sm font-medium text-[var(--ink)]">
                      <SlidersHorizontal className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                      <span>{t.profile.customizeChannel}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
                  </button>

                  {(() => {
                    const signOutArmed = isArmed('profile-sign-out');
                    return (
                      <button
                        type="button"
                        onClick={() => triggerDouble('profile-sign-out', onRequestSignOut)}
                        onDoubleClick={() => onDoubleTrigger('profile-sign-out', onRequestSignOut)}
                        title={
                          lang === 'bn'
                            ? 'সাইন আউট করতে ডাবল ক্লিক করুন'
                            : 'Double-click to sign out'
                        }
                        className={`w-full px-4 sm:px-5 py-3.5 min-h-[54px] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          signOutArmed
                            ? 'bg-[var(--danger)] text-white'
                            : 'hover:bg-[var(--danger-bg)]/65 text-[var(--danger)]'
                        }`}
                      >
                        <span className="flex items-center gap-3 text-sm font-semibold">
                          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            {signOutArmed
                              ? lang === 'bn'
                                ? 'নিশ্চিত করতে আবার ক্লিক করুন'
                                : 'Click again to sign out'
                              : t.profile.logout}
                          </span>
                        </span>
                      </button>
                    );
                  })()}
                </div>
              ) : (
                <div className="vector-panel overflow-hidden divide-y divide-[var(--line-subtle)]">
                  <div className="px-4 sm:px-5 py-3.5 flex items-start gap-3">
                    <UserIcon className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="flex flex-col">
                      <span className="text-sm font-medium text-[var(--ink)]">
                        {st.guestAccountTitle}
                      </span>
                      <span className="text-xs text-[var(--muted)]">{st.guestAccountDesc}</span>
                    </div>
                  </div>
                  <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenAuthModal('signin')}
                      className="min-h-[40px] px-4 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.profile.login}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAuthModal('signup')}
                      className="min-h-[40px] px-4 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/75 hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{st.createAccountBtn}</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
