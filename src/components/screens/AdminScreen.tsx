/**
 * OpenShelf - Admin & Editorial Screen
 * Catalog review queue, book request fulfillment, category taxonomy, user roles & settings
 * Mobile-first, multilingual support (English & Bengali), paper & forest ink aesthetics
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Book, Report, AdminStats, BookRequest, Category, Profile, SiteSettings } from '../../types';
import {
  supabase,
  getPendingBooks,
  getReports,
  getAdminStats,
  getTopRequests,
  fulfillBookRequest,
  rejectBookRequest,
  adminGetAllCategories,
  adminCreateCategory,
  adminUpdateCategory,
  adminGetAllUsers,
  adminBanUser,
  adminUnbanUser,
  getSiteSettings,
  adminUpdateSiteSetting,
  adminUpdateSiteSettingsBatch,
  searchBooks,
  adminExportCatalogBackup,
  adminResolveReport,
} from '../../api/supabase';
import { emitBooksChanged, invalidate } from '../../api/cache';
import {
  adminApproveBook,
  adminRejectBook,
  adminDeleteBook,
  setBookVisibility,
  requestPdfTicket,
} from '../../api/worker';
import { clearPdfCacheForBook } from '../../utils/pdfCache';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { Pagination } from '../ui/Pagination';
import { EmptyState, BookOpeningLoader } from '../ui/States';
import { BookCoverVisual } from '../ui/BookCard';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import {
  ArrowUp,
  Ban,
  BookOpen,
  CheckCircle2,
  Download,
  Flag,
  Folder,
  Globe,
  Lock,
  Plus,
  Power,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';

type AdminTab = 'approvals' | 'catalog' | 'requests' | 'categories' | 'users' | 'settings' | 'reports';

const ADMIN_PAGE_SIZE = 20;

export const AdminScreen: React.FC = () => {
  const { user, token, isLoading: authLoading, isAdminOrMod, openAuthModal } = useAuth();
  const { t, lang, formatNumber, formatFileSize } = useI18n();
  const { config, refreshSiteSettings } = useAppConfig();
  const isAdmin = user?.role === 'admin';
  const loadSeqRef = useRef(0);

  const [activeTab, setActiveTab] = useState<AdminTab>('approvals');
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Approvals state
  const [pendingBooks, setPendingBooks] = useState<Book[]>([]);
  const [approvalsPage, setApprovalsPage] = useState(1);
  const [approvalsHasMore, setApprovalsHasMore] = useState(false);
  const [rejectingBook, setRejectingBook] = useState<Book | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [visibilityUpdatingId, setVisibilityUpdatingId] = useState<string | null>(null);

  // Catalog management state (all books: public, private, approved, rejected)
  const [catalogBooks, setCatalogBooks] = useState<Book[]>([]);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogHasMore, setCatalogHasMore] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [debouncedCatalogQuery, setDebouncedCatalogQuery] = useState('');

  // Requests state
  const [bookRequests, setBookRequests] = useState<BookRequest[]>([]);
  const [requestsPage, setRequestsPage] = useState(1);
  const [requestsHasMore, setRequestsHasMore] = useState(false);
  const [fulfillingReq, setFulfillingReq] = useState<BookRequest | null>(null);
  const [rejectingReq, setRejectingReq] = useState<BookRequest | null>(null);
  const [reqRejectReason, setReqRejectReason] = useState('');
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [searchedBooks, setSearchedBooks] = useState<Book[]>([]);
  const [selectedBookForFulfill, setSelectedBookForFulfill] = useState<string>('');

  // Categories state
  const [categories, setCategories] = useState<Category[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatKind, setNewCatKind] = useState<string>('general');
  const [newCatParent, setNewCatParent] = useState<string>('');
  const [creatingCat, setCreatingCat] = useState(false);

  // Users & Settings state
  const [usersList, setUsersList] = useState<Profile[]>([]);
  const [usersPage, setUsersPage] = useState(1);
  const [usersHasMore, setUsersHasMore] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [debouncedUserQuery, setDebouncedUserQuery] = useState('');
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [brandNameInput, setBrandNameInput] = useState('OpenShelf');
  const [brandTaglineInput, setBrandTaglineInput] = useState('');
  const [brandLogoInput, setBrandLogoInput] = useState('');
  const [brandHideTitle, setBrandHideTitle] = useState(false);
  const [brandSaving, setBrandSaving] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const brandLogoFileInputRef = useRef<HTMLInputElement | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [reportsPage, setReportsPage] = useState(1);
  const [reportsHasMore, setReportsHasMore] = useState(false);
  const [actionInProgress, setActionInProgress] = useState(false);
  type AdminConfirmAction =
    | { kind: 'approve'; book: Book }
    | { kind: 'visibility'; book: Book }
    | { kind: 'category_active'; cat: Category }
    | { kind: 'user_ban'; targetUser: Profile }
    | { kind: 'setting'; key: keyof SiteSettings }
    | { kind: 'resolve_report'; rep: Report };
  const [pendingAdminConfirm, setPendingAdminConfirm] = useState<AdminConfirmAction | null>(null);
  const {
    isArmed,
    trigger: triggerDouble,
    onDoubleClick: onDoubleTrigger,
  } = useDoubleClickConfirm();

  const showToast = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3500);
  };

  const showError = (msg: string) => {
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(null), 4000);
  };

  const handleDownloadPendingFile = async (book: Book) => {
    if (!token) return;
    try {
      const turnstileToken = config.turnstile_download
        ? await getTurnstileToken('download', config.turnstile_sitekey)
        : '';
      const ticket = await requestPdfTicket(book.id, 'download', token, turnstileToken);
      const link = document.createElement('a');
      link.href = ticket.url;
      link.download = `${ticket.title || book.title}.pdf`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ফাইল ডাউনলোড করতে সমস্যা হয়েছে।' : 'Could not download file.'
        )
      );
    }
  };

  const handleToggleVisibility = async (book: Book) => {
    if (!token || visibilityUpdatingId) return;
    const nextPrivate = !book.is_private;
    setVisibilityUpdatingId(book.id);
    try {
      const res = await setBookVisibility(book.id, nextPrivate, token);
      const resolvedPrivate = typeof res?.is_private === 'boolean' ? res.is_private : nextPrivate;
      setPendingBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, is_private: resolvedPrivate } : b))
      );
      setCatalogBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, is_private: resolvedPrivate } : b))
      );
      showToast(
        resolvedPrivate
          ? lang === 'bn'
            ? `"${book.title}" ব্যক্তিগত করা হয়েছে।`
            : `"${book.title}" set to Private.`
          : lang === 'bn'
          ? `"${book.title}" পাবলিক করা হয়েছে।`
          : `"${book.title}" set to Public.`
      );
      emitBooksChanged();
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'দৃশ্যমানতা পরিবর্তন ব্যর্থ হয়েছে।' : 'Could not update visibility.'
        )
      );
    } finally {
      setVisibilityUpdatingId(null);
    }
  };

  const handleConfirmDeleteBook = async () => {
    if (!token || !deletingBook || !isAdmin) return;
    const target = deletingBook;
    setActionInProgress(true);
    try {
      const res = await adminDeleteBook(target.id, token);
      if (res && res.deleted === false) {
        throw new Error('Delete did not complete.');
      }
      setPendingBooks((prev) => prev.filter((b) => b.id !== target.id));
      setCatalogBooks((prev) => prev.filter((b) => b.id !== target.id));
      await clearPdfCacheForBook(target.id, target.sha256);
      showToast(
        lang === 'bn'
          ? `"${target.title}" স্থায়ীভাবে মুছে ফেলা হয়েছে।`
          : `"${target.title}" was permanently deleted.`
      );
      setDeletingBook(null);
      emitBooksChanged();
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'স্থায়ীভাবে মোছা যায়নি।' : 'Permanent delete failed.'
        )
      );
    } finally {
      setActionInProgress(false);
    }
  };

  useEffect(() => {
    if (catalogQuery === debouncedCatalogQuery) return;
    const timer = setTimeout(() => {
      setDebouncedCatalogQuery(catalogQuery);
      setCatalogPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [catalogQuery, debouncedCatalogQuery]);

  useEffect(() => {
    if (userSearchQuery === debouncedUserQuery) return;
    const timer = setTimeout(() => {
      setDebouncedUserQuery(userSearchQuery);
      setUsersPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [userSearchQuery, debouncedUserQuery]);

  const loadData = useCallback(async (tab: AdminTab) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      if (tab === 'approvals') {
        const offset = (approvalsPage - 1) * ADMIN_PAGE_SIZE;
        const books = await getPendingBooks({ limit: ADMIN_PAGE_SIZE + 1, offset });
        if (seq !== loadSeqRef.current) return;
        setPendingBooks(books.slice(0, ADMIN_PAGE_SIZE));
        setApprovalsHasMore(books.length > ADMIN_PAGE_SIZE);
      } else if (tab === 'catalog') {
        const offset = (catalogPage - 1) * ADMIN_PAGE_SIZE;
        let query = supabase
          .from('books')
          .select('id, title, author, category, size_bytes, sha256, cover_url, status, is_private, download_count, created_at')
          .order('created_at', { ascending: false })
          .range(offset, offset + ADMIN_PAGE_SIZE);
        const safeQ = debouncedCatalogQuery.trim().replace(/[%,()\\*'"`]/g, ' ').trim();
        if (safeQ) {
          query = query.or(`title.ilike.%${safeQ}%,author.ilike.%${safeQ}%`);
        }
        const { data, error } = await query;
        if (error) throw error;
        if (seq !== loadSeqRef.current) return;
        const rows = (data || []) as unknown as Book[];
        setCatalogBooks(rows.slice(0, ADMIN_PAGE_SIZE));
        setCatalogHasMore(rows.length > ADMIN_PAGE_SIZE);
      } else if (tab === 'requests') {
        const offset = (requestsPage - 1) * ADMIN_PAGE_SIZE;
        const reqs = await getTopRequests({
          status: 'open',
          sort: 'votes',
          limit: ADMIN_PAGE_SIZE + 1,
          offset,
        });
        if (seq !== loadSeqRef.current) return;
        setBookRequests(reqs.slice(0, ADMIN_PAGE_SIZE));
        setRequestsHasMore(reqs.length > ADMIN_PAGE_SIZE);
      } else if (tab === 'categories') {
        const cats = await adminGetAllCategories();
        if (seq !== loadSeqRef.current) return;
        setCategories(cats);
      } else if (tab === 'users') {
        const offset = (usersPage - 1) * ADMIN_PAGE_SIZE;
        const users = await adminGetAllUsers({
          limit: ADMIN_PAGE_SIZE + 1,
          offset,
          q: debouncedUserQuery,
        });
        if (seq !== loadSeqRef.current) return;
        setUsersList(users.slice(0, ADMIN_PAGE_SIZE));
        setUsersHasMore(users.length > ADMIN_PAGE_SIZE);
      } else if (tab === 'settings') {
        const [settingsData, statsData] = await Promise.all([
          getSiteSettings(),
          getAdminStats(),
        ]);
        if (seq !== loadSeqRef.current) return;
        setSettings(settingsData);
        setBrandNameInput(settingsData.site_name || 'OpenShelf');
        setBrandTaglineInput(settingsData.site_tagline || '');
        setBrandLogoInput(settingsData.site_logo_url || '');
        setBrandHideTitle(Boolean(settingsData.site_hide_title));
        setStats(statsData);
      } else if (tab === 'reports') {
        const offset = (reportsPage - 1) * ADMIN_PAGE_SIZE;
        const reps = await getReports({ limit: ADMIN_PAGE_SIZE + 1, offset });
        if (seq !== loadSeqRef.current) return;
        setReports(reps.slice(0, ADMIN_PAGE_SIZE));
        setReportsHasMore(reps.length > ADMIN_PAGE_SIZE);
      }
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      console.error('Admin data fetch error:', err);
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ডাটা লোড করতে সমস্যা হয়েছে।' : 'Failed to load moderation data.'
        )
      );
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [approvalsPage, catalogPage, requestsPage, usersPage, reportsPage, debouncedCatalogQuery, debouncedUserQuery, lang]);

  useEffect(() => {
    if (!authLoading && isAdminOrMod) {
      loadData(activeTab);
    }
  }, [authLoading, activeTab, isAdminOrMod, loadData]);

  // Actions: Approvals
  const handleApprove = async (book: Book) => {
    if (!token) return;
    setActionInProgress(true);
    try {
      await adminApproveBook(book.id, token);
      setPendingBooks((prev) => prev.filter((b) => b.id !== book.id));
      showToast(lang === 'bn' ? `"${book.title}" অনুমোদিত হয়েছে।` : `"${book.title}" has been approved.`);
      emitBooksChanged();
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'অনুমোদন ব্যর্থ হয়েছে।' : 'Approval failed.'
        )
      );
    } finally {
      setActionInProgress(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !rejectingBook || !rejectReason.trim()) return;
    setActionInProgress(true);
    try {
      await adminRejectBook(rejectingBook.id, rejectReason.trim(), token);
      setPendingBooks((prev) => prev.filter((b) => b.id !== rejectingBook.id));
      showToast(lang === 'bn' ? `"${rejectingBook.title}" প্রত্যাখ্যান করা হয়েছে।` : `"${rejectingBook.title}" was declined.`);
      setRejectingBook(null);
      setRejectReason('');
      emitBooksChanged();
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'প্রত্যাখ্যান ব্যর্থ হয়েছে।' : 'Action failed.'
        )
      );
    } finally {
      setActionInProgress(false);
    }
  };

  // Actions: Requests
  useEffect(() => {
    if (!bookSearchQuery.trim()) {
      setSearchedBooks([]);
      return;
    }
    const timer = setTimeout(() => {
      searchBooks({ q: bookSearchQuery, limit: 5 })
        .then(setSearchedBooks)
        .catch(console.warn);
    }, 300);
    return () => clearTimeout(timer);
  }, [bookSearchQuery]);

  const handleConfirmFulfill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfillingReq || !selectedBookForFulfill) return;
    setActionInProgress(true);
    try {
      await fulfillBookRequest(fulfillingReq.id, selectedBookForFulfill);
      setBookRequests((prev) => prev.filter((r) => r.id !== fulfillingReq.id));
      showToast(lang === 'bn' ? 'বইটি সফলভাবে চাহিদার সাথে যুক্ত করা হয়েছে।' : 'Request fulfilled with catalog book.');
      setFulfillingReq(null);
      setSelectedBookForFulfill('');
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'চাহিদা পূরণ ব্যর্থ হয়েছে।' : 'Fulfillment failed.'
        )
      );
    } finally {
      setActionInProgress(false);
    }
  };

  const handleConfirmRejectRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingReq || !reqRejectReason.trim()) return;
    setActionInProgress(true);
    try {
      await rejectBookRequest(rejectingReq.id, reqRejectReason.trim());
      setBookRequests((prev) => prev.filter((r) => r.id !== rejectingReq.id));
      showToast(lang === 'bn' ? 'অনুরোধটি বাতিল করা হয়েছে।' : 'Request rejected.');
      setRejectingReq(null);
      setReqRejectReason('');
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'বাতিল ব্যর্থ হয়েছে।' : 'Rejection failed.'
        )
      );
    } finally {
      setActionInProgress(false);
    }
  };

  // Actions: Categories
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setCreatingCat(true);
    const generatedSlug =
      newCatSlug.trim() ||
      newCatName.toLowerCase().replace(/[^a-z0-9]/g, '-') ||
      `cat-${Date.now()}`;

    try {
      await adminCreateCategory({
        name: newCatName.trim(),
        slug: generatedSlug,
        kind: newCatKind,
        parent_id: newCatParent ? Number(newCatParent) : undefined,
      });
      showToast(lang === 'bn' ? 'নতুন ক্যাটাগরি তৈরি হয়েছে।' : 'Category created successfully.');
      setNewCatName('');
      setNewCatSlug('');
      setNewCatParent('');
      const updated = await adminGetAllCategories();
      setCategories(updated);
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ক্যাটাগরি তৈরি করা যায়নি।' : 'Could not create category.'
        )
      );
    } finally {
      setCreatingCat(false);
    }
  };

  const handleToggleCategoryActive = async (cat: Category) => {
    if (!cat.id) return;
    try {
      await adminUpdateCategory(cat.id, { is_active: !cat.is_active });
      setCategories((prev) =>
        prev.map((c) => (c.id === cat.id ? { ...c, is_active: !cat.is_active } : c))
      );
      showToast(lang === 'bn' ? `"${cat.name}" এর সক্রিয়তা পরিবর্তন হয়েছে।` : `"${cat.name}" status updated.`);
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ক্যাটাগরি আপডেট করা যায়নি।' : 'Category update failed.'
        )
      );
    }
  };

  // Actions: Users & Settings
  const handleToggleUserBan = async (targetUser: Profile) => {
    if (targetUser.id === user?.id) {
      showError(lang === 'bn' ? 'নিজের অ্যাকাউন্ট ব্যান করা সম্ভব নয়।' : 'You cannot ban your own account.');
      return;
    }
    try {
      if (targetUser.banned) {
        await adminUnbanUser(targetUser.id);
        showToast(lang === 'bn' ? `"${targetUser.display_name}" আনব্যান করা হয়েছে।` : `"${targetUser.display_name}" has been unbanned.`);
      } else {
        await adminBanUser(targetUser.id, 'Staff action');
        showToast(lang === 'bn' ? `"${targetUser.display_name}" ব্যান করা হয়েছে।` : `"${targetUser.display_name}" has been banned.`);
      }
      setUsersList((prev) =>
        prev.map((u) => (u.id === targetUser.id ? { ...u, banned: !targetUser.banned } : u))
      );
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ইউজার স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।' : 'User status update failed.'
        )
      );
    }
  };

  const settingLabelMap: Record<string, { bn: string; en: string }> = {
    registration_open: { bn: 'নিবন্ধন', en: 'Public Registration' },
    uploads_enabled: { bn: 'বই আপলোড', en: 'Community Uploads' },
    reviews_enabled: { bn: 'রিভিউ ও রেটিং', en: 'Reviews & Ratings' },
    maintenance_mode: { bn: 'মেইনটেন্যান্স মোড', en: 'Maintenance Mode' },
  };

  const handleToggleSetting = async (key: keyof SiteSettings) => {
    if (!settings) return;
    const newVal = !settings[key];
    try {
      await adminUpdateSiteSetting(key, newVal);
      invalidate('site_settings');
      setSettings((prev) => (prev ? { ...prev, [key]: newVal } : null));
      const labelObj = settingLabelMap[String(key)];
      const labelText = labelObj ? labelObj[lang] : (lang === 'bn' ? 'সেটিংস' : 'Setting');
      showToast(
        lang === 'bn'
          ? `${labelText} ${newVal ? 'চালু' : 'বন্ধ'} করা হয়েছে।`
          : `${labelText} updated.`
      );
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'সেটিংস আপডেট ব্যর্থ।' : 'Settings update failed.'
        )
      );
    }
  };

  const handleUploadBrandLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    if (!file.type.startsWith('image/')) {
      showError(lang === 'bn' ? 'সঠিক ইমেজ ফাইল নির্বাচন করুন।' : 'Please choose an image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showError(lang === 'bn' ? 'লোগো ফাইল ২ MB-এর কম হতে হবে।' : 'Logo file must be under 2 MB.');
      return;
    }

    setLogoUploading(true);
    try {
      const extRaw = file.name.split('.').pop()?.toLowerCase() || '';
      const safeExt = ['png', 'webp', 'jpg', 'jpeg', 'avif'].includes(extRaw) ? extRaw : 'png';
      const filePath = `${user.id}/brand_logo_${Date.now()}.${safeExt}`;

      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, {
          upsert: true,
          cacheControl: '31536000',
          contentType: file.type,
        });

      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
      setBrandLogoInput(urlData.publicUrl);
      showToast(
        lang === 'bn'
          ? 'লোগো আপলোড হয়েছে। এখন ব্র্যান্ডিং সেভ করুন।'
          : 'Logo uploaded. Save branding to apply it to the top bar.'
      );
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'লোগো আপলোড ব্যর্থ হয়েছে।' : 'Failed to upload brand logo.'
        )
      );
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanName = brandNameInput.trim() || 'OpenShelf';
    const cleanLogo = brandLogoInput.trim() || null;
    const cleanTagline = brandTaglineInput.trim();
    const hideTitle = Boolean(brandHideTitle && cleanLogo);

    setBrandSaving(true);
    try {
      await adminUpdateSiteSettingsBatch([
        { key: 'site_name', value: cleanName, description: 'Top nav brand title', is_public: true },
        { key: 'site_logo_url', value: cleanLogo, description: 'Top nav logo URL', is_public: true },
        { key: 'site_tagline', value: cleanTagline, description: 'Top nav subtitle', is_public: true },
        { key: 'site_hide_title', value: hideTitle, description: 'Hide title beside logo', is_public: true },
      ]);
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              site_name: cleanName,
              site_logo_url: cleanLogo,
              site_tagline: cleanTagline,
              site_hide_title: hideTitle,
            }
          : null
      );
      await refreshSiteSettings();
      showToast(
        lang === 'bn' ? 'টপ ন্যাভ ব্র্যান্ডিং আপডেট হয়েছে।' : 'Top nav branding updated.'
      );
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ব্র্যান্ডিং সেভ ব্যর্থ হয়েছে।' : 'Failed to save branding.'
        )
      );
    } finally {
      setBrandSaving(false);
    }
  };

  const handleExecutePendingConfirm = async () => {
    if (!pendingAdminConfirm) return;
    if (pendingAdminConfirm.kind === 'approve') {
      await handleApprove(pendingAdminConfirm.book);
    } else if (pendingAdminConfirm.kind === 'visibility') {
      await handleToggleVisibility(pendingAdminConfirm.book);
    } else if (pendingAdminConfirm.kind === 'category_active') {
      await handleToggleCategoryActive(pendingAdminConfirm.cat);
    } else if (pendingAdminConfirm.kind === 'user_ban') {
      await handleToggleUserBan(pendingAdminConfirm.targetUser);
    } else if (pendingAdminConfirm.kind === 'setting') {
      await handleToggleSetting(pendingAdminConfirm.key);
    } else if (pendingAdminConfirm.kind === 'resolve_report') {
      const rep = pendingAdminConfirm.rep;
      setActionInProgress(true);
      try {
        await adminResolveReport(rep.id, 'resolved');
        setReports((prev) => prev.filter((r) => r.id !== rep.id));
        showToast(lang === 'bn' ? 'রিপোর্ট নিষ্পন্ন হয়েছে।' : 'Report marked as resolved.');
      } catch (err: any) {
        showError(
          toUserFriendlyError(
            err,
            lang,
            lang === 'bn' ? 'রিপোর্ট নিষ্পন্ন ব্যর্থ হয়েছে।' : 'Failed to resolve report.'
          )
        );
      } finally {
        setActionInProgress(false);
      }
    }
    setPendingAdminConfirm(null);
  };

  const [exportingBackup, setExportingBackup] = useState(false);

  const handleDownloadBackup = async () => {
    setExportingBackup(true);
    try {
      const backupData = await adminExportCatalogBackup();
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `openshelf-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(lang === 'bn' ? 'ব্যাকআপ ফাইল সফলভাবে ডাউনলোড হয়েছে।' : 'Backup downloaded successfully.');
    } catch (err: any) {
      showError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ব্যাকআপ ডাউনলোড ব্যর্থ হয়েছে।' : 'Backup generation failed.'
        )
      );
    } finally {
      setExportingBackup(false);
    }
  };

  if (authLoading && !user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 flex justify-center">
        <BookOpeningLoader size="md" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <div className="w-16 h-16 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0 0v2m0-2h2m-2 0H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-[var(--ink)] font-serif">
          {lang === 'bn' ? 'লগইন আবশ্যক' : 'Sign In Required'}
        </h2>
        <Button variant="primary" size="md" onClick={() => openAuthModal('signin')}>
          {lang === 'bn' ? 'লগইন করুন' : 'Sign In'}
        </Button>
      </div>
    );
  }

  if (!isAdminOrMod) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <div className="w-16 h-16 rounded-full bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-[var(--ink)] font-serif">
          {lang === 'bn' ? 'প্রবেশাধিকার সংরক্ষিত' : 'Staff Access Only'}
        </h2>
        <Button variant="secondary" size="md" onClick={() => { window.location.hash = '#/'; }}>
          {lang === 'bn' ? 'হোমে ফিরে যান' : 'Return to Home'}
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Toast Notification */}
      {successMsg && (
        <div role="status" className="fixed top-20 right-4 sm:right-8 z-50 bg-[var(--brand)] text-[var(--brand-ink)] px-5 py-2.5 rounded-full shadow-lg text-sm font-medium animate-toast-in">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="fixed top-20 right-4 sm:right-8 z-50 bg-red-600 text-white px-5 py-2.5 rounded-full shadow-lg text-sm font-medium animate-toast-in">
          {errorMsg}
        </div>
      )}

      {/* Header & Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-[var(--line-subtle)]">
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink)] tracking-tight font-display">
          {t.admin?.title || 'Moderation'}
        </h1>

        {/* Tab switcher (Icon-first click-to-show) */}
        <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)]/85 rounded-full overflow-x-auto max-w-full select-none no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('approvals')}
            title={t.admin?.pendingQueue || 'Approvals'}
            aria-label={t.admin?.pendingQueue || 'Approvals'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'approvals'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={CheckCircle2} motion="pop" hoverOnly={activeTab !== 'approvals'} className="w-4 h-4 shrink-0" />
            {activeTab === 'approvals' && (
              <span className="ml-1.5 animate-fade-in">
                {t.admin?.pendingQueue || 'Approvals'} {pendingBooks.length > 0 && `(${pendingBooks.length})`}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            title={lang === 'bn' ? 'সব বই' : 'All Books'}
            aria-label={lang === 'bn' ? 'সব বই' : 'All Books'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'catalog'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly={activeTab !== 'catalog'} className="w-4 h-4 shrink-0" />
            {activeTab === 'catalog' && (
              <span className="ml-1.5 animate-fade-in">{lang === 'bn' ? 'সব বই' : 'All Books'}</span>
            )}
          </button>
          <a
            href="#/upload"
            title={lang === 'bn' ? 'আপলোড' : 'Upload'}
            aria-label={lang === 'bn' ? 'আপলোড' : 'Upload'}
            className="group min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm font-medium rounded-full text-[var(--muted)] hover:text-[var(--ink)] transition-colors whitespace-nowrap flex items-center justify-center shrink-0"
          >
            <AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-4 h-4 shrink-0" />
          </a>
          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            title={lang === 'bn' ? 'চাহিদা' : 'Requests'}
            aria-label={lang === 'bn' ? 'চাহিদা' : 'Requests'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'requests'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={ArrowUp} motion="bounce" hoverOnly={activeTab !== 'requests'} className="w-4 h-4 shrink-0" />
            {activeTab === 'requests' && (
              <span className="ml-1.5 animate-fade-in">{lang === 'bn' ? 'চাহিদা' : 'Requests'}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            title={lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
            aria-label={lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'categories'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={Folder} motion="float" hoverOnly={activeTab !== 'categories'} className="w-4 h-4 shrink-0" />
            {activeTab === 'categories' && (
              <span className="ml-1.5 animate-fade-in">{lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            title={lang === 'bn' ? 'পাঠক' : 'Readers'}
            aria-label={lang === 'bn' ? 'পাঠক' : 'Readers'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'users'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={Users} motion="pop" hoverOnly={activeTab !== 'users'} className="w-4 h-4 shrink-0" />
            {activeTab === 'users' && (
              <span className="ml-1.5 animate-fade-in">{lang === 'bn' ? 'পাঠক' : 'Readers'}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            title={t.admin?.statistics || 'Metrics & Settings'}
            aria-label={t.admin?.statistics || 'Metrics & Settings'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'settings'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={Settings} motion="wiggle" hoverOnly={activeTab !== 'settings'} className="w-4 h-4 shrink-0" />
            {activeTab === 'settings' && (
              <span className="ml-1.5 animate-fade-in">{t.admin?.statistics || 'Metrics & Settings'}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            title={t.admin?.reportsQueue || 'Reports'}
            aria-label={t.admin?.reportsQueue || 'Reports'}
            className={`group min-h-[38px] py-1.5 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap flex items-center justify-center cursor-pointer shrink-0 ${
              activeTab === 'reports'
                ? 'px-3.5 bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon icon={Flag} motion="wiggle" hoverOnly={activeTab !== 'reports'} className="w-4 h-4 shrink-0" />
            {activeTab === 'reports' && (
              <span className="ml-1.5 animate-fade-in">{t.admin?.reportsQueue || 'Reports'}</span>
            )}
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      {loading ? (
        <div className="relative py-4 animate-fade-in">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 opacity-35" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-xl bg-[var(--surface-subtle)]/70 shimmer-paper" />
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="p-8 rounded-full folio-halo">
              <BookOpeningLoader size="md" />
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* TAB 1: Approvals Queue */}
          {activeTab === 'approvals' && (
            <div className="flex flex-col gap-4">
              {pendingBooks.length === 0 ? (
                <EmptyState
                  title={t.admin?.noPending || 'Queue is clear'}
                />
              ) : (
                <div className="divide-y divide-[var(--line-subtle)]">
                  {pendingBooks.map((book) => (
                    <div
                      key={book.id}
                      className="py-4 px-2 -mx-2 rounded-xl hover:bg-[var(--surface-subtle)]/45 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <div className="w-12 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect shrink-0">
                          <BookCoverVisual book={book} size="sm" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs text-amber-700 dark:text-amber-400 font-semibold">
                              {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending Review'}
                            </span>
                            {book.is_private && (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 text-xs font-semibold">
                                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{t.book.privateBadge}</span>
                              </span>
                            )}
                          </div>
                          <h3 className="text-base font-bold text-[var(--ink)] truncate font-display">
                            {book.title}
                          </h3>
                          <p className="text-xs text-[var(--muted)] mt-0.5">
                            {book.author} · {book.category}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-1.5 tabular-nums">
                            <span>{formatFileSize(book.size_bytes || 0)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 pt-2 md:pt-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleDownloadPendingFile(book)}
                          title={lang === 'bn' ? 'ফাইল ডাউনলোড' : 'Download File'}
                          aria-label={lang === 'bn' ? 'ফাইল ডাউনলোড' : 'Download File'}
                          className="w-9 h-9 rounded-full bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-[var(--brand)] inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4 shrink-0" />
                        </button>
                        {(() => {
                          const visArmed = isArmed(`adm-app-vis-${book.id}`);
                          const appArmed = isArmed(`adm-app-ok-${book.id}`);
                          const rejArmed = isArmed(`adm-app-rej-${book.id}`);
                          const delArmed = isArmed(`adm-app-del-${book.id}`);
                          return (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(visibilityUpdatingId)}
                                onClick={() => triggerDouble(`adm-app-vis-${book.id}`, () => setPendingAdminConfirm({ kind: 'visibility', book }))}
                                onDoubleClick={() => onDoubleTrigger(`adm-app-vis-${book.id}`, () => setPendingAdminConfirm({ kind: 'visibility', book }))}
                                title={
                                  book.is_private
                                    ? lang === 'bn'
                                      ? 'পাবলিক করতে ডাবল ক্লিক'
                                      : 'Double-click to make public'
                                    : lang === 'bn'
                                    ? 'ব্যক্তিগত করতে ডাবল ক্লিক'
                                    : 'Double-click to make private'
                                }
                                className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                  visArmed
                                    ? 'px-3 bg-amber-500 text-stone-950 shadow-xs'
                                    : 'w-9 bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-[var(--brand)]'
                                }`}
                              >
                                {book.is_private ? (
                                  <Globe className={`w-4 h-4 shrink-0 ${visArmed ? '' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                ) : (
                                  <Lock className={`w-4 h-4 shrink-0 ${visArmed ? '' : 'text-amber-600 dark:text-amber-400'}`} />
                                )}
                                {visArmed && (
                                  <span className="ml-1.5 animate-fade-in">
                                    {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={actionInProgress}
                                onClick={() => triggerDouble(`adm-app-ok-${book.id}`, () => setPendingAdminConfirm({ kind: 'approve', book }))}
                                onDoubleClick={() => onDoubleTrigger(`adm-app-ok-${book.id}`, () => setPendingAdminConfirm({ kind: 'approve', book }))}
                                title={lang === 'bn' ? 'অনুমোদন করতে ডাবল ক্লিক' : 'Double-click to approve'}
                                aria-label={t.admin?.approve || 'Approve'}
                                className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                  appArmed
                                    ? 'px-3 bg-emerald-600 text-white shadow-xs'
                                    : 'w-9 bg-[var(--brand)]/15 text-[var(--brand)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)]'
                                }`}
                              >
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                {appArmed && (
                                  <span className="ml-1.5 animate-fade-in">
                                    {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={actionInProgress}
                                onClick={() =>
                                  triggerDouble(`adm-app-rej-${book.id}`, () => {
                                    setRejectingBook(book);
                                    setRejectReason('');
                                  })
                                }
                                onDoubleClick={() =>
                                  onDoubleTrigger(`adm-app-rej-${book.id}`, () => {
                                    setRejectingBook(book);
                                    setRejectReason('');
                                  })
                                }
                                title={lang === 'bn' ? 'প্রত্যাখ্যান করতে ডাবল ক্লিক' : 'Double-click to decline'}
                                aria-label={t.admin?.reject || 'Decline'}
                                className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                  rejArmed
                                    ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                    : 'w-9 bg-[var(--danger-bg)]/80 text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white'
                                }`}
                              >
                                <XCircle className="w-4 h-4 shrink-0" />
                                {rejArmed && (
                                  <span className="ml-1.5 animate-fade-in">
                                    {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                  </span>
                                )}
                              </button>

                              {isAdmin && (
                                <button
                                  type="button"
                                  disabled={actionInProgress}
                                  onClick={() => triggerDouble(`adm-app-del-${book.id}`, () => setDeletingBook(book))}
                                  onDoubleClick={() => onDoubleTrigger(`adm-app-del-${book.id}`, () => setDeletingBook(book))}
                                  title={lang === 'bn' ? 'স্থায়ীভাবে মুছতে ডাবল ক্লিক' : 'Double-click to permanently delete'}
                                  aria-label={lang === 'bn' ? 'স্থায়ী মুছুন' : 'Delete'}
                                  className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                    delArmed
                                      ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                      : 'w-9 bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                                  }`}
                                >
                                  <Trash2 className="w-4 h-4 shrink-0" />
                                  {delArmed && (
                                    <span className="ml-1.5 animate-fade-in">
                                      {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                    </span>
                                  )}
                                </button>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(approvalsPage > 1 || approvalsHasMore) && (
                <Pagination
                  currentPage={approvalsPage}
                  hasNextPage={approvalsHasMore}
                  hasPrevPage={approvalsPage > 1}
                  onPageChange={(p) => {
                    setApprovalsPage(p);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  itemsPerPage={ADMIN_PAGE_SIZE}
                />
              )}
            </div>
          )}

          {/* TAB 1B: All Books Visibility & Permanent Delete */}
          {activeTab === 'catalog' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--line-subtle)]">
                <span className="font-bold text-sm font-display text-[var(--ink)]">
                  {lang === 'bn' ? 'সকল বই ও দৃশ্যমানতা নিয়ন্ত্রণ' : 'All Books & Visibility'}
                </span>
                <div className="w-full sm:w-72">
                  <input
                    type="search"
                    value={catalogQuery}
                    onChange={(e) => setCatalogQuery(e.target.value)}
                    placeholder={lang === 'bn' ? 'বই বা লেখক খুঁজুন...' : 'Search books or authors...'}
                    aria-label="Search books"
                    className="w-full px-4 py-1.5 rounded-full bg-[var(--surface-subtle)]/85 text-xs sm:text-sm text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35"
                  />
                </div>
              </div>

              {catalogBooks.length === 0 ? (
                <EmptyState title={t.browse.noResults} />
              ) : (
                <div className="divide-y divide-[var(--line-subtle)]">
                  {catalogBooks.map((book) => (
                    <div
                      key={book.id}
                      className="py-3.5 px-2 -mx-2 rounded-xl hover:bg-[var(--surface-subtle)]/45 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect shrink-0">
                          <BookCoverVisual book={book} size="sm" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-2 flex-wrap text-[11px]">
                            <span
                              className={`font-semibold ${
                                book.status === 'approved'
                                  ? 'text-[var(--ok)]'
                                  : book.status === 'pending'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-[var(--danger)]'
                              }`}
                            >
                              {book.status}
                            </span>
                            {book.is_private && (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{t.book.privateBadge}</span>
                              </span>
                            )}
                            <span className="text-[var(--text-muted)] tabular-nums">
                              {formatFileSize(book.size_bytes || 0)}
                            </span>
                          </div>
                          <h3 className="text-sm sm:text-base font-bold text-[var(--ink)] truncate font-display">
                            {book.title}
                          </h3>
                          <p className="text-xs text-[var(--muted)] truncate">
                            {book.author} · {book.category}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {(() => {
                          const catVisArmed = isArmed(`adm-cat-vis-${book.id}`);
                          const catDelArmed = isArmed(`adm-cat-del-${book.id}`);
                          return (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(visibilityUpdatingId)}
                                onClick={() => triggerDouble(`adm-cat-vis-${book.id}`, () => setPendingAdminConfirm({ kind: 'visibility', book }))}
                                onDoubleClick={() => onDoubleTrigger(`adm-cat-vis-${book.id}`, () => setPendingAdminConfirm({ kind: 'visibility', book }))}
                                title={
                                  book.is_private
                                    ? lang === 'bn'
                                      ? 'পাবলিক করতে ডাবল ক্লিক'
                                      : 'Double-click to make public'
                                    : lang === 'bn'
                                    ? 'ব্যক্তিগত করতে ডাবল ক্লিক'
                                    : 'Double-click to make private'
                                }
                                className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                  catVisArmed
                                    ? 'px-3 bg-amber-500 text-stone-950 shadow-xs'
                                    : 'w-9 bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-[var(--brand)]'
                                }`}
                              >
                                {book.is_private ? (
                                  <Globe className={`w-4 h-4 shrink-0 ${catVisArmed ? '' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                ) : (
                                  <Lock className={`w-4 h-4 shrink-0 ${catVisArmed ? '' : 'text-amber-600 dark:text-amber-400'}`} />
                                )}
                                {catVisArmed && (
                                  <span className="ml-1.5 animate-fade-in">
                                    {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                  </span>
                                )}
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  disabled={actionInProgress}
                                  onClick={() => triggerDouble(`adm-cat-del-${book.id}`, () => setDeletingBook(book))}
                                  onDoubleClick={() => onDoubleTrigger(`adm-cat-del-${book.id}`, () => setDeletingBook(book))}
                                  title={lang === 'bn' ? 'স্থায়ীভাবে মুছতে ডাবল ক্লিক' : 'Double-click to permanently delete'}
                                  aria-label={lang === 'bn' ? 'স্থায়ী মুছুন' : 'Delete Permanently'}
                                  className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                    catDelArmed
                                      ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                      : 'w-9 bg-[var(--danger-bg)]/80 text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white'
                                  }`}
                                >
                                  <Trash2 className="w-4 h-4 shrink-0" />
                                  {catDelArmed && (
                                    <span className="ml-1.5 animate-fade-in">
                                      {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                    </span>
                                  )}
                                </button>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(catalogPage > 1 || catalogHasMore) && (
                <Pagination
                  currentPage={catalogPage}
                  hasNextPage={catalogHasMore}
                  hasPrevPage={catalogPage > 1}
                  onPageChange={(p) => {
                    setCatalogPage(p);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  itemsPerPage={ADMIN_PAGE_SIZE}
                />
              )}
            </div>
          )}

          {/* TAB 2: Book Requests */}
          {activeTab === 'requests' && (
            <div className="flex flex-col gap-4">
              {bookRequests.length === 0 ? (
                <EmptyState
                  title={lang === 'bn' ? 'কোনো বইয়ের চাহিদা নেই' : 'No active requests'}
                />
              ) : (
                <div className="divide-y divide-[var(--line-subtle)]">
                  {bookRequests.map((req) => (
                    <div
                      key={req.id}
                      className="py-4 px-2 -mx-2 rounded-xl hover:bg-[var(--surface-subtle)]/45 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        {req.cover_url && (
                          <div className="w-11 aspect-[2/3] rounded-[3px] overflow-hidden bg-[var(--surface-subtle)] border border-[var(--line)] shrink-0">
                            <img
                              src={req.cover_url}
                              alt={req.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="flex flex-col min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs text-[var(--muted)] mb-1">
                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                              {lang === 'bn' ? 'ভোট:' : 'Votes:'} {formatNumber(req.vote_count)}
                            </span>
                            {req.category_name && <span>· {req.category_name}</span>}
                          </div>
                          <h3 className="text-base font-bold text-[var(--ink)] font-serif">
                            {req.title}
                          </h3>
                          <p className="text-xs text-[var(--muted)] mt-0.5">
                            {req.author} {req.note && `· (${req.note})`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            setFulfillingReq(req);
                            setSelectedBookForFulfill('');
                            setBookSearchQuery(req.title);
                          }}
                        >
                          {lang === 'bn' ? 'বই লিঙ্ক করুন' : 'Link Book'}
                        </Button>
                        {(() => {
                          const reqDismissArmed = isArmed(`adm-req-rej-${req.id}`);
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                triggerDouble(`adm-req-rej-${req.id}`, () => {
                                  setRejectingReq(req);
                                  setReqRejectReason('');
                                })
                              }
                              onDoubleClick={() =>
                                onDoubleTrigger(`adm-req-rej-${req.id}`, () => {
                                  setRejectingReq(req);
                                  setReqRejectReason('');
                                })
                              }
                              title={lang === 'bn' ? 'বাতিল করতে ডাবল ক্লিক' : 'Double-click to dismiss'}
                              aria-label={lang === 'bn' ? 'বাতিল' : 'Dismiss'}
                              className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer ${
                                reqDismissArmed
                                  ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                  : 'w-9 bg-[var(--danger-bg)]/80 text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white'
                              }`}
                            >
                              <XCircle className="w-4 h-4 shrink-0" />
                              {reqDismissArmed && (
                                <span className="ml-1.5 animate-fade-in">
                                  {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                </span>
                              )}
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(requestsPage > 1 || requestsHasMore) && (
                <Pagination
                  currentPage={requestsPage}
                  hasNextPage={requestsHasMore}
                  hasPrevPage={requestsPage > 1}
                  onPageChange={(p) => {
                    setRequestsPage(p);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  itemsPerPage={ADMIN_PAGE_SIZE}
                />
              )}
            </div>
          )}

          {/* TAB 3: Categories Management */}
          {activeTab === 'categories' && (
            <div className="flex flex-col gap-6">
              {/* Create Category Form */}
              <form
                onSubmit={handleCreateCategory}
                className="pb-6 border-b border-[var(--line-subtle)] flex flex-col gap-4"
              >
                <h3 className="text-base font-bold text-[var(--ink)] font-serif">
                  {lang === 'bn' ? 'নতুন ক্যাটাগরি তৈরি করুন' : 'Create New Shelf / Category'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Input
                    label={lang === 'bn' ? 'নাম' : 'Name'}
                    placeholder={lang === 'bn' ? 'যেমন: উচ্চমাধ্যমিক' : 'e.g. Higher Secondary'}
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    required
                  />
                  <Input
                    label={lang === 'bn' ? 'স্লাগ (ঐচ্ছিক)' : 'Slug (Optional)'}
                    placeholder="e.g. hsc"
                    value={newCatSlug}
                    onChange={(e) => setNewCatSlug(e.target.value)}
                  />
                  <Select
                    label={lang === 'bn' ? 'প্রকার (Kind)' : 'Kind'}
                    value={newCatKind}
                    onChange={(e) => setNewCatKind(e.target.value)}
                    options={[
                      { value: 'general', label: 'General' },
                      { value: 'level', label: 'Academic Level' },
                      { value: 'admission', label: 'University Admission' },
                      { value: 'exam', label: 'Competitive Exam' },
                      { value: 'topic', label: 'Topic / Field' },
                    ]}
                  />
                  <Select
                    label={lang === 'bn' ? 'মূল ক্যাটাগরি (Parent)' : 'Parent Shelf'}
                    value={newCatParent}
                    onChange={(e) => setNewCatParent(e.target.value)}
                    options={[
                      { value: '', label: lang === 'bn' ? 'কোনো প্যারেন্ট নেই (শীর্ষ স্তর)' : 'None (Top level)' },
                      ...categories.map((c) => ({
                        value: String(c.id || ''),
                        label: c.name,
                      })),
                    ]}
                  />
                </div>
                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" size="sm" loading={creatingCat}>
                    {lang === 'bn' ? 'ক্যাটাগরি সংরক্ষণ' : 'Save Category'}
                  </Button>
                </div>
              </form>

              {/* Categories Table */}
              <div className="flex flex-col">
                <div className="py-3 border-b border-[var(--line-subtle)] font-bold text-sm font-serif">
                  {lang === 'bn' ? `বিদ্যমান ক্যাটাগরি (${categories.length})` : `Categories (${categories.length})`}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-[var(--bg)]/70 text-[var(--muted)]">
                      <tr>
                        <th className="p-3.5">{lang === 'bn' ? 'নাম' : 'Name'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'স্লাগ' : 'Slug'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'প্রকার' : 'Kind'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                        <th className="p-3.5 text-right">{lang === 'bn' ? 'পদক্ষেপ' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]/65">
                      {categories.map((cat) => (
                        <tr key={cat.id || cat.slug} className="hover:bg-[var(--bg)]/50 transition-colors">
                          <td className="p-3.5 font-semibold text-[var(--ink)]">
                            {cat.parent_id ? `↳ ${cat.name}` : cat.name}
                          </td>
                          <td className="p-3.5 font-mono text-xs text-[var(--muted)]">{cat.slug}</td>
                          <td className="p-3.5 text-[var(--muted)]">{cat.kind || 'general'}</td>
                          <td className="p-3.5">
                            <span
                              className={`text-xs font-semibold ${
                                cat.is_active
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-[var(--muted)]'
                              }`}
                            >
                              {cat.is_active ? (lang === 'bn' ? 'সক্রিয়' : 'Active') : (lang === 'bn' ? 'নিষ্ক্রিয়' : 'Inactive')}
                            </span>
                          </td>
                          <td className="p-3.5 text-right">
                            {(() => {
                              const catKey = `adm-cat-tog-${cat.id ?? cat.slug}`;
                              const armed = isArmed(catKey);
                              return (
                                <button
                                  type="button"
                                  onClick={() => triggerDouble(catKey, () => setPendingAdminConfirm({ kind: 'category_active', cat }))}
                                  onDoubleClick={() => onDoubleTrigger(catKey, () => setPendingAdminConfirm({ kind: 'category_active', cat }))}
                                  title={
                                    cat.is_active
                                      ? lang === 'bn'
                                        ? 'নিষ্ক্রিয় করতে ডাবল ক্লিক'
                                        : 'Double-click to deactivate'
                                      : lang === 'bn'
                                      ? 'সক্রিয় করতে ডাবল ক্লিক'
                                      : 'Double-click to activate'
                                  }
                                  className={`min-h-[32px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer ${
                                    armed
                                      ? 'px-3 bg-amber-500 text-stone-950 shadow-xs'
                                      : 'w-8 h-8 bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-[var(--brand)]'
                                  }`}
                                >
                                  <Power className={`w-3.5 h-3.5 shrink-0 ${cat.is_active ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                  {armed && (
                                    <span className="ml-1.5 animate-fade-in">
                                      {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                    </span>
                                  )}
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Users Management */}
          {activeTab === 'users' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col">
                <div className="py-3 border-b border-[var(--line-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="font-bold text-sm font-serif">
                    {lang === 'bn' ? 'নিবন্ধিত পাঠক' : 'Readers'}
                  </span>
                  <div className="w-full sm:w-64">
                    <input
                      type="search"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder={lang === 'bn' ? 'পাঠক খুঁজুন...' : 'Search readers...'}
                      aria-label="Search readers"
                      className="w-full px-4 py-1.5 rounded-full bg-[var(--surface-subtle)]/85 text-xs sm:text-sm text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-[var(--bg)]/70 text-[var(--muted)]">
                      <tr>
                        <th className="p-3.5">{lang === 'bn' ? 'ব্যবহারকারী' : 'Reader'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'রোল' : 'Role'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                        <th className="p-3.5 text-right">{lang === 'bn' ? 'পদক্ষেপ' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]/65">
                      {usersList.map((u) => (
                        <tr key={u.id} className="hover:bg-[var(--bg)]/50 transition-colors">
                          <td className="p-3.5">
                            <span className="font-semibold block text-[var(--ink)]">
                              {u.display_name}
                            </span>
                            <span className="text-xs text-[var(--muted)] font-mono">
                              @{u.username}
                            </span>
                          </td>
                          <td className="p-3.5">
                            <span className="font-semibold uppercase text-xs">
                              {u.role === 'admin'
                                ? (t.profile?.adminBadge || 'Admin')
                                : u.role === 'moderator'
                                ? (t.profile?.moderatorBadge || 'Curator')
                                : (t.profile?.userBadge || 'Reader')}
                            </span>
                          </td>
                          <td className="p-3.5">
                            {u.banned ? (
                              <span className="text-xs font-semibold text-red-700 dark:text-red-400">
                                {lang === 'bn' ? 'ব্যানড' : 'Banned'}
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                {lang === 'bn' ? 'স্বাভাবিক' : 'Active'}
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 text-right">
                            {u.id !== user?.id && (() => {
                              const banArmed = isArmed(`adm-ban-${u.id}`);
                              return (
                                <button
                                  type="button"
                                  onClick={() => triggerDouble(`adm-ban-${u.id}`, () => setPendingAdminConfirm({ kind: 'user_ban', targetUser: u }))}
                                  onDoubleClick={() => onDoubleTrigger(`adm-ban-${u.id}`, () => setPendingAdminConfirm({ kind: 'user_ban', targetUser: u }))}
                                  title={
                                    u.banned
                                      ? lang === 'bn'
                                        ? 'আনব্যান করতে ডাবল ক্লিক'
                                        : 'Double-click to unban'
                                      : lang === 'bn'
                                      ? 'ব্যান করতে ডাবল ক্লিক'
                                      : 'Double-click to ban'
                                  }
                                  aria-label={u.banned ? (lang === 'bn' ? 'আনব্যান' : 'Unban') : (lang === 'bn' ? 'ব্যান করুন' : 'Ban')}
                                  className={`min-h-[32px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer ${
                                    banArmed
                                      ? 'px-3 bg-[var(--danger)] text-white shadow-xs'
                                      : u.banned
                                      ? 'w-8 h-8 bg-[var(--surface-subtle)] text-emerald-600 dark:text-emerald-400 hover:bg-[var(--brand)]/15'
                                      : 'w-8 h-8 bg-[var(--danger-bg)]/80 text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white'
                                  }`}
                                >
                                  <Ban className="w-3.5 h-3.5 shrink-0" />
                                  {banArmed && (
                                    <span className="ml-1.5 animate-fade-in">
                                      {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                    </span>
                                  )}
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {(usersPage > 1 || usersHasMore) && (
                <Pagination
                  currentPage={usersPage}
                  hasNextPage={usersHasMore}
                  hasPrevPage={usersPage > 1}
                  onPageChange={(p) => {
                    setUsersPage(p);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  itemsPerPage={ADMIN_PAGE_SIZE}
                />
              )}
            </div>
          )}

          {/* TAB 5: Settings & Stats */}
          {activeTab === 'settings' && (
            <div className="flex flex-col gap-6">
              {stats && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-4 rounded-xl bg-[var(--surface-subtle)]/55">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.totalBooks || 'Total Books'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_books)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface-subtle)]/55">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.approvedBooks || 'Approved'}</span>
                    <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {formatNumber(stats.approved_books)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface-subtle)]/55">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.pendingBooks || 'Queued'}</span>
                    <span className="text-xl font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                      {formatNumber(stats.pending_books)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface-subtle)]/55">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.totalUsers || 'Registered Readers'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_users)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface-subtle)]/55">
                    <span className="text-xs text-[var(--muted)] block">{lang === 'bn' ? 'মোট ভিউ' : 'Total Views'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_views)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface-subtle)]/55">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.totalDownloads || 'Total Downloads'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_downloads)}
                    </span>
                  </div>
                </div>
              )}

              {/* Top Nav Branding Controls */}
              {settings && (
                <form
                  onSubmit={handleSaveBranding}
                  className="p-4 sm:p-5 rounded-2xl bg-[var(--surface-subtle)]/45 border border-[var(--line-subtle)] flex flex-col gap-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[var(--ink)] font-serif">
                        {lang === 'bn' ? 'টপ ন্যাভ ব্র্যান্ডিং' : 'Top Nav Branding'}
                      </h3>
                      <p className="text-xs text-[var(--muted)] mt-0.5">
                        {lang === 'bn'
                          ? 'শীর্ষ বারের বাম পাশে আপনার সাইটের নাম ও লোগো নির্ধারণ করুন।'
                          : 'Customize the logo, site title, and optional tagline displayed on the left of the top bar.'}
                      </p>
                    </div>
                  </div>

                  {/* Live Top Nav Preview */}
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 h-14 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {brandLogoInput.trim() ? (
                        <img
                          src={brandLogoInput.trim()}
                          alt={brandNameInput || 'Logo preview'}
                          className="h-8 w-auto max-w-[140px] object-contain rounded-lg shrink-0"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
                          <BookOpen className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
                        </span>
                      )}
                      {!(brandHideTitle && brandLogoInput.trim()) && (
                        <span className="flex flex-col min-w-0 leading-tight">
                          <span className="font-display font-bold text-sm text-[var(--ink)] truncate">
                            {brandNameInput.trim() || 'OpenShelf'}
                          </span>
                          {brandTaglineInput.trim() && (
                            <span className="text-[11px] text-[var(--muted)] truncate">
                              {brandTaglineInput.trim()}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <span className="w-9 h-9 rounded-full bg-[var(--surface)] border border-[var(--line)]/80 text-[var(--ink)] flex items-center justify-center shrink-0">
                      <Search className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Input
                      label={lang === 'bn' ? 'ব্র্যান্ডের নাম' : 'Brand Name'}
                      value={brandNameInput}
                      onChange={(e) => setBrandNameInput(e.target.value)}
                      placeholder="OpenShelf"
                      maxLength={48}
                      disabled={!isAdmin}
                    />
                    <Input
                      label={lang === 'bn' ? 'ট্যাগলাইন (ঐচ্ছিক)' : 'Tagline (Optional)'}
                      value={brandTaglineInput}
                      onChange={(e) => setBrandTaglineInput(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: ডিজিটাল লাইব্রেরি' : 'e.g. Digital Library'}
                      maxLength={64}
                      disabled={!isAdmin}
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                      <div className="flex-1 min-w-0">
                        <Input
                          label={lang === 'bn' ? 'লোগো ইমেজ URL বা আপলোড' : 'Logo Image URL or Upload'}
                          value={brandLogoInput}
                          onChange={(e) => setBrandLogoInput(e.target.value)}
                          placeholder="https://... or /assets/logo.png"
                          disabled={!isAdmin}
                        />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          ref={brandLogoFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/avif"
                          onChange={handleUploadBrandLogo}
                          className="hidden"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={logoUploading}
                          disabled={!isAdmin}
                          onClick={() => brandLogoFileInputRef.current?.click()}
                        >
                          <Upload className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                          {lang === 'bn' ? 'লোগো আপলোড' : 'Upload Logo'}
                        </Button>
                        {brandLogoInput.trim() && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={!isAdmin}
                            onClick={() => {
                              setBrandLogoInput('');
                              setBrandHideTitle(false);
                            }}
                            aria-label={lang === 'bn' ? 'লোগো সরান' : 'Remove logo'}
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {brandLogoInput.trim() && (
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer select-none pt-1">
                        <input
                          type="checkbox"
                          checked={brandHideTitle}
                          onChange={(e) => setBrandHideTitle(e.target.checked)}
                          disabled={!isAdmin}
                          className="w-4 h-4 accent-[var(--brand)] rounded cursor-pointer"
                        />
                        <span>
                          {lang === 'bn'
                            ? 'লোগো দেখালে ব্র্যান্ডের টেক্সট নাম লুকান (শব্দ-লোগোর জন্য)'
                            : 'Hide brand text when logo image is shown (for wordmark logos)'}
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    {!isAdmin ? (
                      <span className="text-xs text-[var(--muted)]">
                        {lang === 'bn'
                          ? 'ব্র্যান্ডিং পরিবর্তন করতে অ্যাডমিন অ্যাক্সেস প্রয়োজন।'
                          : 'Admin role is required to save site branding.'}
                      </span>
                    ) : (
                      <span />
                    )}
                    <Button
                      type="submit"
                      size="sm"
                      variant="primary"
                      loading={brandSaving}
                      disabled={!isAdmin}
                    >
                      {lang === 'bn' ? 'ব্র্যান্ডিং সেভ করুন' : 'Save Branding'}
                    </Button>
                  </div>
                </form>
              )}

              {/* Site Settings Switches */}
              {settings && (
                <div className="pt-2 flex flex-col gap-4">
                  <h3 className="text-base font-bold text-[var(--ink)] font-serif">
                    {lang === 'bn' ? 'সাইট সেটিংস' : 'Site Settings'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          key: 'registration_open' as const,
                          label: lang === 'bn' ? 'নিবন্ধন' : 'Public Registration',
                          activeText: lang === 'bn' ? 'চালু' : 'Enabled',
                          inactiveText: lang === 'bn' ? 'বন্ধ' : 'Disabled',
                          dangerWhenOn: false,
                        },
                        {
                          key: 'uploads_enabled' as const,
                          label: lang === 'bn' ? 'বই আপলোড' : 'Community Uploads',
                          activeText: lang === 'bn' ? 'চালু' : 'Enabled',
                          inactiveText: lang === 'bn' ? 'বন্ধ' : 'Disabled',
                          dangerWhenOn: false,
                        },
                        {
                          key: 'reviews_enabled' as const,
                          label: lang === 'bn' ? 'রিভিউ ও রেটিং' : 'Reviews & Ratings',
                          activeText: lang === 'bn' ? 'চালু' : 'Enabled',
                          inactiveText: lang === 'bn' ? 'বন্ধ' : 'Disabled',
                          dangerWhenOn: false,
                        },
                        {
                          key: 'maintenance_mode' as const,
                          label: lang === 'bn' ? 'মেইনটেন্যান্স মোড' : 'Maintenance Mode',
                          activeText: lang === 'bn' ? 'সক্রিয়' : 'Active',
                          inactiveText: lang === 'bn' ? 'নিষ্ক্রিয়' : 'Off',
                          dangerWhenOn: true,
                        },
                      ]
                    ).map((st) => {
                      const val = Boolean(settings[st.key]);
                      const armed = isArmed(`adm-set-${st.key}`);
                      return (
                        <div key={st.key} className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--surface-subtle)]/50">
                          <span className="text-sm font-semibold text-[var(--ink)]">{st.label}</span>
                          <button
                            type="button"
                            onClick={() => triggerDouble(`adm-set-${st.key}`, () => setPendingAdminConfirm({ kind: 'setting', key: st.key }))}
                            onDoubleClick={() => onDoubleTrigger(`adm-set-${st.key}`, () => setPendingAdminConfirm({ kind: 'setting', key: st.key }))}
                            title={lang === 'bn' ? 'পরিবর্তন করতে ডাবল ক্লিক করুন' : 'Double-click to toggle'}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                              armed
                                ? 'bg-amber-500 text-stone-950 shadow-xs'
                                : val
                                ? st.dangerWhenOn
                                  ? 'bg-[var(--danger)] text-white'
                                  : 'bg-[var(--brand)] text-[var(--brand-ink)]'
                                : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {armed
                                ? lang === 'bn'
                                  ? 'আবার ক্লিক'
                                  : 'Click again'
                                : val
                                ? st.activeText
                                : st.inactiveText}
                            </span>
                          </button>
                        </div>
                      );
                    })}

                    {/* Catalog Backup Export */}
                    <div className="sm:col-span-2 mt-2 pt-5 border-t border-[var(--line-subtle)]">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[var(--surface-subtle)]/65">
                        <span className="text-sm font-bold font-display text-[var(--ink)]">
                          {lang === 'bn' ? 'ক্যাটালগ ব্যাকআপ' : 'Catalog Backup'}
                        </span>
                        <Button
                          size="sm"
                          variant="primary"
                          loading={exportingBackup}
                          onClick={handleDownloadBackup}
                          className="shrink-0"
                        >
                          {lang === 'bn' ? 'ডাউনলোড (JSON)' : 'Download JSON'}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: Reports */}
          {activeTab === 'reports' && (
            <div className="flex flex-col gap-4">
              {reports.length === 0 ? (
                <EmptyState
                  title={t.admin?.noReports || 'No open reports'}
                />
              ) : (
                <div className="divide-y divide-[var(--line-subtle)]">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="py-4 px-2 -mx-2 rounded-xl hover:bg-[var(--surface-subtle)]/45 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-400">
                            <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{rep.reason}</span>
                          </span>
                          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                          <span className="text-[var(--muted)]">
                            {rep.target_type} ({rep.target_id})
                          </span>
                        </div>
                        {rep.details && (
                          <p className="text-sm text-[var(--ink)] mt-1">
                            {rep.details}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {(() => {
                          const repArmed = isArmed(`adm-rep-${rep.id}`);
                          return (
                            <button
                              type="button"
                              onClick={() => triggerDouble(`adm-rep-${rep.id}`, () => setPendingAdminConfirm({ kind: 'resolve_report', rep }))}
                              onDoubleClick={() => onDoubleTrigger(`adm-rep-${rep.id}`, () => setPendingAdminConfirm({ kind: 'resolve_report', rep }))}
                              title={lang === 'bn' ? 'নিষ্পন্ন করতে ডাবল ক্লিক' : 'Double-click to resolve'}
                              aria-label={t.admin?.resolve || 'Resolve'}
                              className={`min-h-[36px] rounded-full text-xs font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer ${
                                repArmed
                                  ? 'px-3 bg-emerald-600 text-white shadow-xs'
                                  : 'w-9 bg-[var(--surface-subtle)] text-[var(--ink)] hover:text-emerald-600'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              {repArmed && (
                                <span className="ml-1.5 animate-fade-in">
                                  {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                </span>
                              )}
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(reportsPage > 1 || reportsHasMore) && (
                <Pagination
                  currentPage={reportsPage}
                  hasNextPage={reportsHasMore}
                  hasPrevPage={reportsPage > 1}
                  onPageChange={(p) => {
                    setReportsPage(p);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  itemsPerPage={ADMIN_PAGE_SIZE}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* Reject Book Modal */}
      <Modal
        isOpen={Boolean(rejectingBook)}
        onClose={() => setRejectingBook(null)}
        title={t.admin?.reject || 'Decline Submission'}
      >
        <form onSubmit={handleConfirmReject} className="flex flex-col gap-4">
          <p className="text-sm text-[var(--ink)]">
            {lang === 'bn' ? 'বই:' : 'Book:'} <strong>{rejectingBook?.title}</strong>
          </p>
          <Textarea
            label={t.admin?.rejectReasonPrompt || 'Reason for rejection'}
            placeholder={t.admin?.rejectReasonPlaceholder || 'e.g. Incomplete pages, copyright claim...'}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            required
            rows={3}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRejectingBook(null)}
            >
              {t.states?.cancel || 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              loading={actionInProgress}
            >
              {t.admin?.confirmReject || 'Confirm Rejection'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Fulfill Request Modal */}
      <Modal
        isOpen={Boolean(fulfillingReq)}
        onClose={() => setFulfillingReq(null)}
        title={lang === 'bn' ? 'চাহিদার সাথে বই লিঙ্ক করুন' : 'Fulfill Request from Catalog'}
      >
        <form onSubmit={handleConfirmFulfill} className="flex flex-col gap-4">
          <p className="text-sm text-[var(--ink)]">
            {lang === 'bn' ? 'অনুরোধ:' : 'Request:'} <strong>{fulfillingReq?.title}</strong> ({fulfillingReq?.author})
          </p>
          <Input
            label={lang === 'bn' ? 'লাইব্রেরির বই খুঁজুন' : 'Search Approved Books'}
            placeholder={lang === 'bn' ? 'বইয়ের নাম লিখে সার্চ করুন...' : 'Type book title...'}
            value={bookSearchQuery}
            onChange={(e) => setBookSearchQuery(e.target.value)}
          />

          {searchedBooks.length > 0 && (
            <div className="max-h-48 overflow-y-auto flex flex-col gap-1 border border-[var(--line)]/70 folio-leaf-sm p-2 bg-[var(--bg)]/80">
              {searchedBooks.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => setSelectedBookForFulfill(b.id)}
                  className={`text-left px-3 py-2 rounded-full text-xs transition-colors cursor-pointer ${
                    selectedBookForFulfill === b.id
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-bold'
                      : 'hover:bg-[var(--surface)] text-[var(--ink)]'
                  }`}
                >
                  {b.title} — {b.author}
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setFulfillingReq(null)}
            >
              {t.states?.cancel || 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!selectedBookForFulfill}
              loading={actionInProgress}
            >
              {lang === 'bn' ? 'লিঙ্ক নিশ্চিত করুন' : 'Confirm Fulfillment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reject Request Modal */}
      <Modal
        isOpen={Boolean(rejectingReq)}
        onClose={() => setRejectingReq(null)}
        title={lang === 'bn' ? 'বইয়ের অনুরোধ বাতিল করুন' : 'Decline Book Request'}
      >
        <form onSubmit={handleConfirmRejectRequest} className="flex flex-col gap-4">
          <p className="text-sm text-[var(--ink)]">
            {lang === 'bn' ? 'অনুরোধ:' : 'Request:'} <strong>{rejectingReq?.title}</strong>
          </p>
          <Textarea
            label={lang === 'bn' ? 'বাতিলের কারণ' : 'Reason for rejection'}
            placeholder={lang === 'bn' ? 'যেমন: অপ্রাপ্য বা বাণিজ্যিক সংস্করণ...' : 'e.g. Out of print, unauthorized commercial edition...'}
            value={reqRejectReason}
            onChange={(e) => setReqRejectReason(e.target.value)}
            required
            rows={3}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRejectingReq(null)}
            >
              {t.states?.cancel || 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              loading={actionInProgress}
            >
              {lang === 'bn' ? 'বাতিল নিশ্চিত করুন' : 'Confirm Rejection'}
            </Button>
          </div>
        </form>
      </Modal>
      {/* Permanent Delete Confirmation Modal (Admin only — /admin/delete) */}
      <ConfirmWarningModal
        isOpen={Boolean(deletingBook)}
        onClose={() => !actionInProgress && setDeletingBook(null)}
        onConfirm={handleConfirmDeleteBook}
        tone="danger"
        isLoading={actionInProgress}
        title={lang === 'bn' ? 'বইটি স্থায়ীভাবে মুছবেন?' : 'Permanently delete book?'}
        targetLabel={deletingBook?.title}
        description={
          lang === 'bn'
            ? 'স্থায়ী পদক্ষেপ: এই বইটি সমস্ত স্টোরেজ থেকে সম্পূর্ণভাবে মুছে ফেলা হবে এবং আর ফিরিয়ে আনা যাবে না।'
            : 'Permanent action: this book will be completely erased from all storage and cannot be recovered.'
        }
        confirmLabel={lang === 'bn' ? 'স্থায়ীভাবে মুছুন' : 'Delete Permanently'}
      />

      <ConfirmWarningModal
        isOpen={Boolean(pendingAdminConfirm)}
        onClose={() => !actionInProgress && !visibilityUpdatingId && setPendingAdminConfirm(null)}
        onConfirm={handleExecutePendingConfirm}
        tone={
          pendingAdminConfirm?.kind === 'user_ban' && !pendingAdminConfirm.targetUser.banned
            ? 'danger'
            : 'warning'
        }
        isLoading={actionInProgress || Boolean(visibilityUpdatingId)}
        title={(() => {
          if (!pendingAdminConfirm) return '';
          switch (pendingAdminConfirm.kind) {
            case 'approve':
              return lang === 'bn' ? 'বইটি অনুমোদন করবেন?' : 'Approve this book?';
            case 'visibility':
              return pendingAdminConfirm.book.is_private
                ? lang === 'bn'
                  ? 'বইটি পাবলিক করবেন?'
                  : 'Make book public?'
                : lang === 'bn'
                ? 'বইটি ব্যক্তিগত করবেন?'
                : 'Make book private?';
            case 'category_active':
              return lang === 'bn' ? 'ক্যাটাগরি স্ট্যাটাস পরিবর্তন?' : 'Change category status?';
            case 'user_ban':
              return pendingAdminConfirm.targetUser.banned
                ? lang === 'bn'
                  ? 'ব্যবহারকারীকে আনব্যান করবেন?'
                  : 'Unban reader?'
                : lang === 'bn'
                ? 'ব্যবহারকারীকে ব্যান করবেন?'
                : 'Ban reader?';
            case 'setting':
              return lang === 'bn' ? 'সাইট সেটিংস পরিবর্তন করবেন?' : 'Change site setting?';
            case 'resolve_report':
              return lang === 'bn' ? 'রিপোর্ট নিষ্পন্ন করবেন?' : 'Resolve report?';
          }
        })()}
        targetLabel={(() => {
          if (!pendingAdminConfirm) return null;
          switch (pendingAdminConfirm.kind) {
            case 'approve':
            case 'visibility':
              return pendingAdminConfirm.book.title;
            case 'category_active':
              return pendingAdminConfirm.cat.name;
            case 'user_ban':
              return `${pendingAdminConfirm.targetUser.display_name} (@${pendingAdminConfirm.targetUser.username})`;
            case 'setting': {
              const lbl = settingLabelMap[String(pendingAdminConfirm.key)];
              return lbl ? lbl[lang] : String(pendingAdminConfirm.key);
            }
            case 'resolve_report':
              return `${pendingAdminConfirm.rep.reason} (${pendingAdminConfirm.rep.target_type})`;
          }
        })()}
        description={(() => {
          if (!pendingAdminConfirm) return '';
          switch (pendingAdminConfirm.kind) {
            case 'approve':
              return lang === 'bn'
                ? 'অনুমোদন করলে বইটি সাথে সাথে লাইব্রেরির পাবলিক ক্যাটালগে প্রকাশিত হবে।'
                : 'Approving publishes this book immediately to the catalog.';
            case 'visibility':
              return pendingAdminConfirm.book.is_private
                ? lang === 'bn'
                  ? 'বইটি সবার জন্য উন্মুক্ত করা হবে।'
                  : 'Book will become visible to all readers.'
                : lang === 'bn'
                ? 'বইটি পাবলিক তালিকা থেকে লুকানো হবে।'
                : 'Book will be hidden from public catalog.';
            case 'category_active':
              return lang === 'bn'
                ? `"${pendingAdminConfirm.cat.name}" ক্যাটাগরিটি ${pendingAdminConfirm.cat.is_active ? 'নিষ্ক্রিয়' : 'সক্রিয়'} করা হবে।`
                : `Category "${pendingAdminConfirm.cat.name}" will be marked ${pendingAdminConfirm.cat.is_active ? 'inactive' : 'active'}.`;
            case 'user_ban':
              return pendingAdminConfirm.targetUser.banned
                ? lang === 'bn'
                  ? 'এই পাঠক পুনরায় লগইন ও বই ব্যবহার করতে পারবেন।'
                  : 'This reader will regain account access.'
                : lang === 'bn'
                ? 'ব্যান করলে এই পাঠক লগইন, আপলোড ও রিভিউ থেকে বিরত থাকবেন।'
                : 'Banning blocks this reader from signing in, uploading, and reviewing.';
            case 'setting':
              return lang === 'bn'
                ? 'এই পরিবর্তনটি তাৎক্ষণিকভাবে পুরো সাইটের সকল ব্যবহারকারীর জন্য কার্যকর হবে।'
                : 'This change takes effect immediately across the entire site.';
            case 'resolve_report':
              return lang === 'bn'
                ? 'রিপোর্টটি নিষ্পন্ন হিসেবে চিহ্নিত করে কিউ থেকে সরানো হবে।'
                : 'This report will be marked resolved and removed from the open queue.';
          }
        })()}
      />
    </div>
  );
};
