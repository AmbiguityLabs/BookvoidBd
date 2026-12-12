import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Plus,
  Flame,
  CheckCircle2,
  Search,
  X,
  ImagePlus,
  Crop,
  Trash2,
  BookOpen,
  ArrowRight,
  Upload,
  ChevronUp,
} from 'lucide-react';
import type { BookRequest, Category, Book } from '../../types';
import {
  getTopRequests,
  getTopRequestsCacheKey,
  voteRequest,
  unvoteRequest,
  createBookRequest,
  uploadRequestCoverImage,
  getCategories,
  ensureUserCategory,
  isOtherCategoryPlaceholder,
  getBookById,
} from '../../api/supabase';
import { subscribeCacheKey } from '../../api/cache';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useTheme } from '../../context/ThemeContext';
import { VoteButton } from '../ui/VoteButton';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { ImageEditorModal, type ImageEditorResult } from '../ui/ImageEditorModal';
import { EmptyState, ErrorState } from '../ui/States';
import { Pagination } from '../ui/Pagination';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { quickCrop } from '../../utils/image';

interface DemandScreenProps {
  onSelectBook?: (book: Book) => void;
  onFulfillUpload?: (req: BookRequest) => void;
}

const MAX_NOTE_LENGTH = 350;
const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

/**
 * Tactile 2:3 miniature cover artwork used when a request has a photo OR
 * clean archival typographic spine artwork when no cover photo was attached.
 */
