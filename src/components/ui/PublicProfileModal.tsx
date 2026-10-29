/**
 * e-bookBd - YouTube Channel-Style Public Contributor Profile
 * Renders a full creator channel experience with:
 *  - Panoramic channel gradient banner
 *  - Overlapping circular avatar with verified badge
 *  - Creator handle, stats (volumes, total readers/downloads, member tenure)
 *  - YouTube-style "Catalog / Uploads" showcase grid with instant book launch
 *  - In-memory cache to prevent repetitive database queries
 */

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { getPublicProfile, getPublicUploaderBooks } from '../../api/supabase';
import { useI18n } from '../../context/I18nContext';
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

// In-memory cache for fast instant opens without repeated database hits
const profileCache = new Map<string, { profile: ProfileData; books: Book[]; timestamp: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  uploaderId,
  uploaderNameFallback,
  isOpen,
  onClose,
  onSelectBook,
}) => {
  const { lang, formatNumber, formatDate } = useI18n();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [books, setBooks] = useState<Book[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchProfileAndBooks = useCallback(async () => {
    if (!uploaderId) return;

    // Check in-memory cache first for instant open (YouTube-like speed)
    const cached = profileCache.get(uploaderId);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      setProfile(cached.profile);
      setBooks(cached.books);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setAvatarFailed(false);

    try {
      const [profileData, uploaderBooks] = await Promise.all([
        getPublicProfile(uploaderId),
        getPublicUploaderBooks(uploaderId),
      ]);

      const resolvedProfile = profileData || {
        id: uploaderId,
        display_name: uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor'),
        avatar_url: null,
        created_at: new Date().toISOString(),
      };

      setProfile(resolvedProfile);
      setBooks(uploaderBooks);

      // Store in cache
      profileCache.set(uploaderId, {
        profile: resolvedProfile,
        books: uploaderBooks,
        timestamp: Date.now(),
      });
    } catch (err: any) {
      console.warn('Error fetching public uploader profile:', err);
      setError(
        lang === 'bn'
          ? 'কন্ট্রিবিউটরের তথ্য লোড করা যায়নি।'
          : 'Could not load contributor profile.'
      );
    } finally {
      setLoading(false);
    }
  }, [uploaderId, uploaderNameFallback, lang]);

  useEffect(() => {
    if (isOpen && uploaderId) {
      setSearchQuery('');
      fetchProfileAndBooks();
    }
  }, [isOpen, uploaderId, fetchProfileAndBooks]);

  // Total readership / downloads calculation
  const totalDownloads = useMemo(() => {
    return books.reduce((sum, b) => sum + (b.download_count || 0), 0);
  }, [books]);

  // Filter books by search query if user has many
  const filteredBooks = useMemo(() => {
    if (!searchQuery.trim()) return books;
    const q = searchQuery.toLowerCase();
    return books.filter(
      (b) => b.title.toLowerCase().includes(q) || (b.category && b.category.toLowerCase().includes(q))
    );
  }, [books, searchQuery]);

  if (!isOpen) return null;

  const displayName = profile?.display_name || uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor');
  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'ব';
  const customBannerUrl = (profile as any)?.banner_url || (profile as any)?.preferences?.banner_url || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="channel-profile-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] rounded-3xl shadow-elevated overflow-hidden max-h-[92vh] flex flex-col relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ========================================================================= */}
        {/* 1. YOUTUBE-STYLE PANORAMIC CHANNEL BANNER */}
        {/* ========================================================================= */}
        <div className="h-32 sm:h-44 w-full bg-gradient-to-r from-[#0F5E54] via-[#167064] to-[#0A332E] dark:from-[#052522] dark:via-[#0B3A35] dark:to-[#021412] relative shrink-0 p-4 sm:p-6 flex items-start justify-between overflow-hidden">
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
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/30 pointer-events-none" />
            </>
          )}

          {/* Subtle Ambient Glow */}
          {!customBannerUrl && (
            <>
              <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none -mr-16 -mt-16" />
              <div className="absolute bottom-0 left-1/3 w-40 h-40 bg-teal-300/10 rounded-full blur-xl pointer-events-none" />
            </>
          )}

          <div className="relative z-10 flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-black/30 backdrop-blur-xs text-white text-[11px] font-mono tracking-wider font-semibold border border-white/15">
              {lang === 'bn' ? 'কন্ট্রিবিউটর চ্যানেল' : 'Creator Channel'}
            </span>
          </div>

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="relative z-10 w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 text-white backdrop-blur-xs flex items-center justify-center transition-colors border border-white/15"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* ========================================================================= */}
        {/* 2. CHANNEL IDENTITY HEADER (Avatar, Handle, Stats, Bio) */}
        {/* ========================================================================= */}
        <div className="px-5 sm:px-8 pb-5 pt-0 border-b border-[var(--line)] shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-14 sm:-mt-16 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              {/* Circular Avatar with Layered White Border */}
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

              {/* Creator Name & Handles */}
              <div className="flex flex-col text-center sm:text-left min-w-0 pb-1">
                <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <h3 id="channel-profile-title" className="text-xl sm:text-2xl font-bold font-display text-[var(--ink)] tracking-tight">
                    {displayName}
                  </h3>

                  {/* Verified Contributor Checkmark */}
                  <span
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] shadow-2xs"
                    title={lang === 'bn' ? 'যাচাইকৃত কন্ট্রিবিউটর' : 'Verified Contributor'}
                  >
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                    </svg>
                  </span>
                </div>

                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs font-mono text-[var(--muted)] mt-0.5">
                  <span className="font-semibold text-[var(--brand)]">
                    @{profile?.username || 'contributor'}
                  </span>
                  <span>·</span>
                  <span>
                    {formatNumber(books.length)} {lang === 'bn' ? 'টি বই' : 'books'}
                  </span>
                  <span>·</span>
                  <span>
                    {formatNumber(totalDownloads)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                  </span>
                </div>
              </div>
            </div>

            {/* Member Tenure Badge */}
            {profile?.created_at && (
              <div className="text-center sm:text-right shrink-0">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] text-xs text-[var(--muted)] font-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--ok)]" />
                  <span>
                    {lang === 'bn' ? 'যুক্ত হয়েছেন: ' : 'Joined: '}
                    {formatDate(profile.created_at)}
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* Bio / Description */}
          {profile?.bio && (
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-3 leading-relaxed max-w-2xl text-center sm:text-left">
              {profile.bio}
            </p>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 3. YOUTUBE-STYLE CATALOG / UPLOADS SHOWCASE */}
        {/* ========================================================================= */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h4 className="text-base sm:text-lg font-bold font-display text-[var(--ink)]">
                {lang === 'bn' ? 'অবদানকৃত বইসমূহ' : 'Contributed Catalog'}
              </h4>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[var(--brand)]/10 text-[var(--brand)]">
                {formatNumber(books.length)}
              </span>
            </div>

            {/* Quick search if creator has multiple books */}
            {books.length > 4 && (
              <div className="w-full sm:w-64">
                <input
                  type="text"
                  placeholder={lang === 'bn' ? 'এই চ্যানেলের বই খুঁজুন...' : 'Search this catalog...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-xs text-[var(--ink)] focus:outline-hidden focus:border-[var(--brand)]"
                />
              </div>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-[var(--surface-subtle)] animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/20 text-center text-xs sm:text-sm text-red-700 dark:text-red-300">
              <p>{error}</p>
              <button
                type="button"
                onClick={fetchProfileAndBooks}
                className="mt-2 text-xs font-bold underline hover:opacity-80"
              >
                {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
              </button>
            </div>
          ) : filteredBooks.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--line)] text-center text-xs sm:text-sm text-[var(--muted)] flex flex-col items-center gap-2">
              <svg className="w-8 h-8 text-[var(--muted)] opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
              <p>
                {searchQuery
                  ? (lang === 'bn' ? 'এই নামে কোনো বই পাওয়া যায়নি।' : 'No volumes match your search.')
                  : (lang === 'bn' ? 'এই কন্ট্রিবিউটরের বর্তমানে কোনো অনুমোদিত বই নেই।' : 'No approved volumes contributed yet.')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {filteredBooks.map((book) => {
                const bookInitial = book.title?.trim().charAt(0) || 'ব';
                return (
                  <div
                    key={book.id}
                    onClick={() => {
                      onClose();
                      onSelectBook(book);
                    }}
                    className="p-3.5 rounded-2xl bg-[var(--surface-subtle)] hover:bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] flex items-center justify-between gap-3.5 cursor-pointer transition-all shadow-2xs group hover:scale-[1.01]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Mini Book Cover */}
                      <div className="w-12 h-16 rounded-lg overflow-hidden bg-[var(--line)] shrink-0 border border-[var(--line)] book-spine-effect">
                        {book.cover_url ? (
                          <img
                            src={book.cover_url}
                            alt={book.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-[#1A2E2B] to-[#0A1413] text-[#8CE0D6] flex items-center justify-center font-display font-bold text-base">
                            {bookInitial}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-[10px] font-mono font-bold text-[var(--brand)] uppercase tracking-wider">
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
                        <div className="flex items-center gap-2 mt-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                          <span>{formatNumber(book.download_count || 0)} {lang === 'bn' ? 'পাঠক' : 'downloads'}</span>
                          <span>·</span>
                          <span>{(book.size_bytes / (1024 * 1024)).toFixed(1)} MB</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-xs font-semibold text-[var(--brand)] shrink-0 group-hover:translate-x-0.5 transition-transform">
                      <span className="hidden sm:inline-block">{lang === 'bn' ? 'পড়ুন' : 'Read'}</span>
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 5l7 7-7 7" />
                      </svg>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
