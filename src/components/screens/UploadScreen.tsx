/**
 * OpenShelf - Upload Screen
 * Direct-to-storage PDF upload with integrity verification
 * Mobile-first, multilingual support (English & Bengali), paper & forest ink styling
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { computeSHA256, getFileHeadBase64 } from '../../utils/crypto';
import { detectPdfPageCount, estimatePagesFromSize } from '../../utils/pdfPageCount';
import {
  initUpload,
  uploadToHuggingFace,
  completeUpload,
  uploadBookCover,
  adminApproveBook,
} from '../../api/worker';
import {
  getCategories,
  ensureUserCategory,
  isOtherCategoryPlaceholder,
  supabase,
  getBookById,
  getBookEditions,
  searchBooks,
  saveBookArchiveMeta,
  saveAuthorPhoto,
} from '../../api/supabase';
import { emitBooksChanged, subscribeCacheKey } from '../../api/cache';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { toUserFriendlyError } from '../../utils/errorMessage';
import {
  getFileFingerprint,
  listActiveUploadSessions,
  findUploadSession,
  saveUploadSession,
  recordUploadedPartEtag,
  removeUploadSession,
  getSessionPartStats,
  type SavedUploadSession,
} from '../../utils/uploadSession';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Checkbox } from '../ui/Checkbox';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { BookCoverVisual } from '../ui/BookCard';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import { BookUploadManuscript } from '../ui/BookUploadManuscript';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { quickCrop, type ImageEditorResult } from '../../utils/image';
import {
  Image as ImageIcon,
  Crop,
  Trash2,
  Edit3,
  RotateCcw,
  X,
  ClipboardPaste,
  Copy,
  Check,
  Upload,
  Plus,
  FileText,
  ChevronDown,
  ChevronUp,
  Lock,
  Layers,
  Calendar,
  User as UserIcon,
  Camera,
  Search,
} from 'lucide-react';
import type { Category, Book, UploadCompleteResponse } from '../../types';

interface UploadScreenProps {
  onUploadSuccess: (bookId: string) => void;
  onViewBook: (book: Book) => void;
  editionOfBookId?: string | null;
  prefillAuthor?: string | null;
  prefillTitle?: string | null;
}

type UploadStep = 'form' | 'uploading' | 'interrupted' | 'completed' | 'duplicate' | 'error';
type UploadPhase = 'preparing' | 'transferring' | 'finalizing';

export const UploadScreen: React.FC<UploadScreenProps> = ({
  onUploadSuccess,
  onViewBook,
  editionOfBookId,
  prefillAuthor,
  prefillTitle,
}) => {
  const { user, token, isLoading: authLoading, isAdminOrMod, openAuthModal } = useAuth();
  const { t, lang, formatFileSize, formatNumber } = useI18n();
  const { config } = useAppConfig();
  const maxUploadMb = config.max_upload_mb || 500;
  const maxUploadBytes = maxUploadMb * 1024 * 1024;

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
  const [customOtherCategory, setCustomOtherCategory] = useState('');
  const [description, setDescription] = useState('');
  const [showDescInput, setShowDescInput] = useState(false);
  const [publishedYear, setPublishedYear] = useState('');
  const [publishedDate, setPublishedDate] = useState('');
  const [isEditionMode, setIsEditionMode] = useState(false);
  const [parentBook, setParentBook] = useState<Book | null>(null);
  const [editionNumber, setEditionNumber] = useState('2');
  const [editionLabel, setEditionLabel] = useState('');
  const [parentSearchQuery, setParentSearchQuery] = useState('');
  const [parentSearchResults, setParentSearchResults] = useState<Book[]>([]);
  const [parentSearchLoading, setParentSearchLoading] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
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

  // Retry & persistent resumable session state (PDFGate v4.9.1)
  const [pendingSessionToken, setPendingSessionToken] = useState<string | null>(null);
  const [pendingEtags, setPendingEtags] = useState<string[]>([]);
  const [savedSessions, setSavedSessions] = useState<SavedUploadSession[]>([]);
  const [matchedSession, setMatchedSession] = useState<SavedUploadSession | null>(null);
  const activeFingerprintRef = useRef<string | null>(null);
  const lastSavedAuthorAvatarUrlRef = useRef<string | null>(null);
  const lastSavedCoverUrlRef = useRef<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const userCancelledRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const coverZoneRef = useRef<HTMLDivElement | null>(null);
  const authorPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showAllCats, setShowAllCats] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const {
    isArmed: isResetArmed,
    trigger: triggerResetDoubleClick,
    onDoubleClick: onResetDoubleClick,
  } = useDoubleClickConfirm();

  // Page count state for accurate upload manuscript syncing
  const [pdfPageCount, setPdfPageCount] = useState<number | null>(null);
  const [pdfPagesExact, setPdfPagesExact] = useState<boolean>(false);

  // Cover & Optional Author Portrait Photo states
  const [coverResult, setCoverResult] = useState<ImageEditorResult | null>(null);
  const [uploadedCoverUrl, setUploadedCoverUrl] = useState<string | null>(null);
  const [coverUploadError, setCoverUploadError] = useState<string | null>(null);
  const [retryingCoverUpload, setRetryingCoverUpload] = useState<boolean>(false);
  const [isCoverEditorOpen, setIsCoverEditorOpen] = useState<boolean>(false);
  const [coverFileForEditor, setCoverFileForEditor] = useState<File | null>(null);
  const [authorPhotoResult, setAuthorPhotoResult] = useState<ImageEditorResult | null>(null);
  const [isAuthorEditorOpen, setIsAuthorEditorOpen] = useState<boolean>(false);
  const [authorFileForEditor, setAuthorFileForEditor] = useState<File | null>(null);
  const [isPastingCover, setIsPastingCover] = useState<boolean>(false);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const [coverCopied, setCoverCopied] = useState<boolean>(false);
  const [isDraggingCover, setIsDraggingCover] = useState<boolean>(false);

  const activeCoverUrl =
    uploadedCoverUrl ||
    coverResult?.previewUrl ||
    matchedSession?.meta?.coverPublicUrl ||
    (isEditionMode ? parentBook?.cover_url || null : null);

  const selectParentBookForEdition = useCallback(
    async (book: Book) => {
      setIsEditionMode(true);
      setParentBook(book);
      setParentSearchQuery('');
      setParentSearchResults([]);
      setTitle((prev) => prev.trim() || book.title || '');
      setAuthor((prev) => prev.trim() || book.author || '');
      setCategory((prev) => prev.trim() || book.category || '');
      let nextNum = (book.edition_number || 1) + 1;
      try {
        const editions = await getBookEditions(book);
        const maxEd = editions.reduce((acc, item) => Math.max(acc, item.edition_number || 1), 1);
        nextNum = Math.max(maxEd + 1, editions.length + 1, 2);
      } catch {
        nextNum = Math.max((book.edition_number || 1) + 1, 2);
      }
      setEditionNumber(String(nextNum));
      setEditionLabel((prev) =>
        prev.trim() || (lang === 'bn' ? `${formatNumber(nextNum)}ম সংস্করণ` : `Edition ${nextNum}`)
      );
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next.cover;
        return next;
      });
    },
    [lang, formatNumber]
  );

  // Hydrate edition parent or prefilled title/author from props / URL hash
  useEffect(() => {
    let cancelled = false;
    let targetEditionId = editionOfBookId || null;
    let targetAuthor = prefillAuthor || null;
    let targetTitle = prefillTitle || null;

    if (!targetEditionId || !targetAuthor || !targetTitle) {
      try {
        const rawHash = window.location.hash.replace(/^#\/?/, '');
        const query = rawHash.split('?')[1] || '';
        if (query) {
          const sp = new URLSearchParams(query);
          if (!targetEditionId) targetEditionId = sp.get('editionOf');
          if (!targetAuthor) targetAuthor = sp.get('author');
          if (!targetTitle) targetTitle = sp.get('title');
        }
      } catch {}
    }

    if (targetTitle) {
      setTitle((prev) => prev || targetTitle || '');
    }
    if (targetAuthor) {
      setAuthor((prev) => prev || targetAuthor || '');
    }

    if (targetEditionId) {
      getBookById(targetEditionId)
        .then((fetched) => {
          if (!cancelled && fetched) {
            void selectParentBookForEdition(fetched);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [editionOfBookId, prefillAuthor, prefillTitle, selectParentBookForEdition]);

  // Search existing catalog books when linking a new edition manually
  useEffect(() => {
    if (!isEditionMode || parentBook) {
      setParentSearchResults([]);
      return;
    }
    const q = parentSearchQuery.trim();
    if (q.length < 2) {
      setParentSearchResults([]);
      return;
    }
    let cancelled = false;
    setParentSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchBooks({ q, limit: 6, sort: 'newest' });
        if (!cancelled) setParentSearchResults(res || []);
      } catch {
        if (!cancelled) setParentSearchResults([]);
      } finally {
        if (!cancelled) setParentSearchLoading(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isEditionMode, parentBook, parentSearchQuery]);

  const applyPastedOrDroppedBlob = useCallback(
    async (blob: Blob) => {
      if (blob.size > 15 * 1024 * 1024) {
        setFormErrors((prev) => ({
          ...prev,
          cover: lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.',
        }));
        return;
      }

      setIsPastingCover(true);
      setPasteHint(null);
      try {
        const ext = (blob.type.split('/')[1] || 'png').split('+')[0];
        const rawFile =
          blob instanceof File
            ? blob
            : new File([blob], `pasted_cover_${Date.now()}.${ext}`, {
                type: blob.type || 'image/png',
              });
        const cropped = await quickCrop(rawFile, 400, 600, 0.85, 'cover');
        setCoverFileForEditor(rawFile);
        setUploadedCoverUrl(null);
        setCoverUploadError(null);
        setCoverResult((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
          return cropped;
        });
        setFormErrors((prev) => {
          const next = { ...prev };
          delete next.cover;
          return next;
        });
      } catch {
        setFormErrors((prev) => ({
          ...prev,
          cover:
            lang === 'bn'
              ? 'ক্লিপবোর্ডের ছবিটি প্রক্রিয়া করা যায়নি। অনুগ্রহ করে অন্য ছবি কপি করুন বা ফাইল নির্বাচন করুন।'
              : 'Could not process the pasted image. Please copy another image or select a file.',
        }));
      } finally {
        setIsPastingCover(false);
      }
    },
    [lang]
  );

  const tryLoadImageFromText = useCallback(
    async (rawText: string): Promise<boolean> => {
      const trimmed = rawText.trim();
      if (!trimmed) return false;

      let candidateUrl = trimmed;
      if (trimmed.startsWith('<') && trimmed.includes('<img')) {
        const match = trimmed.match(/src=["']([^"']+)["']/i);
        if (match?.[1]) candidateUrl = match[1];
      }

      if (!/^data:image\/|^https?:\/\//i.test(candidateUrl)) {
        return false;
      }

      try {
        const res = await fetch(candidateUrl);
        if (!res.ok) return false;
        const blob = await res.blob();
        if (!blob.type.startsWith('image/')) return false;
        await applyPastedOrDroppedBlob(blob);
        return true;
      } catch {
        return false;
      }
    },
    [applyPastedOrDroppedBlob]
  );

  const handlePasteFromClipboardData = useCallback(
    async (data: DataTransfer | null): Promise<boolean> => {
      if (!data) return false;
      const items = Array.from(data.items || []);
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            await applyPastedOrDroppedBlob(file);
            return true;
          }
        }
      }
      for (const file of Array.from(data.files || [])) {
        if (file.type.startsWith('image/')) {
          await applyPastedOrDroppedBlob(file);
          return true;
        }
      }
      const htmlText = data.getData('text/html');
      if (htmlText && (await tryLoadImageFromText(htmlText))) {
        return true;
      }
      const plainText = data.getData('text/plain');
      if (plainText && (await tryLoadImageFromText(plainText))) {
        return true;
      }
      return false;
    },
    [applyPastedOrDroppedBlob, tryLoadImageFromText]
  );

  const handlePasteButtonClick = async () => {
    setPasteHint(null);
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.cover;
      return next;
    });

    if (typeof navigator !== 'undefined' && navigator.clipboard?.read) {
      try {
        const clipItems = await navigator.clipboard.read();
        for (const item of clipItems) {
          const imgType = item.types.find((tp) => tp.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await applyPastedOrDroppedBlob(blob);
            return;
          }
        }
        for (const item of clipItems) {
          if (item.types.includes('text/plain')) {
            const textBlob = await item.getType('text/plain');
            const text = await textBlob.text();
            if (await tryLoadImageFromText(text)) return;
          }
        }
        setPasteHint(
          lang === 'bn'
            ? 'ক্লিপবোর্ডে কোনো ছবি পাওয়া যায়নি। আগে একটি ছবি কপি করুন।'
            : 'No image found in clipboard. Copy an image first.'
        );
        return;
      } catch {
        // Browser denied clipboard.read(); fall back to focusing paste zone for Ctrl+V
      }
    }

    coverZoneRef.current?.focus();
    setPasteHint(
      lang === 'bn'
        ? 'পেস্ট করতে এখনই Ctrl+V (অথবা Cmd+V) চাপুন।'
        : 'Press Ctrl+V (or Cmd+V) now to paste your copied image.'
    );
  };

  const handleCopyCover = async () => {
    if (!coverResult) return;
    try {
      const bmp = await createImageBitmap(coverResult.blob);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      ctx?.drawImage(bmp, 0, 0);
      bmp.close();
      const pngBlob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (pngBlob && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        setCoverCopied(true);
        setTimeout(() => setCoverCopied(false), 2000);
      }
    } catch (err) {
      console.warn('Could not copy cover to clipboard:', err);
    }
  };

  // Global Ctrl+V / Cmd+V listener while on upload form (skips when typing in text inputs)
  useEffect(() => {
    if (step !== 'form' || isCoverEditorOpen) return;
    const onGlobalPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) {
        const inputType = (target as HTMLInputElement).type;
        if (tag !== 'input' || !['file', 'checkbox', 'button', 'submit'].includes(inputType)) {
          return;
        }
      }
      if (!e.clipboardData) return;
      const hasImage =
        Array.from(e.clipboardData.items || []).some((i) => i.type.startsWith('image/')) ||
        Array.from(e.clipboardData.files || []).some((f) => f.type.startsWith('image/'));
      if (hasImage) {
        e.preventDefault();
        handlePasteFromClipboardData(e.clipboardData);
      }
    };
    window.addEventListener('paste', onGlobalPaste);
    return () => window.removeEventListener('paste', onGlobalPaste);
  }, [step, isCoverEditorOpen, handlePasteFromClipboardData]);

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
    setPasteHint(null);
    setCoverFileForEditor(selected);
    setIsCoverEditorOpen(true);
    e.target.value = '';
  };

  const handleRemoveCover = () => {
    if (coverResult?.previewUrl) {
      URL.revokeObjectURL(coverResult.previewUrl);
    }
    setCoverResult(null);
    setUploadedCoverUrl(null);
    setCoverUploadError(null);
    setCoverFileForEditor(null);
    setPasteHint(null);
  };

  useEffect(() => {
    let active = true;
    setSavedSessions(listActiveUploadSessions());
    const loadCats = () => {
      getCategories()
        .then((cats) => {
          if (!active) return;
          setCategories(cats);
        })
        .catch(console.warn);
    };
    loadCats();
    const unsub = subscribeCacheKey<Category[]>('categories', (cats) => {
      if (!active) return;
      setCategories(cats);
    });
    window.addEventListener('ebookbd:categories_changed', loadCats);
    return () => {
      active = false;
      unsub();
      window.removeEventListener('ebookbd:categories_changed', loadCats);
    };
  }, []);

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
          t.upload?.sizeExceeded(maxUploadMb) ||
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

    // Immediately estimate page count from MB and refine via fast PDF structure scan
    setPdfPageCount(estimatePagesFromSize(selected.size));
    setPdfPagesExact(false);
    detectPdfPageCount(selected)
      .then((est) => {
        setPdfPageCount(est.pages);
        setPdfPagesExact(est.exact);
      })
      .catch(() => {});

    // Check if there is a valid saved resumable upload session for this exact file
    const existingSession = findUploadSession(selected);
    if (existingSession) {
      setMatchedSession(existingSession);
      setSha256(existingSession.sha256);
      if (existingSession.meta.title) setTitle(existingSession.meta.title);
      if (existingSession.meta.author) setAuthor(existingSession.meta.author);
      if (existingSession.meta.category) setCategory(existingSession.meta.category);
      if (existingSession.meta.description) {
        setDescription(existingSession.meta.description);
        setShowDescInput(true);
      }
      if (typeof existingSession.meta.isPrivate === 'boolean') {
        setIsPrivate(existingSession.meta.isPrivate);
      }
      setIsHashing(false);
      setHashProgress(100);
      return;
    }

    setMatchedSession(null);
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
    userCancelledRef.current = true;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setUploadError(null);
    setStep('interrupted');
  };

  const handleStartUpload = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!token) {
      openAuthModal('signin');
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

    const isOtherSelected = isOtherCategoryPlaceholder(category);
    const cleanCustomOther = customOtherCategory.trim();

    if (!category.trim()) {
      errors.category = t.upload?.categoryRequired || (lang === 'bn' ? 'ক্যাটাগরি নির্বাচন বা লিখুন' : 'Category is required');
    } else if (category.trim().length > 50) {
      errors.category = lang === 'bn' ? 'ক্যাটাগরি সর্বোচ্চ ৫০ অক্ষরের হতে পারবে' : 'Category cannot exceed 50 characters';
    } else if (isOtherSelected) {
      if (!cleanCustomOther || cleanCustomOther.length < 2) {
        errors.customOtherCategory =
          t.upload?.otherCategorySpecifyRequired ||
          (lang === 'bn'
            ? 'অনুগ্রহ করে "অন্যান্য" এর সুনির্দিষ্ট বিষয় বা ক্যাটাগরির নাম লিখুন'
            : 'Please specify the exact category instead of "Other"');
      } else if (cleanCustomOther.length > 50) {
        errors.customOtherCategory =
          lang === 'bn' ? 'ক্যাটাগরি সর্বোচ্চ ৫০ অক্ষরের হতে পারবে' : 'Category cannot exceed 50 characters';
      } else if (isOtherCategoryPlaceholder(cleanCustomOther)) {
        errors.customOtherCategory =
          t.upload?.otherCategorySpecifyRequired ||
          (lang === 'bn'
            ? 'অনুগ্রহ করে "অন্যান্য" না লিখে প্রকৃত বিষয়টির নাম লিখুন'
            : 'Please enter a specific category name instead of "Other"');
      }
    }
    if (!file) errors.file = lang === 'bn' ? 'অনুগ্রহ করে একটি পিডিএফ ফাইল নির্বাচন করুন' : 'Please select a PDF file';
    if (!coverResult && !matchedSession?.meta?.coverPublicUrl && !(isEditionMode && parentBook?.cover_url)) {
      errors.cover =
        lang === 'bn'
          ? 'বইয়ের কভার ছবি (থাম্বনেইল) আবশ্যক — ছবি পেস্ট বা আপলোড করুন'
          : 'Book cover thumbnail is mandatory — please paste or upload an image';
    }
    if (publishedYear.trim()) {
      const yNum = Number(publishedYear.trim());
      if (!Number.isInteger(yNum) || yNum < 800 || yNum > new Date().getFullYear() + 2) {
        errors.publishedYear =
          lang === 'bn' ? 'সঠিক প্রকাশনার সাল লিখুন (যেমন ১৯৫০)' : 'Enter a valid publication year (e.g. 1950)';
      }
    }
    if (!rightsConfirmed) errors.rights = lang === 'bn' ? 'অধিকার নিশ্চিতকরণ আবশ্যক' : 'Confirmation is required';

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      if (errors.cover && !errors.file) {
        coverZoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    setFormErrors({});
    userCancelledRef.current = false;
    setStep('uploading');
    setPhase('preparing');
    setUploadPercent(0);
    setUploadedBytes(0);
    setTotalBytes(file?.size || 0);
    setUploadError(null);
    setDuplicateBook(null);

    abortControllerRef.current = new AbortController();

    const cleanCatInput = isOtherSelected ? cleanCustomOther : category.trim();
    const matchedLocal = categories.find(
      (c) => c.name.trim().toLowerCase() === cleanCatInput.toLowerCase()
    );
    let resolvedCatName = matchedLocal?.name || cleanCatInput;
    let catId: number | undefined = matchedLocal?.id ?? undefined;

    if (!catId) {
      try {
        const resolved = await ensureUserCategory(cleanCatInput);
        resolvedCatName = resolved.name;
        catId = resolved.id;
      } catch {
        // Fallback smoothly to string category
      }
    }

    const fingerprint = getFileFingerprint(file!);
    activeFingerprintRef.current = fingerprint;

    try {
      // Resume directly from a valid saved session if available
      const resumable =
        matchedSession && matchedSession.fingerprint === fingerprint
          ? matchedSession
          : findUploadSession(file!);

      let activeToken: string;
      let activePlan: SavedUploadSession['plan'];
      let initialEtags: Record<number, string> = {};
      const reusedEditionCoverUrl =
        !coverResult && isEditionMode && parentBook?.cover_url ? parentBook.cover_url : undefined;

      if (resumable) {
        activeToken = resumable.token;
        activePlan = resumable.plan;
        initialEtags = { ...(resumable.etags || {}) };
      } else {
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

        let uploadedAuthorAvatarUrl: string | null = null;
        if (authorPhotoResult && user) {
          try {
            const authExt = authorPhotoResult.file.type.split('/')[1] || 'webp';
            const authPath = `${user.id}/author_${Date.now()}.${authExt}`;
            const { error: authErr } = await supabase.storage
              .from('avatars')
              .upload(authPath, authorPhotoResult.file, {
                upsert: true,
                cacheControl: '31536000',
                contentType: authorPhotoResult.file.type,
              });
            if (!authErr) {
              const { data: authUrlData } = supabase.storage
                .from('avatars')
                .getPublicUrl(authPath);
              uploadedAuthorAvatarUrl = authUrlData.publicUrl;
            }
          } catch (authImgErr) {
            console.warn('Author photo upload notice:', authImgErr);
          }
        }
        lastSavedAuthorAvatarUrlRef.current = uploadedAuthorAvatarUrl;
        lastSavedCoverUrlRef.current = reusedEditionCoverUrl || null;

        // Conditional Turnstile verification on upload per /app/config
        let uploadTurnstile: string | undefined = undefined;
        if (config.turnstile_upload) {
          uploadTurnstile = await getTurnstileToken('upload', config.turnstile_sitekey);
        }

        // Step 1: Initialize upload session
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
              category: resolvedCatName,
              category_id: catId,
              description: description.trim() || undefined,
              cover_url: reusedEditionCoverUrl,
              is_private: Boolean(user && isPrivate),
              turnstile: uploadTurnstile,
            },
            token
          );
        } catch (initErr: any) {
          if (
            initErr?.status === 409 ||
            initErr?.message?.includes('আগে থেকেই আছে') ||
            initErr?.message?.includes('already exists')
          ) {
            if (activeFingerprintRef.current) {
              removeUploadSession(activeFingerprintRef.current);
              setMatchedSession(null);
              setSavedSessions(listActiveUploadSessions());
            }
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

        activeToken = initResp.token;
        activePlan = initResp.plan;

        // Persist resumable session immediately so phone off / tab close can resume
        const fallbackExp =
          Math.floor(Date.now() / 1000) + (config.resumable.upload_ttl_sec || 21600);
        const sessionToSave: SavedUploadSession = {
          fingerprint,
          fileName: file!.name,
          fileSize: file!.size,
          lastModified: file!.lastModified,
          sha256: currentSha256,
          token: activeToken,
          session_exp: initResp.session_exp || fallbackExp,
          plan: activePlan,
          etags: {},
          meta: {
            title: title.trim(),
            author: author.trim(),
            category: resolvedCatName,
            description: description.trim() || undefined,
            coverPublicUrl: reusedEditionCoverUrl,
            isPrivate: Boolean(user && isPrivate),
          },
          savedAt: Date.now(),
        };
        saveUploadSession(sessionToSave);
        setMatchedSession(sessionToSave);
        setSavedSessions(listActiveUploadSessions());
      }

      setPendingSessionToken(activeToken);

      // Step 2: Resumable file transfer (Direct PUT -> Proxy fallback, skips completed parts)
      setPhase('transferring');
      let etags: string[] = [];
      if (activePlan.mode !== 'exists') {
        etags = await uploadToHuggingFace(
          file!,
          activePlan,
          (pct, loaded, total) => {
            setUploadPercent(pct);
            setUploadedBytes(loaded);
            setTotalBytes(total);
          },
          abortControllerRef.current.signal,
          {
            initialEtags,
            onPartUploaded: (partIndex, etag) => {
              recordUploadedPartEtag(fingerprint, partIndex, etag);
            },
          }
        );
      } else {
        setUploadPercent(100);
        setUploadedBytes(file!.size);
      }

      setPendingEtags(etags);

      // Step 3: Finalize upload (idempotent)
      setPhase('finalizing');
      let completeResp: UploadCompleteResponse;
      try {
        completeResp = await completeUpload(activeToken, etags, token);
      } catch (completeErr: any) {
        if (completeErr?.status === 502) {
          await new Promise((r) => setTimeout(r, 2000));
          completeResp = await completeUpload(activeToken, etags, token);
        } else {
          throw completeErr;
        }
      }

      // Clear saved resumable session on success
      removeUploadSession(fingerprint);
      setMatchedSession(null);
      setSavedSessions(listActiveUploadSessions());

      setCompletedResult(completeResp);

      if (completeResp.book_id) {
        if (coverResult && token) {
          try {
            const cdnCoverUrl = await uploadBookCover(token, completeResp.book_id, coverResult.blob);
            lastSavedCoverUrlRef.current = cdnCoverUrl;
            setUploadedCoverUrl(cdnCoverUrl);
            setCoverUploadError(null);
          } catch (covErr: any) {
            console.warn('Cover upload notice:', covErr);
            setCoverUploadError(
              toUserFriendlyError(
                covErr,
                lang,
                lang === 'bn'
                  ? 'বই আপলোড হয়েছে, তবে কভার ছবি আপলোড করা যায়নি।'
                  : 'Book uploaded, but cover image upload failed.'
              )
            );
          }
        }

        const cleanDate = publishedDate.trim() || null;
        const parsedYear = publishedYear.trim()
          ? Number(publishedYear.trim())
          : cleanDate
          ? new Date(cleanDate).getFullYear()
          : null;
        const validYear =
          parsedYear && Number.isFinite(parsedYear) && parsedYear >= 800 && parsedYear <= 3000
            ? Math.trunc(parsedYear)
            : null;
        const edNumVal = isEditionMode
          ? Math.max(1, Number(editionNumber) || 2)
          : editionNumber.trim()
          ? Math.max(1, Number(editionNumber) || 1)
          : null;
        const resolvedAuthorPhoto = lastSavedAuthorAvatarUrlRef.current || null;

        try {
          await saveBookArchiveMeta(
            completeResp.book_id,
            {
              ...(reusedEditionCoverUrl ? { cover_url: reusedEditionCoverUrl } : {}),
              published_year: validYear,
              published_date: cleanDate,
              edition_number: edNumVal,
              edition_label: editionLabel.trim() || null,
              parent_book_id: isEditionMode ? parentBook?.id || null : null,
              work_group_id: isEditionMode
                ? parentBook?.work_group_id || parentBook?.id || null
                : null,
              author_avatar_url: resolvedAuthorPhoto,
            },
            {
              baseDescription: description.trim() || null,
              authorName: author.trim(),
            }
          );
          if (resolvedAuthorPhoto && author.trim()) {
            await saveAuthorPhoto(author.trim(), resolvedAuthorPhoto).catch(() => {});
          }
        } catch (metaErr) {
          console.warn('Archive metadata save notice:', metaErr);
        }
      }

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
      emitBooksChanged();
    } catch (err: any) {
      // Refresh saved sessions list so partial progress shows up if user returns to form
      setSavedSessions(listActiveUploadSessions());
      if (err?.status === 410 && activeFingerprintRef.current) {
        removeUploadSession(activeFingerprintRef.current);
        setMatchedSession(null);
        setSavedSessions(listActiveUploadSessions());
      }
      if (err?.name === 'AbortError' || err?.message?.includes('বাতিল') || err?.message?.includes('abort')) {
        if (file) {
          setMatchedSession(findUploadSession(file));
        }
        setUploadError(null);
        setStep('interrupted');
        return;
      }
      if (
        err?.status === 409 ||
        err?.message?.includes('আগে থেকেই আছে') ||
        err?.message?.includes('already exists')
      ) {
        if (activeFingerprintRef.current) {
          removeUploadSession(activeFingerprintRef.current);
          setMatchedSession(null);
          setSavedSessions(listActiveUploadSessions());
        }
        if (sha256) {
          try {
            const { data: existing } = await supabase
              .from('books')
              .select('*')
              .eq('sha256', sha256)
              .maybeSingle();
            if (existing) setDuplicateBook(existing as Book);
          } catch {}
        }
        setStep('duplicate');
        return;
      }
      if (file) {
        setMatchedSession(findUploadSession(file));
      }
      const friendlyError = toUserFriendlyError(
        err,
        lang,
        lang === 'bn'
          ? 'বই আপলোড সম্পন্ন করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
          : 'Upload could not be completed. Please try again.'
      );
      setUploadError(friendlyError);
      setStep('interrupted');
    }
  };

  const handleRetryComplete = async () => {
    if (!pendingSessionToken || !token) return;
    setUploadError(null);
    setStep('uploading');
    setPhase('finalizing');
    try {
      const completeResp = await completeUpload(pendingSessionToken, pendingEtags, token);
      if (activeFingerprintRef.current) {
        removeUploadSession(activeFingerprintRef.current);
        setMatchedSession(null);
        setSavedSessions(listActiveUploadSessions());
      }
      setCompletedResult(completeResp);

      if (completeResp.book_id) {
        if (coverResult && token && !uploadedCoverUrl) {
          try {
            const cdnCoverUrl = await uploadBookCover(token, completeResp.book_id, coverResult.blob);
            lastSavedCoverUrlRef.current = cdnCoverUrl;
            setUploadedCoverUrl(cdnCoverUrl);
            setCoverUploadError(null);
          } catch (covErr: any) {
            console.warn('Cover upload notice:', covErr);
            setCoverUploadError(
              toUserFriendlyError(
                covErr,
                lang,
                lang === 'bn'
                  ? 'বই আপলোড হয়েছে, তবে কভার ছবি আপলোড করা যায়নি।'
                  : 'Book uploaded, but cover image upload failed.'
              )
            );
          }
        }

        const reusedEditionCoverUrl =
          !coverResult && isEditionMode && parentBook?.cover_url ? parentBook.cover_url : undefined;
        const cleanDate = publishedDate.trim() || null;
        const parsedYear = publishedYear.trim()
          ? Number(publishedYear.trim())
          : cleanDate
          ? new Date(cleanDate).getFullYear()
          : null;
        const validYear =
          parsedYear && Number.isFinite(parsedYear) && parsedYear >= 800 && parsedYear <= 3000
            ? Math.trunc(parsedYear)
            : null;
        const edNumVal = isEditionMode
          ? Math.max(1, Number(editionNumber) || 2)
          : editionNumber.trim()
          ? Math.max(1, Number(editionNumber) || 1)
          : null;
        try {
          await saveBookArchiveMeta(
            completeResp.book_id,
            {
              ...(reusedEditionCoverUrl ? { cover_url: reusedEditionCoverUrl } : {}),
              published_year: validYear,
              published_date: cleanDate,
              edition_number: edNumVal,
              edition_label: editionLabel.trim() || null,
              parent_book_id: isEditionMode ? parentBook?.id || null : null,
              work_group_id: isEditionMode
                ? parentBook?.work_group_id || parentBook?.id || null
                : null,
              author_avatar_url: lastSavedAuthorAvatarUrlRef.current || null,
            },
            {
              baseDescription: description.trim() || null,
              authorName: author.trim(),
            }
          );
        } catch {}
      }

      if (isAdminOrMod && autoApproveAsAdmin && completeResp.book_id) {
        try {
          await adminApproveBook(completeResp.book_id, token);
          setIsAutoApproved(true);
        } catch (approveErr) {
          console.warn('Auto-approval error:', approveErr);
        }
      }

      setStep('completed');
      emitBooksChanged();
    } catch (err: any) {
      const friendlyRetryError = toUserFriendlyError(
        err,
        lang,
        lang === 'bn' ? 'পুনরায় আপলোড সম্পন্ন করা যায়নি।' : 'Retry could not be completed.'
      );
      setUploadError(friendlyRetryError);
      setStep('interrupted');
    }
  };

  const handleReset = () => {
    setFile(null);
    setPdfPageCount(null);
    setPdfPagesExact(false);
    setSha256('');
    setHeadBase64('');
    setTitle('');
    setAuthor('');
    setCategory('');
    setCustomOtherCategory('');
    setDescription('');
    setPublishedYear('');
    setPublishedDate('');
    setIsEditionMode(false);
    setParentBook(null);
    setEditionNumber('2');
    setEditionLabel('');
    setParentSearchQuery('');
    setParentSearchResults([]);
    setIsPrivate(false);
    setFormErrors({});
    setStep('form');
    setPhase('preparing');
    setUploadPercent(0);
    setUploadedBytes(0);
    setCompletedResult(null);
    setDuplicateBook(null);
    setIsAutoApproved(false);
    setMatchedSession(null);
    setSavedSessions(listActiveUploadSessions());
    if (coverResult?.previewUrl) {
      URL.revokeObjectURL(coverResult.previewUrl);
    }
    setCoverResult(null);
    setUploadedCoverUrl(null);
    setCoverUploadError(null);
    setRetryingCoverUpload(false);
    lastSavedCoverUrlRef.current = null;
    if (authorPhotoResult?.previewUrl) {
      URL.revokeObjectURL(authorPhotoResult.previewUrl);
    }
    setAuthorPhotoResult(null);
    setCoverFileForEditor(null);
    setPasteHint(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRetryCoverUpload = async () => {
    if (!completedResult?.book_id || !coverResult || !token || retryingCoverUpload) return;
    setRetryingCoverUpload(true);
    setCoverUploadError(null);
    try {
      const cdnCoverUrl = await uploadBookCover(token, completedResult.book_id, coverResult.blob);
      lastSavedCoverUrlRef.current = cdnCoverUrl;
      setUploadedCoverUrl(cdnCoverUrl);
      emitBooksChanged();
    } catch (covErr: any) {
      setCoverUploadError(
        toUserFriendlyError(
          covErr,
          lang,
          lang === 'bn' ? 'কভার ছবি আপলোড করা যায়নি।' : 'Cover image upload failed.'
        )
      );
    } finally {
      setRetryingCoverUpload(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Header */}
      <div className="border-b border-[var(--line)] pb-4">
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink)] tracking-tight font-display">
          {t.upload?.title || 'Upload Book'}
        </h1>
      </div>

      {/* Guest Auth Gate: User must have an account to upload books */}
      {authLoading && !user ? (
        <div className="py-16 flex justify-center">
          <BookOpeningLoader size="md" />
        </div>
      ) : !user ? (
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
          {/* Resumable Upload Banner (shows interrupted sessions valid under session_exp) */}
          {savedSessions.length > 0 && !matchedSession && (
            <div className="p-4 folio-leaf-sm border border-[var(--brand)]/35 bg-[var(--brand-50)]/60 flex flex-col gap-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--brand)]">
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'অসম্পূর্ণ আপলোড'
                    : 'Incomplete uploads'}
                </span>
              </div>
              {savedSessions.slice(0, 2).map((s) => {
                const stats = getSessionPartStats(s);
                const minsLeft = Math.max(
                  1,
                  Math.round((s.session_exp - Math.floor(Date.now() / 1000)) / 60)
                );
                return (
                  <div
                    key={s.fingerprint}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--line)]/70 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[var(--ink)] truncate">
                        {s.meta.title || s.fileName}
                      </p>
                      <p className="text-[11px] text-[var(--muted)] tabular-nums">
                        {formatFileSize(s.fileSize)} · {formatNumber(stats.completed)}/{formatNumber(stats.total)}{' '}
                        {lang === 'bn' ? 'অংশ সম্পন্ন' : 'parts uploaded'} ({formatNumber(stats.percent)}%) ·{' '}
                        {lang === 'bn'
                          ? `${formatNumber(minsLeft)} মিনিট বাকি`
                          : `${minsLeft}m left`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-[11px] font-semibold cursor-pointer"
                      >
                        {lang === 'bn' ? 'ফাইল নিন' : 'Resume'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeUploadSession(s.fingerprint);
                          setSavedSessions(listActiveUploadSessions());
                        }}
                        className="p-1 text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
                        title={lang === 'bn' ? 'মুছে ফেলুন' : 'Discard'}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {matchedSession && file && (
            <div className="p-3.5 folio-leaf-sm border border-[var(--ok)]/40 bg-[var(--ok-bg)] flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-[var(--ok)] font-semibold min-w-0">
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {(() => {
                    const stats = getSessionPartStats(matchedSession);
                    return lang === 'bn'
                      ? `আগের আপলোড পাওয়া গেছে: ${formatNumber(stats.completed)}/${formatNumber(stats.total)} অংশ সম্পন্ন (${formatNumber(stats.percent)}%)`
                      : `Ready to resume: ${stats.completed}/${stats.total} parts already uploaded (${stats.percent}%)`;
                  })()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  removeUploadSession(matchedSession.fingerprint);
                  setMatchedSession(null);
                  setSavedSessions(listActiveUploadSessions());
                }}
                className="text-[11px] underline text-[var(--muted)] hover:text-[var(--ink)] shrink-0 cursor-pointer"
              >
                {lang === 'bn' ? 'নতুন করে শুরু' : 'Start fresh'}
              </button>
            </div>
          )}
          {/* File Picker Card with Tactile Paper Styling */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className={`group border-2 border-dashed folio-leaf p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors duration-150 ${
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
                  {pdfPageCount ? (
                    <>
                      {' · '}
                      {pdfPagesExact ? '' : '~'}
                      {formatNumber(pdfPageCount)} {lang === 'bn' ? 'পৃষ্ঠা' : 'pages'}
                    </>
                  ) : null}
                </span>
                {isHashing ? (
                  <div className="flex items-center justify-center mt-4 gap-3">
                    <BookOpeningLoader size="sm" />
                    <div className="relative w-9 h-9 shrink-0 flex items-center justify-center">
                      <svg
                        width="36"
                        height="36"
                        viewBox="0 0 36 36"
                        className="absolute inset-0 -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx="18"
                          cy="18"
                          r="14"
                          fill="none"
                          stroke="var(--line)"
                          strokeWidth="2.4"
                        />
                        <circle
                          cx="18"
                          cy="18"
                          r="14"
                          fill="none"
                          stroke="var(--brand)"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 14}
                          strokeDashoffset={
                            2 * Math.PI * 14 * (1 - Math.max(0, Math.min(100, hashProgress)) / 100)
                          }
                          style={{ transition: 'stroke-dashoffset 150ms ease-out' }}
                        />
                      </svg>
                      <span className="text-[10px] font-mono font-bold text-[var(--brand)] tabular-nums">
                        {formatNumber(hashProgress)}%
                      </span>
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
                    ? `শুধুমাত্র .pdf · সর্বোচ্চ ${formatNumber(maxUploadMb)} MB · বিরতির পর পুনরায় শুরুযোগ্য`
                    : `PDF only · Max ${maxUploadMb} MB · Resumable`}
                </p>
              </div>
            )}
          </div>
          {formErrors.file && (
            <p className="text-xs text-red-600 dark:text-red-400 -mt-3">{formErrors.file}</p>
          )}

          {/* Mandatory Book Cover Photo — Copy & Paste + Local Device Upload */}
          <div
            ref={coverZoneRef}
            tabIndex={0}
            onPaste={(e) => {
              e.preventDefault();
              handlePasteFromClipboardData(e.clipboardData);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingCover(true);
            }}
            onDragLeave={() => setIsDraggingCover(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingCover(false);
              handlePasteFromClipboardData(e.dataTransfer);
            }}
            className={`rounded-2xl p-4 sm:p-5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]/50 transition-colors ${
              isDraggingCover
                ? 'bg-[var(--brand-50)]/60 ring-2 ring-[var(--brand)]'
                : formErrors.cover
                ? 'bg-[var(--danger-bg)]/40 ring-1 ring-[var(--danger)]/50'
                : 'bg-[var(--surface-subtle)]/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center font-bold">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--ink)] leading-tight">
                    {lang === 'bn' ? 'বইয়ের কভার ছবি *' : 'Book Cover Image *'}
                  </h3>
                  <p className="text-[11px] text-[var(--muted)]">
                    {lang === 'bn'
                      ? 'ছবি কপি করে সরাসরি পেস্ট (Ctrl+V) করুন অথবা ডিভাইস থেকে নিন'
                      : 'Copy & paste (Ctrl+V) directly here or upload from device'}
                  </p>
                </div>
              </div>

              {coverResult && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyCover}
                    className="px-3 py-1 bg-[var(--surface-subtle)] hover:bg-[var(--brand)]/10 text-[var(--ink)] text-xs font-semibold rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                    title={lang === 'bn' ? 'কভার কপি করুন' : 'Copy cover'}
                  >
                    {coverCopied ? (
                      <Check className="w-3.5 h-3.5 text-[var(--ok)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[var(--brand)]" />
                    )}
                    <span>
                      {coverCopied
                        ? lang === 'bn'
                          ? 'কপি হয়েছে'
                          : 'Copied'
                        : lang === 'bn'
                        ? 'কপি'
                        : 'Copy'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCoverEditorOpen(true)}
                    className="px-3.5 py-1 bg-[var(--brand)]/10 text-[var(--brand)] hover:bg-[var(--brand)]/20 text-xs font-semibold rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'এডিট ও রিসাইজ' : 'Edit & Resize'}
                  </button>
                </div>
              )}
            </div>

            <input
              ref={coverInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={handleCoverSelect}
              className="hidden"
            />

            {activeCoverUrl ? (
              /* Cropped or Resumed Cover Preview Card */
              <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 rounded-xl bg-[var(--bg)]/50">
                <div className="w-24 sm:w-28 aspect-[2/3] rounded-r-lg rounded-l-[3px] overflow-hidden shadow-md bg-neutral-900 shrink-0 relative group">
                  <img
                    src={activeCoverUrl}
                    alt="Book Cover Thumbnail"
                    className="w-full h-full object-cover"
                  />
                  {coverResult && (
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
                  )}
                </div>

                <div className="flex-1 flex flex-col justify-between py-1 text-center sm:text-left">
                  <div className="text-xs font-semibold text-[var(--brand)] tabular-nums">
                    {coverResult
                      ? `${coverResult.width} × ${coverResult.height} px · ${coverResult.file.type.replace('image/', '').toUpperCase()} · ${formatFileSize(coverResult.file.size)}`
                      : matchedSession?.meta?.coverPublicUrl
                      ? lang === 'bn'
                        ? 'পূর্বের সেশন থেকে সংরক্ষিত কভার'
                        : 'Saved cover from resumed session'
                      : lang === 'bn'
                      ? 'মূল সংস্করণের কভার স্বয়ংক্রিয়ভাবে ব্যবহৃত হচ্ছে'
                      : 'Reusing cover from original edition'}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mt-3 justify-center sm:justify-start">
                    <button
                      type="button"
                      onClick={handlePasteButtonClick}
                      disabled={isPastingCover}
                      className="px-3.5 py-1.5 bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold rounded-full flex items-center gap-1.5 hover:opacity-95 transition-opacity cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'নতুন পেস্ট' : 'Paste New'}
                    </button>
                    {coverResult && (
                      <button
                        type="button"
                        onClick={() => setIsCoverEditorOpen(true)}
                        className="px-3.5 py-1.5 bg-[var(--surface-subtle)] hover:bg-[var(--brand)]/10 text-[var(--ink)] text-xs font-medium rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Crop className="w-3.5 h-3.5 text-[var(--brand)]" />
                        {lang === 'bn' ? 'পুনরায় ক্রপ' : 'Recrop'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => coverInputRef.current?.click()}
                      className="px-3.5 py-1.5 bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] text-xs font-medium rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'ফাইল পরিবর্তন' : 'Choose File'}
                    </button>
                    {coverResult && (
                      <button
                        type="button"
                        onClick={handleRemoveCover}
                        className="p-2 text-[var(--danger)] hover:bg-[var(--danger-bg)] rounded-full transition-colors cursor-pointer"
                        title={lang === 'bn' ? 'কভার মুছে ফেলুন' : 'Remove Cover'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Empty Cover Area: Paste First + Local File Upload Preserved */
              <div className="border border-dashed border-[var(--line)]/80 hover:border-[var(--brand)] folio-leaf-sm p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left bg-[var(--surface-subtle)]/40 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center shrink-0">
                    <ClipboardPaste className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                      {isPastingCover
                        ? lang === 'bn'
                          ? 'ছবি পেস্ট হচ্ছে…'
                          : 'Pasting cover…'
                        : lang === 'bn'
                        ? 'এখানে কভার ছবি পেস্ট করুন (Ctrl+V)'
                        : 'Paste cover image here (Ctrl+V)'}
                    </p>
                    <p className="text-[11px] text-[var(--muted)]">
                      {lang === 'bn'
                        ? 'বাধ্যতামূলক · ২:৩ অনুপাত (৪০০×৬০০ WebP) · ড্র্যাগ বা আপলোডও করা যাবে'
                        : 'Required · 2:3 ratio (400×600 WebP) · Drag or upload from device'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handlePasteButtonClick}
                    disabled={isPastingCover}
                    className="px-4 py-2 bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-bold rounded-full flex items-center gap-1.5 hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'ছবি পেস্ট করুন' : 'Paste Cover'}
                  </button>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="px-3.5 py-2 bg-[var(--surface)] border border-[var(--line)]/80 hover:border-[var(--brand)] text-[var(--ink)] text-xs font-semibold rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--brand)]" />
                    {lang === 'bn' ? 'ডিভাইস থেকে নিন' : 'Upload File'}
                  </button>
                </div>
              </div>
            )}

            {pasteHint && (
              <p className="text-xs text-[var(--brand)] font-medium mt-2">{pasteHint}</p>
            )}
            {formErrors.cover && (
              <p className="text-xs text-[var(--danger)] mt-2 font-medium">{formErrors.cover}</p>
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

          {/* Dynamic User-Driven Category Picker + Mandatory "Other" Specification */}
          {(() => {
            const cleanCat = category.trim();
            const isOtherSelected = isOtherCategoryPlaceholder(cleanCat);
            const cleanCustomOther = customOtherCategory.trim();
            const availableCats: Array<{ name: string; id?: number }> = categories;
            const lowerTyped = cleanCat.toLowerCase();
            const exactExisting = availableCats.find(
              (c) => c.name.trim().toLowerCase() === lowerTyped
            );
            const filteredCats =
              cleanCat && !exactExisting && !isOtherSelected
                ? availableCats.filter((c) => c.name.toLowerCase().includes(lowerTyped))
                : availableCats;
            const displayedCats = showAllCats ? filteredCats : filteredCats.slice(0, 12);
            const otherChipLabel = lang === 'bn' ? 'অন্যান্য' : 'Other';
            const hasOtherInList = displayedCats.some((c) => isOtherCategoryPlaceholder(c.name));

            return (
              <div className="flex flex-col gap-2.5 min-w-0">
                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <Input
                      label={`${t.upload?.category || 'Topic / Category'} *`}
                      placeholder={
                        t.upload?.customCategoryPlaceholder ||
                        (lang === 'bn'
                          ? 'বিভাগ লিখুন বা নিচ থেকে বাছাই করুন...'
                          : 'Pick below or type a new custom category...')
                      }
                      value={category}
                      maxLength={50}
                      onChange={(e) => {
                        setCategory(e.target.value);
                        if (!isOtherCategoryPlaceholder(e.target.value)) {
                          setCustomOtherCategory('');
                        }
                        if (formErrors.category || formErrors.customOtherCategory) {
                          setFormErrors((prev) => {
                            const next = { ...prev };
                            delete next.category;
                            delete next.customOtherCategory;
                            return next;
                          });
                        }
                      }}
                      error={formErrors.category}
                      required
                    />
                  </div>
                  {category && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('');
                        setCustomOtherCategory('');
                      }}
                      aria-label={lang === 'bn' ? 'ক্যাটাগরি মুছুন' : 'Clear category'}
                      title={lang === 'bn' ? 'মুছে নতুন লিখুন' : 'Clear to type custom'}
                      className="min-h-[42px] px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--brand)] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">{lang === 'bn' ? 'নতুন' : 'Clear'}</span>
                    </button>
                  )}
                </div>

                {isOtherSelected && (
                  <div className="p-3.5 rounded-xl border border-[var(--brand)]/35 bg-[var(--brand-50)]/55 flex flex-col gap-2 animate-fade-in">
                    <Input
                      label={`${t.upload?.otherCategorySpecifyLabel || (lang === 'bn' ? 'অন্যান্য কোন বিষয়? নির্দিষ্ট করে লিখুন' : 'Specify which category')} *`}
                      placeholder={
                        t.upload?.otherCategorySpecifyPlaceholder ||
                        (lang === 'bn'
                          ? 'যেমন: মুক্তিযুদ্ধ, ইসলামি দর্শন, রোবোটিক্স, জীবনী...'
                          : 'e.g. Philosophy, Robotics, Biography, Folklore...')
                      }
                      value={customOtherCategory}
                      maxLength={50}
                      onChange={(e) => {
                        setCustomOtherCategory(e.target.value);
                        if (formErrors.customOtherCategory) {
                          setFormErrors((prev) => {
                            const next = { ...prev };
                            delete next.customOtherCategory;
                            return next;
                          });
                        }
                      }}
                      error={formErrors.customOtherCategory}
                      required
                    />
                    {cleanCustomOther && !isOtherCategoryPlaceholder(cleanCustomOther) && (
                      <p className="text-xs text-[var(--brand)] font-medium inline-flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {t.upload?.customCategoryNotice
                            ? t.upload.customCategoryNotice(cleanCustomOther)
                            : lang === 'bn'
                            ? `"${cleanCustomOther}" স্বয়ংক্রিয়ভাবে নতুন ক্যাটাগরি হিসেবে ডাটাবেজে যুক্ত হবে।`
                            : `"${cleanCustomOther}" will be saved automatically to the category catalog.`}
                        </span>
                      </p>
                    )}
                  </div>
                )}

                {cleanCat && !isOtherSelected && !exactExisting && (
                  <p className="text-xs text-[var(--brand)] font-medium inline-flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {t.upload?.customCategoryNotice
                        ? t.upload.customCategoryNotice(cleanCat)
                        : lang === 'bn'
                        ? `"${cleanCat}" নতুন কাস্টম ক্যাটাগরি হিসেবে যুক্ত হবে।`
                        : `"${cleanCat}" will be added as a custom category.`}
                    </span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {displayedCats.length === 0 ? (
                    <span className="text-xs text-[var(--muted)]">
                      {lang === 'bn'
                        ? 'উপরের ঘরে নতুন বিষয়ের নাম লিখুন — ডাটাবেজে স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
                        : 'Type a topic above to add it directly to the live category list.'}
                    </span>
                  ) : (
                    displayedCats.map((c) => {
                      const selected = cleanCat.toLowerCase() === c.name.trim().toLowerCase();
                      return (
                        <button
                          key={c.id ?? c.name}
                          type="button"
                          onClick={() => {
                            setCategory(c.name);
                            if (!isOtherCategoryPlaceholder(c.name)) {
                              setCustomOtherCategory('');
                            }
                            if (formErrors.category || formErrors.customOtherCategory) {
                              setFormErrors((prev) => {
                                const next = { ...prev };
                                delete next.category;
                                delete next.customOtherCategory;
                                return next;
                              });
                            }
                          }}
                          className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            selected
                              ? 'bg-[var(--brand)] text-[var(--brand-ink)] border-[var(--brand)] font-semibold'
                              : 'bg-[var(--surface-subtle)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--brand)]'
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })
                  )}

                  {!hasOtherInList && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory(otherChipLabel);
                        setFormErrors((prev) => {
                          const next = { ...prev };
                          delete next.category;
                          return next;
                        });
                      }}
                      className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        isOtherSelected
                          ? 'bg-[var(--brand)] text-[var(--brand-ink)] border-[var(--brand)] font-semibold'
                          : 'bg-[var(--surface)] text-[var(--muted)] border-dashed border-[var(--line)] hover:border-[var(--brand)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {lang === 'bn' ? 'অন্যান্য (লিখে দিন)' : 'Other (specify)'}
                    </button>
                  )}

                  {filteredCats.length > 12 && (
                    <button
                      type="button"
                      onClick={() => setShowAllCats((v) => !v)}
                      className="min-h-[32px] px-2.5 py-1 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      {showAllCats
                        ? lang === 'bn'
                          ? 'কম দেখুন'
                          : 'Show less'
                        : lang === 'bn'
                        ? `সব দেখুন (${formatNumber(filteredCats.length)})`
                        : `Show all (${filteredCats.length})`}
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Publication Year, Publish Date & Optional Author Photo */}
          <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/40 flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
              <Calendar className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
              <span>{lang === 'bn' ? 'প্রকাশনা ও লেখকের তথ্য' : 'Publication & Author Details'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t.upload.publishedYear}
                placeholder={t.upload.publishedYearPlaceholder}
                type="number"
                min={800}
                max={new Date().getFullYear() + 2}
                value={publishedYear}
                onChange={(e) => {
                  setPublishedYear(e.target.value);
                  if (formErrors.publishedYear) {
                    setFormErrors((prev) => {
                      const next = { ...prev };
                      delete next.publishedYear;
                      return next;
                    });
                  }
                }}
                error={formErrors.publishedYear}
              />
              <Input
                label={t.upload.publishedDateOptional}
                type="date"
                value={publishedDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setPublishedDate(val);
                  if (val && !publishedYear.trim()) {
                    const y = new Date(val).getFullYear();
                    if (Number.isFinite(y) && y >= 800) setPublishedYear(String(y));
                  }
                }}
              />
            </div>

            {/* Optional Author Portrait Upload */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line-subtle)]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full overflow-hidden border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center shrink-0">
                  {authorPhotoResult?.previewUrl ? (
                    <img
                      src={authorPhotoResult.previewUrl}
                      alt="Author portrait"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserIcon className="w-4 h-4 text-[var(--muted)]" />
                  )}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    {t.upload.authorPhotoOptional}
                  </span>
                  <span className="text-[11px] text-[var(--muted)] leading-snug">
                    {t.upload.authorPhotoHelper}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={authorPhotoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    if (f.size > 15 * 1024 * 1024) return;
                    setAuthorFileForEditor(f);
                    setIsAuthorEditorOpen(true);
                  }}
                />
                {authorPhotoResult && (
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(authorPhotoResult.previewUrl);
                      setAuthorPhotoResult(null);
                    }}
                    className="text-xs text-[var(--danger)] hover:underline font-medium cursor-pointer"
                  >
                    {lang === 'bn' ? 'মুছুন' : 'Remove'}
                  </button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => authorPhotoInputRef.current?.click()}
                  icon={<Camera className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {authorPhotoResult
                    ? lang === 'bn'
                      ? 'ছবি পরিবর্তন'
                      : 'Change'
                    : lang === 'bn'
                    ? 'ছবি দিন'
                    : 'Add Photo'}
                </Button>
              </div>
            </div>
          </div>

          {/* Edition / Version Linking */}
          <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/40 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <Checkbox
                label={
                  <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[var(--ink)] font-semibold">
                    <Layers className="w-4 h-4 text-[var(--brand)] shrink-0" />
                    <span>{t.upload.editionSectionTitle}</span>
                  </span>
                }
                checked={isEditionMode}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  const checked = e.target.checked;
                  setIsEditionMode(checked);
                  if (!checked) {
                    setParentBook(null);
                    setParentSearchQuery('');
                    setParentSearchResults([]);
                  }
                }}
              />
            </div>

            {isEditionMode && (
              <div className="flex flex-col gap-3 pt-2 border-t border-[var(--line-subtle)] animate-fade-in">
                {parentBook ? (
                  <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--brand)]/35 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 aspect-[2/3] rounded-r-md overflow-hidden shrink-0 book-cover-depth">
                        <BookCoverVisual book={parentBook} size="sm" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-semibold text-[var(--brand)]">
                          {t.editions.newEditionFor(parentBook.title)}
                        </span>
                        <span className="text-sm font-bold text-[var(--ink)] truncate">
                          {parentBook.title}
                        </span>
                        <span className="text-xs text-[var(--muted)] truncate">
                          {parentBook.author}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setParentBook(null);
                        setParentSearchQuery('');
                      }}
                      className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer shrink-0"
                    >
                      {lang === 'bn' ? 'পরিবর্তন' : 'Change'}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={parentSearchQuery}
                        onChange={(e) => setParentSearchQuery(e.target.value)}
                        placeholder={t.editions.searchParentPlaceholder}
                        className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs sm:text-sm text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35"
                      />
                    </div>
                    {parentSearchLoading && (
                      <span className="text-xs text-[var(--muted)]">{t.states.loading}</span>
                    )}
                    {parentSearchResults.length > 0 && (
                      <div className="flex flex-col divide-y divide-[var(--line-subtle)] border border-[var(--line)] rounded-lg bg-[var(--surface)] overflow-hidden">
                        {parentSearchResults.map((candidate) => (
                          <button
                            key={candidate.id}
                            type="button"
                            onClick={() => void selectParentBookForEdition(candidate)}
                            className="p-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 aspect-[2/3] rounded overflow-hidden shrink-0">
                                <BookCoverVisual book={candidate} size="sm" />
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="text-xs font-semibold text-[var(--ink)] truncate">
                                  {candidate.title}
                                </span>
                                <span className="text-[11px] text-[var(--muted)] truncate">
                                  {candidate.author}
                                  {candidate.published_year ? ` · ${formatNumber(candidate.published_year)}` : ''}
                                </span>
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-[var(--brand)] shrink-0">
                              {lang === 'bn' ? 'নির্বাচন' : 'Select'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t.editions.editionNumber}
                    type="number"
                    min={1}
                    max={999}
                    value={editionNumber}
                    onChange={(e) => setEditionNumber(e.target.value)}
                  />
                  <Input
                    label={t.editions.editionLabel}
                    placeholder={t.editions.editionLabelPlaceholder}
                    value={editionLabel}
                    onChange={(e) => setEditionLabel(e.target.value)}
                    maxLength={60}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setShowDescInput((prev) => !prev)}
              aria-expanded={showDescInput}
              className="inline-flex items-center gap-1.5 self-start text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
              <span>{t.upload?.description || 'Overview & Notes (Optional)'}</span>
              {showDescInput ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
            {showDescInput && (
              <div className="animate-fade-in">
                <Textarea
                  label={t.upload?.description || 'Overview & Notes (Optional)'}
                  placeholder={t.upload?.descriptionPlaceholder || 'Brief synopsis, edition details, publication year...'}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                />
              </div>
            )}
          </div>

          {/* Private (Only Me) Toggle — only available to logged-in users */}
          {user && (
            <div className="pt-1">
              <Checkbox
                label={
                  <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[var(--ink)] font-medium">
                    <Lock className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
                    <span>{lang === 'bn' ? 'ব্যক্তিগত রাখুন (শুধু আমি দেখতে পাব)' : 'Make Private (Only Me)'}</span>
                  </span>
                }
                checked={isPrivate}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIsPrivate(e.target.checked)}
              />
            </div>
          )}

          {/* Admin Auto-Approve Checkbox if staff */}
          {isAdminOrMod && (
            <div className="p-3.5 folio-slice-sm bg-amber-500/10">
              <Checkbox
                label={lang === 'bn' ? 'সরাসরি অনুমোদন করুন' : 'Approve immediately'}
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
            <Button
              type="button"
              variant={isResetArmed('upload-reset') ? 'danger' : 'ghost'}
              size="md"
              onClick={() => {
                const hasDirtyData = Boolean(
                  file || title.trim() || author.trim() || coverResult || description.trim() || customOtherCategory.trim()
                );
                if (!hasDirtyData) {
                  handleReset();
                  return;
                }
                triggerResetDoubleClick('upload-reset', () => setIsResetConfirmOpen(true));
              }}
              onDoubleClick={() => {
                const hasDirtyData = Boolean(
                  file || title.trim() || author.trim() || coverResult || description.trim() || customOtherCategory.trim()
                );
                if (!hasDirtyData) return;
                onResetDoubleClick('upload-reset', () => setIsResetConfirmOpen(true));
              }}
              className="whitespace-nowrap shrink-0"
            >
              {isResetArmed('upload-reset')
                ? lang === 'bn'
                  ? 'আবার ক্লিক (রিসেট)'
                  : 'Click again (Reset)'
                : lang === 'bn'
                ? 'রিসেট'
                : 'Reset'}
            </Button>
            <Button type="submit" variant="primary" size="md" loading={isHashing} disabled={!user || isHashing}>
              {!user
                ? (lang === 'bn' ? 'প্রথমে লগইন করুন' : 'Sign In to Upload')
                : matchedSession
                ? (lang === 'bn' ? 'আপলোড চালিয়ে যান' : 'Resume Upload')
                : (t.upload?.uploadBtn || 'Submit for Moderation')}
            </Button>
          </div>
        </form>
      )}

      {/* Step 2, 3 & 4: Continuous Manuscript Book-Writing Stage (Uploading / Interrupted / Completed / Duplicate) */}
      {(step === 'uploading' ||
        step === 'interrupted' ||
        step === 'duplicate' ||
        (step === 'completed' && completedResult)) && (
        <div className="flex flex-col gap-5">
          <BookUploadManuscript
            title={
              step === 'duplicate'
                ? duplicateBook?.title || title || file?.name || 'Book'
                : completedResult?.meta?.title || title || file?.name || 'Book'
            }
            author={
              step === 'duplicate'
                ? duplicateBook?.author || author || ''
                : completedResult?.meta?.author || author || ''
            }
            coverUrl={
              step === 'duplicate'
                ? duplicateBook?.cover_url || activeCoverUrl
                : activeCoverUrl
            }
            uploadedBytes={
              step === 'completed'
                ? totalBytes || completedResult?.size || file?.size || 0
                : uploadedBytes
            }
            totalBytes={
              step === 'duplicate'
                ? duplicateBook?.size_bytes || totalBytes || file?.size || 1
                : totalBytes || completedResult?.size || file?.size || 1
            }
            totalPages={
              (step === 'duplicate' ? duplicateBook?.pages : null) ||
              pdfPageCount ||
              estimatePagesFromSize(totalBytes || file?.size || 1024 * 1024)
            }
            pagesExact={step === 'duplicate' && duplicateBook?.pages ? true : pdfPagesExact}
            phase={phase}
            status={
              step === 'completed'
                ? 'completed'
                : step === 'duplicate'
                ? 'duplicate'
                : step === 'interrupted'
                ? 'interrupted'
                : 'uploading'
            }
            errorMessage={step === 'interrupted' ? uploadError : null}
            onPauseOrCancel={handleCancelUpload}
            onResume={
              phase === 'finalizing' && pendingSessionToken && uploadError
                ? handleRetryComplete
                : () => handleStartUpload()
            }
            onBackToForm={() => setStep('form')}
          />

          {step === 'completed' && completedResult && (
            <div className="p-6 sm:p-7 folio-slice-lg folio-blend flex flex-col items-center text-center gap-5 animate-fade-in">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-display">
                  {t.upload?.successTitle || 'Book Submitted Successfully'}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--muted)] max-w-md mt-1.5">
                  {isAutoApproved
                    ? (lang === 'bn' ? 'বইটি অনুমোদিত হয়ে লাইব্রেরিতে যুক্ত হয়েছে।' : 'Book has been approved and added to the library.')
                    : (t.upload?.successPendingDesc || 'Your book has been received and queued for review.')}
                </p>
              </div>

              <div className="w-full max-w-md p-4 rounded-xl bg-[var(--surface-subtle)]/65 flex items-center gap-4 text-left">
                <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect shrink-0">
                  <BookCoverVisual
                    book={{
                      title: completedResult.meta?.title || completedResult.name,
                      author: completedResult.meta?.author || 'Unknown',
                      category: completedResult.meta?.category || 'General',
                      cover_url: activeCoverUrl,
                      language: 'en',
                      pages: pdfPageCount,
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
                    {pdfPageCount ? ` · ${formatNumber(pdfPageCount)} ${lang === 'bn' ? 'পৃষ্ঠা' : 'p.'}` : ''}
                  </span>
                  <span className="text-xs mt-1 font-semibold text-[var(--ok)]">
                    {isAutoApproved || completedResult.status === 'approved'
                      ? (lang === 'bn' ? 'ক্যাটালগে উন্মুক্ত' : 'Live in Catalog')
                      : (lang === 'bn' ? 'পর্যালোচনার জন্য অপেক্ষমাণ' : 'Awaiting Editorial Review')}
                  </span>
                </div>
              </div>

              {coverUploadError && coverResult && !uploadedCoverUrl && (
                <div
                  role="alert"
                  className="w-full max-w-md px-3.5 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between gap-3 text-left"
                >
                  <span>{coverUploadError}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={retryingCoverUpload}
                    onClick={handleRetryCoverUpload}
                  >
                    {lang === 'bn' ? 'আবার চেষ্টা' : 'Retry Cover'}
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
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

          {step === 'duplicate' && (
            <div className="p-6 sm:p-7 folio-slice-lg folio-blend flex flex-col items-center text-center gap-5 animate-fade-in">
              <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-display">
                {t.upload?.duplicateError || (lang === 'bn' ? 'এই বইটি ইতোমধ্যে লাইব্রেরিতে আছে।' : 'Already in catalog.')}
              </h2>

              {duplicateBook && (
                <div className="w-full max-w-md p-4 rounded-xl bg-[var(--surface-subtle)]/65 flex items-center gap-4 text-left">
                  <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect shrink-0">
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

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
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
          setUploadedCoverUrl(null);
          setCoverUploadError(null);
          setFormErrors((prev) => {
            const next = { ...prev };
            delete next.cover;
            return next;
          });
          setIsCoverEditorOpen(false);
        }}
      />

      {/* Optional Author Portrait Crop Modal */}
      <ImageEditorModal
        isOpen={isAuthorEditorOpen}
        mode="avatar"
        initialImageFile={authorFileForEditor ?? authorPhotoResult?.file ?? null}
        onClose={() => setIsAuthorEditorOpen(false)}
        onApply={(r) => {
          if (authorPhotoResult?.previewUrl) URL.revokeObjectURL(authorPhotoResult.previewUrl);
          setAuthorPhotoResult(r);
          setIsAuthorEditorOpen(false);
        }}
      />

      <ConfirmWarningModal
        isOpen={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        onConfirm={() => {
          handleReset();
          setIsResetConfirmOpen(false);
        }}
        title={lang === 'bn' ? 'ফর্মের সব তথ্য মুছে ফেলবেন?' : 'Clear all upload fields?'}
        description={
          lang === 'bn'
            ? 'নির্বাচিত পিডিএফ, কভার ছবি ও লেখা তথ্যগুলো মুছে ফেলা হবে।'
            : 'Selected PDF file, cover image, and entered book details will be cleared.'
        }
        confirmLabel={lang === 'bn' ? 'হ্যাঁ, সব মুছুন' : 'Yes, Reset Form'}
        tone="warning"
      />
    </div>
  );
};
