import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Calendar, ChevronDown, ChevronUp, Download, Info, Layers, ListVideo, Plus, Search, ShieldCheck, X } from 'lucide-react';
import { getPublicProfile, getPublicUploaderBooks, getPublicUploaderStats } from '../../api/supabase';
import { getPublicCollectionsByOwner } from '../../api/collections';
import { useI18n } from '../../context/I18nContext';
import { BookCoverVisual } from './BookCard';
import { CollectionCard } from './CollectionCard';
import { CircularLoader } from './CircularLoader';
import { Pagination } from './Pagination';
import { AnimatedIcon } from './AnimatedIcon';
import type { Book, BookCollection } from '../../types';

interface PublicProfileModalProps {
  uploaderId: string | null;
  uploaderNameFallback?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSelectBook: (book: Book) => void;
}

interface ProfileData {
  id: string;
  display_name: string | null;
  username?: string | null;
  avatar_url: string | null;
  bio?: string | null;
  created_at: string;
  banner_url?: string | null;
  preferences?: Record<string, any> | null;
}

type ModalChannelTab = 'uploads' | 'booklists' | 'about';

const BOOKS_PAGE_SIZE = 12;

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  uploaderId,
  uploaderNameFallback,
  isOpen,
  onClose,
  onSelectBook,
}) => {
  const { t, lang, formatNumber, formatDate, formatFileSize } = useI18n();

  const [activeTab, setActiveTab] = useState<ModalChannelTab>('uploads');
  const [loading, setLoading] = useState(true);
  const [booksLoading, setBooksLoading] = useState(false);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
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
  const [bioExpanded, setBioExpanded] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const headerSeqRef = useRef(0);
  const booksSeqRef = useRef(0);
  const collsSeqRef = useRef(0);

  useEffect(() => {
    if (searchQuery === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  const fetchHeaderData = useCallback(async () => {
    if (!uploaderId) return;
    const seq = ++headerSeqRef.current;

    setLoading(true);
    setError(null);
    setAvatarFailed(false);

    try {
      const [profileData, uploaderStats] = await Promise.all([
        getPublicProfile(uploaderId),
        getPublicUploaderStats(uploaderId),
      ]);
      if (seq !== headerSeqRef.current) return;

      const resolvedProfile = profileData || {
        id: uploaderId,
        display_name: uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor'),
        avatar_url: null,
        created_at: new Date().toISOString(),
      };

      setProfile(resolvedProfile);
      setStats(uploaderStats);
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
  }, [uploaderId, uploaderNameFallback, lang]);

  const fetchBooksPage = useCallback(async () => {
    if (!uploaderId) return;
    const seq = ++booksSeqRef.current;

    setBooksLoading(true);
    try {
      const offset = (currentPage - 1) * BOOKS_PAGE_SIZE;
      const rows = await getPublicUploaderBooks(uploaderId, {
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
  }, [uploaderId, currentPage, debouncedSearch]);

  const fetchCollections = useCallback(async () => {
    if (!uploaderId) return;
    const seq = ++collsSeqRef.current;
    setCollectionsLoading(true);
    try {
      const rows = await getPublicCollectionsByOwner(uploaderId, 12);
      if (seq !== collsSeqRef.current) return;
      setCollections(rows);
    } catch {
      if (seq === collsSeqRef.current) setCollections([]);
    } finally {
      if (seq === collsSeqRef.current) setCollectionsLoading(false);
    }
  }, [uploaderId]);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab('uploads');
      setSearchQuery('');
      setDebouncedSearch('');
      setCurrentPage(1);
      setBioExpanded(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && uploaderId) {
      fetchHeaderData();
      fetchCollections();
    }
  }, [isOpen, uploaderId, fetchHeaderData, fetchCollections]);

  useEffect(() => {
    if (isOpen && uploaderId) {
      fetchBooksPage();
    }
  }, [isOpen, uploaderId, fetchBooksPage]);

  if (!isOpen) return null;

  const displayName =
    profile?.display_name || uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor');
  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'ব';
  const customBannerUrl = profile?.banner_url || profile?.preferences?.banner_url || null;
  const displayBookCount = Math.max(stats.totalBooks, books.length);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="channel-profile-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl min-w-0 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] rounded-2xl shadow-elevated overflow-hidden max-h-[92vh] flex flex-col relative animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* YouTube-Style Channel Banner */}
        <div className="h-28 sm:h-40 w-full bg-gradient-to-r from-[#0F5E54] via-[#167064] to-[#0A332E] dark:from-[#06221F] dark:via-[#0B332F] dark:to-[#041513] relative shrink-0 p-3.5 sm:p-5 flex items-start justify-end overflow-hidden">
          {customBannerUrl && (
            <>
              <img
                src={customBannerUrl}
                alt=""
                aria-hidden="true"
                decoding="async"
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = 'none';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/25 to-black/20 pointer-events-none" />
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={t.states.close}
            className="group relative z-10 w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 text-white backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer"
          >
            <AnimatedIcon icon={X} motion="pop" hoverOnly className="w-4 h-4" />
          </button>
        </div>

        {/* Channel Header Row */}
        <div className="px-4 sm:px-7 pt-4 pb-0 border-b border-[var(--line-subtle)] shrink-0 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-start gap-3.5 sm:gap-5 min-w-0">
            <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-full shadow-card bg-[var(--surface-subtle)] overflow-hidden shrink-0">
              {profile?.avatar_url && !avatarFailed ? (
                <img
                  src={profile.avatar_url}
                  alt={displayName}
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover rounded-full"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#8CE0D6] font-display font-bold text-2xl sm:text-3xl flex items-center justify-center select-none rounded-full">
                  {initialLetter}
                </div>
              )}
            </div>

            <div className="flex flex-col min-w-0 flex-1 gap-1">
              <div className="group flex items-center gap-2 flex-wrap">
                <h3
                  id="channel-profile-title"
                  className="text-lg sm:text-2xl font-bold font-display text-[var(--ink)] tracking-tight truncate"
                >
                  {displayName}
                </h3>
                <AnimatedIcon
                  icon={ShieldCheck}
                  motion="pulse"
                  hoverOnly
                  className="w-4 h-4 text-[var(--brand)] shrink-0"
                />
              </div>

              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums flex-wrap">
                <span className="font-mono font-semibold text-[var(--ink)]">
                  @{profile?.username || 'contributor'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {formatNumber(displayBookCount)} {lang === 'bn' ? 'টি বই' : 'books'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {formatNumber(stats.totalDownloads)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                </span>
                {collections.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatNumber(collections.length)} {lang === 'bn' ? 'বুকলিস্ট' : 'booklists'}
                    </span>
                  </>
                )}
              </div>

              {profile?.bio && (
                <div className="flex flex-col gap-1 text-xs text-[var(--muted)] pt-0.5 max-w-2xl">
                  <button
                    type="button"
                    onClick={() => setBioExpanded((prev) => !prev)}
                    aria-expanded={bioExpanded}
                    className="inline-flex items-center gap-1.5 self-start font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                    <span>{lang === 'bn' ? 'পরিচিতি' : 'About'}</span>
                    {bioExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>
                  {bioExpanded && (
                    <div className="flex items-baseline gap-1.5 animate-fade-in">
                      <p className="leading-relaxed">{profile.bio}</p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('about')}
                        className="font-semibold text-[var(--ink)] hover:text-[var(--brand)] shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        {t.profile.moreBio}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Channel Modal Tabs */}
          <div
            role="tablist"
            className="flex items-center gap-4 mt-4 overflow-x-auto no-scrollbar min-w-0"
          >
            {(
              [
                { id: 'uploads', label: t.profile.tabBooks, count: displayBookCount },
                { id: 'booklists', label: t.profile.tabPlaylists, count: collections.length },
                { id: 'about', label: t.profile.tabAbout },
              ] as Array<{ id: ModalChannelTab; label: string; count?: number }>
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative min-h-[40px] py-2 text-xs sm:text-sm whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[var(--ink)] font-semibold'
                      : 'text-[var(--muted)] font-medium hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {formatNumber(tab.count)}
                    </span>
                  )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-[2px] rounded-t-full bg-[var(--ink)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Channel Tab Body */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-7 flex flex-col gap-4 min-w-0"
        >
          {activeTab === 'uploads' && (
            <>
              {(stats.totalBooks > 4 || searchQuery) && (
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
                    className="w-full min-h-[36px] pl-8 pr-3 rounded-full bg-[var(--surface-subtle)]/85 text-xs text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35"
                  />
                </div>
              )}

              {loading || booksLoading ? (
                <div className="py-10 flex items-center justify-center">
                  <CircularLoader size="md" />
                </div>
              ) : error ? (
                <div className="p-6 rounded-xl bg-red-500/10 text-center text-xs sm:text-sm text-red-700 dark:text-red-300">
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      fetchHeaderData();
                      fetchBooksPage();
                    }}
                    className="mt-2 text-xs font-bold underline hover:opacity-80 cursor-pointer"
                  >
                    {t.states.retry}
                  </button>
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                    {books.map((book) => (
                      <div
                        key={book.id}
                        onClick={() => {
                          onClose();
                          onSelectBook(book);
                        }}
                        className="p-2.5 rounded-xl hover:bg-[var(--surface-subtle)]/65 flex items-center justify-between gap-3.5 cursor-pointer transition-colors group min-w-0"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden shrink-0 book-cover-depth book-spine-effect">
                            <BookCoverVisual book={book} size="sm" />
                          </div>

                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="text-[11px] font-semibold text-[var(--brand)] truncate">
                              {book.category || (lang === 'bn' ? 'বই' : 'Book')}
                            </span>
                            <h5 className="text-sm font-bold font-display text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                              {book.title}
                            </h5>
                            {book.author && (
                              <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                                {book.author}
                              </p>
                            )}
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--text-muted)] tabular-nums flex-wrap">
                              {book.published_year && (
                                <>
                                  <span>{formatNumber(book.published_year)}</span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              {book.edition_label && (
                                <>
                                  <span className="inline-flex items-center gap-0.5 text-[var(--brand)] font-semibold">
                                    <Layers className="w-2.5 h-2.5 shrink-0" />
                                    {book.edition_label}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span>
                                {formatNumber(book.download_count || 0)}{' '}
                                {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatFileSize(book.size_bytes)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <span className="text-xs font-semibold text-[var(--brand)]">
                            {lang === 'bn' ? 'পড়ুন' : 'Read'} →
                          </span>
                          <a
                            href={`#/upload?editionOf=${encodeURIComponent(book.id)}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClose();
                            }}
                            title={t.profile.uploadNewEdition}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--surface-subtle)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] text-[10px] font-semibold text-[var(--muted)] transition-colors whitespace-nowrap"
                          >
                            <Plus className="w-2.5 h-2.5 shrink-0" />
                            <span>{t.profile.uploadNewEdition}</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>

                  {(currentPage > 1 || hasMore) && (
                    <Pagination
                      currentPage={currentPage}
                      hasNextPage={hasMore}
                      hasPrevPage={currentPage > 1}
                      onPageChange={(p) => {
                        setCurrentPage(p);
                        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      itemsPerPage={BOOKS_PAGE_SIZE}
                    />
                  )}
                </div>
              )}
            </>
          )}

          {activeTab === 'booklists' && (
            <>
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
                  {collections.map((coll) => (
                    <CollectionCard
                      key={coll.id}
                      collection={coll}
                      onSelect={(c) => {
                        onClose();
                        window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
                      }}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'about' && (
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
    </div>
  );
};
