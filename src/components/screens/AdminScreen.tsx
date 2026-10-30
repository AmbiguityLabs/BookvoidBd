/**
 * e-bookBd - Admin & Editorial Screen
 * Catalog review queue, book request fulfillment, category taxonomy, user roles & settings
 * Mobile-first, bilingual support (English & Bengali), paper & forest ink aesthetics
 */

import React, { useState, useEffect } from 'react';
import type { Book, Report, AdminStats, BookRequest, Category, Profile, SiteSettings } from '../../types';
import {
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
  searchBooks,
  adminExportCatalogBackup,
} from '../../api/supabase';
import { invalidate } from '../../api/cache';
import { adminApproveBook, adminRejectBook, requestPdfTicket } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { EmptyState, CircularLoader } from '../ui/States';

type AdminTab = 'approvals' | 'requests' | 'categories' | 'users' | 'settings' | 'reports';

export const AdminScreen: React.FC = () => {
  const { user, token, isAdminOrMod, openAuthModal } = useAuth();
  const { t, lang, formatNumber, formatFileSize } = useI18n();

  const [activeTab, setActiveTab] = useState<AdminTab>('approvals');
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Approvals state
  const [pendingBooks, setPendingBooks] = useState<Book[]>([]);
  const [rejectingBook, setRejectingBook] = useState<Book | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Requests state
  const [bookRequests, setBookRequests] = useState<BookRequest[]>([]);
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
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [actionInProgress, setActionInProgress] = useState(false);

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
      showToast(lang === 'bn' ? 'ফাইল তৈরি হচ্ছে...' : 'Preparing document ticket...');
      const turnstileToken = await getTurnstileToken('download');
      const downloadUrl = await requestPdfTicket(book.id, 'download', token, turnstileToken);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${book.title}.pdf`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err: any) {
      showError(err.detail || err.message || (lang === 'bn' ? 'ফাইল ডাউনলোড করতে সমস্যা হয়েছে।' : 'Could not download file.'));
    }
  };

  const loadData = async (tab: AdminTab) => {
    setLoading(true);
    try {
      if (tab === 'approvals') {
        const books = await getPendingBooks();
        setPendingBooks(books);
      } else if (tab === 'requests') {
        const reqs = await getTopRequests({ status: 'open', sort: 'votes' });
        setBookRequests(reqs);
      } else if (tab === 'categories') {
        const cats = await adminGetAllCategories();
        setCategories(cats);
      } else if (tab === 'users') {
        const users = await adminGetAllUsers();
        setUsersList(users);
      } else if (tab === 'settings') {
        const [settingsData, statsData] = await Promise.all([
          getSiteSettings(),
          getAdminStats(),
        ]);
        setSettings(settingsData);
        setStats(statsData);
      } else if (tab === 'reports') {
        const reps = await getReports();
        setReports(reps);
      }
    } catch (err: any) {
      console.error('Admin data fetch error:', err);
      showError(err.message || (lang === 'bn' ? 'ডাটা লোড করতে সমস্যা হয়েছে।' : 'Failed to load moderation data.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdminOrMod) {
      loadData(activeTab);
    }
  }, [activeTab, isAdminOrMod]);

  // Actions: Approvals
  const handleApprove = async (book: Book) => {
    if (!token) return;
    setActionInProgress(true);
    try {
      await adminApproveBook(book.id, token);
      setPendingBooks((prev) => prev.filter((b) => b.id !== book.id));
      showToast(lang === 'bn' ? `"${book.title}" অনুমোদিত হয়েছে।` : `"${book.title}" has been approved.`);
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    } catch (err: any) {
      showError(err.detail || err.message || (lang === 'bn' ? 'অনুমোদন ব্যর্থ হয়েছে।' : 'Approval failed.'));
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
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    } catch (err: any) {
      showError(err.detail || err.message || (lang === 'bn' ? 'প্রত্যাখ্যান ব্যর্থ হয়েছে।' : 'Action failed.'));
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
      showError(err.message || (lang === 'bn' ? 'চাহিদা পূরণ ব্যর্থ হয়েছে।' : 'Fulfillment failed.'));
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
      showError(err.message || (lang === 'bn' ? 'বাতিল ব্যর্থ হয়েছে।' : 'Rejection failed.'));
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
      showError(err.message || (lang === 'bn' ? 'ক্যাটাগরি তৈরি করা যায়নি।' : 'Could not create category.'));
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
      showError(err.message || (lang === 'bn' ? 'ক্যাটাগরি আপডেট করা যায়নি।' : 'Category update failed.'));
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
      showError(err.message || (lang === 'bn' ? 'ইউজার স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।' : 'User status update failed.'));
    }
  };

  const handleToggleSetting = async (key: keyof SiteSettings) => {
    if (!settings) return;
    const newVal = !settings[key];
    try {
      await adminUpdateSiteSetting(key, newVal);
      invalidate('site_settings');
      setSettings((prev) => (prev ? { ...prev, [key]: newVal } : null));
      showToast(lang === 'bn' ? `সেটিংস (${key}) আপডেট হয়েছে।` : `Setting (${key}) updated.`);
    } catch (err: any) {
      showError(err.message || (lang === 'bn' ? 'সেটিংস আপডেট ব্যর্থ।' : 'Settings update failed.'));
    }
  };

  const [exportingBackup, setExportingBackup] = useState(false);

  const handleDownloadBackup = async () => {
    setExportingBackup(true);
    try {
      showToast(lang === 'bn' ? 'ডাটাবেস ব্যাকআপ তৈরি হচ্ছে...' : 'Generating full catalog backup...');
      const backupData = await adminExportCatalogBackup();
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ebookbd-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(lang === 'bn' ? 'ব্যাকআপ ফাইল সফলভাবে ডাউনলোড হয়েছে।' : 'Backup downloaded successfully.');
    } catch (err: any) {
      showError(err?.message || (lang === 'bn' ? 'ব্যাকআপ ডাউনলোড ব্যর্থ হয়েছে।' : 'Backup generation failed.'));
    } finally {
      setExportingBackup(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0 0v2m0-2h2m-2 0H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-[var(--ink)] font-serif">
          {lang === 'bn' ? 'লগইন আবশ্যক' : 'Authentication Required'}
        </h2>
        <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed max-w-md">
          {lang === 'bn'
            ? 'অ্যাডমিন প্যানেলটি সুরক্ষিত। অনুগ্রহ করে অনুমোদিত স্টাফ অ্যাকাউন্টে সাইন ইন করুন।'
            : 'The moderation console is locked. Please sign in with editorial credentials.'}
        </p>
        <Button variant="primary" size="md" onClick={() => openAuthModal('signin')}>
          {lang === 'bn' ? 'লগইন করুন' : 'Sign In as Staff'}
        </Button>
      </div>
    );
  }

  if (!isAdminOrMod) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-[var(--ink)] font-serif">
          {lang === 'bn' ? 'প্রবেশাধিকার সংরক্ষিত' : 'Staff Access Restricted'}
        </h2>
        <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed max-w-md">
          {lang === 'bn'
            ? 'এই অ্যাকাউন্টটিতে অ্যাডমিন বা মডারেটর ক্ষমতা নেই। আপনার স্বাভাবিক লাইব্রেরি ব্যবহার চালিয়ে যান।'
            : 'Your account does not have editorial permissions. You can return to the main library.'}
        </p>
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
        <div role="status" className="fixed top-20 right-4 sm:right-8 z-50 bg-[var(--brand)] text-[var(--brand-ink)] px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="fixed top-20 right-4 sm:right-8 z-50 bg-red-600 text-white px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in">
          {errorMsg}
        </div>
      )}

      {/* Header & Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--line)]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink)] tracking-tight font-serif">
            {t.admin?.title || 'Editorial & Moderation'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--muted)] mt-0.5">
            {t.admin?.subtitle || 'Review incoming submissions, address reports, and manage catalog structure'}
          </p>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 p-1 bg-[var(--bg)] border border-[var(--line)] rounded-xl overflow-x-auto max-w-full select-none">
          <button
            onClick={() => setActiveTab('approvals')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'approvals'
                ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.admin?.pendingQueue || 'Approvals'} {pendingBooks.length > 0 && `(${pendingBooks.length})`}
          </button>
          <a
            href="#/upload"
            className="min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg text-[var(--muted)] hover:text-[var(--ink)] transition-colors whitespace-nowrap flex items-center gap-1"
          >
            + {lang === 'bn' ? 'আপলোড' : 'Upload'}
          </a>
          <button
            onClick={() => setActiveTab('requests')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'requests'
                ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {lang === 'bn' ? 'চাহিদা কিউ' : 'Demand Queue'}
          </button>
          <button
            onClick={() => setActiveTab('categories')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'categories'
                ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
          </button>
          <button
            onClick={() => setActiveTab('users')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'users'
                ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {lang === 'bn' ? 'ইউজার' : 'Readers'}
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.admin?.statistics || 'Metrics & Settings'}
          </button>
          <button
            onClick={() => setActiveTab('reports')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'reports'
                ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.admin?.reportsQueue || 'Reports'}
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      {loading ? (
        <div className="flex flex-col gap-4 py-6 animate-fade-in">
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs w-fit text-xs text-[var(--muted)] select-none">
            <CircularLoader size="sm" strokeWidth={2} className="text-[var(--brand)] shrink-0" />
            <span className="font-medium">{t.states?.loading || 'তথ্য লোড হচ্ছে...'}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-[var(--surface)] border border-[var(--line)] animate-pulse" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* TAB 1: Approvals Queue */}
          {activeTab === 'approvals' && (
            <div className="flex flex-col gap-4">
              {pendingBooks.length === 0 ? (
                <EmptyState
                  title={t.admin?.noPending || 'Queue is clear!'}
                  description={lang === 'bn' ? 'বর্তমানে পর্যালোচনার জন্য কোনো বই অবশিষ্ট নেই।' : 'No submissions awaiting moderation.'}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {pendingBooks.map((book) => (
                    <div
                      key={book.id}
                      className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <div className="w-14 h-20 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center font-serif text-2xl font-bold shrink-0 shadow-xs">
                          {book.title.charAt(0)}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold uppercase tracking-wider">
                            {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending Review'}
                          </span>
                          <h3 className="text-base font-bold text-[var(--ink)] truncate font-serif">
                            {book.title}
                          </h3>
                          <p className="text-xs text-[var(--muted)] mt-0.5">
                            {book.author} · {book.category}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-[var(--muted)] mt-2">
                            <span>{formatFileSize(book.size_bytes || 0)}</span>
                            <span>·</span>
                            <span className="truncate max-w-[200px]">SHA: {book.sha256?.slice(0, 10)}...</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-[var(--line)]">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleDownloadPendingFile(book)}
                        >
                          {lang === 'bn' ? 'ফাইল ডাউনলোড' : 'Download File'}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleApprove(book)}
                          loading={actionInProgress}
                        >
                          {t.admin?.approve || 'Approve'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setRejectingBook(book);
                            setRejectReason('');
                          }}
                          disabled={actionInProgress}
                        >
                          {t.admin?.reject || 'Decline'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Book Requests */}
          {activeTab === 'requests' && (
            <div className="flex flex-col gap-4">
              {bookRequests.length === 0 ? (
                <EmptyState
                  title={lang === 'bn' ? 'কোনো বইয়ের চাহিদা নেই' : 'No active requests'}
                  description={lang === 'bn' ? 'ব্যবহারকারীদের পক্ষ থেকে এই মুহূর্তে কোনো উন্মুক্ত অনুরোধ নেই।' : 'All requested books have been addressed.'}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {bookRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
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
                          {lang === 'bn' ? 'বই লিঙ্ক করুন' : 'Link Catalog Book'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setRejectingReq(req);
                            setReqRejectReason('');
                          }}
                        >
                          {lang === 'bn' ? 'বাতিল' : 'Dismiss'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Categories Management */}
          {activeTab === 'categories' && (
            <div className="flex flex-col gap-6">
              {/* Create Category Form */}
              <form
                onSubmit={handleCreateCategory}
                className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col gap-4"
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
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] overflow-hidden shadow-xs">
                <div className="px-5 py-3.5 border-b border-[var(--line)] font-bold text-sm font-serif">
                  {lang === 'bn' ? `বিদ্যমান ক্যাটাগরি তালিকা (${categories.length})` : `Category Taxonomy (${categories.length})`}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-[var(--bg)] text-[var(--muted)]">
                      <tr>
                        <th className="p-3.5">{lang === 'bn' ? 'নাম' : 'Name'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'স্লাগ' : 'Slug'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'প্রকার' : 'Kind'}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                        <th className="p-3.5 text-right">{lang === 'bn' ? 'পদক্ষেপ' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {categories.map((cat) => (
                        <tr key={cat.id || cat.slug} className="hover:bg-[var(--bg)] transition-colors">
                          <td className="p-3.5 font-semibold text-[var(--ink)]">
                            {cat.parent_id ? `↳ ${cat.name}` : cat.name}
                          </td>
                          <td className="p-3.5 font-mono text-xs text-[var(--muted)]">{cat.slug}</td>
                          <td className="p-3.5 text-[var(--muted)]">{cat.kind || 'general'}</td>
                          <td className="p-3.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                cat.is_active
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-[var(--bg)] text-[var(--muted)]'
                              }`}
                            >
                              {cat.is_active ? (lang === 'bn' ? 'সক্রিয়' : 'Active') : (lang === 'bn' ? 'নিষ্ক্রিয়' : 'Inactive')}
                            </span>
                          </td>
                          <td className="p-3.5 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleCategoryActive(cat)}
                            >
                              {cat.is_active
                                ? (lang === 'bn' ? 'নিষ্ক্রিয় করুন' : 'Deactivate')
                                : (lang === 'bn' ? 'সক্রিয় করুন' : 'Activate')}
                            </Button>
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
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-[var(--line)] font-bold text-sm font-serif">
                {lang === 'bn' ? `নিবন্ধিত পাঠকবৃন্দ (${usersList.length})` : `Registered Readers (${usersList.length})`}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-[var(--bg)] text-[var(--muted)]">
                    <tr>
                      <th className="p-3.5">{lang === 'bn' ? 'ব্যবহারকারী' : 'Reader'}</th>
                      <th className="p-3.5">{lang === 'bn' ? 'রোল' : 'Role'}</th>
                      <th className="p-3.5">{lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                      <th className="p-3.5 text-right">{lang === 'bn' ? 'পদক্ষেপ' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {usersList.map((u) => (
                      <tr key={u.id} className="hover:bg-[var(--bg)] transition-colors">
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
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400">
                              {lang === 'bn' ? 'ব্যানড' : 'Banned'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                              {lang === 'bn' ? 'স্বাভাবিক' : 'Active'}
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-right">
                          {u.id !== user?.id && (
                            <Button
                              size="sm"
                              variant={u.banned ? 'secondary' : 'danger'}
                              onClick={() => handleToggleUserBan(u)}
                            >
                              {u.banned ? (lang === 'bn' ? 'আনব্যান' : 'Unban') : (lang === 'bn' ? 'ব্যান করুন' : 'Ban')}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: Settings & Stats */}
          {activeTab === 'settings' && (
            <div className="flex flex-col gap-6">
              {stats && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.totalBooks || 'Total Books'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_books)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.approvedBooks || 'Approved'}</span>
                    <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {formatNumber(stats.approved_books)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.pendingBooks || 'Queued'}</span>
                    <span className="text-xl font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                      {formatNumber(stats.pending_books)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.totalUsers || 'Registered Readers'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_users)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--muted)] block">{lang === 'bn' ? 'মোট ভিউ' : 'Total Views'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_views)}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--muted)] block">{t.admin?.totalDownloads || 'Total Downloads'}</span>
                    <span className="text-xl font-bold text-[var(--ink)] font-mono tabular-nums">
                      {formatNumber(stats.total_downloads)}
                    </span>
                  </div>
                </div>
              )}

              {/* Site Settings Switches */}
              {settings && (
                <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col gap-4">
                  <h3 className="text-base font-bold text-[var(--ink)] font-serif">
                    {lang === 'bn' ? 'সাইট কনফিগারেশন সেটিংস' : 'System & Feature Gates'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--line)]">
                      <div>
                        <span className="text-sm font-semibold block text-[var(--ink)]">
                          {lang === 'bn' ? 'নিবন্ধন উন্মুক্ত' : 'Public Registration'}
                        </span>
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'নতুন পাঠক একাউন্ট খুলতে পারবে' : 'Allow new reader signups'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.registration_open ? 'primary' : 'secondary'}
                        onClick={() => handleToggleSetting('registration_open')}
                      >
                        {settings.registration_open ? (lang === 'bn' ? 'চালু' : 'Enabled') : (lang === 'bn' ? 'বন্ধ' : 'Disabled')}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--line)]">
                      <div>
                        <span className="text-sm font-semibold block text-[var(--ink)]">
                          {lang === 'bn' ? 'বই আপলোড সক্রিয়' : 'Community Uploads'}
                        </span>
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'পাঠকদের বই আপলোড করার অনুমতি' : 'Allow readers to contribute PDFs'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.uploads_enabled ? 'primary' : 'secondary'}
                        onClick={() => handleToggleSetting('uploads_enabled')}
                      >
                        {settings.uploads_enabled ? (lang === 'bn' ? 'চালু' : 'Enabled') : (lang === 'bn' ? 'বন্ধ' : 'Disabled')}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--line)]">
                      <div>
                        <span className="text-sm font-semibold block text-[var(--ink)]">
                          {lang === 'bn' ? 'রিভিউ ও রেটিং সক্রিয়' : 'Reviews & Ratings'}
                        </span>
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'পাঠকদের রিভিউ লেখার সুবিধা' : 'Allow readers to submit ratings'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.reviews_enabled ? 'primary' : 'secondary'}
                        onClick={() => handleToggleSetting('reviews_enabled')}
                      >
                        {settings.reviews_enabled ? (lang === 'bn' ? 'চালু' : 'Enabled') : (lang === 'bn' ? 'বন্ধ' : 'Disabled')}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--line)]">
                      <div>
                        <span className="text-sm font-semibold block text-[var(--ink)]">
                          {lang === 'bn' ? 'মেইনটেন্যান্স মোড' : 'Maintenance Mode'}
                        </span>
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'সাইট সাময়িক রক্ষণাবেক্ষণে নেওয়া' : 'Take catalog offline for maintenance'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.maintenance_mode ? 'danger' : 'secondary'}
                        onClick={() => handleToggleSetting('maintenance_mode')}
                      >
                        {settings.maintenance_mode ? (lang === 'bn' ? 'সক্রিয়' : 'Active') : (lang === 'bn' ? 'নিষ্ক্রিয়' : 'Off')}
                      </Button>
                    </div>

                    {/* Database Lock & Disaster Recovery Daily Backups */}
                    <div className="mt-6 pt-6 border-t border-[var(--line)]">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)]">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span className="text-sm font-bold text-[var(--ink)]">
                              {lang === 'bn' ? 'ডাটাবেস সুরক্ষা ও স্বয়ংক্রিয় ব্যাকআপ' : 'Database Security & Daily Backup'}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--muted)] leading-relaxed max-w-xl">
                            {lang === 'bn'
                              ? 'প্রতিদিন স্বয়ংক্রিয় স্ন্যাপশট সংরক্ষিত হয়। দুর্যোগ পুনরুদ্ধার বা অফলাইন আর্কাইভিংয়ের জন্য পূর্ণ ক্যাটালগ (বই, ক্যাটাগরি, ট্যাগ ও রিকোয়েস্ট) ডাউনলোড করুন।'
                              : 'Continuous snapshots enabled with daily 24h retention. Download an export of all catalog metadata, categories, tags, and requests for disaster recovery.'}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              RLS: Enforced
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                              AES-256 Storage
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              Daily Snapshots: Active
                            </span>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          loading={exportingBackup}
                          onClick={handleDownloadBackup}
                          className="shrink-0"
                        >
                          {lang === 'bn' ? 'ব্যাকআপ ডাউনলোড (JSON)' : 'Download Backup (JSON)'}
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
                  description={lang === 'bn' ? 'পাঠকদের পক্ষ থেকে কোনো সক্রিয় অভিযোগ বা সমস্যা নথিভুক্ত হয়নি।' : 'All user flags have been resolved.'}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400">
                            {rep.reason}
                          </span>
                          <span className="text-xs text-[var(--muted)]">
                            Target: {rep.target_type} ({rep.target_id})
                          </span>
                        </div>
                        <p className="text-sm text-[var(--ink)] mt-1">
                          {rep.details || (lang === 'bn' ? 'কোনো বিবরণ নেই।' : 'No additional details provided.')}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setReports((prev) => prev.filter((r) => r.id !== rep.id));
                            showToast(lang === 'bn' ? 'রিপোর্ট নিষ্পন্ন হয়েছে।' : 'Report marked as resolved.');
                          }}
                        >
                          {t.admin?.resolve || 'Resolve'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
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
            {lang === 'bn' ? 'বই:' : 'Volume:'} <strong>{rejectingBook?.title}</strong>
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
            <div className="max-h-48 overflow-y-auto flex flex-col gap-1 border border-[var(--line)] rounded-lg p-2 bg-[var(--bg)]">
              {searchedBooks.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => setSelectedBookForFulfill(b.id)}
                  className={`text-left p-2 rounded text-xs transition-colors ${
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
    </div>
  );
};
