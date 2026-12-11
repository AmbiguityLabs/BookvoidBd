import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  MoreVertical,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface CreatorStatItem {
  label: string;
  value: string;
  icon: LucideIcon;
  onClick?: () => void;
}

export interface CreatorBadgeItem {
  id: string;
  title: string;
  description: string;
  tone: 'indigo' | 'amber' | 'emerald' | 'crimson' | 'teal' | 'slate';
  unlocked: boolean;
  icon?: LucideIcon;
}

export interface CreatorTopTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}

export interface CreatorMenuOption {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  danger?: boolean;
}

export interface CreatorHeroCardProps {
  /** Optional top horizontal scrollable tab bar rendered right above the hero card */
  tabs?: CreatorTopTabItem[];
  activeTabId?: string;
  onSelectTab?: (id: string) => void;

  /** Visual media */
  bannerUrl?: string | null;
  backdropCoverUrls?: Array<string | null | undefined>;
  avatarUrl?: string | null;
  avatarFallbackLetter: string;
  onEditAvatar?: () => void;
  editAvatarTitle?: string;

  /** Top-right floating hero actions */
  onShare?: () => void;
  shareLabel?: string;
  menuOptions?: CreatorMenuOption[];
  menuLabel?: string;

  /** Rank / Role Crest overlapping bottom of hero */
  rankBadgeText?: string;
  rankBadgeIcon?: LucideIcon;

  /** Identity */
  displayName: string;
  subtitle?: string | null;
  handleText?: string | null;
  bio?: string | null;
  verified?: boolean;
  verifiedTitle?: string;
  quickLinks?: React.ReactNode;

  /** Primary full-width CTA + side icon button */
  primaryAction: {
    label: string;
    icon?: LucideIcon;
    onClick: () => void;
    active?: boolean;
  };
  sideAction?: {
    icon: LucideIcon;
    label: string;
    onClick: () => void;
    badgeCount?: number;
    active?: boolean;
  };

  /** 2-column secondary tinted buttons */
  secondaryLeftAction?: {
    label: string;
    icon?: LucideIcon;
    onClick?: () => void;
    href?: string;
  };
  secondaryRightAction?: {
    label: string;
    icon?: LucideIcon;
    onClick?: () => void;
    href?: string;
  };

  /** 4-column centered metrics strip */
  stats: CreatorStatItem[];

  /** Hexagonal Badges shelf */
  badges?: CreatorBadgeItem[];
  badgesTitle?: string;
  showAllLabel?: (count: number) => string;
  hideBadgesLabel?: string;

  /** Optional slot for admin/extra inline alert inside the card */
  footerSlot?: React.ReactNode;

  /** Collapses the full hero showcase into a compact 1-row bar on secondary tabs */
  compact?: boolean;
}

const BADGE_PALETTES: Record<
  CreatorBadgeItem['tone'],
  { outer: string; inner: string; stroke: string; text: string }
> = {
  indigo: {
    outer: 'from-indigo-500 via-blue-600 to-indigo-800',
    inner: 'bg-indigo-950/75',
    stroke: '#818CF8',
    text: 'text-indigo-200',
  },
  amber: {
    outer: 'from-amber-400 via-amber-600 to-yellow-800',
    inner: 'bg-amber-950/75',
    stroke: '#FCD34D',
    text: 'text-amber-200',
  },
  emerald: {
    outer: 'from-emerald-400 via-emerald-600 to-teal-800',
    inner: 'bg-emerald-950/75',
    stroke: '#6EE7B7',
    text: 'text-emerald-200',
  },
  crimson: {
    outer: 'from-rose-400 via-rose-600 to-red-900',
    inner: 'bg-rose-950/75',
    stroke: '#FDA4AF',
    text: 'text-rose-200',
  },
  teal: {
    outer: 'from-teal-400 via-teal-600 to-emerald-900',
    inner: 'bg-teal-950/75',
    stroke: '#5EEAD4',
    text: 'text-teal-200',
  },
  slate: {
    outer: 'from-zinc-400 via-zinc-600 to-zinc-800',
    inner: 'bg-zinc-900/80',
    stroke: '#A1A1AA',
    text: 'text-zinc-300',
  },
};

