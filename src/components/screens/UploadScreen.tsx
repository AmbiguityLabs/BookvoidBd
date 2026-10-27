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
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { Checkbox } from '../ui/Checkbox';
import { bn, formatFileSize, formatNumber } from '../../i18n/bn';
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
  const { bengaliDigits } = useTheme();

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

  // 100% Real Progress tracking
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
      alert(bn.upload.invalidPdf || 'শুধুমাত্র পিডিএফ (.pdf) ফাইল নির্বাচন করুন।');
      return;
    }

    if (selected.size > 1024 * 1024 * 1024) {
      alert(bn.upload.sizeExceeded(1024));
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
    if (!title.trim()) errors.title = 'বইয়ের নাম লিখুন';
    if (!author.trim()) errors.author = 'লেখকের নাম লিখুন';
    if (!category.trim()) errors.category = 'ক্যাটাগরি নির্বাচন করুন';
    if (!file) errors.file = 'অনুগ্রহ করে একটি পিডিএফ ফাইল নির্বাচন করুন';
    if (!rightsConfirmed) errors.rights = 'আইনি অধিকার নিশ্চিত করার টিক চিহ্ন আবশ্যক';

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
    const uploadStartTime = performance.now();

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
          initErr?.message?.includes('বিদ্যমান')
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

      const totalElapsed = Math.round(performance.now() - uploadStartTime);
      console.log(`[Upload Timing] Total Upload Flow Time: ${totalElapsed}ms`);

      setUploadPercent(100);
      setStep('completed');
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('বাতিল')) {
        setStep('form');
        return;
      }
      if (
        err?.status === 409 ||
        err?.message?.includes('আগে থেকেই আছে') ||
        err?.message?.includes('বিদ্যমান')
      ) {
        setStep('duplicate');
        return;
      }
      setUploadError(err.message || 'বই আপলোড করতে সমস্যা হয়েছে।');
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
      setUploadError(err.message || 'পুনরায় সংরক্ষণ ব্যর্থ হয়েছে।');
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
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-neutral-950 dark:text-neutral-50 tracking-tight">
          বই আপলোড
        </h1>
        <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          লাইব্রেরিতে নতুন পিডিএফ বই যুক্ত করতে নিচের তথ্যগুলো পূরণ করুন।
        </p>
      </div>

      {/* Step 1: Upload Form */}
      {step === 'form' && (
        <form onSubmit={handleStartUpload} className="flex flex-col gap-5">
          {/* File Picker Card */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
              file
                ? 'border-[var(--brand)] bg-[var(--brand)]/5 dark:bg-[var(--brand)]/10'
                : 'border-neutral-300 dark:border-neutral-700 hover:border-[var(--brand)] bg-neutral-50 dark:bg-neutral-900/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={handleFileSelect}
            />

            <div className="w-12 h-12 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center mb-3">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
            </div>

            {file ? (
              <div className="flex flex-col items-center">
                <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 max-w-sm truncate">
                  {file.name}
                </span>
                <span className="text-xs text-neutral-500 mt-1 tabular-nums">
                  {formatFileSize(file.size, bengaliDigits)}
                </span>
                {isHashing ? (
                  <div className="flex flex-col items-center mt-2.5 w-full max-w-xs gap-1.5">
                    <div className="flex items-center gap-2">
                      <div className="w-3.5 h-3.5 border-2 border-[var(--brand)]/30 border-t-[var(--brand)] rounded-full animate-spin" />
                      <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                        Processing...
                      </span>
                      <span className="text-xs font-semibold text-[var(--brand)] tabular-nums">
                        {hashProgress}%
                      </span>
                    </div>
                    <div className="w-full bg-neutral-200 dark:bg-neutral-800 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-[var(--brand)] h-full transition-all duration-150 rounded-full"
                        style={{ width: `${hashProgress}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <span className="text-xs text-[var(--brand)] font-medium mt-2 hover:underline">
                    অন্য ফাইল নির্বাচন করতে ক্লিক করুন
                  </span>
                )}
              </div>
            ) : (
              <div>
                <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                  পিডিএফ ফাইল নির্বাচন করতে এখানে ক্লিক করুন
                </p>
                <p className="text-xs text-neutral-500 mt-1">
                  সর্বোচ্চ ১ জিবি (.pdf ফাইল)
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
              label="বইয়ের নাম *"
              placeholder="যেমন: গীতাঞ্জলি"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              error={formErrors.title}
              required
            />
            <Input
              label="লেখক *"
              placeholder="যেমন: রবীন্দ্রনাথ ঠাকুর"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              error={formErrors.author}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="ক্যাটাগরি *"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={
                categories.length > 0
                  ? categories.map((c) => ({ value: c.name, label: c.name }))
                  : [
                      { value: 'সাহিত্য', label: 'সাহিত্য' },
                      { value: 'উপন্যাস', label: 'উপন্যাস' },
                      { value: 'কবিতা', label: 'কবিতা' },
                      { value: 'ধর্ম', label: 'ধর্ম' },
                      { value: 'ইতিহাস', label: 'ইতিহাস' },
                    ]
              }
              error={formErrors.category}
              required
            />
          </div>

          <Textarea
            label="সংক্ষিপ্ত বিবরণ"
            placeholder="বইটির বিষয়বস্তু বা ভূমিকা..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />

          {/* Admin Auto-Approve Checkbox if staff */}
          {isAdminOrMod && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
              <Checkbox
                label="প্রশাসক হিসেবে আপলোডের সাথে সাথে অনুমোদন করুন"
                checked={autoApproveAsAdmin}
                onChange={(e) => setAutoApproveAsAdmin(e.target.checked)}
              />
            </div>
          )}

          {/* Rights Checkbox */}
          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Checkbox
              label={
                <span className="text-xs sm:text-sm text-neutral-900 dark:text-neutral-100 font-medium">
                  আমি নিশ্চিত করছি যে এই বইটি উন্মুক্ত বা প্রচারযোগ্য এবং কোনো কপিরাইট লঙ্ঘন করে না।
                </span>
              }
              checked={rightsConfirmed}
              onChange={(e) => setRightsConfirmed(e.target.checked)}
              error={formErrors.rights}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="ghost" size="md" onClick={handleReset}>
              রিসেট
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={!user || isHashing}>
              {!user
                ? 'প্রথমে লগইন করুন'
                : isHashing
                ? 'Processing...'
                : 'আপলোড করুন'}
            </Button>
          </div>
        </form>
      )}

      {/* Step 2: Modern Sleek Processing UI */}
      {step === 'uploading' && (
        <div className="p-8 sm:p-12 rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 flex flex-col gap-8 text-center shadow-lg shadow-neutral-100/50 dark:shadow-none transition-all duration-300">
          <div className="flex flex-col items-center gap-3">
            {/* Elegant pulse & spin indicator */}
            <div className="relative flex items-center justify-center w-16 h-16">
              <div className="absolute inset-0 rounded-full border-4 border-[var(--brand)]/20 animate-ping opacity-30" />
              <div className="w-16 h-16 rounded-full border-3 border-[var(--brand)]/20 border-t-[var(--brand)] border-r-[var(--brand)] animate-spin" />
              <div className="absolute w-7 h-7 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center">
                <svg className="w-4 h-4 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                </svg>
              </div>
            </div>

            <div className="flex flex-col items-center mt-1">
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
                Processing...
              </h3>
              {file && (
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm truncate font-medium">
                  {file.name}
                </p>
              )}
            </div>
          </div>

          {/* Real Percentage Progress Bar with sleek new UI */}
          <div className="flex flex-col gap-2.5 max-w-md mx-auto w-full">
            <div className="w-full bg-neutral-100 dark:bg-neutral-800 rounded-full h-3.5 p-0.5 overflow-hidden border border-neutral-200/60 dark:border-neutral-700/60">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[var(--brand)] to-teal-500 transition-all duration-200 ease-out shadow-xs"
                style={{ width: `${Math.max(2, uploadPercent)}%` }}
              />
            </div>

            <div className="flex justify-between items-center text-xs text-neutral-600 dark:text-neutral-400 tabular-nums px-1">
              <span className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">
                {uploadPercent}%
              </span>
              {totalBytes > 0 && uploadedBytes > 0 && (
                <span className="font-medium text-neutral-500 dark:text-neutral-400">
                  {formatFileSize(uploadedBytes, false)} / {formatFileSize(totalBytes, false)}
                </span>
              )}
            </div>
          </div>

          <div className="pt-1">
            <Button variant="ghost" size="sm" onClick={handleCancelUpload}>
              বাতিল করুন
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Success Screen */}
      {step === 'completed' && completedResult && (
        <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-emerald-500/30 flex flex-col items-center text-center gap-5 shadow-xs">
          <div className="w-14 h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center text-2xl shadow-sm">
            ✓
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
              বইটি জমা হয়েছে। অনুমোদনের পর সাইটে দেখা যাবে।
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-md mt-1.5">
              <strong>"{completedResult.meta?.title || completedResult.name}"</strong> সফলভাবে সংরক্ষণ করা হয়েছে।
            </p>
          </div>

          <div className="w-full max-w-md p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 flex items-center gap-4 text-left">
            <div className="w-14 h-20 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center font-bold text-2xl shrink-0">
              {(completedResult.meta?.title || completedResult.name).charAt(0)}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs text-[var(--brand)] font-semibold">
                {completedResult.meta?.category || 'সাধারণ'}
              </span>
              <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate">
                {completedResult.meta?.title || completedResult.name}
              </h3>
              <span className="text-xs text-neutral-500">
                {completedResult.meta?.author || 'অজ্ঞাত'} · {formatFileSize(completedResult.size, bengaliDigits)}
              </span>
              <span className="text-[11px] mt-1 font-semibold text-emerald-600 dark:text-emerald-400">
                {isAutoApproved || completedResult.status === 'approved'
                  ? '✓ লাইব্রেরিতে উন্মুক্ত'
                  : '⏳ পর্যালোচনার জন্য অপেক্ষমাণ'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => onUploadSuccess(completedResult.book_id)}
            >
              লাইব্রেরিতে যান
            </Button>
            <Button variant="ghost" size="md" onClick={handleReset}>
              আরেকটি বই আপলোড করুন
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Duplicate Book Found */}
      {step === 'duplicate' && (
        <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700/60 flex flex-col items-center text-center gap-5 shadow-xs">
          <div className="w-14 h-14 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center text-2xl">
            📖
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
              এই বইটি আগে থেকেই লাইব্রেরিতে বিদ্যমান
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-md mt-1">
              একই পিডিএফ ফাইল ইতোমধ্যে সংরক্ষিত রয়েছে। নতুন করে আপলোড করার প্রয়োজন নেই।
            </p>
          </div>

          {duplicateBook && (
            <div className="w-full max-w-md p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 flex items-center gap-4 text-left">
              <div className="w-14 h-20 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center font-bold text-2xl shrink-0">
                {duplicateBook.title.charAt(0)}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-[var(--brand)] font-semibold">
                  {duplicateBook.category}
                </span>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {duplicateBook.title}
                </h3>
                <span className="text-xs text-neutral-500">
                  লেখক: {duplicateBook.author} · {formatFileSize(duplicateBook.size_bytes, bengaliDigits)}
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
                বইটির পাতা দেখুন
              </Button>
            )}
            <Button variant="ghost" size="md" onClick={handleReset}>
              অন্য বই নির্বাচন করুন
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
            <h3 className="text-base font-bold text-red-900 dark:text-red-100">
              {uploadError || 'বই আপলোড করতে সমস্যা হয়েছে'}
            </h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 max-w-md mx-auto">
              অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।
            </p>
          </div>
          <div className="flex justify-center gap-3 pt-2">
            {pendingSessionToken && (
              <Button variant="primary" size="sm" onClick={handleRetryComplete}>
                পুনরায় চেষ্টা করুন
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setStep('form')}>
              ফর্মে ফিরে যান
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
