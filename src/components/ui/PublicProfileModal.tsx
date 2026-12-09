import React, { useEffect, useState, useCallback, useRef } from 'react';
import { getPublicProfile, getPublicUploaderBooks, getPublicUploaderStats } from '../../api/supabase';
import { useI18n } from '../../context/I18nContext';
import { BookCoverVisual } from './BookCard';
import { CircularLoader } from './CircularLoader';
import { Pagination } from './Pagination';
import type { Book } from '../../types';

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
}

const BOOKS_PAGE_SIZE = 12;

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  uploaderId,
  uploaderNameFallback,
  isOpen,
  onClose,
  onSelectBook,
}) => {
  const { t, lang, formatNumber, formatDate } = useI18n();

  const [loading, setLoading] = useState(true);
  const [booksLoading, setBooksLoading] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [stats, setStats] = useState<{ totalBooks: number; totalDownloads: number }>({
    totalBooks: 0,
    totalDownloads: 0,
  });
  const [books, setBooks] = useState<Book[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const headerSeqRef = useRef(0);
  const booksSeqRef = useRef(0);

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

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setDebouncedSearch('');
      setCurrentPage(1);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && uploaderId) {
      fetchHeaderData();
    }
  }, [isOpen, uploaderId, fetchHeaderData]);

  useEffect(() => {
    if (isOpen && uploaderId) {
      fetchBooksPage();
    }
  }, [isOpen, uploaderId, fetchBooksPage]);

  if (!isOpen) return null;

  const displayName = profile?.display_name || uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor');
  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'ব';
  const customBannerUrl = (profile as any)?.banner_url || (profile as any)?.preferences?.banner_url || null;
  const displayBookCount = Math.max(stats.totalBooks, books.length);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="channel-profile-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] rounded-xl shadow-elevated overflow-hidden max-h-[92vh] flex flex-col relative animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Panoramic Banner */}
        <div className="h-28 sm:h-40 w-full bg-gradient-to-r from-[#0F5E54] via-[#167064] to-[#0A332E] dark:from-[#06221F] dark:via-[#0B332F] dark:to-[#041513] relative shrink-0 p-4 sm:p-5 flex items-start justify-end overflow-hidden">
          {customBannerUrl && (
            <>
              <img
                src={customBannerUrl}
                alt=""
                aria-hidden="true"
                decoding="async"
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover"
                onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/25 to-black/20 pointer-events-none" />
            </>
          )}

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            aria-label={t.states.close}
            className="relative z-10 w-9 h-9 rounded-lg bg-black/40 hover:bg-black/60 text-white backdrop-blur-xs flex items-center justify-center transition-colors border border-white/15 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Identity Header */}
        <div className="px-5 sm:px-8 pb-5 pt-0 border-b border-[var(--line)] shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-14 sm:-mt-16 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-[var(--surface)] shadow-elevated bg-[var(--surface-subtle)] overflow-hidden shrink-0 mx-auto sm:mx-0">
                {profile?.avatar_url && !avatarFailed ? (
                  <img
                    src={profile.avatar_url}
                    alt={displayName}
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover rounded-full"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#8CE0D6] font-display font-bold text-3xl flex items-center justify-center select-none rounded-full">
                    {initialLetter}
                  </div>
                )}
              </div>

              <div className="flex flex-col text-center sm:text-left min-w-0 pb-1">
                <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <h3 id="channel-profile-title" className="text-xl sm:text-2xl font-bold font-display text-[var(--ink)] tracking-tight">
                    {displayName}
                  </h3>

                  <span
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] shadow-2xs"
                    title={lang === 'bn' ? 'যাচাইকৃত কন্ট্রিবিউটর' : 'Verified Contributor'}
                  >
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                    </svg>
                  </span>
                </div>

                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-[var(--muted)] mt-0.5 tabular-nums flex-wrap">
                  <span className="font-mono font-semibold text-[var(--brand)]">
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
                </div>
              </div>
            </div>

            {profile?.created_at && (
              <div className="text-center sm:text-right shrink-0">
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  {lang === 'bn' ? 'যুক্ত হয়েছেন: ' : 'Joined '}
                  {formatDate(profile.created_at)}
                </span>
              </div>
            )}
          </div>

          {profile?.bio && (
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-3 leading-relaxed max-w-2xl text-center sm:text-left">
              {profile.bio}
            </p>
          )}
        </div>

        {/* Contributed Catalog */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-5 sm:p-7 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h4 className="text-base sm:text-lg font-bold font-display text-[var(--ink)] tabular-nums">
              {lang === 'bn' ? 'অবদানকৃত বই' : 'Uploads'} ({formatNumber(displayBookCount)})
            </h4>

            {(stats.totalBooks > 4 || searchQuery) && (
              <div className="w-full sm:w-64">
                <input
                  type="search"
                  placeholder={lang === 'bn' ? 'বই খুঁজুন...' : 'Search books...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full px-3.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] focus:outline-hidden focus:border-[var(--brand)]"
                />
              </div>
            )}
          </div>

          {loading || booksLoading ? (
            <div className="py-10 flex items-center justify-center">
              <CircularLoader size="md" />
            </div>
          ) : error ? (
            <div className="p-6 rounded-lg border border-red-500/20 bg-red-500/10 text-center text-xs sm:text-sm text-red-700 dark:text-red-300">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => {
                  fetchHeaderData();
                  fetchBooksPage();
                }}
                className="mt-2 text-xs font-bold underline hover:opacity-80"
              >
                {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
              </button>
            </div>
          ) : books.length === 0 ? (
            <div className="p-10 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)]/50 text-center text-xs sm:text-sm text-[var(--muted)] flex flex-col items-center gap-2">
              <svg className="w-8 h-8 text-[var(--muted)] opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
              <p>
                {searchQuery
                  ? (lang === 'bn' ? 'কোনো বই পাওয়া যায়নি।' : 'No matching books.')
                  : (lang === 'bn' ? 'কোনো অনুমোদিত বই নেই।' : 'No approved books yet.')}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {books.map((book) => (
                  <div
                    key={book.id}
                    onClick={() => {
                      onClose();
                      onSelectBook(book);
                    }}
                    className="p-3.5 rounded-lg bg-[var(--surface-subtle)]/55 hover:bg-[var(--surface)] border border-[var(--line)]/60 hover:border-[var(--brand)]/50 flex items-center justify-between gap-3.5 cursor-pointer transition-colors group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden shrink-0 border border-[var(--line)] book-spine-effect">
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
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                          <span>{formatNumber(book.download_count || 0)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{(book.size_bytes / (1024 * 1024)).toFixed(1)} MB</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-xs font-semibold text-[var(--brand)] shrink-0">
                      <span className="hidden sm:inline-block">{lang === 'bn' ? 'পড়ুন' : 'Read'}</span>
                      <svg className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 5l7 7-7 7" />
                      </svg>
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
        </div>
      </div>
    </div>
  );
};
