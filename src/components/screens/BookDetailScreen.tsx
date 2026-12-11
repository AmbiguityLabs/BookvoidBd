import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import type { Book, BookCollection, BookReview, ReaderPlaylistContext, ReportReason } from '../../types';
import {
  getBookById,
  getBookEditions,
  getReviews,
  addReview,
  getRelatedBooks,
  isBookmarked,
  setBookmark,
  isLiked,
  setLike,
  submitReport,
  getPublicProfile,
} from '../../api/supabase';
import { getBookPublicCollections, getCollectionDetail } from '../../api/collections';
import { emitBooksChanged, invalidate } from '../../api/cache';
import { requestPdfTicket, uploadBookCover, deleteBookCover } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { Button } from '../ui/Button';
import { Rating } from '../ui/Rating';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import type { ImageEditorResult } from '../../utils/image';
import {
  Crop,
  Camera,
  Upload,
  Flag,
  Tag,
  PenLine,
  FileText,
  HardDrive,
  Download,
  Star,
  User,
  BookOpen,
  Loader2,
  Bookmark,
  Heart,
  Share2,
  FolderPlus,
  ArrowLeft,
  ListVideo,
  ChevronDown,
  Lock,
  MessageSquare,
  Calendar,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { BookDownloadSignature } from '../ui/BookDownloadSignature';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import { AddToCollectionModal } from '../ui/AddToCollectionModal';
import { getCollectionKindLabel } from '../ui/CollectionCard';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';

const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(() => f().then((m) => ({ default: m[k] })));

const PublicProfileModal = lz(() => import('../ui/PublicProfileModal'), 'PublicProfileModal');
const ShareModal         = lz(() => import('../ui/ShareModal'), 'ShareModal');
const ImageEditorModal   = lz(() => import('../ui/ImageEditorModal'), 'ImageEditorModal');

const REVIEWS_PAGE_SIZE = 10;

interface BookDetailScreenProps {
  book: Book;
  onBack: () => void;
  onSelectRelatedBook: (book: Book) => void;
  onReadBook?: (book: Book, playlist?: ReaderPlaylistContext) => void;
  onSelectAuthor?: (authorName: string) => void;
  onUploadNewEdition?: (book: Book) => void;
}

export const BookDetailScreen: React.FC<BookDetailScreenProps> = ({
  book: initialBook,
  onBack,
  onSelectRelatedBook,
  onReadBook,
  onSelectAuthor,
  onUploadNewEdition,
}) => {
  const { user, token, openAuthModal } = useAuth();
  const { t, formatNumber, formatFileSize, formatDate, lang } = useI18n();
  const { config } = useAppConfig();

  const [book, setBook] = useState<Book>(initialBook);
  const [bookmarked, setBookmarked] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(initialBook.like_count);

  const [reviews, setReviews] = useState<BookReview[]>([]);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  const [reviewsLoadingMore, setReviewsLoadingMore] = useState(false);
  const [related, setRelated] = useState<Book[]>([]);
  const [editions, setEditions] = useState<Book[]>([]);
  const [bookCollections, setBookCollections] = useState<BookCollection[]>([]);
  const [openingPlaylistId, setOpeningPlaylistId] = useState<string | null>(null);

  // Review Form
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewBody, setReviewBody] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Report Modal
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('broken_file');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSuccess, setReportSuccess] = useState(false);

  // Feedback banner & live download signature state
  const [toastMessage, showToast] = useToast(3000);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadState, setDownloadState] = useState<{
    progress: number;
    statusLabel: string;
    loadedBytes: number;
    totalBytes: number | null;
  } | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const downloadHideTimerRef = useRef<number | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isAddToCollectionOpen, setIsAddToCollectionOpen] = useState(false);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);

  // Contributor Public Profile Modal
  const [isUploaderModalOpen, setIsUploaderModalOpen] = useState(false);
  const [uploaderProfile, setUploaderProfile] = useState<{
    display_name: string | null;
    username?: string | null;
    avatar_url: string | null;
  } | null>(null);

  // Cover photo editor & upload state
  const [currentCoverUrl, setCurrentCoverUrl] = useState<string | null>(initialBook.cover_url || null);
  const [isCoverEditorOpen, setIsCoverEditorOpen] = useState(false);
  const [isUpdatingCover, setIsUpdatingCover] = useState(false);
  const [isDeleteCoverOpen, setIsDeleteCoverOpen] = useState(false);
  const {
    isArmed: isDeleteCoverArmed,
    trigger: triggerDeleteCoverDouble,
    onDoubleClick: onDeleteCoverDouble,
  } = useDoubleClickConfirm();
  const [coverFileForEditor, setCoverFileForEditor] = useState<File | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);

  const canEditCover = Boolean(
    user && (user.id === book.uploader_id || user.role === 'admin' || user.role === 'moderator')
  );

  const handleCoverFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      showToast(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast(lang === 'bn' ? 'শুধুমাত্র JPG, PNG বা WebP ছবি গ্রহণযোগ্য।' : 'Only JPG, PNG or WebP images are allowed.');
      return;
    }

    setCoverFileForEditor(file);
    setIsCoverEditorOpen(true);
  };

  const handleCoverApplied = async (result: ImageEditorResult) => {
    if (!user || !token) return;
    setIsUpdatingCover(true);
    try {
      const publicUrl = await uploadBookCover(token, book.id, result.blob);
      setCurrentCoverUrl(publicUrl);
      setBook((prev) => ({ ...prev, cover_url: publicUrl }));
      invalidate(`book:${book.id}`);
      showToast(lang === 'bn' ? 'কভার ফটো সফলভাবে আপডেট করা হয়েছে!' : 'Cover photo updated successfully!');
      emitBooksChanged();
    } catch (err: any) {
      console.error('Failed to update cover on book:', err);
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'কভার ফটো সংরক্ষণ করা যায়নি।' : 'Failed to update cover photo.'
        )
      );
    } finally {
      setIsUpdatingCover(false);
      setIsCoverEditorOpen(false);
    }
  };

  const handleDeleteCover = async () => {
    if (!user || !token || isUpdatingCover) return;
    setIsUpdatingCover(true);
    try {
      await deleteBookCover(token, book.id);
      setCurrentCoverUrl(null);
      setBook((prev) => ({ ...prev, cover_url: null }));
      setIsDeleteCoverOpen(false);
      showToast(lang === 'bn' ? 'কভার ছবি মুছে ফেলা হয়েছে।' : 'Cover photo deleted.');
      emitBooksChanged();
    } catch (err: any) {
      console.error('Failed to delete cover on book:', err);
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'কভার ছবি মুছে ফেলা যায়নি।' : 'Failed to delete cover photo.'
        )
      );
    } finally {
      setIsUpdatingCover(false);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });

    let active = true;
    setBook(initialBook);
    setCurrentCoverUrl(initialBook.cover_url || null);
    setLikeCount(initialBook.like_count || 0);
    setReviews([]);
    setReviewsHasMore(false);
    setRelated([]);
    setEditions([]);
    setBookCollections([]);
    setUploaderProfile(null);
    setIsDescriptionExpanded(false);

    // Hydrate full book fields (synopsis, file_url) if navigated from a lean list projection
    const initialEditionKey = `${initialBook.work_group_id || ''}:${initialBook.parent_book_id || ''}`;
    if (initialBook.file_url === undefined || initialBook.description === undefined) {
      getBookById(initialBook.id)
        .then((full) => {
          if (active && full) {
            setBook(full);
            setCurrentCoverUrl(full.cover_url || null);
            setLikeCount(full.like_count || 0);
            const fullEditionKey = `${full.work_group_id || ''}:${full.parent_book_id || ''}`;
            if (fullEditionKey !== initialEditionKey) {
              getBookEditions(full).then((eds) => active && setEditions(eds)).catch(console.warn);
            }
          }
        })
        .catch(console.warn);
    }

    getBookEditions(initialBook).then((eds) => active && setEditions(eds)).catch(console.warn);

    getReviews(initialBook.id, { limit: REVIEWS_PAGE_SIZE + 1, offset: 0 })
      .then((rows) => {
        if (!active) return;
        setReviews(rows.slice(0, REVIEWS_PAGE_SIZE));
        setReviewsHasMore(rows.length > REVIEWS_PAGE_SIZE);
      })
      .catch(console.warn);

    getRelatedBooks(initialBook.id).then((rows) => active && setRelated(rows)).catch(console.warn);
    getBookPublicCollections(initialBook.id).then((cols) => active && setBookCollections(cols)).catch(console.warn);

    if (initialBook.uploader_id) {
      getPublicProfile(initialBook.uploader_id)
        .then((p) => active && setUploaderProfile(p))
        .catch(console.warn);
    }

    return () => {
      active = false;
      downloadAbortRef.current?.abort();
      if (downloadHideTimerRef.current) {
        window.clearTimeout(downloadHideTimerRef.current);
      }
    };
  }, [initialBook.id, initialBook.uploader_id]);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setBookmarked(false);
      setLiked(false);
      return;
    }

    isBookmarked(user.id, initialBook.id)
      .then((v) => active && setBookmarked(v))
      .catch(console.warn);
    isLiked(user.id, initialBook.id)
      .then((v) => active && setLiked(v))
      .catch(console.warn);

    return () => {
      active = false;
    };
  }, [initialBook.id, user?.id]);

  const handleLoadMoreReviews = async () => {
    if (reviewsLoadingMore || !reviewsHasMore) return;
    setReviewsLoadingMore(true);
    try {
      const nextRows = await getReviews(book.id, {
        limit: REVIEWS_PAGE_SIZE + 1,
        offset: reviews.length,
      });
      setReviews((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const uniqueNext = nextRows.slice(0, REVIEWS_PAGE_SIZE).filter((r) => !seen.has(r.id));
        return [...prev, ...uniqueNext];
      });
      setReviewsHasMore(nextRows.length > REVIEWS_PAGE_SIZE);
    } catch (err) {
      console.warn('Load more reviews error:', err);
    } finally {
      setReviewsLoadingMore(false);
    }
  };

  const handleToggleBookmark = async () => {
    if (!user) {
      openAuthModal('signin');
      return;
    }
    const next = !bookmarked;
    setBookmarked(next);
    showToast(
      next
        ? (lang === 'bn' ? 'বইটি বুকমার্কে সংরক্ষণ করা হয়েছে' : 'Book saved to bookmarks')
        : (lang === 'bn' ? 'বুকমার্ক সরানো হয়েছে' : 'Removed from bookmarks')
    );
    try {
      await setBookmark(user.id, book.id, next);
    } catch (err) {
      console.warn('Bookmark update error:', err);
      setBookmarked(!next);
    }
  };

  const handleToggleLike = async () => {
    if (!user) {
      openAuthModal('signin');
      return;
    }
    const next = !liked;
    setLiked(next);
    setLikeCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      await setLike(user.id, book.id, next);
    } catch (err) {
      console.warn('Like update error:', err);
      setLiked(!next);
      setLikeCount((c) => Math.max(0, c + (!next ? 1 : -1)));
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#/book/${book.id}`;
    const shareTitle = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
    const shareText = lang === 'bn'
      ? `"${book.title}"${book.author ? ` (${book.author})` : ''} — e-bookBd বাংলা ই-বুক লাইব্রেরিতে পড়ুন ও বিনামূল্যে ডাউনলোড করুন।`
      : `Read & download "${book.title}"${book.author ? ` by ${book.author}` : ''} on e-bookBd.`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        showToast(lang === 'bn' ? 'সফলভাবে শেয়ার করা হয়েছে!' : 'Shared successfully!');
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    setIsShareOpen(true);
  };

  const triggerBrowserSave = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.setAttribute('download', filename);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCancelDownload = () => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    setDownloadState(null);
    setIsDownloading(false);
  };

  const handleDownload = async () => {
    if (isDownloading) return;

    if (!user || !token) {
      showToast(lang === 'bn' ? 'ডাউনলোড করতে আগে সাইন ইন করুন।' : 'Please sign in to download this book.');
      openAuthModal('signin');
      return;
    }

    if (downloadHideTimerRef.current) {
      window.clearTimeout(downloadHideTimerRef.current);
      downloadHideTimerRef.current = null;
    }

    const controller = new AbortController();
    downloadAbortRef.current = controller;

    try {
      setIsDownloading(true);
      setDownloadState({
        progress: 0.12,
        statusLabel: config.turnstile_download
          ? lang === 'bn'
            ? 'নিরাপত্তা যাচাই হচ্ছে…'
            : 'Verifying request…'
          : lang === 'bn'
          ? 'ডাউনলোড প্রস্তুত হচ্ছে…'
          : 'Preparing download…',
        loadedBytes: 0,
        totalBytes: book.size_bytes || null,
      });

      let turnstileToken = '';
      if (config.turnstile_download) {
        turnstileToken = await getTurnstileToken('download', config.turnstile_sitekey);
        if (controller.signal.aborted) return;
      }

      setDownloadState({
        progress: 0.42,
        statusLabel: lang === 'bn' ? 'ডাউনলোড লিংক তৈরি হচ্ছে…' : 'Creating download link…',
        loadedBytes: 0,
        totalBytes: book.size_bytes || null,
      });

      const ticket = await requestPdfTicket(book.id, 'download', token, turnstileToken);
      if (controller.signal.aborted) return;

      const filename = `${ticket.title || book.title || 'book'}.pdf`;
      // Trigger native browser download directly via ticket.url so large PDFs never buffer into JS RAM.
      triggerBrowserSave(ticket.url, filename);
      setDownloadState({
        progress: 1,
        statusLabel: lang === 'bn' ? 'ব্রাউজারে ডাউনলোড শুরু হয়েছে' : 'Download started',
        loadedBytes: ticket.size_bytes || book.size_bytes || 0,
        totalBytes: ticket.size_bytes || book.size_bytes || null,
      });

      downloadHideTimerRef.current = window.setTimeout(() => {
        setDownloadState(null);
      }, 3600);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      console.error('Download ticket failure:', err);
      setDownloadState(null);
      const errMsg = toUserFriendlyError(
        err,
        lang,
        lang === 'bn'
          ? 'ডাউনলোড করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।'
          : 'Unable to download file. Please try again shortly.'
      );
      showToast(errMsg, 5000);
    } finally {
      downloadAbortRef.current = null;
      setIsDownloading(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('signin');
      return;
    }
    const cleanReview = reviewBody.trim();
    if (!cleanReview) return;

    if (cleanReview.length < 3) {
      showToast(lang === 'bn' ? 'রিভিউ অন্তত ৩ অক্ষরের হতে হবে।' : 'Review must be at least 3 characters.');
      return;
    }

    if (cleanReview.length > 1000) {
      showToast(lang === 'bn' ? 'রিভিউ সর্বোচ্চ ১০০০ অক্ষরের হতে পারবে।' : 'Review cannot exceed 1000 characters.');
      return;
    }

    setSubmittingReview(true);
    try {
      const newRev = await addReview(
        book.id,
        user.id,
        user.display_name || user.username || 'Reader',
        reviewRating,
        cleanReview
      );
      setReviews((prev) => [newRev, ...prev.filter((r) => r.id !== newRev.id)]);
      setReviewBody('');
      showToast(lang === 'bn' ? 'রিভিউ সফলভাবে পোস্ট হয়েছে!' : 'Your review has been published!');
    } catch (err: any) {
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'রিভিউ জমা দেওয়া যায়নি।' : 'Failed to post review.'
        ),
        4000
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const cleanDetails = reportDetails.trim();
    if (reportReason === 'other' && cleanDetails.length < 3) {
      setReportError(
        lang === 'bn'
          ? '"অন্যান্য কারণ" নির্বাচন করলে সমস্যাটি নির্দিষ্ট করে লিখুন।'
          : 'Please specify the reason when selecting "Other reason".'
      );
      return;
    }
    if (cleanDetails.length > 500) {
      setReportError(
        lang === 'bn' ? 'অভিযোগের বিবরণ ৫০০ অক্ষরের বেশি হতে পারবে না।' : 'Report details cannot exceed 500 characters.'
      );
      return;
    }
    setReportError(null);

    try {
      await submitReport(user.id, 'book', book.id, reportReason, cleanDetails);
      setReportSuccess(true);
      setTimeout(() => {
        setIsReportOpen(false);
        setReportSuccess(false);
        setReportDetails('');
      }, 2000);
    } catch (err: any) {
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'রিপোর্ট পাঠানো যায়নি।' : 'Could not send report.'
        )
      );
    }
  };

  const handleOpenBookInPlaylist = async (coll: BookCollection) => {
    if (!onReadBook) {
      window.location.hash = `#/collection/${encodeURIComponent(coll.slug || coll.id)}`;
      return;
    }
    if (!user || !token) {
      showToast(t.book.loginToRead);
      openAuthModal('signin');
      return;
    }
    setOpeningPlaylistId(coll.id);
    try {
      const detail = await getCollectionDetail(coll.id);
      if (detail?.items && detail.items.length > 0) {
        const idx = Math.max(0, detail.items.findIndex((it) => it.book_id === book.id));
        onReadBook(book, {
          collection: detail,
          items: detail.items,
          currentIndex: idx,
        });
      } else {
        onReadBook(book);
      }
    } catch {
      onReadBook(book);
    } finally {
      setOpeningPlaylistId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-5 pb-24 sm:pb-14 flex flex-col gap-5 sm:gap-7">
      {/* Clean Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 folio-blend text-[var(--ink)] border border-[var(--line)]/80 px-5 py-2.5 rounded-full shadow-elevated text-xs sm:text-sm font-medium animate-toast-in"
        >
          {toastMessage}
        </div>
      )}

      {/* Compact Top Navigation & Report Row */}
      <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2">
        <button
          type="button"
          onClick={onBack}
          className="group inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors py-1 focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-full touch-press cursor-pointer"
        >
          <AnimatedIcon icon={ArrowLeft} motion="bounce" hoverOnly className="w-4 h-4" />
          <span>{t.book.back}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (!user) openAuthModal('signin');
            else setIsReportOpen(true);
          }}
          title={t.book.report}
          aria-label={t.book.report}
          className="group inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer py-1 px-2 rounded-full"
        >
          <AnimatedIcon icon={Flag} motion="wiggle" hoverOnly className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t.book.report}</span>
        </button>
      </div>

      {/* Zero-Scroll Above-the-Fold Hero: Side-by-Side on BOTH Mobile & Desktop */}
      <div className="flex flex-col gap-4 md:grid md:grid-cols-12 md:gap-8 lg:gap-10 md:items-start">
        <input
          ref={coverFileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleCoverFileChange}
        />

        {/* Top Row on Mobile (Cover + Title side-by-side) / Left Column on Desktop */}
        <div className="flex items-start gap-3.5 sm:gap-5 md:col-span-4 lg:col-span-3 md:flex-col md:items-stretch">
          <div className="w-[104px] sm:w-[136px] md:w-full md:max-w-[235px] shrink-0 flex flex-col">
            <div className="aspect-[2/3] w-full rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] relative group">
              <BookCoverVisual
                book={{ ...book, cover_url: currentCoverUrl }}
                size="lg"
                priority
              />

              {canEditCover && (
                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity hidden md:flex flex-col items-center justify-center gap-2 p-3 text-white backdrop-blur-2xs z-20">
                  <button
                    type="button"
                    disabled={isUpdatingCover}
                    onClick={() => coverFileInputRef.current?.click()}
                    className="w-full py-1.5 px-3 bg-[var(--brand)] text-[var(--brand-ink)] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'কভার বদলান' : 'New Cover'}</span>
                  </button>
                  {currentCoverUrl && (
                    <>
                      <button
                        type="button"
                        disabled={isUpdatingCover}
                        onClick={() => {
                          setCoverFileForEditor(null);
                          setIsCoverEditorOpen(true);
                        }}
                        className="w-full py-1.5 px-3 bg-white/20 hover:bg-white/30 text-white rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 border border-white/30 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Crop className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ক্রপ' : 'Crop'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isUpdatingCover}
                        onClick={() =>
                          triggerDeleteCoverDouble('detail-cover-del', () => setIsDeleteCoverOpen(true))
                        }
                        onDoubleClick={() =>
                          onDeleteCoverDouble('detail-cover-del', () => setIsDeleteCoverOpen(true))
                        }
                        className={`w-full py-1.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                          isDeleteCoverArmed('detail-cover-del')
                            ? 'bg-red-600 text-white ring-2 ring-white/80'
                            : 'bg-red-600/80 hover:bg-red-600 text-white'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {isDeleteCoverArmed('detail-cover-del')
                            ? lang === 'bn'
                              ? 'আবার ক্লিক (মুছুন)'
                              : 'Click again'
                            : lang === 'bn'
                            ? 'কভার মুছুন'
                            : 'Remove Cover'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {canEditCover && (
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isUpdatingCover}
                  onClick={() => coverFileInputRef.current?.click()}
                  title={lang === 'bn' ? 'কভার বদলান' : 'Change Cover'}
                  className="group flex-1 min-h-[30px] py-1 px-2 bg-[var(--surface-subtle)]/90 hover:bg-[var(--surface-subtle)] text-[var(--ink)] text-[11px] font-semibold rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <AnimatedIcon icon={Camera} motion="pop" hoverOnly className="w-3 h-3 text-[var(--brand)]" />
                  <span className="hidden md:inline">
                    {lang === 'bn' ? 'কভার' : 'Cover'}
                  </span>
                </button>
                {currentCoverUrl && (
                  <>
                    <button
                      type="button"
                      disabled={isUpdatingCover}
                      onClick={() => {
                        setCoverFileForEditor(null);
                        setIsCoverEditorOpen(true);
                      }}
                      className="group min-h-[30px] py-1 px-2 bg-[var(--surface-subtle)]/90 hover:bg-[var(--surface-subtle)] text-[var(--ink)] text-[11px] font-semibold rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                      title={lang === 'bn' ? 'ক্রপ' : 'Crop'}
                    >
                      <AnimatedIcon icon={Crop} motion="pop" hoverOnly className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isUpdatingCover}
                      onClick={() =>
                        triggerDeleteCoverDouble('detail-cover-del', () => setIsDeleteCoverOpen(true))
                      }
                      onDoubleClick={() =>
                        onDeleteCoverDouble('detail-cover-del', () => setIsDeleteCoverOpen(true))
                      }
                      className={`group min-h-[30px] py-1 rounded-full flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                        isDeleteCoverArmed('detail-cover-del')
                          ? 'px-2.5 bg-[var(--danger)] text-white'
                          : 'px-2 bg-[var(--surface-subtle)]/90 hover:bg-[var(--danger-bg)] text-[var(--muted)] hover:text-[var(--danger)]'
                      }`}
                      title={lang === 'bn' ? 'কভার মুছুন' : 'Remove Cover'}
                      aria-label={lang === 'bn' ? 'কভার মুছুন' : 'Remove Cover'}
                    >
                      <Trash2 className="w-3 h-3 shrink-0" />
                      {isDeleteCoverArmed('detail-cover-del') && (
                        <span>{lang === 'bn' ? 'আবার ক্লিক' : 'Again'}</span>
                      )}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Mobile-only Title/Author right next to the cover */}
          <div className="md:hidden flex-1 min-w-0 flex flex-col gap-1.5 pt-0.5">
            {(book.category || book.is_private) && (
              <div className="flex items-center gap-2 flex-wrap text-[11px] font-semibold">
                {book.category && (
                  <span className="inline-flex items-center gap-1 text-[var(--brand)] truncate">
                    <AnimatedIcon icon={Tag} motion="pop" hoverOnly className="w-3 h-3 shrink-0" />
                    <span className="truncate">{book.category}</span>
                  </span>
                )}
                {book.category && book.is_private && (
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                )}
                {book.is_private && (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{lang === 'bn' ? 'ব্যক্তিগত' : 'Private'}</span>
                  </span>
                )}
              </div>
            )}
            <h1 className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight leading-snug line-clamp-3">
              {book.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[var(--muted)]">
              <button
                type="button"
                onClick={() => book.author && onSelectAuthor?.(book.author)}
                disabled={!book.author || !onSelectAuthor}
                className="inline-flex items-center gap-1 truncate hover:text-[var(--brand)] cursor-pointer disabled:cursor-default"
              >
                <AnimatedIcon icon={PenLine} motion="wiggle" hoverOnly className="w-3 h-3 shrink-0" />
                <span className="font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] truncate">
                  {book.author || t.book.unknownAuthor}
                </span>
              </button>
              {book.published_year && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand)] tabular-nums">
                  <Calendar className="w-3 h-3 shrink-0" />
                  <span>{formatNumber(book.published_year)}</span>
                </span>
              )}
              {book.edition_label && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink)]">
                  <Layers className="w-3 h-3 shrink-0 text-[var(--brand)]" />
                  <span>{book.edition_label}</span>
                </span>
              )}
            </div>

            {/* Compact Icon Stats directly under Author on mobile */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-[var(--muted)] tabular-nums">
              {book.pages ? (
                <span className="inline-flex items-center gap-1" title={t.book.pages}>
                  <AnimatedIcon icon={FileText} motion="flutter" hoverOnly className="w-3 h-3" />
                  <strong className="text-[var(--ink)]">{formatNumber(book.pages)}</strong>
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1" title={t.book.size}>
                <AnimatedIcon icon={HardDrive} motion="pulse" hoverOnly className="w-3 h-3" />
                <strong className="text-[var(--ink)]">{formatFileSize(book.size_bytes)}</strong>
              </span>
              <span className="inline-flex items-center gap-1" title={t.book.downloads}>
                <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3 h-3" />
                <strong className="text-[var(--ink)]">{formatNumber(book.download_count)}</strong>
              </span>
              <span className="group inline-flex items-center gap-1" title={t.book.rating}>
                <AnimatedIcon icon={Star} motion="pulse" hoverOnly fill="currentColor" className="w-3 h-3 text-amber-500" />
                <strong className="text-[var(--ink)]">{book.rating_avg.toFixed(1)}</strong>
                <span className="text-[var(--text-muted)]">({formatNumber(book.rating_count)})</span>
              </span>
            </div>

            {book.uploader_id && (
              <button
                type="button"
                onClick={() => setIsUploaderModalOpen(true)}
                className="group inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--brand)] hover:underline pt-0.5 w-fit cursor-pointer"
              >
                {uploaderProfile?.avatar_url ? (
                  <img
                    src={uploaderProfile.avatar_url}
                    alt={uploaderProfile.display_name || ''}
                    className="w-4 h-4 rounded-full object-cover"
                  />
                ) : (
                  <AnimatedIcon icon={User} motion="pop" hoverOnly className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate max-w-[160px]">{uploaderProfile?.display_name || t.book.contributor}</span>
              </button>
            )}
          </div>
        </div>

        {/* Info & Instant Action Column */}
        <div className="md:col-span-8 lg:col-span-9 flex flex-col gap-4">
          {/* Desktop Title & Metadata */}
          <div className="hidden md:flex flex-col gap-1.5">
            {(book.category || book.is_private) && (
              <div className="flex items-center gap-2 flex-wrap text-xs font-semibold">
                {book.category && (
                  <span className="inline-flex items-center gap-1 text-[var(--brand)]">
                    <AnimatedIcon icon={Tag} motion="pop" hoverOnly className="w-3.5 h-3.5" />
                    <span>{book.category}</span>
                  </span>
                )}
                {book.category && book.is_private && (
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                )}
                {book.is_private && (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{lang === 'bn' ? 'ব্যক্তিগত (শুধু আমি)' : 'Private (Only Me)'}</span>
                  </span>
                )}
              </div>
            )}
            <h1 className="text-2xl lg:text-3xl font-display font-bold text-[var(--ink)] tracking-tight leading-[1.2]">
              {book.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--muted)]">
              <button
                type="button"
                onClick={() => book.author && onSelectAuthor?.(book.author)}
                disabled={!book.author || !onSelectAuthor}
                className="group inline-flex items-center gap-1.5 hover:text-[var(--brand)] cursor-pointer disabled:cursor-default"
              >
                <AnimatedIcon icon={PenLine} motion="wiggle" hoverOnly className="w-3.5 h-3.5" />
                <span className="font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors">
                  {book.author || t.book.unknownAuthor}
                </span>
                {onSelectAuthor && book.author && (
                  <span className="text-[11px] text-[var(--brand)] opacity-0 group-hover:opacity-100 transition-opacity">
                    →
                  </span>
                )}
              </button>
              {(book.published_year || book.published_date) && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)] tabular-nums">
                  <Calendar className="w-3.5 h-3.5 text-[var(--brand)]" />
                  <span>
                    {book.published_date
                      ? formatDate(book.published_date)
                      : t.authors.publishedIn(formatNumber(book.published_year!))}
                  </span>
                </span>
              )}
              {book.edition_label && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <Layers className="w-3.5 h-3.5 text-[var(--brand)]" />
                  <span>{book.edition_label}</span>
                </span>
              )}
              {book.uploader_id && (
                <button
                  type="button"
                  onClick={() => setIsUploaderModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)] hover:underline group cursor-pointer"
                >
                  {uploaderProfile?.avatar_url ? (
                    <img
                      src={uploaderProfile.avatar_url}
                      alt={uploaderProfile.display_name || ''}
                      className="w-4 h-4 rounded-full object-cover"
                    />
                  ) : (
                    <AnimatedIcon icon={User} motion="pop" hoverOnly className="w-3.5 h-3.5" />
                  )}
                  <span>{uploaderProfile?.display_name || t.book.contributor}</span>
                  <span className="text-[10px] text-[var(--muted)] group-hover:translate-x-0.5 transition-transform" aria-hidden="true">↗</span>
                </button>
              )}
            </div>

            {/* Desktop Inline Icon Stat Strip */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2.5 mt-1 border-t border-[var(--line-subtle)] text-xs sm:text-sm tabular-nums">
              <div className="group inline-flex items-center gap-1.5">
                <AnimatedIcon icon={FileText} motion="flutter" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                <span className="font-semibold text-[var(--ink)]">
                  {book.pages ? formatNumber(book.pages) : '—'}
                </span>
                <span className="text-[var(--text-muted)] text-xs">{t.book.pages}</span>
              </div>
              <div className="group inline-flex items-center gap-1.5">
                <AnimatedIcon icon={HardDrive} motion="pulse" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                <span className="font-semibold text-[var(--ink)]">
                  {formatFileSize(book.size_bytes)}
                </span>
              </div>
              <div className="group inline-flex items-center gap-1.5">
                <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                <span className="font-semibold text-[var(--ink)]">
                  {formatNumber(book.download_count)}
                </span>
                <span className="text-[var(--text-muted)] text-xs">{t.book.downloads}</span>
              </div>
              <div className="group inline-flex items-center gap-1.5">
                <AnimatedIcon icon={Star} motion="pulse" hoverOnly fill="currentColor" className="w-4 h-4 text-amber-500" />
                <span className="font-semibold text-[var(--ink)]">
                  {book.rating_avg.toFixed(1)}
                </span>
                <span className="text-[var(--text-muted)] text-xs">
                  ({formatNumber(book.rating_count)})
                </span>
              </div>
            </div>
          </div>

          {/* PRIMARY ZERO-SCROLL ACTIONS: Full-width 2-col on mobile, sleek row on desktop */}
          <div className="flex flex-col gap-2.5">
            <div className={`grid gap-2.5 ${onReadBook ? 'grid-cols-2 sm:flex sm:flex-wrap sm:items-center' : 'grid-cols-1 sm:flex'}`}>
              {onReadBook && (
                <Button
                  size="lg"
                  variant="primary"
                  onClick={() => {
                    if (!user || !token) {
                      showToast(t.book.loginToRead);
                      openAuthModal('signin');
                      return;
                    }
                    onReadBook(book);
                  }}
                  className="w-full sm:w-auto sm:min-w-[160px] !min-h-[46px] !text-sm sm:!text-base font-bold shadow-sm"
                  icon={<AnimatedIcon icon={BookOpen} motion="flutter" className="w-4.5 h-4.5" />}
                >
                  {t.book.readOnline}
                </Button>
              )}

              <Button
                size="lg"
                variant={onReadBook ? 'secondary' : 'primary'}
                onClick={handleDownload}
                disabled={isDownloading}
                aria-busy={isDownloading}
                className={`w-full sm:w-auto sm:min-w-[160px] !min-h-[46px] !text-sm sm:!text-base font-bold ${isDownloading ? 'ink-btn-active' : ''}`}
                icon={
                  isDownloading ? (
                    <Loader2 className="w-4.5 h-4.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <AnimatedIcon icon={Download} motion="drop" className="w-4.5 h-4.5" />
                  )
                }
              >
                {t.book.downloadPdf}
              </Button>
            </div>

            {/* Icon-First Adaptive Secondary Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleBookmark}
                aria-label={bookmarked ? t.book.bookmarked : t.book.bookmark}
                title={bookmarked ? t.book.bookmarked : t.book.bookmark}
                aria-pressed={bookmarked}
                className={`group min-h-[40px] py-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center transition-colors duration-150 cursor-pointer touch-press whitespace-nowrap ${
                  bookmarked
                    ? 'px-3.5 bg-amber-500/14 text-amber-700 dark:text-amber-300'
                    : 'px-3 bg-[var(--surface-subtle)]/85 hover:bg-[var(--surface-subtle)] text-[var(--ink)]'
                }`}
              >
                <AnimatedIcon
                  key={bookmarked ? 'bm-on' : 'bm-off'}
                  icon={Bookmark}
                  motion={bookmarked ? 'pop' : 'wiggle'}
                  hoverOnly={!bookmarked}
                  fill={bookmarked ? 'currentColor' : 'none'}
                  className={`w-4 h-4 shrink-0 ${bookmarked ? 'text-amber-500' : 'text-[var(--muted)] group-hover:text-[var(--brand)]'}`}
                />
                {bookmarked && (
                  <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                    {t.book.bookmarked}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsAddToCollectionOpen(true)}
                aria-label={t.collections.addToCollection}
                title={t.collections.addToCollection}
                aria-pressed={isAddToCollectionOpen}
                className={`group min-h-[40px] py-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center transition-colors duration-150 cursor-pointer touch-press whitespace-nowrap ${
                  isAddToCollectionOpen
                    ? 'px-3.5 bg-[var(--brand)]/12 text-[var(--brand)]'
                    : 'px-3 bg-[var(--surface-subtle)]/85 hover:bg-[var(--surface-subtle)] text-[var(--ink)]'
                }`}
              >
                <AnimatedIcon icon={FolderPlus} motion="pop" hoverOnly className="w-4 h-4 shrink-0 text-[var(--muted)] group-hover:text-[var(--brand)]" />
                {isAddToCollectionOpen && (
                  <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                    {t.collections.addToCollection}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleLike}
                aria-label={`${liked ? t.book.liked : t.book.like} (${formatNumber(likeCount)})`}
                title={`${liked ? t.book.liked : t.book.like} (${formatNumber(likeCount)})`}
                aria-pressed={liked}
                className={`group min-h-[40px] py-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center transition-colors duration-150 cursor-pointer touch-press tabular-nums whitespace-nowrap ${
                  liked
                    ? 'px-3.5 bg-rose-500/14 text-rose-600 dark:text-rose-400'
                    : 'px-3 bg-[var(--surface-subtle)]/85 hover:bg-[var(--surface-subtle)] text-[var(--ink)]'
                }`}
              >
                <AnimatedIcon
                  key={liked ? 'lk-on' : 'lk-off'}
                  icon={Heart}
                  motion={liked ? 'pulse' : 'bounce'}
                  hoverOnly={!liked}
                  fill={liked ? 'currentColor' : 'none'}
                  className={`w-4 h-4 shrink-0 ${liked ? 'text-rose-500' : 'text-[var(--muted)] group-hover:text-rose-500'}`}
                />
                {liked && (
                  <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                    {formatNumber(likeCount)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleShare}
                aria-label={t.book.share}
                title={t.book.share}
                aria-pressed={isShareOpen}
                className={`group min-h-[40px] py-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center transition-colors duration-150 cursor-pointer touch-press whitespace-nowrap ${
                  isShareOpen
                    ? 'px-3.5 bg-[var(--brand)]/12 text-[var(--brand)]'
                    : 'px-3 bg-[var(--surface-subtle)]/85 hover:bg-[var(--surface-subtle)] text-[var(--ink)]'
                }`}
              >
                <AnimatedIcon icon={Share2} motion="bounce" hoverOnly className="w-4 h-4 shrink-0 text-[var(--muted)] group-hover:text-[var(--brand)]" />
                {isShareOpen && (
                  <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                    {t.book.share}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Live Inline Download Progress Desk */}
          {downloadState && (
            <BookDownloadSignature
              book={{ ...book, cover_url: currentCoverUrl }}
              signerName={user?.display_name || user?.username || t.profile.userBadge}
              targetProgress={downloadState.progress}
              statusLabel={downloadState.statusLabel}
              loadedBytes={downloadState.loadedBytes}
              totalBytes={downloadState.totalBytes}
              onCancel={isDownloading ? handleCancelDownload : undefined}
            />
          )}

          {/* Description / Synopsis (Folded initially by default) */}
          {book.description && (
            <div className="flex flex-col gap-2 pt-2 max-w-prose">
              <button
                type="button"
                onClick={() => setIsDescriptionExpanded((prev) => !prev)}
                aria-expanded={isDescriptionExpanded}
                className="group inline-flex items-center gap-2 self-start py-1 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
              >
                <AnimatedIcon icon={FileText} motion="pop" hoverOnly className="w-4 h-4 text-[var(--brand)] shrink-0" />
                <span>{t.book.description}</span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isDescriptionExpanded ? 'rotate-180' : 'rotate-0'
                  }`}
                />
              </button>
              {isDescriptionExpanded && (
                <p className="text-sm sm:text-base text-[var(--ink)] leading-relaxed whitespace-pre-line font-normal animate-fade-in">
                  {book.description}
                </p>
              )}
            </div>
          )}

          {/* Editions & Versions Shelf */}
          {(editions.length > 1 || onUploadNewEdition) && (
            <div className="flex flex-col gap-3 pt-4 mt-1 border-t border-[var(--line-subtle)]">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                  <Layers className="w-4 h-4 text-[var(--brand)]" />
                  <span>{t.editions.sectionTitle}</span>
                  {editions.length > 1 && (
                    <span className="text-xs text-[var(--muted)] font-normal tabular-nums">
                      ({t.editions.editionsCount(formatNumber(editions.length))})
                    </span>
                  )}
                </div>

                {onUploadNewEdition && (
                  <button
                    type="button"
                    onClick={() => onUploadNewEdition(book)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-50)] hover:bg-[var(--brand)] text-[var(--brand)] hover:text-[var(--brand-ink)] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.editions.uploadNewEdition}</span>
                  </button>
                )}
              </div>

              {editions.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {editions.map((ed, idx) => {
                    const isCurrent = ed.id === book.id;
                    const label =
                      ed.edition_label ||
                      t.editions.editionBadge(formatNumber(ed.edition_number || idx + 1));
                    return (
                      <button
                        key={ed.id}
                        type="button"
                        onClick={() => {
                          if (!isCurrent) onSelectRelatedBook(ed);
                        }}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--brand-50)] border-[var(--brand)]/50 text-[var(--brand)] font-semibold'
                            : 'bg-[var(--surface-subtle)]/55 border-[var(--line-subtle)] hover:border-[var(--brand)]/40 text-[var(--ink)]'
                        }`}
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-semibold truncate">{label}</span>
                          <span className="text-[10px] text-[var(--muted)] tabular-nums">
                            {ed.published_year ? formatNumber(ed.published_year) : formatDate(ed.created_at)}
                            {ed.pages ? ` · ${formatNumber(ed.pages)} ${t.book.pages}` : ''}
                            {isCurrent ? ` · ${t.editions.currentEdition}` : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Included in Booklists & Franchises */}
          {bookCollections.length > 0 && (
            <div className="flex flex-col gap-3 pt-4 mt-1 border-t border-[var(--line-subtle)]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                <AnimatedIcon icon={ListVideo} motion="float" className="w-4 h-4 text-[var(--brand)]" />
                <span>{t.collections.includedInBooklists}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {bookCollections.map((coll) => (
                  <div
                    key={coll.id}
                    className="p-3 -mx-3 sm:mx-0 rounded-xl bg-[var(--surface-subtle)]/45 hover:bg-[var(--surface-subtle)]/85 transition-colors flex items-center justify-between gap-3"
                  >
                    <a
                      href={`#/collection/${encodeURIComponent(coll.slug || coll.id)}`}
                      className="flex flex-col min-w-0 flex-1 group"
                    >
                      <span className="text-[11px] font-semibold text-[var(--brand)] truncate tabular-nums">
                        {getCollectionKindLabel(coll.kind, t)} · {t.collections.booksCount(formatNumber(coll.book_count))}
                      </span>
                      <span className="text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] truncate">
                        {coll.name}
                      </span>
                    </a>
                    {onReadBook && (
                      <button
                        type="button"
                        disabled={openingPlaylistId === coll.id}
                        onClick={() => handleOpenBookInPlaylist(coll)}
                        className="group min-h-[34px] px-3 rounded-full bg-[var(--surface)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] text-xs font-semibold text-[var(--ink)] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors cursor-pointer"
                        title={t.collections.startPlaylist}
                      >
                        {openingPlaylistId === coll.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-3.5 h-3.5" />
                        )}
                        <span>{t.collections.startPlaylist}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Reader Reviews Section */}
      <section className="flex flex-col gap-6 pt-8 border-t border-[var(--line-subtle)]">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] tracking-tight">
            {t.book.reviews}
          </h2>
          <span className="inline-flex items-center gap-1 text-xs text-[var(--muted)] tabular-nums">
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{formatNumber(Math.max(book.rating_count || 0, reviews.length))}</span>
          </span>
        </div>

        {/* Review Submission Form */}
        <form onSubmit={handleReviewSubmit} className="pb-6 border-b border-[var(--line-subtle)] flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-[var(--ink)]">{t.book.yourRating}:</span>
            <Rating value={reviewRating} onChange={setReviewRating} size="md" />
          </div>

          <Textarea
            label={t.book.writeReview}
            value={reviewBody}
            onChange={(e) => setReviewBody(e.target.value)}
            placeholder={t.book.reviewPlaceholder}
            rows={3}
            required
          />

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={submittingReview}
              disabled={submittingReview || !reviewBody.trim()}
            >
              {t.book.submitReview}
            </Button>
          </div>
        </form>

        {/* Reviews List */}
        {reviews.length === 0 ? (
          <p className="text-xs sm:text-sm text-[var(--muted)] py-2">
            {t.book.noReviewsYet}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="divide-y divide-[var(--line-subtle)]">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="py-4 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-[var(--surface-subtle)] text-[var(--ink)] font-semibold text-[10px] flex items-center justify-center">
                        {rev.author_name?.charAt(0) || 'R'}
                      </div>
                      <span className="font-semibold text-[var(--ink)]">{rev.author_name}</span>
                    </div>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      {formatDate(rev.created_at)}
                    </span>
                  </div>
                  <Rating value={rev.rating} readonly size="sm" />
                  <p className="text-xs sm:text-sm text-[var(--ink)] leading-relaxed mt-0.5 max-w-prose">
                    {rev.body}
                  </p>
                </div>
              ))}
            </div>

            {reviewsHasMore && (
              <div className="flex justify-center pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={reviewsLoadingMore}
                  onClick={handleLoadMoreReviews}
                >
                  {lang === 'bn' ? 'আরো রিভিউ দেখুন' : 'Load more reviews'}
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Related Books */}
      {related.length > 0 && (
        <section className="flex flex-col gap-5 pt-8 border-t border-[var(--line)]">
          <h2 className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] tracking-tight">
            {t.book.relatedBooks}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 items-start">
            {related.map((rb) => (
              <BookCard
                key={rb.id}
                book={rb}
                onClick={onSelectRelatedBook}
              />
            ))}
          </div>
        </section>
      )}

      {/* Report Modal */}
      <Modal
        isOpen={isReportOpen}
        onClose={() => {
          setIsReportOpen(false);
          setReportError(null);
        }}
        title={t.book.report}
      >
        {reportSuccess ? (
          <div className="p-6 text-center text-xs sm:text-sm text-[var(--ok)] font-medium">
            {lang === 'bn' ? 'আপনার অভিযোগটি পর্যালোচনার জন্য জমা নেওয়া হয়েছে।' : 'Your report has been submitted for moderation review.'}
          </div>
        ) : (
          <form onSubmit={handleReportSubmit} className="flex flex-col gap-4">
            <Select
              label={lang === 'bn' ? 'অভিযোগের ধরন' : 'Reason for Report'}
              value={reportReason}
              onChange={(e) => {
                setReportReason(e.target.value as ReportReason);
                setReportError(null);
              }}
              options={[
                { value: 'broken_file', label: lang === 'bn' ? 'পিডিএফ পাতা বা ফাইল ত্রুটিপূর্ণ' : 'Damaged or unreadable PDF file' },
                { value: 'copyright', label: lang === 'bn' ? 'কপিরাইট লঙ্ঘন' : 'Copyright infringement' },
                { value: 'inappropriate', label: lang === 'bn' ? 'অনুপযুক্ত বা বিভ্রান্তিকর তথ্য' : 'Inappropriate or misleading content' },
                { value: 'spam', label: lang === 'bn' ? 'স্প্যাম বা বিজ্ঞাপন' : 'Spam or promotional material' },
                { value: 'other', label: lang === 'bn' ? 'অন্যান্য কারণ' : 'Other reason' },
              ]}
            />

            <Textarea
              label={
                reportReason === 'other'
                  ? lang === 'bn'
                    ? 'কোন ধরনের সমস্যা? নির্দিষ্ট করে লিখুন *'
                    : 'Specify the issue *'
                  : lang === 'bn'
                  ? 'বিস্তারিত তথ্য'
                  : 'Additional Details'
              }
              value={reportDetails}
              onChange={(e) => {
                setReportDetails(e.target.value);
                if (reportError) setReportError(null);
              }}
              placeholder={
                reportReason === 'other'
                  ? lang === 'bn'
                    ? 'কোন কারণ বা সমস্যার কথা বলতে চাইছেন তা লিখুন...'
                    : 'Please explain the exact reason for this report...'
                  : lang === 'bn'
                  ? 'সমস্যার বিবরণ লিখুন...'
                  : 'Describe the issue in detail...'
              }
              error={reportError || undefined}
              required={reportReason === 'other'}
              rows={3}
            />

            <div className="flex justify-end gap-3 pt-3 border-t border-[var(--line)]">
              <Button type="button" variant="ghost" onClick={() => setIsReportOpen(false)}>
                {t.states.cancel}
              </Button>
              <Button type="submit" variant="danger">
                {lang === 'bn' ? 'রিপোর্ট পাঠান' : 'Submit Report'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Contributor Public Profile Modal */}
      {book.uploader_id && isUploaderModalOpen && (
        <Suspense fallback={null}>
          <PublicProfileModal
            uploaderId={book.uploader_id}
            uploaderNameFallback={uploaderProfile?.display_name}
            isOpen={isUploaderModalOpen}
            onClose={() => setIsUploaderModalOpen(false)}
            onSelectBook={onSelectRelatedBook}
          />
        </Suspense>
      )}

      {/* Share Modal */}
      {isShareOpen && (
        <Suspense fallback={null}>
          <ShareModal
            book={book}
            isOpen={isShareOpen}
            onClose={() => setIsShareOpen(false)}
            onToast={(msg: string) => {
              showToast(msg, 3500);
            }}
          />
        </Suspense>
      )}

      {/* Cover Photo Editor & Resizer Modal */}
      {isCoverEditorOpen && (
        <Suspense fallback={null}>
          <ImageEditorModal
            isOpen={isCoverEditorOpen}
            onClose={() => {
              setIsCoverEditorOpen(false);
              setCoverFileForEditor(null);
            }}
            initialImageFile={coverFileForEditor}
            initialImageUrl={coverFileForEditor ? undefined : (currentCoverUrl || undefined)}
            mode="cover"
            onApply={handleCoverApplied}
          />
        </Suspense>
      )}

      {/* Confirm Cover Delete Modal */}
      <ConfirmWarningModal
        isOpen={isDeleteCoverOpen}
        onClose={() => !isUpdatingCover && setIsDeleteCoverOpen(false)}
        onConfirm={handleDeleteCover}
        title={lang === 'bn' ? 'কভার ছবি মুছে ফেলবেন?' : 'Delete Book Cover?'}
        targetLabel={book.title}
        description={
          lang === 'bn'
            ? 'শুধুমাত্র এই বইটির কভার ছবি মুছে ফেলা হবে এবং ডিফল্ট প্রচ্ছদ দেখাবে। মূল পিডিএফ ফাইল অপরিবর্তিত থাকবে।'
            : 'Only this book cover image will be removed and replaced by the default cover. The PDF file itself will remain unchanged.'
        }
        confirmLabel={lang === 'bn' ? 'কভার মুছুন' : 'Delete Cover'}
        tone="danger"
        isLoading={isUpdatingCover}
      />

      {/* Add to Booklist Modal */}
      {isAddToCollectionOpen && (
        <AddToCollectionModal
          isOpen={isAddToCollectionOpen}
          onClose={() => setIsAddToCollectionOpen(false)}
          book={book}
          onUpdated={() => {
            getBookPublicCollections(book.id).then(setBookCollections).catch(() => {});
            showToast(lang === 'bn' ? 'বুকলিস্ট হালনাগাদ হয়েছে' : 'Booklist updated');
          }}
        />
      )}
    </div>
  );
};