const RequestCoverVisual: React.FC<{
  title: string;
  author?: string | null;
  coverUrl?: string | null;
  size?: 'card' | 'drawer' | 'preview';
}> = React.memo(({ title, author, coverUrl, size = 'card' }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(coverUrl && failedUrl !== coverUrl);

  const sizeClass =
    size === 'drawer'
      ? 'w-[148px] sm:w-[172px]'
      : size === 'preview'
      ? 'w-[94px] sm:w-[104px]'
      : 'w-[70px] sm:w-[80px]';

  const cleanTitle = title.trim() || 'Untitled Book';
  const cleanAuthor = (author || '').trim();

  return (
    <div
      className={`relative ${sizeClass} aspect-[2/3] rounded-r-lg rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect shrink-0 bg-[var(--surface-subtle)] border border-[var(--line)]/70 select-none`}
    >
      {showImage ? (
        <img
          src={coverUrl!}
          alt={cleanTitle}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(coverUrl || null)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex flex-col justify-between p-2.5 pl-3.5 bg-gradient-to-br from-[var(--surface)] via-[var(--surface-subtle)] to-[var(--line)]/45 text-[var(--ink)]">
          <div className="flex items-center justify-between gap-1">
            <BookOpen
              className={`${
                size === 'drawer' ? 'w-4 h-4' : 'w-3 h-3'
              } text-[var(--brand)] opacity-80 shrink-0`}
            />
            <span className="h-[1px] flex-1 bg-[var(--line)]" aria-hidden="true" />
          </div>

          <div className="my-auto py-1">
            <p
              className={`font-display font-bold leading-tight text-[var(--ink)] break-words ${
                size === 'drawer'
                  ? 'text-sm line-clamp-4'
                  : size === 'preview'
                  ? 'text-[11px] line-clamp-4'
                  : 'text-[10px] line-clamp-3'
              }`}
            >
              {cleanTitle}
            </p>
          </div>

          <div className="pt-1 border-t border-[var(--line)]/70">
            <p
              className={`text-[var(--muted)] truncate ${
                size === 'drawer' ? 'text-[11px]' : 'text-[9px]'
              }`}
            >
              {cleanAuthor || 'OpenShelf'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});

RequestCoverVisual.displayName = 'RequestCoverVisual';

export const DemandScreen: React.FC<DemandScreenProps> = ({
  onSelectBook,
  onFulfillUpload,
}) => {
  const { user, isLoading: authLoading, openAuthModal } = useAuth();
  const { t, formatNumber, formatDate, lang } = useI18n();
  const { bengaliDigits } = useTheme();
  const uid = user?.id || 'anon';
  const reqSeqRef = useRef(0);

  const [statusFilter, setStatusFilter] = useState<'open' | 'fulfilled'>('open');
  const [sortOrder, setSortOrder] = useState<'votes' | 'new'>('votes');
  const [selectedCategory, setSelectedCategory] = useState<number | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const PAGE_SIZE = 16;

  // Slide-over Composer Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newCatId, setNewCatId] = useState<string>('');
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [newNote, setNewNote] = useState('');
  const [confirmRemoveCoverOpen, setConfirmRemoveCoverOpen] = useState(false);
  const {
    isArmed: isCoverRemoveArmed,
    trigger: triggerCoverRemoveDouble,
    onDoubleClick: onCoverRemoveDouble,
  } = useDoubleClickConfirm();

  // Cover image attachment state for request drawer
  const [coverSourceFile, setCoverSourceFile] = useState<File | null>(null);
  const [coverBlob, setCoverBlob] = useState<Blob | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverEditorOpen, setCoverEditorOpen] = useState(false);
  const [coverDragOver, setCoverDragOver] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Request Detail Drawer state
  const [detailRequest, setDetailRequest] = useState<BookRequest | null>(null);
  const [openingFulfilled, setOpeningFulfilled] = useState(false);

  const [toastMsg, showToast] = useToast(4000);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const suppressNextReqReloadRef = useRef(false);

  const setPreviewSafely = useCallback((nextUrl: string | null) => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    setCoverPreviewUrl(nextUrl);
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const resetFormState = useCallback(() => {
    setNewTitle('');
    setNewAuthor('');
    setNewCatId('');
    setCustomCategoryName('');
    setNewNote('');
    setCoverSourceFile(null);
    setCoverBlob(null);
    setPreviewSafely(null);
    setCoverEditorOpen(false);
    setCoverDragOver(false);
    setFormError(null);
  }, [setPreviewSafely]);

  const openComposerDrawer = useCallback(() => {
    if (!user) {
      openAuthModal('signin');
      return;
    }
    setFormError(null);
    setDrawerOpen(true);
  }, [user, openAuthModal]);

  const closeComposerDrawer = useCallback(() => {
    if (submitting) return;
    setDrawerOpen(false);
  }, [submitting]);

  // Body scroll lock & Escape key handling for drawers
  useEffect(() => {
    const hasDrawerOpen = drawerOpen || Boolean(detailRequest);
    if (!hasDrawerOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (coverEditorOpen) return;
      if (detailRequest) {
        setDetailRequest(null);
      } else if (drawerOpen && !submitting) {
        setDrawerOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen, detailRequest, coverEditorOpen, submitting]);

  // Support deep link hash like #/demand?new=1
  useEffect(() => {
    const checkHash = () => {
      const rawHash = window.location.hash.replace(/^#\/?/, '');
      const query = rawHash.split('?')[1];
      if (!query) return;
      try {
        const sp = new URLSearchParams(query);
        if (sp.get('new') === '1') {
          if (user) {
            setDrawerOpen(true);
          }
          window.history.replaceState(null, '', '#/demand');
        }
      } catch {}
    };
    checkHash();
  }, [user]);

  const loadRequests = useCallback(
    async (silent = false) => {
      const seq = ++reqSeqRef.current;
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const offset = (currentPage - 1) * PAGE_SIZE;
        const data = await getTopRequests({
          status: statusFilter,
          sort: sortOrder,
          categoryId: selectedCategory,
          limit: PAGE_SIZE + 1,
          offset,
        });
        if (seq !== reqSeqRef.current) return;

        if (data.length > PAGE_SIZE) {
          setRequests(data.slice(0, PAGE_SIZE));
          setHasNextPage(true);
        } else {
          setRequests(data);
          setHasNextPage(false);
        }
      } catch (err: any) {
        if (seq !== reqSeqRef.current) return;
        if (!silent) {
          setError(
            toUserFriendlyError(
              err,
              lang,
              lang === 'bn'
                ? 'বইয়ের চাহিদা তালিকা লোড করা যায়নি।'
                : 'Could not load book requests.'
            )
          );
        }
      } finally {
        if (!silent && seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [statusFilter, sortOrder, selectedCategory, currentPage, uid, lang]
  );

  useEffect(() => {
    let active = true;
    const loadCats = () => {
      getCategories()
        .then((cats) => {
          if (active) setCategories(cats);
        })
        .catch(console.warn);
    };
    loadCats();
    const unsub = subscribeCacheKey<Category[]>('categories', (cats) => {
      if (active) setCategories(cats);
    });
    window.addEventListener('ebookbd:categories_changed', loadCats);
    return () => {
      active = false;
      unsub();
      window.removeEventListener('ebookbd:categories_changed', loadCats);
    };
  }, []);

  useEffect(() => {
    if (authLoading) return;
    loadRequests(false);
  }, [authLoading, loadRequests]);

  useEffect(() => {
    if (authLoading) return;
    const offset = (currentPage - 1) * PAGE_SIZE;
    const cacheKey = getTopRequestsCacheKey({
      status: statusFilter,
      sort: sortOrder,
      categoryId: selectedCategory,
      limit: PAGE_SIZE + 1,
      offset,
    });
    const unsub = subscribeCacheKey<BookRequest[]>(cacheKey, (data) => {
      if (data.length > PAGE_SIZE) {
        setRequests(data.slice(0, PAGE_SIZE));
        setHasNextPage(true);
      } else {
        setRequests(data);
        setHasNextPage(false);
      }
      setLoading(false);
      setError(null);
    });
    const onRequestsChanged = () => {
      if (suppressNextReqReloadRef.current) {
        suppressNextReqReloadRef.current = false;
        return;
      }
      loadRequests(true);
    };
    window.addEventListener('ebookbd:requests_changed', onRequestsChanged);
    return () => {
      unsub();
      window.removeEventListener('ebookbd:requests_changed', onRequestsChanged);
    };
  }, [authLoading, statusFilter, sortOrder, selectedCategory, currentPage, uid, loadRequests]);

  // Keep detailRequest synced when votes update optimistically or via reload
  useEffect(() => {
    if (!detailRequest) return;
    const latest = requests.find((r) => r.id === detailRequest.id);
    if (latest) {
      setDetailRequest(latest);
    }
  }, [requests, detailRequest]);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Process picked / dropped / pasted cover image
  const acceptCoverFile = useCallback(
    async (file: File) => {
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        setFormError(
          lang === 'bn'
            ? 'শুধুমাত্র JPG, PNG, WebP বা AVIF ছবি ব্যবহার করুন।'
            : 'Please select a JPG, PNG, WebP, or AVIF image.'
        );
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setFormError(
          lang === 'bn'
            ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।'
            : 'Image size must be under 15 MB.'
        );
        return;
      }

      setFormError(null);
      setCoverSourceFile(file);

      try {
        const cropped = await quickCrop(file, 400, 600, 0.85, 'req_cover');
        setCoverBlob(cropped.blob);
        setPreviewSafely(cropped.previewUrl);
      } catch {
        const fallbackUrl = URL.createObjectURL(file);
        setCoverBlob(file);
        setPreviewSafely(fallbackUrl);
      }
    },
    [lang, setPreviewSafely]
  );

  // Support Ctrl+V image paste inside composer drawer
  useEffect(() => {
    if (!drawerOpen || coverEditorOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            const file = new File([blob], `pasted_cover_${Date.now()}.png`, {
              type: blob.type || 'image/png',
            });
            void acceptCoverFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [drawerOpen, coverEditorOpen, acceptCoverFile]);

  const handleCoverInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void acceptCoverFile(file);
  };

  const handleCoverDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setCoverDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void acceptCoverFile(file);
  };

  const handleCoverCropApply = (result: ImageEditorResult) => {
    setCoverBlob(result.blob);
    setPreviewSafely(result.previewUrl);
    setCoverEditorOpen(false);
  };

  const handleRemoveCover = () => {
    setCoverSourceFile(null);
    setCoverBlob(null);
    setPreviewSafely(null);
  };

  const handleVoteToggle = async (req: BookRequest) => {
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const prevVoted = !!req.i_voted;
    const prevCount = req.vote_count;

    setRequests((prev) =>
      prev.map((r) => {
        if (r.id === req.id) {
          return {
            ...r,
            i_voted: !prevVoted,
            vote_count: prevVoted ? Math.max(0, prevCount - 1) : prevCount + 1,
          };
        }
        return r;
      })
    );

    suppressNextReqReloadRef.current = true;
    try {
      if (prevVoted) {
        await unvoteRequest(req.id, user.id);
        showToast(lang === 'bn' ? 'ভোট প্রত্যাহার করা হয়েছে।' : 'Vote removed.');
      } else {
        await voteRequest(req.id, user.id);
        showToast(lang === 'bn' ? 'আপনার ভোট গৃহীত হয়েছে।' : 'Vote registered.');
      }
    } catch (err: any) {
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id === req.id) {
            return {
              ...r,
              i_voted: prevVoted,
              vote_count: prevCount,
            };
          }
          return r;
        })
      );
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ভোট সংরক্ষণে সমস্যা হয়েছে।' : 'Could not update vote.'
        )
      );
    } finally {
      suppressNextReqReloadRef.current = false;
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const cleanTitle = newTitle.trim();
    const cleanAuthor = newAuthor.trim();
    const cleanNote = newNote.trim();

    if (!cleanTitle) {
      setFormError(lang === 'bn' ? 'বইয়ের নাম লিখুন।' : 'Please enter the book title.');
      return;
    }

    if (cleanTitle.length < 2 || cleanTitle.length > 200) {
      setFormError(
        lang === 'bn'
          ? 'বইয়ের নাম ২ থেকে ২০০ অক্ষরের মধ্যে হতে হবে।'
          : 'Title must be between 2 and 200 characters.'
      );
      return;
    }

    if (cleanAuthor.length > 100) {
      setFormError(
        lang === 'bn'
          ? 'লেখকের নাম ১০০ অক্ষরের বেশি হতে পারবে না।'
          : 'Author name cannot exceed 100 characters.'
      );
      return;
    }

    if (cleanNote.length > MAX_NOTE_LENGTH) {
      setFormError(
        lang === 'bn'
          ? `নোট ${formatNumber(MAX_NOTE_LENGTH, bengaliDigits)} অক্ষরের বেশি হতে পারবে না।`
          : `Note cannot exceed ${MAX_NOTE_LENGTH} characters.`
      );
      return;
    }

    const selectedCatObj =
      newCatId && newCatId !== '__other__'
        ? categories.find((c) => String(c.id) === newCatId)
        : undefined;
    const isOtherSelected =
      newCatId === '__other__' ||
      Boolean(selectedCatObj && isOtherCategoryPlaceholder(selectedCatObj.name));
    const cleanCustomCat = customCategoryName.trim();

    if (isOtherSelected) {
      if (cleanCustomCat.length < 2) {
        setFormError(
          lang === 'bn'
            ? '"অন্যান্য" নির্বাচন করলে নতুন ক্যাটাগরির নাম লিখুন।'
            : 'Please specify the exact category name when selecting "Other".'
        );
        return;
      }
      if (cleanCustomCat.length > 50 || isOtherCategoryPlaceholder(cleanCustomCat)) {
        setFormError(
          lang === 'bn'
            ? 'সঠিক ক্যাটাগরির নাম লিখুন (২-৫০ অক্ষর, "অন্যান্য" নয়)।'
            : 'Enter a specific category name (2-50 chars, not "Other").'
        );
        return;
      }
    }

    setSubmitting(true);
    setFormError(null);

    try {
      let resolvedCatId: number | null = newCatId && newCatId !== '__other__' ? parseInt(newCatId, 10) : null;
      if (isOtherSelected) {
        const created = await ensureUserCategory(cleanCustomCat);
        if (created.id) {
          resolvedCatId = created.id;
          getCategories().then(setCategories).catch(() => {});
        }
      }

      let uploadedCoverUrl: string | null = null;
      if (coverBlob) {
        setUploadingCover(true);
        try {
          uploadedCoverUrl = await uploadRequestCoverImage(user.id, coverBlob);
        } finally {
          setUploadingCover(false);
        }
      }

      await createBookRequest({
        title: cleanTitle,
        author: cleanAuthor,
        categoryId: resolvedCatId,
        note: cleanNote,
        coverUrl: uploadedCoverUrl,
      });

      setDrawerOpen(false);
      resetFormState();
      setStatusFilter('open');
      setSortOrder('new');
      setCurrentPage(1);
      showToast(t.demand.requestSuccess);
    } catch (err: any) {
      const msg = String(err?.message || '');
      const code = String(err?.code || '');
      if (code === '23505' || msg.includes('23505') || msg.includes('আগে থেকেই আছে')) {
        setFormError(t.demand.duplicateError);
      } else if (code === 'P0001' || msg.includes('P0001') || msg.includes('সীমা')) {
        setFormError(t.demand.limitExceeded);
      } else {
        setFormError(
          toUserFriendlyError(
            err,
            lang,
            lang === 'bn' ? 'অনুরোধ জমা দিতে সমস্যা হয়েছে।' : 'Could not submit request.'
          )
        );
      }
    } finally {
      setUploadingCover(false);
      setSubmitting(false);
    }
  };

  const handleOpenFulfilledBook = async (bookId: string) => {
    if (!onSelectBook) return;
    setOpeningFulfilled(true);
    try {
      const bk = await getBookById(bookId);
      if (bk) {
        setDetailRequest(null);
        onSelectBook(bk);
      }
    } catch (err) {
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'বইটি খোলা যায়নি।' : 'Could not open book.'
        )
      );
    } finally {
      setOpeningFulfilled(false);
    }
  };

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return requests;
    return requests.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.author || '').toLowerCase().includes(q) ||
        (r.category_name || '').toLowerCase().includes(q) ||
        (r.note || '').toLowerCase().includes(q)
    );
  }, [requests, searchQuery]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Toast Notification Banner */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 z-[60] bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated flex items-center gap-2.5 animate-toast-in"
        >
          <span className="text-xs sm:text-sm font-medium">{toastMsg}</span>
        </div>
      )}

      {/* Editorial Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--line-subtle)] pb-5">
        <div className="flex flex-col gap-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
            {t.demand.title}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--muted)] max-w-2xl">
            {t.demand.subtitle}
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          className="group shrink-0 whitespace-nowrap self-start sm:self-auto"
          onClick={openComposerDrawer}
          icon={<AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-4 h-4" />}
        >
          {t.demand.newRequestBtn}
        </Button>
      </div>

      {/* Controls Bar: Underline Status Tabs + Search & Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--line-subtle)] pb-3">
        <div className="flex items-center gap-5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('open');
              setCurrentPage(1);
            }}
            className={`group relative pb-3 -mb-[13px] min-h-[40px] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              statusFilter === 'open'
                ? 'text-[var(--ink)] border-b-2 border-[var(--brand)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon
              icon={Flame}
              motion="pulse"
              hoverOnly={statusFilter !== 'open'}
              className={`w-3.5 h-3.5 ${statusFilter === 'open' ? 'text-[var(--brand)]' : ''}`}
            />
            <span>{t.demand.activeDemands}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('fulfilled');
              setCurrentPage(1);
            }}
            className={`group relative pb-3 -mb-[13px] min-h-[40px] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              statusFilter === 'fulfilled'
                ? 'text-[var(--ink)] border-b-2 border-[var(--brand)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon
              icon={CheckCircle2}
              motion="pop"
              hoverOnly={statusFilter !== 'fulfilled'}
              className={`w-3.5 h-3.5 ${statusFilter === 'fulfilled' ? 'text-[var(--brand)]' : ''}`}
            />
            <span>{t.demand.fulfilledDemands}</span>
          </button>
        </div>

        {/* Inline Search + Category + Sort */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto md:justify-end">
          <div className="relative flex-1 min-w-[180px] sm:w-56 md:w-64 sm:flex-none">
            <Search
              className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.demand.searchPlaceholder}
              aria-label={t.demand.searchPlaceholder}
              className="w-full min-h-[38px] pl-8 pr-8 py-1.5 text-xs rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:border-[var(--brand)] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t.demand.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {categories.length > 0 && (
            <select
              value={selectedCategory || ''}
              onChange={(e) => {
                setSelectedCategory(e.target.value ? parseInt(e.target.value, 10) : undefined);
                setCurrentPage(1);
              }}
              aria-label={t.demand.categoryOptional}
              className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] focus:outline-hidden focus:border-[var(--brand)] font-medium cursor-pointer"
            >
              <option value="">{t.demand.allCategories}</option>
              {categories.map((c) => (
                <option key={c.id || c.slug} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as 'votes' | 'new');
              setCurrentPage(1);
            }}
            aria-label={t.browse.sort}
            className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] focus:outline-hidden focus:border-[var(--brand)] font-medium cursor-pointer"
          >
            <option value="votes">{t.demand.sortByVotes}</option>
            <option value="new">{t.demand.sortByNew}</option>
          </select>
        </div>
      </div>

      {/* Main Requests Grid */}
      {loading ? (
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in"
          aria-hidden="true"
        >
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-stretch gap-4"
            >
              <div className="w-[72px] sm:w-[80px] aspect-[2/3] rounded-r-lg rounded-l-[3px] bg-[var(--surface-subtle)] shrink-0 shimmer-paper" />
              <div className="flex flex-col justify-between flex-1 py-1">
                <div className="space-y-2">
                  <div className="h-3 bg-[var(--surface-subtle)] rounded w-24 shimmer-paper" />
                  <div className="h-5 bg-[var(--surface-subtle)] rounded w-4/5 shimmer-paper" />
                  <div className="h-3.5 bg-[var(--surface-subtle)] rounded w-1/2 shimmer-paper" />
                </div>
                <div className="h-3 bg-[var(--surface-subtle)] rounded w-1/3 shimmer-paper" />
              </div>
              <div className="w-[48px] h-[52px] bg-[var(--surface-subtle)] rounded-xl shrink-0 self-start shimmer-paper" />
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => loadRequests(false)} />
      ) : requests.length === 0 ? (
        <EmptyState
          title={
            statusFilter === 'open'
              ? t.demand.emptyTitle
              : lang === 'bn'
              ? 'কোনো বই এখনো যুক্ত হয়নি'
              : 'No fulfilled requests yet'
          }
          description={t.demand.emptyDesc || undefined}
          actionLabel={t.demand.newRequestBtn}
          onAction={openComposerDrawer}
        />
      ) : filteredRequests.length === 0 ? (
        <EmptyState
          title={t.demand.noSearchMatches}
          description={searchQuery}
          actionLabel={t.demand.clearSearch}
          onAction={() => setSearchQuery('')}
        />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredRequests.map((req, idx) => {
              const isTop =
                !searchQuery.trim() &&
                idx === 0 &&
                currentPage === 1 &&
                statusFilter === 'open' &&
                req.vote_count > 0;

              const metaParts: Array<{ label: string; toneClass: string }> = [];
              if (isTop) {
                metaParts.push({
                  label: t.demand.topBadge,
                  toneClass: 'font-semibold text-[var(--vote)]',
                });
              }
              if (req.status === 'fulfilled') {
                metaParts.push({
                  label: t.demand.fulfilledBadge,
                  toneClass: 'font-semibold text-[var(--ok)]',
                });
              }
              if (req.category_name) {
                metaParts.push({
                  label: req.category_name,
                  toneClass: 'text-[var(--muted)]',
                });
              }
              if (req.created_at) {
                metaParts.push({
                  label: formatDate(req.created_at),
                  toneClass: 'text-[var(--text-muted)] tabular-nums',
                });
              }

              return (
                <article
                  key={req.id}
                  onClick={() => setDetailRequest(req)}
                  className="group bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)]/45 rounded-xl p-3.5 sm:p-4 flex items-stretch gap-3.5 sm:gap-4 transition-colors cursor-pointer"
                >
                  {/* Left: 2:3 Request Cover Thumbnail or Editorial Cover */}
                  <RequestCoverVisual
                    title={req.title}
                    author={req.author}
                    coverUrl={req.cover_url}
                    size="card"
                  />

                  {/* Center: Clean Editorial Metadata */}
                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-2 py-0.5">
                    <div className="min-w-0">
                      {metaParts.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] leading-tight mb-1">
                          {metaParts.map((part, pIdx) => (
                            <React.Fragment key={`${req.id}-meta-${pIdx}`}>
                              {pIdx > 0 && (
                                <span className="text-[var(--text-muted)]" aria-hidden="true">
                                  ·
                                </span>
                              )}
                              <span className={part.toneClass}>{part.label}</span>
                            </React.Fragment>
                          ))}
                        </div>
                      )}

                      <h3 className="text-base sm:text-[17px] font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] leading-snug line-clamp-2 transition-colors">
                        {req.title}
                      </h3>

                      <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                        <span className="text-[var(--text-muted)]">{t.book.by}</span>{' '}
                        <span className="font-medium text-[var(--ink)]">
                          {req.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}
                        </span>
                      </p>

                      {req.note && (
                        <p className="text-xs text-[var(--muted)]/90 line-clamp-2 mt-1.5 leading-relaxed">
                          {req.note}
                        </p>
                      )}
                    </div>

                    {/* Bottom micro-action row */}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {req.status === 'fulfilled' && req.fulfilled_book_id && onSelectBook ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenFulfilledBook(req.fulfilled_book_id!);
                          }}
                          className="text-xs font-semibold text-[var(--brand)] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <span>{t.demand.openBook}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-[var(--muted)] group-hover:text-[var(--brand)] transition-colors inline-flex items-center gap-1">
                          <span>{lang === 'bn' ? 'বিস্তারিত দেখুন' : 'View details'}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Vote Control */}
                  {req.status === 'open' && (
                    <div
                      className="shrink-0 flex flex-col items-end justify-start"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <VoteButton
                        count={req.vote_count}
                        iVoted={!!req.i_voted}
                        onToggle={() => handleVoteToggle(req)}
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          {!searchQuery.trim() && (
            <Pagination
              currentPage={currentPage}
              hasNextPage={hasNextPage}
              hasPrevPage={currentPage > 1}
              onPageChange={handlePageChange}
              itemsPerPage={PAGE_SIZE}
            />
          )}
        </div>
      )}

      {/* =====================================================================
          SLIDE-OVER COMPOSER DRAWER (Desktop Right Drawer / Mobile Bottom Sheet)
          ===================================================================== */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="request-composer-title"
          className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/55 backdrop-blur-xs animate-backdrop-in"
        >
          {/* Backdrop */}
          <div
            className="absolute inset-0"
            onClick={closeComposerDrawer}
            aria-hidden="true"
          />

          {/* Drawer Container */}
          <div className="relative w-full sm:max-w-[480px] bg-[var(--surface)] text-[var(--ink)] rounded-t-2xl sm:rounded-none sm:rounded-l-2xl border-t sm:border-t-0 sm:border-l border-[var(--line)] shadow-elevated max-h-[92dvh] sm:max-h-none sm:h-full flex flex-col overflow-hidden animate-sheet-up sm:animate-drawer-in-right z-10">
            {/* Mobile Drag Indicator */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
              <div className="w-10 h-1 bg-[var(--line)] rounded-full" />
            </div>

            {/* Sticky Drawer Header */}
            <div className="px-5 py-4 border-b border-[var(--line)] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2
                  id="request-composer-title"
                  className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] leading-tight"
                >
                  {t.demand.newRequestBtn}
                </h2>
                <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">
                  {t.demand.drawerSubtitle}
                </p>
              </div>
              <IconButton
                icon={<X className="w-5 h-5" />}
                aria-label={t.states.close}
                onClick={closeComposerDrawer}
                disabled={submitting}
              />
            </div>

            {/* Scrollable Form Content */}
            <form
              id="create-request-form"
              onSubmit={handleCreateRequest}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 flex flex-col gap-5"
            >
              {formError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-[var(--danger)] text-xs font-medium leading-relaxed"
                >
                  {formError}
                </div>
              )}

              {/* Cover Photo Attachment Studio */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {t.demand.attachCover}
                </span>

                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                  className="hidden"
                  onChange={handleCoverInputChange}
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setCoverDragOver(true);
                  }}
                  onDragLeave={() => setCoverDragOver(false)}
                  onDrop={handleCoverDrop}
                  className={`rounded-xl p-3.5 transition-colors flex items-center gap-4 border ${
                    coverDragOver
                      ? 'border-[var(--brand)] bg-[var(--brand-50)]'
                      : 'border-[var(--line)] bg-[var(--surface-subtle)]/55'
                  }`}
                >
                  {/* Live Book Cover Preview */}
                  <RequestCoverVisual
                    title={newTitle || t.demand.bookTitle}
                    author={newAuthor}
                    coverUrl={coverPreviewUrl}
                    size="preview"
                  />

                  {/* Photo Picker / Crop / Clear Controls */}
                  <div className="min-w-0 flex-1 flex flex-col gap-2.5">
                    {coverPreviewUrl ? (
                      <>
                        <div>
                          <p className="text-xs font-semibold text-[var(--ink)]">
                            {t.demand.previewLabel}
                          </p>
                          <p className="text-[11px] text-[var(--muted)] mt-0.5">
                            {t.demand.coverFormatHint}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCoverEditorOpen(true)}
                            disabled={submitting}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:border-[var(--brand)] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Crop className="w-3.5 h-3.5 text-[var(--brand)]" />
                            <span>{t.demand.cropCover}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => coverInputRef.current?.click()}
                            disabled={submitting}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:border-[var(--brand)] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <ImagePlus className="w-3.5 h-3.5 text-[var(--brand)]" />
                            <span>{t.demand.changeCover}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              triggerCoverRemoveDouble('demand-remove-cover', () =>
                                setConfirmRemoveCoverOpen(true)
                              )
                            }
                            onDoubleClick={() =>
                              onCoverRemoveDouble('demand-remove-cover', () =>
                                setConfirmRemoveCoverOpen(true)
                              )
                            }
                            disabled={submitting}
                            aria-label={t.demand.removeCover}
                            className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                              isCoverRemoveArmed('demand-remove-cover')
                                ? 'bg-[var(--danger)] text-white'
                                : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {isCoverRemoveArmed('demand-remove-cover')
                                ? lang === 'bn'
                                  ? 'আবার ক্লিক'
                                  : 'Click again'
                                : t.demand.removeCover}
                            </span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        disabled={submitting}
                        className="w-full text-left group flex flex-col gap-1.5 py-2 px-3 rounded-lg border border-dashed border-[var(--border-strong)] hover:border-[var(--brand)] bg-[var(--surface)]/75 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-md bg-[var(--brand)]/10 text-[var(--brand)] inline-flex items-center justify-center shrink-0">
                            <ImagePlus className="w-4 h-4" />
                          </span>
                          <span className="text-xs font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors">
                            {t.demand.coverUploadHint}
                          </span>
                        </div>
                        <span className="text-[11px] text-[var(--muted)] pl-9">
                          {t.demand.coverFormatHint}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <Input
                label={t.demand.bookTitle}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={lang === 'bn' ? 'যেমন: শঙ্খনীল কারাগার' : 'e.g. Sankhanil Karagar'}
                required
                autoFocus
              />

              <Input
                label={t.demand.author}
                value={newAuthor}
                onChange={(e) => setNewAuthor(e.target.value)}
                placeholder={lang === 'bn' ? 'লেখকের নাম লিখুন' : 'Author name'}
              />

              <Select
                label={t.demand.categoryOptional}
                value={newCatId}
                onChange={(e) => {
                  setNewCatId(e.target.value);
                  const chosen = categories.find((c) => String(c.id) === e.target.value);
                  if (e.target.value !== '__other__' && !(chosen && isOtherCategoryPlaceholder(chosen.name))) {
                    setCustomCategoryName('');
                  }
                }}
                options={[
                  { value: '', label: lang === 'bn' ? 'বিভাগ নির্বাচন করুন' : 'Select a topic' },
                  ...categories.map((c) => ({
                    value: String(c.id),
                    label: c.name,
                  })),
                  ...(!categories.some((c) => isOtherCategoryPlaceholder(c.name))
                    ? [
                        {
                          value: '__other__',
                          label:
                            t.demand.otherCategoryOption ||
                            (lang === 'bn' ? 'অন্যান্য (লিখে দিন)' : 'Other (specify)'),
                        },
                      ]
                    : []),
                ]}
              />

              {(() => {
                const chosenCat = categories.find((c) => String(c.id) === newCatId);
                const needsSpec =
                  newCatId === '__other__' ||
                  Boolean(chosenCat && isOtherCategoryPlaceholder(chosenCat.name));
                if (!needsSpec) return null;
                return (
                  <div className="p-3 rounded-xl border border-[var(--brand)]/35 bg-[var(--brand-50)]/50 animate-fade-in">
                    <Input
                      label={`${t.demand.otherCategorySpecifyLabel || (lang === 'bn' ? 'কোন ধরনের বই / নতুন ক্যাটাগরি?' : 'Specify exact category')} *`}
                      value={customCategoryName}
                      onChange={(e) => setCustomCategoryName(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'যেমন: অনুবাদ সাহিত্য, দর্শন, ভ্রমণকাহিনী...'
                          : 'e.g. Translated Fiction, Philosophy, Travelogue...'
                      }
                      maxLength={50}
                      required
                    />
                  </div>
                );
              })()}

              <div className="flex flex-col gap-1">
                <Textarea
                  label={t.demand.extraNoteOptional}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value.slice(0, MAX_NOTE_LENGTH))}
                  placeholder={
                    lang === 'bn'
                      ? 'প্রকাশনী, সংস্করণ বা নির্দিষ্ট কোনো খণ্ডের বিবরণ লিখুন...'
                      : 'Publisher, edition, or volume notes...'
                  }
                  rows={3}
                />
                <div className="flex justify-end text-[11px] text-[var(--text-muted)] tabular-nums">
                  {formatNumber(newNote.length, bengaliDigits)} / {formatNumber(MAX_NOTE_LENGTH, bengaliDigits)}
                </div>
              </div>
            </form>

            {/* Sticky Drawer Footer */}
            <div className="px-5 py-3.5 border-t border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-[var(--muted)] truncate">
                {uploadingCover ? t.demand.coverUploading : ''}
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={closeComposerDrawer}
                  disabled={submitting}
                >
                  {t.states.cancel}
                </Button>
                <Button
                  type="submit"
                  form="create-request-form"
                  variant="primary"
                  loading={submitting}
                  disabled={submitting || !newTitle.trim()}
                >
                  {t.demand.submitRequest}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SLIDE-OVER REQUEST DETAIL DRAWER
          ===================================================================== */}
      {detailRequest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="request-detail-title"
          className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/55 backdrop-blur-xs animate-backdrop-in"
        >
          <div
            className="absolute inset-0"
            onClick={() => setDetailRequest(null)}
            aria-hidden="true"
          />

          <div className="relative w-full sm:max-w-[440px] bg-[var(--surface)] text-[var(--ink)] rounded-t-2xl sm:rounded-none sm:rounded-l-2xl border-t sm:border-t-0 sm:border-l border-[var(--line)] shadow-elevated max-h-[90dvh] sm:max-h-none sm:h-full flex flex-col overflow-hidden animate-sheet-up sm:animate-drawer-in-right z-10">
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
              <div className="w-10 h-1 bg-[var(--line)] rounded-full" />
            </div>

            {/* Header */}
            <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-3 shrink-0">
              <h2
                id="request-detail-title"
                className="text-base font-display font-bold text-[var(--ink)] truncate"
              >
                {t.demand.detailTitle}
              </h2>
              <IconButton
                icon={<X className="w-5 h-5" />}
                aria-label={t.states.close}
                onClick={() => setDetailRequest(null)}
              />
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 flex flex-col gap-6">
              {/* Centered Book Cover Showcase */}
              <div className="flex justify-center py-2 bg-[var(--surface-subtle)]/50 rounded-xl border border-[var(--line-subtle)]">
                <RequestCoverVisual
                  title={detailRequest.title}
                  author={detailRequest.author}
                  coverUrl={detailRequest.cover_url}
                  size="drawer"
                />
              </div>

              {/* Typography & Unboxed Metadata */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--muted)]">
                  {detailRequest.status === 'fulfilled' && (
                    <>
                      <span className="font-semibold text-[var(--ok)]">
                        {t.demand.fulfilledBadge}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  {detailRequest.category_name && (
                    <>
                      <span>{detailRequest.category_name}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="tabular-nums">
                    {t.demand.requestedOn}: {formatDate(detailRequest.created_at)}
                  </span>
                </div>

                <h3 className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] leading-snug">
                  {detailRequest.title}
                </h3>

                <p className="text-sm text-[var(--muted)]">
                  <span className="text-[var(--text-muted)]">{t.book.by}</span>{' '}
                  <span className="font-semibold text-[var(--ink)]">
                    {detailRequest.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}
                  </span>
                </p>
              </div>

              {/* Reader Note */}
              {detailRequest.note && (
                <div className="pt-4 border-t border-[var(--line-subtle)] flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    {t.demand.extraNoteOptional}
                  </span>
                  <p className="text-sm text-[var(--ink)]/90 leading-relaxed whitespace-pre-line">
                    {detailRequest.note}
                  </p>
                </div>
              )}
            </div>

            {/* Sticky Action Footer */}
            <div className="px-5 py-3.5 border-t border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-3 shrink-0">
              {detailRequest.status === 'open' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleVoteToggle(detailRequest)}
                    aria-pressed={!!detailRequest.i_voted}
                    className={`min-h-[44px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                      detailRequest.i_voted
                        ? 'bg-[var(--vote-bg)] text-[var(--vote)] border border-[var(--vote)]/30'
                        : 'bg-[var(--surface-subtle)] text-[var(--ink)] hover:bg-[var(--vote-bg)] hover:text-[var(--vote)]'
                    }`}
                  >
                    <ChevronUp className="w-4 h-4 shrink-0" />
                    <span>{detailRequest.i_voted ? t.demand.unvoteBtn : t.demand.voteBtn}</span>
                    <span className="tabular-nums font-bold">
                      ({formatNumber(detailRequest.vote_count, bengaliDigits)})
                    </span>
                  </button>

                  {onFulfillUpload && (
                    <Button
                      type="button"
                      variant="primary"
                      onClick={() => {
                        const target = detailRequest;
                        setDetailRequest(null);
                        onFulfillUpload(target);
                      }}
                      icon={<Upload className="w-4 h-4" />}
                    >
                      {t.demand.fulfillNow}
                    </Button>
                  )}
                </>
              ) : detailRequest.status === 'fulfilled' &&
                detailRequest.fulfilled_book_id &&
                onSelectBook ? (
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  loading={openingFulfilled}
                  onClick={() => void handleOpenFulfilledBook(detailRequest.fulfilled_book_id!)}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  {t.demand.openBook}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => setDetailRequest(null)}
                >
                  {t.states.close}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cover Crop / Adjust Editor Modal */}
      <ImageEditorModal
        isOpen={coverEditorOpen}
        onClose={() => setCoverEditorOpen(false)}
        onApply={handleCoverCropApply}
        initialImageFile={coverSourceFile}
        initialImageUrl={!coverSourceFile ? coverPreviewUrl : null}
        mode="cover"
      />

      <ConfirmWarningModal
        isOpen={confirmRemoveCoverOpen}
        onClose={() => setConfirmRemoveCoverOpen(false)}
        onConfirm={() => {
          handleRemoveCover();
          setConfirmRemoveCoverOpen(false);
        }}
        title={lang === 'bn' ? 'সংযুক্ত কভার ছবি মুছে ফেলবেন?' : 'Remove attached cover image?'}
        description={
          lang === 'bn'
            ? 'অনুরোধ ফর্ম থেকে বর্তমান কভার ছবিটি সরিয়ে ফেলা হবে।'
            : 'The current cover image will be removed from your book request.'
        }
        confirmLabel={t.demand.removeCover}
        tone="warning"
      />
    </div>
  );
};
