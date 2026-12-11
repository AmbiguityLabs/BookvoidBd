import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Bookmark as BookmarkIcon,
  BookOpen,
  Globe,
  History,
  ListVideo,
  Lock,
  Trash2,
  Upload,
  Plus,
  type LucideIcon,
} from 'lucide-react';
import type {
  Bookmark,
  Book,
  BookCollection,
  CollectionAccentTone,
  CollectionKind,
  HistoryItem,
  ContinueReadingItem,
} from '../../types';
import {
  getBookmarks,
  getMyUploads,
  getUserHistory,
  getContinueReading,
  clearUserHistory,
  getUserLibraryCounts,
} from '../../api/supabase';
import { setBookVisibility, deleteOwnBook } from '../../api/worker';
import { getMyCollections, createCollection } from '../../api/collections';
import { emitBooksChanged } from '../../api/cache';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { CollectionCard } from '../ui/CollectionCard';
import { CollectionFormModal } from '../ui/CollectionFormModal';
import { EmptyState, BookListSkeleton } from '../ui/States';
import { Pagination } from '../ui/Pagination';
import { Button } from '../ui/Button';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { AnimatedIcon, type IconMotion } from '../ui/AnimatedIcon';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { clearPdfCacheForBook } from '../../utils/pdfCache';

interface LibraryScreenProps {
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onNavigateToBrowse: () => void;
}

type LibraryTab = 'reading' | 'bookmarks' | 'collections' | 'uploads' | 'history';

