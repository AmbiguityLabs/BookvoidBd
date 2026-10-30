import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import type { Book, BookReview, ReportReason } from '../../types';
import {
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
import { requestPdfTicket, WorkerApiError } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../utils/useToast';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Rating } from '../ui/Rating';
import { BookCard } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { CircularLoader } from '../ui/CircularLoader';
import type { ImageEditorResult } from '../../utils/image';
import { supabase } from '../../api/supabase';
import { Crop, Camera, Sparkles, Upload } from 'lucide-react';

const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(() => f().then((m) => ({ default: m[k] })));

const PublicProfileModal = lz(() => import('../ui/PublicProfileModal'), 'PublicProfileModal');
const ShareModal         = lz(() => import('../ui/ShareModal'), 'ShareModal');
const ImageEditorModal   = lz(() => import('../ui/ImageEditorModal'), 'ImageEditorModal');

interface BookDetailScreenProps {
  book: Book;
  onBack: () => void;
  onSelectRelatedBook: (book: Book) => void;
}

export const BookDetailScreen: React.FC<BookDetailScreenProps> = ({
  book,
  onBack,
  onSelectRelatedBook,
}) => {
  const { user, token, openAuthModal } = useAuth();
  const { t, formatNumber, formatFileSize, formatDate, lang } = useI18n();

  const [bookmarked, setBookmarked] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(book.like_count);

  const [reviews, setReviews] = useState<BookReview[]>([]);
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

  // Feedback banner
  const [toastMessage, showToast] = useToast(3000);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);

  // Contributor Public Profile Modal
  const [isUploaderModalOpen, setIsUploaderModalOpen] = useState(false);
  const [uploaderProfile, setUploaderProfile] = useState<{
    display_name: string | null;
    username?: string | null;
    avatar_url: string | null;
  } | null>(null);

  // Cover photo editor & upload state
  const [currentCoverUrl, setCurrentCoverUrl] = useState<string | null>(book.cover_url || null);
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
    showToast(lang === 'bn' ? 'কভার ফটো সংরক্ষণ করা হচ্ছে...' : 'Saving cover photo...');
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
      book.cover_url = publicUrl;
      showToast(lang === 'bn' ? 'কভার ফটো সফলভাবে আপডেট করা হয়েছে!' : 'Cover photo updated successfully!');
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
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

    setCurrentCoverUrl(book.cover_url || null);
    setLikeCount(book.like_count || 0);
    setBookmarked(false);
    setLiked(false);

    if (user) {
      isBookmarked(user.id, book.id).then(setBookmarked).catch(console.warn);
      isLiked(user.id, book.id).then(setLiked).catch(console.warn);
    }
    getReviews(book.id).then(setReviews).catch(console.warn);
    getRelatedBooks(book.id).then(setRelated).catch(console.warn);

    if (book.uploader_id) {
      getPublicProfile(book.uploader_id)
        .then(setUploaderProfile)
        .catch(console.warn);
    } else {
      setUploaderProfile(null);
    }
  }, [book.id, book.uploader_id, book.cover_url, book.like_count, user?.id]);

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
      setBookmarked(!next); // revert on error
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
      setLiked(!next); // revert on error
      setLikeCount((c) => Math.max(0, c + (!next ? 1 : -1)));
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#/book/${book.id}`;
    const shareTitle = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
    const shareText = lang === 'bn'
      ? `"${book.title}"${book.author ? ` (${book.author})` : ''} — e-bookBd বাংলা ই-বুক লাইব্রেরিতে পড়ুন ও বিনামূল্যে ডাউনলোড করুন।`
      : `Read & download "${book.title}"${book.author ? ` by ${book.author}` : ''} on e-bookBd.`;

    // Attempt native Web Share API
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
        if (err?.name === 'AbortError') return; // User closed native sheet
      }
    }

    // Graceful fallback: clipboard copy
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = shareUrl;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      showToast(lang === 'bn' ? 'লিংক ক্লিপবোর্ডে কপি করা হয়েছে!' : 'Link copied to clipboard!');
    } catch {
      // If clipboard is also blocked, open the rich share modal
      setIsShareOpen(true);
    }
  };

  const handleDownload = async () => {
    if (isDownloading) return;

    if (!user || !token) {
      showToast(lang === 'bn' ? 'ডাউনলোড করার জন্য অনুগ্রহ করে প্রথমে লগইন করুন।' : 'Please sign in to download this volume.');
      openAuthModal('signin');
      return;
    }

    try {
      setIsDownloading(true);
      showToast(lang === 'bn' ? 'নিরাপদ ডাউনলোড লিংক প্রস্তুত করা হচ্ছে...' : 'Preparing secure download link...');

      const turnstileToken = await getTurnstileToken();
      const ticketUrl = await requestPdfTicket(book.id, 'download', token, turnstileToken);

      showToast(lang === 'bn' ? 'ডাউনলোড শুরু হচ্ছে...' : 'Starting download...', 4000);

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
      showToast(errMsg, 5000);
    } finally {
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
      alert(lang === 'bn' ? 'অভিযোগের বিবরণ ৫০০ অক্ষরের বেশি হতে পারবে না।' : 'Report details cannot exceed 500 characters.');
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
      alert(err?.message || (lang === 'bn' ? 'রিপোর্ট পাঠানো যায়নি।' : 'Could not send report.'));
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-28 sm:pb-20 flex flex-col gap-8">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--brand)] px-4 py-3 rounded-2xl shadow-elevated flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <span className="w-2 h-2 rounded-full bg-[var(--brand)]" />
          <span className="text-xs sm:text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Top Back Nav Button */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors py-1.5 focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-lg touch-press"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>{lang === 'bn' ? 'তালিকায় ফিরে যান' : 'Back to Catalog'}</span>
        </button>

        <button
          onClick={() => {
            if (!user) openAuthModal('signin');
            else setIsReportOpen(true);
          }}
          className="text-xs text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors"
        >
          {t.book.report}
        </button>
      </div>

      {/* Main Book Detail Canvas */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Cover Column with Realistic 3D Physical Book Frame */}
        <div className="md:col-span-4 lg:col-span-4 max-w-[280px] sm:max-w-[320px] mx-auto md:mx-0 w-full flex flex-col items-center">
          {/* Hidden File Input for Direct Cover Upload */}
          <input
            ref={coverFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleCoverFileChange}
          />

          <div className="aspect-[2/3] w-full rounded-2xl overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] border border-[var(--line)] relative group">
            {currentCoverUrl ? (
              <img
                src={currentCoverUrl}
                alt={book.title}
                width={600}
                height={900}
                fetchPriority="high"
                decoding="async"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#1A2E2B] via-[#0F1E1C] to-[#0A1413] p-6 flex flex-col justify-between text-white relative select-none">
                <span className="text-[10px] font-mono tracking-widest uppercase opacity-70 relative z-10">
                  {book.language === 'bn' ? 'বাংলা সংস্করণ' : book.language?.toUpperCase() || 'EDITION'}
                </span>
                {canEditCover ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      coverFileInputRef.current?.click();
                    }}
                    className="relative z-10 px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-semibold flex items-center justify-center gap-2 border border-white/25 transition-all cursor-pointer shadow-md my-auto hover:scale-105 active:scale-95"
                  >
                    <Camera className="w-4 h-4 text-[#8CE0D6]" />
                    <span>{lang === 'bn' ? 'কভার ফটো আপলোড করুন' : 'Upload Cover Photo'}</span>
                  </button>
                ) : (
                  <div className="text-6xl font-display italic font-bold text-center text-[#8CE0D6] drop-shadow-md relative z-10 my-auto">
                    {book.title.charAt(0)}
                  </div>
                )}
                <div className="h-4 relative z-10" />
              </div>
            )}

            {canEditCover && (
              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2.5 p-4 text-white backdrop-blur-2xs">
                <button
                  type="button"
                  onClick={() => coverFileInputRef.current?.click()}
                  className="w-full max-w-[200px] py-2 px-3 bg-[var(--brand)] text-[var(--brand-ink)] rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-md hover:opacity-95 transition-transform active:scale-95 cursor-pointer"
                  title={lang === 'bn' ? 'নতুন কভার আপলোড করুন' : 'Upload New Cover'}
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
                    className="w-full max-w-[200px] py-2 px-3 bg-white/20 hover:bg-white/30 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border border-white/30 transition-colors cursor-pointer"
                    title={lang === 'bn' ? 'ক্রপ ও এডিট করুন' : 'Crop & Adjust'}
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
                className="flex-1 py-2 px-3 bg-[var(--brand)]/10 hover:bg-[var(--brand)]/15 border border-[var(--brand)]/30 text-[var(--brand)] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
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
                  className="py-2 px-3 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs hover:bg-[var(--brand)]/5 disabled:opacity-50"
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
        <div className="md:col-span-8 lg:col-span-8 flex flex-col gap-6">
          <div>
            <span className="text-xs font-mono font-bold text-[var(--brand)] uppercase tracking-wider">
              {book.category}
            </span>
            <h1 className="text-2xl sm:text-4xl font-display font-bold text-[var(--ink)] tracking-tight mt-1.5 leading-[1.25]">
              {book.title}
            </h1>
            <p className="text-base sm:text-lg text-[var(--muted)] mt-1.5 font-normal">
              <span className="text-[var(--text-muted)]">{t.book.by}</span>{' '}
              <span className="font-semibold text-[var(--ink)]">{book.author}</span>
            </p>

            {/* Contributor / Uploader Link */}
            {book.uploader_id && (
              <div className="flex items-center gap-2 mt-2.5">
                <span className="text-xs text-[var(--muted)]">
                  {lang === 'bn' ? 'কন্ট্রিবিউটর: ' : 'Contributor: '}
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
                    <span className="w-5 h-5 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center font-bold text-[10px]">
                      {(uploaderProfile?.display_name || 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span>{uploaderProfile?.display_name || (lang === 'bn' ? 'ব্যবহারকারী' : 'Contributor')}</span>
                  <span className="text-[10px] text-[var(--muted)] group-hover:translate-x-0.5 transition-transform" aria-hidden="true">↗</span>
                </button>
              </div>
            )}
          </div>

          {/* Key Metrics Strip (Clean unboxed typography) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-[var(--line)] text-xs sm:text-sm">
            <div>
              <span className="text-[var(--text-muted)] block text-xs">{t.book.pages}</span>
              <span className="font-semibold text-[var(--ink)] font-mono text-sm">
                {book.pages ? formatNumber(book.pages) : '—'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block text-xs">{t.book.size}</span>
              <span className="font-semibold text-[var(--ink)] font-mono text-sm">
                {formatFileSize(book.size_bytes)}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block text-xs">{t.book.downloads}</span>
              <span className="font-semibold text-[var(--ink)] font-mono text-sm">
                {formatNumber(book.download_count)}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block text-xs">{t.book.rating}</span>
              <div className="flex items-center gap-1 font-mono font-semibold text-[var(--ink)]">
                <span className="text-amber-500">★</span>
                <span>{book.rating_avg.toFixed(1)}</span>
                <span className="text-[var(--text-muted)] text-[11px] font-normal">
                  ({formatNumber(book.rating_count)})
                </span>
              </div>
            </div>
          </div>

          {/* Primary Action Buttons: Download PDF, Bookmark, Like */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              size="lg"
              variant="primary"
              onClick={handleDownload}
              disabled={isDownloading}
              icon={
                isDownloading ? (
                  <CircularLoader size="sm" strokeWidth={2} color="text-white" />
                ) : (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                )
              }
            >
              {isDownloading
                ? (lang === 'bn' ? 'প্রক্রিয়াকরণ...' : 'Preparing PDF...')
                : t.book.downloadPdf}
            </Button>

            {/* Bookmark button */}
            <IconButton
              icon={
                <svg
                  className={`w-5 h-5 transition-colors ${
                    bookmarked
                      ? 'text-amber-500 fill-amber-500 dark:text-amber-400 dark:fill-amber-400'
                      : 'text-[var(--muted)]'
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
              className={bookmarked ? '!bg-amber-500/15 !border-amber-500/40 text-amber-600 dark:text-amber-400' : ''}
              onClick={handleToggleBookmark}
            />

            {/* Favorite / Like button */}
            <Button
              size="md"
              variant="secondary"
              onClick={handleToggleLike}
              icon={
                <svg
                  className={`w-4 h-4 ${liked ? 'text-red-500 fill-current' : 'text-[var(--muted)]'}`}
                  fill={liked ? 'currentColor' : 'none'}
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                </svg>
              }
            >
              <span>{formatNumber(likeCount)}</span>
            </Button>
          </div>

          {/* Description / Synopsis */}
          <div className="flex flex-col gap-2 pt-2">
            <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
              {t.book.description}
            </h3>
            <p className="text-sm sm:text-base text-[var(--ink)] leading-relaxed whitespace-pre-line font-normal">
              {book.description || t.book.noDescription}
            </p>
          </div>
        </div>
      </div>

      {/* Reader Reviews Section */}
      <section className="flex flex-col gap-6 pt-6 border-t border-[var(--line)]">
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight">
            {t.book.reviews}
          </h2>
          <span className="text-xs text-[var(--muted)] font-mono">
            {formatNumber(reviews.length)} {lang === 'bn' ? 'টি রিভিউ' : 'reviews'}
          </span>
        </div>

        {/* Review Submission Form */}
        <form onSubmit={handleReviewSubmit} className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] flex flex-col gap-4 shadow-2xs">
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
              disabled={submittingReview || !reviewBody.trim()}
            >
              {submittingReview
                ? (lang === 'bn' ? 'জমা হচ্ছে...' : 'Posting...')
                : t.book.submitReview}
            </Button>
          </div>
        </form>

        {/* Reviews List */}
        {reviews.length === 0 ? (
          <p className="text-xs sm:text-sm text-[var(--muted)] italic py-2">
            {t.book.noReviewsYet}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex flex-col gap-2 shadow-2xs"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] font-semibold text-[10px] flex items-center justify-center">
                      {rev.author_name?.charAt(0) || 'R'}
                    </div>
                    <span className="font-semibold text-[var(--ink)]">{rev.author_name}</span>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono">
                    {formatDate(rev.created_at)}
                  </span>
                </div>
                <Rating value={rev.rating} readonly size="sm" />
                <p className="text-xs sm:text-sm text-[var(--ink)] leading-relaxed mt-0.5">
                  {rev.body}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Related Books */}
      {related.length > 0 && (
        <section className="flex flex-col gap-4 pt-6 border-t border-[var(--line)]">
          <h2 className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] tracking-tight">
            {t.book.relatedBooks}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 items-start">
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

      {/* Floating Share Button */}
      <button
        type="button"
        onClick={handleShare}
        aria-label={lang === 'bn' ? 'বইটি শেয়ার করুন' : 'Share this book'}
        className="fixed bottom-22 right-4 sm:bottom-8 sm:right-8 z-40 p-3.5 sm:px-4 sm:py-3 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] shadow-elevated hover:scale-105 active:scale-95 transition-all flex items-center gap-2 group cursor-pointer border border-white/20"
        title={lang === 'bn' ? 'শেয়ার করুন' : 'Share'}
      >
        <svg className="w-5 h-5 transition-transform group-hover:rotate-12" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
        </svg>
        <span className="text-xs font-bold font-display hidden sm:inline-block">
          {lang === 'bn' ? 'শেয়ার' : 'Share'}
        </span>
      </button>

      {/* Details Share Handler Modal */}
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
