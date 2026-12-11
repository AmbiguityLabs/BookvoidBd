import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Bookmark,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  FileText,
  Globe,
  HelpCircle,
  Info,
  Layers,
  LayoutGrid,
  ListVideo,
  Lock,
  Palette,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
  User,
  type LucideIcon,
} from 'lucide-react';
import type {
  Book,
  BookCollection,
  CollectionAccentTone,
  CollectionBookItem,
  CollectionKind,
  ReaderPlaylistContext,
} from '../../types';
import {
  getPublicCollections,
  getMyCollections,
  getCollectionDetail,
  createCollection,
  updateCollection,
  deleteCollection,
  removeBookFromCollection,
  reorderCollectionBooks,
  updateCollectionBookItem,
  toggleCollectionSave,
  buildCatalogPreviewCollections,
} from '../../api/collections';
import { supabase } from '../../api/supabase';
import { readLocalPageHint } from '../../api/readerTransport';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { Button } from '../ui/Button';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { Input } from '../ui/Input';
import { BookCoverVisual } from '../ui/BookCard';
import { EmptyState, ErrorState } from '../ui/States';
import {
  CollectionCard,
  CollectionSpineStack,
  getCollectionKindLabel,
} from '../ui/CollectionCard';
import { CollectionFormModal } from '../ui/CollectionFormModal';
import { AddToCollectionModal } from '../ui/AddToCollectionModal';
import { BooklistGuideModal } from '../ui/BooklistGuideModal';
import { PublicProfileModal } from '../ui/PublicProfileModal';
import { AnimatedIcon, type IconMotion } from '../ui/AnimatedIcon';

let incCollectionViewRpcAvailable: boolean | null = null;

