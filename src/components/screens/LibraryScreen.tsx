import React, { useState, useEffect, useCallback } from 'react';
import type { Bookmark, Book, HistoryItem } from '../../types';
import { getBookmarks, getMyUploads, getUserHistory, clearUserHistory } from '../../api/supabase';
import { requestPdfTicket, WorkerApiError } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { BookCard } from '../ui/BookCard';
import { EmptyState, BookListSkeleton } from '../ui/States';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { bn, formatNumber, formatFileSize, formatDate } from '../../i18n/bn';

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
  const { bengaliDigits } = useTheme();

  const [activeTab, setActiveTab] = useState<LibraryTab>('bookmarks');
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [myUploads, setMyUploads] = useState<Book[]>([]);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloadingBookId, setDownloadingBookId] = useState<string | null>(null);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);

  // Clear History Modal
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);

  const loadLibraryData = useCallback(async () => {
    if (!user) {
      setBookmarks([]);
      setMyUploads([]);
      setHistoryItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [bms, uploads, history] = await Promise.all([
        getBookmarks(user.id),
        getMyUploads(user.id),
        getUserHistory(user.id),
      ]);
      setBookmarks(bms);
      setMyUploads(uploads);
      setHistoryItems(history);
    } catch (err) {
      console.error('Error loading library data:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadLibraryData();

    const handleRefetch = () => {
      loadLibraryData();
    };

    window.addEventListener('ebookbd:books_changed', handleRefetch);
    window.addEventListener('focus', handleRefetch);

    return () => {
      window.removeEventListener('ebookbd:books_changed', handleRefetch);
      window.removeEventListener('focus', handleRefetch);
    };
  }, [loadLibraryData]);

  const handleClearHistory = async () => {
    if (user) {
      await clearUserHistory(user.id);
      setHistoryItems([]);
    }
    setIsClearModalOpen(false);
  };

  const handleDownloadBook = async (book: Book) => {
    if (downloadingBookId) return;
    if (!user || !token) {
      openAuthModal('signin');
      return;
    }

    setDownloadingBookId(book.id);
    setDownloadToast('Processing...');

    try {
      const turnstileToken = await getTurnstileToken('download');
      const downloadUrl = await requestPdfTicket(book.id, 'download', token, turnstileToken);

      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${book.title}.pdf`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setDownloadToast('ডাউনলোড শুরু হয়েছে...');
      setTimeout(() => setDownloadToast(null), 2500);
    } catch (err: any) {
      console.warn('Download ticket notice:', err?.detail || err?.message || err);
      let msg = err.detail || err.message || 'ডাউনলোড করতে সমস্যা দেখা দিয়েছে।';
      if (err instanceof WorkerApiError) {
        if (err.status === 401) {
          msg = 'ডাউনলোড করার জন্য প্রথমে লগইন করুন।';
          openAuthModal('signin');
        } else if (
          err.status === 403 ||
          err.status === 400 ||
          (err.detail && err.detail.includes('বট')) ||
          (err.message && err.message.includes('বট'))
        ) {
          msg = 'ভেরিফিকেশন ব্যর্থ হয়েছে (Turnstile), আবার চেষ্টা করুন।';
        } else if (err.status === 429) {
          msg = 'দৈনিক সীমা শেষ হয়ে গেছে, অনুগ্রহ করে কিছুক্ষণ পর বা আগামীকাল চেষ্টা করুন।';
        }
      }
      setDownloadToast(msg);
      setTimeout(() => setDownloadToast(null), 4000);
    } finally {
      setDownloadingBookId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-12 flex flex-col gap-6 relative">
      {/* Toast Notice */}
      {downloadToast && (
        <div
          role="status"
          className="fixed top-20 right-4 sm:right-8 z-50 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in slide-in-from-top-2"
        >
          {downloadToast}
        </div>
      )}

      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink)] tracking-tight">
            {bn.library.title}
          </h1>
        </div>

        {/* Segmented Control Tabs */}
        {user && (
          <div className="flex items-center gap-1 p-1 bg-neutral-200/70 dark:bg-neutral-800/80 rounded-xl select-none overflow-x-auto">
            <button
              onClick={() => setActiveTab('bookmarks')}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'bookmarks'
                  ? 'bg-white text-[var(--ink)] dark:bg-neutral-900 shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {bn.library.bookmarks} ({formatNumber(bookmarks.length, bengaliDigits)})
            </button>
            <button
              onClick={() => setActiveTab('uploads')}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'uploads'
                  ? 'bg-white text-[var(--ink)] dark:bg-neutral-900 shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              আমার আপলোড ({formatNumber(myUploads.length, bengaliDigits)})
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'history'
                  ? 'bg-white text-[var(--ink)] dark:bg-neutral-900 shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              ইতিহাস ({formatNumber(historyItems.length, bengaliDigits)})
            </button>
          </div>
        )}
      </div>

      {!user ? (
        <div className="p-8 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col items-center text-center gap-4 my-4">
          <div className="w-14 h-14 rounded-full bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 text-[var(--brand)] flex items-center justify-center">
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
            </svg>
          </div>
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">
              ব্যক্তিগত লাইব্রেরি ব্যবহারের জন্য লগইন করুন
            </h2>
            <p className="text-xs text-[var(--muted)] max-w-md mt-1 leading-relaxed">
              আপনার সংরক্ষিত বুকমার্ক, ডাউনলোড ইতিহাস এবং আপলোডকৃত বইগুলোর অবস্থা সরাসরি দেখতে আপনার অ্যাকাউন্টে সাইন ইন করুন।
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={() => openAuthModal('signin')}
          >
            লগইন / নিবন্ধন করুন
          </Button>
        </div>
      ) : (
        <>
          {/* Bookmarks Tab Content */}
          {activeTab === 'bookmarks' && (
            <div>
              {loading ? (
                <BookListSkeleton count={4} />
              ) : bookmarks.length === 0 ? (
                <EmptyState
                  title={bn.library.noBookmarks}
                  description={bn.library.noBookmarksDesc}
                  actionText={bn.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                  {bookmarks.map((bm) =>
                    bm.book ? (
                      <BookCard key={bm.book_id} book={bm.book} onClick={onSelectBook} />
                    ) : null
                  )}
                </div>
              )}
            </div>
          )}

          {/* History Tab Content (Downloads & Views) */}
          {activeTab === 'history' && (
            <div className="flex flex-col gap-4">
              {historyItems.length > 0 && (
                <div className="flex justify-between items-center">
                  <p className="text-xs text-[var(--muted)]">
                    আপনার সাম্প্রতিক বই দর্শন ও ডাউনলোডের বিবরণ:
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsClearModalOpen(true)}
                  >
                    {bn.library.clearHistory}
                  </Button>
                </div>
              )}

              {loading ? (
                <BookListSkeleton count={3} />
              ) : historyItems.length === 0 ? (
                <EmptyState
                  title="কোনো ইতিহাস নেই"
                  description="আপনি এখনো কোনো বই ডাউনলোড বা দর্শন করেননি।"
                  actionText={bn.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {historyItems.map((item) => {
                    const bk = item.book;
                    if (!bk) return null;
                    const actionLabel = item.action === 'download' ? 'ডাউনলোড করা হয়েছে' : 'দেখা হয়েছে';
                    const actionColor = item.action === 'download'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300';

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectBook(bk)}
                        className="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-xs hover:border-[var(--brand)] transition-colors cursor-pointer"
                      >
                        <div className="w-14 h-20 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center font-bold font-serif text-xl shrink-0 overflow-hidden">
                          {bk.cover_url ? (
                            <img src={bk.cover_url} alt={bk.title} className="w-full h-full object-cover" />
                          ) : (
                            bk.title.charAt(0)
                          )}
                        </div>
                        <div className="flex flex-col flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1 mb-0.5">
                            <span className="text-[11px] text-[var(--brand)] font-medium truncate">
                              {bk.category || 'সাধারণ'}
                            </span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${actionColor} shrink-0`}>
                              {actionLabel}
                            </span>
                          </div>
                          <h4 className="text-sm font-semibold text-[var(--ink)] truncate">
                            {bk.title}
                          </h4>
                          <p className="text-xs text-[var(--muted)] truncate">
                            {bk.author || 'অজ্ঞাত'}
                          </p>
                          <div className="flex items-center justify-between text-xs mt-2 pt-1.5 border-t border-[var(--line)]">
                            <span className="text-[11px] text-[var(--muted)] tabular-nums">
                              {formatDate(item.created_at)}
                            </span>
                            <span className="text-xs font-medium text-[var(--brand)]">
                              বিস্তারিত →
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

          {/* My Uploads Tab Content */}
          {activeTab === 'uploads' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <p className="text-xs sm:text-sm text-[var(--muted)]">
                  আপনার আপলোডকৃত সকল বই এবং সেগুলোর বর্তমান অনুমোদনের অবস্থা নিচে প্রদর্শিত হচ্ছে:
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => { window.location.hash = '#/upload'; }}
                >
                  + নতুন বই আপলোড
                </Button>
              </div>

              {loading ? (
                <BookListSkeleton count={4} />
              ) : myUploads.length === 0 ? (
                <EmptyState
                  title="কোনো আপলোড পাওয়া যায়নি"
                  description="আপনি এখনো কোনো বই আপলোড করেননি।"
                  actionText="বই আপলোড করুন"
                  onAction={() => { window.location.hash = '#/upload'; }}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {myUploads.map((book) => {
                    const statusConfig = {
                      pending: {
                        label: 'অপেক্ষমাণ (Pending)',
                        classes: 'bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300 dark:border-amber-800',
                        dot: 'bg-amber-500 animate-pulse',
                      },
                      approved: {
                        label: 'অনুমোদিত (Approved)',
                        classes: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
                        dot: 'bg-emerald-500',
                      },
                      rejected: {
                        label: 'প্রত্যাখ্যাত (Rejected)',
                        classes: 'bg-red-100 text-red-900 dark:bg-red-950/80 dark:text-red-300 border-red-300 dark:border-red-800',
                        dot: 'bg-red-500',
                      },
                      removed: {
                        label: 'অপসারিত (Removed)',
                        classes: 'bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700',
                        dot: 'bg-neutral-500',
                      },
                    }[book.status] || {
                      label: book.status,
                      classes: 'bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-300 border-neutral-300',
                      dot: 'bg-neutral-500',
                    };

                    return (
                      <div
                        key={book.id}
                        className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start gap-3.5">
                          {/* Cover Thumbnail */}
                          <div className="w-14 h-20 rounded-xl overflow-hidden bg-gradient-to-br from-teal-950 to-slate-900 text-white flex items-center justify-center font-bold text-xl shrink-0 shadow-2xs">
                            {book.cover_url ? (
                              <img
                                src={book.cover_url}
                                alt={book.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              book.title.charAt(0)
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-xs text-[var(--brand)] font-semibold truncate">
                                {book.category || 'সাধারণ'}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusConfig.classes} shrink-0`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${statusConfig.dot}`} />
                                {statusConfig.label}
                              </span>
                            </div>

                            <h3 className="text-base font-bold text-[var(--ink)] line-clamp-1">
                              {book.title}
                            </h3>
                            <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                              লেখক: {book.author || 'অজ্ঞাত'}
                            </p>
                            <p className="text-[11px] text-[var(--muted)] mt-1">
                              আকার: {formatFileSize(book.size_bytes, bengaliDigits)} · {formatDate(book.created_at)}
                            </p>
                          </div>
                        </div>

                        {/* Rejection Reason notice if rejected */}
                        {book.status === 'rejected' && book.reject_reason && (
                          <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 p-2.5 rounded-xl border border-red-200 dark:border-red-900/50">
                            <span className="font-semibold">প্রত্যাখ্যানের কারণ:</span> {book.reject_reason}
                          </div>
                        )}

                        {/* Actions */}
                        <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-xs">
                          {book.status === 'approved' ? (
                            <div className="flex items-center gap-2 w-full justify-end">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onSelectBook(book)}
                              >
                                বিস্তারিত দেখুন
                              </Button>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => handleDownloadBook(book)}
                                loading={downloadingBookId === book.id}
                              >
                                ডাউনলোড
                              </Button>
                            </div>
                          ) : book.status === 'pending' ? (
                            <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                              ⏳ অ্যাডমিন অনুমোদনের পর এটি হোমপেজে ও খোঁজায় যুক্ত হবে।
                            </span>
                          ) : (
                            <span className="text-xs text-red-500 dark:text-red-400 font-medium">
                              প্রশাসক কর্তৃক প্রত্যাখ্যাত হয়েছে।
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Clear History Modal */}
      <Modal
        isOpen={isClearModalOpen}
        onClose={() => setIsClearModalOpen(false)}
        title={bn.library.clearHistory}
        maxWidth="sm"
      >
        <p className="text-sm text-[var(--muted)]">
          {bn.library.confirmClearHistory}
        </p>
        <div className="flex justify-end gap-2 mt-6">
          <Button variant="ghost" size="sm" onClick={() => setIsClearModalOpen(false)}>
            {bn.states.cancel}
          </Button>
          <Button variant="danger" size="sm" onClick={handleClearHistory}>
            {bn.states.confirm}
          </Button>
        </div>
      </Modal>
    </div>
  );
};
