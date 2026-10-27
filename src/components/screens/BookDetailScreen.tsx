import React, { useState, useEffect } from 'react';
import type { Book, BookReview, ReportReason } from '../../types';
import {
  getReviews,
  addReview,
  getRelatedBooks,
  isBookmarked,
  toggleBookmark,
  isLiked,
  toggleLike,
  submitReport,
} from '../../api/supabase';
import { requestPdfTicket, WorkerApiError } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Rating } from '../ui/Rating';
import { BookCard } from '../ui/BookCard';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { bn, formatNumber, formatFileSize, formatDate } from '../../i18n/bn';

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
  const { bengaliDigits } = useTheme();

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
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (user) {
      isBookmarked(user.id, book.id).then(setBookmarked).catch(console.warn);
      isLiked(user.id, book.id).then(setLiked).catch(console.warn);
    }
    getReviews(book.id).then(setReviews).catch(console.warn);
    getRelatedBooks(book.id).then(setRelated).catch(console.warn);
    setLikeCount(book.like_count);

    // Note: 'view' events are now recorded automatically by the server when ticket is issued
  }, [book.id, user?.id]);

  const handleToggleBookmark = async () => {
    if (!user) {
      openAuthModal('signin');
      return;
    }
    const added = await toggleBookmark(user.id, book.id);
    setBookmarked(added);
    setToastMessage(added ? 'বইটি বুকমার্কে সংরক্ষণ করা হয়েছে' : 'বুকমার্ক সরানো হয়েছে');
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleToggleLike = async () => {
    if (!user) {
      openAuthModal('signin');
      return;
    }
    const res = await toggleLike(user.id, book.id);
    setLiked(res.liked);
    setLikeCount(res.count);
  };

  const handleDownload = async () => {
    if (isDownloading) return;

    if (!user || !token) {
      openAuthModal('signin');
      return;
    }

    setIsDownloading(true);
    setToastMessage('Processing...');

    try {
      // 1. Obtain invisible Turnstile token
      const turnstileToken = await getTurnstileToken('download');

      // 2. Request download ticket from Worker
      const downloadUrl = await requestPdfTicket(book.id, 'download', token, turnstileToken);

      // 3. Trigger download via ticket URL
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${book.title}.pdf`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setToastMessage('ডাউনলোড শুরু হয়েছে...');
      setTimeout(() => setToastMessage(null), 2500);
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
      setToastMessage(msg);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmittingReview(true);
    try {
      const created = await addReview(
        book.id,
        user.id,
        user.display_name,
        reviewRating,
        reviewBody
      );
      setReviews((prev) => [created, ...prev]);
      setReviewBody('');
      setToastMessage('আপনার রিভিউ জমা নেওয়া হয়েছে!');
      setTimeout(() => setToastMessage(null), 3000);
    } catch {
      setToastMessage('রিভিউ জমা দিতে ত্রুটি হয়েছে।');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      await submitReport(user.id, 'book', book.id, reportReason, reportDetails);
      setReportSuccess(true);
      setTimeout(() => {
        setReportSuccess(false);
        setIsReportOpen(false);
        setReportDetails('');
      }, 2000);
    } catch {
      alert('রিপোর্ট জমা দিতে ব্যর্থ হয়েছে।');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-8">
      {/* Toast Notice */}
      {toastMessage && (
        <div
          role="status"
          className="fixed top-20 right-4 sm:right-8 z-50 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in slide-in-from-top-2"
        >
          {toastMessage}
        </div>
      )}

      {/* Back Button */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 min-h-[44px] touch-press focus-visible:outline-2 focus-visible:outline-emerald-600 rounded-lg pr-2"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>ফিরে যান</span>
        </button>

        <button
          onClick={() => setIsReportOpen(true)}
          className="text-xs text-neutral-500 hover:text-red-600 min-h-[44px] flex items-center px-2"
        >
          {bn.book.report}
        </button>
      </div>

      {/* Status Warning Banners */}
      {book.status === 'pending' && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-sm">
          <strong>সতর্কতা:</strong> {bn.book.pendingWarning}
        </div>
      )}
      {book.status === 'rejected' && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-800 dark:text-red-200 text-sm">
          <strong>প্রত্যাখ্যাত:</strong> {bn.book.rejectedWarning} {book.reject_reason}
        </div>
      )}

      {/* Main Metadata Split Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-10 items-start">
        {/* Cover Column */}
        <div className="md:col-span-4 flex flex-col items-center">
          <div className="w-48 sm:w-56 md:w-full aspect-[2/3] rounded-2xl overflow-hidden shadow-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900">
            {book.cover_url ? (
              <img
                src={book.cover_url}
                alt={book.title}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[var(--brand-950)] via-[var(--brand-900)] to-slate-950 p-6 flex flex-col justify-between text-white">
                <span className="text-xs font-mono tracking-widest uppercase opacity-75">
                  {book.language === 'bn' ? 'বাংলা সংস্করণ' : book.language}
                </span>
                <div className="text-6xl font-bold font-serif text-center drop-shadow-sm">
                  {book.title.charAt(0)}
                </div>
                <div className="border-t border-white/20 pt-3">
                  <p className="text-sm font-medium line-clamp-2">{book.title}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Info Column */}
        <div className="md:col-span-8 flex flex-col gap-4">
          <div>
            <span className="text-xs font-semibold text-[var(--brand-700)] dark:text-[var(--brand-300)] uppercase tracking-wider">
              {book.category}
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-neutral-950 dark:text-neutral-50 tracking-tight mt-1 leading-snug">
              {book.title}
            </h1>
            <p className="text-base sm:text-lg text-neutral-700 dark:text-neutral-300 mt-1">
              {bn.book.by} <span className="font-semibold">{book.author}</span>
            </p>
          </div>

          {/* Key Metrics Strip (Clean unboxed typography) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm">
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">{bn.book.pages}</span>
              <span className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {formatNumber(book.pages || 0, bengaliDigits)} টি
              </span>
            </div>
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">{bn.book.size}</span>
              <span className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {formatFileSize(book.size_bytes, bengaliDigits)}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">{bn.book.downloads}</span>
              <span className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {formatNumber(book.download_count, bengaliDigits)} বার
              </span>
            </div>
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">{bn.book.rating}</span>
              <div className="flex items-center gap-1">
                <span className="text-amber-500">★</span>
                <span className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                  {formatNumber(book.rating_avg.toFixed(1), bengaliDigits)}
                </span>
                <span className="text-neutral-500 text-xs">
                  ({formatNumber(book.rating_count, bengaliDigits)})
                </span>
              </div>
            </div>
          </div>

          {/* Primary Action Buttons: Download PDF, Bookmark, Like */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button
              size="lg"
              variant="primary"
              onClick={handleDownload}
              disabled={isDownloading}
              icon={
                isDownloading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                )
              }
            >
              {isDownloading ? 'Processing...' : bn.book.downloadPdf}
            </Button>

            {/* Bookmark button */}
            <IconButton
              icon={
                <svg
                  className={`w-5 h-5 ${bookmarked ? 'text-[var(--brand-600)] fill-current' : ''}`}
                  fill={bookmarked ? 'currentColor' : 'none'}
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                </svg>
              }
              aria-label={bookmarked ? bn.book.bookmarked : bn.book.bookmark}
              variant={bookmarked ? 'primary' : 'secondary'}
              onClick={handleToggleBookmark}
            />

            {/* Like button */}
            <Button
              size="md"
              variant="secondary"
              onClick={handleToggleLike}
              icon={
                <svg
                  className={`w-4 h-4 ${liked ? 'text-red-500 fill-current' : 'text-neutral-500'}`}
                  fill={liked ? 'currentColor' : 'none'}
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                </svg>
              }
            >
              <span className="tabular-nums">{formatNumber(likeCount, bengaliDigits)}</span>
            </Button>
          </div>

          {/* Description */}
          <div className="mt-4">
            <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 mb-1.5">
              {bn.book.description}
            </h3>
            <p className="text-sm sm:text-base text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
              {book.description || bn.book.noDescription}
            </p>
          </div>
        </div>
      </div>

      {/* Reviews Section */}
      <section className="pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            {bn.book.reviews} ({formatNumber(reviews.length, bengaliDigits)})
          </h2>
        </div>

        {/* Add Review Form */}
        {user ? (
          <form onSubmit={handleReviewSubmit} className="p-4 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col gap-3">
            <h4 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
              {bn.book.writeReview}
            </h4>
            <div className="flex items-center gap-3">
              <span className="text-xs text-neutral-500">{bn.book.yourRating}:</span>
              <Rating value={reviewRating} onChange={setReviewRating} size="md" />
            </div>
            <Textarea
              label=""
              placeholder={bn.book.reviewPlaceholder}
              value={reviewBody}
              onChange={(e) => setReviewBody(e.target.value)}
              required
              rows={2}
            />
            <div className="flex justify-end">
              <Button size="sm" variant="primary" type="submit" loading={submittingReview}>
                {bn.book.submitReview}
              </Button>
            </div>
          </form>
        ) : (
          <div className="p-4 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <span className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">
              এই বইটির ওপর আপনার মতামত বা রিভিউ প্রদান করতে আপনার অ্যাকাউন্টে লগইন করুন।
            </span>
            <Button
              size="sm"
              variant="primary"
              onClick={() => openAuthModal('signin')}
            >
              লগইন করুন
            </Button>
          </div>
        )}

        {/* Review list */}
        {reviews.length === 0 ? (
          <p className="text-sm text-neutral-500 italic py-2">{bn.book.noReviewsYet}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="p-3.5 rounded-xl bg-white dark:bg-neutral-900/60 border border-neutral-200/80 dark:border-neutral-800 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-[var(--brand-600)] text-white font-bold text-xs flex items-center justify-center">
                      {rev.author_name?.charAt(0) || 'প'}
                    </div>
                    <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {rev.author_name || 'পাঠক'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-amber-500 text-xs">★</span>
                    <span className="text-xs font-semibold tabular-nums">
                      {formatNumber(rev.rating, bengaliDigits)}
                    </span>
                  </div>
                </div>
                <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-normal pl-8">
                  {rev.body}
                </p>
                <span className="text-[11px] text-neutral-400 pl-8 tabular-nums">
                  {formatDate(rev.created_at, bengaliDigits)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Related Books */}
      {related.length > 0 && (
        <section className="pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-col gap-3">
          <h2 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            {bn.book.relatedBooks}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {related.map((relBook) => (
              <BookCard key={relBook.id} book={relBook} onClick={onSelectRelatedBook} />
            ))}
          </div>
        </section>
      )}

      {/* Report Modal */}
      <Modal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        title={bn.book.report}
        maxWidth="md"
      >
        {reportSuccess ? (
          <div className="text-center py-6 text-[var(--brand-600)] font-semibold">
            ✓ আপনার অভিযোগটি সফলভাবে জমা হয়েছে। আমাদের মডারেশন টিম এটি যাচাই করবে।
          </div>
        ) : (
          <form onSubmit={handleReportSubmit} className="flex flex-col gap-4">
            <Select
              label="রিপোর্টের কারণ"
              options={[
                { value: 'broken_file', label: 'ফাইলের পাতা বা লেখা অসম্পূর্ণ / ত্রুটিযুক্ত' },
                { value: 'copyright', label: 'কপিরাইট লঙ্ঘন' },
                { value: 'inappropriate', label: 'অনুপযুক্ত বিষয়বস্তু' },
                { value: 'spam', label: 'স্প্যাম বা বিভ্রান্তিকর তথ্য' },
                { value: 'other', label: 'অন্যান্য' },
              ]}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as ReportReason)}
            />
            <Textarea
              label="বিস্তারিত তথ্য (ঐচ্ছিক)"
              placeholder="অভিযোগের বিষয়ে আরও বিস্তারিত লিখুন..."
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              rows={3}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setIsReportOpen(false)}>
                {bn.states.cancel}
              </Button>
              <Button type="submit" variant="danger" size="sm">
                অভিযোগ পাঠান
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
