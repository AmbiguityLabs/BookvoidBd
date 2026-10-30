import React, { useState, useEffect, useCallback } from 'react';
import type { Bookmark, Book, HistoryItem } from '../../types';
import { getBookmarks, getMyUploads, getUserHistory, clearUserHistory } from '../../api/supabase';
import { requestPdfTicket, WorkerApiError } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard } from '../ui/BookCard';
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
      alert(err?.message || (lang === 'bn' ? 'ইতিহাস মুছতে সমস্যা হয়েছে।' : 'Could not clear history.'));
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
        <div className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--brand)] px-4 py-3 rounded-2xl shadow-elevated flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <span className="w-2 h-2 rounded-full bg-[var(--brand)]" />
          <span className="text-xs sm:text-sm font-medium">{downloadToast}</span>
        </div>
      )}

      {/* Screen Title */}
      <div className="flex flex-col gap-1 border-b border-[var(--line)] pb-4">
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
        <div className="p-10 rounded-3xl bg-[var(--surface)] border border-[var(--line)] text-center flex flex-col items-center justify-center gap-4 max-w-lg mx-auto shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center text-2xl">
            🔖
          </div>
          <div>
            <h3 className="text-lg font-display font-bold text-[var(--ink)]">
              {lang === 'bn' ? 'লাইব্রেরি দেখতে লগইন করুন' : 'Sign in to access your library'}
            </h3>
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-1">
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
          <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl w-fit">
            <button
              onClick={() => setActiveTab('bookmarks')}
              className={`min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'bookmarks'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.library.bookmarks} ({formatNumber(bookmarks.length)})
            </button>
            <button
              onClick={() => setActiveTab('uploads')}
              className={`min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'uploads'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {lang === 'bn' ? 'আমার অবদান' : 'My Contributions'} ({formatNumber(myUploads.length)})
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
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
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {historyItems.map((item) => {
                    const bk = item.book;
                    if (!bk) return null;
                    const actionLabel = item.action === 'download'
                      ? (lang === 'bn' ? 'ডাউনলোড করা হয়েছে' : 'Downloaded')
                      : (lang === 'bn' ? 'পড়া হয়েছে' : 'Read');

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectBook(bk)}
                        className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs hover:border-[var(--brand)] transition-colors cursor-pointer touch-press"
                      >
                        <div className="w-14 h-20 rounded-xl bg-[var(--surface-subtle)] text-[var(--brand)] border border-[var(--line)] flex items-center justify-center font-bold font-serif text-xl shrink-0 overflow-hidden shadow-2xs">
                          {bk.cover_url ? (
                            <img src={bk.cover_url} alt={bk.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : (
                            bk.title.charAt(0)
                          )}
                        </div>
                        <div className="flex flex-col flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[10px] font-mono font-medium text-[var(--muted)] uppercase truncate">
                              {bk.category || 'General'}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-[var(--surface-subtle)] text-[var(--ink)] shrink-0 font-mono">
                              {actionLabel}
                            </span>
                          </div>
                          <h4 className="text-sm font-semibold text-[var(--ink)] truncate">
                            {bk.title}
                          </h4>
                          <p className="text-xs text-[var(--muted)] truncate">
                            {bk.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}
                          </p>
                          <div className="flex items-center justify-between text-xs mt-2 pt-1.5 border-t border-[var(--line)]">
                            <span className="text-[11px] text-[var(--text-muted)] font-mono">
                              {formatDate(item.created_at)}
                            </span>
                            <span className="text-xs font-semibold text-[var(--brand)]">
                              {lang === 'bn' ? 'বিস্তারিত →' : 'Details →'}
                            </span>
                          </div>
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
              <div className="flex items-center justify-between">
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
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {myUploads.map((b) => {
                    const statusConfig = {
                      pending: {
                        label: lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending Review',
                        badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
                      },
                      approved: {
                        label: lang === 'bn' ? 'অনুমোদিত' : 'Approved',
                        badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
                      },
                      rejected: {
                        label: lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected',
                        badge: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30',
                      },
                      removed: {
                        label: lang === 'bn' ? 'অপসারিত' : 'Removed',
                        badge: 'bg-neutral-500/10 text-neutral-700 dark:text-neutral-400 border-neutral-500/30',
                      },
                    }[b.status] || {
                      label: b.status,
                      badge: 'bg-neutral-500/10 text-neutral-700 border-neutral-500/30',
                    };

                    return (
                      <div
                        key={b.id}
                        className="p-4 sm:p-5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] flex flex-col justify-between gap-3 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex flex-col min-w-0">
                            <span className="text-[10px] font-mono text-[var(--muted)] uppercase">
                              {b.category || 'General'}
                            </span>
                            <h3 className="text-base font-semibold text-[var(--ink)] leading-snug mt-0.5">
                              {b.title}
                            </h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">
                              {b.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}
                            </p>
                          </div>

                          <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border shrink-0 ${statusConfig.badge}`}>
                            {statusConfig.label}
                          </span>
                        </div>

                        {b.reject_reason && (
                          <div className="p-2.5 rounded-xl bg-[var(--danger-bg)] text-[var(--danger)] text-xs">
                            <span className="font-semibold">{lang === 'bn' ? 'কারণ:' : 'Reason:'}</span> {b.reject_reason}
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs text-[var(--muted)] pt-2 border-t border-[var(--line)]">
                          <span className="font-mono text-[11px]">{formatFileSize(b.size_bytes)}</span>
                          {b.status === 'approved' && (
                            <button
                              onClick={() => onSelectBook(b)}
                              className="font-semibold text-[var(--brand)] hover:underline"
                            >
                              {lang === 'bn' ? 'বইয়ের পাতা দেখুন →' : 'View in catalog →'}
                            </button>
                          )}
                        </div>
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
