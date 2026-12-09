import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Bookmark,
  BookOpen,
  Edit3,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type {
  Book,
  BookCollection,
  CollectionAccentTone,
  CollectionBookItem,
  CollectionKind,
} from '../../types';
import {
  getPublicCollections,
  getCollectionDetail,
  createCollection,
  updateCollection,
  deleteCollection,
  removeBookFromCollection,
  reorderCollectionBooks,
  toggleCollectionSave,
  buildCatalogPreviewCollections,
} from '../../api/collections';
import { supabase } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../utils/useToast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { BookCoverVisual } from '../ui/BookCard';
import { EmptyState, ErrorState } from '../ui/States';
import {
  CollectionCard,
  CollectionSpineStack,
  getCollectionKindLabel,
} from '../ui/CollectionCard';
import { CollectionFormModal } from '../ui/CollectionFormModal';
import { AddToCollectionModal } from '../ui/AddToCollectionModal';

interface CollectionsScreenProps {
  initialCollectionIdOrSlug?: string | null;
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onOpenCollectionRoute?: (idOrSlug: string | null) => void;
}

export const CollectionsScreen: React.FC<CollectionsScreenProps> = ({
  initialCollectionIdOrSlug = null,
  onSelectBook,
  onQuickRead,
  onOpenCollectionRoute,
}) => {
  const { user, isLoading: authLoading, isAdminOrMod, openAuthModal } = useAuth();
  const { t, formatNumber, formatFileSize, lang } = useI18n();
  const [toastMsg, showToast] = useToast(3000);
  const uid = user?.id || 'anon';
  const dirSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  // Directory State
  const [collections, setCollections] = useState<BookCollection[]>([]);
  const [loadingDir, setLoadingDir] = useState(true);
  const [dirError, setDirError] = useState<string | null>(null);
  const [isSampleMode, setIsSampleMode] = useState(false);
  const [kindFilter, setKindFilter] = useState<CollectionKind | 'all'>('all');
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'books'>('popular');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Detail State
  const [activeCollection, setActiveCollection] = useState<BookCollection | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [manageOrderMode, setManageOrderMode] = useState(false);

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<BookCollection | null>(null);
  const [isAddBookOpen, setIsAddBookOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (searchQuery === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  const loadDirectory = useCallback(async (silent = false) => {
    const seq = ++dirSeqRef.current;
    if (!silent) {
      setLoadingDir(true);
      setDirError(null);
    }
    try {
      const liveRows = await getPublicCollections({
        kind: kindFilter,
        q: debouncedSearch,
        sort: sortBy,
        limit: 24,
      });
      if (seq !== dirSeqRef.current) return;

      if (liveRows.length > 0) {
        setCollections(liveRows);
        setIsSampleMode(false);
      } else if (!debouncedSearch.trim() && kindFilter === 'all') {
        const previewRows = await buildCatalogPreviewCollections();
        if (seq !== dirSeqRef.current) return;
        setCollections(previewRows);
        setIsSampleMode(previewRows.length > 0);
      } else {
        setCollections([]);
        setIsSampleMode(false);
      }
      setDirError(null);
    } catch (err: any) {
      if (seq !== dirSeqRef.current) return;
      console.warn('Load collections directory error:', err);
      if (!silent) {
        setDirError(err?.message || t.states.errorDefault);
        setCollections([]);
      }
    } finally {
      if (!silent && seq === dirSeqRef.current) {
        setLoadingDir(false);
      }
    }
  }, [kindFilter, debouncedSearch, sortBy, uid, t.states.errorDefault]);

  useEffect(() => {
    if (authLoading) return;
    if (!initialCollectionIdOrSlug) {
      setActiveCollection(null);
      setDetailError(null);
      setManageOrderMode(false);
      loadDirectory(false);
    }
  }, [authLoading, initialCollectionIdOrSlug, loadDirectory]);

  const loadDetail = useCallback(
    async (idOrSlug: string, silent = false) => {
      const seq = ++detailSeqRef.current;
      if (!silent) {
        setLoadingDetail(true);
        setDetailError(null);
      }
      try {
        if (idOrSlug.startsWith('preview-')) {
          const samples = await buildCatalogPreviewCollections();
          if (seq !== detailSeqRef.current) return;
          const match = samples.find((c) => c.id === idOrSlug || c.slug === idOrSlug) || null;
          setActiveCollection(match);
          return;
        }
        const detail = await getCollectionDetail(idOrSlug);
        if (seq !== detailSeqRef.current) return;
        setActiveCollection(detail);
        setDetailError(null);
        if (!silent && detail && !detail.isSamplePreview) {
          supabase.rpc('inc_collection_view', { p_collection_id: detail.id }).then(() => {}, () => {});
        }
      } catch (err: any) {
        if (seq !== detailSeqRef.current) return;
        console.warn('Load collection detail error:', err);
        if (!silent) {
          setDetailError(err?.message || t.states.errorDefault);
          setActiveCollection(null);
        }
      } finally {
        if (!silent && seq === detailSeqRef.current) {
          setLoadingDetail(false);
        }
      }
    },
    [uid, t.states.errorDefault]
  );

  useEffect(() => {
    if (authLoading) return;
    if (initialCollectionIdOrSlug) {
      loadDetail(initialCollectionIdOrSlug, false);
    }
  }, [authLoading, initialCollectionIdOrSlug, loadDetail]);

  useEffect(() => {
    if (authLoading) return;
    const onChanged = () => {
      if (initialCollectionIdOrSlug) {
        loadDetail(initialCollectionIdOrSlug, true);
      } else {
        loadDirectory(true);
      }
    };
    window.addEventListener('ebookbd:collections_changed', onChanged);
    window.addEventListener('ebookbd:books_changed', onChanged);
    return () => {
      window.removeEventListener('ebookbd:collections_changed', onChanged);
      window.removeEventListener('ebookbd:books_changed', onChanged);
    };
  }, [authLoading, initialCollectionIdOrSlug, loadDetail, loadDirectory]);

  const openCollection = (c: BookCollection) => {
    const key = c.slug || c.id;
    setActiveCollection(c);
    setDetailError(null);
    if (onOpenCollectionRoute) {
      onOpenCollectionRoute(key);
    } else {
      window.location.hash = `#/collection/${encodeURIComponent(key)}`;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const backToDirectory = () => {
    setActiveCollection(null);
    setDetailError(null);
    setManageOrderMode(false);
    if (onOpenCollectionRoute) {
      onOpenCollectionRoute(null);
    } else {
      window.location.hash = '#/collections';
    }
  };

  const handleSaveForm = async (values: {
    name: string;
    author_focus: string;
    description: string;
    kind: CollectionKind;
    accent_tone: CollectionAccentTone;
    is_public: boolean;
  }) => {
    if (!user) {
      openAuthModal('signin');
      return;
    }

    if (editingCollection) {
      const updated = await updateCollection(editingCollection.id, user.id, values);
      setActiveCollection((prev) =>
        prev && prev.id === updated.id ? { ...prev, ...updated } : prev
      );
      showToast(lang === 'bn' ? 'সমগ্র আপডেট করা হয়েছে!' : 'Collection updated!');
    } else {
      const created = await createCollection(user.id, values);
      showToast(lang === 'bn' ? 'নতুন সমগ্র তৈরি হয়েছে!' : 'New collection created!');
      openCollection(created);
    }
  };

  const handleDelete = async () => {
    if (!user || !activeCollection) return;
    try {
      await deleteCollection(activeCollection.id, user.id);
      setIsDeleteModalOpen(false);
      showToast(lang === 'bn' ? 'সমগ্র মুছে ফেলা হয়েছে।' : 'Collection deleted.');
      backToDirectory();
    } catch (err: any) {
      showToast(err?.message || t.states.errorDefault);
    }
  };

  const handleToggleSave = async () => {
    if (!activeCollection || activeCollection.isSamplePreview) return;
    if (!user) {
      showToast(t.collections.loginRequired);
      openAuthModal('signin');
      return;
    }
    const prevSaved = Boolean(activeCollection.i_saved);
    const prevCount = activeCollection.save_count || 0;
    setActiveCollection({
      ...activeCollection,
      i_saved: !prevSaved,
      save_count: Math.max(0, prevCount + (prevSaved ? -1 : 1)),
    });
    try {
      const res = await toggleCollectionSave(activeCollection.id, user.id);
      setActiveCollection((cur) =>
        cur
          ? {
              ...cur,
              i_saved: res.saved,
              save_count: res.save_count || cur.save_count,
            }
          : cur
      );
    } catch (err) {
      setActiveCollection((cur) =>
        cur ? { ...cur, i_saved: prevSaved, save_count: prevCount } : cur
      );
    }
  };

  const handleShareCollection = async () => {
    if (!activeCollection) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}#/collection/${encodeURIComponent(
      activeCollection.slug || activeCollection.id
    )}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${activeCollection.name} | ${t.app.name}`,
          text: activeCollection.description || activeCollection.name,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      showToast(lang === 'bn' ? 'সমগ্রের লিংক কপি হয়েছে!' : 'Collection link copied!');
    } catch {}
  };

  const handleMoveBook = async (index: number, delta: -1 | 1) => {
    if (!user || !activeCollection?.items) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= activeCollection.items.length) return;
    const nextItems = [...activeCollection.items];
    const [moved] = nextItems.splice(index, 1);
    nextItems.splice(nextIdx, 0, moved);
    setActiveCollection({ ...activeCollection, items: nextItems });
    try {
      await reorderCollectionBooks(
        activeCollection.id,
        nextItems.map((it) => it.book_id),
        user.id
      );
    } catch (err) {
      console.warn('Reorder failed:', err);
      loadDetail(activeCollection.id);
    }
  };

  const handleRemoveBook = async (item: CollectionBookItem) => {
    if (!user || !activeCollection) return;
    try {
      await removeBookFromCollection(activeCollection.id, item.book_id, user.id);
      setActiveCollection((cur) => {
        if (!cur) return cur;
        const nextItems = (cur.items || []).filter((x) => x.book_id !== item.book_id);
        return {
          ...cur,
          book_count: Math.max(0, nextItems.length),
          items: nextItems,
        };
      });
      showToast(lang === 'bn' ? 'সমগ্র থেকে বইটি সরানো হয়েছে।' : 'Removed from collection.');
    } catch (err: any) {
      showToast(err?.message || t.states.errorDefault);
    }
  };

  const isOwnerOrStaff = Boolean(
    activeCollection &&
      !activeCollection.isSamplePreview &&
      user &&
      (user.id === activeCollection.owner_id || isAdminOrMod)
  );

  const detailMetrics = useMemo(() => {
    const items = activeCollection?.items || [];
    const totalPages = items.reduce((acc, it) => acc + (it.book?.pages || 0), 0);
    const totalBytes = items.reduce((acc, it) => acc + (it.book?.size_bytes || 0), 0);
    return { totalPages, totalBytes, count: items.length || activeCollection?.book_count || 0 };
  }, [activeCollection]);

  const featuredLead = useMemo(() => {
    if (searchQuery.trim() || kindFilter !== 'all') return null;
    return collections.find((c) => c.is_featured) || collections[0] || null;
  }, [collections, searchQuery, kindFilter]);

  const gridCollections = useMemo(() => {
    if (!featuredLead) return collections;
    return collections.filter((c) => c.id !== featuredLead.id);
  }, [collections, featuredLead]);

  // ═════════════════════════════════════════════════════════════
  // RENDER: DETAIL VIEW (#/collection/:idOrSlug)
  // ═════════════════════════════════════════════════════════════
  if (initialCollectionIdOrSlug || activeCollection) {
    const items = activeCollection?.items || [];
    const firstBook = items[0]?.book || null;

    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
        {toastMsg && (
          <div
            role="status"
            className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated text-xs sm:text-sm font-medium animate-fade-in"
          >
            {toastMsg}
          </div>
        )}

        {/* Top Back Bar */}
        <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
          <button
            type="button"
            onClick={backToDirectory}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{t.collections.backToCollections}</span>
          </button>

          {activeCollection && !activeCollection.isSamplePreview && (
            <button
              type="button"
              onClick={handleShareCollection}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.book.share}</span>
            </button>
          )}
        </div>

        {loadingDetail && !activeCollection ? (
          <div className="py-16 flex justify-center">
            <div className="h-52 w-full rounded-lg bg-[var(--surface-subtle)] shimmer-paper" />
          </div>
        ) : detailError && !activeCollection ? (
          <ErrorState
            message={detailError}
            onRetry={() => initialCollectionIdOrSlug && loadDetail(initialCollectionIdOrSlug, false)}
          />
        ) : !activeCollection ? (
          <EmptyState
            title={t.states.emptyTitle}
            actionLabel={t.collections.backToCollections}
            onAction={backToDirectory}
          />
        ) : (
          <>
            {activeCollection.isSamplePreview && (
              <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3 text-xs text-[var(--muted)] flex items-center justify-between gap-3 flex-wrap">
                <span>{t.collections.samplePreviewNote}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (!user) openAuthModal('signin');
                    else {
                      setEditingCollection(null);
                      setIsFormOpen(true);
                    }
                  }}
                  className="font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer"
                >
                  + {t.collections.newCollection}
                </button>
              </div>
            )}

            {/* Museum Accession Header Split */}
            <section className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 items-stretch border border-[var(--line)] rounded-lg bg-[var(--surface)] overflow-hidden">
              <div className="md:col-span-4 lg:col-span-4 flex flex-col justify-center bg-[var(--surface-subtle)] border-b md:border-b-0 md:border-r border-[var(--line)]">
                <CollectionSpineStack collection={activeCollection} size="lg" />
              </div>

              <div className="md:col-span-8 lg:col-span-8 p-5 sm:p-7 flex flex-col justify-between gap-5">
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2 text-xs text-[var(--muted)] flex-wrap">
                    <span className="font-semibold text-[var(--brand)]">
                      {getCollectionKindLabel(activeCollection.kind, t)}
                    </span>
                    {activeCollection.author_focus && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeCollection.author_focus}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.collections.curatorPrefix}{' '}
                      <strong className="text-[var(--ink)] font-medium">
                        {activeCollection.owner_name || t.book.contributor}
                      </strong>
                    </span>
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
                    {activeCollection.name}
                  </h1>

                  {activeCollection.description && (
                    <p className="text-sm text-[var(--muted)] leading-relaxed max-w-prose">
                      {activeCollection.description}
                    </p>
                  )}

                  {/* Inline Tabular Accession Metrics */}
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 mt-1 border-t border-[var(--line-subtle)] tabular-nums">
                    <div className="flex flex-col">
                      <dt className="text-[11px] text-[var(--text-muted)]">{t.home.categories}</dt>
                      <dd className="text-sm font-semibold text-[var(--ink)]">
                        {t.collections.booksCount(formatNumber(detailMetrics.count))}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[11px] text-[var(--text-muted)]">{t.collections.totalPages}</dt>
                      <dd className="text-sm font-semibold text-[var(--ink)]">
                        {detailMetrics.totalPages > 0 ? formatNumber(detailMetrics.totalPages) : '—'}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[11px] text-[var(--text-muted)]">{t.collections.totalSize}</dt>
                      <dd className="text-sm font-semibold text-[var(--ink)]">
                        {detailMetrics.totalBytes > 0 ? formatFileSize(detailMetrics.totalBytes) : '—'}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[11px] text-[var(--text-muted)]">{t.collections.savedCollection}</dt>
                      <dd className="text-sm font-semibold text-[var(--ink)]">
                        {formatNumber(activeCollection.save_count)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Primary & Owner Actions */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  {firstBook && (
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => (onQuickRead ? onQuickRead(firstBook) : onSelectBook(firstBook))}
                      icon={<BookOpen className="w-4 h-4" />}
                    >
                      {t.collections.startReading}
                    </Button>
                  )}

                  {!activeCollection.isSamplePreview && (
                    <Button
                      variant={activeCollection.i_saved ? 'primary' : 'secondary'}
                      size="md"
                      onClick={handleToggleSave}
                      icon={<Bookmark className="w-4 h-4" />}
                    >
                      {activeCollection.i_saved
                        ? t.collections.savedCollection
                        : t.collections.saveCollection}
                    </Button>
                  )}

                  {isOwnerOrStaff && (
                    <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setIsAddBookOpen(true)}
                        icon={<Plus className="w-3.5 h-3.5" />}
                      >
                        {t.collections.addBookBtn}
                      </Button>

                      {items.length > 1 && (
                        <Button
                          variant={manageOrderMode ? 'primary' : 'ghost'}
                          size="sm"
                          onClick={() => setManageOrderMode((v) => !v)}
                        >
                          {manageOrderMode ? t.collections.doneManaging : t.collections.manageOrder}
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingCollection(activeCollection);
                          setIsFormOpen(true);
                        }}
                        icon={<Edit3 className="w-3.5 h-3.5" />}
                      >
                        {t.collections.editCollection}
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsDeleteModalOpen(true)}
                        icon={<Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />}
                      >
                        {t.collections.deleteCollection}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Ordered Volume / Chapter Ledger */}
            <section className="flex flex-col gap-4">
              <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
                <h2 className="text-lg sm:text-xl font-display font-bold text-[var(--ink)]">
                  {lang === 'bn' ? 'সংকলনের বইসমূহ' : 'Volumes in this Collection'}
                </h2>
                <span className="text-xs text-[var(--muted)] tabular-nums">
                  {t.collections.booksCount(formatNumber(items.length))}
                </span>
              </div>

              {items.length === 0 ? (
                <EmptyState
                  title={t.collections.emptyBooksInCollection}
                  description={t.collections.emptyBooksDesc}
                  actionLabel={isOwnerOrStaff ? t.collections.addBookBtn : undefined}
                  onAction={isOwnerOrStaff ? () => setIsAddBookOpen(true) : undefined}
                />
              ) : (
                <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)] overflow-hidden">
                  {items.map((item, idx) => {
                    const bk = item.book;
                    if (!bk) return null;
                    return (
                      <div
                        key={item.book_id}
                        className="p-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/40 transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <span className="w-7 text-xs font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>

                          <button
                            type="button"
                            onClick={() => onSelectBook(bk)}
                            className="w-11 aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden border border-[var(--line)] shrink-0 cursor-pointer"
                          >
                            <BookCoverVisual book={bk} size="sm" />
                          </button>

                          <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                            <div className="flex items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums flex-wrap">
                              {item.volume_label && (
                                <>
                                  <span className="font-semibold text-[var(--brand)]">
                                    {item.volume_label}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span>{bk.category}</span>
                              {bk.pages ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {formatNumber(bk.pages)} {t.browse.pagesShort}
                                  </span>
                                </>
                              ) : null}
                              <span aria-hidden="true">·</span>
                              <span>{formatFileSize(bk.size_bytes)}</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => onSelectBook(bk)}
                              className="text-left text-sm sm:text-base font-display font-bold text-[var(--ink)] hover:text-[var(--brand)] truncate cursor-pointer"
                            >
                              {bk.title}
                            </button>

                            <span className="text-xs text-[var(--muted)] truncate">
                              {bk.author || t.book.unknownAuthor}
                            </span>

                            {item.curator_note && (
                              <p className="text-xs text-[var(--text-muted)] italic line-clamp-1 mt-0.5">
                                {item.curator_note}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Row Actions */}
                        <div className="flex items-center gap-2 shrink-0">
                          {manageOrderMode && isOwnerOrStaff ? (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveBook(idx, -1)}
                                aria-label="Move up"
                                className="w-8 h-8 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--brand)] disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === items.length - 1}
                                onClick={() => handleMoveBook(idx, 1)}
                                aria-label="Move down"
                                className="w-8 h-8 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--brand)] disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveBook(item)}
                                aria-label="Remove"
                                className="w-8 h-8 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              {onQuickRead && (
                                <button
                                  type="button"
                                  onClick={() => onQuickRead(bk)}
                                  className="min-h-[34px] px-3 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold hover:opacity-90 whitespace-nowrap cursor-pointer"
                                >
                                  {t.home.readNow}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onSelectBook(bk)}
                                className="hidden sm:inline-flex items-center min-h-[34px] px-3 rounded-lg border border-[var(--line)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--ink)] whitespace-nowrap cursor-pointer"
                              >
                                {lang === 'bn' ? 'বিস্তারিত' : 'Details'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* Modals */}
        <CollectionFormModal
          isOpen={isFormOpen}
          onClose={() => {
            setIsFormOpen(false);
            setEditingCollection(null);
          }}
          initialCollection={editingCollection}
          onSubmit={handleSaveForm}
        />

        <AddToCollectionModal
          isOpen={isAddBookOpen}
          onClose={() => setIsAddBookOpen(false)}
          targetCollection={activeCollection}
          existingBookIds={items.map((it) => it.book_id)}
          onUpdated={() => {
            if (activeCollection) loadDetail(activeCollection.id);
          }}
        />

        <Modal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          title={t.collections.deleteCollection}
          maxWidth="sm"
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[var(--ink)]">{t.collections.confirmDelete}</p>
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="ghost" onClick={() => setIsDeleteModalOpen(false)}>
                {t.states.cancel}
              </Button>
              <Button variant="danger" onClick={handleDelete}>
                {t.collections.deleteCollection}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // ═════════════════════════════════════════════════════════════
  // RENDER: DIRECTORY VIEW (#/collections)
  // ═════════════════════════════════════════════════════════════
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-7 sm:pt-10 pb-24 sm:pb-16 flex flex-col gap-7">
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated text-xs sm:text-sm font-medium animate-fade-in"
        >
          {toastMsg}
        </div>
      )}

      {/* Editorial Masthead */}
      <section className="flex flex-col gap-5 pb-6 border-b border-[var(--line)]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex flex-col gap-1 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
              {t.collections.title}
            </h1>
            <p className="text-sm text-[var(--muted)]">{t.collections.subtitle}</p>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto">
            <div className="relative flex-1 md:w-[260px]">
              <Search
                className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.collections.searchPlaceholder}
                aria-label={t.collections.searchPlaceholder}
                className="w-full min-h-[40px] pl-10 pr-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden focus:border-[var(--brand)]"
              />
            </div>

            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (!user) {
                  showToast(t.collections.loginRequired);
                  openAuthModal('signin');
                  return;
                }
                setEditingCollection(null);
                setIsFormOpen(true);
              }}
              icon={<Plus className="w-4 h-4" />}
              className="shrink-0 whitespace-nowrap !min-h-[40px]"
            >
              {t.collections.newCollection}
            </Button>
          </div>
        </div>

        {/* Interactive Segmented Kind Filter + Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: t.collections.allKinds },
                { id: 'somogro', label: t.collections.kindSomogro },
                { id: 'series', label: t.collections.kindSeries },
                { id: 'curated', label: t.collections.kindCurated },
                { id: 'reading_list', label: t.collections.kindReadingList },
              ] as Array<{ id: CollectionKind | 'all'; label: string }>
            ).map((tab) => {
              const active = kindFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKindFilter(tab.id)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
            {(
              [
                { id: 'popular', label: t.collections.sortPopular },
                { id: 'newest', label: t.collections.sortNewest },
                { id: 'books', label: t.collections.sortBooks },
              ] as Array<{ id: 'popular' | 'newest' | 'books'; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sortBy === s.id
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {isSampleMode && (
        <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3 text-xs text-[var(--muted)] flex items-center justify-between gap-3 flex-wrap">
          <span>{t.collections.samplePreviewNote}</span>
          <button
            type="button"
            onClick={() => {
              if (!user) openAuthModal('signin');
              else {
                setEditingCollection(null);
                setIsFormOpen(true);
              }
            }}
            className="font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer"
          >
            + {t.collections.newCollection}
          </button>
        </div>
      )}

      {loadingDir ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-72 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] shimmer-paper" />
          ))}
        </div>
      ) : dirError ? (
        <ErrorState message={dirError} onRetry={() => loadDirectory(false)} />
      ) : collections.length === 0 ? (
        <EmptyState
          title={t.collections.emptyDirectory}
          description={t.collections.emptyDirectoryDesc}
          actionLabel={t.collections.newCollection}
          onAction={() => {
            if (!user) openAuthModal('signin');
            else {
              setEditingCollection(null);
              setIsFormOpen(true);
            }
          }}
        />
      ) : (
        <div className="flex flex-col gap-8">
          {/* Featured / Lead Somogro Exhibition Card */}
          {featuredLead && (
            <section
              onClick={() => openCollection(featuredLead)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openCollection(featuredLead);
                }
              }}
              className="group grid grid-cols-1 md:grid-cols-12 items-stretch rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)] transition-colors overflow-hidden cursor-pointer"
            >
              <div className="md:col-span-5 bg-[var(--surface-subtle)] border-b md:border-b-0 md:border-r border-[var(--line)] flex items-center justify-center">
                <CollectionSpineStack collection={featuredLead} size="lg" />
              </div>

              <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-xs text-[var(--muted)] tabular-nums">
                    <span className="font-semibold text-[var(--brand)]">
                      {featuredLead.isSamplePreview
                        ? t.collections.samplePreviewBadge
                        : t.collections.featuredTag}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{getCollectionKindLabel(featuredLead.kind, t)}</span>
                    {featuredLead.author_focus && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{featuredLead.author_focus}</span>
                      </>
                    )}
                  </div>

                  <h2 className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors [text-wrap:balance]">
                    {featuredLead.name}
                  </h2>

                  {featuredLead.description && (
                    <p className="text-sm text-[var(--muted)] leading-relaxed line-clamp-3 max-w-prose">
                      {featuredLead.description}
                    </p>
                  )}
                </div>

                <div className="pt-4 border-t border-[var(--line-subtle)] flex items-center justify-between gap-4 text-xs tabular-nums">
                  <div className="flex items-center gap-3 text-[var(--muted)]">
                    <span className="font-semibold text-[var(--ink)]">
                      {t.collections.booksCount(formatNumber(featuredLead.book_count))}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{t.collections.savesCount(formatNumber(featuredLead.save_count))}</span>
                  </div>

                  <span className="font-semibold text-[var(--brand)] whitespace-nowrap">
                    {lang === 'bn' ? 'সমগ্র দেখুন →' : 'Open Collection →'}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Grid of Collections */}
          {gridCollections.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {gridCollections.map((coll) => (
                <CollectionCard
                  key={coll.id}
                  collection={coll}
                  onSelect={openCollection}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <CollectionFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingCollection(null);
        }}
        initialCollection={editingCollection}
        onSubmit={handleSaveForm}
      />
    </div>
  );
};
