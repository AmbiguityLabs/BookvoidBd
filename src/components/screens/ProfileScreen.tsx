/**
 * Profile Screen for e-bookBd
 * Mobile-first (390px) profile management, genuine Supabase stats,
 * avatar upload to storage, theme toggle (system/light/dark), language selector, and staff admin gateway.
 * Zero telemetry, zero mock data, bilingual support (English & Bengali).
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { supabase, getUserUploadedBooks } from '../../api/supabase';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import type { Book } from '../../types';

interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ProfileScreenProps {
  onSelectBook?: (book: Book) => void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({ onSelectBook }) => {
  const {
    user,
    role,
    isAdminOrMod,
    signOut,
    openAuthModal,
    updatePreferences,
    refreshProfile,
  } = useAuth();

  const { t, lang, setLang, formatNumber, formatDate } = useI18n();

  // User Stats State
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [uploadCount, setUploadCount] = useState<number | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [requestCount, setRequestCount] = useState<number | null>(null);

  // User Uploaded Books State
  const [uploadedBooks, setUploadedBooks] = useState<Book[]>([]);
  const [activeUploadFilter, setActiveUploadFilter] = useState<'all' | 'approved' | 'pending' | 'rejected'>('all');
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const [uploadsError, setUploadsError] = useState<string | null>(null);
  const myUploadsSectionRef = useRef<HTMLDivElement>(null);

  // Staff State (Pending books count)
  const [pendingBooksCount, setPendingBooksCount] = useState<number>(0);

  // Notifications Modal State
  const [isNotifModalOpen, setIsNotifModalOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifsLoading, setNotifsLoading] = useState(false);

  // Edit Profile Sheet State
  const [isEditSheetOpen, setIsEditSheetOpen] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccessMsg, setEditSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Avatar image load error fallback flag
  const [imgLoadFailed, setImgLoadFailed] = useState(false);

  // Theme selection
  const selectedTheme = user?.preferences?.theme || 'system';

  // Fetch counts: My Uploads, Bookmarks, Book Requests, and Pending Books for Staff
  const fetchProfileData = useCallback(async () => {
    if (!user) {
      setStatsLoading(false);
      return;
    }

    setStatsLoading(true);
    setStatsError(null);

    try {
      const [uploadsRes, bookmarksRes, requestsRes, notifsRes] = await Promise.all([
        supabase
          .from('books')
          .select('*', { count: 'exact', head: true })
          .eq('uploader_id', user.id),
        supabase
          .from('bookmarks')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id),
        supabase
          .from('book_requests')
          .select('*', { count: 'exact', head: true })
          .eq('requester_id', user.id),
        supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('is_read', false),
      ]);

      if (uploadsRes.error) throw uploadsRes.error;
      if (bookmarksRes.error) throw bookmarksRes.error;
      if (requestsRes.error) throw requestsRes.error;

      setUploadCount(uploadsRes.count ?? 0);
      setBookmarkCount(bookmarksRes.count ?? 0);
      setRequestCount(requestsRes.count ?? 0);
      setUnreadCount(notifsRes.count ?? 0);

      // If Staff, fetch pending books count
      if (user.role === 'admin' || user.role === 'moderator') {
        const { count: pendingCount, error: pendingErr } = await supabase
          .from('books')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending');

        if (!pendingErr && pendingCount !== null) {
          setPendingBooksCount(pendingCount);
        }
      }

      // Fetch user's uploaded books list
      setUploadsLoading(true);
      setUploadsError(null);
      try {
        const booksData = await getUserUploadedBooks(user.id);
        setUploadedBooks(booksData);
      } catch (booksErr: any) {
        console.warn('Could not fetch user uploaded books:', booksErr);
        setUploadsError(
          lang === 'bn' ? 'আপলোডকৃত বই লোড করতে সমস্যা হয়েছে।' : 'Could not load your uploaded books.'
        );
      } finally {
        setUploadsLoading(false);
      }
    } catch (err: any) {
      console.error('Error fetching profile data:', err);
      setStatsError(lang === 'bn' ? 'পরিসংখ্যান লোড করতে সমস্যা হয়েছে।' : 'Could not load reader statistics.');
    } finally {
      setStatsLoading(false);
    }
  }, [user, lang]);

  useEffect(() => {
    fetchProfileData();

    const handleBooksChanged = () => {
      fetchProfileData();
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => {
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
    };
  }, [fetchProfileData]);

  // Sync edit form with current user details
  useEffect(() => {
    if (user) {
      setEditDisplayName(user.display_name || '');
      setEditUsername(user.username || '');
      setEditBio(user.bio || '');
      setAvatarPreviewUrl(user.avatar_url || null);
      setImgLoadFailed(false);
    }
  }, [user]);

  // Load notifications list when modal opens
  const loadNotifications = async () => {
    if (!user) return;
    setNotifsLoading(true);
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(40);

      if (error) throw error;
      setNotifications((data || []) as NotificationItem[]);
    } catch (err) {
      console.error('Error loading notifications:', err);
    } finally {
      setNotifsLoading(false);
    }
  };

  const handleOpenNotifications = () => {
    setIsNotifModalOpen(true);
    loadNotifications();
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!user || notifications.length === 0) return;
    try {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user.id);

      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error('Error marking notifications as read:', err);
    }
  };

  // Theme switch handler
  const handleSelectTheme = async (mode: 'system' | 'light' | 'dark') => {
    if (mode === 'dark') {
      document.documentElement.classList.add('dark');
    } else if (mode === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
    await updatePreferences({ theme: mode });
  };

  // Open profile edit sheet
  const handleOpenEditSheet = () => {
    if (user) {
      setEditDisplayName(user.display_name || '');
      setEditUsername(user.username || '');
      setEditBio(user.bio || '');
      setAvatarPreviewUrl(user.avatar_url || null);
      setAvatarFile(null);
      setEditError(null);
      setIsEditSheetOpen(true);
    }
  };

  // Handle avatar file selection
  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      setEditError(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ২ MB হতে পারবে।' : 'Avatar image size must be under 2 MB.');
      return;
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setEditError(lang === 'bn' ? 'শুধুমাত্র JPG, PNG অথবা WebP ফরম্যাটের ছবি গ্রহণযোগ্য।' : 'Only JPG, PNG or WebP images are allowed.');
      return;
    }

    setAvatarFile(file);
    setEditError(null);
    const objectUrl = URL.createObjectURL(file);
    setAvatarPreviewUrl(objectUrl);
  };

  // Save profile updates
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const trimmedName = editDisplayName.trim();
    const cleanUsername = editUsername.trim().toLowerCase();
    const trimmedBio = editBio.trim();

    if (!trimmedName) {
      setEditError(lang === 'bn' ? 'প্রদর্শন নাম খালি রাখা যাবে না।' : 'Full Name cannot be empty.');
      return;
    }

    if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
      setEditError(lang === 'bn' ? 'ইউজারনেম ৩ থেকে ৩০ অক্ষরের হতে হবে (ছোট ইংরেজি অক্ষর, সংখ্যা ও _)।' : 'Username must be 3-30 lowercase characters (a-z, 0-9, _).');
      return;
    }

    setEditLoading(true);
    setEditError(null);

    try {
      let finalAvatarUrl = user.avatar_url;

      if (avatarFile) {
        const fileExt = avatarFile.name.split('.').pop() || 'jpg';
        const fileName = `${Date.now()}.${fileExt}`;
        const filePath = `${user.id}/${fileName}`;

        const { error: uploadErr } = await supabase.storage
          .from('avatars')
          .upload(filePath, avatarFile, { upsert: true });

        if (uploadErr) {
          throw new Error(lang === 'bn' ? `ছবি আপলোড ব্যর্থ: ${uploadErr.message}` : `Photo upload failed: ${uploadErr.message}`);
        }

        const { data: urlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(filePath);

        finalAvatarUrl = urlData.publicUrl;
      }

      // Update public.profiles row
      const { error: updateErr } = await supabase
        .from('profiles')
        .update({
          display_name: trimmedName,
          username: cleanUsername,
          bio: trimmedBio || null,
          avatar_url: finalAvatarUrl,
        })
        .eq('id', user.id);

      if (updateErr) {
        if (
          updateErr.code === '23505' ||
          updateErr.message.includes('profiles_username_uq') ||
          updateErr.message.includes('unique')
        ) {
          throw new Error(lang === 'bn' ? 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হয়েছে, অন্য একটি বেছে নিন।' : 'This username is already taken. Please choose another.');
        }
        if (updateErr.message.includes('profiles_username_check')) {
          throw new Error(lang === 'bn' ? 'ইউজারনেম ৩ থেকে ৩০ অক্ষরের হতে হবে।' : 'Username must be 3-30 characters long.');
        }
        if (updateErr.code === '42501') {
          throw new Error(lang === 'bn' ? 'এই তথ্য পরিবর্তনের অনুমতি নেই।' : 'You do not have permission to modify this.');
        }
        throw new Error(updateErr.message || (lang === 'bn' ? 'প্রোফাইল সংরক্ষণ ব্যর্থ হয়েছে।' : 'Could not save profile.'));
      }

      await refreshProfile();
      setIsEditSheetOpen(false);
      setEditSuccessMsg(lang === 'bn' ? 'প্রোফাইল সফলভাবে আপডেট করা হয়েছে।' : 'Profile updated successfully.');
      setTimeout(() => setEditSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error('Error saving profile:', err);
      setEditError(err.message || (lang === 'bn' ? 'সংরক্ষণ ব্যর্থ হয়েছে, পুনরায় চেষ্টা করুন।' : 'Save failed. Please try again.'));
    } finally {
      setEditLoading(false);
    }
  };

  const initialLetter =
    user?.display_name?.trim()?.charAt(0) ||
    user?.username?.trim()?.charAt(0) ||
    'R';

  const approvedUploads = uploadedBooks.filter((b) => b.status === 'approved');
  const pendingUploads = uploadedBooks.filter((b) => b.status === 'pending');
  const rejectedUploads = uploadedBooks.filter((b) => b.status === 'rejected');

  const filteredUploads = uploadedBooks.filter((b) => {
    if (activeUploadFilter === 'approved') return b.status === 'approved';
    if (activeUploadFilter === 'pending') return b.status === 'pending';
    if (activeUploadFilter === 'rejected') return b.status === 'rejected';
    return true; // 'all'
  });

  return (
    <div className="w-full max-w-[520px] sm:max-w-xl mx-auto px-4 py-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Success Notification Alert */}
      {editSuccessMsg && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-sm font-medium border border-emerald-300 dark:border-emerald-800/60 shadow-xs animate-in fade-in"
        >
          {editSuccessMsg}
        </div>
      )}

      {/* Guest / Not Logged In State */}
      {!user ? (
        <div className="p-8 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-sm flex flex-col items-center text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-serif">
              {lang === 'bn' ? 'e-bookBd অ্যাকাউন্টে স্বাগতম' : 'Welcome to Your Library Profile'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--muted)] max-w-sm mt-1 leading-relaxed">
              {lang === 'bn'
                ? 'বই বুকমার্ক করা, চাহিদা জানানো এবং নিজস্ব আপলোড ট্র্যাক করতে লগইন করুন।'
                : 'Sign in to save books, track reading progress, vote on catalog requests, and contribute PDF volumes.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2 w-full max-w-xs">
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => openAuthModal('signin')}
            >
              {t.profile?.login || 'Sign In / Register'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Header Card: Avatar, Name, @username, Role */}
          <section
            aria-label="User Profile"
            className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-sm flex items-center gap-5"
          >
            {/* Avatar */}
            <div className="relative shrink-0">
              {user.avatar_url && !imgLoadFailed ? (
                <img
                  src={user.avatar_url}
                  alt={user.display_name || user.username}
                  onError={() => setImgLoadFailed(true)}
                  className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-[var(--line)] shadow-xs"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-[var(--brand)] text-[var(--brand-ink)] font-bold text-3xl font-serif flex items-center justify-center shrink-0 shadow-xs select-none"
                >
                  {initialLetter}
                </div>
              )}
            </div>

            {/* Identity & Role */}
            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold text-[var(--ink)] truncate font-serif">
                  {user.display_name}
                </h1>
                {role === 'admin' && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 shrink-0">
                    {t.profile?.adminBadge || 'Admin'}
                  </span>
                )}
                {role === 'moderator' && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-500/15 text-teal-800 dark:text-teal-300 border border-teal-500/30 shrink-0">
                    {t.profile?.moderatorBadge || 'Curator'}
                  </span>
                )}
              </div>

              <p className="text-xs text-[var(--muted)] font-mono mt-0.5 truncate">
                @{user.username}
              </p>

              {user.bio && (
                <p className="text-xs text-[var(--muted)] mt-2 line-clamp-2 leading-relaxed">
                  {user.bio}
                </p>
              )}
            </div>
          </section>

          {/* Staff Gateway: Admin Panel link */}
          {isAdminOrMod && (
            <a
              href="#/admin"
              className="group p-4 rounded-2xl bg-neutral-900 text-white dark:bg-neutral-800 dark:border dark:border-neutral-700 shadow-sm flex items-center justify-between gap-3 min-h-[56px] transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-bold text-white group-hover:text-amber-300 transition-colors font-serif">
                    {t.admin?.title || 'Editorial & Moderation'}
                  </span>
                  <span className="text-xs text-neutral-400 truncate">
                    {lang === 'bn' ? 'বই অনুমোদন, ক্যাটাগরি ও সিস্টেম নিয়ন্ত্রণ' : 'Catalog queue, approvals & settings'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {formatNumber(pendingBooksCount)} {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}
                </span>
                <svg className="w-4 h-4 text-neutral-400 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                </svg>
              </div>
            </a>
          )}

          {/* Stat Cards: Zero-pill typography with subtle borders */}
          <section aria-label="Reader Statistics" className="flex flex-col gap-2">
            {statsLoading ? (
              <div className="grid grid-cols-3 gap-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col items-center justify-center gap-1.5 h-20 animate-pulse"
                  >
                    <div className="w-8 h-5 bg-[var(--line)] rounded-md" />
                    <div className="w-14 h-3 bg-[var(--line)] rounded-md" />
                  </div>
                ))}
              </div>
            ) : statsError ? (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs flex items-center justify-between border border-red-200 dark:border-red-900/50">
                <span>{statsError}</span>
                <button
                  onClick={fetchProfileData}
                  className="font-semibold underline ml-2 hover:opacity-80 focus-visible:outline-hidden"
                >
                  {t.states?.retry || 'Retry'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {/* 1. Uploads */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveUploadFilter('all');
                    myUploadsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] shadow-xs flex flex-col items-center justify-center text-center transition-colors cursor-pointer"
                >
                  <span className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-mono">
                    {formatNumber(uploadCount ?? 0)}
                  </span>
                  <span className="text-xs font-medium text-[var(--muted)] mt-0.5">
                    {t.profile?.contributions || 'Submissions'}
                  </span>
                </button>

                {/* 2. Bookmarks */}
                <a
                  href="#/library"
                  className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] shadow-xs flex flex-col items-center justify-center text-center transition-colors"
                >
                  <span className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-mono">
                    {formatNumber(bookmarkCount ?? 0)}
                  </span>
                  <span className="text-xs font-medium text-[var(--muted)] mt-0.5">
                    {t.profile?.totalBookmarks || 'Saved'}
                  </span>
                </a>

                {/* 3. Requests */}
                <a
                  href="#/demand"
                  className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] shadow-xs flex flex-col items-center justify-center text-center transition-colors"
                >
                  <span className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-mono">
                    {formatNumber(requestCount ?? 0)}
                  </span>
                  <span className="text-xs font-medium text-[var(--muted)] mt-0.5">
                    {lang === 'bn' ? 'আমার চাহিদা' : 'Requests'}
                  </span>
                </a>
              </div>
            )}
          </section>

          {/* My Uploaded Books Tabbed Section */}
          <section
            ref={myUploadsSectionRef}
            id="my-uploads-section"
            aria-label="My Uploaded Books"
            className="p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs flex flex-col gap-5 scroll-mt-20"
          >
            {/* Section Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-[var(--ink)] font-serif">
                    {lang === 'bn' ? 'আমার আপলোডকৃত বইসমূহ' : 'My Uploaded Volumes'}
                  </h2>
                  <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-[var(--brand)]/10 text-[var(--brand)]">
                    {formatNumber(uploadedBooks.length)}
                  </span>
                </div>
                <p className="text-xs text-[var(--muted)] mt-1">
                  {lang === 'bn'
                    ? 'আপনার আপলোড করা সকল বইয়ের অনুমোদনের অবস্থা, পাঠকদের পড়ার সংখ্যা ও বিস্তারিত তথ্য।'
                    : 'Track your library submissions, moderation status, readers feedback and engagement.'}
                </p>
              </div>

              <a
                href="#/upload"
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity shrink-0 shadow-2xs"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                </svg>
                {lang === 'bn' ? 'নতুন বই আপলোড করুন' : 'Upload New Volume'}
              </a>
            </div>

            {/* Segmented Filter Tabs: All, Approved, Pending, Rejected */}
            <div
              role="tablist"
              aria-label="Filter Uploaded Books"
              className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--line)] overflow-x-auto text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeUploadFilter === 'all'}
                onClick={() => setActiveUploadFilter('all')}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-lg font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                  activeUploadFilter === 'all'
                    ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span>{lang === 'bn' ? 'সব' : 'All'}</span>
                <span className="font-mono text-[11px] opacity-80">({formatNumber(uploadedBooks.length)})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeUploadFilter === 'approved'}
                onClick={() => setActiveUploadFilter('approved')}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-lg font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                  activeUploadFilter === 'approved'
                    ? 'bg-[var(--surface)] text-[var(--ok)] font-bold shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[var(--ok)] shrink-0" />
                <span>{lang === 'bn' ? 'অনুমোদিত' : 'Approved'}</span>
                <span className="font-mono text-[11px] opacity-80">({formatNumber(approvedUploads.length)})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeUploadFilter === 'pending'}
                onClick={() => setActiveUploadFilter('pending')}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-lg font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                  activeUploadFilter === 'pending'
                    ? 'bg-[var(--surface)] text-[var(--vote)] font-bold shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[var(--vote)] shrink-0" />
                <span>{lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}</span>
                <span className="font-mono text-[11px] opacity-80">({formatNumber(pendingUploads.length)})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeUploadFilter === 'rejected'}
                onClick={() => setActiveUploadFilter('rejected')}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-lg font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                  activeUploadFilter === 'rejected'
                    ? 'bg-[var(--surface)] text-[var(--danger)] font-bold shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[var(--danger)] shrink-0" />
                <span>{lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected'}</span>
                <span className="font-mono text-[11px] opacity-80">({formatNumber(rejectedUploads.length)})</span>
              </button>
            </div>

            {/* Book Cards / Status List */}
            {uploadsLoading ? (
              <div className="flex flex-col gap-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--line)] h-24 animate-pulse flex items-center gap-4">
                    <div className="w-12 h-16 rounded-md bg-[var(--line)] shrink-0" />
                    <div className="flex flex-col gap-2 flex-1">
                      <div className="w-48 h-4 bg-[var(--line)] rounded-md" />
                      <div className="w-28 h-3 bg-[var(--line)] rounded-md" />
                    </div>
                  </div>
                ))}
              </div>
            ) : uploadsError ? (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 text-red-700 dark:text-red-300 text-xs sm:text-sm flex items-center justify-between">
                <span>{uploadsError}</span>
                <button
                  onClick={fetchProfileData}
                  className="font-semibold underline ml-2 hover:opacity-80 focus-visible:outline-hidden"
                >
                  {t.states?.retry || 'Retry'}
                </button>
              </div>
            ) : filteredUploads.length === 0 ? (
              <div className="p-8 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-center flex flex-col items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-[var(--line)] text-[var(--muted)] flex items-center justify-center">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                </div>
                <p className="text-xs sm:text-sm text-[var(--muted)] max-w-sm mt-1">
                  {activeUploadFilter === 'all'
                    ? (lang === 'bn' ? 'আপনি এখনো কোনো বই আপলোড করেননি।' : 'You have not uploaded any books yet.')
                    : activeUploadFilter === 'approved'
                    ? (lang === 'bn' ? 'কোনো অনুমোদিত বই পাওয়া যায়নি।' : 'No approved volumes found.')
                    : activeUploadFilter === 'pending'
                    ? (lang === 'bn' ? 'বর্তমানে কোনো বই অনুমোদনের অপেক্ষায় নেই।' : 'No volumes awaiting moderation.')
                    : (lang === 'bn' ? 'কোনো প্রত্যাখ্যাত বই নেই।' : 'No rejected volumes.')}
                </p>
                {activeUploadFilter === 'all' && (
                  <a
                    href="#/upload"
                    className="mt-2 text-xs font-semibold text-[var(--brand)] hover:underline"
                  >
                    {lang === 'bn' ? 'প্রথম বইটি আপলোড করুন →' : 'Upload your first volume →'}
                  </a>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {filteredUploads.map((book) => {
                  const bookInitial = book.title?.trim().charAt(0) || 'ব';
                  return (
                    <div
                      key={book.id}
                      className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {/* Book Thumbnail */}
                        {book.cover_url ? (
                          <img
                            src={book.cover_url}
                            alt={book.title}
                            className="w-13 h-18 rounded-lg object-cover border border-[var(--line)] shrink-0 shadow-xs"
                          />
                        ) : (
                          <div className="w-13 h-18 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] font-serif font-bold text-lg flex items-center justify-center shrink-0 border border-[var(--brand)]/20 shadow-xs">
                            {bookInitial}
                          </div>
                        )}

                        <div className="flex flex-col min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-bold text-[var(--ink)] font-serif truncate">
                              {book.title}
                            </h3>
                            {/* Status Indicator */}
                            {book.status === 'approved' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--ok-bg)] text-[var(--ok)]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--ok)]" />
                                {lang === 'bn' ? 'অনুমোদিত' : 'Approved'}
                              </span>
                            )}
                            {book.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--vote-bg)] text-[var(--vote)]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--vote)] animate-pulse" />
                                {lang === 'bn' ? 'অপেক্ষমাণ' : 'Under Review'}
                              </span>
                            )}
                            {book.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--danger-bg)] text-[var(--danger)]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--danger)]" />
                                {lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected'}
                              </span>
                            )}
                          </div>

                          {book.author && (
                            <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                              {book.author}
                            </p>
                          )}

                          {/* Metadata row */}
                          <div className="flex items-center gap-2 text-xs text-[var(--muted)] mt-1.5 flex-wrap">
                            {book.category && (
                              <span className="text-[var(--brand)] font-medium">{book.category}</span>
                            )}
                            {book.pages && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatNumber(book.pages)} {lang === 'bn' ? 'পৃষ্ঠা' : 'pages'}</span>
                              </>
                            )}
                            {book.size_bytes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{(book.size_bytes / (1024 * 1024)).toFixed(1)} MB</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{formatDate(book.created_at)}</span>
                          </div>

                          {/* Rejection Feedback Notice */}
                          {book.status === 'rejected' && (
                            <div className="mt-2.5 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 text-xs text-red-800 dark:text-red-300">
                              <span className="font-semibold">{lang === 'bn' ? 'প্রত্যাখ্যানের কারণ: ' : 'Reason: '}</span>
                              <span>{book.reject_reason || (lang === 'bn' ? 'মানসম্মত নয় বা কপিরাইট সংক্রান্ত সীমাবদ্ধতা রয়েছে।' : 'Quality or copyright restrictions.')}</span>
                            </div>
                          )}

                          {/* Under Review Guidance */}
                          {book.status === 'pending' && (
                            <p className="text-[11px] text-[var(--muted)] mt-1.5">
                              {lang === 'bn'
                                ? 'মডারেটর কর্তৃক বইটি যাচাই করা হচ্ছে। অনুমোদন পেলে লাইব্রেরিতে উন্মুক্ত হবে।'
                                : 'Our editorial team is reviewing the PDF file. Once approved, it will be published to the public catalog.'}
                            </p>
                          )}

                          {/* Engagement Counters for Approved Books */}
                          {book.status === 'approved' && (
                            <div className="flex items-center gap-3 text-xs text-[var(--muted)] mt-2 font-mono">
                              <span className="flex items-center gap-1">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                </svg>
                                {formatNumber(book.view_count || 0)} {lang === 'bn' ? 'দেখা' : 'views'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="flex items-center gap-1">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                </svg>
                                {formatNumber(book.download_count || 0)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right Action Button */}
                      <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--line)]">
                        {book.status === 'approved' && onSelectBook && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onSelectBook(book)}
                          >
                            <svg className="w-4 h-4 mr-1.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                            </svg>
                            {lang === 'bn' ? 'বইটি পড়ুন' : 'Read Book'}
                          </Button>
                        )}
                        {book.status === 'rejected' && (
                          <a
                            href="#/upload"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--surface)] hover:bg-[var(--bg)] border border-[var(--line)] text-[var(--ink)] transition-colors"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                            {lang === 'bn' ? 'পুনরায় আপলোড' : 'Re-upload'}
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* List Rows: Edit profile, Language, Theme, Notifications, Sign Out */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] shadow-xs overflow-hidden divide-y divide-[var(--line)]">
            {/* Row 1: Edit Profile */}
            <button
              onClick={handleOpenEditSheet}
              className="w-full min-h-[48px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg)] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {lang === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
                </span>
              </div>
              <svg className="w-4 h-4 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
              </svg>
            </button>

            {/* Row 2: Language Selector (English / বাংলা) */}
            <div className="min-h-[48px] px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {t.profile?.language || 'Language'}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Select Language"
                className="inline-flex items-center p-1 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs font-medium"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={lang === 'en'}
                  onClick={() => setLang('en')}
                  className={`min-h-[32px] px-3 py-1 rounded-lg transition-all ${
                    lang === 'en'
                      ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={lang === 'bn'}
                  onClick={() => setLang('bn')}
                  className={`min-h-[32px] px-3 py-1 rounded-lg transition-all ${
                    lang === 'bn'
                      ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  বাংলা
                </button>
              </div>
            </div>

            {/* Row 3: Color Theme */}
            <div className="min-h-[48px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[var(--bg)] text-[var(--muted)] flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {t.profile?.themeMode || 'Color Theme'}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Select Theme"
                className="inline-flex items-center p-1 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs font-medium self-end sm:self-auto"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedTheme === 'system'}
                  onClick={() => handleSelectTheme('system')}
                  className={`min-h-[32px] px-3 py-1 rounded-lg transition-all ${
                    selectedTheme === 'system'
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-bold shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t.profile?.systemTheme || 'System'}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedTheme === 'light'}
                  onClick={() => handleSelectTheme('light')}
                  className={`min-h-[32px] px-3 py-1 rounded-lg transition-all ${
                    selectedTheme === 'light'
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-bold shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t.profile?.lightTheme || 'Light'}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedTheme === 'dark'}
                  onClick={() => handleSelectTheme('dark')}
                  className={`min-h-[32px] px-3 py-1 rounded-lg transition-all ${
                    selectedTheme === 'dark'
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-bold shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t.profile?.darkTheme || 'Dark'}
                </button>
              </div>
            </div>

            {/* Row 4: Notifications */}
            <button
              onClick={handleOpenNotifications}
              className="w-full min-h-[48px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg)] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {lang === 'bn' ? 'নোটিফিকেশন' : 'Notifications'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[var(--brand)] text-[var(--brand-ink)]">
                    {formatNumber(unreadCount)}
                  </span>
                )}
                <svg className="w-4 h-4 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                </svg>
              </div>
            </button>

            {/* Row 5: Sign Out */}
            <button
              onClick={signOut}
              className="w-full min-h-[48px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-rose-50/50 dark:hover:bg-rose-950/20 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                  {t.profile?.logout || 'Sign Out'}
                </span>
              </div>
              <svg className="w-4 h-4 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </>
      )}

      {/* Profile Edit Modal */}
      <Modal
        isOpen={isEditSheetOpen}
        onClose={() => !editLoading && setIsEditSheetOpen(false)}
        title={lang === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
        maxWidth="md"
      >
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
          {/* Avatar Upload Preview */}
          <div className="flex items-center gap-4 p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--line)]">
            {avatarPreviewUrl ? (
              <img
                src={avatarPreviewUrl}
                alt="Avatar preview"
                className="w-16 h-16 rounded-xl object-cover border border-[var(--line)] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] text-2xl font-bold font-serif flex items-center justify-center shrink-0">
                {initialLetter}
              </div>
            )}

            <div className="flex flex-col gap-1.5 flex-1 min-w-0">
              <span className="text-xs font-semibold text-[var(--ink)]">
                {lang === 'bn' ? 'প্রোফাইল ছবি (সর্বোচ্চ ২ MB)' : 'Profile Photo (max 2 MB)'}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleAvatarFileChange}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  icon={
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  }
                >
                  {lang === 'bn' ? 'ছবি পরিবর্তন' : 'Change Photo'}
                </Button>
                {avatarFile && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium truncate">
                    {lang === 'bn' ? 'ছবি নির্বাচিত' : 'Selected'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Display Name Input */}
          <Input
            label={lang === 'bn' ? 'প্রদর্শন নাম' : 'Display Name'}
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            placeholder={lang === 'bn' ? 'আপনার নাম' : 'e.g. Mahbub Rahman'}
            maxLength={60}
            required
          />

          {/* Username Input */}
          <Input
            label={lang === 'bn' ? 'ইউজারনেম (@username)' : 'Username (@username)'}
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            placeholder={lang === 'bn' ? 'উদাহরণ: reader_01' : 'e.g. reader_01'}
            hint={lang === 'bn' ? '৩ থেকে ৩০ অক্ষর (a-z, 0-9, _)' : '3-30 lowercase characters, numbers & underscores'}
            maxLength={30}
            required
          />

          {/* Bio Textarea */}
          <Textarea
            label={lang === 'bn' ? 'পরিচিতি / বায়ো (ঐচ্ছিক)' : 'Bio (Optional)'}
            value={editBio}
            onChange={(e) => setEditBio(e.target.value)}
            placeholder={lang === 'bn' ? 'নিজের সম্পর্কে সংক্ষেপে কিছু লিখুন...' : 'A brief note about your literary tastes...'}
            rows={3}
            maxLength={500}
            hint={`${editBio.length}/500`}
          />

          {/* Error Message */}
          {editError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-medium border border-red-200 dark:border-red-900/40"
            >
              {editError}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editLoading}
              onClick={() => setIsEditSheetOpen(false)}
            >
              {t.states?.cancel || 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={editLoading}
            >
              {t.states?.save || 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Notifications Modal */}
      <Modal
        isOpen={isNotifModalOpen}
        onClose={() => setIsNotifModalOpen(false)}
        title={lang === 'bn' ? 'বিজ্ঞপ্তি ও নোটিফিকেশন' : 'Notifications'}
        maxWidth="md"
      >
        <div className="flex flex-col gap-3">
          {notifications.some((n) => !n.is_read) && (
            <div className="flex justify-end pb-1 border-b border-[var(--line)]">
              <button
                type="button"
                onClick={handleMarkAllNotificationsRead}
                className="text-xs font-semibold text-[var(--brand)] hover:underline focus-visible:outline-hidden"
              >
                {lang === 'bn' ? 'সব পঠিত চিহ্নিত করুন' : 'Mark all as read'}
              </button>
            </div>
          )}

          {notifsLoading ? (
            <div className="flex flex-col gap-2.5 py-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-[var(--bg)] animate-pulse" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-full bg-[var(--bg)] text-[var(--muted)] flex items-center justify-center">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
              </div>
              <p className="text-sm font-medium text-[var(--muted)]">
                {lang === 'bn' ? 'আপনার কোনো নতুন নোটিফিকেশন নেই।' : 'No new notifications.'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[60vh] overflow-y-auto pr-1">
              {notifications.map((notif) => (
                <div
                  key={notif.id}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    notif.is_read
                      ? 'bg-[var(--surface)] border-[var(--line)]'
                      : 'bg-[var(--brand)]/5 border-[var(--brand)]/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-[var(--ink)] font-serif">
                      {notif.title}
                    </h4>
                    <span className="text-[10px] text-[var(--muted)] shrink-0">
                      {formatDate(notif.created_at)}
                    </span>
                  </div>
                  {notif.body && (
                    <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed whitespace-pre-line">
                      {notif.body}
                    </p>
                  )}
                  {notif.link && (
                    <a
                      href={`#${notif.link}`}
                      onClick={() => setIsNotifModalOpen(false)}
                      className="inline-block mt-1.5 text-xs font-semibold text-[var(--brand)] hover:underline"
                    >
                      {lang === 'bn' ? 'বিস্তারিত দেখুন' : 'View details'} &rarr;
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