export const HexBadgeMedallion: React.FC<{
  badge: CreatorBadgeItem;
  size?: 'sm' | 'md';
  onClick?: () => void;
}> = ({ badge, size = 'md', onClick }) => {
  const pal = BADGE_PALETTES[badge.unlocked ? badge.tone : 'slate'];
  const Icon = badge.icon || Award;
  const dim = size === 'sm' ? 'w-9 h-10' : 'w-11 h-12';
  const iconDim = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  const inner = (
    <>
      <svg
        viewBox="0 0 44 48"
        className="w-full h-full drop-shadow-sm"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`hex-${badge.id}-${size}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={pal.stroke} stopOpacity="0.95" />
            <stop offset="100%" stopColor={pal.stroke} stopOpacity="0.35" />
          </linearGradient>
        </defs>
        <polygon
          points="22,2 41,13 41,35 22,46 3,35 3,13"
          fill="currentColor"
          className="text-[var(--surface-elevated)] dark:text-[#181B20]"
          stroke={`url(#hex-${badge.id}-${size})`}
          strokeWidth="2.5"
        />
        <polygon
          points="22,6 37,15 37,33 22,42 7,33 7,15"
          fill="none"
          stroke={pal.stroke}
          strokeOpacity="0.35"
          strokeWidth="1"
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
        style={{ color: pal.stroke }}
      >
        <Icon className={iconDim} />
      </span>
    </>
  );

  if (!onClick) {
    return (
      <span
        title={`${badge.title} — ${badge.description}`}
        className={`relative shrink-0 inline-flex items-center justify-center ${dim} ${
          badge.unlocked ? 'opacity-100' : 'opacity-40 grayscale'
        }`}
      >
        {inner}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${badge.title} — ${badge.description}`}
      aria-label={`${badge.title}: ${badge.description}`}
      className={`group relative shrink-0 flex items-center justify-center transition-transform duration-150 hover:-translate-y-0.5 active:scale-95 cursor-pointer ${dim} ${
        badge.unlocked ? 'opacity-100' : 'opacity-40 grayscale'
      }`}
    >
      {inner}
    </button>
  );
};

export const CreatorHeroCard: React.FC<CreatorHeroCardProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  bannerUrl,
  backdropCoverUrls,
  avatarUrl,
  avatarFallbackLetter,
  onEditAvatar,
  editAvatarTitle,
  onShare,
  shareLabel = 'Share',
  menuOptions,
  menuLabel = 'Options',
  rankBadgeText,
  rankBadgeIcon: RankIcon = Award,
  displayName,
  subtitle,
  handleText,
  bio,
  verified,
  verifiedTitle,
  quickLinks,
  primaryAction,
  sideAction,
  secondaryLeftAction,
  secondaryRightAction,
  stats,
  badges = [],
  badgesTitle = 'Badges',
  showAllLabel,
  hideBadgesLabel = 'Show less',
  footerSlot,
  compact = false,
}) => {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [badgesExpanded, setBadgesExpanded] = useState(false);
  const [selectedBadge, setSelectedBadge] = useState<CreatorBadgeItem | null>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    setBannerFailed(false);
  }, [bannerUrl]);

  const validCovers = (backdropCoverUrls || []).filter((u): u is string => Boolean(u));
  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const PrimaryIcon = primaryAction.icon;
  const SideIcon = sideAction?.icon;
  const LeftIcon = secondaryLeftAction?.icon;
  const RightIcon = secondaryRightAction?.icon;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* Top Horizontal Scrollable Tab Strip (Matches Reference Screenshot) */}
      {tabs && tabs.length > 0 && onSelectTab && (
        <nav
          aria-label="Profile sections"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 min-w-0"
        >
          {tabs.map((tab) => {
            const active = activeTabId === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 py-1 rounded-lg text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold border border-[var(--line)] shadow-2xs'
                    : 'bg-[var(--surface-subtle)]/75 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] border border-transparent font-medium'
                }`}
              >
                <TabIcon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--brand)]' : ''}`} />
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Compact Single-Row Bar when switched away from Overview */}
      {compact ? (
        <section className="rounded-xl bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-0 animate-fade-in">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full overflow-hidden ring-2 ring-[var(--line)] bg-[var(--surface-subtle)] shrink-0">
              {avatarUrl && !avatarFailed ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] via-[#13544B] to-[#052320] text-[#B2DDD6] font-display font-bold text-sm flex items-center justify-center">
                  {avatarFallbackLetter}
                </div>
              )}
            </div>

            <div className="min-w-0 flex flex-col">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm sm:text-base font-display font-bold text-[var(--ink)] truncate">
                  {displayName}
                </span>
                {verified && (
                  <span title={verifiedTitle} className="text-[var(--brand)] shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
              {(handleText || rankBadgeText) && (
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] truncate">
                  {handleText && <span className="font-mono truncate">{handleText}</span>}
                  {handleText && rankBadgeText && <span aria-hidden="true">·</span>}
                  {rankBadgeText && <span className="truncate">{rankBadgeText}</span>}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={primaryAction.onClick}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                primaryAction.active
                  ? 'bg-[var(--surface-subtle)] text-[var(--ink)] border border-[var(--line)]'
                  : 'bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-95'
              }`}
            >
              {PrimaryIcon && <PrimaryIcon className="w-3.5 h-3.5 shrink-0" />}
              <span className="hidden sm:inline">{primaryAction.label}</span>
            </button>

            {onShare && (
              <button
                type="button"
                onClick={onShare}
                aria-label={shareLabel}
                title={shareLabel}
                className="w-9 h-9 rounded-lg bg-[var(--surface-subtle)]/80 border border-[var(--line)] text-[var(--ink)] hover:text-[var(--brand)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </section>
      ) : (
      /* Main Showcase Card */
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-card min-w-0 animate-fade-in">
        {/* Full-Width Unobstructed Banner */}
        <div className="relative w-full h-36 sm:h-48 select-none">
          <div className="absolute inset-0 rounded-t-2xl overflow-hidden bg-gradient-to-br from-[#0F5E54] via-[#134E46] to-[#082420] dark:from-[#0A1F1D] dark:via-[#122D2A] dark:to-[#071110]">
            {bannerUrl && !bannerFailed ? (
              <img
                src={bannerUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : validCovers.length > 0 ? (
              <div aria-hidden="true" className="w-full h-full grid grid-cols-3 sm:grid-cols-4 gap-1 opacity-40 scale-105 blur-[1px] pointer-events-none">
                {validCovers.slice(0, 4).map((cUrl, idx) => (
                  <img
                    key={idx}
                    src={cUrl}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ))}
              </div>
            ) : (
              <div
                aria-hidden="true"
                className="w-full h-full opacity-25 pointer-events-none"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 22% 28%, rgba(255,255,255,0.38) 1px, transparent 1px), radial-gradient(circle at 78% 66%, rgba(255,255,255,0.28) 1px, transparent 1px)',
                  backgroundSize: '34px 34px',
                }}
              />
            )}

            {/* Subtle edge definition at bottom of banner without obscuring artwork */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/20 to-transparent pointer-events-none"
            />
          </div>

          {/* Top-Right Floating Circular Action Buttons */}
          <div className="absolute top-3 right-3 z-40 flex items-center gap-2">
            {onShare && (
              <button
                type="button"
                onClick={onShare}
                aria-label={shareLabel}
                title={shareLabel}
                className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
              </button>
            )}

            {menuOptions && menuOptions.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label={menuLabel}
                  aria-expanded={menuOpen}
                  className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-elevated py-1.5 z-50">
                      {menuOptions.map((opt, idx) => {
                        const OptIcon = opt.icon;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              opt.onClick();
                            }}
                            className={`w-full px-3.5 py-2.5 text-left text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                              opt.danger
                                ? 'text-[var(--danger)] hover:bg-[var(--danger-bg)]/70'
                                : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                            }`}
                          >
                            {OptIcon && <OptIcon className="w-3.5 h-3.5 shrink-0" />}
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Lower-Left Profile Photo Overlapping Banner + Identity & Bio */}
        <div className="px-4 sm:px-7 pb-5 flex flex-col gap-3.5">
          <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
            {/* Lower-Left Profile Photo overlapping banner bottom edge */}
            <div className="relative -mt-10 sm:-mt-12 z-20 shrink-0">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden ring-4 ring-[var(--surface)] shadow-elevated bg-[var(--surface-subtle)]">
                {avatarUrl && !avatarFailed ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] via-[#13544B] to-[#052320] text-[#B2DDD6] font-display font-bold text-2xl sm:text-3xl flex items-center justify-center">
                    {avatarFallbackLetter}
                  </div>
                )}
              </div>

              {onEditAvatar && (
                <button
                  type="button"
                  onClick={onEditAvatar}
                  title={editAvatarTitle}
                  aria-label={editAvatarTitle}
                  className="absolute -bottom-0.5 -right-0.5 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:text-[var(--brand)] shadow-md flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Identity right beside the lower-left profile photo */}
            <div className="flex-1 min-w-0 pt-2 sm:pt-2.5 flex flex-col gap-0.5 text-left">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-lg sm:text-2xl font-display font-bold text-[var(--ink)] tracking-tight truncate">
                  {displayName}
                </h1>
                {verified && (
                  <span title={verifiedTitle} className="text-[var(--brand)] shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </span>
                )}
                {rankBadgeText && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--brand)]/10 border border-[var(--brand)]/25 text-[10px] font-bold tracking-wider uppercase text-[var(--brand)] shrink-0">
                    <RankIcon className="w-2.5 h-2.5 shrink-0" />
                    <span>{rankBadgeText}</span>
                  </span>
                )}
              </div>

              {(subtitle || handleText) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)] tabular-nums">
                  {handleText && <span className="font-mono font-medium">{handleText}</span>}
                  {handleText && subtitle && <span aria-hidden="true">·</span>}
                  {subtitle && <span>{subtitle}</span>}
                </div>
              )}
            </div>
          </div>

          {(bio || quickLinks) && (
            <div className="flex flex-col gap-2 text-left">
              {bio && (
                <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                  {bio}
                </p>
              )}
              {quickLinks && (
                <div className="flex items-center gap-3">
                  {quickLinks}
                </div>
              )}
            </div>
          )}

          {/* Primary + Secondary Action Buttons */}
          <div className="w-full flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={primaryAction.onClick}
                className={`flex-1 min-h-[44px] px-4 rounded-xl font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  primaryAction.active
                    ? 'bg-[var(--surface-subtle)] text-[var(--ink)] border border-[var(--line)] hover:bg-[var(--line-subtle)]'
                    : 'bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-95 shadow-2xs'
                }`}
              >
                {PrimaryIcon && <PrimaryIcon className="w-4 h-4 shrink-0" />}
                <span>{primaryAction.label}</span>
              </button>

              {sideAction && SideIcon && (
                <button
                  type="button"
                  onClick={sideAction.onClick}
                  aria-label={sideAction.label}
                  title={sideAction.label}
                  className={`relative w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    sideAction.active
                      ? 'bg-[var(--brand-50)] border-[var(--brand)]/40 text-[var(--brand)]'
                      : 'bg-[var(--surface-subtle)]/80 border-[var(--line)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <SideIcon className="w-4 h-4" />
                  {sideAction.badgeCount !== undefined && sideAction.badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-md bg-[var(--vote)] text-white text-[10px] font-bold tabular-nums flex items-center justify-center ring-2 ring-[var(--surface)]">
                      {sideAction.badgeCount > 99 ? '99+' : sideAction.badgeCount}
                    </span>
                  )}
                </button>
              )}
            </div>

            {(secondaryLeftAction || secondaryRightAction) && (
              <div className="grid grid-cols-2 gap-2.5">
                {secondaryLeftAction && (
                  secondaryLeftAction.href ? (
                    <a
                      href={secondaryLeftAction.href}
                      className="min-h-[44px] px-3 rounded-xl bg-amber-500/12 hover:bg-amber-500/18 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {LeftIcon && <LeftIcon className="w-4 h-4 shrink-0" />}
                      <span className="truncate">{secondaryLeftAction.label}</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={secondaryLeftAction.onClick}
                      className="min-h-[44px] px-3 rounded-xl bg-amber-500/12 hover:bg-amber-500/18 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {LeftIcon && <LeftIcon className="w-4 h-4 shrink-0" />}
                      <span className="truncate">{secondaryLeftAction.label}</span>
                    </button>
                  )
                )}

                {secondaryRightAction && (
                  secondaryRightAction.href ? (
                    <a
                      href={secondaryRightAction.href}
                      className="min-h-[44px] px-3 rounded-xl bg-[var(--brand)]/12 hover:bg-[var(--brand)]/18 border border-[var(--brand)]/25 text-[var(--brand)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {RightIcon && <RightIcon className="w-4 h-4 shrink-0" />}
                      <span className="truncate">{secondaryRightAction.label}</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={secondaryRightAction.onClick}
                      className="min-h-[44px] px-3 rounded-xl bg-[var(--brand)]/12 hover:bg-[var(--brand)]/18 border border-[var(--brand)]/25 text-[var(--brand)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {RightIcon && <RightIcon className="w-4 h-4 shrink-0" />}
                      <span className="truncate">{secondaryRightAction.label}</span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {/* 4-Column Centered Stats Strip (Single Horizontal Row even on Mobile) */}
          {stats.length > 0 && (
            <div className="w-full mt-1 py-3 border-y border-[var(--line-subtle)] grid grid-cols-4 gap-1 sm:gap-4 tabular-nums">
              {stats.map((st, i) => {
                const StatIcon = st.icon;
                const inner = (
                  <>
                    <span className="inline-flex items-center justify-center gap-1 text-xs sm:text-base font-bold text-[var(--ink)]">
                      <StatIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[var(--muted)] shrink-0" />
                      <span>{st.value}</span>
                    </span>
                    <span className="text-[9px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] truncate max-w-full">
                      {st.label}
                    </span>
                  </>
                );
                return st.onClick ? (
                  <button
                    key={i}
                    type="button"
                    onClick={st.onClick}
                    className="flex flex-col items-center gap-0.5 hover:opacity-80 transition-opacity cursor-pointer min-w-0"
                  >
                    {inner}
                  </button>
                ) : (
                  <div key={i} className="flex flex-col items-center gap-0.5 min-w-0">
                    {inner}
                  </div>
                );
              })}
            </div>
          )}

          {/* Hexagonal Badges Strip */}
          {badges.length > 0 && (
            <div className="w-full flex flex-col gap-3 text-left">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs sm:text-sm font-semibold text-[var(--muted)]">
                  {badgesTitle}
                </h2>
                <button
                  type="button"
                  onClick={() => setBadgesExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--brand)]/40 transition-colors cursor-pointer tabular-nums"
                >
                  <span>
                    {badgesExpanded
                      ? hideBadgesLabel
                      : showAllLabel
                        ? showAllLabel(unlockedCount || badges.length)
                        : `Show all (${unlockedCount || badges.length})`}
                  </span>
                  {badgesExpanded ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              </div>

              {!badgesExpanded ? (
                <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1">
                  {badges.map((b) => (
                    <HexBadgeMedallion
                      key={b.id}
                      badge={b}
                      onClick={() => setSelectedBadge((prev) => (prev?.id === b.id ? null : b))}
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {badges.map((b) => (
                    <div
                      key={b.id}
                      className={`p-2.5 rounded-xl border flex items-center gap-3 ${
                        b.unlocked
                          ? 'bg-[var(--surface-subtle)]/55 border-[var(--line-subtle)]'
                          : 'bg-[var(--surface-subtle)]/25 border-[var(--line-subtle)]/60 opacity-60'
                      }`}
                    >
                      <HexBadgeMedallion badge={b} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--ink)] truncate">
                            {b.title}
                          </span>
                          {b.unlocked && (
                            <Check className="w-3 h-3 text-[var(--ok)] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--muted)] leading-snug">
                          {b.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedBadge && !badgesExpanded && (
                <div className="px-3 py-2 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line-subtle)] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--ink)]">{selectedBadge.title}</span>
                    <span className="text-[var(--muted)]"> — {selectedBadge.description}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {footerSlot && <div className="w-full">{footerSlot}</div>}
        </div>
      </section>
      )}
    </div>
  );
};

/**
 * Helper to derive real, earned achievement badges from user or author metrics.
 */
export function buildCreatorBadges(params: {
  booksCount: number;
  downloadsCount: number;
  bookmarksCount?: number;
  playlistsCount?: number;
  avgRating?: number;
  isStaff?: boolean;
  lang: 'bn' | 'en';
}): CreatorBadgeItem[] {
  const bn = params.lang === 'bn';
  return [
    {
      id: 'first-book',
      title: bn ? 'প্রথম অবদান' : 'First Release',
      description: bn ? 'কমপক্ষে ১টি বই আর্কাইভে যুক্ত হয়েছে' : 'At least 1 book in the library',
      tone: 'teal',
      unlocked: params.booksCount >= 1,
      icon: BookOpen,
    },
    {
      id: 'prolific-5',
      title: bn ? 'সক্রিয় গ্রন্থকার' : 'Prolific Creator',
      description: bn ? '৫টি বা তার বেশি বই প্রকাশিত' : '5 or more published books',
      tone: 'indigo',
      unlocked: params.booksCount >= 5,
      icon: Sparkles,
    },
    {
      id: 'archive-15',
      title: bn ? 'আর্কাইভ মাস্টার' : 'Archive Master',
      description: bn ? '১৫টি বা তার বেশি বই সংগ্রহে' : '15 or more books in catalog',
      tone: 'amber',
      unlocked: params.booksCount >= 15,
      icon: Award,
    },
    {
      id: 'popular-100',
      title: bn ? 'পাঠকপ্রিয়' : 'Reader Favorite',
      description: bn ? 'মোট ১০০+ ডাউনলোড সম্পন্ন' : 'Reached 100+ total downloads',
      tone: 'emerald',
      unlocked: params.downloadsCount >= 100,
      icon: TrendingUp,
    },
    {
      id: 'viral-1k',
      title: bn ? 'সহস্রাধিক পাঠক' : '1K Club',
      description: bn ? 'মোট ১,০০০+ ডাউনলোড সম্পন্ন' : 'Reached 1,000+ total downloads',
      tone: 'crimson',
      unlocked: params.downloadsCount >= 1000,
      icon: Users,
    },
    {
      id: 'top-rated',
      title: bn ? 'সেরা রেটিং' : 'Top Rated',
      description: bn ? 'গড় রেটিং ৪.০ বা তার বেশি' : 'Average rating of 4.0 or higher',
      tone: 'amber',
      unlocked: (params.avgRating ?? 0) >= 4.0,
      icon: Star,
    },
    ...(params.playlistsCount !== undefined
      ? [
          {
            id: 'curator',
            title: bn ? 'বুকলিস্ট সংকলক' : 'Playlist Curator',
            description: bn ? 'বুকলিস্ট বা সিরিজ তৈরি করেছেন' : 'Curated booklists or series',
            tone: 'indigo' as const,
            unlocked: params.playlistsCount >= 1,
            icon: Award,
          },
        ]
      : []),
    ...(params.isStaff
      ? [
          {
            id: 'guardian',
            title: bn ? 'লাইব্রেরি অভিভাবক' : 'Library Guardian',
            description: bn ? 'কমিউনিটি মডারেটর বা অ্যাডমিন' : 'Community moderator or admin',
            tone: 'teal' as const,
            unlocked: true,
            icon: ShieldCheck,
          },
        ]
      : []),
  ];
}
