/**
 * Profile Screen for e-bookBd
 * Mobile-first (390px) profile management, genuine Supabase stats,
 * avatar upload to storage, theme toggle (system/light/dark), and staff admin gateway.
 * Zero telemetry, zero mock data, zero internal debug strings.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../api/supabase';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { formatNumber, formatDate } from '../../i18n/bn';

interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export const ProfileScreen: React.FC = () => {
  const {
    user,
    role,
    isAdminOrMod,
    signOut,
    openAuthModal,
    updatePreferences,
    refreshProfile,
  } = useAuth();

  const { bengaliDigits } = useTheme();

  // User Stats State
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [uploadCount, setUploadCount] = useState<number | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [requestCount, setRequestCount] = useState<number | null>(null);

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
    } catch (err: any) {
      console.error('Error fetching profile data:', err);
      setStatsError('পরিসংখ্যান লোড করতে সমস্যা হয়েছে।');
    } finally {
      setStatsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchProfileData();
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
      // System mode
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

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setEditError('শুধুমাত্র JPG, PNG বা WEBP ফরম্যাটের ছবি গ্রহণযোগ্য।');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setEditError('ছবির আকার সর্বোচ্চ ২ মেগাবাইট হতে পারবে।');
      return;
    }

    setEditError(null);
    setAvatarFile(file);
    const localUrl = URL.createObjectURL(file);
    setAvatarPreviewUrl(localUrl);
  };

  // Save profile edits
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const trimmedName = editDisplayName.trim();
    const cleanUsername = editUsername.trim().toLowerCase();
    const trimmedBio = editBio.trim();

    if (!trimmedName) {
      setEditError('অনুগ্রহ করে আপনার নাম লিখুন।');
      return;
    }
    if (trimmedName.length > 60) {
      setEditError('প্রদর্শন নাম সর্বোচ্চ ৬০ অক্ষরের হতে পারবে।');
      return;
    }

    const usernameRegex = /^[a-z0-9_]{3,30}$/;
    if (!usernameRegex.test(cleanUsername)) {
      setEditError('ইউজারনেম ৩ থেকে ৩০ অক্ষরের হতে হবে (শুধুমাত্র ছোট ইংরেজি অক্ষর, সংখ্যা ও _)।');
      return;
    }

    if (trimmedBio.length > 500) {
      setEditError('বায়ো সর্বোচ্চ ৫০০ অক্ষরের হতে পারবে।');
      return;
    }

    setEditLoading(true);
    setEditError(null);

    try {
      let finalAvatarUrl = user.avatar_url;

      // Upload avatar to bucket avatars/<uid>/ if a new file was chosen
      if (avatarFile) {
        const fileExt = avatarFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const fileName = `avatar_${Date.now()}.${fileExt}`;
        const filePath = `${user.id}/${fileName}`;

        const { error: uploadErr } = await supabase.storage
          .from('avatars')
          .upload(filePath, avatarFile, {
            upsert: true,
            contentType: avatarFile.type,
          });

        if (uploadErr) {
          console.error('Avatar upload failed:', uploadErr);
          throw new Error('ছবি আপলোড করা যায়নি: ' + uploadErr.message);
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
        // Map database errors to friendly Bengali messages
        if (
          updateErr.code === '23505' ||
          updateErr.message.includes('profiles_username_uq') ||
          updateErr.message.includes('unique')
        ) {
          throw new Error('এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হয়েছে, অন্য একটি বেছে নিন।');
        }
        if (updateErr.message.includes('profiles_username_check')) {
          throw new Error('ইউজারনেম ৩ থেকে ৩০ অক্ষরের হতে হবে (শুধুমাত্র ছোট ইংরেজি অক্ষর, সংখ্যা ও _)।');
        }
        if (updateErr.message.includes('profiles_display_name_check')) {
          throw new Error('প্রদর্শন নাম সর্বোচ্চ ৬০ অক্ষরের হতে পারবে।');
        }
        if (updateErr.message.includes('profiles_bio_check')) {
          throw new Error('বায়ো সর্বোচ্চ ৫০০ অক্ষরের হতে পারবে।');
        }
        if (updateErr.code === '42501') {
          throw new Error('এই তথ্য পরিবর্তনের অনুমতি নেই।');
        }
        throw new Error(updateErr.message || 'প্রোফাইল সংরক্ষণ ব্যর্থ হয়েছে।');
      }

      await refreshProfile();
      setIsEditSheetOpen(false);
      setEditSuccessMsg('প্রোফাইল সফলভাবে আপডেট করা হয়েছে।');
      setTimeout(() => setEditSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error('Error saving profile:', err);
      setEditError(err.message || 'সংরক্ষণ ব্যর্থ হয়েছে, পুনরায় চেষ্টা করুন।');
    } finally {
      setEditLoading(false);
    }
  };

  const initialLetter =
    user?.display_name?.trim()?.charAt(0) ||
    user?.username?.trim()?.charAt(0) ||
    'প';

  return (
    <div className="w-full max-w-[480px] sm:max-w-xl mx-auto px-4 py-5 pb-24 sm:pb-12 flex flex-col gap-5">
      {/* Success Notification Alert */}
      {editSuccessMsg && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-[var(--ok-bg,#DCFCE7)] text-[var(--ok,#166534)] text-sm font-medium border border-emerald-300 dark:border-emerald-800/60 shadow-xs animate-in fade-in"
        >
          {editSuccessMsg}
        </div>
      )}

      {/* Guest / Not Logged In State */}
      {!user ? (
        <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center text-center gap-4">
          <div className="w-20 h-20 rounded-full bg-[var(--brand-bg,#FFF1E0)] dark:bg-[var(--brand-950,#06201F)] text-[var(--brand,#0B6E6E)] dark:text-[var(--brand,#3FB6B0)] flex items-center justify-center">
            <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
              e-bookBd অ্যাকাউন্টে স্বাগতম
            </h1>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mt-1 leading-relaxed">
              বই বুকমার্ক করা, চাহিদা জানানো এবং নিজস্ব আপলোড ট্র্যাক করতে লগইন করুন।
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2 w-full">
            <Button
              variant="primary"
              size="md"
              className="flex-1 min-w-[140px]"
              onClick={() => openAuthModal('signin')}
            >
              লগইন করুন
            </Button>
            <Button
              variant="secondary"
              size="md"
              className="flex-1 min-w-[140px]"
              onClick={() => openAuthModal('signup')}
            >
              নতুন নিবন্ধন
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* 1. Header: 80px avatar (initial fallback), display_name, @username, role badge */}
          <section
            aria-label="ব্যবহারকারীর তথ্য"
            className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex items-center gap-4"
          >
            {/* 80px Avatar */}
            <div className="relative shrink-0">
              {user.avatar_url && !imgLoadFailed ? (
                <img
                  src={user.avatar_url}
                  alt={user.display_name || user.username}
                  onError={() => setImgLoadFailed(true)}
                  className="w-20 h-20 rounded-full object-cover border-2 border-neutral-200 dark:border-neutral-700 shadow-xs"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-20 h-20 rounded-full bg-[var(--brand,#0B6E6E)] text-[var(--brand-ink,#FFFFFF)] font-bold text-3xl flex items-center justify-center shrink-0 shadow-xs select-none border-2 border-white/20 dark:border-neutral-800"
                >
                  {initialLetter}
                </div>
              )}
            </div>

            {/* User identity & Role Badge */}
            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {user.display_name}
                </h1>
                {/* Role badge only when role is admin or moderator */}
                {role === 'admin' && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--brand,#0B6E6E)]/10 text-[var(--brand,#0B6E6E)] dark:text-[var(--brand,#3FB6B0)] border border-[var(--brand,#0B6E6E)]/25 shrink-0">
                    প্রশাসক
                  </span>
                )}
                {role === 'moderator' && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800 shrink-0">
                    মডারেটর
                  </span>
                )}
              </div>

              <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 font-mono mt-0.5 truncate">
                @{user.username}
              </p>

              {user.bio && (
                <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-2 line-clamp-2 leading-relaxed">
                  {user.bio}
                </p>
              )}
            </div>
          </section>

          {/* 4. Staff Only: অ্যাডমিন প্যানেল Card linking to #/admin */}
          {isAdminOrMod && (
            <a
              href="#/admin"
              className="group p-4 rounded-2xl bg-neutral-900 text-neutral-100 dark:bg-neutral-850 dark:border dark:border-neutral-700/80 shadow-xs flex items-center justify-between gap-3 min-h-[56px] transition-transform active:scale-[0.99] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--brand,#0B6E6E)]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-bold text-white group-hover:text-amber-300 transition-colors">
                    অ্যাডমিন প্যানেল
                  </span>
                  <span className="text-xs text-neutral-400 truncate">
                    বই অনুমোদন, ক্যাটাগরি ও সিস্টেম নিয়ন্ত্রণ
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {formatNumber(pendingBooksCount, bengaliDigits)} অপেক্ষমাণ
                </span>
                <svg className="w-4 h-4 text-neutral-400 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                </svg>
              </div>
            </a>
          )}

          {/* 2. Three Stat Cards: আমার আপলোড, বুকমার্ক, আমার চাহিদা (Show skeletons while loading) */}
          <section aria-label="ব্যবহারকারীর পরিসংখ্যান" className="flex flex-col gap-2">
            {statsLoading ? (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center justify-center gap-1.5 h-20 animate-pulse"
                  >
                    <div className="w-8 h-5 bg-neutral-200 dark:bg-neutral-800 rounded-md" />
                    <div className="w-14 h-3 bg-neutral-200 dark:bg-neutral-800 rounded-md" />
                  </div>
                ))}
              </div>
            ) : statsError ? (
              <div className="p-3.5 rounded-xl bg-[var(--danger-bg,#FEE4E2)] text-[var(--danger,#B42318)] text-xs flex items-center justify-between border border-red-200 dark:border-red-900/50">
                <span>{statsError}</span>
                <button
                  onClick={fetchProfileData}
                  className="font-semibold underline ml-2 hover:opacity-80 focus-visible:outline-hidden"
                >
                  পুনরায় চেষ্টা
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {/* 1. আমার আপলোড */}
                <a
                  href="#/library"
                  className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center justify-center text-center hover:border-[var(--brand,#0B6E6E)]/50 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--brand,#0B6E6E)]"
                >
                  <span className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                    {formatNumber(uploadCount ?? 0, bengaliDigits)}
                  </span>
                  <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400 mt-0.5">
                    আমার আপলোড
                  </span>
                </a>

                {/* 2. বুকমার্ক */}
                <a
                  href="#/library"
                  className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center justify-center text-center hover:border-[var(--brand,#0B6E6E)]/50 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--brand,#0B6E6E)]"
                >
                  <span className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                    {formatNumber(bookmarkCount ?? 0, bengaliDigits)}
                  </span>
                  <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400 mt-0.5">
                    বুকমার্ক
                  </span>
                </a>

                {/* 3. আমার চাহিদা */}
                <a
                  href="#/demand"
                  className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center justify-center text-center hover:border-[var(--brand,#0B6E6E)]/50 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--brand,#0B6E6E)]"
                >
                  <span className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                    {formatNumber(requestCount ?? 0, bengaliDigits)}
                  </span>
                  <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400 mt-0.5">
                    আমার চাহিদা
                  </span>
                </a>
              </div>
            )}
          </section>

          {/* 3. List Rows (min 44px height): প্রোফাইল সম্পাদনা, থিম, নোটিফিকেশন, লগআউট */}
          <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs overflow-hidden divide-y divide-neutral-100 dark:divide-neutral-800">
            {/* Row 1: প্রোফাইল সম্পাদনা */}
            <button
              onClick={handleOpenEditSheet}
              className="w-full min-h-[48px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-850/60 transition-colors focus-visible:outline-hidden focus-visible:bg-neutral-100 dark:focus-visible:bg-neutral-800"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[var(--brand,#0B6E6E)]/10 text-[var(--brand,#0B6E6E)] dark:text-[var(--brand,#3FB6B0)] flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  প্রোফাইল সম্পাদনা
                </span>
              </div>
              <svg className="w-4 h-4 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
              </svg>
            </button>

            {/* Row 2: থিম (Segmented Control: স্বয়ংক্রিয় / হালকা / গাঢ়) */}
            <div className="min-h-[48px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  থিম
                </span>
              </div>

              {/* Segmented control: স্বয়ংক্রিয় / হালকা / গাঢ় */}
              <div
                role="radiogroup"
                aria-label="থিম নির্বাচন করুন"
                className="inline-flex items-center p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-medium self-end sm:self-auto"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedTheme === 'system'}
                  onClick={() => handleSelectTheme('system')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all focus-visible:outline-hidden ${
                    selectedTheme === 'system'
                      ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-neutral-100 font-bold shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  স্বয়ংক্রিয়
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedTheme === 'light'}
                  onClick={() => handleSelectTheme('light')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all focus-visible:outline-hidden ${
                    selectedTheme === 'light'
                      ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-neutral-100 font-bold shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  হালকা
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedTheme === 'dark'}
                  onClick={() => handleSelectTheme('dark')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all focus-visible:outline-hidden ${
                    selectedTheme === 'dark'
                      ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-neutral-100 font-bold shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  গাঢ়
                </button>
              </div>
            </div>

            {/* Row 3: নোটিফিকেশন */}
            <button
              onClick={handleOpenNotifications}
              className="w-full min-h-[48px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-850/60 transition-colors focus-visible:outline-hidden focus-visible:bg-neutral-100 dark:focus-visible:bg-neutral-800"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  নোটিফিকেশন
                </span>
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[var(--brand,#0B6E6E)] text-white">
                    {formatNumber(unreadCount, bengaliDigits)}
                  </span>
                )}
                <svg className="w-4 h-4 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                </svg>
              </div>
            </button>

            {/* Row 4: লগআউট */}
            <button
              onClick={signOut}
              className="w-full min-h-[48px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-rose-50/50 dark:hover:bg-rose-950/20 transition-colors focus-visible:outline-hidden focus-visible:bg-rose-100/40"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-[var(--danger,#B42318)] flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-[var(--danger,#B42318)]">
                  লগআউট
                </span>
              </div>
              <svg className="w-4 h-4 text-neutral-300 dark:text-neutral-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </>
      )}

      {/* Profile Edit Sheet / Modal */}
      <Modal
        isOpen={isEditSheetOpen}
        onClose={() => !editLoading && setIsEditSheetOpen(false)}
        title="প্রোফাইল সম্পাদনা"
        maxWidth="md"
      >
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
          {/* Avatar Upload Preview */}
          <div className="flex items-center gap-4 p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700/60">
            {avatarPreviewUrl ? (
              <img
                src={avatarPreviewUrl}
                alt="অ্যাভাটার প্রিভিউ"
                className="w-16 h-16 rounded-full object-cover border border-neutral-300 dark:border-neutral-600 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[var(--brand,#0B6E6E)] text-white text-2xl font-bold flex items-center justify-center shrink-0">
                {initialLetter}
              </div>
            )}

            <div className="flex flex-col gap-1.5 flex-1 min-w-0">
              <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                প্রোফাইল ছবি (সর্বোচ্চ ২ MB)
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
                  ছবি পরিবর্তন
                </Button>
                {avatarFile && (
                  <span className="text-xs text-[var(--ok,#166534)] font-medium truncate">
                    ছবি নির্বাচিত হয়েছে
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Display Name Input */}
          <Input
            label="প্রদর্শন নাম"
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            placeholder="আপনার নাম"
            maxLength={60}
            required
          />

          {/* Username Input */}
          <Input
            label="ইউজারনেম (@username)"
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            placeholder="উদাহরণ: reader_1"
            hint="৩ থেকে ৩০ অক্ষর, শুধুমাত্র ছোট ইংরেজি অক্ষর, সংখ্যা ও _"
            maxLength={30}
            required
          />

          {/* Bio Textarea */}
          <Textarea
            label="পরিচিতি / বায়ো (ঐচ্ছিক)"
            value={editBio}
            onChange={(e) => setEditBio(e.target.value)}
            placeholder="নিজের সম্পর্কে সংক্ষেপে কিছু লিখুন..."
            rows={3}
            maxLength={500}
            hint={`${editBio.length}/৫০০`}
          />

          {/* Error Message */}
          {editError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-[var(--danger-bg,#FEE4E2)] text-[var(--danger,#B42318)] text-xs font-medium border border-red-200 dark:border-red-900/40"
            >
              {editError}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-neutral-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editLoading}
              onClick={() => setIsEditSheetOpen(false)}
            >
              বাতিল
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={editLoading}
            >
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Notifications Modal */}
      <Modal
        isOpen={isNotifModalOpen}
        onClose={() => setIsNotifModalOpen(false)}
        title="বিজ্ঞপ্তি ও নোটিফিকেশন"
        maxWidth="md"
      >
        <div className="flex flex-col gap-3">
          {notifications.some((n) => !n.is_read) && (
            <div className="flex justify-end pb-1 border-b border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={handleMarkAllNotificationsRead}
                className="text-xs font-semibold text-[var(--brand,#0B6E6E)] dark:text-[var(--brand,#3FB6B0)] hover:underline focus-visible:outline-hidden"
              >
                সব পঠিত চিহ্নিত করুন
              </button>
            </div>
          )}

          {notifsLoading ? (
            <div className="flex flex-col gap-2.5 py-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-neutral-100 dark:bg-neutral-800 animate-pulse" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-400 flex items-center justify-center">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
              </div>
              <p className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
                আপনার কোনো নতুন নোটিফিকেশন নেই।
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[60vh] overflow-y-auto pr-1">
              {notifications.map((notif) => (
                <div
                  key={notif.id}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    notif.is_read
                      ? 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                      : 'bg-[var(--brand,#0B6E6E)]/5 dark:bg-[var(--brand,#0B6E6E)]/15 border-[var(--brand,#0B6E6E)]/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-neutral-100">
                      {notif.title}
                    </h4>
                    <span className="text-[10px] text-neutral-400 shrink-0">
                      {formatDate(notif.created_at, bengaliDigits)}
                    </span>
                  </div>
                  {notif.body && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1 leading-relaxed whitespace-pre-line">
                      {notif.body}
                    </p>
                  )}
                  {notif.link && (
                    <a
                      href={`#${notif.link}`}
                      onClick={() => setIsNotifModalOpen(false)}
                      className="inline-block mt-1.5 text-xs font-semibold text-[var(--brand,#0B6E6E)] dark:text-[var(--brand,#3FB6B0)] hover:underline"
                    >
                      বিস্তারিত দেখুন &rarr;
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
