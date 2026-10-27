/**
 * e-bookBd - Upload Screen
 * Direct-to-storage PDF upload with integrity verification
 * Mobile-first, bilingual support (English & Bengali), paper & forest ink styling
 */

import React, { useState, useRef, useEffect } from 'react';
import { computeSHA256, getFileHeadBase64 } from '../../utils/crypto';
import {
  initUpload,
  uploadToHuggingFace,
  completeUpload,
  adminApproveBook,
} from '../../api/worker';
import { getCategories, supabase } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { Checkbox } from '../ui/Checkbox';
import type { Category, Book, UploadCompleteResponse } from '../../types';

interface UploadScreenProps {
  onUploadSuccess: (bookId: string) => void;
  onViewBook: (book: Book) => void;
}

type UploadStep = 'form' | 'uploading' | 'completed' | 'duplicate' | 'error';
type UploadPhase = 'preparing' | 'transferring' | 'finalizing';

export const UploadScreen: React.FC<UploadScreenProps> = ({
  onUploadSuccess,
  onViewBook,
}) => {
  const { user, token, isAdminOrMod, openAuthModal } = useAuth();
  const { t, lang, formatFileSize, formatNumber } = useI18n();

  const [step, setStep] = useState<UploadStep>('form');
  const [phase, setPhase] = useState<UploadPhase>('preparing');

  // File states
  const [file, setFile] = useState<File | null>(null);
  const [sha256, setSha256] = useState<string>('');
  const [headBase64, setHeadBase64] = useState<string>('');
  const [isHashing, setIsHashing] = useState<boolean>(false);
  const [hashProgress, setHashProgress] = useState<number>(0);

  // Form Fields
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [rightsConfirmed, setRightsConfirmed] = useState(true);
  const [autoApproveAsAdmin, setAutoApproveAsAdmin] = useState(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Real Progress tracking
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [uploadedBytes, setUploadedBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<UploadCompleteResponse | null>(null);
  const [isAutoApproved, setIsAutoApproved] = useState(false);

  // Duplicate Book State
  const [duplicateBook, setDuplicateBook] = useState<Book | null>(null);

  // Retry token
  const [pendingSessionToken, setPendingSessionToken] = useState<string | null>(null);
  const [pendingEtags, setPendingEtags] = useState<string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    getCategories()
      .then((cats) => {
        setCategories(cats);
        if (cats.length > 0 && !category) {
          setCategory(cats[0].name);
        }
      })
      .catch(console.warn);
  }, []);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const isPdfExt = selected.name.toLowerCase().endsWith('.pdf');
    const isPdfMime = selected.type === 'application/pdf' || selected.type.includes('pdf');

    if (!isPdfExt && !isPdfMime) {
      alert(t.upload?.invalidPdf || 'Please select a valid PDF file.');
      return;
    }

    if (selected.size > 1024 * 1024 * 1024) {
      alert(t.upload?.sizeExceeded(1024) || 'File exceeds the 1 GB maximum limit.');
      return;
    }

    setFile(selected);
    const cleanName = selected.name.replace(/\.pdf$/i, '').replace(/[-_]/g, ' ');
    if (!title) {
      setTitle(cleanName);
    }

    setIsHashing(true);
    setHashProgress(0);
    try {
      const [hash, head] = await Promise.all([
        computeSHA256(selected, (pct) => setHashProgress(pct)),
        getFileHeadBase64(selected),
      ]);
      setSha256(hash);
      setHeadBase64(head);
    } catch (err) {
      console.warn('File hash computation warning:', err);
    } finally {
      setIsHashing(false);
    }
  };

  const handleCancelUpload = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setStep('form');
    setUploadPercent(0);
    setUploadedBytes(0);
  };

  const handleStartUpload = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!token) {
      openAuthModal('signin');
      return;
    }

    const errors: Record<string, string> = {};
    if (!title.trim()) errors.title = lang === 'bn' ? 'বইয়ের নাম লিখুন' : 'Title is required';
    if (!author.trim()) errors.author = lang === 'bn' ? 'লেখকের নাম লিখুন' : 'Author name is required';
    if (!category.trim()) errors.category = lang === 'bn' ? 'ক্যাটাগরি নির্বাচন করুন' : 'Category is required';
    if (!file) errors.file = lang === 'bn' ? 'অনুগ্রহ করে একটি পিডিএফ ফাইল নির্বাচন করুন' : 'Please select a PDF file';
    if (!rightsConfirmed) errors.rights = lang === 'bn' ? 'অধিকার নিশ্চিতকরণ আবশ্যক' : 'Confirmation is required';

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});
    setStep('uploading');
    setPhase('preparing');
    setUploadPercent(0);
    setUploadedBytes(0);
    setTotalBytes(file?.size || 0);
    setUploadError(null);
    setDuplicateBook(null);

    abortControllerRef.current = new AbortController();

    const selectedCatObj = categories.find((c) => c.name === category);
    const catId = selectedCatObj?.id;

    try {
      let currentSha256 = sha256;
      let currentHead = headBase64;
      if (!currentSha256) {
        setPhase('preparing');
        currentSha256 = await computeSHA256(file!, (pct) => {
          setUploadPercent(pct);
        });
        currentHead = await getFileHeadBase64(file!);
        setSha256(currentSha256);
        setHeadBase64(currentHead);
      }

      // Initialize session
      let initResp;
      try {
        initResp = await initUpload(
          {
            name: file!.name,
            size: file!.size,
            sha256: currentSha256,
            rights_confirmed: true,
            head: currentHead,
            title: title.trim(),
            author: author.trim(),
            category: category.trim(),
            category_id: catId,
            description: description.trim() || undefined,
          },
          token
        );
      } catch (initErr: any) {
        if (
          initErr?.status === 409 ||
          initErr?.message?.includes('আগে থেকেই আছে') ||
          initErr?.message?.includes('already exists')
        ) {
          try {
            const { data: existing } = await supabase
              .from('books')
              .select('*')
              .eq('sha256', currentSha256)
              .maybeSingle();

            if (existing) {
              setDuplicateBook(existing as Book);
            }
          } catch (lookupErr) {
            console.warn('Could not query duplicate book details:', lookupErr);
          }
          setStep('duplicate');
          return;
        }
        throw initErr;
      }

      setPendingSessionToken(initResp.token);

      // Real file transfer with genuine progress
      setPhase('transferring');
      let etags: string[] = [];
      if (initResp.plan.mode !== 'exists') {
        etags = await uploadToHuggingFace(
          file!,
          initResp.plan,
          (pct, loaded, total) => {
            setUploadPercent(pct);
            setUploadedBytes(loaded);
            setTotalBytes(total);
          },
          abortControllerRef.current.signal
        );
      } else {
        setUploadPercent(100);
        setUploadedBytes(file!.size);
      }

      setPendingEtags(etags);

      // Finalize
      setPhase('finalizing');
      let completeResp: UploadCompleteResponse;
      try {
        completeResp = await completeUpload(initResp.token, etags, token);
      } catch (completeErr: any) {
        if (completeErr?.status === 502) {
          await new Promise((r) => setTimeout(r, 2000));
          completeResp = await completeUpload(initResp.token, etags, token);
        } else {
          throw completeErr;
        }
      }

      setCompletedResult(completeResp);

      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        try {
          await adminApproveBook(completeResp.book_id, token);
          setIsAutoApproved(true);
        } catch (approveErr) {
          console.warn('Auto-approval error:', approveErr);
        }
      }

      setUploadPercent(100);
      setStep('completed');
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('বাতিল') || err?.message?.includes('abort')) {
        setStep('form');
        return;
      }
      if (
        err?.status === 409 ||
        err?.message?.includes('আগে থেকেই আছে') ||
        err?.message?.includes('already exists')
      ) {
        setStep('duplicate');
        return;
      }
      let friendlyError = lang === 'bn' ? 'বই আপলোড সম্পন্ন করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।' : 'Upload could not be completed. Please try again.';
      if (err?.detail && typeof err.detail === 'string' && !/hugging|supabase|database|sql|sha|token|lfs|checksum/i.test(err.detail)) {
        friendlyError = err.detail;
      } else if (err?.message && typeof err.message === 'string' && !/hugging|supabase|database|sql|sha|token|lfs|fetch|checksum/i.test(err.message)) {
        friendlyError = err.message;
      }
      setUploadError(friendlyError);
      setStep('error');
    }
  };

  const handleRetryComplete = async () => {
    if (!pendingSessionToken || !token) return;
    setUploadError(null);
    setStep('uploading');
    setPhase('finalizing');
    try {
      const completeResp = await completeUpload(pendingSessionToken, pendingEtags, token);
      setCompletedResult(completeResp);

      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        try {
          await adminApproveBook(completeResp.book_id, token);
          setIsAutoApproved(true);
        } catch (approveErr) {
          console.warn('Auto-approval error:', approveErr);
        }
      }

      setStep('completed');
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    } catch (err: any) {
      let friendlyRetryError = lang === 'bn' ? 'পুনরায় আপলোড সম্পন্ন করা যায়নি।' : 'Retry could not be completed.';
      if (err?.detail && typeof err.detail === 'string' && !/hugging|supabase|database|sql|sha|token|lfs|checksum/i.test(err.detail)) {
        friendlyRetryError = err.detail;
      }
      setUploadError(friendlyRetryError);
      setStep('error');
    }
  };

  const handleReset = () => {
    setFile(null);
    setSha256('');
    setHeadBase64('');
    setTitle('');
    setAuthor('');
    setDescription('');
    setFormErrors({});
    setStep('form');
    setPhase('preparing');
    setUploadPercent(0);
    setUploadedBytes(0);
    setCompletedResult(null);
    setDuplicateBook(null);
    setIsAutoApproved(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink)] tracking-tight font-serif">
          {t.upload?.title || 'Contribute a Volume'}
        </h1>
        <p className="text-xs sm:text-sm text-[var(--muted)] mt-1">
          {t.upload?.subtitle || 'Upload a PDF and share knowledge with the community'}
        </p>
      </div>

      {/* Guest Auth Gate: User must have an account to upload books */}
      {!user ? (
        <div className="p-8 sm:p-10 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col items-center text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
              />
            </svg>
          </div>
          <div className="max-w-md">
            <h2 className="text-lg sm:text-xl font-bold text-[var(--ink)] font-serif">
              {lang === 'bn' ? 'বই আপলোড করতে লগইন বা প্রোফাইল তৈরি করুন' : 'Sign In Required to Contribute'}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-1.5 leading-relaxed">
              {lang === 'bn'
                ? 'ই-বুকবিডিতে নতুন বই আপলোড করতে এবং আপলোডকৃত বইগুলোর অনুমোদনের অবস্থা নিজের প্রোফাইলে দেখতে লগইন থাকা আবশ্যক।'
                : 'To upload books to the library and track your submissions through moderation, you must have an active profile.'}
            </p>
          </div>
          <div className="pt-2 w-full max-w-xs">
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => openAuthModal('signin')}
            >
              {lang === 'bn' ? 'লগইন / রেজিস্টার করুন' : 'Sign In / Register'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Step 1: Upload Form */}
          {step === 'form' && (
            <form onSubmit={handleStartUpload} className="flex flex-col gap-5">
          {/* File Picker Card with Tactile Paper Styling */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-200 ${
              file
                ? 'border-[var(--brand)] bg-[var(--brand)]/5'
                : 'border-[var(--line)] hover:border-[var(--brand)] bg-[var(--surface)] hover:bg-[var(--bg)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={handleFileSelect}
            />

            <div className="w-12 h-12 rounded-xl bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center mb-3">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                />
              </svg>
            </div>

            {file ? (
              <div className="flex flex-col items-center">
                <span className="text-sm font-semibold text-[var(--ink)] max-w-sm truncate">
                  {file.name}
                </span>
                <span className="text-xs text-[var(--muted)] mt-1 tabular-nums">
                  {formatFileSize(file.size)}
                </span>
                {isHashing ? (
                  <div className="flex flex-col items-center mt-3 w-full max-w-xs gap-1.5">
                    <div className="flex items-center gap-2">
                      <div className="w-3.5 h-3.5 border-2 border-[var(--brand)]/30 border-t-[var(--brand)] rounded-full animate-spin" />
                      <span className="text-xs font-medium text-[var(--ink)]">
                        {t.upload?.computingHash || 'Verifying integrity...'}
                      </span>
                      <span className="text-xs font-semibold text-[var(--brand)] tabular-nums">
                        {hashProgress}%
                      </span>
                    </div>
                    <div className="w-full bg-[var(--line)] rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-[var(--brand)] h-full transition-all duration-150 rounded-full"
                        style={{ width: `${hashProgress}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <span className="text-xs text-[var(--brand)] font-medium mt-2 hover:underline">
                    {lang === 'bn' ? 'অন্য ফাইল নির্বাচন করতে ক্লিক করুন' : 'Click to choose a different PDF'}
                  </span>
                )}
              </div>
            ) : (
              <div>
                <p className="text-sm font-medium text-[var(--ink)]">
                  {t.upload?.selectFile || 'Select a PDF File'}
                </p>
                <p className="text-xs text-[var(--muted)] mt-1">
                  {t.upload?.fileRequirements || 'PDF files only, up to 1 GB in size'}
                </p>
              </div>
            )}
          </div>
          {formErrors.file && (
            <p className="text-xs text-red-600 dark:text-red-400 -mt-3">{formErrors.file}</p>
          )}

          {/* Metadata Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={`${t.upload?.bookTitle || 'Book Title'} *`}
              placeholder={t.upload?.bookTitlePlaceholder || 'e.g. Chokher Bali, Shesher Kobita'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              error={formErrors.title}
              required
            />
            <Input
              label={`${t.upload?.author || 'Author'} *`}
              placeholder={t.upload?.authorPlaceholder || 'e.g. Rabindranath Tagore'}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              error={formErrors.author}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={`${t.upload?.category || 'Category'} *`}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={
                categories.length > 0
                  ? categories.map((c) => ({ value: c.name, label: c.name }))
                  : [
                      { value: 'literature', label: 'Literature' },
                      { value: 'novel', label: 'Novel' },
                      { value: 'poetry', label: 'Poetry' },
                      { value: 'science', label: 'Science' },
                      { value: 'history', label: 'History' },
                    ]
              }
              error={formErrors.category}
              required
            />
          </div>

          <Textarea
            label={t.upload?.description || 'Overview & Notes (Optional)'}
            placeholder={t.upload?.descriptionPlaceholder || 'Brief synopsis, edition details, publication year...'}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />

          {/* Admin Auto-Approve Checkbox if staff */}
          {isAdminOrMod && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
              <Checkbox
                label={lang === 'bn' ? 'প্রশাসক হিসেবে তাৎক্ষণিক অনুমোদন করুন' : 'Auto-approve immediately as staff/curator'}
                checked={autoApproveAsAdmin}
                onChange={(e) => setAutoApproveAsAdmin(e.target.checked)}
              />
            </div>
          )}

          {/* Rights Checkbox */}
          <div className="pt-2 border-t border-[var(--line)]">
            <Checkbox
              label={
                <span className="text-xs sm:text-sm text-[var(--ink)] font-medium">
                  {t.upload?.rightsConfirmation || 'I confirm that this book is open-access or in the public domain.'}
                </span>
              }
              checked={rightsConfirmed}
              onChange={(e) => setRightsConfirmed(e.target.checked)}
              error={formErrors.rights}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-3 border-t border-[var(--line)]">
            <Button type="button" variant="ghost" size="md" onClick={handleReset}>
              {lang === 'bn' ? 'রিসেট' : 'Reset'}
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={!user || isHashing}>
              {!user
                ? (lang === 'bn' ? 'প্রথমে লগইন করুন' : 'Sign In to Upload')
                : isHashing
                ? (t.upload?.computingHash || 'Verifying...')
                : (t.upload?.uploadBtn || 'Submit for Moderation')}
            </Button>
          </div>
        </form>
      )}

      {/* Step 2: Upload Progress */}
      {step === 'uploading' && (
        <div className="p-8 sm:p-12 rounded-2xl bg-[var(--surface)] border border-[var(--line)] flex flex-col gap-8 text-center shadow-sm">
          <div className="flex flex-col items-center gap-3">
            <div className="relative flex items-center justify-center w-16 h-16">
              <div className="w-16 h-16 rounded-full border-3 border-[var(--brand)]/20 border-t-[var(--brand)] border-r-[var(--brand)] animate-spin" />
              <div className="absolute w-8 h-8 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center">
                <svg className="w-4 h-4 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                </svg>
              </div>
            </div>

            <div className="flex flex-col items-center mt-1">
              <h3 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--ink)] font-serif">
                {lang === 'bn' ? 'বই আপলোড হচ্ছে...' : 'Uploading volume...'}
              </h3>
              {file && (
                <p className="text-xs text-[var(--muted)] mt-1 max-w-sm truncate font-medium">
                  {file.name}
                </p>
              )}
            </div>
          </div>

          {/* Real Percentage Progress Bar */}
          <div className="flex flex-col gap-2.5 max-w-md mx-auto w-full">
            <div className="w-full bg-[var(--bg)] rounded-full h-3 p-0.5 overflow-hidden border border-[var(--line)]">
              <div
                className="h-full rounded-full bg-[var(--brand)] transition-all duration-200 ease-out shadow-xs"
                style={{ width: `${Math.max(2, uploadPercent)}%` }}
              />
            </div>

            <div className="flex justify-between items-center text-xs text-[var(--muted)] tabular-nums px-1">
              <span className="font-bold text-[var(--ink)] text-sm">
                {uploadPercent}%
              </span>
              {totalBytes > 0 && uploadedBytes > 0 && (
                <span className="font-medium text-[var(--muted)]">
                  {formatFileSize(uploadedBytes)} / {formatFileSize(totalBytes)}
                </span>
              )}
            </div>
          </div>

          <div className="pt-1">
            <Button variant="ghost" size="sm" onClick={handleCancelUpload}>
              {t.upload?.cancel || 'Cancel'}
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Success Screen */}
      {step === 'completed' && completedResult && (
        <div className="p-8 rounded-2xl bg-[var(--surface)] border border-emerald-500/30 flex flex-col items-center text-center gap-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center text-2xl shadow-sm">
            ✓
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-serif">
              {t.upload?.successTitle || 'Book Submitted Successfully'}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)] max-w-md mt-1.5">
              {isAutoApproved
                ? (lang === 'bn' ? 'বইটি অনুমোদিত হয়ে ক্যাটালগে যুক্ত হয়েছে।' : 'Volume has been approved and published to the catalog.')
                : (t.upload?.successPendingDesc || 'Your book has been received and queued for review.')}
            </p>
          </div>

          <div className="w-full max-w-md p-4 rounded-xl bg-[var(--bg)] border border-[var(--line)] flex items-center gap-4 text-left">
            <div className="w-14 h-20 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center font-bold text-2xl shrink-0 font-serif shadow-xs">
              {(completedResult.meta?.title || completedResult.name).charAt(0)}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs text-[var(--brand)] font-semibold">
                {completedResult.meta?.category || 'General'}
              </span>
              <h3 className="text-base font-bold text-[var(--ink)] truncate font-serif">
                {completedResult.meta?.title || completedResult.name}
              </h3>
              <span className="text-xs text-[var(--muted)]">
                {completedResult.meta?.author || 'Unknown'} · {formatFileSize(completedResult.size)}
              </span>
              <span className="text-[11px] mt-1 font-semibold text-emerald-600 dark:text-emerald-400">
                {isAutoApproved || completedResult.status === 'approved'
                  ? (lang === 'bn' ? '✓ ক্যাটালগে উন্মুক্ত' : '✓ Live in Catalog')
                  : (lang === 'bn' ? '⏳ পর্যালোচনার জন্য অপেক্ষমাণ' : '⏳ Awaiting Editorial Review')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => onUploadSuccess(completedResult.book_id)}
            >
              {t.upload?.viewInLibrary || 'Go to My Library'}
            </Button>
            <Button variant="ghost" size="md" onClick={handleReset}>
              {t.upload?.uploadAnother || 'Upload Another Book'}
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Duplicate Book Found */}
      {step === 'duplicate' && (
        <div className="p-8 rounded-2xl bg-[var(--surface)] border border-amber-300 dark:border-amber-700/60 flex flex-col items-center text-center gap-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center text-2xl">
            📖
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-serif">
              {t.upload?.duplicateError || (lang === 'bn' ? 'এই বইটি ইতোমধ্যে লাইব্রেরিতে বিদ্যমান।' : 'This book is already in the library.')}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)] max-w-md mt-1">
              {lang === 'bn'
                ? 'একই বই ইতোমধ্যে আমাদের লাইব্রেরিতে সংরক্ষিত রয়েছে। নতুন করে আপলোড করার প্রয়োজন নেই।'
                : 'This book is already available in our library collection. There is no need to upload it again.'}
            </p>
          </div>

          {duplicateBook && (
            <div className="w-full max-w-md p-4 rounded-xl bg-[var(--bg)] border border-[var(--line)] flex items-center gap-4 text-left">
              <div className="w-14 h-20 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center font-bold text-2xl shrink-0 font-serif">
                {duplicateBook.title.charAt(0)}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-[var(--brand)] font-semibold">
                  {duplicateBook.category}
                </span>
                <h3 className="text-base font-bold text-[var(--ink)] truncate font-serif">
                  {duplicateBook.title}
                </h3>
                <span className="text-xs text-[var(--muted)]">
                  {duplicateBook.author} · {formatFileSize(duplicateBook.size_bytes || 0)}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {duplicateBook && (
              <Button
                variant="primary"
                size="md"
                onClick={() => onViewBook(duplicateBook)}
              >
                {t.upload?.viewExisting || 'View Existing Catalog Entry'}
              </Button>
            )}
            <Button variant="ghost" size="md" onClick={handleReset}>
              {lang === 'bn' ? 'অন্য বই নির্বাচন করুন' : 'Select Another File'}
            </Button>
          </div>
        </div>
      )}

      {/* Step 5: Error Screen with Retry */}
      {step === 'error' && (
        <div className="p-6 rounded-2xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800/50 flex flex-col gap-4 text-center">
          <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-300 flex items-center justify-center mx-auto text-xl font-bold">
            !
          </div>
          <div>
            <h3 className="text-base font-bold text-red-900 dark:text-red-100 font-serif">
              {uploadError || (lang === 'bn' ? 'বই আপলোড করতে সমস্যা হয়েছে' : 'Upload Failed')}
            </h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 max-w-md mx-auto">
              {lang === 'bn'
                ? 'অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।'
                : 'Please check your connection and try again.'}
            </p>
          </div>
          <div className="flex justify-center gap-3 pt-2">
            {pendingSessionToken && (
              <Button variant="primary" size="sm" onClick={handleRetryComplete}>
                {t.upload?.retry || 'Retry Upload'}
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setStep('form')}>
              {lang === 'bn' ? 'ফর্মে ফিরে যান' : 'Back to Form'}
            </Button>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
