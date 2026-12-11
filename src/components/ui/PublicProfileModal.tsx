import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Calendar,
  Check,
  Download,
  ExternalLink,
  HelpCircle,
  Home,
  Info,
  Layers,
  ListVideo,
  Pin,
  Plus,
  Rss,
  Search,
  Share2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  getCreatorFollowState,
  getPublicProfile,
  getPublicUploaderBooks,
  getPublicUploaderStats,
  toggleCreatorFollow,
  type PublicProfileRecord,
} from '../../api/supabase';
import { getPublicCollectionsByOwner } from '../../api/collections';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCoverVisual } from './BookCard';
import { CollectionCard } from './CollectionCard';
import { CircularLoader } from './CircularLoader';
import { Pagination } from './Pagination';
import { AnimatedIcon } from './AnimatedIcon';
import { BooklistGuideModal } from './BooklistGuideModal';
import { HexBadgeMedallion, buildCreatorBadges } from './CreatorHeroCard';
import type { Book, BookCollection } from '../../types';

export type PublicChannelTab = 'overview' | 'uploads' | 'booklists' | 'about';

const BOOKS_PAGE_SIZE = 12;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PublicCreatorChannelProps {
  profileKey: string;
  nameFallback?: string | null;
  mode?: 'modal' | 'page';
  onClose?: () => void;
  onBack?: () => void;
  onSelectBook: (book: Book) => void;
}

