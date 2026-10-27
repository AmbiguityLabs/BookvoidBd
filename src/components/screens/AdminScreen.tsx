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
  adminSetUserRole,
  getSiteSettings,
  adminUpdateSiteSetting,
  searchBooks,
} from '../../api/supabase';
import { adminApproveBook, adminRejectBook, requestPdfTicket } from '../../api/worker';
import { getTurnstileToken } from '../../utils/turnstile';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { EmptyState, ErrorState } from '../ui/States';
import { bn, formatNumber, formatFileSize } from '../../i18n/bn';

type AdminTab = 'approvals' | 'requests' | 'categories' | 'users' | 'settings' | 'reports';

export const AdminScreen: React.FC = () => {
  const { user, token, isAdminOrMod } = useAuth();
  const { bengaliDigits } = useTheme();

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
      showToast('Processing...');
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
      showError(err.detail || err.message || 'ফাইল ডাউনলোড করতে সমস্যা হয়েছে।');
    }
  };

  const loadTabData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'approvals') {
        const p = await getPendingBooks();
        setPendingBooks(p);
      } else if (activeTab === 'requests') {
        const reqs = await getTopRequests({ status: 'open', limit: 50 });
        setBookRequests(reqs);
      } else if (activeTab === 'categories') {
        const cats = await adminGetAllCategories();
        setCategories(cats);
      } else if (activeTab === 'users') {
        const u = await adminGetAllUsers();
        setUsersList(u);
      } else if (activeTab === 'settings') {
        const [st, sett] = await Promise.all([getAdminStats(), getSiteSettings()]);
        setStats(st);
        setSettings(sett);
      } else if (activeTab === 'reports') {
        const reps = await getReports();
        setReports(reps);
      }
    } catch (e: any) {
      showError(e?.message || 'ডাটা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTabData();
  }, [activeTab]);

  // Handle Book Search for Request Fulfillment
  useEffect(() => {
    if (fulfillingReq && bookSearchQuery.trim()) {
      const timer = setTimeout(() => {
        searchBooks({ q: bookSearchQuery.trim(), limit: 10 }).then(setSearchedBooks).catch(console.warn);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [bookSearchQuery, fulfillingReq]);

  // Actions: Approvals
  const handleApprove = async (book: Book) => {
    if (!token) {
      showError('সেশন মেয়াদোত্তীর্ণ। পুনরায় লগইন করুন।');
      return;
    }
    setActionInProgress(true);
    try {
      await adminApproveBook(book.id, token);
      setPendingBooks((prev) => prev.filter((b) => b.id !== book.id));
      showToast(`"${book.title}" অনুমোদন সম্পন্ন হয়েছে।`);
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    } catch (err: any) {
      showError(err.message || 'বই অনুমোদন ব্যর্থ হয়েছে।');
    } finally {
      setActionInProgress(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingBook || !rejectReason.trim() || !token) return;
    setActionInProgress(true);
    try {
      await adminRejectBook(rejectingBook.id, rejectReason.trim(), token);
      setPendingBooks((prev) => prev.filter((b) => b.id !== rejectingBook.id));
      showToast(`"${rejectingBook.title}" প্রত্যাখ্যান করা হয়েছে।`);
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
      setRejectingBook(null);
      setRejectReason('');
    } catch (err: any) {
      showError(err.message || 'বই প্রত্যাখ্যান ব্যর্থ হয়েছে।');
    } finally {
      setActionInProgress(false);
    }
  };

  // Actions: Requests
  const handleConfirmFulfill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfillingReq || !selectedBookForFulfill) {
      showError('অনুগ্রহ করে অনুমোদিত বই নির্বাচন করুন।');
      return;
    }
    setActionInProgress(true);
    try {
      await fulfillBookRequest(fulfillingReq.id, selectedBookForFulfill);
      setBookRequests((prev) => prev.filter((r) => r.id !== fulfillingReq.id));
      showToast('বইয়ের চাহিদা সফলভাবে পূরণ হিসেবে চিহ্নিত হয়েছে।');
      setFulfillingReq(null);
      setSelectedBookForFulfill('');
      setBookSearchQuery('');
    } catch (err: any) {
      showError(err.message || 'অনুরোধ পূরণ ব্যর্থ হয়েছে।');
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
      showToast('অনুরোধটি বাতিল করা হয়েছে।');
      setRejectingReq(null);
      setReqRejectReason('');
    } catch (err: any) {
      showError(err.message || 'অনুরোধ বাতিল ব্যর্থ হয়েছে।');
    } finally {
      setActionInProgress(false);
    }
  };

  // Actions: Categories
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setCreatingCat(true);
    try {
      const slug = newCatSlug.trim() || newCatName.trim().toLowerCase().replace(/\s+/g, '-');
      const created = await adminCreateCategory({
        name: newCatName.trim(),
        slug,
        kind: newCatKind,
        parent_id: newCatParent ? parseInt(newCatParent, 10) : null,
      });
      setCategories((prev) => [...prev, created]);
      setNewCatName('');
      setNewCatSlug('');
      showToast('নতুন ক্যাটাগরি তৈরি হয়েছে।');
    } catch (err: any) {
      showError(err.message || 'ক্যাটাগরি তৈরিতে ব্যর্থতা (সম্ভবত ডুপ্লিকেট স্লাগ)।');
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
      showToast(`"${cat.name}" এর সক্রিয়তা পরিবর্তন হয়েছে।`);
    } catch (err: any) {
      showError(err.message || 'ক্যাটাগরি আপডেট করা যায়নি।');
    }
  };

  // Actions: Users & Settings
  const handleToggleUserBan = async (targetUser: Profile) => {
    if (targetUser.id === user?.id) {
      showError('নিজের অ্যাকাউন্ট ব্যান করা সম্ভব নয়।');
      return;
    }
    try {
      if (targetUser.banned) {
        await adminUnbanUser(targetUser.id);
        showToast(`"${targetUser.display_name}" আনব্যান করা হয়েছে।`);
      } else {
        await adminBanUser(targetUser.id, 'অ্যাডমিন কর্তৃক ব্যান');
        showToast(`"${targetUser.display_name}" ব্যান করা হয়েছে।`);
      }
      setUsersList((prev) =>
        prev.map((u) => (u.id === targetUser.id ? { ...u, banned: !targetUser.banned } : u))
      );
    } catch (err: any) {
      showError(err.message || 'ইউজার স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।');
    }
  };

  const handleToggleSetting = async (key: keyof SiteSettings) => {
    if (!settings) return;
    const newVal = !settings[key];
    try {
      await adminUpdateSiteSetting(key, newVal);
      setSettings((prev) => (prev ? { ...prev, [key]: newVal } : null));
      showToast(`সেটিংস (${key}) আপডেট হয়েছে।`);
    } catch (err: any) {
      showError(err.message || 'সেটিংস আপডেট ব্যর্থ।');
    }
  };



  if (!isAdminOrMod) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <div className="w-16 h-16 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0 0v2m0-2h2m-2 0H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
          অ্যাডমিন বা মডারেটর প্রবেশাধিকার প্রয়োজন
        </h2>
        <p className="text-sm text-neutral-500 leading-relaxed max-w-md">
          এই বিভাগটি মডারেশন কিউ এবং সিস্টেম ব্যবস্থাপনার জন্য সংরক্ষিত।
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-12 flex flex-col gap-6">
      {/* Toast and Alert Banners */}
      {successMsg && (
        <div role="status" className="fixed top-20 right-4 sm:right-8 z-50 bg-[var(--ok)] text-white px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="fixed top-20 right-4 sm:right-8 z-50 bg-[var(--danger)] text-white px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in">
          {errorMsg}
        </div>
      )}

      {/* Header & Sub-section Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
            মডারেশন ও অ্যাডমিন প্যানেল
          </h1>
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mt-0.5">
            বইয়ের অনুমোদন, সরাসরি বই সংযোজন, ক্যাটাগরি এবং সাইট নিয়ন্ত্রণ
          </p>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 p-1 bg-neutral-200/60 dark:bg-neutral-800/80 rounded-xl overflow-x-auto max-w-full select-none">
          <button
            onClick={() => setActiveTab('approvals')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'approvals'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            বই অনুমোদন {pendingBooks.length > 0 && `(${pendingBooks.length})`}
          </button>
          <a
            href="#/upload"
            className="min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap flex items-center gap-1"
          >
            ➕ নতুন বই আপলোড
          </a>
          <button
            onClick={() => setActiveTab('requests')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'requests'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            চাহিদা কিউ
          </button>
          <button
            onClick={() => setActiveTab('categories')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'categories'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            ক্যাটাগরি
          </button>
          <button
            onClick={() => setActiveTab('users')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'users'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            ইউজার
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            সেটিংস ও পরিসংখ্যান
          </button>
          <button
            onClick={() => setActiveTab('reports')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'reports'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            রিপোর্ট
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      {loading ? (
        <div className="py-12 flex justify-center text-sm text-neutral-500">
          ডাটা লোড হচ্ছে...
        </div>
      ) : (
        <>
          {/* TAB 1: Approvals Queue */}
          {activeTab === 'approvals' && (
            <div className="flex flex-col gap-4">
              {pendingBooks.length === 0 ? (
                <EmptyState
                  title="কোনো অপেক্ষমাণ বই নেই"
                  description="বর্তমানে পর্যালোচনার জন্য কোনো বই অবশিষ্ট নেই।"
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {pendingBooks.map((book) => (
                    <div
                      key={book.id}
                      className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <div className="w-14 h-20 rounded-xl bg-gradient-to-br from-teal-950 to-slate-900 text-white flex items-center justify-center font-serif text-2xl font-bold shrink-0">
                          {book.title.charAt(0)}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs text-amber-600 font-semibold uppercase">
                            অপেক্ষমাণ
                          </span>
                          <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate">
                            {book.title}
                          </h3>
                          <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                            লেখক: {book.author} · {book.category}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-neutral-500 mt-2">
                            <span>আকার: {formatFileSize(book.size_bytes, bengaliDigits)}</span>
                            <span>·</span>
                            <span className="truncate max-w-[200px]">SHA: {book.sha256?.slice(0, 10)}...</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-neutral-100 dark:border-neutral-800">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleDownloadPendingFile(book)}
                        >
                          ফাইল ডাউনলোড
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleApprove(book)}
                          loading={actionInProgress}
                        >
                          অনুমোদন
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
                          প্রত্যাখ্যান
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}



          {/* TAB 2: Book Requests Fulfillment */}
          {activeTab === 'requests' && (
            <div className="flex flex-col gap-4">
              {bookRequests.length === 0 ? (
                <EmptyState
                  title="কোনো বইয়ের চাহিদা নেই"
                  description="ব্যবহারকারীদের পক্ষ থেকে এই মুহূর্তে কোনো উন্মুক্ত অনুরোধ নেই।"
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {bookRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-4 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs text-neutral-500 mb-1">
                          <span className="font-semibold text-[var(--vote)]">
                            ভোট: {formatNumber(req.vote_count, bengaliDigits)}
                          </span>
                          {req.category_name && <span>· {req.category_name}</span>}
                        </div>
                        <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                          {req.title}
                        </h3>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                          লেখক: {req.author} {req.note && `· (${req.note})`}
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
                          বই লিঙ্ক করুন
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setRejectingReq(req);
                            setReqRejectReason('');
                          }}
                        >
                          বাতিল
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
                className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-4"
              >
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                  নতুন ক্যাটাগরি তৈরি করুন
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Input
                    label="নাম"
                    placeholder="যেমন: উচ্চমাধ্যমিক"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    required
                  />
                  <Input
                    label="স্লাগ (ঐচ্ছিক)"
                    placeholder="যেমন: hsc"
                    value={newCatSlug}
                    onChange={(e) => setNewCatSlug(e.target.value)}
                  />
                  <Select
                    label="প্রকার (Kind)"
                    value={newCatKind}
                    onChange={(e) => setNewCatKind(e.target.value)}
                    options={[
                      { value: 'general', label: 'সাধারণ (General)' },
                      { value: 'level', label: 'শ্রেণি স্তর (Level)' },
                      { value: 'admission', label: 'ভর্তি প্রস্তুতি (Admission)' },
                      { value: 'exam', label: 'প্রতিযোগিতা/চাকরি (Exam)' },
                      { value: 'topic', label: 'টপিক (Topic)' },
                    ]}
                  />
                  <Select
                    label="মূল ক্যাটাগরি (Parent)"
                    value={newCatParent}
                    onChange={(e) => setNewCatParent(e.target.value)}
                    options={[
                      { value: '', label: 'কোনো প্যারেন্ট নেই (শীর্ষ স্তর)' },
                      ...categories.map((c) => ({
                        value: String(c.id || ''),
                        label: c.name,
                      })),
                    ]}
                  />
                </div>
                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" size="sm" loading={creatingCat}>
                    ক্যাটাগরি সংরক্ষণ
                  </Button>
                </div>
              </form>

              {/* Existing Categories Table */}
              <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-xs">
                <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 font-bold text-sm">
                  বিদ্যমান ক্যাটাগরি তালিকা ({categories.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-neutral-50 dark:bg-neutral-800/50 text-neutral-600 dark:text-neutral-400">
                      <tr>
                        <th className="p-3">নাম</th>
                        <th className="p-3">স্লাগ</th>
                        <th className="p-3">প্রকার</th>
                        <th className="p-3">স্ট্যাটাস</th>
                        <th className="p-3 text-right">পদক্ষেপ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {categories.map((cat) => (
                        <tr key={cat.id || cat.slug} className="hover:bg-neutral-50 dark:hover:bg-neutral-850">
                          <td className="p-3 font-semibold text-neutral-900 dark:text-neutral-100">
                            {cat.parent_id ? `↳ ${cat.name}` : cat.name}
                          </td>
                          <td className="p-3 font-mono text-xs text-neutral-500">{cat.slug}</td>
                          <td className="p-3 text-neutral-600 dark:text-neutral-400">{cat.kind || 'general'}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                cat.is_active
                                  ? 'bg-[var(--ok-bg)] text-[var(--ok)]'
                                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                              }`}
                            >
                              {cat.is_active ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleCategoryActive(cat)}
                            >
                              {cat.is_active ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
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
            <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 font-bold text-sm">
                নিবন্ধিত ব্যবহারকারী ({usersList.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-neutral-50 dark:bg-neutral-800/50 text-neutral-600 dark:text-neutral-400">
                    <tr>
                      <th className="p-3">ব্যবহারকারী</th>
                      <th className="p-3">রোল</th>
                      <th className="p-3">স্ট্যাটাস</th>
                      <th className="p-3 text-right">পদক্ষেপ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {usersList.map((u) => (
                      <tr key={u.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-850">
                        <td className="p-3">
                          <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                            {u.display_name}
                          </span>
                          <span className="text-xs text-neutral-400 font-mono">
                            @{u.username}
                          </span>
                        </td>
                        <td className="p-3">
                          <span className="font-semibold uppercase text-xs">
                            {u.role === 'admin' ? 'অ্যাডমিন' : u.role === 'moderator' ? 'মডারেটর' : 'সাধারণ পাঠক'}
                          </span>
                        </td>
                        <td className="p-3">
                          {u.banned ? (
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-red-700">
                              ব্যানড
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-green-100 text-green-700">
                              স্বাভাবিক
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          {u.id !== user?.id && (
                            <Button
                              size="sm"
                              variant={u.banned ? 'secondary' : 'danger'}
                              onClick={() => handleToggleUserBan(u)}
                            >
                              {u.banned ? 'আনব্যান' : 'ব্যান করুন'}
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
              {/* Statistics Grid */}
              {stats && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-500 block">মোট বই</span>
                    <span className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tabular-nums">
                      {formatNumber(stats.total_books, bengaliDigits)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-500 block">অনুমোদিত</span>
                    <span className="text-xl font-bold text-[var(--ok)] tabular-nums">
                      {formatNumber(stats.approved_books, bengaliDigits)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-500 block">অপেক্ষমাণ</span>
                    <span className="text-xl font-bold text-amber-600 tabular-nums">
                      {formatNumber(stats.pending_books, bengaliDigits)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-500 block">ব্যবহারকারী</span>
                    <span className="text-xl font-bold tabular-nums">
                      {formatNumber(stats.total_users, bengaliDigits)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-500 block">মোট ভিউ</span>
                    <span className="text-xl font-bold tabular-nums">
                      {formatNumber(stats.total_views, bengaliDigits)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-500 block">মোট ডাউনলোড</span>
                    <span className="text-xl font-bold tabular-nums">
                      {formatNumber(stats.total_downloads, bengaliDigits)}
                    </span>
                  </div>
                </div>
              )}

              {/* Site Settings Switches */}
              {settings && (
                <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-4">
                  <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                    সাইট কনফিগারেশন সেটিংস
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                      <div>
                        <span className="text-sm font-semibold block">নিবন্ধন উন্মুক্ত</span>
                        <span className="text-xs text-neutral-500">নতুন পাঠক একাউন্ট খুলতে পারবে</span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.registration_open ? 'primary' : 'secondary'}
                        onClick={() => handleToggleSetting('registration_open')}
                      >
                        {settings.registration_open ? 'চালু' : 'বন্ধ'}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                      <div>
                        <span className="text-sm font-semibold block">বই আপলোড সক্রিয়</span>
                        <span className="text-xs text-neutral-500">পাঠকদের বই আপলোড করার অনুমতি</span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.uploads_enabled ? 'primary' : 'secondary'}
                        onClick={() => handleToggleSetting('uploads_enabled')}
                      >
                        {settings.uploads_enabled ? 'চালু' : 'বন্ধ'}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                      <div>
                        <span className="text-sm font-semibold block">রিভিউ ও রেটিং সক্রিয়</span>
                        <span className="text-xs text-neutral-500">পাঠকদের রিভিউ লেখার সুবিধা</span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.reviews_enabled ? 'primary' : 'secondary'}
                        onClick={() => handleToggleSetting('reviews_enabled')}
                      >
                        {settings.reviews_enabled ? 'চালু' : 'বন্ধ'}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                      <div>
                        <span className="text-sm font-semibold block">মেইনটেন্যান্স মোড</span>
                        <span className="text-xs text-neutral-500">সাইট সাময়িক রক্ষণাবেক্ষণে নেওয়া</span>
                      </div>
                      <Button
                        size="sm"
                        variant={settings.maintenance_mode ? 'danger' : 'secondary'}
                        onClick={() => handleToggleSetting('maintenance_mode')}
                      >
                        {settings.maintenance_mode ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                      </Button>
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
                  title="কোনো অনিষ্পন্ন রিপোর্ট নেই"
                  description="পাঠকদের পক্ষ থেকে কোনো সক্রিয় অভিযোগ বা সমস্যা নথিভুক্ত হয়নি।"
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-4 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400">
                            {rep.reason}
                          </span>
                          <span className="text-xs text-neutral-500">
                            টার্গেট: {rep.target_type} ({rep.target_id})
                          </span>
                        </div>
                        <p className="text-sm text-neutral-800 dark:text-neutral-200 mt-1">
                          {rep.details || 'কোনো বিবরণ নেই।'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setReports((prev) => prev.filter((r) => r.id !== rep.id));
                            showToast('রিপোর্ট নিষ্পন্ন হিসেবে চিহ্নিত হয়েছে।');
                          }}
                        >
                          মীমাংসা করুন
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
        title="বই প্রত্যাখ্যান করুন"
      >
        <form onSubmit={handleConfirmReject} className="flex flex-col gap-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            বই: <strong>{rejectingBook?.title}</strong>
          </p>
          <Textarea
            label="প্রত্যাখ্যানের সুনির্দিষ্ট কারণ"
            placeholder="যেমন: অস্পষ্ট স্ক্যান, কপিরাইট বা পৃষ্ঠা অসম্পূর্ণ..."
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            required
            rows={3}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRejectingBook(null)}
            >
              বাতিল
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              loading={actionInProgress}
            >
              প্রত্যাখ্যান নিশ্চিত করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Fulfill Request Modal */}
      <Modal
        isOpen={Boolean(fulfillingReq)}
        onClose={() => setFulfillingReq(null)}
        title="চাহিদার সাথে বই লিঙ্ক করুন"
      >
        <form onSubmit={handleConfirmFulfill} className="flex flex-col gap-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            অনুরোধ: <strong>{fulfillingReq?.title}</strong> ({fulfillingReq?.author})
          </p>
          <Input
            label="লাইব্রেরির বই খুঁজুন"
            placeholder="বইয়ের নাম লিখে সার্চ করুন..."
            value={bookSearchQuery}
            onChange={(e) => setBookSearchQuery(e.target.value)}
          />

          {searchedBooks.length > 0 && (
            <div className="max-h-48 overflow-y-auto flex flex-col gap-1 border border-neutral-200 dark:border-neutral-800 rounded-lg p-2">
              {searchedBooks.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => setSelectedBookForFulfill(b.id)}
                  className={`text-left p-2 rounded text-xs transition-colors ${
                    selectedBookForFulfill === b.id
                      ? 'bg-[var(--brand-50)] dark:bg-[var(--brand-950)] text-[var(--brand)] font-bold'
                      : 'hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  {b.title} — {b.author}
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setFulfillingReq(null)}
            >
              বাতিল
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!selectedBookForFulfill}
              loading={actionInProgress}
            >
              লিঙ্ক নিশ্চিত করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reject Request Modal */}
      <Modal
        isOpen={Boolean(rejectingReq)}
        onClose={() => setRejectingReq(null)}
        title="বইয়ের অনুরোধ বাতিল করুন"
      >
        <form onSubmit={handleConfirmRejectRequest} className="flex flex-col gap-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            অনুরোধ: <strong>{rejectingReq?.title}</strong>
          </p>
          <Textarea
            label="বাতিলের কারণ"
            placeholder="যেমন: বাজারজাতকরণ বা অপ্রাপ্য..."
            value={reqRejectReason}
            onChange={(e) => setReqRejectReason(e.target.value)}
            required
            rows={3}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRejectingReq(null)}
            >
              বাতিল
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              loading={actionInProgress}
            >
              বাতিল নিশ্চিত করুন
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
