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
  getAppConfig,
  getMyQuota,
  recordQuotaUsage,
  type WorkerAppConfig,
  type UserQuota,
} from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { getCategories, supabase } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { Checkbox } from '../ui/Checkbox';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { BookCoverVisual } from '../ui/BookCard';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import type { ImageEditorResult } from '../../utils/image';
import { Image as ImageIcon, Crop, Trash2, Edit3 } from 'lucide-react';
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
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);

  // Cover Photo states
  const [coverResult, setCoverResult] = useState<ImageEditorResult | null>(null);
  const [isCoverEditorOpen, setIsCoverEditorOpen] = useState<boolean>(false);
  const [coverFileForEditor, setCoverFileForEditor] = useState<File | null>(null);

  // Worker /app/config & /me/quota state
  const [appConfig, setAppConfig] = useState<WorkerAppConfig | null>(null);
  const [quota, setQuota] = useState<UserQuota | null>(null);

  const maxUploadMb = appConfig?.max_upload_mb ?? 250;
  const maxUploadBytes = maxUploadMb * 1024 * 1024;
  const isBanned = Boolean(quota?.banned);
  const isPendingFull = Boolean(
    quota && !quota.unlimited && quota.pending.limit !== null && quota.pending.count >= quota.pending.limit
  );
  const isDailyUploadFull = Boolean(
    quota && !quota.unlimited && quota.uploads.limit !== null && quota.uploads.used >= quota.uploads.limit
  );

  const uploadBlockedReason = isBanned
    ? lang === 'bn' ? 'আপনার অ্যাকাউন্ট সীমিত করা হয়েছে, আপলোড করা যাবে না।' : 'Your account is restricted from uploading.'
    : isPendingFull && quota?.pending.limit !== null
    ? lang === 'bn'
      ? `অনুমোদনের অপেক্ষায় ${formatNumber(quota!.pending.count)}/${formatNumber(quota!.pending.limit!)}টি বই রয়েছে। অনুমোদন হলে আবার আপলোড করতে পারবেন।`
      : `You have ${quota!.pending.count}/${quota!.pending.limit} pending books awaiting review.`
    : isDailyUploadFull && quota?.uploads.limit !== null
    ? lang === 'bn'
      ? `আজকের আপলোড সীমা শেষ (${formatNumber(quota!.uploads.used)}/${formatNumber(quota!.uploads.limit!)})। আগামীকাল আবার চেষ্টা করুন।`
      : `Daily upload limit reached (${quota!.uploads.used}/${quota!.uploads.limit}).`
    : null;

  const handleCoverSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (!selected.type.startsWith('image/')) {
      setFormErrors((prev) => ({
        ...prev,
        cover: lang === 'bn' ? 'অনুগ্রহ করে একটি সঠিক ছবি ফাইল নির্বাচন করুন।' : 'Please select a valid image file.',
      }));
      return;
    }
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.cover;
      return next;
    });
    setCoverFileForEditor(selected);
    setIsCoverEditorOpen(true);
    e.target.value = '';
  };

  const handleRemoveCover = () => {
    setCoverResult(null);
    setCoverFileForEditor(null);
  };

  useEffect(() => {
    let active = true;
    getCategories()
      .then((cats) => {
        if (!active) return;
        setCategories(cats);
        if (cats.length > 0 && !category) {
          setCategory(cats[0].name);
        }
      })
      .catch(console.warn);

    getAppConfig()
      .then((cfg) => {
        if (active) setAppConfig(cfg);
      })
      .catch(() => {});

    if (user?.id && token) {
      getMyQuota(token, user.id)
        .then((q) => {
          if (active) setQuota(q);
        })
        .catch(() => {});
    } else {
      setQuota(null);
    }

    return () => {
      active = false;
    };
  }, [user?.id, token]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const isPdfExt = selected.name.toLowerCase().endsWith('.pdf');
    const isPdfMime = selected.type === 'application/pdf' || selected.type.includes('pdf');

    if (!isPdfExt && !isPdfMime) {
      setFormErrors((prev) => ({
        ...prev,
        file: t.upload?.invalidPdf || 'Please select a valid PDF file.',
      }));
      return;
    }

    if (selected.size > maxUploadBytes) {
      setFormErrors((prev) => ({
        ...prev,
        file:
          t.upload?.sizeExceeded?.(maxUploadMb) ||
          (lang === 'bn'
            ? `ফাইলের আকার সর্বোচ্চ ${formatNumber(maxUploadMb)} MB হতে পারবে।`
            : `File exceeds the ${maxUploadMb} MB maximum limit.`),
      }));
      return;
    }

    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.file;
      return next;
    });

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

  const persistCoverForBook = async (bookId: string): Promise<void> => {
    if (!coverResult || !user) return;
    try {
      const ext = coverResult.file.name.split('.').pop() || 'webp';
      const coverPath = `${user.id}/cover_${Date.now()}.${ext}`;
      const { error: storageErr } = await supabase.storage
        .from('avatars')
        .upload(coverPath, coverResult.file, {
          upsert: true,
          cacheControl: '31536000',
          contentType: coverResult.file.type,
        });

      if (!storageErr) {
        const { data: urlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(coverPath);
        if (urlData?.publicUrl) {
          await supabase
            .from('books')
            .update({ cover_url: urlData.publicUrl })
            .eq('id', bookId);
        }
      }
    } catch (covErr) {
      console.warn('Cover photo upload notice:', covErr);
    }
  };

  const handleStartUpload = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!token || !user) {
      openAuthModal('signin');
      return;
    }

    if (uploadBlockedReason) {
      setUploadError(uploadBlockedReason);
      return;
    }

    const errors: Record<string, string> = {};
    const cleanTitle = title.trim();
    const cleanAuthor = author.trim();

    if (!cleanTitle) {
      errors.title = lang === 'bn' ? 'বইয়ের নাম লিখুন' : 'Title is required';
    } else if (cleanTitle.length < 2) {
      errors.title = lang === 'bn' ? 'বইয়ের নাম অন্তত ২ অক্ষরের হতে হবে' : 'Title must be at least 2 characters';
    } else if (cleanTitle.length > 200) {
      errors.title = lang === 'bn' ? 'বইয়ের নাম সর্বোচ্চ ২০০ অক্ষরের হতে পারবে' : 'Title cannot exceed 200 characters';
    }

    if (!cleanAuthor) {
      errors.author = lang === 'bn' ? 'লেখকের নাম লিখুন' : 'Author name is required';
    } else if (cleanAuthor.length > 100) {
      errors.author = lang === 'bn' ? 'লেখকের নাম সর্বোচ্চ ১০০ অক্ষরের হতে পারবে' : 'Author name cannot exceed 100 characters';
    }

    if (description.trim().length > 1000) {
      errors.description = lang === 'bn' ? 'বিবরণ সর্বোচ্চ ১০০০ অক্ষরের হতে পারবে' : 'Description cannot exceed 1000 characters';
    }

    if (!category.trim()) errors.category = lang === 'bn' ? 'ক্যাটাগরি নির্বাচন করুন' : 'Category is required';
    if (!file) errors.file = lang === 'bn' ? 'অনুগ্রহ করে একটি পিডিএফ ফাইল নির্বাচন করুন' : 'Please select a PDF file';
    else if (file.size > maxUploadBytes) {
      errors.file =
        t.upload?.sizeExceeded?.(maxUploadMb) ||
        (lang === 'bn'
          ? `ফাইলের আকার সর্বোচ্চ ${formatNumber(maxUploadMb)} MB হতে পারবে।`
          : `File exceeds the ${maxUploadMb} MB maximum limit.`);
    }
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
      const cfg = appConfig || (await getAppConfig());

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

      // Request Turnstile ONLY when Worker config enables turnstile_upload
      let turnstileToken: string | undefined;
      if (cfg.turnstile_upload && cfg.turnstile_sitekey) {
        turnstileToken = await getTurnstileToken('upload', {
          sitekey: cfg.turnstile_sitekey,
          signal: abortControllerRef.current.signal,
        });
      }

      // Initialize upload session BEFORE uploading cover image so 409/415/429 leaves zero orphaned covers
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
            turnstile: turnstileToken,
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

      // Finalize registration cleanly (no blind automatic retry loops)
      setPhase('finalizing');
      const completeResp = await completeUpload(initResp.token, etags, token);
      setCompletedResult(completeResp);

      if (completeResp.book_id) {
        await persistCoverForBook(completeResp.book_id);
      }

      let approvedNow = false;
      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        try {
          await adminApproveBook(completeResp.book_id, token);
          approvedNow = true;
          setIsAutoApproved(true);
        } catch (approveErr) {
          console.warn('Auto-approval error:', approveErr);
        }
      }

      recordQuotaUsage(user.id, 'upload');
      setQuota((prev) =>
        prev
          ? {
              ...prev,
              uploads: { ...prev.uploads, used: prev.uploads.used + 1 },
              pending: {
                ...prev.pending,
                count: approvedNow ? prev.pending.count : prev.pending.count + 1,
              },
            }
          : prev
      );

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
    if (!pendingSessionToken || !token || !user) return;
    setUploadError(null);
    setStep('uploading');
    setPhase('finalizing');
    try {
      const completeResp = await completeUpload(pendingSessionToken, pendingEtags, token);
      setCompletedResult(completeResp);

      if (completeResp.book_id) {
        await persistCoverForBook(completeResp.book_id);
      }

      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        try {
          await adminApproveBook(completeResp.book_id, token);
          setIsAutoApproved(true);
        } catch (approveErr) {
          console.warn('Auto-approval error:', approveErr);
        }
      }

      recordQuotaUsage(user.id, 'upload');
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
      {/* Header & Real Backend Allowance Strip */}
      <div className="border-b border-[var(--line)] pb-4 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink)] tracking-tight font-display">
          {t.upload?.title || 'Upload Book'}
        </h1>

        {user && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
            <span>
              {lang === 'bn'
                ? `সর্বোচ্চ: ${formatNumber(maxUploadMb)} MB`
                : `Max: ${maxUploadMb} MB`}
            </span>
            {quota && !quota.unlimited && quota.uploads.limit !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {lang === 'bn'
                    ? `আজকের আপলোড: ${formatNumber(quota.uploads.used)}/${formatNumber(quota.uploads.limit)}`
                    : `Today: ${quota.uploads.used}/${quota.uploads.limit}`}
                </span>
              </>
            )}
            {quota && !quota.unlimited && quota.pending.limit !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className={isPendingFull ? 'text-[var(--danger)] font-medium' : ''}>
                  {lang === 'bn'
                    ? `অপেক্ষমাণ: ${formatNumber(quota.pending.count)}/${formatNumber(quota.pending.limit)}`
                    : `Pending: ${quota.pending.count}/${quota.pending.limit}`}
                </span>
              </>
            )}
            {quota?.unlimited && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--brand)] font-medium">
                  {lang === 'bn' ? 'সীমাহীন অধিকার' : 'Unlimited quota'}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Preflight Allowance Blocker Notice */}
      {user && uploadBlockedReason && step === 'form' && (
        <div
          role="alert"
          className="folio-slice-sm bg-[var(--danger-bg)] border border-[var(--danger)]/25 px-4 py-3 text-xs sm:text-sm text-[var(--danger)] font-medium"
        >
          {uploadBlockedReason}
        </div>
      )}

      {/* Guest Auth Gate: User must have an account to upload books */}
      {!user ? (
        <div className="p-8 sm:p-10 folio-slice folio-blend flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
              />
            </svg>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-[var(--ink)] font-display">
            {lang === 'bn' ? 'বই আপলোড করতে লগইন করুন' : 'Sign in to upload'}
          </h2>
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
            className={`group border-2 border-dashed folio-leaf p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-200 ${
              file
                ? 'border-[var(--brand)] bg-[var(--brand)]/5'
                : 'border-[var(--line)]/80 hover:border-[var(--brand)] folio-blend hover:bg-[var(--surface)]'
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
              <svg className="w-6 h-6 transition-transform duration-200 group-hover:-translate-y-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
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
                  <div className="flex flex-col items-center mt-4 w-full max-w-xs gap-2">
                    <div className="flex items-center gap-3">
                      <BookOpeningLoader size="sm" />
                      <span className="text-xs font-bold text-[var(--brand)] tabular-nums">
                        {formatNumber(hashProgress)}%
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
                <p className="text-xs text-[var(--muted)] mt-1 tabular-nums">
                  {lang === 'bn'
                    ? `শুধুমাত্র PDF ফাইল, সর্বোচ্চ ${formatNumber(maxUploadMb)} MB`
                    : `PDF files only, up to ${maxUploadMb} MB`}
                </p>
              </div>
            )}
          </div>
          {formErrors.file && (
            <p className="text-xs text-red-600 dark:text-red-400 -mt-3">{formErrors.file}</p>
          )}

          {/* Book Cover Photo Upload & Mini Editor Card */}
          <div className="folio-blend border border-[var(--line)]/70 folio-leaf p-4 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center font-bold">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-[var(--ink)] leading-tight">
                  {lang === 'bn' ? 'বইয়ের কভার ছবি' : 'Book Cover'}
                </h3>
              </div>

              {coverResult && (
                <button
                  type="button"
                  onClick={() => setIsCoverEditorOpen(true)}
                  className="px-3.5 py-1 bg-[var(--brand)]/10 text-[var(--brand)] hover:bg-[var(--brand)]/20 text-xs font-semibold rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'এডিট ও রিসাইজ' : 'Edit & Resize'}
                </button>
              )}
            </div>

            <input
              ref={coverInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={handleCoverSelect}
              className="hidden"
            />

            {coverResult ? (
              /* Cropped Cover Preview Card */
              <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 bg-[var(--bg)]/60 folio-leaf-sm border border-[var(--line)]/70">
                <div className="w-24 sm:w-28 aspect-[2/3] rounded-r-lg rounded-l-[3px] overflow-hidden border border-[var(--line)]/80 shadow-md bg-neutral-900 shrink-0 relative group">
                  <img
                    src={coverResult.previewUrl}
                    alt="Cropped Cover"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setIsCoverEditorOpen(true)}
                      className="p-2 bg-white/95 text-neutral-900 rounded-full shadow-xs text-xs font-semibold cursor-pointer"
                      title={lang === 'bn' ? 'ক্রপ করুন' : 'Crop'}
                    >
                      <Crop className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 flex flex-col justify-between py-1 text-center sm:text-left">
                  <div className="text-xs font-semibold text-[var(--brand)] tabular-nums">
                    {coverResult.width} × {coverResult.height} px · {coverResult.file.type.replace('image/', '').toUpperCase()} · {formatFileSize(coverResult.file.size)}
                  </div>

                  <div className="flex items-center gap-2 mt-3 justify-center sm:justify-start">
                    <button
                      type="button"
                      onClick={() => setIsCoverEditorOpen(true)}
                      className="px-3.5 py-1.5 bg-[var(--surface)] border border-[var(--line)]/80 hover:border-[var(--brand)] text-[var(--ink)] text-xs font-medium rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Crop className="w-3.5 h-3.5 text-[var(--brand)]" />
                      {lang === 'bn' ? 'পুনরায় ক্রপ' : 'Recrop'}
                    </button>
                    <button
                      type="button"
                      onClick={() => coverInputRef.current?.click()}
                      className="px-3.5 py-1.5 bg-[var(--surface)] border border-[var(--line)]/80 text-[var(--muted)] hover:text-[var(--ink)] text-xs font-medium rounded-full transition-colors cursor-pointer"
                    >
                      {lang === 'bn' ? 'অন্য ছবি' : 'Change'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveCover}
                      className="p-2 text-[var(--danger)] hover:bg-[var(--danger-bg)] rounded-full transition-colors cursor-pointer"
                      title={lang === 'bn' ? 'কভার মুছে ফেলুন' : 'Remove Cover'}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* No Cover Chosen yet Dropzone */
              <div
                onClick={() => coverInputRef.current?.click()}
                className="border border-dashed border-[var(--line)]/80 hover:border-[var(--brand)] folio-leaf-sm p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left bg-[var(--surface-subtle)]/40 hover:bg-[var(--surface-subtle)]/70 transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center shrink-0">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                      {lang === 'bn' ? 'কভার ছবি আপলোড' : 'Upload Cover'}
                    </p>
                    <p className="text-[11px] text-[var(--muted)]">
                      {lang === 'bn' ? '২:৩ অনুপাত (৬০০×৯০০)' : '2:3 ratio (600×900)'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    coverInputRef.current?.click();
                  }}
                  className="px-4 py-1.5 bg-[var(--surface)] border border-[var(--line)]/80 group-hover:border-[var(--brand)] text-[var(--brand)] text-xs font-bold rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  {lang === 'bn' ? 'ছবি নির্বাচন করুন' : 'Select Photo'}
                </button>
              </div>
            )}
            {formErrors.cover && (
              <p className="text-xs text-[var(--danger)] mt-2">{formErrors.cover}</p>
            )}
          </div>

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
            <div className="p-3.5 folio-slice-sm bg-amber-500/10">
              <Checkbox
                label={lang === 'bn' ? 'প্রশাসক হিসেবে তাৎক্ষণিক অনুমোদন করুন' : 'Auto-approve immediately as staff/curator'}
                checked={autoApproveAsAdmin}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAutoApproveAsAdmin(e.target.checked)}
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
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRightsConfirmed(e.target.checked)}
              error={formErrors.rights}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-3 border-t border-[var(--line)]">
            <Button type="button" variant="ghost" size="md" onClick={handleReset}>
              {lang === 'bn' ? 'রিসেট' : 'Reset'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={isHashing}
              disabled={!user || isHashing || Boolean(uploadBlockedReason)}
            >
              {!user
                ? (lang === 'bn' ? 'প্রথমে লগইন করুন' : 'Sign In to Upload')
                : (t.upload?.uploadBtn || 'Submit for Moderation')}
            </Button>
          </div>
        </form>
      )}

      {/* Step 2: 3-Phase Archival Upload Progress Track */}
      {step === 'uploading' && (
        <div className="p-6 sm:p-10 folio-leaf folio-blend border border-[var(--line)]/75 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="p-4 rounded-full folio-halo shrink-0 mx-auto sm:mx-0">
              <BookOpeningLoader size="md" />
            </div>

            <div className="flex-1 min-w-0 flex flex-col gap-2.5 text-center sm:text-left">
              {file && (
                <p className="text-base font-bold text-[var(--ink)] truncate font-display">
                  {title.trim() || file.name}
                </p>
              )}

              {/* 3 Real Backend Phase Indicators (Unboxed typography) */}
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-xs">
                <span className={phase === 'preparing' ? 'text-[var(--brand)] font-semibold' : 'text-[var(--ok)] font-medium'}>
                  {lang === 'bn' ? '০১. যাচাই ও অনুমতি' : '01. Verify'}
                </span>
                <span aria-hidden="true" className="text-[var(--line)]">/</span>
                <span
                  className={
                    phase === 'transferring'
                      ? 'text-[var(--brand)] font-semibold'
                      : phase === 'finalizing'
                      ? 'text-[var(--ok)] font-medium'
                      : 'text-[var(--text-muted)]'
                  }
                >
                  {lang === 'bn' ? '০২. ফাইল প্রেরণ' : '02. Transfer'}
                </span>
                <span aria-hidden="true" className="text-[var(--line)]">/</span>
                <span className={phase === 'finalizing' ? 'text-[var(--brand)] font-semibold' : 'text-[var(--text-muted)]'}>
                  {lang === 'bn' ? '০৩. চূড়ান্ত নিবন্ধন' : '03. Register'}
                </span>
              </div>
            </div>
          </div>

          {/* Real Percentage & Byte Transfer Bar */}
          <div className="flex flex-col gap-2">
            <div className="w-full bg-[var(--surface-subtle)] rounded-full h-1.5 overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-150 ease-out"
                style={{ width: `${Math.max(2, uploadPercent)}%` }}
              />
            </div>

            <div className="flex justify-between items-center text-xs text-[var(--muted)] tabular-nums">
              <span className="font-bold text-[var(--brand)]">
                {formatNumber(uploadPercent)}%
              </span>
              {totalBytes > 0 && (
                <span>
                  {formatFileSize(uploadedBytes)} / {formatFileSize(totalBytes)}
                </span>
              )}
              <button
                type="button"
                onClick={handleCancelUpload}
                className="text-[var(--muted)] hover:text-[var(--danger)] font-semibold underline-offset-2 hover:underline cursor-pointer"
              >
                {t.upload?.cancel || 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Success Screen */}
      {step === 'completed' && completedResult && (
        <div className="p-8 folio-slice-lg folio-blend flex flex-col items-center text-center gap-5">
          <div className="w-12 h-12 rounded-full bg-[var(--ok-bg)] text-[var(--ok)] flex items-center justify-center">
            <svg className="w-6 h-6 animate-check-draw" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M5 13l4 4L19 7" />
            </svg>
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-display">
              {t.upload?.successTitle || 'Book Submitted Successfully'}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)] max-w-md mt-1.5">
              {isAutoApproved
                ? (lang === 'bn' ? 'বইটি অনুমোদিত হয়ে ক্যাটালগে যুক্ত হয়েছে।' : 'Volume has been approved and published to the catalog.')
                : (t.upload?.successPendingDesc || 'Your book has been received and queued for review.')}
            </p>
          </div>

          <div className="w-full max-w-md p-4 folio-slice-sm bg-[var(--surface-subtle)]/75 flex items-center gap-4 text-left">
            <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden border border-[var(--line)]/80 book-spine-effect shrink-0">
              <BookCoverVisual
                book={{
                  title: completedResult.meta?.title || completedResult.name,
                  author: completedResult.meta?.author || 'Unknown',
                  category: completedResult.meta?.category || 'General',
                  cover_url: coverResult?.previewUrl || null,
                  language: 'bn',
                  pages: null,
                }}
                size="sm"
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs text-[var(--brand)] font-semibold">
                {completedResult.meta?.category || 'General'}
              </span>
              <h3 className="text-base font-bold text-[var(--ink)] truncate font-display">
                {completedResult.meta?.title || completedResult.name}
              </h3>
              <span className="text-xs text-[var(--muted)] tabular-nums">
                {completedResult.meta?.author || 'Unknown'} · {formatFileSize(completedResult.size)}
              </span>
              <span className="text-xs mt-1 font-semibold text-[var(--ok)]">
                {isAutoApproved || completedResult.status === 'approved'
                  ? (lang === 'bn' ? 'ক্যাটালগে উন্মুক্ত' : 'Live in Catalog')
                  : (lang === 'bn' ? 'পর্যালোচনার জন্য অপেক্ষমাণ' : 'Awaiting Editorial Review')}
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
        <div className="p-8 folio-slice-lg folio-blend flex flex-col items-center text-center gap-5">
          <div className="w-12 h-12 rounded-full bg-[var(--vote-bg)] text-[var(--vote)] flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-display">
            {t.upload?.duplicateError || (lang === 'bn' ? 'এই বইটি ইতোমধ্যে লাইব্রেরিতে আছে।' : 'Already in catalog.')}
          </h2>

          {duplicateBook && (
            <div className="w-full max-w-md p-4 folio-slice-sm bg-[var(--surface-subtle)]/75 flex items-center gap-4 text-left">
              <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden border border-[var(--line)]/80 book-spine-effect shrink-0">
                <BookCoverVisual book={duplicateBook} size="sm" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-[var(--brand)] font-semibold">
                  {duplicateBook.category}
                </span>
                <h3 className="text-base font-bold text-[var(--ink)] truncate font-display">
                  {duplicateBook.title}
                </h3>
                <span className="text-xs text-[var(--muted)] tabular-nums">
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
        <div className="p-7 folio-slice bg-[var(--danger-bg)] flex flex-col gap-4 text-center">
          <div className="w-10 h-10 rounded-full bg-[var(--danger)]/15 text-[var(--danger)] flex items-center justify-center mx-auto font-bold">
            !
          </div>
          <h3 className="text-base font-bold text-[var(--danger)] font-display">
            {uploadError || (lang === 'bn' ? 'আপলোড ব্যর্থ হয়েছে' : 'Upload Failed')}
          </h3>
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

      {/* Cover Photo Editor & Resizer Modal */}
      <ImageEditorModal
        isOpen={isCoverEditorOpen}
        mode="cover"
        initialImageFile={coverFileForEditor ?? coverResult?.file ?? null}
        onClose={() => setIsCoverEditorOpen(false)}
        onApply={(r) => {
          if (coverResult?.previewUrl) URL.revokeObjectURL(coverResult.previewUrl);
          setCoverResult(r);
          setIsCoverEditorOpen(false);
        }}
      />
    </div>
  );
};
