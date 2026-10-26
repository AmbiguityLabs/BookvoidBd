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
  onOpenReader?: (book: Book) => void;
}

type UploadStep = 'form' | 'uploading' | 'completed' | 'duplicate' | 'error';

export const UploadScreen: React.FC<UploadScreenProps> = ({
  onUploadSuccess,
  onViewBook,
  onOpenReader,
}) => {
  const { user, token, isAdminOrMod, openAuthModal } = useAuth();
  const { bengaliDigits } = useTheme();

  const [step, setStep] = useState<UploadStep>('form');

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

  // Upload Progress
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [uploadSpeed, setUploadSpeed] = useState<number>(0);
  const [uploadStageText, setUploadStageText] = useState<string>('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<UploadCompleteResponse | null>(null);
  const [isAutoApproved, setIsAutoApproved] = useState(false);

  // Duplicate Book State (Error 0 handling)
  const [duplicateBook, setDuplicateBook] = useState<Book | null>(null);

  // Resume token for retry
  const [pendingSessionToken, setPendingSessionToken] = useState<string | null>(null);
  const [pendingEtags, setPendingEtags] = useState<string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    getCategories().then((cats) => {
      setCategories(cats);
      if (cats.length > 0 && !category) {
        setCategory(cats[0].name);
      }
    }).catch(console.warn);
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
        computeSHA256(selected, (p) => setHashProgress(p)),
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
    setUploadPercent(5);
    setUploadSpeed(0);
    setUploadStageText('আপলোড সেশন শুরু হচ্ছে...');
    setUploadError(null);
    setDuplicateBook(null);

    abortControllerRef.current = new AbortController();

    const selectedCatObj = categories.find((c) => c.name === category);
    const catId = selectedCatObj?.id;

    try {
      // Step 1: Compute SHA256 if needed
      let currentSha256 = sha256;
      let currentHead = headBase64;
      if (!currentSha256) {
        setUploadStageText('ফাইলের সিকিউরিটি হ্যাশ তৈরি হচ্ছে...');
        currentSha256 = await computeSHA256(file!, (p) => setHashProgress(p));
        currentHead = await getFileHeadBase64(file!);
        setSha256(currentSha256);
        setHeadBase64(currentHead);
      }

      // Step 2: Initialize upload session with Cloudflare Worker
      setUploadPercent(15);
      setUploadStageText('ক্লাউড স্টোরেজ প্ল্যান গ্রহণ করা হচ্ছে...');
      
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
        // Handle Error 0: Duplicate book (409 Conflict)
        if (
          initErr?.status === 409 ||
          initErr?.message?.includes('আগে থেকেই আছে') ||
          initErr?.message?.includes('বিদ্যমান')
        ) {
          console.info('Book already exists in database with this SHA-256:', currentSha256);
          // Look up existing book from Supabase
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

      // Step 3: Stream file chunks to Hugging Face via /api/proxy-upload
      let etags: string[] = [];
      if (initResp.plan.mode !== 'exists') {
        setUploadPercent(25);
        setUploadStageText('হাগিং ফেস (Hugging Face) ক্লাউডে ফাইল আপলোড হচ্ছে...');
        etags = await uploadToHuggingFace(
          file!,
          initResp.plan,
          (percent, speed) => {
            const mappedPercent = Math.round(25 + (percent * 0.60));
            setUploadPercent(mappedPercent);
            setUploadSpeed(speed);
          },
          abortControllerRef.current.signal
        );
      } else {
        setUploadPercent(85);
      }

      setPendingEtags(etags);

      // Step 4: Finalize upload with Worker (with auto-retry on transient 502)
      setUploadPercent(88);
      setUploadStageText('ফাইল যাচাই ও Supabase ডেটাবেসে সংরক্ষণ করা হচ্ছে...');

      let completeResp: UploadCompleteResponse;
      try {
        completeResp = await completeUpload(initResp.token, etags, token);
      } catch (completeErr: any) {
        // Auto-retry once on 502 storage latency
        if (
          completeErr?.status === 502 ||
          completeErr?.message?.includes('স্টোরেজে সমস্যা')
        ) {
          console.warn('First completeUpload attempt hit 502, retrying in 2 seconds...');
          setUploadStageText('স্টোরেজ সিঙ্ক অপেক্ষা ও পুনরায় যাচাই চলছে...');
          await new Promise((r) => setTimeout(r, 2000));
          completeResp = await completeUpload(initResp.token, etags, token);
        } else {
          throw completeErr;
        }
      }

      setCompletedResult(completeResp);

      // Step 5: If admin / moderator, auto-approve the book immediately
      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        setUploadStageText('প্রশাসক হিসেবে তাৎক্ষণিক অনুমোদন সম্পন্ন হচ্ছে...');
        try {
          await adminApproveBook(completeResp.book_id, token);
          setIsAutoApproved(true);
        } catch (approveErr) {
          console.warn('Auto-approval error:', approveErr);
        }
      }

      setUploadPercent(100);
      setStep('completed');
    } catch (err: any) {
      console.error('Upload failed:', err);
      // Check if duplicate on complete
      if (
        err?.status === 409 ||
        err?.message?.includes('আগে থেকেই আছে') ||
        err?.message?.includes('বিদ্যমান')
      ) {
        setStep('duplicate');
        return;
      }
      setUploadError(err.message || 'বই আপলোড প্রক্রিয়া ব্যর্থ হয়েছে।');
      setStep('error');
    }
  };

  const handleRetryComplete = async () => {
    if (!pendingSessionToken || !token) return;
    setUploadError(null);
    setStep('uploading');
    setUploadStageText('ফাইল যাচাই ও সুপাবেস সংরক্ষণে পুনরায় চেষ্টা চলছে...');
    try {
      const completeResp = await completeUpload(pendingSessionToken, pendingEtags, token);
      setCompletedResult(completeResp);

      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        try {
          await adminApproveBook(completeResp.book_id, token);
          setIsAutoApproved(true);
        } catch {}
      }

      setStep('completed');
    } catch (err: any) {
      setUploadError(err.message || 'সংরক্ষণ ব্যর্থ হয়েছে।');
      setStep('error');
    }
  };

  const handleApproveExistingDuplicate = async () => {
    if (!duplicateBook || !token) return;
    try {
      await adminApproveBook(duplicateBook.id, token);
      setDuplicateBook({ ...duplicateBook, status: 'approved' });
      alert('বইটি সফলভাবে অনুমোদন করা হয়েছে!');
    } catch (err: any) {
      alert(err.message || 'অনুমোদন করা যায়নি।');
    }
  };

  const handleReset = () => {
    setFile(null);
    setSha256('');
    setHeadBase64('');
    setTitle('');
    setAuthor('');
    setDescription('');
    setStep('form');
    setCompletedResult(null);
    setDuplicateBook(null);
    setIsAutoApproved(false);
    setPendingSessionToken(null);
    setPendingEtags([]);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-12 flex flex-col gap-6">
      {/* Page Title */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
          {bn.upload.title || 'বই আপলোড ও প্রকাশ'}
        </h1>
        <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          লাইব্রেরিতে নতুন বাংলা পিডিএফ বই যুক্ত করুন। ফাইলটি হাগিং ফেস (Git LFS) ক্লাউডে এবং মেটাডাটা Supabase-এ সংরক্ষিত হয়।
        </p>
      </div>

      {/* Login Prompt if not signed in */}
      {!user && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🔒</span>
            <div>
              <span className="font-semibold text-amber-900 dark:text-amber-200 block">
                আপলোড করতে লগইন আবশ্যক
              </span>
              <span className="text-amber-700 dark:text-amber-300">
                বই আপলোড করার জন্য আপনার আসল Supabase একাউন্টে প্রবেশ করুন।
              </span>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => openAuthModal('signin')}
            className="shrink-0"
          >
            লগইন / নিবন্ধন
          </Button>
        </div>
      )}

      {/* Main Upload Form */}
      {step === 'form' && (
        <form
          onSubmit={handleStartUpload}
          className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col gap-5 shadow-xs"
        >
          {/* Admin Indicator */}
          {isAdminOrMod && (
            <div className="p-3 rounded-xl bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 border border-[var(--brand-200)] dark:border-[var(--brand-800)]/40 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--brand-900)] dark:text-[var(--brand-200)] flex items-center gap-1.5">
                👑 আপনি অ্যাডমিন হিসেবে আছেন — আপলোডের সাথে সাথে বই অনুমোদিত হবে
              </span>
              <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApproveAsAdmin}
                  onChange={(e) => setAutoApproveAsAdmin(e.target.checked)}
                  className="w-4 h-4 rounded text-[var(--brand-600)] focus:ring-[var(--brand-600)]"
                />
                স্বয়ংক্রিয় অনুমোদন
              </label>
            </div>
          )}

          {/* PDF File Picker */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              পিডিএফ ফাইল নির্বাচন করুন *
            </label>
            <label className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-[var(--brand-600)] rounded-xl p-6 text-center cursor-pointer flex flex-col items-center justify-center transition-colors bg-neutral-50/50 dark:bg-neutral-950/30">
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleFileSelect}
                className="sr-only"
              />
              <div className="w-12 h-12 rounded-full bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 text-[var(--brand-600)] dark:text-[var(--brand-200)] flex items-center justify-center mb-2">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              {file ? (
                <div className="flex flex-col items-center">
                  <span className="text-sm font-bold text-[var(--brand-700)] dark:text-[var(--brand-300)]">
                    {file.name}
                  </span>
                  <span className="text-xs text-neutral-500 mt-0.5">
                    আকার: {formatFileSize(file.size, bengaliDigits)}
                  </span>
                </div>
              ) : (
                <>
                  <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                    ডিভাইস থেকে আসল পিডিএফ ফাইল বেছে নিন
                  </span>
                  <span className="text-xs text-neutral-500 mt-1">
                    সর্বোচ্চ সাইজ: ১০২৪ মেগাবাইট (MB)
                  </span>
                </>
              )}
            </label>

            {isHashing && (
              <div className="flex items-center gap-3 p-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs">
                <div className="w-4 h-4 rounded-full border-2 border-[var(--brand-600)] border-t-transparent animate-spin" />
                <span>SHA-256 হ্যাশ তৈরি হচ্ছে ({formatNumber(hashProgress, bengaliDigits)}%)...</span>
              </div>
            )}
            {formErrors.file && (
              <p className="text-xs text-red-600">{formErrors.file}</p>
            )}
          </div>

          {/* Book Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={bn.upload.bookTitle || 'বইয়ের নাম *'}
              placeholder="যেমন: গীতাঞ্জলি"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              error={formErrors.title}
              required
            />

            <Input
              label={bn.upload.author || 'লেখক *'}
              placeholder="যেমন: রবীন্দ্রনাথ ঠাকুর"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              error={formErrors.author}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={bn.upload.category || 'ক্যাটাগরি *'}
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
            label={bn.upload.description || 'সংক্ষিপ্ত বিবরণ'}
            placeholder="বইটির বিষয়বস্তু বা সংক্ষিপ্ত ভূমিকা..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />

          {/* Rights Checkbox */}
          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Checkbox
              label={
                <span className="text-xs sm:text-sm text-neutral-900 dark:text-neutral-100 font-medium">
                  {bn.upload.rightsConfirmation || 'আমি নিশ্চিত করছি যে এই বইটি মুক্ত বা উন্মুক্ত প্রচারযোগ্য এবং কোনো কপিরাইট লঙ্ঘন করে না।'}
                </span>
              }
              checked={rightsConfirmed}
              onChange={(e) => setRightsConfirmed(e.target.checked)}
              error={formErrors.rights}
            />
          </div>

          {/* Submit Button */}
          <div className="flex justify-end gap-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={handleReset}
            >
              রিসেট
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!user || isHashing}
            >
              {!user ? 'প্রথমে লগইন করুন' : '✓ ক্লাউডে আপলোড করুন'}
            </Button>
          </div>
        </form>
      )}

      {/* Step 2: Uploading Animation */}
      {step === 'uploading' && (
        <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col gap-4 text-center shadow-xs">
          <div className="w-12 h-12 rounded-full border-4 border-[var(--brand-600)]/20 border-t-[var(--brand-600)] animate-spin mx-auto" />
          <h3 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
            {uploadStageText}
          </h3>

          <div className="w-full bg-neutral-200 dark:bg-neutral-800 rounded-full h-3 overflow-hidden max-w-md mx-auto">
            <div
              className="bg-[var(--brand-600)] h-full transition-all duration-300"
              style={{ width: `${uploadPercent}%` }}
            />
          </div>

          <div className="flex justify-between text-xs text-neutral-600 dark:text-neutral-400 tabular-nums max-w-md mx-auto w-full">
            <span>অগ্রগতি: {formatNumber(uploadPercent, bengaliDigits)}%</span>
            {uploadSpeed > 0 && (
              <span>গতি: {formatNumber(uploadSpeed.toFixed(1), bengaliDigits)} MB/s</span>
            )}
          </div>
        </div>
      )}

      {/* Step 3: Success Screen */}
      {step === 'completed' && completedResult && (
        <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-[var(--brand-300)] dark:border-[var(--brand-800)]/60 flex flex-col items-center text-center gap-5 shadow-sm">
          <div className="w-16 h-16 rounded-full bg-[var(--ok)] text-white flex items-center justify-center text-3xl shadow-sm">
            ✓
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
              বইটি সফলভাবে আপলোড সম্পন্ন হয়েছে!
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-md mt-1">
              <strong>"{completedResult.meta?.title || completedResult.name}"</strong> বইটি হাগিং ফেস স্টোরেজে সংরক্ষিত হয়েছে।
            </p>
          </div>

          <div className="w-full max-w-md p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 flex items-center gap-4 text-left">
            <div className="w-14 h-20 rounded-lg bg-gradient-to-br from-teal-900 to-slate-900 text-white flex items-center justify-center font-bold text-2xl shrink-0">
              {(completedResult.meta?.title || completedResult.name).charAt(0)}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs text-[var(--brand-600)] font-semibold">
                {completedResult.meta?.category || 'সাধারণ'}
              </span>
              <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate">
                {completedResult.meta?.title || completedResult.name}
              </h3>
              <span className="text-xs text-neutral-500">
                {completedResult.meta?.author || 'অজ্ঞাত'} · {formatFileSize(completedResult.size, bengaliDigits)}
              </span>
              <span className="text-[11px] mt-1 font-semibold text-[var(--ok)] flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[var(--ok)]" />
                {isAutoApproved || completedResult.status === 'approved'
                  ? 'সরাসরি অনুমোদিত ও লাইব্রেরিতে উন্মুক্ত'
                  : 'পর্যালোচনার জন্য অপেক্ষমাণ (Pending Approval)'}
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
            <Button
              variant="ghost"
              size="md"
              onClick={handleReset}
            >
              আরেকটি বই আপলোড করুন
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Duplicate Book Found (Error 0 Resolution) */}
      {step === 'duplicate' && (
        <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700/60 flex flex-col items-center text-center gap-5 shadow-sm">
          <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center text-3xl shadow-xs">
            📖
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
              এই বইটি আগে থেকেই লাইব্রেরিতে বিদ্যমান
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-md mt-1">
              আপনার নির্বাচিত পিডিএফ ফাইলের ডিজিটাল স্বাক্ষর (SHA-256) লাইব্রেরির বিদ্যমান রেকর্ডের সাথে মিলে গেছে। নতুন করে আপলোডের প্রয়োজন নেই।
            </p>
          </div>

          {duplicateBook && (
            <div className="w-full max-w-md p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 flex items-center gap-4 text-left">
              <div className="w-14 h-20 rounded-lg bg-gradient-to-br from-teal-900 to-slate-900 text-white flex items-center justify-center font-bold text-2xl shrink-0">
                {duplicateBook.title.charAt(0)}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-[var(--brand-600)] font-semibold">
                  {duplicateBook.category}
                </span>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {duplicateBook.title}
                </h3>
                <span className="text-xs text-neutral-500">
                  লেখক: {duplicateBook.author} · {formatFileSize(duplicateBook.size_bytes, bengaliDigits)}
                </span>
                <span className="text-[11px] mt-1 font-semibold flex items-center gap-1">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      duplicateBook.status === 'approved' ? 'bg-[var(--ok)]' : 'bg-amber-500'
                    }`}
                  />
                  {duplicateBook.status === 'approved'
                    ? 'অনুমোদিত (পড়ার জন্য প্রস্তুত)'
                    : 'পর্যালোচনার জন্য অপেক্ষমাণ (Pending)'}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {duplicateBook && duplicateBook.status === 'approved' && onOpenReader && (
              <Button
                variant="primary"
                size="md"
                onClick={() => onOpenReader(duplicateBook)}
              >
                সরাসরি বইটি পড়ুন
              </Button>
            )}

            {duplicateBook && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => onViewBook(duplicateBook)}
              >
                বইয়ের বিবরণ দেখুন
              </Button>
            )}

            {duplicateBook && duplicateBook.status === 'pending' && isAdminOrMod && (
              <Button
                variant="primary"
                size="md"
                onClick={handleApproveExistingDuplicate}
              >
                👑 এখনই অনুমোদন করুন
              </Button>
            )}

            <Button
              variant="ghost"
              size="md"
              onClick={handleReset}
            >
              অন্য বই আপলোড করুন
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
              {uploadError?.includes('স্টোরেজে সমস্যা')
                ? 'হাগিং ফেস ক্লাউড স্টোরেজে সংযোগে সাময়িক বিলম্ব দেখা দিয়েছে। নিচের "পুনরায় চেষ্টা করুন" বাটনে চাপুন।'
                : 'অনুগ্রহ করে পিডিএফ ফাইলের বৈধতা এবং ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।'}
            </p>
          </div>
          <div className="flex justify-center gap-3 pt-2">
            {pendingSessionToken && (
              <Button variant="primary" size="sm" onClick={handleRetryComplete}>
                পুনরায় চেষ্টা করুন (Retry)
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
