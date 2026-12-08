import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import type { Book, BookReview, ReportReason } from '../../types';
import {
  getBookById,
  getReviews,
  addReview,
  getRelatedBooks,
  isBookmarked,
  setBookmark,
  isLiked,
  setLike,
  submitReport,
  getPublicProfile,
  supabase,
} from '../../api/supabase';
import { emitBooksChanged, invalidate } from '../../api/cache';
import {
  acquirePdfTicket,
  getMyQuota,
  invalidatePdfTicket,
  peekCachedPdfTicket,
  WorkerApiError,
  type UserQuota,
} from '../../api/worker';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../utils/useToast';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Rating } from '../ui/Rating';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import type { ImageEditorResult } from '../../utils/image';
import { Crop, Camera, Upload } from 'lucide-react';
import { BookDownloadSignature, type DownloadSignatureStage } from '../ui/BookDownloadSignature';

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
}

export const BookDetailScreen: React.FC<BookDetailScreenProps> = ({
  book: initialBook,
  onBack,
  onSelectRelatedBook,
}) => {
  const { user, token, openAuthModal } = useAuth();
  const { t, formatNumber, formatFileSize, formatDate, lang } = useI18n();

  const [book, setBook] = useState<Book>(initialBook);
  const [bookmarked, setBookmarked] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(initialBook.like_count);

  const [reviews, setReviews] = useState<BookReview[]>([]);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  const [reviewsLoadingMore, setReviewsLoadingMore] = useState(false);
  const [related, setRelated] = useState<Book[]>([]);

  // Review Form
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewBody, setReviewBody] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Report Modal
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('broken_file');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSuccess, setReportSuccess] = useState(false);

  // Feedback banner, quota & live download signature state
  const [toastMessage, showToast] = useToast(3000);
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [cachedTicketSec, setCachedTicketSec] = useState<number>(0);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadState, setDownloadState] = useState<{
    progress: number;
    stage: DownloadSignatureStage;
    statusLabel: string;
    loadedBytes: number;
    totalBytes: number | null;
    fromCache: boolean;
  } | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const downloadHideTimerRef = useRef<number | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);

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
    if (!user) return;
    setIsUpdatingCover(true);
    try {
      const ext = result.file.name.split('.').pop() || 'webp';
      const coverPath = `${user.id}/cover_${book.id}_${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(coverPath, result.file, { upsert: true, cacheControl: '31536000', contentType: result.file.type });

      let publicUrl = result.previewUrl;
      if (!uploadErr) {
        const { data: urlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(coverPath);
        publicUrl = urlData.publicUrl;
      }

      const { error: updateErr } = await supabase
        .from('books')
        .update({ cover_url: publicUrl })
        .eq('id', book.id);

      if (updateErr) {
        throw updateErr;
      }

      setCurrentCoverUrl(publicUrl);
      setBook((prev) => ({ ...prev, cover_url: publicUrl }));
      invalidate(`book:${book.id}`);
      showToast(lang === 'bn' ? 'কভার ফটো সফলভাবে আপডেট করা হয়েছে!' : 'Cover photo updated successfully!');
      emitBooksChanged();
    } catch (err: any) {
      console.error('Failed to update cover on book:', err);
      showToast(lang === 'bn' ? 'কভার ফটো সংরক্ষণ করা যায়নি।' : 'Failed to update cover photo.');
    } finally {
      setIsUpdatingCover(false);
      setIsCoverEditorOpen(false);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });

    let active = true;
    setBook(initialBook);
    setCurrentCoverUrl(initialBook.cover_url || null);
    setLikeCount(initialBook.like_count || 0);
    setBookmarked(false);
    setLiked(false);
    setReviews([]);
    setReviewsHasMore(false);

    // Hydrate full book fields (synopsis, file_url) if navigated from a lean list projection
    if (initialBook.description === undefined) {
      getBookById(initialBook.id)
        .then((full) => {
          if (active && full) {
            setBook(full);
            setCurrentCoverUrl(full.cover_url || null);
            setLikeCount(full.like_count || 0);
          }
        })
        .catch(console.warn);
    }

    if (user) {
      isBookmarked(user.id, initialBook.id).then((v) => active && setBookmarked(v)).catch(console.warn);
      isLiked(user.id, initialBook.id).then((v) => active && setLiked(v)).catch(console.warn);
      const hit = peekCachedPdfTicket(user.id, initialBook.id, 'download');
      setCachedTicketSec(hit ? hit.remainingSec : 0);
      if (token) {
        getMyQuota(token, user.id)
          .then((q) => {
            if (active) setQuota(q);
          })
          .catch(() => {});
      }
    } else {
      setQuota(null);
      setCachedTicketSec(0);
    }

    getReviews(initialBook.id, { limit: REVIEWS_PAGE_SIZE + 1, offset: 0 })
      .then((rows) => {
        if (!active) return;
        setReviews(rows.slice(0, REVIEWS_PAGE_SIZE));
        setReviewsHasMore(rows.length > REVIEWS_PAGE_SIZE);
      })
      .catch(console.warn);

    getRelatedBooks(initialBook.id).then((rows) => active && setRelated(rows)).catch(console.warn);

    if (initialBook.uploader_id) {
      getPublicProfile(initialBook.uploader_id)
        .then((p) => active && setUploaderProfile(p))
        .catch(console.warn);
    } else {
      setUploaderProfile(null);
    }

    return () => {
      active = false;
      downloadAbortRef.current?.abort();
      if (downloadHideTimerRef.current) {
        window.clearTimeout(downloadHideTimerRef.current);
      }
    };
  }, [initialBook.id, initialBook.uploader_id, initialBook.cover_url, initialBook.like_count, initialBook.description, user?.id, token]);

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
        ? (lang === 'bn' ? 'বইটি বুকমার্কে সংরক্ষণ করা হয়েছে' : 'Volume saved to bookmarks')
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

  const downloadQuotaExhausted = Boolean(
    quota &&
      !quota.unlimited &&
      quota.downloads.limit !== null &&
      quota.downloads.used >= quota.downloads.limit &&
      cachedTicketSec <= 0
  );
  const isAccountRestricted = Boolean(quota?.banned);

  const handleDownload = async () => {
    if (isDownloading) return;

    if (!user || !token) {
      showToast(lang === 'bn' ? 'ডাউনলোড করার জন্য অনুগ্রহ করে প্রথমে প্রবেশ করুন।' : 'Please sign in to download this volume.');
      openAuthModal('signin');
      return;
    }

    if (isAccountRestricted) {
      showToast(lang === 'bn' ? 'আপনার অ্যাকাউন্টটি সীমিত করা হয়েছে।' : 'Your account is currently restricted.', 4000);
      return;
    }

    if (downloadQuotaExhausted) {
      showToast(lang === 'bn' ? 'আজকের ডাউনলোড সীমা শেষ হয়ে গেছে, আগামীকাল আবার চেষ্টা করুন।' : 'Daily download allowance reached for today.', 4500);
      return;
    }

    if (downloadHideTimerRef.current) {
      window.clearTimeout(downloadHideTimerRef.current);
      downloadHideTimerRef.current = null;
    }

    const controller = new AbortController();
    downloadAbortRef.current = controller;

    const existingTicket = peekCachedPdfTicket(user.id, book.id, 'download');
    const initialFromCache = Boolean(existingTicket);

    try {
      setIsDownloading(true);
      setDownloadState({
        progress: initialFromCache ? 0.18 : 0.06,
        stage: initialFromCache ? 'cached' : 'verifying',
        statusLabel: initialFromCache
          ? lang === 'bn' ? 'সংরক্ষিত টিকেট থেকে ফাইল প্রস্তুত হচ্ছে…' : 'Resuming authorized ticket…'
          : lang === 'bn' ? 'নিরাপত্তা যাচাই চলছে…' : 'Verifying security…',
        loadedBytes: 0,
        totalBytes: book.size_bytes || null,
        fromCache: initialFromCache,
      });

      let ticket = await acquirePdfTicket({
        bookId: book.id,
        scope: 'download',
        authToken: token,
        userId: user.id,
        signal: controller.signal,
        onStageChange: (stage) => {
          if (controller.signal.aborted) return;
          if (stage === 'cached') {
            setDownloadState((prev) => ({
              progress: 0.22,
              stage: 'cached',
              statusLabel: lang === 'bn' ? 'সংরক্ষিত টিকেট ব্যবহৃত হচ্ছে…' : 'Using cached ticket…',
              loadedBytes: prev?.loadedBytes || 0,
              totalBytes: book.size_bytes || null,
              fromCache: true,
            }));
          } else if (stage === 'verifying') {
            setDownloadState((prev) => ({
              progress: 0.08,
              stage: 'verifying',
              statusLabel: lang === 'bn' ? 'নিরাপত্তা যাচাই চলছে…' : 'Verifying request…',
              loadedBytes: prev?.loadedBytes || 0,
              totalBytes: book.size_bytes || null,
              fromCache: false,
            }));
          } else if (stage === 'issuing') {
            setDownloadState((prev) => ({
              progress: 0.20,
              stage: 'issuing',
              statusLabel: lang === 'bn' ? 'দোয়াতে কালি নিয়ে টিকেট প্রস্তুত হচ্ছে…' : 'Issuing signed ticket…',
              loadedBytes: prev?.loadedBytes || 0,
              totalBytes: book.size_bytes || null,
              fromCache: false,
            }));
          }
        },
      });

      if (controller.signal.aborted) return;

      // Sync cached ticket state & quota UI immediately
      const freshRemain = Math.max(0, ticket.exp - Math.floor(Date.now() / 1000));
      setCachedTicketSec(freshRemain);
      getMyQuota(token, user.id).then((q) => q && setQuota(q)).catch(() => {});

      const filename = `${book.title || 'book'}.pdf`;
      const canStreamInMemory = !book.size_bytes || book.size_bytes <= 85 * 1024 * 1024;
      let savedDirectly = false;

      if (canStreamInMemory) {
        const streamFile = async (ticketUrl: string, canRecoverExpired: boolean): Promise<boolean> => {
          setDownloadState({
            progress: ticket.fromCache ? 0.25 : 0.28,
            stage: 'streaming',
            statusLabel: lang === 'bn' ? 'স্বত্বাধিকার স্বাক্ষর ও ফাইল সংরক্ষণ চলছে…' : 'Signing & downloading…',
            loadedBytes: 0,
            totalBytes: book.size_bytes || null,
            fromCache: ticket.fromCache,
          });

          const res = await fetch(ticketUrl, { signal: controller.signal });

          // If cached ticket expired or IP changed, invalidate once & re-issue cleanly (never loop)
          if ((res.status === 403 || res.status === 410) && canRecoverExpired) {
            invalidatePdfTicket(user.id, book.id, 'download');
            setCachedTicketSec(0);
            ticket = await acquirePdfTicket({
              bookId: book.id,
              scope: 'download',
              authToken: token,
              userId: user.id,
              forceNew: true,
              signal: controller.signal,
            });
            setCachedTicketSec(Math.max(0, ticket.exp - Math.floor(Date.now() / 1000)));
            return streamFile(ticket.url, false);
          }

          if (!res.ok) {
            let errDetail = '';
            try {
              const j = await res.json();
              errDetail = j?.detail || '';
            } catch {
              // ignore non-json
            }
            if (res.status === 403 || res.status === 410) {
              invalidatePdfTicket(user.id, book.id, 'download');
              setCachedTicketSec(0);
            }
            throw new WorkerApiError(res.status, errDetail || `ডাউনলোড ব্যর্থ হয়েছে (${res.status})`);
          }

          if (res.body) {
            const headerLen = Number(res.headers.get('content-length') || 0);
            const expectedTotal = headerLen > 0 ? headerLen : book.size_bytes || 0;
            const reader = res.body.getReader();
            const chunks: BlobPart[] = [];
            let received = 0;
            let lastUiUpdate = 0;

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                chunks.push(value);
                received += value.byteLength;

                const now = performance.now();
                if (now - lastUiUpdate > 55) {
                  lastUiUpdate = now;
                  const frac = expectedTotal > 0
                    ? Math.min(1, received / expectedTotal)
                    : 1 - Math.exp(-received / (1024 * 1024));
                  setDownloadState({
                    progress: 0.28 + 0.68 * frac,
                    stage: 'streaming',
                    statusLabel: lang === 'bn' ? 'স্বত্বাধিকার স্বাক্ষর ও ফাইল সংরক্ষণ চলছে…' : 'Signing & downloading…',
                    loadedBytes: received,
                    totalBytes: expectedTotal > 0 ? expectedTotal : null,
                    fromCache: ticket.fromCache,
                  });
                }
              }
            }

            if (controller.signal.aborted) return false;

            const blob = new Blob(chunks, {
              type: res.headers.get('content-type') || 'application/pdf',
            });
            const blobUrl = URL.createObjectURL(blob);
            triggerBrowserSave(blobUrl, filename);
            window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

            setDownloadState({
              progress: 1,
              stage: 'done',
              statusLabel: lang === 'bn' ? 'স্বত্বাধিকার স্বাক্ষরিত · ফাইল সংরক্ষিত' : 'Authorized · File saved',
              loadedBytes: received,
              totalBytes: expectedTotal > 0 ? expectedTotal : received,
              fromCache: ticket.fromCache,
            });
            return true;
          }

          const blob = await res.blob();
          if (controller.signal.aborted) return false;
          const blobUrl = URL.createObjectURL(blob);
          triggerBrowserSave(blobUrl, filename);
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
          setDownloadState({
            progress: 1,
            stage: 'done',
            statusLabel: lang === 'bn' ? 'স্বত্বাধিকার স্বাক্ষরিত · ফাইল সংরক্ষিত' : 'Authorized · File saved',
            loadedBytes: blob.size,
            totalBytes: blob.size,
            fromCache: ticket.fromCache,
          });
          return true;
        };

        try {
          savedDirectly = await streamFile(ticket.url, ticket.fromCache);
        } catch (streamErr: any) {
          if (
            streamErr?.name === 'AbortError' ||
            controller.signal.aborted ||
            streamErr instanceof WorkerApiError
          ) {
            throw streamErr;
          }
          // Browser stream/CORS restriction fallback to direct download link
        }
      }

      if (!savedDirectly) {
        triggerBrowserSave(ticket.url, filename);
        setDownloadState({
          progress: 1,
          stage: 'done',
          statusLabel: lang === 'bn' ? 'স্বত্বাধিকার স্বাক্ষরিত · ডাউনলোড শুরু' : 'Authorized · Download started',
          loadedBytes: book.size_bytes || 0,
          totalBytes: book.size_bytes || null,
          fromCache: ticket.fromCache,
        });
      }

      downloadHideTimerRef.current = window.setTimeout(() => {
        setDownloadState(null);
      }, 1500);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      console.error('Download ticket failure:', err);
      setDownloadState(null);
      let errMsg = lang === 'bn' ? 'ডাউনলোড করতে সাময়িক সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' : 'Unable to download file. Please try again shortly.';
      if (err instanceof WorkerApiError && err.detail && !/worker|storage|502|cloudflare|supabase|database/i.test(err.detail)) {
        errMsg = err.detail;
      }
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
      showToast(err?.message || (lang === 'bn' ? 'রিভিউ জমা দেওয়া যায়নি।' : 'Failed to post review.'), 4000);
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
    if (cleanDetails.length > 500) {
      showToast(lang === 'bn' ? 'অভিযোগের বিবরণ ৫০০ অক্ষরের বেশি হতে পারবে না।' : 'Report details cannot exceed 500 characters.');
      return;
    }

    try {
      await submitReport(user.id, 'book', book.id, reportReason, cleanDetails);
      setReportSuccess(true);
      setTimeout(() => {
        setIsReportOpen(false);
        setReportSuccess(false);
        setReportDetails('');
      }, 2000);
    } catch (err: any) {
      showToast(err?.message || (lang === 'bn' ? 'রিপোর্ট পাঠানো যায়নি।' : 'Could not send report.'));
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-24 sm:pb-16 flex flex-col gap-8">
      {/* Clean Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 folio-blend text-[var(--ink)] border border-[var(--line)]/80 px-5 py-2.5 rounded-full shadow-elevated text-xs sm:text-sm font-medium animate-fade-in"
        >
          {toastMessage}
        </div>
      )}

      {/* Top Navigation & Report Row */}
      <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
        <button
          type="button"
          onClick={onBack}
          className="group inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors py-1 focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-full touch-press cursor-pointer"
        >
          <svg className="w-4 h-4 transition-transform duration-200 group-hover:-translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>{lang === 'bn' ? 'তালিকায় ফিরে যান' : 'Back to Catalog'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (!user) openAuthModal('signin');
            else setIsReportOpen(true);
          }}
          className="text-xs text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer"
        >
          {t.book.report}
        </button>
      </div>

      {/* Main Book Detail Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Cover Column */}
        <div className="md:col-span-4 max-w-[260px] sm:max-w-[300px] mx-auto md:mx-0 w-full flex flex-col items-center">
          <input
            ref={coverFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleCoverFileChange}
          />

          <div className="aspect-[2/3] w-full rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] border border-[var(--line)]/80 relative group">
            <BookCoverVisual
              book={{ ...book, cover_url: currentCoverUrl }}
              size="lg"
              priority
            />

            {canEditCover && (
              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2.5 p-4 text-white backdrop-blur-2xs z-20">
                <button
                  type="button"
                  onClick={() => coverFileInputRef.current?.click()}
                  className="w-full max-w-[190px] py-2 px-3.5 bg-[var(--brand)] text-[var(--brand-ink)] rounded-full text-xs font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'নতুন কভার আপলোড' : 'Upload New Cover'}</span>
                </button>
                {currentCoverUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setCoverFileForEditor(null);
                      setIsCoverEditorOpen(true);
                    }}
                    className="w-full max-w-[190px] py-2 px-3.5 bg-white/20 hover:bg-white/30 text-white rounded-full text-xs font-semibold flex items-center justify-center gap-2 border border-white/30 transition-colors cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ক্রপ ও এডিট' : 'Crop & Adjust'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {canEditCover && (
            <div className="mt-3 w-full flex items-center gap-2">
              <button
                type="button"
                disabled={isUpdatingCover}
                onClick={() => coverFileInputRef.current?.click()}
                className="flex-1 min-h-[38px] py-1.5 px-3.5 bg-[var(--surface)]/90 hover:bg-[var(--surface-subtle)] border border-[var(--line)]/80 text-[var(--ink)] text-xs font-semibold rounded-full flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5 text-[var(--brand)]" />
                <span>
                  {currentCoverUrl
                    ? lang === 'bn' ? 'কভার পরিবর্তন' : 'Change Cover'
                    : lang === 'bn' ? 'কভার আপলোড' : 'Upload Cover'}
                </span>
              </button>

              {currentCoverUrl && (
                <button
                  type="button"
                  disabled={isUpdatingCover}
                  onClick={() => {
                    setCoverFileForEditor(null);
                    setIsCoverEditorOpen(true);
                  }}
                  className="min-h-[38px] py-1.5 px-3.5 bg-[var(--surface)]/90 border border-[var(--line)]/80 hover:border-[var(--brand)] text-[var(--ink)] text-xs font-semibold rounded-full flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  title={lang === 'bn' ? 'ক্রপ ও রিসাইজ করুন' : 'Crop & Resize'}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{lang === 'bn' ? 'ক্রপ' : 'Crop'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Info Column */}
        <div className="md:col-span-8 flex flex-col gap-6">
          <div>
            <span className="text-xs font-semibold text-[var(--brand)]">
              {book.category}
            </span>
            <h1 className="text-2xl sm:text-4xl font-display font-bold text-[var(--ink)] tracking-tight mt-1 leading-[1.22]">
              {book.title}
            </h1>
            <p className="text-base sm:text-lg text-[var(--muted)] mt-1.5 font-normal">
              <span className="text-[var(--text-muted)]">{t.book.by}</span>{' '}
              <span className="font-semibold text-[var(--ink)]">{book.author}</span>
            </p>

            {/* Contributor / Uploader Link */}
            {book.uploader_id && (
              <div className="flex items-center gap-2 mt-3">
                <span className="text-xs text-[var(--muted)]">
                  {lang === 'bn' ? 'কন্ট্রিবিউটর:' : 'Contributed by'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsUploaderModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden group cursor-pointer"
                >
                  {uploaderProfile?.avatar_url ? (
                    <img
                      src={uploaderProfile.avatar_url}
                      alt={uploaderProfile.display_name || ''}
                      className="w-5 h-5 rounded-full object-cover border border-[var(--line)]"
                    />
                  ) : (
                    <span className="w-5 h-5 rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] flex items-center justify-center font-semibold text-[10px]">
                      {(uploaderProfile?.display_name || 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span>{uploaderProfile?.display_name || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor')}</span>
                  <span className="text-[10px] text-[var(--muted)] group-hover:translate-x-0.5 transition-transform" aria-hidden="true">↗</span>
                </button>
              </div>
            )}
          </div>

          {/* Archival Specification Strip */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-[var(--line)] text-xs sm:text-sm">
            <div>
              <dt className="text-[var(--text-muted)] text-xs">{t.book.pages}</dt>
              <dd className="font-semibold text-[var(--ink)] text-sm mt-0.5 tabular-nums">
                {book.pages ? formatNumber(book.pages) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-muted)] text-xs">{t.book.size}</dt>
              <dd className="font-semibold text-[var(--ink)] text-sm mt-0.5 tabular-nums">
                {formatFileSize(book.size_bytes)}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-muted)] text-xs">{t.book.downloads}</dt>
              <dd className="font-semibold text-[var(--ink)] text-sm mt-0.5 tabular-nums">
                {formatNumber(book.download_count)}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-muted)] text-xs">{t.book.rating}</dt>
              <dd className="flex items-center gap-1 font-semibold text-[var(--ink)] text-sm mt-0.5 tabular-nums">
                <span className="text-amber-600 dark:text-amber-400" aria-hidden="true">★</span>
                <span>{book.rating_avg.toFixed(1)}</span>
                <span className="text-[var(--text-muted)] text-xs font-normal">
                  ({formatNumber(book.rating_count)})
                </span>
              </dd>
            </div>
          </dl>

          {/* Primary Action Row (Includes Share cleanly in-flow) */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              size="lg"
              variant="primary"
              onClick={handleDownload}
              disabled={isDownloading || isAccountRestricted || downloadQuotaExhausted}
              aria-busy={isDownloading}
              className={isDownloading ? 'ink-btn-active' : ''}
              icon={
                <svg
                  className="w-5 h-5 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.65"
                    d="M3 18l6.5-1.5L16 18V7.5L9.5 6 3 7.5V18zM9.5 6v10.5"
                  />
                  <path
                    className="ink-btn-stroke"
                    strokeLinecap="round"
                    strokeWidth="1.5"
                    d="M11 13.5c1-.9 1.6-.9 2 0 .3.6.9-.5 1.5-.2"
                  />
                  <g className="ink-btn-nib">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.5"
                      d="M12.5 11.5l6.8-7.5 1.7 1.6-6.8 7.5-2.3.7.6-2.3z"
                    />
                  </g>
                </svg>
              }
            >
              {cachedTicketSec > 0 && !isDownloading
                ? lang === 'bn' ? 'সংরক্ষিত টিকেটে ডাউনলোড' : 'Save Authorized Copy'
                : t.book.downloadPdf}
            </Button>

            <IconButton
              icon={
                <svg
                  key={bookmarked ? 'bm-on' : 'bm-off'}
                  className={`w-5 h-5 transition-all duration-200 ${
                    bookmarked
                      ? 'text-amber-600 fill-amber-500 dark:text-amber-400 dark:fill-amber-400 animate-bookmark-dip'
                      : 'text-[var(--muted)] group-hover:-translate-y-0.5'
                  }`}
                  fill={bookmarked ? 'currentColor' : 'none'}
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                </svg>
              }
              aria-label={bookmarked ? t.book.bookmarked : t.book.bookmark}
              variant="secondary"
              className={`group ${bookmarked ? '!bg-amber-500/10 !border-amber-500/40' : ''}`}
              onClick={handleToggleBookmark}
            />

            <Button
              size="md"
              variant="secondary"
              onClick={handleToggleLike}
              icon={
                <svg
                  key={liked ? 'lk-on' : 'lk-off'}
                  className={`w-4 h-4 transition-colors duration-200 ${
                    liked ? 'text-red-500 fill-current animate-icon-pop' : 'text-[var(--muted)] group-hover:text-red-500/80'
                  }`}
                  fill={liked ? 'currentColor' : 'none'}
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                </svg>
              }
            >
              <span className="tabular-nums">{formatNumber(likeCount)}</span>
            </Button>

            <Button
              size="md"
              variant="secondary"
              onClick={handleShare}
              icon={
                <svg
                  className="w-4 h-4 text-[var(--muted)] transition-colors duration-200 group-hover:text-[var(--brand)]"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                </svg>
              }
            >
              <span>{lang === 'bn' ? 'শেয়ার' : 'Share'}</span>
            </Button>
          </div>

          {/* Unboxed Backend Quota & Ticket Availability Line */}
          {user && (isAccountRestricted || downloadQuotaExhausted || cachedTicketSec > 0 || (quota && !quota.unlimited && quota.downloads.limit !== null)) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums -mt-3">
              {isAccountRestricted ? (
                <span className="text-[var(--danger)] font-medium">
                  {lang === 'bn' ? 'অ্যাকাউন্ট সীমিত · ডাউনলোড বন্ধ' : 'Account restricted'}
                </span>
              ) : downloadQuotaExhausted && quota?.downloads.limit !== null ? (
                <span className="text-[var(--danger)] font-medium">
                  {lang === 'bn'
                    ? `আজকের ডাউনলোড সীমা পূর্ণ (${formatNumber(quota!.downloads.used)}/${formatNumber(quota!.downloads.limit!)})`
                    : `Daily limit reached (${quota!.downloads.used}/${quota!.downloads.limit})`}
                </span>
              ) : (
                <>
                  {cachedTicketSec > 0 && (
                    <span className="text-[var(--brand)] font-medium">
                      {lang === 'bn'
                        ? `অনুমোদিত টিকেট সক্রিয় (~${formatNumber(Math.max(1, Math.ceil(cachedTicketSec / 60)))} মি.) · পুনরায় যাচাই লাগবে না`
                        : `Active ticket (~${Math.max(1, Math.ceil(cachedTicketSec / 60))}m) · no re-verification needed`}
                    </span>
                  )}
                  {quota && !quota.unlimited && quota.downloads.limit !== null && (
                    <span className="text-[var(--text-muted)]">
                      {cachedTicketSec > 0 && <span aria-hidden="true" className="mr-3">·</span>}
                      {lang === 'bn'
                        ? `আজকের অবশিষ্ট ডাউনলোড: ${formatNumber(Math.max(0, quota.downloads.limit - quota.downloads.used))}/${formatNumber(quota.downloads.limit)}`
                        : `Daily allowance left: ${Math.max(0, quota.downloads.limit - quota.downloads.used)}/${quota.downloads.limit}`}
                    </span>
                  )}
                </>
              )}
            </div>
          )}

          {/* Live Inline Ex-Libris Authorization Folio */}
          {downloadState && (
            <BookDownloadSignature
              book={{ ...book, cover_url: currentCoverUrl }}
              signerName={user?.display_name || user?.username || (lang === 'bn' ? 'পাঠক' : 'Reader')}
              targetProgress={downloadState.progress}
              stage={downloadState.stage}
              statusLabel={downloadState.statusLabel}
              loadedBytes={downloadState.loadedBytes}
              totalBytes={downloadState.totalBytes}
              fromCache={downloadState.fromCache}
              onCancel={isDownloading ? handleCancelDownload : undefined}
            />
          )}

          {/* Description / Synopsis */}
          {book.description && (
            <div className="flex flex-col gap-2 pt-2 max-w-prose">
              <h3 className="text-sm font-semibold text-[var(--muted)]">
                {t.book.description}
              </h3>
              <p className="text-sm sm:text-base text-[var(--ink)] leading-relaxed whitespace-pre-line font-normal">
                {book.description}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Reader Reviews Section */}
      <section className="flex flex-col gap-6 pt-8 border-t border-[var(--line)]">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl sm:text-2xl font-display font-bold text-[var(--ink)] tracking-tight">
            {t.book.reviews}
          </h2>
          <span className="text-xs text-[var(--muted)] tabular-nums">
            {formatNumber(Math.max(book.rating_count || 0, reviews.length))} {lang === 'bn' ? 'টি রিভিউ' : 'reviews'}
          </span>
        </div>

        {/* Review Submission Form */}
        <form onSubmit={handleReviewSubmit} className="p-5 sm:p-6 folio-leaf folio-blend border border-[var(--line)]/70 flex flex-col gap-4">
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
            <div className="folio-slice folio-blend divide-y divide-[var(--line)]/65 overflow-hidden">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="p-4 sm:p-5 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] font-semibold text-[10px] flex items-center justify-center">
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
        onClose={() => setIsReportOpen(false)}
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
              onChange={(e) => setReportReason(e.target.value as ReportReason)}
              options={[
                { value: 'broken_file', label: lang === 'bn' ? 'পিডিএফ পাতা বা ফাইল ত্রুটিপূর্ণ' : 'Damaged or unreadable PDF file' },
                { value: 'copyright', label: lang === 'bn' ? 'কপিরাইট লঙ্ঘন' : 'Copyright infringement' },
                { value: 'inappropriate', label: lang === 'bn' ? 'অনুপযুক্ত বা বিভ্রান্তিকর তথ্য' : 'Inappropriate or misleading content' },
                { value: 'spam', label: lang === 'bn' ? 'স্প্যাম বা বিজ্ঞাপন' : 'Spam or promotional material' },
                { value: 'other', label: lang === 'bn' ? 'অন্যান্য কারণ' : 'Other reason' },
              ]}
            />

            <Textarea
              label={lang === 'bn' ? 'বিস্তারিত তথ্য' : 'Additional Details'}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder={lang === 'bn' ? 'সমস্যার বিবরণ লিখুন...' : 'Describe the issue in detail...'}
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
    </div>
  );
};