interface CollectionsScreenProps {
  initialCollectionIdOrSlug?: string | null;
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book, playlist?: ReaderPlaylistContext) => void;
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
  const [dirScope, setDirScope] = useState<'public' | 'mine'>('public');
  const [collections, setCollections] = useState<BookCollection[]>([]);
  const [loadingDir, setLoadingDir] = useState(true);
  const [dirError, setDirError] = useState<string | null>(null);
  const [isSampleMode, setIsSampleMode] = useState(false);
  const [kindFilter, setKindFilter] = useState<CollectionKind | 'all'>('all');
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'books'>('popular');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Detail / Playlist State
  const [activeCollection, setActiveCollection] = useState<BookCollection | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [manageOrderMode, setManageOrderMode] = useState(false);
  const [playlistFilter, setPlaylistFilter] = useState('');

  // Inline Part/Note Editor State
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editVolumeLabel, setEditVolumeLabel] = useState('');
  const [editCuratorNote, setEditCuratorNote] = useState('');
  const [savingItemMeta, setSavingItemMeta] = useState(false);

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<BookCollection | null>(null);
  const [isAddBookOpen, setIsAddBookOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [pendingRemoveItem, setPendingRemoveItem] = useState<CollectionBookItem | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [pendingVisibilityEdit, setPendingVisibilityEdit] = useState<{
    collection: BookCollection;
    values: {
      name: string;
      author_focus: string;
      description: string;
      kind: CollectionKind;
      accent_tone: CollectionAccentTone;
      is_public: boolean;
    };
  } | null>(null);
  const [visibilitySaveBusy, setVisibilitySaveBusy] = useState(false);
  const {
    isArmed,
    trigger: triggerDouble,
    onDoubleClick: onDoubleTrigger,
  } = useDoubleClickConfirm();
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [curatorModalTarget, setCuratorModalTarget] = useState<{
    id: string;
    name?: string | null;
  } | null>(null);

  // Folded descriptions / intros (all collapsed by default)
  const [dirSubtitleOpen, setDirSubtitleOpen] = useState(false);
  const [detailDescOpen, setDetailDescOpen] = useState(false);
  const [howMadeOpen, setHowMadeOpen] = useState(false);
  const [featuredDescOpen, setFeaturedDescOpen] = useState(false);
  const [sampleInfoOpen, setSampleInfoOpen] = useState(false);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setDetailDescOpen(false);
    setHowMadeOpen(false);
    setExpandedNotes({});
  }, [activeCollection?.id]);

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
      if (dirScope === 'mine') {
        if (!user) {
          if (seq === dirSeqRef.current) {
            setCollections([]);
            setIsSampleMode(false);
            setDirError(null);
          }
          return;
        }
        const { owned, saved } = await getMyCollections(user.id);
        if (seq !== dirSeqRef.current) return;

        // Deduplicate owned + saved playlists
        const seen = new Set<string>();
        let merged = [...owned, ...saved].filter((c) => {
          if (seen.has(c.id)) return false;
          seen.add(c.id);
          return true;
        });

        if (kindFilter !== 'all') {
          merged = merged.filter((c) => c.kind === kindFilter);
        }
        if (debouncedSearch.trim()) {
          const q = debouncedSearch.trim().toLowerCase();
          merged = merged.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              (c.author_focus || '').toLowerCase().includes(q) ||
              (c.description || '').toLowerCase().includes(q)
          );
        }
        if (sortBy === 'newest') {
          merged.sort((a, b) => b.created_at.localeCompare(a.created_at));
        } else if (sortBy === 'books') {
          merged.sort((a, b) => (b.book_count || 0) - (a.book_count || 0));
        } else {
          merged.sort((a, b) => (b.save_count || 0) - (a.save_count || 0));
        }

        setCollections(merged);
        setIsSampleMode(false);
        setDirError(null);
        return;
      }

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
        setDirError(toUserFriendlyError(err, lang, t.states.errorDefault));
        setCollections([]);
      }
    } finally {
      if (!silent && seq === dirSeqRef.current) {
        setLoadingDir(false);
      }
    }
  }, [dirScope, user, kindFilter, debouncedSearch, sortBy, uid, lang, t.states.errorDefault]);

  useEffect(() => {
    if (authLoading) return;
    if (!initialCollectionIdOrSlug) {
      setActiveCollection(null);
      setDetailError(null);
      setManageOrderMode(false);
      setPlaylistFilter('');
      setEditingItemId(null);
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
        if (!silent && detail && !detail.isSamplePreview && incCollectionViewRpcAvailable !== false) {
          supabase.rpc('inc_collection_view', { p_collection_id: detail.id }).then(
            ({ error }) => {
              if (!error) incCollectionViewRpcAvailable = true;
              else if (String(error.code || '') === 'PGRST202' || String(error.code || '') === '42883') {
                incCollectionViewRpcAvailable = false;
              }
            },
            () => {}
          );
        }
      } catch (err: any) {
        if (seq !== detailSeqRef.current) return;
        console.warn('Load collection detail error:', err);
        if (!silent) {
          setDetailError(toUserFriendlyError(err, lang, t.states.errorDefault));
          setActiveCollection(null);
        }
      } finally {
        if (!silent && seq === detailSeqRef.current) {
          setLoadingDetail(false);
        }
      }
    },
    [uid, lang, t.states.errorDefault]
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
    setPlaylistFilter('');
    setEditingItemId(null);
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
    setPlaylistFilter('');
    setEditingItemId(null);
    if (onOpenCollectionRoute) {
      onOpenCollectionRoute(null);
    } else {
      window.location.hash = '#/collections';
    }
  };

  const handlePlayBook = (book: Book, index: number) => {
    if (!activeCollection) {
      onSelectBook(book);
      return;
    }
    const items = activeCollection.items || [];
    if (onQuickRead) {
      onQuickRead(book, {
        collection: activeCollection,
        items,
        currentIndex: index,
      });
    } else {
      onSelectBook(book);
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
      if (editingCollection.is_public !== values.is_public) {
        setPendingVisibilityEdit({ collection: editingCollection, values });
        return;
      }
      const updated = await updateCollection(editingCollection.id, user.id, values);
      setActiveCollection((prev) =>
        prev && prev.id === updated.id ? { ...prev, ...updated } : prev
      );
      showToast(lang === 'bn' ? 'বুকলিস্ট আপডেট করা হয়েছে!' : 'Booklist updated!');
    } else {
      const created = await createCollection(user.id, values);
      showToast(lang === 'bn' ? 'নতুন বুকলিস্ট তৈরি হয়েছে!' : 'New booklist created!');
      openCollection(created);
    }
  };

  const handleConfirmVisibilityEdit = async () => {
    if (!user || !pendingVisibilityEdit || visibilitySaveBusy) return;
    setVisibilitySaveBusy(true);
    try {
      const { collection, values } = pendingVisibilityEdit;
      const updated = await updateCollection(collection.id, user.id, values);
      setActiveCollection((prev) =>
        prev && prev.id === updated.id ? { ...prev, ...updated } : prev
      );
      setPendingVisibilityEdit(null);
      setEditingCollection(null);
      showToast(lang === 'bn' ? 'বুকলিস্ট আপডেট করা হয়েছে!' : 'Booklist updated!');
    } catch (err: any) {
      showToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setVisibilitySaveBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!user || !activeCollection || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await deleteCollection(activeCollection.id, user.id);
      setIsDeleteModalOpen(false);
      showToast(lang === 'bn' ? 'বুকলিস্ট মুছে ফেলা হয়েছে।' : 'Booklist deleted.');
      backToDirectory();
    } catch (err: any) {
      showToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setDeleteBusy(false);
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
      showToast(lang === 'bn' ? 'বুকলিস্টের লিংক কপি হয়েছে!' : 'Booklist link copied!');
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
      showToast(toUserFriendlyError(err, lang, t.states.errorDefault));
      loadDetail(activeCollection.id);
    }
  };

  const handleConfirmRemoveBook = async () => {
    const item = pendingRemoveItem;
    if (!user || !activeCollection || !item || removeBusy) return;
    setRemoveBusy(true);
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
      setPendingRemoveItem(null);
      showToast(lang === 'bn' ? 'বুকলিস্ট থেকে বইটি সরানো হয়েছে।' : 'Removed from booklist.');
    } catch (err: any) {
      showToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setRemoveBusy(false);
    }
  };

  const startEditingItemMeta = (item: CollectionBookItem) => {
    setEditingItemId(item.book_id);
    setEditVolumeLabel(item.volume_label || '');
    setEditCuratorNote(item.curator_note || '');
  };

  const handleSaveItemMeta = async (item: CollectionBookItem) => {
    if (!user || !activeCollection || savingItemMeta) return;
    setSavingItemMeta(true);
    const nextLabel = editVolumeLabel.trim() || null;
    const nextNote = editCuratorNote.trim() || null;
    try {
      await updateCollectionBookItem(activeCollection.id, item.book_id, user.id, {
        volume_label: nextLabel,
        curator_note: nextNote,
      });
      setActiveCollection((cur) => {
        if (!cur || !cur.items) return cur;
        return {
          ...cur,
          items: cur.items.map((it) =>
            it.book_id === item.book_id
              ? { ...it, volume_label: nextLabel, curator_note: nextNote }
              : it
          ),
        };
      });
      setEditingItemId(null);
      showToast(lang === 'bn' ? 'পর্বের তথ্য সংরক্ষিত হয়েছে।' : 'Episode details updated.');
    } catch (err: any) {
      showToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setSavingItemMeta(false);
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

  // Detect resume part from local reading hints across the playlist
  const resumeTarget = useMemo(() => {
    const items = activeCollection?.items || [];
    if (items.length === 0) return null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (!it.book) continue;
      const hint = readLocalPageHint(it.book_id);
      if (hint && hint > 1) {
        return { index: i, book: it.book, page: hint };
      }
    }
    return { index: 0, book: items[0].book, page: 1 };
  }, [activeCollection]);

  const filteredPlaylistItems = useMemo(() => {
    const items = activeCollection?.items || [];
    const indexed = items.map((item, idx) => ({ item, idx }));
    const q = playlistFilter.trim().toLowerCase();
    if (!q) return indexed;
    return indexed.filter(({ item }) => {
      const b = item.book;
      return (
        (b?.title || '').toLowerCase().includes(q) ||
        (b?.author || '').toLowerCase().includes(q) ||
        (item.volume_label || '').toLowerCase().includes(q) ||
        (item.curator_note || '').toLowerCase().includes(q)
      );
    });
  }, [activeCollection, playlistFilter]);

  const featuredLead = useMemo(() => {
    if (dirScope === 'mine' || searchQuery.trim() || kindFilter !== 'all') return null;
    return collections.find((c) => c.is_featured) || collections[0] || null;
  }, [collections, dirScope, searchQuery, kindFilter]);

  const gridCollections = useMemo(() => {
    if (!featuredLead) return collections;
    return collections.filter((c) => c.id !== featuredLead.id);
  }, [collections, featuredLead]);

  // ═════════════════════════════════════════════════════════════
  // RENDER: PLAYLIST DETAIL VIEW (#/collection/:idOrSlug)
  // ═════════════════════════════════════════════════════════════
  if (initialCollectionIdOrSlug || activeCollection) {
    const items = activeCollection?.items || [];
    const primaryBook = resumeTarget?.book || items[0]?.book || null;
    const primaryIdx = resumeTarget?.index ?? 0;
    const isResuming = Boolean(resumeTarget && resumeTarget.page > 1);

    return (
      <div className="w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
        {toastMsg && (
          <div
            role="status"
            className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated text-xs sm:text-sm font-medium animate-toast-in"
          >
            {toastMsg}
          </div>
        )}

        {/* Top Back Bar */}
        <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-3">
          <button
            type="button"
            onClick={backToDirectory}
            className="group inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <AnimatedIcon icon={ArrowLeft} motion="bounce" hoverOnly className="w-4 h-4" />
            <span>{t.collections.backToCollections}</span>
          </button>

          {activeCollection && !activeCollection.isSamplePreview && (
            <button
              type="button"
              onClick={handleShareCollection}
              className="group inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <AnimatedIcon icon={Share2} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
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
              <div className="rounded-xl bg-[var(--surface-subtle)]/65 px-4 py-3 text-xs text-[var(--muted)] flex items-center justify-between gap-3 flex-wrap">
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

            {/* YouTube-Style Frameless 2-Column Playlist Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-8 items-start min-w-0">
              {/* Left Sticky Playlist Summary (Blended cleanly on --bg) */}
              <aside className="lg:col-span-4 min-w-0 w-full lg:sticky lg:top-20 flex flex-col gap-4">
                <div className="rounded-xl overflow-hidden bg-[var(--surface-subtle)]">
                  <CollectionSpineStack
                    collection={activeCollection}
                    size="lg"
                    showPlaylistOverlay={false}
                    borderless
                  />
                </div>

                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-xs text-[var(--muted)] flex-wrap">
                      <span className="font-semibold text-[var(--brand)] inline-flex items-center gap-1">
                        <AnimatedIcon icon={ListVideo} motion="float" className="w-3.5 h-3.5" />
                        <span>{getCollectionKindLabel(activeCollection.kind, t)}</span>
                      </span>
                      {activeCollection.author_focus && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeCollection.author_focus}</span>
                        </>
                      )}
                    </div>

                    <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
                      {activeCollection.name}
                    </h1>

                    <div className="flex items-center gap-2 text-xs text-[var(--muted)] flex-wrap">
                      <span>{t.collections.curatorPrefix}</span>
                      {!activeCollection.isSamplePreview && activeCollection.owner_id ? (
                        <button
                          type="button"
                          onClick={() =>
                            setCuratorModalTarget({
                              id: activeCollection.owner_id,
                              name: activeCollection.owner_name,
                            })
                          }
                          className="inline-flex items-center gap-1 font-semibold text-[var(--ink)] hover:text-[var(--brand)] underline decoration-[var(--line)] underline-offset-4 transition-colors cursor-pointer"
                        >
                          <User className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                          <span>{activeCollection.owner_name || t.book.contributor}</span>
                        </button>
                      ) : (
                        <strong className="text-[var(--ink)] font-medium">
                          {activeCollection.owner_name || t.book.contributor}
                        </strong>
                      )}
                    </div>

                    {activeCollection.description && (
                      <div className="flex flex-col gap-1 pt-1">
                        <button
                          type="button"
                          onClick={() => setDetailDescOpen((prev) => !prev)}
                          aria-expanded={detailDescOpen}
                          className="group inline-flex items-center gap-1.5 self-start text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                          <span>{t.book.description}</span>
                          {detailDescOpen ? (
                            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                          )}
                        </button>
                        {detailDescOpen && (
                          <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed animate-fade-in">
                            {activeCollection.description}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Clean Tabular Playlist Stats */}
                  <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-[var(--line-subtle)] tabular-nums">
                    <div className="flex flex-col">
                      <dt className="text-[11px] text-[var(--text-muted)]">{t.collections.booksLabel}</dt>
                      <dd className="text-sm font-semibold text-[var(--ink)]">
                        {t.collections.booksCount(formatNumber(detailMetrics.count))}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[11px] text-[var(--text-muted)]">{t.collections.savesLabel}</dt>
                      <dd className="text-sm font-semibold text-[var(--ink)]">
                        {formatNumber(activeCollection.save_count)}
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
                  </dl>

                  {/* Primary Playlist Read & Save Actions */}
                  <div className="flex flex-col gap-2 pt-2 border-t border-[var(--line-subtle)]">
                    {primaryBook && (
                      <Button
                        variant="primary"
                        size="md"
                        fullWidth
                        className="group !rounded-xl"
                        onClick={() => handlePlayBook(primaryBook, primaryIdx)}
                        icon={<AnimatedIcon icon={BookOpen} motion="flutter" className="w-4 h-4" />}
                      >
                        {isResuming
                          ? t.collections.continuePart(formatNumber(primaryIdx + 1))
                          : t.collections.startReading}
                      </Button>
                    )}

                    {!activeCollection.isSamplePreview && (
                      <Button
                        variant="secondary"
                        size="sm"
                        fullWidth
                        className="group !rounded-xl"
                        onClick={handleToggleSave}
                        icon={
                          <AnimatedIcon
                            icon={Bookmark}
                            motion={activeCollection.i_saved ? 'pop' : 'wiggle'}
                            hoverOnly={!activeCollection.i_saved}
                            fill={activeCollection.i_saved ? 'currentColor' : 'none'}
                            className={`w-4 h-4 ${activeCollection.i_saved ? 'text-[var(--brand)]' : ''}`}
                          />
                        }
                      >
                        {activeCollection.i_saved
                          ? t.collections.savedCollection
                          : t.collections.saveCollection}
                      </Button>
                    )}
                  </div>

                  {/* Curator Management Controls */}
                  {isOwnerOrStaff && (
                    <div className="pt-2 border-t border-[var(--line-subtle)] flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="group"
                        onClick={() => setIsAddBookOpen(true)}
                        icon={<AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-3.5 h-3.5" />}
                      >
                        {t.collections.addBookBtn}
                      </Button>

                      {items.length > 0 && (
                        <Button
                          variant={manageOrderMode ? 'primary' : 'ghost'}
                          size="sm"
                          onClick={() => {
                            setManageOrderMode((v) => !v);
                            setEditingItemId(null);
                          }}
                        >
                          {manageOrderMode ? t.collections.doneManaging : t.collections.manageOrder}
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="sm"
                        className="group"
                        onClick={() => {
                          setEditingCollection(activeCollection);
                          setIsFormOpen(true);
                        }}
                        icon={<AnimatedIcon icon={Edit3} motion="wiggle" hoverOnly className="w-3.5 h-3.5" />}
                      >
                        {t.collections.editCollection}
                      </Button>

                      {(() => {
                        const delCollArmed = isArmed(`delete-collection-${activeCollection.id}`);
                        return (
                          <button
                            type="button"
                            onClick={() => triggerDouble(`delete-collection-${activeCollection.id}`, () => setIsDeleteModalOpen(true))}
                            onDoubleClick={() => onDoubleTrigger(`delete-collection-${activeCollection.id}`, () => setIsDeleteModalOpen(true))}
                            title={
                              lang === 'bn'
                                ? 'বুকলিস্ট মুছতে ডাবল ক্লিক করুন'
                                : 'Double-click to delete booklist'
                            }
                            aria-label={t.collections.deleteCollection}
                            className={`group min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                              delCollArmed
                                ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                : 'px-3 text-[var(--danger)] hover:bg-[var(--danger-bg)]/70'
                            }`}
                          >
                            <AnimatedIcon icon={Trash2} motion="wiggle" hoverOnly={!delCollArmed} className="w-3.5 h-3.5 shrink-0" />
                            <span className="ml-1.5">
                              {delCollArmed
                                ? lang === 'bn'
                                  ? 'আবার ক্লিক'
                                  : 'Click again'
                                : t.collections.deleteCollection}
                            </span>
                          </button>
                        );
                      })()}
                    </div>
                  )}

                  {/* Collapsible: How This Booklist Was Curated */}
                  <div className="pt-2 border-t border-[var(--line-subtle)] flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={() => setHowMadeOpen((v) => !v)}
                      aria-expanded={howMadeOpen}
                      className="w-full flex items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--brand)] transition-colors cursor-pointer py-1"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                        <span>{t.collections.howThisWasMade}</span>
                      </span>
                      {howMadeOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                      )}
                    </button>

                    {howMadeOpen && (
                      <div className="rounded-xl bg-[var(--surface-subtle)]/65 border border-[var(--line-subtle)] p-3.5 flex flex-col gap-3 text-xs animate-fade-in">
                        <p className="text-[11px] font-medium text-[var(--muted)]">
                          {t.collections.curatedBreakdownHint}
                        </p>
                        <ul className="flex flex-col gap-2 text-[var(--ink)]">
                          <li className="flex items-start gap-2">
                            <Layers className="w-3.5 h-3.5 text-[var(--brand)] shrink-0 mt-0.5" />
                            <span>
                              <strong>{t.collections.kindLabel}:</strong>{' '}
                              {getCollectionKindLabel(activeCollection.kind, t)}
                              {activeCollection.author_focus ? ` · ${activeCollection.author_focus}` : ''}
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <Palette className="w-3.5 h-3.5 text-[var(--brand)] shrink-0 mt-0.5" />
                            <span className="inline-flex items-center gap-1.5 flex-wrap">
                              <strong>{t.collections.toneLabel}:</strong>
                              <span>
                                {activeCollection.accent_tone === 'rust'
                                  ? t.collections.toneRust
                                  : activeCollection.accent_tone === 'indigo'
                                  ? t.collections.toneIndigo
                                  : activeCollection.accent_tone === 'amber'
                                  ? t.collections.toneAmber
                                  : activeCollection.accent_tone === 'crimson'
                                  ? t.collections.toneCrimson
                                  : t.collections.toneEvergreen}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                                {activeCollection.is_public ? (
                                  <Globe className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                )}
                                <span>
                                  {activeCollection.is_public
                                    ? t.collections.visibilityPublicShort
                                    : t.collections.visibilityPrivateShort}
                                </span>
                              </span>
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--brand)] shrink-0 mt-0.5" />
                            <span>
                              {lang === 'bn'
                                ? `${formatNumber(items.length)}টি বই নির্দিষ্ট পাঠক্রমে সাজানো · ${formatNumber(
                                    items.filter((it) => Boolean(it.volume_label)).length
                                  )}টি পর্ব লেবেল · ${formatNumber(
                                    items.filter((it) => Boolean(it.curator_note)).length
                                  )}টি সংকলক নোট`
                                : `${formatNumber(items.length)} books ordered · ${formatNumber(
                                    items.filter((it) => Boolean(it.volume_label)).length
                                  )} labeled parts · ${formatNumber(
                                    items.filter((it) => Boolean(it.curator_note)).length
                                  )} curator notes`}
                            </span>
                          </li>
                        </ul>

                        <div className="pt-2 border-t border-[var(--line-subtle)] flex items-center justify-between gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setIsGuideOpen(true)}
                            className="inline-flex items-center gap-1 font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                          >
                            <HelpCircle className="w-3.5 h-3.5" />
                            <span>{t.collections.howToCreateBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!user) {
                                openAuthModal('signin');
                                return;
                              }
                              setEditingCollection(null);
                              setIsFormOpen(true);
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[var(--ink)] hover:text-[var(--brand)] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t.collections.newCollection}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </aside>

              {/* Right Column: Numbered Playlist Queue (Frameless directly on --bg) */}
              <section className="lg:col-span-8 min-w-0 w-full flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--line-subtle)] pb-3">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="text-lg sm:text-xl font-display font-bold text-[var(--ink)]">
                      {t.collections.playlistQueue}
                    </h2>
                    <span className="text-xs text-[var(--muted)] tabular-nums">
                      ({t.collections.booksCount(formatNumber(items.length))})
                    </span>
                  </div>

                  {items.length > 4 && (
                    <div className="group relative w-full sm:w-56">
                      <AnimatedIcon
                        icon={Search}
                        motion="pop"
                        hoverOnly
                        className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      />
                      <input
                        type="search"
                        value={playlistFilter}
                        onChange={(e) => setPlaylistFilter(e.target.value)}
                        placeholder={t.collections.searchInPlaylist}
                        aria-label={t.collections.searchInPlaylist}
                        className="w-full min-h-[36px] pl-8 pr-3 rounded-full bg-[var(--surface-subtle)]/90 focus:bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] text-xs focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35"
                      />
                    </div>
                  )}
                </div>

                {items.length === 0 ? (
                  <EmptyState
                    title={t.collections.emptyBooksInCollection}
                    description={t.collections.emptyBooksDesc}
                    actionLabel={isOwnerOrStaff ? t.collections.addBookBtn : undefined}
                    onAction={isOwnerOrStaff ? () => setIsAddBookOpen(true) : undefined}
                  />
                ) : filteredPlaylistItems.length === 0 ? (
                  <EmptyState
                    title={t.browse.noResults}
                    actionLabel={t.browse.clearFilters}
                    onAction={() => setPlaylistFilter('')}
                  />
                ) : (
                  <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
                    {filteredPlaylistItems.map(({ item, idx }) => {
                      const bk = item.book;
                      if (!bk) return null;
                      const localPage = readLocalPageHint(bk.id);
                      const isActivePart = isResuming && resumeTarget?.index === idx;
                      const isEditingThis = editingItemId === item.book_id;

                      return (
                        <div
                          key={item.book_id}
                          className={`py-3.5 px-2 -mx-2 rounded-xl flex flex-col gap-3 transition-colors ${
                            isActivePart
                              ? 'bg-[var(--brand)]/[0.05]'
                              : 'hover:bg-[var(--surface-subtle)]/45'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 sm:gap-4">
                            <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                              <span
                                className={`w-7 text-xs font-mono tabular-nums shrink-0 font-semibold ${
                                  isActivePart ? 'text-[var(--brand)]' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {String(idx + 1).padStart(2, '0')}
                              </span>

                              <button
                                type="button"
                                onClick={() => handlePlayBook(bk, idx)}
                                className="w-11 aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden book-cover-depth shrink-0 cursor-pointer group relative"
                                aria-label={`${t.home.readNow}: ${bk.title}`}
                              >
                                <BookCoverVisual book={bk} size="sm" />
                              </button>

                              <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                                <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums flex-wrap">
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
                                  {localPage && localPage > 1 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-[var(--brand)]">
                                        {t.reader.jumpToPage} {formatNumber(localPage)}
                                      </span>
                                    </>
                                  )}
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
                                  <div className="mt-0.5 flex flex-col gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedNotes((prev) => ({
                                          ...prev,
                                          [item.book_id]: !prev[item.book_id],
                                        }))
                                      }
                                      aria-expanded={!!expandedNotes[item.book_id]}
                                      title={t.book.description}
                                      className="inline-flex items-center gap-1 self-start text-[11px] text-[var(--muted)] hover:text-[var(--brand)] transition-colors cursor-pointer"
                                    >
                                      <FileText className="w-3 h-3 shrink-0" />
                                      {expandedNotes[item.book_id] ? (
                                        <ChevronUp className="w-3 h-3 shrink-0" />
                                      ) : (
                                        <ChevronDown className="w-3 h-3 shrink-0" />
                                      )}
                                    </button>
                                    {expandedNotes[item.book_id] && (
                                      <p className="text-xs text-[var(--text-muted)] italic leading-relaxed animate-fade-in">
                                        {item.curator_note}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Row Actions */}
                            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                              {manageOrderMode && isOwnerOrStaff ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isEditingThis ? setEditingItemId(null) : startEditingItemMeta(item)
                                    }
                                    aria-label={t.collections.editItemMeta}
                                    title={t.collections.editItemMeta}
                                    className={`group w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                                      isEditingThis
                                        ? 'bg-[var(--brand)]/15 text-[var(--brand)]'
                                        : 'bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-[var(--brand)]'
                                    }`}
                                  >
                                    <AnimatedIcon icon={Edit3} motion="wiggle" hoverOnly className="w-3.5 h-3.5" />
                                  </button>
                                  {!playlistFilter.trim() && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => handleMoveBook(idx, -1)}
                                        aria-label={t.collections.moveUp}
                                        title={t.collections.moveUp}
                                        className="group w-8 h-8 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--ink)] hover:text-[var(--brand)] disabled:opacity-35 cursor-pointer"
                                      >
                                        <AnimatedIcon icon={ArrowUp} motion="float" hoverOnly className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === items.length - 1}
                                        onClick={() => handleMoveBook(idx, 1)}
                                        aria-label={t.collections.moveDown}
                                        title={t.collections.moveDown}
                                        className="group w-8 h-8 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--ink)] hover:text-[var(--brand)] disabled:opacity-35 cursor-pointer"
                                      >
                                        <AnimatedIcon icon={ArrowDown} motion="drop" hoverOnly className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                  {(() => {
                                    const remArmed = isArmed(`remove-book-${item.book_id}`);
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => triggerDouble(`remove-book-${item.book_id}`, () => setPendingRemoveItem(item))}
                                        onDoubleClick={() => onDoubleTrigger(`remove-book-${item.book_id}`, () => setPendingRemoveItem(item))}
                                        aria-label={t.collections.removeBook}
                                        title={
                                          lang === 'bn'
                                            ? 'বইটি সরাতে ডাবল ক্লিক করুন'
                                            : 'Double-click to remove from list'
                                        }
                                        className={`group min-h-[32px] rounded-full flex items-center justify-center text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                                          remArmed
                                            ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                            : 'w-8 bg-[var(--surface-subtle)] text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                                        }`}
                                      >
                                        <AnimatedIcon icon={Trash2} motion="wiggle" hoverOnly={!remArmed} className="w-3.5 h-3.5 shrink-0" />
                                        {remArmed && (
                                          <span className="ml-1.5 animate-fade-in">
                                            {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })()}
                                </>
                              ) : (
                                <>
                                  {onQuickRead && (
                                    <button
                                      type="button"
                                      onClick={() => handlePlayBook(bk, idx)}
                                      title={t.home.readNow}
                                      aria-label={`${t.home.readNow}: ${bk.title}`}
                                      className="group w-9 h-9 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 inline-flex items-center justify-center shrink-0 transition-opacity cursor-pointer"
                                    >
                                      <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-4 h-4" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onSelectBook(bk)}
                                    title={lang === 'bn' ? 'বিস্তারিত' : 'Details'}
                                    aria-label={`${lang === 'bn' ? 'বিস্তারিত' : 'Details'}: ${bk.title}`}
                                    className="w-9 h-9 rounded-full bg-[var(--surface-subtle)] hover:bg-[var(--line)]/50 text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                  >
                                    <Info className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Inline Part Label & Episode Note Editor */}
                          {manageOrderMode && isOwnerOrStaff && isEditingThis && (
                            <div className="pt-2.5 border-t border-[var(--line-subtle)] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-4">
                                <Input
                                  label={t.collections.volumeLabel}
                                  value={editVolumeLabel}
                                  onChange={(e) => setEditVolumeLabel(e.target.value)}
                                  placeholder={t.collections.volumePlaceholder}
                                  maxLength={40}
                                />
                              </div>
                              <div className="sm:col-span-5">
                                <Input
                                  label={t.collections.curatorNoteLabel}
                                  value={editCuratorNote}
                                  onChange={(e) => setEditCuratorNote(e.target.value)}
                                  placeholder={t.collections.curatorNotePlaceholder}
                                  maxLength={280}
                                />
                              </div>
                              <div className="sm:col-span-3 flex items-center gap-2 justify-end">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingItemId(null)}
                                >
                                  {t.states.cancel}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  loading={savingItemMeta}
                                  onClick={() => handleSaveItemMeta(item)}
                                  icon={<AnimatedIcon icon={Check} motion="pop" className="w-3.5 h-3.5" />}
                                >
                                  {t.states.save}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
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

        <ConfirmWarningModal
          isOpen={isDeleteModalOpen}
          onClose={() => !deleteBusy && setIsDeleteModalOpen(false)}
          onConfirm={handleDelete}
          tone="danger"
          isLoading={deleteBusy}
          title={t.collections.deleteCollection}
          targetLabel={activeCollection?.name}
          description={t.collections.confirmDelete}
          confirmLabel={t.collections.deleteCollection}
        />

        <ConfirmWarningModal
          isOpen={Boolean(pendingRemoveItem)}
          onClose={() => !removeBusy && setPendingRemoveItem(null)}
          onConfirm={handleConfirmRemoveBook}
          tone="danger"
          isLoading={removeBusy}
          title={t.collections.removeBook}
          targetLabel={pendingRemoveItem?.book?.title}
          description={
            lang === 'bn'
              ? 'এই বইটি বুকলিস্ট থেকে সরিয়ে ফেলতে চান? লাইব্রেরির মূল বই অক্ষত থাকবে।'
              : 'Remove this book from the booklist? The book itself remains in the library.'
          }
          confirmLabel={t.collections.removeBook}
        />

        <ConfirmWarningModal
          isOpen={Boolean(pendingVisibilityEdit)}
          onClose={() => !visibilitySaveBusy && setPendingVisibilityEdit(null)}
          onConfirm={handleConfirmVisibilityEdit}
          tone="warning"
          isLoading={visibilitySaveBusy}
          title={
            pendingVisibilityEdit?.values.is_public
              ? lang === 'bn'
                ? 'বুকলিস্টটি পাবলিক করবেন?'
                : 'Make booklist public?'
              : lang === 'bn'
              ? 'বুকলিস্টটি ব্যক্তিগত করবেন?'
              : 'Make booklist private?'
          }
          targetLabel={pendingVisibilityEdit?.values.name}
          description={
            pendingVisibilityEdit?.values.is_public
              ? lang === 'bn'
                ? 'পাবলিক করলে সকল পাঠক এই বুকলিস্টটি দেখতে ও সংরক্ষণ করতে পারবেন।'
                : 'Making this booklist public makes it visible to all readers in the directory.'
              : lang === 'bn'
              ? 'ব্যক্তিগত করলে বুকলিস্টটি অন্য পাঠকদের কাছ থেকে আড়ালে থাকবে।'
              : 'Making this booklist private hides it from public visitors.'
          }
          confirmLabel={t.states.save}
        />

        <BooklistGuideModal
          isOpen={isGuideOpen}
          onClose={() => setIsGuideOpen(false)}
          onCreateClick={() => {
            if (!user) {
              showToast(t.collections.loginRequired);
              openAuthModal('signin');
              return;
            }
            setEditingCollection(null);
            setIsFormOpen(true);
          }}
        />

        <PublicProfileModal
          uploaderId={curatorModalTarget?.id || null}
          uploaderNameFallback={curatorModalTarget?.name}
          isOpen={Boolean(curatorModalTarget)}
          onClose={() => setCuratorModalTarget(null)}
          onSelectBook={onSelectBook}
        />
      </div>
    );
  }

  // ═════════════════════════════════════════════════════════════
  // RENDER: BOOKLIST DIRECTORY VIEW (#/collections)
  // ═════════════════════════════════════════════════════════════
  return (
    <div className="w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 pt-7 sm:pt-10 pb-24 sm:pb-16 flex flex-col gap-7">
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated text-xs sm:text-sm font-medium animate-toast-in"
        >
          {toastMsg}
        </div>
      )}

      {/* Editorial Playlist Directory Header (Frameless on --bg) */}
      <section className="flex flex-col gap-5 pb-5 border-b border-[var(--line-subtle)] min-w-0">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 min-w-0">
          <div className="flex flex-col gap-1 max-w-2xl min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
                {t.collections.title}
              </h1>
              <button
                type="button"
                onClick={() => setDirSubtitleOpen((prev) => !prev)}
                aria-expanded={dirSubtitleOpen}
                aria-label={t.collections.subtitle}
                title={t.collections.subtitle}
                className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                  dirSubtitleOpen
                    ? 'text-[var(--brand)] bg-[var(--brand)]/10'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Info className="w-4 h-4" />
              </button>
            </div>
            {dirSubtitleOpen && (
              <p className="text-sm text-[var(--muted)] animate-fade-in">{t.collections.subtitle}</p>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full md:w-auto min-w-0">
            <div className="group relative flex-1 min-w-[160px] md:w-[260px]">
              <AnimatedIcon
                icon={Search}
                motion="pop"
                hoverOnly
                className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.collections.searchPlaceholder}
                aria-label={t.collections.searchPlaceholder}
                className="w-full min-h-[40px] pl-10 pr-3 rounded-full bg-[var(--surface-subtle)]/90 focus:bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 transition-colors"
              />
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsGuideOpen(true)}
              icon={<HelpCircle className="w-4 h-4" />}
              className="shrink-0 whitespace-nowrap !min-h-[40px] !rounded-xl"
            >
              {t.collections.howToCreateBtn}
            </Button>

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
              icon={<AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-4 h-4" />}
              className="group shrink-0 whitespace-nowrap !min-h-[40px] !rounded-xl"
            >
              {t.collections.newCollection}
            </Button>
          </div>
        </div>

        {/* Borderless Soft Pill Controls + Animated Icons */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 w-full min-w-0">
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
            {/* Scope Toggle: Explore All vs My Booklists */}
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-subtle)]/80 rounded-full w-fit max-w-full min-w-0">
              {(
                [
                  { id: 'public', label: t.collections.scopePublic, icon: Globe, motion: 'sway' as IconMotion },
                  { id: 'mine', label: t.collections.scopeMine, icon: User, motion: 'pop' as IconMotion },
                ] as const
              ).map((sc) => {
                const active = dirScope === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    aria-label={sc.label}
                    title={sc.label}
                    aria-pressed={active}
                    onClick={() => setDirScope(sc.id)}
                    className={`group min-h-[34px] py-1 text-xs font-semibold rounded-full transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center justify-center cursor-pointer ${
                      active
                        ? 'px-3.5 bg-[var(--brand)] text-[var(--brand-ink)] shadow-2xs'
                        : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <AnimatedIcon icon={sc.icon} motion={sc.motion} hoverOnly={!active} className="w-3.5 h-3.5 shrink-0" />
                    {active && (
                      <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                        {sc.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-subtle)]/80 rounded-full w-fit max-w-full min-w-0">
              {(
                [
                  { id: 'all', label: t.collections.allKinds, icon: LayoutGrid, motion: 'pop' as IconMotion },
                  { id: 'series', label: t.collections.kindSeries, icon: Layers, motion: 'float' as IconMotion },
                  { id: 'curated', label: t.collections.kindCurated, icon: ListVideo, motion: 'bounce' as IconMotion },
                  { id: 'somogro', label: t.collections.kindSomogro, icon: BookMarked, motion: 'flutter' as IconMotion },
                  { id: 'reading_list', label: t.collections.kindReadingList, icon: Clock, motion: 'sway' as IconMotion },
                ] as Array<{
                  id: CollectionKind | 'all';
                  label: string;
                  icon: LucideIcon;
                  motion: IconMotion;
                }>
              ).map((tab) => {
                const active = kindFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-label={tab.label}
                    title={tab.label}
                    aria-pressed={active}
                    onClick={() => setKindFilter(tab.id)}
                    className={`group min-h-[34px] py-1 text-xs font-semibold rounded-full transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center justify-center cursor-pointer ${
                      active
                        ? 'px-3.5 bg-[var(--surface)] text-[var(--ink)] shadow-2xs'
                        : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <AnimatedIcon
                      icon={tab.icon}
                      motion={tab.motion}
                      hoverOnly={!active}
                      className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--brand)]' : ''}`}
                    />
                    {active && (
                      <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                        {tab.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-subtle)]/80 rounded-full w-fit max-w-full min-w-0">
            {(
              [
                { id: 'popular', label: t.collections.sortPopular, icon: Bookmark, motion: 'pop' as IconMotion },
                { id: 'newest', label: t.collections.sortNewest, icon: Clock, motion: 'sway' as IconMotion },
                { id: 'books', label: t.collections.sortBooks, icon: BookOpen, motion: 'flutter' as IconMotion },
              ] as Array<{
                id: 'popular' | 'newest' | 'books';
                label: string;
                icon: LucideIcon;
                motion: IconMotion;
              }>
            ).map((s) => {
              const active = sortBy === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={s.label}
                  title={s.label}
                  aria-pressed={active}
                  onClick={() => setSortBy(s.id)}
                  className={`group min-h-[32px] py-1 text-xs font-medium rounded-full transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center justify-center cursor-pointer ${
                    active
                      ? 'px-3 bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                      : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <AnimatedIcon
                    icon={s.icon}
                    motion={s.motion}
                    hoverOnly={!active}
                    className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--brand)]' : ''}`}
                  />
                  {active && (
                    <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                      {s.label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {isSampleMode && (
        <div className="rounded-xl bg-[var(--surface-subtle)]/75 px-3.5 py-2.5 text-xs text-[var(--muted)] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setSampleInfoOpen((prev) => !prev)}
              aria-expanded={sampleInfoOpen}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Info className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
              <span>{t.collections.samplePreviewBadge}</span>
              {sampleInfoOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!user) openAuthModal('signin');
                else {
                  setEditingCollection(null);
                  setIsFormOpen(true);
                }
              }}
              className="font-semibold text-[var(--brand)] hover:underline whitespace-nowrap cursor-pointer inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.collections.newCollection}</span>
            </button>
          </div>
          {sampleInfoOpen && (
            <p className="text-xs text-[var(--muted)] leading-relaxed animate-fade-in">
              {t.collections.samplePreviewNote}
            </p>
          )}
        </div>
      )}

      {dirScope === 'mine' && !user ? (
        <EmptyState
          title={t.collections.loginRequired}
          description={t.collections.emptyPersonalDesc}
          actionLabel={t.profile.login}
          onAction={() => openAuthModal('signin')}
        />
      ) : loadingDir ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-64 rounded-xl bg-[var(--surface-subtle)] shimmer-paper" />
          ))}
        </div>
      ) : dirError ? (
        <ErrorState message={dirError} onRetry={() => loadDirectory(false)} />
      ) : collections.length === 0 ? (
        <EmptyState
          title={dirScope === 'mine' ? t.collections.emptyPersonal : t.collections.emptyDirectory}
          description={dirScope === 'mine' ? t.collections.emptyPersonalDesc : t.collections.emptyDirectoryDesc}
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
          {/* Featured Playlist Exhibition (Frameless YouTube-style blend) */}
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
              className="group grid grid-cols-1 md:grid-cols-12 gap-5 md:gap-7 items-center cursor-pointer min-w-0"
            >
              <div className="md:col-span-5 min-w-0 rounded-xl overflow-hidden bg-[var(--surface-subtle)] flex items-center justify-center">
                <CollectionSpineStack
                  collection={featuredLead}
                  size="lg"
                  showPlaylistOverlay
                  borderless
                />
              </div>

              <div className="md:col-span-7 min-w-0 flex flex-col justify-between gap-4 py-1">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-xs text-[var(--muted)] tabular-nums flex-wrap">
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
                    <div className="flex flex-col gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFeaturedDescOpen((prev) => !prev);
                        }}
                        aria-expanded={featuredDescOpen}
                        className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-[var(--muted)] hover:text-[var(--brand)] cursor-pointer"
                      >
                        <Info className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.book.description}</span>
                        {featuredDescOpen ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>
                      {featuredDescOpen && (
                        <p className="text-sm text-[var(--muted)] leading-relaxed max-w-prose animate-fade-in">
                          {featuredLead.description}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--line-subtle)] flex items-center justify-between gap-4 text-xs tabular-nums">
                  <div className="flex items-center gap-3 text-[var(--muted)]">
                    <span className="font-semibold text-[var(--ink)]">
                      {t.collections.booksCount(formatNumber(featuredLead.book_count))}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{t.collections.savesCount(formatNumber(featuredLead.save_count))}</span>
                  </div>

                  <span className="font-semibold text-[var(--brand)] whitespace-nowrap">
                    {t.collections.openBooklist}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Grid of Booklists & Franchises */}
          {gridCollections.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {gridCollections.map((coll) => (
                <CollectionCard
                  key={coll.id}
                  collection={coll}
                  frameless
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

      <BooklistGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        onCreateClick={() => {
          if (!user) {
            showToast(t.collections.loginRequired);
            openAuthModal('signin');
            return;
          }
          setEditingCollection(null);
          setIsFormOpen(true);
        }}
      />
    </div>
  );
};
