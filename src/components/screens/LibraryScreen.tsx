import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Bookmark as BookmarkIcon,
  BookOpen,
  History,
  ListVideo,
  Upload,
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
import { getMyCollections, createCollection } from '../../api/collections';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { CollectionCard } from '../ui/CollectionCard';
import { CollectionFormModal } from '../ui/CollectionFormModal';
import { EmptyState, BookListSkeleton } from '../ui/States';
import { Pagination } from '../ui/Pagination';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';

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
  const { user, isLoading: authLoading, openAuthModal } = useAuth();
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

  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);

  const [ownedCollections, setOwnedCollections] = useState<BookCollection[]>([]);
  const [savedCollections, setSavedCollections] = useState<BookCollection[]>([]);
  const [isCollectionFormOpen, setIsCollectionFormOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [toastMsg, showToast] = useToast(3000);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);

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
    if (!user) return;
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
    }
  };

  const handlePageChange = (tab: LibraryTab, nextPage: number) => {
    if (tab === 'bookmarks') setBookmarksPage(nextPage);
    else if (tab === 'uploads') setUploadsPage(nextPage);
    else setHistoryPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Toast Alert */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated flex items-center gap-2.5 animate-fade-in"
        >
          <span className="text-xs sm:text-sm font-medium">{toastMsg}</span>
        </div>
      )}

      {/* Screen Title */}
      <div className="border-b border-[var(--line)] pb-4">
        <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
          {t.library.title}
        </h1>
      </div>

      {authLoading && !user ? (
        <BookListSkeleton count={4} />
      ) : !user ? (
        <div className="p-8 sm:p-10 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-center flex flex-col items-center justify-center gap-4 max-w-lg mx-auto my-4">
          <div className="w-12 h-12 rounded-xl bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
            </svg>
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
          {/* Icon-First Adaptive Segmented Shelves / Tabs */}
          <div
            role="tablist"
            aria-label={t.library.title}
            className="inline-flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg w-fit max-w-full overflow-x-auto no-scrollbar"
          >
            {(
              [
                {
                  id: 'bookmarks',
                  label: t.library.bookmarks,
                  count: counts.bookmarks,
                  icon: BookmarkIcon,
                },
                {
                  id: 'reading',
                  label: t.library.continueReading,
                  icon: BookOpen,
                },
                {
                  id: 'collections',
                  label: t.library.collections,
                  icon: ListVideo,
                },
                {
                  id: 'uploads',
                  label: lang === 'bn' ? 'আমার অবদান' : 'My Contributions',
                  count: counts.uploads,
                  icon: Upload,
                },
                {
                  id: 'history',
                  label: t.library.history,
                  count: counts.history,
                  icon: History,
                },
              ] as Array<{
                id: LibraryTab;
                label: string;
                count?: number;
                icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
              }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={tab.label}
                  title={tab.label}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[36px] py-1.5 text-xs font-semibold rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums inline-flex items-center justify-center cursor-pointer ${
                    active
                      ? 'px-3.5 bg-[var(--surface)] text-[var(--ink)] shadow-2xs'
                      : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <TabIcon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[var(--brand)]' : ''
                    }`}
                    aria-hidden={true}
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
                <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)] overflow-hidden">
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
                        className="p-3.5 sm:px-4 flex items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/50 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectBook(bookProxy)}
                          className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <div className="w-10 h-14 rounded-r-md rounded-l-[2px] overflow-hidden border border-[var(--line)] shrink-0">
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
                          className="min-h-[34px] px-3 rounded-lg border border-[var(--line)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--brand)] shrink-0 cursor-pointer"
                        >
                          {t.home.readNow} →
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
                  onClick={() => setIsCollectionFormOpen(true)}
                >
                  + {t.library.createCollection}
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
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)] overflow-hidden">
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
                          className="group flex items-center gap-4 p-4 hover:bg-[var(--surface-subtle)]/50 transition-colors cursor-pointer"
                        >
                          <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden border border-[var(--line)]/80 book-spine-effect shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5">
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
                  onClick={() => { window.location.hash = '#/upload'; }}
                >
                  + {t.upload.title}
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
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)] overflow-hidden">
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
                              <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden border border-[var(--line)]/80 book-spine-effect shrink-0">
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
                            <div className="p-3.5 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-[var(--danger)] text-xs">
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
    </div>
  );
};
