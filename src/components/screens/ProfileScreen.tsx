/**
 * e-bookBd - Sophisticated & Visually Premium Profile Screen
 * Features:
 *  - Modern profile header featuring a rich gradient background
 *  - Circular avatar with layered border overlapping the gradient canvas
 *  - Organized card-based sections for reader statistics and account settings
 *  - Featured "My Uploaded Books" section with moderation states and direct actions
 *  - Full bilingual support (Bengali & English) with zero bloat
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Camera, Image as ImageIcon, Trash2, HardDrive, Infinity as InfinityIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useTheme } from '../../context/ThemeContext';
import {
  supabase,
  getUserUploadedBooks,
  getUserStatsSummary,
  getUserNotifications,
  markAllNotificationsRead,
} from '../../api/supabase';
import { getMyQuota } from '../../api/worker';
import {
  getPdfCacheSummary,
  clearAllPdfCache,
  type CachedBookMeta,
} from '../../utils/pdfCache';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Pagination } from '../ui/Pagination';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { BookCoverVisual } from '../ui/BookCard';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import type { ImageEditorResult } from '../../utils/image';
import type { Book, UserQuota } from '../../types';
import { useToast } from '../../utils/useToast';

const UPLOADS_PAGE_SIZE = 10;
const NOTIFS_PAGE_SIZE = 15;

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
    token,
    role,
    isAdminOrMod,
    signOut,
    openAuthModal,
    updatePreferences,
    refreshProfile,
  } = useAuth();

  const { t, lang, setLang, formatNumber, formatDate, formatFileSize } = useI18n();
  const { palette, setPalette } = useTheme();

  // Statistics State
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [uploadCount, setUploadCount] = useState<number | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [requestCount, setRequestCount] = useState<number | null>(null);
  const [pendingBooksCount, setPendingBooksCount] = useState<number>(0);
  const [readingCount, setReadingCount] = useState<number>(0);

  // Live Daily Quota (GET /me/quota) & IndexedDB Device Cache
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [cacheSummary, setCacheSummary] = useState<{ books: CachedBookMeta[]; totalBytes: number }>({
    books: [],
    totalBytes: 0,
  });
  const [clearingCache, setClearingCache] = useState(false);

  // Uploaded Books
  const [uploadedBooks, setUploadedBooks] = useState<Book[]>([]);
  const [activeUploadFilter, setActiveUploadFilter] = useState<'all' | 'approved' | 'pending' | 'rejected'>('all');
  const [uploadsPage, setUploadsPage] = useState(1);
  const [uploadsHasMore, setUploadsHasMore] = useState(false);
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const uploadsSectionRef = useRef<HTMLDivElement>(null);

  // Notifications Modal
  const [isNotifModalOpen, setIsNotifModalOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifsLoading, setNotifsLoading] = useState(false);
  const [notifsHasMore, setNotifsHasMore] = useState(false);
  const [notifsLoadingMore, setNotifsLoadingMore] = useState(false);

  // Edit Profile Modal & Media
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarSource, setAvatarSource] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerSource, setBannerSource] = useState<File | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [feedbackToast, showFeedbackToast] = useToast(3000);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);

  // Image fallback
  const [imgLoadFailed, setImgLoadFailed] = useState(false);

  // Theme
  const selectedTheme = user?.preferences?.theme || 'system';

  // Active banner
  const activeBanner = bannerPreviewUrl || user?.banner_url || user?.preferences?.banner_url || null;

  const uid = user?.id;
  const userRole = user?.role;
  const langRef = useRef(lang);
  langRef.current = lang;

  // Fetch cached user statistics summary
  const fetchStatsSummary = useCallback(async () => {
    if (!uid) {
      setStatsLoading(false);
      return;
    }

    setStatsLoading(true);
    setStatsError(null);

    try {
      const isStaff = userRole === 'admin' || userRole === 'moderator';
      const summary = await getUserStatsSummary(uid, isStaff);
      setUploadCount(summary.uploadCount);
      setBookmarkCount(summary.bookmarkCount);
      setRequestCount(summary.requestCount);
      setUnreadCount(summary.unreadNotifCount);
      setReadingCount(summary.readingCount);
      if (isStaff) {
        setPendingBooksCount(summary.pendingBooksCount);
      }
    } catch (err: any) {
      console.error('Error fetching profile data:', err);
      setStatsError(langRef.current === 'bn' ? 'পরিসংখ্যান লোড করতে সমস্যা হয়েছে।' : 'Could not load stats.');
    } finally {
      setStatsLoading(false);
    }
  }, [uid, userRole]);

  // Fetch paginated uploaded books (filtered on server via activeUploadFilter)
  const fetchUploadedBooks = useCallback(async () => {
    if (!uid) {
      setUploadedBooks([]);
      setUploadsHasMore(false);
      setUploadsLoading(false);
      return;
    }

    setUploadsLoading(true);
    try {
      const offset = (uploadsPage - 1) * UPLOADS_PAGE_SIZE;
      const rows = await getUserUploadedBooks(uid, {
        limit: UPLOADS_PAGE_SIZE + 1,
        offset,
        status: activeUploadFilter === 'all' ? undefined : activeUploadFilter,
      });
      setUploadedBooks(rows.slice(0, UPLOADS_PAGE_SIZE));
      setUploadsHasMore(rows.length > UPLOADS_PAGE_SIZE);
    } catch (e: any) {
      console.warn('Could not load user uploads:', e);
    } finally {
      setUploadsLoading(false);
    }
  }, [uid, activeUploadFilter, uploadsPage]);

  useEffect(() => {
    fetchStatsSummary();
  }, [fetchStatsSummary]);

  useEffect(() => {
    fetchUploadedBooks();
  }, [fetchUploadedBooks]);

  // Fetch live daily quota & local device PDF cache summary
  useEffect(() => {
    let active = true;
    if (token) {
      getMyQuota(token)
        .then((q) => active && setQuota(q))
        .catch(() => active && setQuota(null));
    } else {
      setQuota(null);
    }
    getPdfCacheSummary()
      .then((summary) => active && setCacheSummary(summary))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

  const handleClearDeviceCache = async () => {
    setClearingCache(true);
    try {
      await clearAllPdfCache();
      setCacheSummary({ books: [], totalBytes: 0 });
      showFeedbackToast(
        lang === 'bn' ? 'ডিভাইস পিডিএফ ক্যাশ পরিষ্কার করা হয়েছে।' : 'Device PDF cache cleared.'
      );
    } finally {
      setClearingCache(false);
    }
  };

  useEffect(() => {
    const handleBooksChanged = () => {
      fetchStatsSummary();
      fetchUploadedBooks();
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    return () => window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
  }, [fetchStatsSummary, fetchUploadedBooks]);

  // Sync edit form with user details
  useEffect(() => {
    if (user) {
      setEditDisplayName(user.display_name || '');
      setEditUsername(user.username || '');
      setEditBio(user.bio || '');
      setAvatarPreviewUrl(user.avatar_url || null);
      setBannerPreviewUrl(user.banner_url || user.preferences?.banner_url || null);
      setImgLoadFailed(false);
    }
  }, [user]);

  // Load paginated notifications
  const loadNotifications = async (offset = 0, append = false) => {
    if (!user) return;
    if (append) setNotifsLoadingMore(true);
    else setNotifsLoading(true);
    try {
      const rows = await getUserNotifications(user.id, {
        limit: NOTIFS_PAGE_SIZE + 1,
        offset,
      });
      const pageItems = rows.slice(0, NOTIFS_PAGE_SIZE) as NotificationItem[];
      setNotifsHasMore(rows.length > NOTIFS_PAGE_SIZE);
      setNotifications((prev) => (append ? [...prev, ...pageItems] : pageItems));
    } catch (err) {
      console.error('Error loading notifications:', err);
    } finally {
      setNotifsLoading(false);
      setNotifsLoadingMore(false);
    }
  };

  const handleOpenNotifications = () => {
    setIsNotifModalOpen(true);
    loadNotifications(0, false);
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!user || notifications.length === 0) return;
    try {
      await markAllNotificationsRead(user.id);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error('Error marking notifications as read:', err);
    }
  };

  // Theme switcher
  const handleSelectTheme = async (mode: 'system' | 'light' | 'dark') => {
    if (mode === 'dark') document.documentElement.classList.add('dark');
    else if (mode === 'light') document.documentElement.classList.remove('dark');
    else {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
    await updatePreferences({ theme: mode });
  };

  // Avatar file selection
  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking same file
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setEditError(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setEditError(lang === 'bn' ? 'শুধুমাত্র JPG, PNG বা WebP ছবি গ্রহণযোগ্য।' : 'Only JPG, PNG or WebP images are allowed.');
      return;
    }
    setEditError(null);
    setAvatarSource(file); // opens ImageEditorModal
  };

  // Banner file selection
  const handleBannerFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setEditError(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setEditError(lang === 'bn' ? 'শুধুমাত্র JPG, PNG বা WebP ছবি গ্রহণযোগ্য।' : 'Only JPG, PNG or WebP images are allowed.');
      return;
    }
    setEditError(null);
    setBannerSource(file); // opens ImageEditorModal in banner mode
  };

  const handleApplyBanner = async (r: ImageEditorResult) => {
    if (bannerPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(bannerPreviewUrl);
    setBannerFile(r.file);
    setBannerPreviewUrl(r.previewUrl);
    setBannerSource(null);

    // If outside edit modal, auto-save to storage & user profile directly
    if (!isEditModalOpen && user) {
      try {
        const fileExt = r.file.name.split('.').pop() || 'webp';
        const fileName = `banner_${Date.now()}.${fileExt}`;
        const filePath = `${user.id}/${fileName}`;

        const { error: uploadErr } = await supabase.storage
          .from('avatars')
          .upload(filePath, r.file, { upsert: true, cacheControl: '31536000', contentType: r.file.type });

        if (uploadErr) throw uploadErr;

        const { data: urlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(filePath);

        const finalBannerUrl = urlData.publicUrl;
        const newPrefs = { ...(user.preferences || {}), banner_url: finalBannerUrl };

        await updatePreferences(newPrefs);

        try {
          await supabase
            .from('profiles')
            .update({ banner_url: finalBannerUrl, preferences: newPrefs })
            .eq('id', user.id);
        } catch {
          // Fallback if banner_url is stored in preferences jsonb
        }

        await refreshProfile();
        showFeedbackToast(lang === 'bn' ? 'ব্যানার সফলভাবে আপডেট করা হয়েছে।' : 'Banner updated successfully.');
      } catch (err: any) {
        console.warn('Banner auto-save error:', err);
        showFeedbackToast(lang === 'bn' ? 'ব্যানার সংরক্ষণ ব্যর্থ হয়েছে।' : 'Could not save banner.');
      }
    }
  };

  const handleRemoveBanner = async () => {
    if (bannerPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(bannerPreviewUrl);
    setBannerFile(null);
    setBannerPreviewUrl(null);

    if (!isEditModalOpen && user) {
      try {
        const newPrefs = { ...(user.preferences || {}), banner_url: null };
        await updatePreferences(newPrefs);
        try {
          await supabase
            .from('profiles')
            .update({ banner_url: null, preferences: newPrefs })
            .eq('id', user.id);
        } catch {}
        await refreshProfile();
        showFeedbackToast(lang === 'bn' ? 'ডিফল্ট ব্যানার সক্রিয় করা হয়েছে।' : 'Default banner restored.');
      } catch (err) {
        console.warn('Remove banner error:', err);
      }
    }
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

    if (trimmedName.length < 2 || trimmedName.length > 50) {
      setEditError(lang === 'bn' ? 'প্রদর্শন নাম ২ থেকে ৫০ অক্ষরের মধ্যে হতে হবে।' : 'Full Name must be between 2 and 50 characters.');
      return;
    }

    if (trimmedBio.length > 300) {
      setEditError(lang === 'bn' ? 'বায়ো সর্বোচ্চ ৩০০ অক্ষরের হতে পারবে।' : 'Bio cannot exceed 300 characters.');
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
        const fileExt = avatarFile.name.split('.').pop() || 'webp';
        const fileName = `avatar_${Date.now()}.${fileExt}`;
        const filePath = `${user.id}/${fileName}`;

        const { error: uploadErr } = await supabase.storage
          .from('avatars')
          .upload(filePath, avatarFile, { upsert: true, cacheControl: '31536000', contentType: avatarFile.type });

        if (uploadErr) {
          throw new Error(lang === 'bn' ? `ছবি আপলোড ব্যর্থ: ${uploadErr.message}` : `Photo upload failed: ${uploadErr.message}`);
        }

        const { data: urlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(filePath);

        finalAvatarUrl = urlData.publicUrl;
      }

      let finalBannerUrl = user.banner_url || user.preferences?.banner_url || null;

      if (bannerFile) {
        const fileExt = bannerFile.name.split('.').pop() || 'webp';
        const fileName = `banner_${Date.now()}.${fileExt}`;
        const filePath = `${user.id}/${fileName}`;

        const { error: bannerUploadErr } = await supabase.storage
          .from('avatars')
          .upload(filePath, bannerFile, { upsert: true, cacheControl: '31536000', contentType: bannerFile.type });

        if (bannerUploadErr) {
          console.warn('Banner upload failed:', bannerUploadErr);
        } else {
          const { data: bannerUrlData } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);
          finalBannerUrl = bannerUrlData.publicUrl;
        }
      } else if (bannerPreviewUrl === null) {
        finalBannerUrl = null;
      }

      const updatedPrefs = {
        ...(user.preferences || {}),
        banner_url: finalBannerUrl,
      };

      try {
        const { error: updateErr } = await supabase
          .from('profiles')
          .update({
            display_name: trimmedName,
            username: cleanUsername,
            bio: trimmedBio || null,
            avatar_url: finalAvatarUrl,
            banner_url: finalBannerUrl,
            preferences: updatedPrefs,
          })
          .eq('id', user.id);

        if (updateErr) {
          if (updateErr.code === '23505' || updateErr.message.includes('unique')) {
            throw new Error(lang === 'bn' ? 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হয়েছে, অন্য একটি বেছে নিন।' : 'This username is already taken. Please choose another.');
          }
          throw updateErr;
        }
      } catch (err: any) {
        // Fallback if banner_url column does not exist on profiles table
        if (err.message?.includes('column') || err.message?.includes('banner_url')) {
          const { error: fallbackErr } = await supabase
            .from('profiles')
            .update({
              display_name: trimmedName,
              username: cleanUsername,
              bio: trimmedBio || null,
              avatar_url: finalAvatarUrl,
              preferences: updatedPrefs,
            })
            .eq('id', user.id);
          if (fallbackErr) throw fallbackErr;
        } else {
          throw err;
        }
      }

      await refreshProfile();
      setIsEditModalOpen(false);
      showFeedbackToast(lang === 'bn' ? 'প্রোফাইল সফলভাবে আপডেট করা হয়েছে।' : 'Profile updated successfully.');
    } catch (err: any) {
      setEditError(err.message || (lang === 'bn' ? 'সংরক্ষণ ব্যর্থ হয়েছে।' : 'Save failed.'));
    } finally {
      setEditLoading(false);
    }
  };

  const initialLetter =
    user?.display_name?.trim()?.charAt(0) ||
    user?.username?.trim()?.charAt(0) ||
    'ব';

  const handleFilterChange = (nextFilter: 'all' | 'approved' | 'pending' | 'rejected') => {
    setActiveUploadFilter(nextFilter);
    setUploadsPage(1);
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 pb-28 sm:pb-20 flex flex-col gap-8">
      {/* Feedback Toast Notification */}
      {feedbackToast && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 folio-blend text-[var(--ink)] border border-[var(--line)]/80 px-5 py-2.5 rounded-full shadow-elevated flex items-center gap-2.5 animate-fade-in"
        >
          <span className="text-xs sm:text-sm font-medium">{feedbackToast}</span>
        </div>
      )}

      {/* Guest / Not Logged In State */}
      {!user ? (
        <div className="p-8 sm:p-12 rounded-[32px_12px_32px_12px] folio-blend border border-[var(--line)]/70 shadow-card flex flex-col items-center text-center gap-5 max-w-md mx-auto">
          <div className="w-16 h-16 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink)] font-display tracking-tight">
            {lang === 'bn' ? 'প্রোফাইল দেখতে লগইন করুন' : 'Sign in to view profile'}
          </h1>
          <div className="w-full max-w-xs pt-1">
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => openAuthModal('signin')}
            >
              {lang === 'bn' ? 'লগইন বা সাইন-আপ' : 'Sign In / Register'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* ========================================================================= */}
          {/* 1. SOPHISTICATED MODERN PROFILE HEADER (Gradient Banner & Circular Avatar) */}
          {/* ========================================================================= */}
          <section
            aria-label="User Profile Header"
            className="rounded-[32px_12px_32px_12px] folio-blend border border-[var(--line)]/70 shadow-card overflow-hidden"
          >
            {/* Rich Gradient or Custom Uploaded Banner Header Canvas */}
            <div className="h-32 sm:h-48 w-full bg-gradient-to-r from-[#0F5E54] via-[#145952] to-[#0A332E] dark:from-[#06221F] dark:via-[#0B332F] dark:to-[#041513] relative p-4 sm:p-6 flex items-start justify-end overflow-hidden">
              {/* Custom Uploaded Banner Image */}
              {activeBanner && (
                <img
                  src={activeBanner}
                  alt="Profile Banner"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}

              {/* Gradient Scrim for Contrast & Legibility */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-black/25 pointer-events-none" />

              {/* Hidden Banner File Input */}
              <input
                type="file"
                ref={bannerFileInputRef}
                accept="image/png,image/jpeg,image/webp"
                onChange={handleBannerFileChange}
                className="hidden"
              />

              {/* Top Banner Right Controls (Upload Banner, Remove Banner, Notifications) */}
              <div className="relative z-10 flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => bannerFileInputRef.current?.click()}
                  className="relative p-2 sm:px-3.5 rounded-full bg-black/40 hover:bg-black/60 text-white backdrop-blur-md transition-all border border-white/20 flex items-center gap-1.5 text-xs font-medium shadow-xs touch-press"
                  title={lang === 'bn' ? 'ব্যানার ছবি আপলোড করুন' : 'Upload custom banner'}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {lang === 'bn' ? 'ব্যানার পরিবর্তন' : 'Change Banner'}
                  </span>
                </button>

                {activeBanner && (
                  <button
                    type="button"
                    onClick={handleRemoveBanner}
                    className="relative p-2 rounded-full bg-black/40 hover:bg-black/60 text-white/80 hover:text-white backdrop-blur-md transition-all border border-white/20 flex items-center justify-center shadow-xs touch-press"
                    title={lang === 'bn' ? 'ডিফল্ট ব্যানারে ফিরুন' : 'Reset to default banner'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenNotifications}
                  className="group relative p-2 rounded-full bg-black/40 hover:bg-black/60 text-white backdrop-blur-md transition-colors border border-white/20 cursor-pointer"
                  title={lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}
                  aria-label={lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}
                >
                  <svg
                    className={`w-4 h-4 transition-opacity duration-200 ${
                      unreadCount > 0 ? 'animate-bell-swing' : ''
                    }`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                  </svg>
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[var(--vote)] text-white text-[9px] font-bold font-mono flex items-center justify-center">
                      {formatNumber(unreadCount)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Avatar & Profile Details Strip */}
            <div className="px-5 sm:px-8 pb-6 sm:pb-8 pt-0 flex flex-col sm:flex-row sm:items-end justify-between gap-5 relative">
              <div className="flex flex-col sm:flex-row sm:items-end gap-5 -mt-16 sm:-mt-20">
                {/* Circular Avatar with Distinctive Layered Border */}
                <div
                  onClick={() => setIsEditModalOpen(true)}
                  className="relative cursor-pointer group shrink-0 w-28 h-28 sm:w-32 sm:h-32 rounded-full border-4 border-[var(--surface)] shadow-elevated bg-[var(--surface-subtle)] overflow-hidden mx-auto sm:mx-0"
                  title={lang === 'bn' ? 'ছবি পরিবর্তন করতে ক্লিক করুন' : 'Click to change photo'}
                >
                  {user.avatar_url && !imgLoadFailed ? (
                    <img
                      src={user.avatar_url}
                      alt={user.display_name || user.username}
                      onError={() => setImgLoadFailed(true)}
                      className="w-full h-full object-cover rounded-full"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#8CE0D6] font-display font-bold text-3xl flex items-center justify-center select-none rounded-full">
                      {initialLetter}
                    </div>
                  )}

                  {/* Hover Camera Icon */}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white rounded-full">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                    </svg>
                  </div>
                </div>

                {/* Identity Text */}
                <div className="flex flex-col text-center sm:text-left min-w-0 pb-1">
                  <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                    <h1 className="text-xl sm:text-2xl font-bold font-display text-[var(--ink)] tracking-tight">
                      {user.display_name}
                    </h1>

                    {role === 'admin' && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 shrink-0">
                        {lang === 'bn' ? 'অ্যাডমিন' : 'Admin'}
                      </span>
                    )}
                    {role === 'moderator' && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/15 text-teal-800 dark:text-teal-300 border border-teal-500/30 shrink-0">
                        {lang === 'bn' ? 'কিউরেটর' : 'Curator'}
                      </span>
                    )}
                  </div>

                  <span className="text-xs font-mono text-[var(--muted)] mt-0.5">
                    @{user.username}
                  </span>

                  {user.bio && (
                    <p className="text-xs sm:text-sm text-[var(--muted)] mt-2 leading-relaxed max-w-lg italic">
                      „{user.bio}“
                    </p>
                  )}
                </div>
              </div>

              {/* Edit Profile Action */}
              <div className="flex items-center justify-center sm:justify-end gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsEditModalOpen(true)}
                  icon={
                    <svg className="w-3.5 h-3.5 text-[var(--brand)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                    </svg>
                  }
                >
                  <span>{lang === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}</span>
                </Button>
              </div>
            </div>
          </section>

          {/* Staff Editorial Bar (Only for Staff) */}
          {isAdminOrMod && (
            <a
              href="#/admin"
              className="group p-4 sm:p-5 folio-slice bg-neutral-900 text-white dark:bg-neutral-800 shadow-sm flex items-center justify-between gap-3 transition-transform active:scale-[0.99]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <span className="text-sm font-bold font-display text-white group-hover:text-amber-300 transition-colors truncate">
                  {lang === 'bn' ? 'মডারেশন প্যানেল' : 'Moderation Panel'}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">
                  {formatNumber(pendingBooksCount)} {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}
                </span>
                <span className="text-xs text-neutral-400 group-hover:translate-x-0.5 transition-transform">→</span>
              </div>
            </a>
          )}

          {/* ========================================================================= */}
          {/* 2. ORGANIZED SECTION: USER STATISTICS */}
          {/* ========================================================================= */}
          <section
            aria-label="User Statistics"
            className="flex flex-col gap-3.5"
          >
            <h2 className="text-base font-bold font-display text-[var(--ink)] px-0.5">
              {lang === 'bn' ? 'পাঠক পরিসংখ্যান' : 'Reading & Activity'}
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {/* Stat 1: Uploads */}
              <button
                type="button"
                onClick={() => {
                  handleFilterChange('all');
                  uploadsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="group p-4 folio-slice-sm folio-blend hover:bg-[var(--surface)] transition-colors text-left flex flex-col justify-between min-h-[88px] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted)]">
                    {lang === 'bn' ? 'আপলোডকৃত বই' : 'Uploaded Books'}
                  </span>
                  <svg className="w-3.5 h-3.5 text-[var(--brand)] opacity-70 group-hover:opacity-100 group-hover:-translate-y-0.5 transition-all duration-200 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                </div>
                <div className="flex items-baseline gap-1 mt-2 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(uploadCount ?? 0)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">{lang === 'bn' ? 'টি' : 'books'}</span>
                </div>
              </button>

              {/* Stat 2: Books Read / In-Progress */}
              <a
                href="#/library"
                className="group p-4 folio-slice-sm folio-blend hover:bg-[var(--surface)] transition-colors text-left flex flex-col justify-between min-h-[88px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted)]">
                    {lang === 'bn' ? 'পড়া চলমান' : 'Books Reading'}
                  </span>
                  <svg className="w-3.5 h-3.5 text-[var(--brand)] opacity-70 group-hover:opacity-100 group-hover:scale-110 transition-all duration-200 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                </div>
                <div className="flex items-baseline gap-1 mt-2 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(readingCount)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">{lang === 'bn' ? 'টি' : 'books'}</span>
                </div>
              </a>

              {/* Stat 3: Bookmarks */}
              <a
                href="#/library"
                className="group p-4 folio-slice-sm folio-blend hover:bg-[var(--surface)] transition-colors text-left flex flex-col justify-between min-h-[88px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted)]">
                    {lang === 'bn' ? 'সংরক্ষিত গ্রন্থমালা' : 'Bookmarked'}
                  </span>
                  <svg className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 opacity-70 group-hover:opacity-100 group-hover:translate-y-0.5 transition-all duration-200 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                  </svg>
                </div>
                <div className="flex items-baseline gap-1 mt-2 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(bookmarkCount ?? 0)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">{lang === 'bn' ? 'টি' : 'saved'}</span>
                </div>
              </a>

              {/* Stat 4: Requests */}
              <a
                href="#/demand"
                className="group p-4 folio-slice-sm folio-blend hover:bg-[var(--surface)] transition-colors text-left flex flex-col justify-between min-h-[88px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted)]">
                    {lang === 'bn' ? 'বইয়ের চাহিদা' : 'Demands'}
                  </span>
                  <svg className="w-3.5 h-3.5 text-[var(--vote)] opacity-70 group-hover:opacity-100 group-hover:-translate-y-0.5 transition-all duration-200 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 15l7-7 7 7" />
                  </svg>
                </div>
                <div className="flex items-baseline gap-1 mt-2 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(requestCount ?? 0)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">{lang === 'bn' ? 'টি' : 'requests'}</span>
                </div>
              </a>
            </div>
          </section>

          {/* Daily Quota (GET /me/quota) & Offline Device PDF Cache */}
          {(quota || cacheSummary.totalBytes > 0) && (
            <section
              aria-label="Daily Quota & Device Cache"
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              {quota && (
                <div className="p-5 folio-leaf-sm folio-blend border border-[var(--line)]/70 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                      {lang === 'bn' ? 'আজকের ব্যবহার কোটা' : "Today's Usage Quota"}
                    </h2>
                    {quota.unlimited && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand-50)] text-[var(--brand)] border border-[var(--brand)]/25">
                        <InfinityIcon className="w-3 h-3" />
                        {lang === 'bn' ? 'আনলিমিটেড' : 'Unlimited'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {[
                      {
                        label: lang === 'bn' ? 'পড়া (ভিউ)' : 'Reads',
                        used: quota.views.used,
                        limit: quota.views.limit,
                      },
                      {
                        label: lang === 'bn' ? 'ডাউনলোড' : 'Downloads',
                        used: quota.downloads.used,
                        limit: quota.downloads.limit,
                      },
                      {
                        label: lang === 'bn' ? 'আপলোড' : 'Uploads',
                        used: quota.uploads.used,
                        limit: quota.uploads.limit,
                      },
                      {
                        label: lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending',
                        used: quota.pending.count,
                        limit: quota.pending.limit,
                      },
                    ].map((row) => {
                      const pct =
                        quota.unlimited || row.limit <= 0
                          ? 0
                          : Math.min(100, Math.round((row.used / row.limit) * 100));
                      return (
                        <div key={row.label} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[var(--muted)]">{row.label}</span>
                            <span className="font-semibold text-[var(--ink)] tabular-nums">
                              {formatNumber(row.used)}
                              {quota.unlimited ? '' : ` / ${formatNumber(row.limit)}`}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                pct >= 90 ? 'bg-[var(--danger)]' : 'bg-[var(--brand)]'
                              }`}
                              style={{ width: quota.unlimited ? '100%' : `${Math.max(4, pct)}%`, opacity: quota.unlimited ? 0.28 : 1 }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="p-5 folio-leaf-sm folio-blend border border-[var(--line)]/70 flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-[var(--brand-50)] text-[var(--brand)] flex items-center justify-center shrink-0">
                      <HardDrive className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                        {lang === 'bn' ? 'ডিভাইস পিডিএফ ক্যাশ' : 'Device PDF Cache'}
                      </h2>
                      <p className="text-[11px] text-[var(--muted)] tabular-nums">
                        {cacheSummary.books.length > 0
                          ? lang === 'bn'
                            ? `${formatNumber(cacheSummary.books.length)}টি বই · ${formatFileSize(cacheSummary.totalBytes)} সংরক্ষিত`
                            : `${cacheSummary.books.length} ${cacheSummary.books.length === 1 ? 'book' : 'books'} · ${formatFileSize(cacheSummary.totalBytes)} cached`
                          : lang === 'bn'
                          ? 'এখনো কোনো বই ক্যাশ হয়নি'
                          : 'No cached pages yet'}
                      </p>
                    </div>
                  </div>
                  {cacheSummary.totalBytes > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={clearingCache}
                      onClick={handleClearDeviceCache}
                    >
                      {lang === 'bn' ? 'ক্যাশ মুছুন' : 'Clear'}
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  {lang === 'bn'
                    ? 'পড়া পৃষ্ঠাগুলো এই ডিভাইসে ৭ দিন পর্যন্ত সংরক্ষিত থাকে, ফলে পরের বার ০ সেকেন্ডে লোড হয়।'
                    : 'Pages you read are stored locally for up to 7 days for instant reloading.'}
                </p>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* 3. SECTION: MY UPLOADED VOLUMES */}
          {/* ========================================================================= */}
          <section
            ref={uploadsSectionRef}
            aria-label="My Uploaded Books"
            className="p-5 sm:p-6 folio-leaf folio-blend border border-[var(--line)]/70 flex flex-col gap-5 scroll-mt-20"
          >
            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base sm:text-lg font-bold font-display text-[var(--ink)] tabular-nums">
                {lang === 'bn' ? 'আমার আপলোডকৃত বই' : 'My Uploaded Books'} ({formatNumber(uploadCount ?? uploadedBooks.length)})
              </h2>

              <a
                href="#/upload"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90 transition-opacity shrink-0 whitespace-nowrap"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
                </svg>
                <span>{lang === 'bn' ? 'নতুন বই আপলোড' : 'Upload Book'}</span>
              </a>
            </div>

            {/* Filter Tabs */}
            <div
              role="tablist"
              className="flex items-center gap-1 p-1 rounded-full bg-[var(--surface-subtle)]/80 overflow-x-auto no-scrollbar text-xs w-fit max-w-full"
            >
              <button
                type="button"
                onClick={() => handleFilterChange('all')}
                className={`min-h-[34px] px-3.5 py-1 rounded-full font-semibold transition-colors shrink-0 whitespace-nowrap tabular-nums cursor-pointer ${
                  activeUploadFilter === 'all'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {lang === 'bn' ? 'সব' : 'All'} ({formatNumber(uploadCount ?? uploadedBooks.length)})
              </button>

              <button
                type="button"
                onClick={() => handleFilterChange('approved')}
                className={`min-h-[34px] px-3.5 py-1 rounded-full font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  activeUploadFilter === 'approved'
                    ? 'bg-[var(--surface)] text-[var(--ok)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {lang === 'bn' ? 'অনুমোদিত' : 'Approved'}
              </button>

              <button
                type="button"
                onClick={() => handleFilterChange('pending')}
                className={`min-h-[34px] px-3.5 py-1 rounded-full font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  activeUploadFilter === 'pending'
                    ? 'bg-[var(--surface)] text-amber-700 dark:text-amber-400 shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}
              </button>

              <button
                type="button"
                onClick={() => handleFilterChange('rejected')}
                className={`min-h-[34px] px-3.5 py-1 rounded-full font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  activeUploadFilter === 'rejected'
                    ? 'bg-[var(--surface)] text-[var(--danger)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected'}
              </button>
            </div>

            {/* Uploaded List */}
            {uploadsLoading ? (
              <div className="relative animate-fade-in">
                <div className="flex flex-col gap-3 opacity-35" aria-hidden="true">
                  {[1, 2].map((i) => (
                    <div key={i} className="h-20 folio-slice-sm bg-[var(--surface-subtle)] shimmer-paper" />
                  ))}
                </div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="p-6 rounded-full folio-halo">
                    <BookOpeningLoader size="md" />
                  </div>
                </div>
              </div>
            ) : uploadedBooks.length === 0 ? (
              <div className="p-8 folio-slice bg-[var(--surface-subtle)]/65 text-center flex flex-col items-center gap-2">
                <p className="text-xs sm:text-sm text-[var(--muted)] max-w-sm">
                  {activeUploadFilter === 'all'
                    ? (lang === 'bn' ? 'কোনো আপলোড নেই।' : 'No uploads yet.')
                    : (lang === 'bn' ? 'এই ফিল্টারে কোনো বই নেই।' : 'No matching uploads.')}
                </p>
                {activeUploadFilter === 'all' && (
                  <a
                    href="#/upload"
                    className="text-xs font-bold text-[var(--brand)] hover:underline mt-1"
                  >
                    {lang === 'bn' ? 'বই আপলোড করুন →' : 'Upload a book →'}
                  </a>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="folio-slice bg-[var(--surface)]/75 divide-y divide-[var(--line)]/65 overflow-hidden">
                  {uploadedBooks.map((b) => (
                    <div
                      key={b.id}
                      className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 hover:bg-[var(--surface-subtle)]/40 transition-colors"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {/* Thumbnail */}
                        <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden shrink-0 border border-[var(--line)]/80 book-spine-effect">
                          <BookCoverVisual book={b} size="sm" />
                        </div>

                        <div className="flex flex-col min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums flex-wrap">
                            {b.category && <span className="text-[var(--brand)] font-medium">{b.category}</span>}
                            {b.category && <span aria-hidden="true">·</span>}
                            {b.status === 'approved' && (
                              <span className="font-semibold text-[var(--ok)]">
                                {lang === 'bn' ? 'অনুমোদিত' : 'Approved'}
                              </span>
                            )}
                            {b.status === 'pending' && (
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                {lang === 'bn' ? 'অপেক্ষমাণ' : 'Under Review'}
                              </span>
                            )}
                            {b.status === 'rejected' && (
                              <span className="font-semibold text-[var(--danger)]">
                                {lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected'}
                              </span>
                            )}
                          </div>

                          <h3 className="text-sm sm:text-base font-bold font-display text-[var(--ink)] truncate mt-0.5">
                            {b.title}
                          </h3>

                          <div className="flex items-center gap-1.5 mt-0.5 text-xs text-[var(--muted)] tabular-nums flex-wrap">
                            {b.author && <span className="truncate max-w-[200px]">{b.author}</span>}
                            {b.author && <span aria-hidden="true">·</span>}
                            <span className="text-[var(--text-muted)]">{formatDate(b.created_at)}</span>
                            {b.status === 'approved' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[var(--text-muted)]">
                                  {formatNumber(b.download_count || 0)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Rejection notice */}
                          {b.status === 'rejected' && b.reject_reason && (
                            <div className="mt-2 p-3 folio-slice-sm bg-[var(--danger-bg)] text-xs text-[var(--danger)]">
                              <span className="font-bold">{lang === 'bn' ? 'কারণ: ' : 'Reason: '}</span>
                              <span>{b.reject_reason}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {b.status === 'approved' && onSelectBook && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onSelectBook(b)}
                          >
                            <span>{lang === 'bn' ? 'বইটি পড়ুন' : 'Read Book'}</span>
                          </Button>
                        )}
                        {b.status === 'rejected' && (
                          <a
                            href="#/upload"
                            className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--surface)] border border-[var(--line)]/80 hover:border-[var(--brand)] text-[var(--ink)]"
                          >
                            {lang === 'bn' ? 'পুনরায় আপলোড' : 'Re-upload'}
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {(uploadsPage > 1 || uploadsHasMore) && (
                  <Pagination
                    currentPage={uploadsPage}
                    hasNextPage={uploadsHasMore}
                    hasPrevPage={uploadsPage > 1}
                    onPageChange={(p) => {
                      setUploadsPage(p);
                      uploadsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    itemsPerPage={UPLOADS_PAGE_SIZE}
                  />
                )}
              </div>
            )}
          </section>

          {/* ========================================================================= */}
          {/* 4. CARD-BASED SECTION: ACCOUNT SETTINGS & PREFERENCES */}
          {/* ========================================================================= */}
          <section
            aria-label="Account Settings"
            className="p-5 sm:p-6 folio-leaf folio-blend border border-[var(--line)]/70 shadow-card flex flex-col gap-4"
          >
            <h2 className="text-base font-bold font-display text-[var(--ink)]">
              {lang === 'bn' ? 'অ্যাকাউন্ট ও সেটিংস' : 'Account & Settings'}
            </h2>

            <div className="folio-leaf-sm border border-[var(--line)]/65 divide-y divide-[var(--line)]/65 overflow-hidden">
              {/* Row 1: Language */}
              <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--surface-subtle)]/35">
                <span className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                  {lang === 'bn' ? 'ভাষা (Language)' : 'Language'}
                </span>

                <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-subtle)]/90 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setLang('bn')}
                    className={`px-3.5 py-1 rounded-full transition-all cursor-pointer ${
                      lang === 'bn' ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs' : 'text-[var(--muted)]'
                    }`}
                  >
                    বাংলা
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`px-3.5 py-1 rounded-full transition-all cursor-pointer ${
                      lang === 'en' ? 'bg-[var(--surface)] text-[var(--brand)] font-bold shadow-xs' : 'text-[var(--muted)]'
                    }`}
                  >
                    English
                  </button>
                </div>
              </div>

              {/* Row 2: Theme */}
              <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--surface-subtle)]/35">
                <span className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                  {lang === 'bn' ? 'রঙিন থিম (Theme)' : 'Theme Mode'}
                </span>

                <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-subtle)]/90 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => handleSelectTheme('system')}
                    className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                      selectedTheme === 'system' ? 'bg-[var(--surface)] text-[var(--ink)] font-bold shadow-xs' : 'text-[var(--muted)]'
                    }`}
                  >
                    {lang === 'bn' ? 'অটো' : 'Auto'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectTheme('light')}
                    className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                      selectedTheme === 'light' ? 'bg-[var(--surface)] text-[var(--ink)] font-bold shadow-xs' : 'text-[var(--muted)]'
                    }`}
                  >
                    {lang === 'bn' ? 'দিবা' : 'Light'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectTheme('dark')}
                    className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                      selectedTheme === 'dark' ? 'bg-[var(--surface)] text-[var(--ink)] font-bold shadow-xs' : 'text-[var(--muted)]'
                    }`}
                  >
                    {lang === 'bn' ? 'নিশীথ' : 'Dark'}
                  </button>
                </div>
              </div>

              {/* Row 3: Color Palette Accent */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--surface-subtle)]/35">
                <span className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                  {lang === 'bn' ? 'অ্যাকসেন্ট রঙ' : 'Accent Color'}
                </span>

                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { id: 'teal' as const, label: lang === 'bn' ? 'বনানী টিয়াল' : 'Forest Teal', color: '#0F5E54' },
                    { id: 'indigo' as const, label: lang === 'bn' ? 'ইন্ডিগো' : 'Royal Indigo', color: '#364FC7' },
                    { id: 'crimson' as const, label: lang === 'bn' ? 'ক্রিমসন' : 'Wine Crimson', color: '#A61E4D' },
                    { id: 'amber' as const, label: lang === 'bn' ? 'অ্যাম্বার' : 'Warm Amber', color: '#B45309' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPalette(p.id)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all touch-press cursor-pointer ${
                        palette === p.id
                          ? 'border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)] shadow-xs scale-102'
                          : 'border-[var(--line)]/75 bg-[var(--surface)]/85 text-[var(--muted)] hover:border-[var(--brand)]/40 hover:text-[var(--ink)]'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shadow-2xs border border-white/50 shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 4: Notifications */}
              <button
                type="button"
                onClick={handleOpenNotifications}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)] transition-colors"
              >
                <span className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                  {lang === 'bn' ? 'বিজ্ঞপ্তি ও নোটিফিকেশন' : 'Notifications'}
                </span>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand)] text-[var(--brand-ink)]">
                      {formatNumber(unreadCount)}
                    </span>
                  )}
                  <span className="text-xs text-[var(--muted)]">→</span>
                </div>
              </button>

              {/* Row 4: Sign Out */}
              <button
                type="button"
                onClick={signOut}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-red-500/5 transition-colors text-red-600 dark:text-red-400"
              >
                <span className="text-xs sm:text-sm font-semibold">
                  {lang === 'bn' ? 'অ্যাকাউন্ট থেকে সাইন-আউট' : 'Sign Out'}
                </span>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
                </svg>
              </button>
            </div>
          </section>
        </>
      )}

      {/* ========================================================================= */}
      {/* 5. EDIT PROFILE MODAL */}
      {/* ========================================================================= */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => !editLoading && setIsEditModalOpen(false)}
        title={lang === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
        maxWidth="md"
      >
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
          {editError && (
            <div className="p-3.5 folio-slice-sm bg-[var(--danger-bg)] text-xs text-[var(--danger)]">
              {editError}
            </div>
          )}

          {/* Avatar Upload Preview */}
          <div className="flex items-center gap-4 p-3.5 folio-leaf-sm bg-[var(--surface-subtle)]/75 border border-[var(--line)]/70">
            <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-[var(--line)] bg-[var(--surface)] shrink-0">
              {avatarPreviewUrl ? (
                <img src={avatarPreviewUrl} alt="Preview" className="w-full h-full object-cover rounded-full" />
              ) : (
                <div className="w-full h-full bg-[var(--brand)] text-[var(--brand-ink)] font-display font-bold text-xl flex items-center justify-center rounded-full">
                  {initialLetter}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1 min-w-0 flex-1">
              <span className="text-xs font-semibold text-[var(--ink)]">
                {lang === 'bn' ? 'প্রোফাইল ছবি' : 'Profile Avatar'}
              </span>
              <input
                type="file"
                ref={fileInputRef}
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarFileChange}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ছবি নির্বাচন' : 'Change Avatar'}</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Banner Upload Preview */}
          <div className="flex flex-col gap-2.5 p-3.5 folio-leaf-sm bg-[var(--surface-subtle)]/75 border border-[var(--line)]/70">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink)]">
                {lang === 'bn' ? 'ব্যানার' : 'Banner'}
              </span>
              {activeBanner && (
                <button
                  type="button"
                  onClick={handleRemoveBanner}
                  className="text-[11px] text-[var(--danger)] hover:underline flex items-center gap-1 font-medium cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'মুছে ফেলুন' : 'Remove'}</span>
                </button>
              )}
            </div>

            <div className="relative w-full h-24 folio-leaf-sm overflow-hidden border border-[var(--line)]/70 bg-gradient-to-r from-[#0F5E54] via-[#145952] to-[#0A332E]">
              {activeBanner && (
                <img
                  src={activeBanner}
                  alt="Banner Preview"
                  className="w-full h-full object-cover"
                />
              )}
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => bannerFileInputRef.current?.click()}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'ব্যানার আপলোড' : 'Upload Banner'}</span>
              </Button>
            </div>
          </div>

          <Input
            label={lang === 'bn' ? 'নাম' : 'Display Name'}
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            required
            maxLength={60}
          />

          <Input
            label={lang === 'bn' ? 'ইউজারনেম' : 'Username'}
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value.toLowerCase())}
            required
            maxLength={30}
          />

          <Textarea
            label={lang === 'bn' ? 'বায়ো' : 'Bio'}
            value={editBio}
            onChange={(e) => setEditBio(e.target.value)}
            maxLength={500}
            rows={3}
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsEditModalOpen(false)}
              disabled={editLoading}
            >
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={editLoading}
              disabled={editLoading}
            >
              {lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save'}
            </Button>
          </div>
        </form>
      </Modal>

      <ImageEditorModal
        isOpen={!!avatarSource}
        mode="avatar"
        initialImageFile={avatarSource}
        onClose={() => setAvatarSource(null)}
        onApply={(r) => {
          if (avatarPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(avatarPreviewUrl);
          setAvatarFile(r.file);
          setAvatarPreviewUrl(r.previewUrl);
          setAvatarSource(null);
        }}
      />

      <ImageEditorModal
        isOpen={!!bannerSource}
        mode="banner"
        initialImageFile={bannerSource}
        onClose={() => setBannerSource(null)}
        onApply={handleApplyBanner}
      />

      {/* ========================================================================= */}
      {/* 6. NOTIFICATIONS MODAL */}
      {/* ========================================================================= */}
      <Modal
        isOpen={isNotifModalOpen}
        onClose={() => setIsNotifModalOpen(false)}
        title={lang === 'bn' ? 'বিজ্ঞপ্তি ও নোটিফিকেশন' : 'Notifications'}
        maxWidth="md"
      >
        <div className="flex flex-col gap-4 max-h-[60vh] overflow-y-auto">
          {notifications.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleMarkAllNotificationsRead}
                className="text-xs font-semibold text-[var(--brand)] hover:underline"
              >
                {lang === 'bn' ? 'সব পড়া হয়েছে হিসেবে চিহ্নিত করুন' : 'Mark all read'}
              </button>
            </div>
          )}

          {notifsLoading ? (
            <div className="py-10 flex items-center justify-center">
              <BookOpeningLoader size="sm" />
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-8 text-center text-xs sm:text-sm text-[var(--muted)]">
              {lang === 'bn' ? 'কোনো নতুন বিজ্ঞপ্তি নেই।' : 'No notifications yet.'}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-3.5 folio-leaf-sm border text-xs sm:text-sm flex flex-col gap-1 transition-all ${
                    n.is_read
                      ? 'bg-[var(--surface-subtle)]/75 border-[var(--line)]/65 opacity-80'
                      : 'bg-[var(--surface)] border-[var(--brand)]/40 shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[var(--ink)]">{n.title}</span>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono">{formatDate(n.created_at)}</span>
                  </div>
                  {n.body && <p className="text-xs text-[var(--muted)] leading-relaxed">{n.body}</p>}
                  {n.link && (
                    <a
                      href={`#${n.link}`}
                      onClick={() => setIsNotifModalOpen(false)}
                      className="text-xs font-semibold text-[var(--brand)] hover:underline mt-1 self-start"
                    >
                      {lang === 'bn' ? 'বিস্তারিত দেখুন →' : 'View details →'}
                    </a>
                  )}
                </div>
              ))}

              {notifsHasMore && (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={notifsLoadingMore}
                    onClick={() => loadNotifications(notifications.length, true)}
                  >
                    {lang === 'bn' ? 'আরো দেখুন' : 'Load more'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