export const PublicCreatorChannel: React.FC<PublicCreatorChannelProps> = ({
  profileKey,
  nameFallback,
  mode = 'modal',
  onClose,
  onBack,
  onSelectBook,
}) => {
  const { user, openAuthModal } = useAuth();
  const { t, lang, formatNumber, formatDate, formatFileSize } = useI18n();

  const [activeTab, setActiveTab] = useState<PublicChannelTab>('overview');
  const [loading, setLoading] = useState(true);
  const [booksLoading, setBooksLoading] = useState(false);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [profile, setProfile] = useState<PublicProfileRecord | null>(null);
  const [resolvedId, setResolvedId] = useState<string | null>(
    UUID_RE.test(profileKey) ? profileKey : null
  );
  const [stats, setStats] = useState<{ totalBooks: number; totalDownloads: number }>({
    totalBooks: 0,
    totalDownloads: 0,
  });
  const [books, setBooks] = useState<Book[]>([]);
  const [collections, setCollections] = useState<BookCollection[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isFollowing, setIsFollowing] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followBusy, setFollowBusy] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const headerSeqRef = useRef(0);
  const booksSeqRef = useRef(0);
  const collsSeqRef = useRef(0);

  useEffect(() => {
    setActiveTab('overview');
    setSearchQuery('');
    setDebouncedSearch('');
    setCurrentPage(1);
    setCopiedMsg(false);
    setAvatarFailed(false);
    setResolvedId(UUID_RE.test(profileKey) ? profileKey : null);
  }, [profileKey]);

  useEffect(() => {
    if (searchQuery === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  const scrollToTop = () => {
    if (mode === 'modal') {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const fetchHeaderData = useCallback(async () => {
    if (!profileKey) return;
    const seq = ++headerSeqRef.current;

    setLoading(true);
    setError(null);
    setAvatarFailed(false);

    try {
      const profileData = await getPublicProfile(profileKey);
      if (seq !== headerSeqRef.current) return;

      const targetId = profileData?.id || (UUID_RE.test(profileKey) ? profileKey : null);
      setResolvedId(targetId);

      if (!targetId) {
        setProfile(null);
        setError(
          lang === 'bn'
            ? 'এই ব্যবহারকারীর প্রোফাইল পাওয়া যায়নি।'
            : 'This public profile could not be found.'
        );
        return;
      }

      const hasInlineFollowState =
        typeof profileData?.follower_count === 'number' && typeof profileData?.i_follow === 'boolean';
      const [uploaderStats, followState] = await Promise.all([
        getPublicUploaderStats(targetId),
        hasInlineFollowState
          ? Promise.resolve({
              followerCount: profileData!.follower_count!,
              iFollow: profileData!.i_follow!,
            })
          : getCreatorFollowState(targetId, user?.id),
      ]);
      if (seq !== headerSeqRef.current) return;

      const resolvedProfile: PublicProfileRecord = profileData || {
        id: targetId,
        display_name: nameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor'),
        avatar_url: null,
        created_at: new Date().toISOString(),
      };

      setProfile(resolvedProfile);
      setStats(uploaderStats);
      setIsFollowing(Boolean(profileData?.i_follow ?? followState.iFollow));
      setFollowerCount(Number(profileData?.follower_count ?? followState.followerCount ?? 0));
    } catch (err: any) {
      if (seq !== headerSeqRef.current) return;
      console.warn('Error fetching public uploader profile:', err);
      setError(
        lang === 'bn'
          ? 'কন্ট্রিবিউটরের তথ্য লোড করা যায়নি।'
          : 'Could not load contributor profile.'
      );
    } finally {
      if (seq === headerSeqRef.current) setLoading(false);
    }
  }, [profileKey, nameFallback, user?.id, lang]);

  const fetchBooksPage = useCallback(async () => {
    if (!resolvedId) return;
    const seq = ++booksSeqRef.current;

    setBooksLoading(true);
    try {
      const offset = (currentPage - 1) * BOOKS_PAGE_SIZE;
      const rows = await getPublicUploaderBooks(resolvedId, {
        limit: BOOKS_PAGE_SIZE + 1,
        offset,
        q: debouncedSearch,
      });
      if (seq !== booksSeqRef.current) return;
      setBooks(rows.slice(0, BOOKS_PAGE_SIZE));
      setHasMore(rows.length > BOOKS_PAGE_SIZE);
    } catch (err) {
      if (seq !== booksSeqRef.current) return;
      console.warn('Error fetching public uploader books page:', err);
      setBooks([]);
      setHasMore(false);
    } finally {
      if (seq === booksSeqRef.current) setBooksLoading(false);
    }
  }, [resolvedId, currentPage, debouncedSearch]);

  const fetchCollections = useCallback(async () => {
    if (!resolvedId) return;
    const seq = ++collsSeqRef.current;
    setCollectionsLoading(true);
    try {
      const rows = await getPublicCollectionsByOwner(resolvedId, 24);
      if (seq !== collsSeqRef.current) return;
      setCollections(rows);
    } catch {
      if (seq === collsSeqRef.current) setCollections([]);
    } finally {
      if (seq === collsSeqRef.current) setCollectionsLoading(false);
    }
  }, [resolvedId]);

  useEffect(() => {
    fetchHeaderData();
  }, [fetchHeaderData]);

  useEffect(() => {
    if (resolvedId) {
      fetchCollections();
    }
  }, [resolvedId, fetchCollections]);

  useEffect(() => {
    if (resolvedId) {
      fetchBooksPage();
    }
  }, [resolvedId, fetchBooksPage]);

  const displayName =
    profile?.display_name || nameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor');
  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'ব';
  const customBannerUrl = profile?.banner_url || profile?.preferences?.banner_url || null;
  const displayBookCount = Math.max(stats.totalBooks, books.length);
  const handleSlug = profile?.username || resolvedId || profileKey;

  const handleToggleFollow = async () => {
    if (!resolvedId || followBusy) return;
    if (!user?.id) {
      openAuthModal('signin');
      return;
    }
    if (user.id === resolvedId) return;

    setFollowBusy(true);
    const prevFollow = isFollowing;
    const prevCount = followerCount;
    setIsFollowing(!prevFollow);
    setFollowerCount(Math.max(0, prevCount + (prevFollow ? -1 : 1)));
    try {
      const res = await toggleCreatorFollow(resolvedId, user.id);
      setIsFollowing(res.following);
      setFollowerCount(res.followerCount);
    } catch {
      setIsFollowing(prevFollow);
      setFollowerCount(prevCount);
    } finally {
      setFollowBusy(false);
    }
  };

  const handleShareCreator = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#/u/${encodeURIComponent(
      handleSlug
    )}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${displayName} — ${t.app.name}`,
          text: profile?.bio || t.app.tagline,
          url: shareUrl,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch {}
  };

  const openBooklist = (c: BookCollection) => {
    onClose?.();
    window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
  };

  const creatorBadges = buildCreatorBadges({
    booksCount: displayBookCount,
    downloadsCount: stats.totalDownloads,
    playlistsCount: collections.length,
    lang,
  }).filter((b) => b.unlocked);

  const tabsList: Array<{ id: PublicChannelTab; label: string; icon: any; count?: number }> = [
    { id: 'overview', label: t.profile.tabHome, icon: Home },
    { id: 'uploads', label: t.profile.tabBooks, icon: BookOpen, count: displayBookCount },
    { id: 'booklists', label: t.profile.tabPlaylists, icon: ListVideo, count: collections.length },
    { id: 'about', label: t.profile.tabAbout, icon: Info },
  ];

  const renderBookGrid = (itemsToRender: Book[]) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4 min-w-0">
      {itemsToRender.map((book) => (
        <article
          key={book.id}
          onClick={() => {
            onClose?.();
            onSelectBook(book);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onClose?.();
              onSelectBook(book);
            }
          }}
          className="group rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/25 hover:border-[var(--brand)]/55 hover:bg-[var(--surface-subtle)]/55 p-2.5 flex flex-col justify-between gap-2.5 cursor-pointer transition-colors min-w-0 text-left"
        >
          <div className="flex flex-col gap-2.5 min-w-0">
            <div className="relative aspect-[2/3] w-full rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)]">
              <BookCoverVisual book={book} size="md" />
            </div>

            <div className="flex flex-col min-w-0 gap-0.5">
              {book.category && (
                <span className="text-[10px] font-semibold text-[var(--brand)] truncate">
                  {book.category}
                </span>
              )}
              <h5 className="text-[13px] font-bold font-display text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug">
                {book.title}
              </h5>
              <p className="text-[11px] text-[var(--muted)] truncate">
                {book.author || t.book.unknownAuthor}
              </p>
              <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] tabular-nums truncate mt-0.5">
                <span>
                  {formatNumber(book.download_count || 0)}{' '}
                  {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                </span>
                {book.size_bytes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{formatFileSize(book.size_bytes)}</span>
                  </>
                )}
              </div>
              {book.edition_label && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--brand)] truncate mt-0.5">
                  <Layers className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{book.edition_label}</span>
                </span>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--line-subtle)] flex items-center gap-1.5 min-w-0">
            <span className="flex-1 min-h-[32px] px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] group-hover:border-[var(--brand)]/50 group-hover:text-[var(--brand)] text-[11px] font-semibold text-[var(--ink)] inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap">
              <BookOpen className="w-3 h-3 shrink-0" />
              <span>{lang === 'bn' ? 'পড়ুন' : 'Open'}</span>
            </span>
            <a
              href={`#/upload?editionOf=${encodeURIComponent(book.id)}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose?.();
              }}
              title={t.profile.uploadNewEdition}
              aria-label={t.profile.uploadNewEdition}
              className="min-h-[32px] px-2 rounded-lg bg-[var(--surface)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] hover:border-[var(--brand)] border border-[var(--line)] text-[11px] font-semibold text-[var(--muted)] transition-colors inline-flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">{lang === 'bn' ? 'সংস্করণ' : 'Edition'}</span>
            </a>
          </div>
        </article>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col min-w-0 flex-1 overflow-hidden">
      {/* Top Scrollable Tabs Bar + Back/Close Controls */}
      <div
        className={`px-4 py-2.5 border-b border-[var(--line-subtle)] flex items-center justify-between gap-2 shrink-0 bg-[var(--surface)] ${
          mode === 'page' ? 'rounded-t-2xl border-x border-t border-[var(--line)]' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {mode === 'page' && onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={t.book.back}
              className="w-8 h-8 rounded-lg hover:bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div role="tablist" className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
            {tabsList.map((tab) => {
              const isActive = activeTab === tab.id;
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setActiveTab(tab.id);
                    scrollToTop();
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--surface-subtle)] text-[var(--ink)] font-semibold border border-[var(--line)]'
                      : 'text-[var(--muted)] font-medium hover:text-[var(--ink)] border border-transparent'
                  }`}
                >
                  <TabIcon className={`w-3.5 h-3.5 ${isActive ? 'text-[var(--brand)]' : ''}`} />
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {formatNumber(tab.count)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {mode === 'modal' && resolvedId && (
            <a
              href={`#/u/${encodeURIComponent(handleSlug)}`}
              onClick={() => onClose?.()}
              title={lang === 'bn' ? 'প্রোফাইল পেজ খুলুন' : 'Open profile page'}
              aria-label={lang === 'bn' ? 'প্রোফাইল পেজ খুলুন' : 'Open profile page'}
              className="w-8 h-8 rounded-lg hover:bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {mode === 'modal' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.states.close}
              className="w-8 h-8 rounded-lg hover:bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 flex flex-col min-w-0 ${
          mode === 'modal'
            ? 'overflow-y-auto overflow-x-hidden'
            : 'bg-[var(--surface)] border-x border-b border-[var(--line)] rounded-b-2xl'
        }`}
      >
        {/* Full Banner + Lower-Left Portrait Hero on Overview, Compact Bar on Secondary Tabs */}
        {activeTab !== 'overview' ? (
          <div className="px-4 sm:px-6 py-3 border-b border-[var(--line-subtle)] bg-[var(--surface-subtle)]/35 flex items-center justify-between gap-3 shrink-0 min-w-0 animate-fade-in">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full ring-2 ring-[var(--line)] bg-[var(--surface-subtle)] overflow-hidden shrink-0">
                {profile?.avatar_url && !avatarFailed ? (
                  <img
                    src={profile.avatar_url}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#B2DDD6] font-display font-bold text-sm flex items-center justify-center select-none">
                    {initialLetter}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex flex-col">
                <div className="flex items-center gap-1 min-w-0">
                  <h3
                    id="channel-profile-title"
                    className="text-sm sm:text-base font-bold font-display text-[var(--ink)] truncate"
                  >
                    {displayName}
                  </h3>
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                </div>
                <span className="text-[11px] font-mono text-[var(--muted)] truncate">
                  @{profile?.username || 'contributor'}
                </span>
              </div>
            </div>

            {resolvedId && user?.id !== resolvedId && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={handleToggleFollow}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isFollowing
                      ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)]'
                      : 'bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-95'
                  }`}
                >
                  {isFollowing ? <Check className="w-3.5 h-3.5" /> : <Rss className="w-3.5 h-3.5" />}
                  <span>{isFollowing ? t.authors.followingAuthor : t.authors.followAuthor}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Unobstructed Full-Width Banner */}
            <div className="relative h-36 sm:h-48 w-full bg-gradient-to-br from-[#0F5E54] via-[#134E46] to-[#082420] dark:from-[#0A1F1D] dark:via-[#122D2A] dark:to-[#071110] shrink-0 overflow-hidden select-none">
              {customBannerUrl ? (
                <img
                  src={customBannerUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover object-center"
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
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

              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/25 to-transparent pointer-events-none"
              />

              <button
                type="button"
                onClick={handleShareCreator}
                aria-label={t.profile.shareProfile}
                className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 text-white backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer"
              >
                {copiedMsg ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Lower-Left Profile Photo Overlapping Banner + Identity & Bio */}
            <div className="px-4 sm:px-7 pb-5 border-b border-[var(--line-subtle)] flex flex-col gap-3 shrink-0 min-w-0">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="relative -mt-8 sm:-mt-10 z-20 shrink-0">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full ring-4 ring-[var(--surface)] shadow-elevated bg-[var(--surface-subtle)] overflow-hidden">
                    {profile?.avatar_url && !avatarFailed ? (
                      <img
                        src={profile.avatar_url}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#B2DDD6] font-display font-bold text-2xl sm:text-3xl flex items-center justify-center select-none">
                        {initialLetter}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex-1 min-w-0 pt-2 flex flex-col gap-0.5 text-left">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3
                      id="channel-profile-title"
                      className="text-lg sm:text-xl font-bold font-display text-[var(--ink)] tracking-tight truncate"
                    >
                      {displayName}
                    </h3>
                    <ShieldCheck className="w-4 h-4 text-[var(--brand)] shrink-0" />
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-wider uppercase text-[var(--brand)] shrink-0">
                      <Award className="w-3 h-3 shrink-0" />
                      <span>{lang === 'bn' ? 'অবদানকারী' : 'Contributor'}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--muted)] tabular-nums">
                    <span className="font-mono font-medium">@{profile?.username || 'contributor'}</span>
                    {profile?.created_at && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t.profile.joinedOn(formatDate(profile.created_at))}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {profile?.bio && (
                <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed text-left line-clamp-3">
                  {profile.bio}
                </p>
              )}

              {/* Primary Follow + Quick Tab Actions */}
              <div className="w-full flex flex-col gap-2">
                {resolvedId && user?.id !== resolvedId && (
                  <button
                    type="button"
                    disabled={followBusy}
                    onClick={handleToggleFollow}
                    className={`w-full min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isFollowing
                        ? 'bg-[var(--surface-subtle)] text-[var(--ink)] border border-[var(--line)]'
                        : 'bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-95'
                    }`}
                  >
                    {isFollowing ? <Check className="w-4 h-4" /> : <Rss className="w-4 h-4" />}
                    <span>
                      {isFollowing ? t.authors.followingAuthor : t.authors.followAuthor}
                    </span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('booklists');
                      scrollToTop();
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-amber-500/12 hover:bg-amber-500/18 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ListVideo className="w-3.5 h-3.5" />
                    <span>{t.profile.tabPlaylists}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('uploads');
                      scrollToTop();
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[var(--brand)]/12 hover:bg-[var(--brand)]/18 border border-[var(--brand)]/25 text-[var(--brand)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{t.profile.tabBooks}</span>
                  </button>
                </div>
              </div>

              {/* Compact 4-Column Metrics Strip */}
              <div className="w-full py-3 border-t border-[var(--line-subtle)] grid grid-cols-4 gap-2 tabular-nums">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('uploads');
                    scrollToTop();
                  }}
                  className="flex flex-col items-center cursor-pointer"
                >
                  <span className="text-sm font-bold text-[var(--ink)]">{formatNumber(displayBookCount)}</span>
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    {t.profile.statBooks}
                  </span>
                </button>
                <div className="flex flex-col items-center">
                  <span className="text-sm font-bold text-[var(--ink)]">{formatNumber(stats.totalDownloads)}</span>
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    {t.profile.statDownloads}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('booklists');
                    scrollToTop();
                  }}
                  className="flex flex-col items-center cursor-pointer"
                >
                  <span className="text-sm font-bold text-[var(--ink)]">{formatNumber(collections.length)}</span>
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    {t.profile.tabPlaylists}
                  </span>
                </button>
                <div className="flex flex-col items-center">
                  <span className="text-sm font-bold text-[var(--ink)]">{formatNumber(followerCount)}</span>
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    {t.profile.statFollowers}
                  </span>
                </div>
              </div>

              {creatorBadges.length > 0 && (
                <div className="w-full flex items-center justify-between gap-2 pt-3 border-t border-[var(--line-subtle)]">
                  <span className="text-[11px] font-semibold text-[var(--muted)]">
                    {t.profile.badgesTitle}
                  </span>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {creatorBadges.map((b) => (
                      <HexBadgeMedallion key={b.id} badge={b} size="sm" />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Channel Tab Body */}
        <div className="p-4 sm:p-6 flex flex-col gap-6 min-w-0">
          {loading ? (
            <div className="py-12 flex items-center justify-center">
              <CircularLoader size="md" />
            </div>
          ) : error ? (
            <div className="p-6 rounded-xl bg-red-500/10 border border-red-500/20 text-center text-xs sm:text-sm text-red-700 dark:text-red-300">
              <p>{error}</p>
              <button
                type="button"
                onClick={fetchHeaderData}
                className="mt-2 text-xs font-bold underline hover:opacity-80 cursor-pointer"
              >
                {t.states.retry}
              </button>
            </div>
          ) : activeTab === 'overview' ? (
            <div className="flex flex-col gap-7 min-w-0">
              {/* Overview Shelf 1: Public Booklists (Always shown cleanly to visitors) */}
              <section className="flex flex-col gap-3.5 min-w-0">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--line-subtle)] pb-2.5 flex-wrap">
                  <div className="flex items-baseline gap-2">
                    <h4 className="text-base font-display font-bold text-[var(--ink)]">
                      {t.profile.playlistsShelf}
                    </h4>
                    <span className="text-xs text-[var(--muted)] tabular-nums">
                      ({formatNumber(collections.length)})
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsGuideOpen(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--brand)] cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>{t.collections.howToCreateBtn}</span>
                    </button>
                    {collections.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('booklists');
                          scrollToTop();
                        }}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        {t.home.viewAll} →
                      </button>
                    )}
                  </div>
                </div>

                {collectionsLoading ? (
                  <div className="py-6 flex justify-center">
                    <CircularLoader size="sm" />
                  </div>
                ) : collections.length === 0 ? (
                  <p className="text-xs text-[var(--muted)] py-3">
                    {lang === 'bn'
                      ? 'এই ক্রিয়েটর এখনো কোনো পাবলিক বুকলিস্ট শেয়ার করেননি।'
                      : 'No public booklists created yet.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
                    {collections.slice(0, mode === 'page' ? 6 : 4).map((coll) => (
                      <div key={coll.id} className="flex flex-col gap-1.5 min-w-0">
                        {coll.profile_pinned && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--brand)]">
                            <Pin className="w-3 h-3" />
                            <span>{t.collections.pinnedOnProfile}</span>
                          </span>
                        )}
                        <CollectionCard collection={coll} onSelect={openBooklist} />
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Overview Shelf 2: Uploaded Books */}
              <section className="flex flex-col gap-3.5 min-w-0">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--line-subtle)] pb-2.5">
                  <div className="flex items-baseline gap-2">
                    <h4 className="text-base font-display font-bold text-[var(--ink)]">
                      {t.profile.recentUploadsShelf}
                    </h4>
                    <span className="text-xs text-[var(--muted)] tabular-nums">
                      ({formatNumber(displayBookCount)})
                    </span>
                  </div>
                  {books.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('uploads');
                        scrollToTop();
                      }}
                      className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {t.home.viewAll} →
                    </button>
                  )}
                </div>

                {booksLoading ? (
                  <div className="py-8 flex justify-center">
                    <CircularLoader size="md" />
                  </div>
                ) : books.length === 0 ? (
                  <p className="text-xs text-[var(--muted)] py-4">
                    {lang === 'bn' ? 'কোনো অনুমোদিত বই নেই।' : 'No approved books yet.'}
                  </p>
                ) : (
                  renderBookGrid(books.slice(0, mode === 'page' ? 8 : 6))
                )}
              </section>
            </div>
          ) : activeTab === 'uploads' ? (
            <>
              {(stats.totalBooks > 4 || searchQuery || displayBookCount > 0) && (
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="group relative w-full sm:w-64">
                    <AnimatedIcon
                      icon={Search}
                      motion="pulse"
                      hoverOnly
                      className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      type="search"
                      placeholder={lang === 'bn' ? 'চ্যানেলের বই খুঁজুন...' : 'Search channel books...'}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full min-h-[38px] pl-8 pr-3 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] text-xs text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/25 transition-colors"
                    />
                  </div>
                  <span className="text-xs font-medium text-[var(--muted)] tabular-nums">
                    {formatNumber(displayBookCount)} {t.profile.statBooks}
                  </span>
                </div>
              )}

              {booksLoading ? (
                <div className="py-10 flex items-center justify-center">
                  <CircularLoader size="md" />
                </div>
              ) : books.length === 0 ? (
                <div className="py-10 text-center text-xs sm:text-sm text-[var(--muted)]">
                  {searchQuery
                    ? lang === 'bn'
                      ? 'কোনো বই পাওয়া যায়নি।'
                      : 'No matching books.'
                    : lang === 'bn'
                    ? 'কোনো অনুমোদিত বই নেই।'
                    : 'No approved books yet.'}
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {renderBookGrid(books)}

                  {(currentPage > 1 || hasMore) && (
                    <Pagination
                      currentPage={currentPage}
                      hasNextPage={hasMore}
                      hasPrevPage={currentPage > 1}
                      onPageChange={(p) => {
                        setCurrentPage(p);
                        scrollToTop();
                      }}
                      itemsPerPage={BOOKS_PAGE_SIZE}
                    />
                  )}
                </div>
              )}
            </>
          ) : activeTab === 'booklists' ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-[var(--muted)] tabular-nums">
                  {formatNumber(collections.length)} {t.profile.tabPlaylists}
                </span>
                <button
                  type="button"
                  onClick={() => setIsGuideOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{t.collections.howToCreateBtn}</span>
                </button>
              </div>

              {collectionsLoading ? (
                <div className="py-10 flex items-center justify-center">
                  <CircularLoader size="md" />
                </div>
              ) : collections.length === 0 ? (
                <div className="py-10 text-center text-xs sm:text-sm text-[var(--muted)] flex flex-col items-center gap-2">
                  <AnimatedIcon icon={ListVideo} motion="float" className="w-7 h-7 text-[var(--muted)] opacity-65" />
                  <p>
                    {lang === 'bn'
                      ? 'এই চ্যানেলে এখনো কোনো পাবলিক বুকলিস্ট নেই।'
                      : 'No public booklists on this channel yet.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
                  {collections.map((coll) => (
                    <div key={coll.id} className="flex flex-col gap-1.5 min-w-0">
                      {coll.profile_pinned && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--brand)]">
                          <Pin className="w-3 h-3" />
                          <span>{t.collections.pinnedOnProfile}</span>
                        </span>
                      )}
                      <CollectionCard collection={coll} onSelect={openBooklist} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-5 min-w-0">
              <div className="pb-4 border-b border-[var(--line-subtle)] flex flex-col gap-2">
                <h4 className="text-sm font-display font-bold text-[var(--ink)]">
                  {lang === 'bn' ? 'চ্যানেল পরিচিতি' : 'Description'}
                </h4>
                <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed whitespace-pre-line">
                  {profile?.bio
                    ? profile.bio
                    : lang === 'bn'
                    ? 'এই কন্ট্রিবিউটর এখনো কোনো পরিচিতি যোগ করেননি।'
                    : 'No channel description provided yet.'}
                </p>
              </div>

              <dl className="divide-y divide-[var(--line-subtle)] text-xs sm:text-sm">
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-[var(--muted)]">{lang === 'bn' ? 'হ্যান্ডেল' : 'Handle'}</dt>
                  <dd className="font-mono font-semibold text-[var(--ink)]">
                    @{profile?.username || 'contributor'}
                  </dd>
                </div>
                <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                  <dt className="text-[var(--muted)]">{lang === 'bn' ? 'অবদানকৃত বই' : 'Uploaded books'}</dt>
                  <dd className="font-semibold text-[var(--ink)]">{formatNumber(displayBookCount)}</dd>
                </div>
                <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                  <dt className="text-[var(--muted)]">{t.profile.tabPlaylists}</dt>
                  <dd className="font-semibold text-[var(--ink)]">{formatNumber(collections.length)}</dd>
                </div>
                <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                  <dt className="group text-[var(--muted)] inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>{t.profile.statFollowers}</span>
                  </dt>
                  <dd className="font-semibold text-[var(--ink)]">{formatNumber(followerCount)}</dd>
                </div>
                <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                  <dt className="group text-[var(--muted)] inline-flex items-center gap-1.5">
                    <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'মোট ডাউনলোড' : 'Total downloads'}</span>
                  </dt>
                  <dd className="font-semibold text-[var(--ink)]">{formatNumber(stats.totalDownloads)}</dd>
                </div>
                {profile?.created_at && (
                  <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                    <dt className="group text-[var(--muted)] inline-flex items-center gap-1.5">
                      <AnimatedIcon icon={Calendar} motion="pop" hoverOnly className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'যুক্ত হয়েছেন' : 'Joined'}</span>
                    </dt>
                    <dd className="font-medium text-[var(--ink)]">{formatDate(profile.created_at)}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}
        </div>
      </div>

      <BooklistGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        onCreateClick={() => {
          onClose?.();
          if (!user) openAuthModal('signin');
          else window.location.hash = '#/collections';
        }}
      />
    </div>
  );
};

interface PublicProfileModalProps {
  uploaderId: string | null;
  uploaderNameFallback?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSelectBook: (book: Book) => void;
}

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  uploaderId,
  uploaderNameFallback,
  isOpen,
  onClose,
  onSelectBook,
}) => {
  if (!isOpen || !uploaderId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="channel-profile-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl min-w-0 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] rounded-2xl shadow-elevated overflow-hidden max-h-[92vh] flex flex-col relative animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <PublicCreatorChannel
          profileKey={uploaderId}
          nameFallback={uploaderNameFallback}
          mode="modal"
          onClose={onClose}
          onSelectBook={onSelectBook}
        />
      </div>
    </div>
  );
};
