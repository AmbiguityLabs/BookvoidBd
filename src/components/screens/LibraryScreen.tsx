import React, { useState, useEffect } from 'react';
import type { Bookmark, ContinueReadingItem, Book } from '../../types';
import { getBookmarks, getContinueReading, searchBooks } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { BookCard } from '../ui/BookCard';
import { EmptyState } from '../ui/States';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { bn, formatNumber } from '../../i18n/bn';

interface LibraryScreenProps {
  onSelectBook: (book: Book) => void;
  onOpenReader: (book: Book, startPage?: number) => void;
  onNavigateToBrowse: () => void;
}

type LibraryTab = 'bookmarks' | 'continue' | 'history';

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  onSelectBook,
  onOpenReader,
  onNavigateToBrowse,
}) => {
  const { user, openAuthModal } = useAuth();
  const { bengaliDigits } = useTheme();

  const [activeTab, setActiveTab] = useState<LibraryTab>('bookmarks');
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [continueReading, setContinueReading] = useState<ContinueReadingItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Clear History Modal
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);

  useEffect(() => {
    if (!user) {
      setBookmarks([]);
      setContinueReading([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([getBookmarks(user.id), getContinueReading(user.id)])
      .then(([bms, cr]) => {
        setBookmarks(bms);
        setContinueReading(cr);
      })
      .finally(() => setLoading(false));
  }, [user?.id, activeTab]);

  const handleClearHistory = () => {
    if (user) {
      localStorage.removeItem(`ebookbd_progress_${user.id}`);
      setContinueReading([]);
    }
    setIsClearModalOpen(false);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-12 flex flex-col gap-6">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
            {bn.library.title}
          </h1>
        </div>

        {/* Segmented Control Tabs */}
        {user && (
          <div className="flex items-center gap-1 p-1 bg-neutral-200/70 dark:bg-neutral-800/80 rounded-xl select-none">
            <button
              onClick={() => setActiveTab('bookmarks')}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'bookmarks'
                  ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              {bn.library.bookmarks} ({formatNumber(bookmarks.length, bengaliDigits)})
            </button>
            <button
              onClick={() => setActiveTab('continue')}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'continue'
                  ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              {bn.library.continueReading} ({formatNumber(continueReading.length, bengaliDigits)})
            </button>
          </div>
        )}
      </div>

      {!user ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center text-center gap-4 my-4">
          <div className="w-14 h-14 rounded-full bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 text-[var(--brand-600)] dark:text-[var(--brand-300)] flex items-center justify-center">
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
            </svg>
          </div>
          <div>
            <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
              ব্যক্তিগত লাইব্রেরি ব্যবহারের জন্য লগইন করুন
            </h2>
            <p className="text-xs text-neutral-500 max-w-md mt-1 leading-relaxed">
              আপনার সংরক্ষিত বুকমার্ক ও পঠন অগ্রগতি সরাসরি সুপাবেজ ক্লাউডে সুরক্ষিত রাখতে আপনার অ্যাকাউন্টে সাইন ইন করুন।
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
              {bookmarks.length === 0 ? (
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

      {/* Continue Reading Tab Content */}
      {activeTab === 'continue' && (
        <div className="flex flex-col gap-4">
          {continueReading.length > 0 && (
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsClearModalOpen(true)}
              >
                {bn.library.clearHistory}
              </Button>
            </div>
          )}

          {continueReading.length === 0 ? (
            <EmptyState
              title={bn.library.noContinueReading}
              description={bn.library.noContinueReadingDesc}
              actionText={bn.library.exploreBooks}
              onAction={onNavigateToBrowse}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {continueReading.map((item) => (
                <div
                  key={item.book_id}
                  className="flex items-center gap-3 p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs"
                >
                  <div className="w-14 h-20 rounded-lg bg-[var(--brand-900)] text-white flex items-center justify-center font-bold font-serif text-xl shrink-0">
                    {item.title.charAt(0)}
                  </div>
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-[11px] text-[var(--brand-600)] dark:text-[var(--brand-200)] font-medium truncate">
                      {item.category}
                    </span>
                    <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {item.title}
                    </h4>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                      {item.author}
                    </p>
                    <div className="flex items-center justify-between text-xs mt-2 pt-1.5 border-t border-neutral-100 dark:border-neutral-800">
                      <span className="text-neutral-600 dark:text-neutral-400 tabular-nums">
                        সর্বশেষ পৃষ্ঠা: {formatNumber(item.last_page, bengaliDigits)}
                      </span>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          const fallbackBook: Book = {
                            id: item.book_id,
                            title: item.title,
                            author: item.author,
                            category: item.category,
                            description: null,
                            language: 'bn',
                            pages: item.pages,
                            size_bytes: 0,
                            sha256: '',
                            file_url: item.file_url,
                            cover_url: item.cover_url,
                            status: 'approved',
                            reject_reason: null,
                            uploader_id: '',
                            is_featured: false,
                            featured_order: null,
                            view_count: 0,
                            download_count: 0,
                            like_count: 0,
                            bookmark_count: 0,
                            rating_count: 0,
                            rating_avg: 4.8,
                            created_at: item.updated_at,
                          };
                          onOpenReader(fallbackBook, item.last_page);
                        }}
                      >
                        পড়ুন
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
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
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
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
