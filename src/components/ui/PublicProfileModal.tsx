/**
 * PublicProfileModal
 * Displays a contributor's public profile and their approved library submissions.
 * Conforms to zero-pill discipline, WCAG AA, and mobile-first design.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Modal } from './Modal';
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

  const fetchProfileAndBooks = useCallback(async () => {
    if (!uploaderId) return;

    setLoading(true);
    setError(null);
    setAvatarFailed(false);

    try {
      const [profileData, uploaderBooks] = await Promise.all([
        getPublicProfile(uploaderId),
        getPublicUploaderBooks(uploaderId),
      ]);

      setProfile(
        profileData || {
          id: uploaderId,
          display_name: uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor'),
          avatar_url: null,
          created_at: new Date().toISOString(),
        }
      );
      setBooks(uploaderBooks);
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
      fetchProfileAndBooks();
    } else {
      setProfile(null);
      setBooks([]);
      setError(null);
    }
  }, [isOpen, uploaderId, fetchProfileAndBooks]);

  const displayName = profile?.display_name || uploaderNameFallback || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor');
  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'ব';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={lang === 'bn' ? 'কন্ট্রিবিউটর প্রোফাইল' : 'Contributor Profile'}
      maxWidth="lg"
    >
      <div className="flex flex-col gap-6">
        {loading ? (
          <div className="flex flex-col gap-4 animate-pulse">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-[var(--line)]" />
              <div className="flex flex-col gap-2 flex-1">
                <div className="w-36 h-5 bg-[var(--line)] rounded-md" />
                <div className="w-24 h-3.5 bg-[var(--line)] rounded-md" />
              </div>
            </div>
            <div className="h-24 bg-[var(--line)] rounded-xl" />
          </div>
        ) : error ? (
          <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 text-red-700 dark:text-red-300 text-sm flex flex-col items-center gap-2 text-center">
            <p>{error}</p>
            <button
              onClick={fetchProfileAndBooks}
              className="px-3 py-1 text-xs font-semibold rounded-lg bg-red-100 dark:bg-red-900/50 hover:opacity-90"
            >
              {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        ) : profile ? (
          <>
            {/* Header: Contributor Card */}
            <div className="flex items-start gap-4 p-4 rounded-2xl bg-[var(--bg)] border border-[var(--line)]">
              {profile.avatar_url && !avatarFailed ? (
                <img
                  src={profile.avatar_url}
                  alt={displayName}
                  onError={() => setAvatarFailed(true)}
                  className="w-16 h-16 rounded-2xl object-cover border border-[var(--line)] shrink-0 shadow-xs"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-16 h-16 rounded-2xl bg-[var(--brand)] text-[var(--brand-ink)] font-bold text-2xl font-serif flex items-center justify-center shrink-0 shadow-xs select-none"
                >
                  {initialLetter}
                </div>
              )}

              <div className="flex flex-col min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-lg font-bold text-[var(--ink)] font-serif truncate">
                    {displayName}
                  </h4>
                  <span className="text-[11px] font-medium text-[var(--muted)]">
                    · {lang === 'bn' ? 'কন্ট্রিবিউটর' : 'Contributor'}
                  </span>
                </div>

                {profile.username && (
                  <p className="text-xs text-[var(--muted)] font-mono mt-0.5">
                    @{profile.username}
                  </p>
                )}

                {profile.bio && (
                  <p className="text-xs sm:text-sm text-[var(--muted)] mt-2 leading-relaxed">
                    {profile.bio}
                  </p>
                )}

                <div className="flex items-center gap-3 text-xs text-[var(--muted)] mt-3 pt-2.5 border-t border-[var(--line)]">
                  <span>
                    {lang === 'bn' ? 'অনুমোদিত বই: ' : 'Approved Volumes: '}
                    <strong className="text-[var(--ink)] font-mono">{formatNumber(books.length)}</strong>
                  </span>
                  {profile.created_at && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {lang === 'bn' ? 'যুক্ত হয়েছেন ' : 'Joined '}
                        {formatDate(profile.created_at)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Approved Books Section */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h5 className="text-sm font-bold text-[var(--ink)] font-serif">
                  {lang === 'bn' ? 'অবদানকৃত অনুমোদিত বইসমূহ' : 'Contributed Volumes'}
                </h5>
                <span className="text-xs font-mono text-[var(--muted)]">
                  {formatNumber(books.length)} {lang === 'bn' ? 'টি বই' : 'books'}
                </span>
              </div>

              {books.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[var(--bg)] border border-[var(--line)] text-center text-[var(--muted)] text-xs sm:text-sm">
                  {lang === 'bn'
                    ? 'এই কন্ট্রিবিউটরের এখনো কোনো অনুমোদিত বই নেই।'
                    : 'No approved volumes contributed yet by this user.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
                  {books.map((book) => {
                    const bookInitial = book.title?.trim().charAt(0) || 'ব';
                    return (
                      <div
                        key={book.id}
                        onClick={() => {
                          onClose();
                          onSelectBook(book);
                        }}
                        className="p-3 rounded-xl bg-[var(--surface)] hover:bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--brand)] flex items-center gap-3.5 cursor-pointer transition-colors shadow-2xs group"
                      >
                        {/* Book Cover Thumbnail */}
                        {book.cover_url ? (
                          <img
                            src={book.cover_url}
                            alt={book.title}
                            className="w-11 h-15 rounded-md object-cover border border-[var(--line)] shrink-0 shadow-xs"
                          />
                        ) : (
                          <div className="w-11 h-15 rounded-md bg-[var(--brand)]/10 text-[var(--brand)] font-serif font-bold text-base flex items-center justify-center shrink-0 border border-[var(--brand)]/20 shadow-xs">
                            {bookInitial}
                          </div>
                        )}

                        <div className="flex flex-col min-w-0 flex-1">
                          <h6 className="text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                            {book.title}
                          </h6>
                          {book.author && (
                            <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                              {book.author}
                            </p>
                          )}
                          <div className="flex items-center gap-2 text-[11px] text-[var(--muted)] mt-1.5 font-mono">
                            {book.category && (
                              <span className="text-[var(--brand)] font-medium">{book.category}</span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{formatNumber(book.download_count || 0)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}</span>
                          </div>
                        </div>

                        <svg
                          className="w-4 h-4 text-[var(--muted)] group-hover:translate-x-0.5 group-hover:text-[var(--brand)] transition-all shrink-0"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
};
