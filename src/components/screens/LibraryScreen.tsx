import React, { useState, useEffect, useCallback } from 'react';
import type { Bookmark, Book, HistoryItem } from '../../types';
import { getBookmarks, getMyUploads, getUserHistory, clearUserHistory } from '../../api/supabase';
import { requestPdfTicket, WorkerApiError } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { EmptyState, BookListSkeleton } from '../ui/States';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useToast } from '../../utils/useToast';

interface LibraryScreenProps {
  onSelectBook: (book: Book) => void;
  onNavigateToBrowse: () => void;
}

type LibraryTab = 'bookmarks' | 'uploads' | 'history';

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  onSelectBook,
  onNavigateToBrowse,
}) => {
  const { user, token, openAuthModal } = useAuth();
  const { t, formatNumber, formatFileSize, formatDate, lang } = useI18n();

  const [activeTab, setActiveTab] = useState<LibraryTab>('bookmarks');
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [myUploads, setMyUploads] = useState<Book[]>([]);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloadingBookId, setDownloadingBookId] = useState<string | null>(null);
  const [downloadToast, showDownloadToast] = useToast(3000);

  // Clear History Modal
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);

  const uid = user?.id;

  const loadLibraryData = useCallback(async () => {
    if (!uid) {
      setBookmarks([]);
      setMyUploads([]);
      setHistoryItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [bms, uploads, history] = await Promise.all([
        getBookmarks(uid),
        getMyUploads(uid),
        getUserHistory(uid),
      ]);
      setBookmarks(bms);
      setMyUploads(uploads);
      setHistoryItems(history);
    } catch (err) {
      console.warn('Error loading library data:', err);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    loadLibraryData();

    const handleRefetch = () => {
      loadLibraryData();
    };

    window.addEventListener('ebookbd:books_changed', handleRefetch);

    return () => {
      window.removeEventListener('ebookbd:books_changed', handleRefetch);
    };
  }, [loadLibraryData]);

  const handleClearHistory = async () => {
    if (!user) return;
    try {
      await clearUserHistory(user.id);
      setHistoryItems([]);
      setIsClearModalOpen(false);
      showDownloadToast(lang === 'bn' ? 'পঠন ইতিহাস সফলভাবে মুছে ফেলা হয়েছে।' : 'Reading history cleared successfully.', 3000);
    } catch (err: any) {
      setIsClearModalOpen(false);
      showDownloadToast(err?.message || (lang === 'bn' ? 'ইতিহাস মুছতে সমস্যা হয়েছে।' : 'Could not clear history.'), 4000);
    }
  };

  const handleDirectDownload = async (book: Book, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user || !token) {
      openAuthModal('signin');
      return;
    }
    if (downloadingBookId) return;

    try {
      setDownloadingBookId(book.id);
      showDownloadToast(lang === 'bn' ? 'নিরাপদ ডাউনলোড লিংক তৈরি হচ্ছে...' : 'Generating secure download link...');

      const turnstileToken = await getTurnstileToken();
      const ticketUrl = await requestPdfTicket(book.id, 'download', token, turnstileToken);

      showDownloadToast(lang === 'bn' ? 'ডাউনলোড শুরু হচ্ছে...' : 'Starting download...', 4000);

      const a = document.createElement('a');
      a.href = ticketUrl;
      a.setAttribute('download', `${book.title || 'book'}.pdf`);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err: any) {
      console.error('Download ticket failure:', err);
      let errMsg = lang === 'bn' ? 'ডাউনলোড করতে সাময়িক সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' : 'Unable to download file. Please try again shortly.';
      if (err instanceof WorkerApiError && err.detail && !/worker|storage|502|cloudflare|supabase|database/i.test(err.detail)) {
        errMsg = err.detail;
      }
      showDownloadToast(errMsg, 5000);
    } finally {
      setDownloadingBookId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Toast Alert */}
      {downloadToast && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-3 rounded-xl shadow-elevated flex items-center gap-2.5 animate-fade-in"
        >
          <span className="text-xs sm:text-sm font-medium">{downloadToast}</span>
        </div>
      )}

      {/* Screen Title */}
      <div className="flex flex-col gap-1 border-b border-[var(--line)] pb-5">
        <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
          {t.library.title}
        </h1>
        <p className="text-xs sm:text-sm text-[var(--muted)]">
          {lang === 'bn'
            ? 'আপনার সংরক্ষিত বুকমার্ক, আপলোড করা বই এবং পঠন ইতিহাস'
            : 'Your saved bookmarks, contributed books, and reading activity'}
        </p>
      </div>

      {!user ? (
        <div className="p-8 sm:p-10 rounded-2xl bg-[var(--surface)] border border-[var(--line)] text-center flex flex-col items-center justify-center gap-4 max-w-lg mx-auto my-4">
          <div className="w-12 h-12 rounded-xl bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
            </svg>
          </div>
          <div>
            <h3 className="text-lg font-display font-bold text-[var(--ink)]">
              {lang === 'bn' ? 'লাইব্রেরি দেখতে লগইন করুন' : 'Sign in to access your library'}
            </h3>
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-1.5 leading-relaxed">
              {lang === 'bn'
                ? 'বই বুকমার্ক করতে, পড়ার অগ্রগতি সংরক্ষণ করতে এবং আপলোড ট্র্যাক করতে লগইন প্রয়োজন।'
                : 'Save bookmarks, track downloaded volumes, and manage your contributions across all your devices.'}
            </p>
          </div>
          <Button variant="primary" size="md" onClick={() => openAuthModal('signin')}>
            {t.profile.login}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Segmented Shelves / Tabs */}
          <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl w-fit max-w-full overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('bookmarks')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                activeTab === 'bookmarks'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.library.bookmarks} ({formatNumber(bookmarks.length)})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('uploads')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                activeTab === 'uploads'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {lang === 'bn' ? 'আমার অবদান' : 'My Contributions'} ({formatNumber(myUploads.length)})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.library.history} ({formatNumber(historyItems.length)})
            </button>
          </div>

          {/* Bookmarks Shelf Content */}
          {activeTab === 'bookmarks' && (
            <div>
              {loading ? (
                <BookListSkeleton
                  count={4}
                  label={lang === 'bn' ? 'সংরক্ষিত গ্রন্থমালা লোড হচ্ছে...' : 'Loading bookmarks...'}
                />
              ) : bookmarks.length === 0 ? (
                <EmptyState
                  title={t.library.noBookmarks}
                  description={t.library.noBookmarksDesc}
                  actionLabel={t.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6 items-start">
                  {bookmarks.filter((b) => Boolean(b.book)).map((b) => (
                    <BookCard
                      key={b.book_id}
                      book={b.book!}
                      onClick={onSelectBook}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* History Tab Content */}
          {activeTab === 'history' && (
            <div className="flex flex-col gap-4">
              {historyItems.length > 0 && (
                <div className="flex justify-between items-center">
                  <p className="text-xs text-[var(--muted)]">
                    {lang === 'bn' ? 'আপনার সাম্প্রতিক পাঠ্য ও ডাউনলোডের বিবরণ:' : 'Your recent downloads and reads:'}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsClearModalOpen(true)}
                  >
                    {t.library.clearHistory}
                  </Button>
                </div>
              )}

              {loading ? (
                <BookListSkeleton
                  count={3}
                  label={lang === 'bn' ? 'পড়ার ইতিহাস লোড হচ্ছে...' : 'Loading reading history...'}
                />
              ) : historyItems.length === 0 ? (
                <EmptyState
                  title={t.library.noHistory}
                  description={t.library.noHistoryDesc}
                  actionLabel={t.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] divide-y divide-[var(--line)] overflow-hidden">
                  {historyItems.map((item) => {
                    const bk = item.book;
                    if (!bk) return null;
                    const actionLabel = item.action === 'download'
                      ? (lang === 'bn' ? 'ডাউনলোড' : 'Downloaded')
                      : (lang === 'bn' ? 'পঠিত' : 'Read');

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectBook(bk)}
                        className="flex items-center gap-4 p-4 hover:bg-[var(--surface-subtle)]/50 transition-colors cursor-pointer"
                      >
                        <div className="w-12 aspect-[2/3] rounded-md overflow-hidden border border-[var(--line)] book-spine-effect shrink-0">
                          <BookCoverVisual book={bk} size="sm" />
                        </div>
                        <div className="flex flex-col flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums">
                            <span className="truncate">{bk.category || (lang === 'bn' ? 'সাধারণ' : 'General')}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--brand)] font-medium shrink-0">{actionLabel}</span>
                          </div>
                          <h4 className="text-sm sm:text-base font-display font-bold text-[var(--ink)] truncate mt-0.5">
                            {bk.title}
                          </h4>
                          <p className="text-xs text-[var(--muted)] truncate">
                            {bk.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0 text-right">
                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {formatDate(item.created_at)}
                          </span>
                          <span className="text-xs font-semibold text-[var(--brand)]">
                            {lang === 'bn' ? 'বিস্তারিত →' : 'Details →'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* My Contributions Tab Content */}
          {activeTab === 'uploads' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs sm:text-sm text-[var(--muted)]">
                  {lang === 'bn'
                    ? 'আপনার আপলোডকৃত সকল বই এবং সেগুলোর বর্তমান অনুমোদনের অবস্থা:'
                    : 'All volumes you have submitted and their current moderation status:'}
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => { window.location.hash = '#/upload'; }}
                >
                  + {t.upload.title}
                </Button>
              </div>

              {loading ? (
                <BookListSkeleton
                  count={4}
                  label={lang === 'bn' ? 'আপনার আপলোডসমূহ লোড হচ্ছে...' : 'Loading your contributed volumes...'}
                />
              ) : myUploads.length === 0 ? (
                <EmptyState
                  title={lang === 'bn' ? 'কোনো আপলোড পাওয়া যায়নি' : 'No uploads found'}
                  description={lang === 'bn' ? 'আপনি এখনো কোনো বই আপলোড করেননি।' : 'You have not uploaded any volumes to the library yet.'}
                  actionLabel={t.upload.title}
                  onAction={() => { window.location.hash = '#/upload'; }}
                />
              ) : (
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] divide-y divide-[var(--line)] overflow-hidden">
                  {myUploads.map((b) => {
                    const statusConfig = {
                      pending: {
                        label: lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending Review',
                        tone: 'text-amber-700 dark:text-amber-400',
                      },
                      approved: {
                        label: lang === 'bn' ? 'অনুমোদিত' : 'Approved',
                        tone: 'text-[var(--ok)]',
                      },
                      rejected: {
                        label: lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected',
                        tone: 'text-[var(--danger)]',
                      },
                      removed: {
                        label: lang === 'bn' ? 'অপসারিত' : 'Removed',
                        tone: 'text-[var(--muted)]',
                      },
                    }[b.status] || {
                      label: b.status,
                      tone: 'text-[var(--muted)]',
                    };

                    return (
                      <div
                        key={b.id}
                        className="p-4 sm:p-5 flex flex-col gap-3"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-start gap-3.5 min-w-0 flex-1">
                            <div className="w-11 aspect-[2/3] rounded-md overflow-hidden border border-[var(--line)] book-spine-effect shrink-0">
                              <BookCoverVisual book={b} size="sm" />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums flex-wrap">
                                <span>{b.category || (lang === 'bn' ? 'সাধারণ' : 'General')}</span>
                                <span aria-hidden="true">·</span>
                                <span className={`font-semibold ${statusConfig.tone}`}>{statusConfig.label}</span>
                                <span aria-hidden="true">·</span>
                                <span>{formatFileSize(b.size_bytes)}</span>
                              </div>
                              <h3 className="text-base font-display font-bold text-[var(--ink)] leading-snug mt-0.5">
                                {b.title}
                              </h3>
                              <p className="text-xs text-[var(--muted)] mt-0.5">
                                {b.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}
                              </p>
                            </div>
                          </div>

                          {b.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => onSelectBook(b)}
                              className="text-xs font-semibold text-[var(--brand)] hover:underline shrink-0 whitespace-nowrap cursor-pointer"
                            >
                              {lang === 'bn' ? 'বইয়ের পাতা →' : 'View book →'}
                            </button>
                          )}
                        </div>

                        {b.reject_reason && (
                          <div className="p-3 rounded-xl bg-[var(--danger-bg)] text-[var(--danger)] text-xs">
                            <span className="font-semibold">{lang === 'bn' ? 'কারণ:' : 'Reason:'}</span> {b.reject_reason}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Clear History Confirmation Modal */}
      <Modal
        isOpen={isClearModalOpen}
        onClose={() => setIsClearModalOpen(false)}
        title={t.library.clearHistory}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-[var(--ink)]">
            {t.library.confirmClearHistory}
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setIsClearModalOpen(false)}>
              {t.states.cancel}
            </Button>
            <Button variant="danger" onClick={handleClearHistory}>
              {t.library.clearHistory}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