const PAGE_SIZE = 15;

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  onSelectBook,
  onQuickRead,
  onNavigateToBrowse,
}) => {
  const { user, token, isLoading: authLoading, openAuthModal } = useAuth();
  const { t, formatNumber, formatFileSize, formatDate, lang } = useI18n();

  const [activeTab, setActiveTab] = useState<LibraryTab>('bookmarks');
  const [counts, setCounts] = useState({ bookmarks: 0, uploads: 0, history: 0 });
  const [readingItems, setReadingItems] = useState<ContinueReadingItem[]>([]);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [bookmarksPage, setBookmarksPage] = useState(1);
  const [bookmarksHasMore, setBookmarksHasMore] = useState(false);

  const [myUploads, setMyUploads] = useState<Book[]>([]);
  const [uploadsPage, setUploadsPage] = useState(1);
  const [uploadsHasMore, setUploadsHasMore] = useState(false);
  const [visibilityUpdatingId, setVisibilityUpdatingId] = useState<string | null>(null);
  const [deletingUpload, setDeletingUpload] = useState<Book | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);

  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);

  const [ownedCollections, setOwnedCollections] = useState<BookCollection[]>([]);
  const [savedCollections, setSavedCollections] = useState<BookCollection[]>([]);
  const [isCollectionFormOpen, setIsCollectionFormOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [toastMsg, showToast] = useToast(3000);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [clearInProgress, setClearInProgress] = useState(false);
  const [pendingVisibilityBook, setPendingVisibilityBook] = useState<Book | null>(null);
  const {
    isArmed,
    trigger: triggerDouble,
    onDoubleClick: onDoubleTrigger,
  } = useDoubleClickConfirm();

  const uid = user?.id;
  const countsSeqRef = useRef(0);
  const tabSeqRef = useRef(0);

  const loadCounts = useCallback(async () => {
    if (authLoading) return;
    const seq = ++countsSeqRef.current;
    if (!uid) {
      setCounts({ bookmarks: 0, uploads: 0, history: 0 });
      return;
    }
    try {
      const c = await getUserLibraryCounts(uid);
      if (seq === countsSeqRef.current) setCounts(c);
    } catch (err) {
      console.warn('Error loading library counts:', err);
    }
  }, [authLoading, uid]);

  const loadActiveTabData = useCallback(async () => {
    if (authLoading) return;
    const seq = ++tabSeqRef.current;
    if (!uid) {
      setReadingItems([]);
      setBookmarks([]);
      setMyUploads([]);
      setHistoryItems([]);
      setOwnedCollections([]);
      setSavedCollections([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (activeTab === 'reading') {
        const rows = await getContinueReading(uid, { limit: PAGE_SIZE });
        if (seq === tabSeqRef.current) setReadingItems(rows);
      } else if (activeTab === 'bookmarks') {
        const offset = (bookmarksPage - 1) * PAGE_SIZE;
        const rows = await getBookmarks(uid, { limit: PAGE_SIZE + 1, offset });
        if (seq === tabSeqRef.current) {
          setBookmarks(rows.slice(0, PAGE_SIZE));
          setBookmarksHasMore(rows.length > PAGE_SIZE);
        }
      } else if (activeTab === 'uploads') {
        const offset = (uploadsPage - 1) * PAGE_SIZE;
        const rows = await getMyUploads(uid, { limit: PAGE_SIZE + 1, offset });
        if (seq === tabSeqRef.current) {
          setMyUploads(rows.slice(0, PAGE_SIZE));
          setUploadsHasMore(rows.length > PAGE_SIZE);
        }
      } else if (activeTab === 'collections') {
        const res = await getMyCollections(uid);
        if (seq === tabSeqRef.current) {
          setOwnedCollections(res.owned);
          setSavedCollections(res.saved);
        }
      } else if (activeTab === 'history') {
        const offset = (historyPage - 1) * PAGE_SIZE;
        const rows = await getUserHistory(uid, { limit: PAGE_SIZE + 1, offset });
        if (seq === tabSeqRef.current) {
          setHistoryItems(rows.slice(0, PAGE_SIZE));
          setHistoryHasMore(rows.length > PAGE_SIZE);
        }
      }
    } catch (err) {
      console.warn('Error loading library tab data:', err);
    } finally {
      if (seq === tabSeqRef.current) setLoading(false);
    }
  }, [authLoading, uid, activeTab, bookmarksPage, uploadsPage, historyPage]);

  useEffect(() => {
    if (!authLoading) loadCounts();
  }, [authLoading, loadCounts]);

  useEffect(() => {
    if (!authLoading) loadActiveTabData();
  }, [authLoading, loadActiveTabData]);

  const loadCountsRef = useRef(loadCounts);
  loadCountsRef.current = loadCounts;
  const loadTabRef = useRef(loadActiveTabData);
  loadTabRef.current = loadActiveTabData;

  useEffect(() => {
    const handleRefetch = () => {
      loadCountsRef.current();
      loadTabRef.current();
    };
    const handleCollectionsChanged = () => {
      if (activeTab === 'collections') loadTabRef.current();
    };
    window.addEventListener('ebookbd:books_changed', handleRefetch);
    window.addEventListener('ebookbd:collections_changed', handleCollectionsChanged);
    return () => {
      window.removeEventListener('ebookbd:books_changed', handleRefetch);
      window.removeEventListener('ebookbd:collections_changed', handleCollectionsChanged);
    };
  }, [activeTab]);

  const handleClearHistory = async () => {
    if (!user || clearInProgress) return;
    setClearInProgress(true);
    try {
      await clearUserHistory(user.id);
      setHistoryItems([]);
      setHistoryPage(1);
      setHistoryHasMore(false);
      setCounts((prev) => ({ ...prev, history: 0 }));
      setIsClearModalOpen(false);
      showToast(lang === 'bn' ? 'পঠন ইতিহাস সফলভাবে মুছে ফেলা হয়েছে।' : 'Reading history cleared successfully.', 3000);
    } catch (err: any) {
      setIsClearModalOpen(false);
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ইতিহাস মুছতে সমস্যা হয়েছে।' : 'Could not clear history.'
        ),
        4000
      );
    } finally {
      setClearInProgress(false);
    }
  };

  const handleConfirmToggleUploadVisibility = async () => {
    const book = pendingVisibilityBook;
    if (!book || !token || visibilityUpdatingId) return;
    const nextPrivate = !book.is_private;
    setVisibilityUpdatingId(book.id);
    try {
      const res = await setBookVisibility(book.id, nextPrivate, token);
      const resolvedPrivate = typeof res?.is_private === 'boolean' ? res.is_private : nextPrivate;
      setMyUploads((prev) =>
        prev.map((item) => (item.id === book.id ? { ...item, is_private: resolvedPrivate } : item))
      );
      setPendingVisibilityBook(null);
      showToast(
        resolvedPrivate
          ? lang === 'bn'
            ? `"${book.title}" ব্যক্তিগত করা হয়েছে।`
            : `"${book.title}" is now private.`
          : lang === 'bn'
          ? `"${book.title}" সবার জন্য উন্মুক্ত করা হয়েছে।`
          : `"${book.title}" is now public.`
      );
      emitBooksChanged();
    } catch (err: any) {
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'দৃশ্যমানতা পরিবর্তন করা যায়নি।' : 'Could not update visibility.'
        ),
        4000
      );
    } finally {
      setVisibilityUpdatingId(null);
    }
  };

  const handleConfirmDeleteUpload = async () => {
    if (!token || !deletingUpload || deleteInProgress) return;
    const target = deletingUpload;
    setDeleteInProgress(true);
    try {
      const res = await deleteOwnBook(target.id, token);
      if (res && res.deleted === false) {
        throw new Error('Delete did not complete.');
      }
      setMyUploads((prev) => prev.filter((item) => item.id !== target.id));
      setCounts((prev) => ({ ...prev, uploads: Math.max(0, prev.uploads - 1) }));
      await clearPdfCacheForBook(target.id, target.sha256);
      setDeletingUpload(null);
      showToast(
        lang === 'bn'
          ? `"${target.title}" স্থায়ীভাবে মুছে ফেলা হয়েছে।`
          : `"${target.title}" was permanently deleted.`
      );
      emitBooksChanged();
    } catch (err: any) {
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'বইটি স্থায়ীভাবে মোছা যায়নি।' : 'Could not permanently delete book.'
        ),
        4000
      );
    } finally {
      setDeleteInProgress(false);
    }
  };

  const handlePageChange = (tab: LibraryTab, nextPage: number) => {
    if (tab === 'bookmarks') setBookmarksPage(nextPage);
    else if (tab === 'uploads') setUploadsPage(nextPage);
    else setHistoryPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Toast Alert */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated flex items-center gap-2.5 animate-toast-in"
        >
          <span className="text-xs sm:text-sm font-medium">{toastMsg}</span>
        </div>
      )}

      {/* Screen Title */}
      <div className="border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
          {t.library.title}
        </h1>
      </div>

      {authLoading && !user ? (
        <BookListSkeleton count={4} />
      ) : !user ? (
        <div className="py-12 px-4 text-center flex flex-col items-center justify-center gap-4 max-w-lg mx-auto my-4">
          <div className="text-[var(--brand)]">
            <AnimatedIcon icon={BookmarkIcon} motion="pop" className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-display font-bold text-[var(--ink)]">
            {lang === 'bn' ? 'লাইব্রেরি দেখতে লগইন করুন' : 'Sign in to access your library'}
          </h3>
          <Button variant="primary" size="md" onClick={() => openAuthModal('signin')}>
            {t.profile.login}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* YouTube-Style Underline Tabs with Living Animated Icons */}
          <div
            role="tablist"
            aria-label={t.library.title}
            className="flex items-center gap-2 sm:gap-4 border-b border-[var(--line-subtle)] w-full max-w-full overflow-x-auto no-scrollbar"
          >
            {(
              [
                {
                  id: 'bookmarks',
                  label: t.library.bookmarks,
                  count: counts.bookmarks,
                  icon: BookmarkIcon,
                  motion: 'pop' as IconMotion,
                },
                {
                  id: 'reading',
                  label: t.library.continueReading,
                  icon: BookOpen,
                  motion: 'flutter' as IconMotion,
                },
                {
                  id: 'collections',
                  label: t.library.collections,
                  icon: ListVideo,
                  motion: 'float' as IconMotion,
                },
                {
                  id: 'uploads',
                  label: lang === 'bn' ? 'আমার অবদান' : 'My Contributions',
                  count: counts.uploads,
                  icon: Upload,
                  motion: 'float' as IconMotion,
                },
                {
                  id: 'history',
                  label: t.library.history,
                  count: counts.history,
                  icon: History,
                  motion: 'sway' as IconMotion,
                },
              ] as Array<{
                id: LibraryTab;
                label: string;
                count?: number;
                icon: LucideIcon;
                motion: IconMotion;
              }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={tab.label}
                  title={tab.label}
                  onClick={() => setActiveTab(tab.id)}
                  className={`group relative min-h-[42px] py-2.5 text-xs sm:text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums inline-flex items-center justify-center cursor-pointer ${
                    active
                      ? 'px-3 text-[var(--ink)] border-b-2 border-[var(--brand)] -mb-px'
                      : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <AnimatedIcon
                    icon={tab.icon}
                    motion={tab.motion}
                    hoverOnly={!active}
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[var(--brand)]' : ''
                    }`}
                  />
                  {active && (
                    <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                      {tab.label}
                      {tab.count !== undefined ? ` (${formatNumber(tab.count)})` : ''}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Continue Reading Shelf */}
          {activeTab === 'reading' && (
            <div className="flex flex-col gap-4">
              {loading ? (
                <BookListSkeleton count={4} />
              ) : readingItems.length === 0 ? (
                <EmptyState
                  title={t.library.noContinueReading}
                  description={t.library.noContinueReadingDesc || undefined}
                  actionLabel={t.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
                  {readingItems.map((item) => {
                    const bookProxy: Book = {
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
                      rating_avg: 0,
                      created_at: item.updated_at,
                    };
                    return (
                      <div
                        key={item.book_id}
                        className="py-3.5 px-2 -mx-2 rounded-xl flex items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/45 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectBook(bookProxy)}
                          className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <div className="w-10 h-14 rounded-r-md rounded-l-[2px] overflow-hidden book-cover-depth shrink-0">
                            <BookCoverVisual
                              book={{
                                title: item.title,
                                author: item.author,
                                category: item.category,
                                cover_url: item.cover_url,
                                language: 'bn',
                                pages: item.pages,
                              }}
                              size="sm"
                            />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] truncate">
                              {item.title}
                            </span>
                            <span className="text-xs text-[var(--muted)] truncate">
                              {item.author || t.book.unknownAuthor}
                              {item.category ? ` · ${item.category}` : ''}
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                              {t.reader.jumpToPage} {formatNumber(item.last_page)}
                              {item.pages ? ` / ${formatNumber(item.pages)}` : ''}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => (onQuickRead ? onQuickRead(bookProxy) : onSelectBook(bookProxy))}
                          title={t.home.readNow}
                          aria-label={`${t.home.readNow}: ${item.title}`}
                          className="group w-9 h-9 rounded-full bg-[var(--surface-subtle)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] text-[var(--ink)] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                        >
                          <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Collections / Somogro Shelves */}
          {activeTab === 'collections' && (
            <div className="flex flex-col gap-6">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <a
                  href="#/collections"
                  className="text-xs font-semibold text-[var(--brand)] hover:underline"
                >
                  {t.collections.backToCollections} →
                </a>
                <Button
                  size="sm"
                  variant="primary"
                  className="group"
                  onClick={() => setIsCollectionFormOpen(true)}
                  icon={<AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-3.5 h-3.5" />}
                >
                  {t.library.createCollection}
                </Button>
              </div>

              {loading ? (
                <BookListSkeleton count={3} />
              ) : ownedCollections.length === 0 && savedCollections.length === 0 ? (
                <EmptyState
                  title={t.collections.emptyPersonal}
                  description={t.collections.emptyPersonalDesc}
                  actionLabel={t.library.createCollection}
                  onAction={() => setIsCollectionFormOpen(true)}
                />
              ) : (
                <div className="flex flex-col gap-8">
                  {ownedCollections.length > 0 && (
                    <div className="flex flex-col gap-3">
                      <h3 className="text-sm font-display font-bold text-[var(--ink)]">
                        {t.collections.myCollectionsTab} ({formatNumber(ownedCollections.length)})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {ownedCollections.map((c) => (
                          <CollectionCard
                            key={c.id}
                            collection={c}
                            onSelect={(col) => {
                              window.location.hash = `#/collection/${encodeURIComponent(col.slug || col.id)}`;
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {savedCollections.length > 0 && (
                    <div className="flex flex-col gap-3">
                      <h3 className="text-sm font-display font-bold text-[var(--ink)]">
                        {t.collections.savedCollectionsTab} ({formatNumber(savedCollections.length)})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {savedCollections.map((c) => (
                          <CollectionCard
                            key={c.id}
                            collection={c}
                            onSelect={(col) => {
                              window.location.hash = `#/collection/${encodeURIComponent(col.slug || col.id)}`;
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Bookmarks Shelf Content */}
          {activeTab === 'bookmarks' && (
            <div className="flex flex-col gap-6">
              {loading ? (
                <BookListSkeleton count={4} />
              ) : bookmarks.length === 0 ? (
                <EmptyState
                  title={t.library.noBookmarks}
                  description={t.library.noBookmarksDesc}
                  actionLabel={t.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6 items-start">
                    {bookmarks.filter((b) => Boolean(b.book)).map((b) => (
                      <BookCard
                        key={b.book_id}
                        book={b.book!}
                        onClick={onSelectBook}
                      />
                    ))}
                  </div>
                  {(bookmarksPage > 1 || bookmarksHasMore) && (
                    <Pagination
                      currentPage={bookmarksPage}
                      totalPages={counts.bookmarks > 0 ? Math.ceil(counts.bookmarks / PAGE_SIZE) : undefined}
                      totalItems={counts.bookmarks > 0 ? counts.bookmarks : undefined}
                      hasNextPage={bookmarksHasMore}
                      hasPrevPage={bookmarksPage > 1}
                      onPageChange={(p) => handlePageChange('bookmarks', p)}
                      itemsPerPage={PAGE_SIZE}
                    />
                  )}
                </>
              )}
            </div>
          )}

          {/* History Tab Content */}
          {activeTab === 'history' && (
            <div className="flex flex-col gap-4">
              {(historyItems.length > 0 || counts.history > 0) && (
                <div className="flex justify-end">
                  {(() => {
                    const armed = isArmed('clear-history');
                    return (
                      <button
                        type="button"
                        onClick={() => triggerDouble('clear-history', () => setIsClearModalOpen(true))}
                        onDoubleClick={() => onDoubleTrigger('clear-history', () => setIsClearModalOpen(true))}
                        title={
                          lang === 'bn'
                            ? 'মুছে ফেলতে ডাবল ক্লিক করুন'
                            : 'Double-click to clear history'
                        }
                        aria-label={t.library.clearHistory}
                        className={`min-h-[34px] rounded-full inline-flex items-center justify-center text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                          armed
                            ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                            : 'px-2.5 bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--danger)]'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {armed && (
                          <span className="ml-1.5 animate-fade-in">
                            {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                          </span>
                        )}
                      </button>
                    );
                  })()}
                </div>
              )}

              {loading ? (
                <BookListSkeleton count={3} />
              ) : historyItems.length === 0 ? (
                <EmptyState
                  title={t.library.noHistory}
                  description={t.library.noHistoryDesc}
                  actionLabel={t.library.exploreBooks}
                  onAction={onNavigateToBrowse}
                />
              ) : (
                <>
                  <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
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
                          className="group flex items-center gap-4 py-3.5 px-2 -mx-2 rounded-xl hover:bg-[var(--surface-subtle)]/45 transition-colors cursor-pointer"
                        >
                          <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5">
                            <BookCoverVisual book={bk} size="sm" />
                          </div>
                          <div className="flex flex-col flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums">
                              <span className="truncate">{bk.category || (lang === 'bn' ? 'সাধারণ' : 'General')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--brand)] font-medium shrink-0">{actionLabel}</span>
                            </div>
                            <h4 className="text-sm sm:text-base font-display font-bold text-[var(--ink)] truncate mt-0.5 group-hover:text-[var(--brand)] transition-colors">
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
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)]">
                              <span>{lang === 'bn' ? 'বিস্তারিত' : 'Details'}</span>
                              <span className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true">→</span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {(historyPage > 1 || historyHasMore) && (
                    <Pagination
                      currentPage={historyPage}
                      totalPages={counts.history > 0 ? Math.ceil(counts.history / PAGE_SIZE) : undefined}
                      totalItems={counts.history > 0 ? counts.history : undefined}
                      hasNextPage={historyHasMore}
                      hasPrevPage={historyPage > 1}
                      onPageChange={(p) => handlePageChange('history', p)}
                      itemsPerPage={PAGE_SIZE}
                    />
                  )}
                </>
              )}
            </div>
          )}

          {/* My Contributions Tab Content */}
          {activeTab === 'uploads' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-end">
                <Button
                  size="sm"
                  variant="primary"
                  className="group"
                  onClick={() => { window.location.hash = '#/upload'; }}
                  icon={<AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-3.5 h-3.5" />}
                >
                  {t.upload.title}
                </Button>
              </div>

              {loading ? (
                <BookListSkeleton count={4} />
              ) : myUploads.length === 0 ? (
                <EmptyState
                  title={lang === 'bn' ? 'কোনো আপলোড নেই' : 'No uploads yet'}
                  actionLabel={t.upload.title}
                  onAction={() => { window.location.hash = '#/upload'; }}
                />
              ) : (
                <>
                  <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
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
                          className="py-4 px-2 -mx-2 rounded-xl flex flex-col gap-3 hover:bg-[var(--surface-subtle)]/35 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-start gap-3.5 min-w-0 flex-1">
                              <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect shrink-0">
                                <BookCoverVisual book={b} size="sm" />
                              </div>
                              <div className="flex flex-col min-w-0">
                                <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums flex-wrap">
                                  <span>{b.category || (lang === 'bn' ? 'সাধারণ' : 'General')}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className={`font-semibold ${statusConfig.tone}`}>{statusConfig.label}</span>
                                  {b.is_private && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold">
                                        <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>{t.book.privateBadge}</span>
                                      </span>
                                    </>
                                  )}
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

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                              {(() => {
                                const visArmed = isArmed(`upload-vis-${b.id}`);
                                const delArmed = isArmed(`upload-del-${b.id}`);
                                const visTitle = b.is_private
                                  ? lang === 'bn'
                                    ? 'পাবলিক করতে ডাবল ক্লিক করুন'
                                    : 'Double-click to make public'
                                  : lang === 'bn'
                                  ? 'ব্যক্তিগত করতে ডাবল ক্লিক করুন'
                                  : 'Double-click to make private';
                                const delTitle =
                                  lang === 'bn'
                                    ? 'স্থায়ীভাবে মুছতে ডাবল ক্লিক করুন'
                                    : 'Double-click to permanently delete';
                                return (
                                  <>
                                    <button
                                      type="button"
                                      disabled={Boolean(visibilityUpdatingId)}
                                      onClick={() => triggerDouble(`upload-vis-${b.id}`, () => setPendingVisibilityBook(b))}
                                      onDoubleClick={() => onDoubleTrigger(`upload-vis-${b.id}`, () => setPendingVisibilityBook(b))}
                                      title={visTitle}
                                      aria-label={visTitle}
                                      className={`min-h-[34px] rounded-full inline-flex items-center justify-center text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                                        visArmed
                                          ? 'px-3 bg-amber-500 text-stone-950 shadow-xs'
                                          : 'w-8 h-8 bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-[var(--brand)]'
                                      }`}
                                    >
                                      {b.is_private ? (
                                        <Globe className={`w-3.5 h-3.5 shrink-0 ${visArmed ? '' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                      ) : (
                                        <Lock className={`w-3.5 h-3.5 shrink-0 ${visArmed ? '' : 'text-amber-600 dark:text-amber-400'}`} />
                                      )}
                                      {visArmed && (
                                        <span className="ml-1.5 animate-fade-in">
                                          {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                        </span>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => triggerDouble(`upload-del-${b.id}`, () => setDeletingUpload(b))}
                                      onDoubleClick={() => onDoubleTrigger(`upload-del-${b.id}`, () => setDeletingUpload(b))}
                                      aria-label={delTitle}
                                      title={delTitle}
                                      className={`min-h-[34px] rounded-full inline-flex items-center justify-center text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                                        delArmed
                                          ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                          : 'w-8 h-8 text-[var(--muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]/70'
                                      }`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                      {delArmed && (
                                        <span className="ml-1.5 animate-fade-in">
                                          {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                        </span>
                                      )}
                                    </button>
                                  </>
                                );
                              })()}
                              {b.status === 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => onSelectBook(b)}
                                  title={lang === 'bn' ? 'বইয়ের পাতা' : 'View book'}
                                  aria-label={`${lang === 'bn' ? 'বইয়ের পাতা' : 'View book'}: ${b.title}`}
                                  className="w-8 h-8 rounded-full bg-[var(--surface-subtle)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] text-[var(--brand)] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                                >
                                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>

                          {b.reject_reason && (
                            <div className="p-3.5 rounded-lg bg-[var(--danger-bg)]/80 text-[var(--danger)] text-xs">
                              <span className="font-semibold">{lang === 'bn' ? 'কারণ:' : 'Reason:'}</span> {b.reject_reason}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {(uploadsPage > 1 || uploadsHasMore) && (
                    <Pagination
                      currentPage={uploadsPage}
                      totalPages={counts.uploads > 0 ? Math.ceil(counts.uploads / PAGE_SIZE) : undefined}
                      totalItems={counts.uploads > 0 ? counts.uploads : undefined}
                      hasNextPage={uploadsHasMore}
                      hasPrevPage={uploadsPage > 1}
                      onPageChange={(p) => handlePageChange('uploads', p)}
                      itemsPerPage={PAGE_SIZE}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmWarningModal
        isOpen={isClearModalOpen}
        onClose={() => !clearInProgress && setIsClearModalOpen(false)}
        onConfirm={handleClearHistory}
        tone="danger"
        isLoading={clearInProgress}
        title={t.library.clearHistory}
        description={t.library.confirmClearHistory}
        confirmLabel={t.library.clearHistory}
      />
      <CollectionFormModal
        isOpen={isCollectionFormOpen}
        onClose={() => setIsCollectionFormOpen(false)}
        onSubmit={async (values: {
          name: string;
          author_focus: string;
          description: string;
          kind: CollectionKind;
          accent_tone: CollectionAccentTone;
          is_public: boolean;
        }) => {
          if (!user) return;
          const created = await createCollection(user.id, values);
          setOwnedCollections((prev) => [created, ...prev]);
          showToast(lang === 'bn' ? 'নতুন বুকলিস্ট তৈরি হয়েছে!' : 'Booklist created!');
        }}
      />

      <ConfirmWarningModal
        isOpen={Boolean(pendingVisibilityBook)}
        onClose={() => !visibilityUpdatingId && setPendingVisibilityBook(null)}
        onConfirm={handleConfirmToggleUploadVisibility}
        tone="warning"
        isLoading={Boolean(visibilityUpdatingId)}
        title={
          pendingVisibilityBook?.is_private
            ? lang === 'bn'
              ? 'বইটি পাবলিক করবেন?'
              : 'Make this book public?'
            : lang === 'bn'
            ? 'বইটি ব্যক্তিগত করবেন?'
            : 'Make this book private?'
        }
        targetLabel={pendingVisibilityBook?.title}
        description={
          pendingVisibilityBook?.is_private
            ? lang === 'bn'
              ? 'পাবলিক করলে বইটি সকল পাঠকের জন্য ক্যাটালগে দৃশ্যমান হবে।'
              : 'Making this book public allows all readers to discover and read it.'
            : lang === 'bn'
            ? 'ব্যক্তিগত করলে বইটি শুধু আপনার প্রোফাইল ও লাইব্রেরিতে থাকবে; অন্যরা খুঁজে পাবে না।'
            : 'Making this book private hides it from public browse and search results.'
        }
        confirmLabel={
          pendingVisibilityBook?.is_private
            ? lang === 'bn'
              ? 'পাবলিক করুন'
              : 'Make Public'
            : lang === 'bn'
            ? 'ব্যক্তিগত করুন'
            : 'Make Private'
        }
      />

      <ConfirmWarningModal
        isOpen={Boolean(deletingUpload)}
        onClose={() => !deleteInProgress && setDeletingUpload(null)}
        onConfirm={handleConfirmDeleteUpload}
        tone="danger"
        isLoading={deleteInProgress}
        title={lang === 'bn' ? 'বইটি স্থায়ীভাবে মুছবেন?' : 'Permanently delete book?'}
        targetLabel={deletingUpload?.title}
        description={
          lang === 'bn'
            ? 'স্থায়ী পদক্ষেপ: এই বইটি সমস্ত স্টোরেজ থেকে সম্পূর্ণভাবে মুছে ফেলা হবে এবং আর ফিরিয়ে আনা যাবে না।'
            : 'Permanent action: this book will be completely erased from all storage and cannot be recovered.'
        }
        confirmLabel={lang === 'bn' ? 'স্থায়ীভাবে মুছুন' : 'Delete Permanently'}
      />
    </div>
  );
};
