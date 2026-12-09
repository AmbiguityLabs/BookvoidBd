/**
 * e-bookBd - Upgraded Editorial Profile Screen
 * Cohesive "Archival Paper & Forest Ink" design matching Home, Library, and Collections.
 * Features:
 *  - Panoramic customizable cover banner & avatar with interactive cropping
 *  - Clean typographic identity masthead & unboxed inline metadata
 *  - 4-metric reader & contribution bar with tabular numbers
 *  - Two-column desktop workspace: Uploaded Books ledger + Collections summary + Utility rail
 *  - Synchronized Theme (Auto/Light/Dark), Brand Palette, Language, and Bengali Digits controls
 *  - Daily PDFGate quota meter & Staff moderation shortcut
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Bell,
  Bookmark,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Image as ImageIcon,
  Layers,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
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
import { getMyCollections } from '../../api/collections';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Switch } from '../ui/Switch';
import { Pagination } from '../ui/Pagination';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { BookCoverVisual } from '../ui/BookCard';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import type { ImageEditorResult } from '../../utils/image';
import type { Book, BookCollection, UserQuota } from '../../types';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';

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
    isLoading: authLoading,
    isAdminOrMod,
    signOut,
    openAuthModal,
    updatePreferences,
    refreshProfile,
  } = useAuth();

  const { t, lang, setLang, formatNumber, formatDate } = useI18n();
  const {
    themeMode,
    setThemeMode,
    bengaliDigits,
    toggleBengaliDigits,
    palette,
    setPalette,
  } = useTheme();

  // Statistics State
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [uploadCount, setUploadCount] = useState<number | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [requestCount, setRequestCount] = useState<number | null>(null);
  const [pendingBooksCount, setPendingBooksCount] = useState<number>(0);
  const [readingCount, setReadingCount] = useState<number>(0);

  // Worker Daily Quota & Collections Summary
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [ownedCollections, setOwnedCollections] = useState<BookCollection[]>([]);
  const [savedCollectionsCount, setSavedCollectionsCount] = useState<number>(0);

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

  // Active banner
  const activeBanner = bannerPreviewUrl || user?.banner_url || user?.preferences?.banner_url || null;

  const uid = user?.id;
  const userRole = user?.role;
  const langRef = useRef(lang);
  langRef.current = lang;
  const statsSeqRef = useRef(0);
  const collsSeqRef = useRef(0);
  const uploadsSeqRef = useRef(0);

  // Fetch cached user statistics summary
  const fetchStatsSummary = useCallback(async () => {
    if (authLoading) return;
    const seq = ++statsSeqRef.current;
    if (!uid) {
      setStatsLoading(false);
      return;
    }

    setStatsLoading(true);
    setStatsError(null);

    try {
      const isStaff = userRole === 'admin' || userRole === 'moderator';
      const summary = await getUserStatsSummary(uid, isStaff);
      if (seq !== statsSeqRef.current) return;
      setUploadCount(summary.uploadCount);
      setBookmarkCount(summary.bookmarkCount);
      setRequestCount(summary.requestCount);
      setUnreadCount(summary.unreadNotifCount);
      setReadingCount(summary.readingCount);
      if (isStaff) {
        setPendingBooksCount(summary.pendingBooksCount);
      }
    } catch (err: any) {
      if (seq !== statsSeqRef.current) return;
      console.error('Error fetching profile data:', err);
      setStatsError(langRef.current === 'bn' ? 'পরিসংখ্যান লোড করতে সমস্যা হয়েছে।' : 'Could not load stats.');
    } finally {
      if (seq === statsSeqRef.current) setStatsLoading(false);
    }
  }, [authLoading, uid, userRole]);

  // Fetch user's collections summary (non-blocking)
  const fetchCollectionsSummary = useCallback(async () => {
    if (authLoading) return;
    const seq = ++collsSeqRef.current;
    if (!uid) {
      setOwnedCollections([]);
      setSavedCollectionsCount(0);
      return;
    }
    try {
      const res = await getMyCollections(uid);
      if (seq !== collsSeqRef.current) return;
      setOwnedCollections(res.owned);
      setSavedCollectionsCount(res.saved.length);
    } catch {
      if (seq === collsSeqRef.current) {
        setOwnedCollections([]);
        setSavedCollectionsCount(0);
      }
    }
  }, [authLoading, uid]);

  // Fetch live daily quota from Worker (non-blocking)
  useEffect(() => {
    if (authLoading || !uid || !token) {
      if (!uid) setQuota(null);
      return;
    }
    let active = true;
    getMyQuota(token)
      .then((q) => {
        if (active && q?.ok) setQuota(q);
      })
      .catch(() => {
        if (active) setQuota(null);
      });
    return () => {
      active = false;
    };
  }, [authLoading, uid, token]);

  // Fetch paginated uploaded books
  const fetchUploadedBooks = useCallback(async () => {
    if (authLoading) return;
    const seq = ++uploadsSeqRef.current;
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
      if (seq !== uploadsSeqRef.current) return;
      setUploadedBooks(rows.slice(0, UPLOADS_PAGE_SIZE));
      setUploadsHasMore(rows.length > UPLOADS_PAGE_SIZE);
    } catch (e: any) {
      console.warn('Could not load user uploads:', e);
    } finally {
      if (seq === uploadsSeqRef.current) setUploadsLoading(false);
    }
  }, [authLoading, uid, activeUploadFilter, uploadsPage]);

  useEffect(() => {
    if (!authLoading) {
      fetchStatsSummary();
      fetchCollectionsSummary();
    }
  }, [authLoading, fetchStatsSummary, fetchCollectionsSummary]);

  useEffect(() => {
    if (!authLoading) fetchUploadedBooks();
  }, [authLoading, fetchUploadedBooks]);

  const fetchStatsRef = useRef(fetchStatsSummary);
  fetchStatsRef.current = fetchStatsSummary;
  const fetchUploadsRef = useRef(fetchUploadedBooks);
  fetchUploadsRef.current = fetchUploadedBooks;
  const fetchCollsRef = useRef(fetchCollectionsSummary);
  fetchCollsRef.current = fetchCollectionsSummary;

  useEffect(() => {
    const handleBooksChanged = () => {
      fetchStatsRef.current();
      fetchUploadsRef.current();
      fetchCollsRef.current();
    };
    const handleCollsChanged = () => {
      fetchCollsRef.current();
    };
    const handleReqsChanged = () => {
      fetchStatsRef.current();
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    window.addEventListener('ebookbd:collections_changed', handleCollsChanged);
    window.addEventListener('ebookbd:requests_changed', handleReqsChanged);
    return () => {
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
      window.removeEventListener('ebookbd:collections_changed', handleCollsChanged);
      window.removeEventListener('ebookbd:requests_changed', handleReqsChanged);
    };
  }, []);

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

  // Avatar file selection
  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    setAvatarSource(file);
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
    setBannerSource(file);
  };

  const handleApplyBanner = async (r: ImageEditorResult) => {
    if (bannerPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(bannerPreviewUrl);
    setBannerFile(r.file);
    setBannerPreviewUrl(r.previewUrl);
    setBannerSource(null);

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
          throw new Error(
            toUserFriendlyError(
              uploadErr,
              lang,
              lang === 'bn' ? 'ছবি আপলোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Photo upload failed. Please try again.'
            )
          );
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
      setEditError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'সংরক্ষণ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Could not save changes.'
        )
      );
    } finally {
      setEditLoading(false);
    }
  };

  const initialLetter =
    user?.display_name?.trim()?.charAt(0)?.toUpperCase() ||
    user?.username?.trim()?.charAt(0)?.toUpperCase() ||
    'ব';

  const handleFilterChange = (nextFilter: 'all' | 'approved' | 'pending' | 'rejected') => {
    setActiveUploadFilter(nextFilter);
    setUploadsPage(1);
  };

  const roleLabel =
    role === 'admin'
      ? t.profile.adminBadge
      : role === 'moderator'
      ? (lang === 'bn' ? 'কিউরেটর' : 'Curator')
      : t.profile.userBadge;

  const paletteOptions: Array<{ id: 'teal' | 'indigo' | 'crimson' | 'amber'; label: string; swatch: string }> = [
    { id: 'teal', label: lang === 'bn' ? 'বন-টিয়াল' : 'Forest Teal', swatch: '#0F5E54' },
    { id: 'indigo', label: lang === 'bn' ? 'ইন্ডিগো' : 'Indigo', swatch: '#364FC7' },
    { id: 'crimson', label: lang === 'bn' ? 'ক্রিমসন' : 'Crimson', swatch: '#9F1239' },
    { id: 'amber', label: lang === 'bn' ? 'অ্যাম্বার' : 'Amber', swatch: '#B45309' },
  ];

  const renderPreferencesPanel = () => (
    <section
      aria-label={t.profile.preferences}
      className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold font-display text-[var(--ink)]">
          {lang === 'bn' ? 'পঠন ও ইন্টারফেস' : 'Reading & Appearance'}
        </h2>
      </div>

      <div className="divide-y divide-[var(--line-subtle)]">
        {/* Language */}
        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium text-[var(--ink)]">
            {t.profile.language}
          </span>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'bn'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'en'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Theme Mode */}
        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium text-[var(--ink)]">
            {t.profile.themeMode}
          </span>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => setThemeMode('system')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                themeMode === 'system'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.profile.systemTheme}</span>
            </button>
            <button
              type="button"
              onClick={() => setThemeMode('light')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                themeMode === 'light'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.profile.lightTheme}</span>
            </button>
            <button
              type="button"
              onClick={() => setThemeMode('dark')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                themeMode === 'dark'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.profile.darkTheme}</span>
            </button>
          </div>
        </div>

        {/* Brand Palette */}
        <div className="px-5 py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-sm font-medium text-[var(--ink)]">
              {lang === 'bn' ? 'অ্যাকসেন্ট রঙ' : 'Accent Palette'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {paletteOptions.map((p) => {
              const active = palette === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPalette(p.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[var(--brand)] bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                      : 'border-[var(--line)] bg-[var(--surface-subtle)]/50 text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-sm shrink-0 border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: p.swatch }}
                    />
                    <span className="truncate">{p.label}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bengali Numerals */}
        {lang === 'bn' && (
          <div className="px-5 py-2">
            <Switch
              label={t.profile.bengaliDigits}
              description={lang === 'bn' ? 'সংখ্যা ও তারিখ বাংলা অঙ্কে দেখুন' : 'Display counts and dates in Bengali numerals'}
              checked={bengaliDigits}
              onChange={() => toggleBengaliDigits()}
            />
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-28 sm:pb-16 flex flex-col gap-6">
      {/* Feedback Toast Notification */}
      {feedbackToast && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated flex items-center gap-2.5 animate-fade-in"
        >
          <span className="text-xs sm:text-sm font-medium">{feedbackToast}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* GUEST / SIGNED-OUT STATE                                              */}
      {/* ===================================================================== */}
      {authLoading && !user ? (
        <div className="py-20 flex justify-center">
          <BookOpeningLoader size="md" />
        </div>
      ) : !user ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start max-w-4xl mx-auto w-full my-2">
          <section className="lg:col-span-7 p-7 sm:p-10 rounded-xl border border-[var(--line)] bg-[var(--surface)] flex flex-col items-start text-left gap-5">
            <div className="w-12 h-12 rounded-xl bg-[var(--brand-50)] border border-[var(--brand)]/20 text-[var(--brand)] flex items-center justify-center">
              <UserIcon className="w-6 h-6" aria-hidden="true" />
            </div>

            <div className="flex flex-col gap-1.5">
              <h1 className="text-2xl sm:text-3xl font-bold font-display text-[var(--ink)] tracking-tight">
                {lang === 'bn' ? 'পাঠক প্রোফাইলে প্রবেশ করুন' : 'Sign in to your reader profile'}
              </h1>
              <p className="text-sm text-[var(--muted)] leading-relaxed">
                {lang === 'bn'
                  ? 'আপনার পঠন অগ্রগতি, সংরক্ষিত বই, ব্যক্তিগত সমগ্র এবং আপলোডকৃত গ্রন্থসমূহ এক জায়গায় পরিচালনা করুন।'
                  : 'Manage your reading progress, saved books, personal collections, and uploaded volumes in one place.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="primary"
                size="md"
                onClick={() => openAuthModal('signin')}
              >
                {t.profile.login}
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => openAuthModal('signup')}
              >
                {lang === 'bn' ? 'নতুন অ্যাকাউন্ট খুলুন' : 'Create Account'}
              </Button>
            </div>
          </section>

          <div className="lg:col-span-5">
            {renderPreferencesPanel()}
          </div>
        </div>
      ) : (
        <>
          {/* ================================================================= */}
          {/* 1. EDITORIAL COVER & IDENTITY MASTHEAD                            */}
          {/* ================================================================= */}
          <section
            aria-label="User Profile Header"
            className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden"
          >
            {/* Panoramic Cover Canvas */}
            <div className="h-36 sm:h-48 w-full bg-gradient-to-br from-[#0F5E54] via-[#13544B] to-[#072B26] dark:from-[#06221F] dark:via-[#0B332F] dark:to-[#041513] relative p-4 sm:p-5 flex items-start justify-end overflow-hidden">
              {/* Subtle Archival Grid Texture when no custom banner */}
              {!activeBanner && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 opacity-[0.09] pointer-events-none"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 20% 30%, rgba(255,255,255,0.45) 1px, transparent 1px), radial-gradient(circle at 80% 70%, rgba(255,255,255,0.35) 1px, transparent 1px)',
                    backgroundSize: '36px 36px',
                  }}
                />
              )}

              {activeBanner && (
                <img
                  src={activeBanner}
                  alt="Profile Banner"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}

              {/* Legibility Scrim */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-black/25 pointer-events-none" />

              {/* Hidden Banner File Input */}
              <input
                type="file"
                ref={bannerFileInputRef}
                accept="image/png,image/jpeg,image/webp"
                onChange={handleBannerFileChange}
                className="hidden"
              />

              {/* Top Banner Controls */}
              <div className="relative z-10 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => bannerFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-black/45 hover:bg-black/65 text-white backdrop-blur-xs transition-colors border border-white/20 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  title={lang === 'bn' ? 'ব্যানার ছবি পরিবর্তন করুন' : 'Change cover banner'}
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {lang === 'bn' ? 'কভার পরিবর্তন' : 'Change Cover'}
                  </span>
                </button>

                {activeBanner && (
                  <button
                    type="button"
                    onClick={handleRemoveBanner}
                    className="w-[34px] h-[34px] rounded-lg bg-black/45 hover:bg-black/65 text-white/90 hover:text-white backdrop-blur-xs transition-colors border border-white/20 flex items-center justify-center shrink-0 cursor-pointer"
                    title={lang === 'bn' ? 'ডিফল্ট কভারে ফিরুন' : 'Reset cover'}
                    aria-label={lang === 'bn' ? 'ডিফল্ট কভারে ফিরুন' : 'Reset cover'}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenNotifications}
                  className="relative w-[34px] h-[34px] rounded-lg bg-black/45 hover:bg-black/65 text-white backdrop-blur-xs transition-colors border border-white/20 flex items-center justify-center shrink-0 cursor-pointer"
                  title={lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}
                  aria-label={lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-md bg-[var(--vote)] text-white text-[10px] font-bold tabular-nums flex items-center justify-center border border-black/20">
                      {formatNumber(unreadCount)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Identity & Actions Strip */}
            <div className="px-5 sm:px-7 pb-6 pt-0 flex flex-col md:flex-row md:items-end justify-between gap-5 relative">
              <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-5 -mt-14 sm:-mt-16 min-w-0">
                {/* Circular Avatar */}
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(true)}
                  className="relative cursor-pointer group shrink-0 w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-[var(--surface)] shadow-card bg-[var(--surface-subtle)] overflow-hidden mx-auto sm:mx-0"
                  title={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন' : 'Change profile photo'}
                  aria-label={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন' : 'Change profile photo'}
                >
                  {user.avatar_url && !imgLoadFailed ? (
                    <img
                      src={user.avatar_url}
                      alt={user.display_name || user.username}
                      onError={() => setImgLoadFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#8CE0D6] font-display font-bold text-3xl flex items-center justify-center select-none">
                      {initialLetter}
                    </div>
                  )}

                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                    <Camera className="w-5 h-5" aria-hidden="true" />
                  </div>
                </button>

                {/* Typographic Name & Unboxed Metadata */}
                <div className="flex flex-col text-center sm:text-left min-w-0 pb-0.5">
                  <h1 className="text-2xl sm:text-3xl font-bold font-display text-[var(--ink)] tracking-tight truncate">
                    {user.display_name}
                  </h1>

                  <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-[var(--muted)] mt-1 tabular-nums flex-wrap">
                    <span className="font-mono font-medium text-[var(--ink)]">
                      @{user.username}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold ${
                        role === 'admin'
                          ? 'text-amber-700 dark:text-amber-400'
                          : role === 'moderator'
                          ? 'text-[var(--brand)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {roleLabel}
                    </span>
                    {user.created_at && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--text-muted)]">
                          {lang === 'bn' ? 'যুক্ত: ' : 'Joined '}
                          {formatDate(user.created_at)}
                        </span>
                      </>
                    )}
                  </div>

                  {user.bio ? (
                    <p className="text-xs sm:text-sm text-[var(--muted)] mt-2.5 leading-relaxed max-w-2xl">
                      {user.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)] mt-2">
                      {lang === 'bn'
                        ? 'আপনার পাঠক পরিচিতি বা পছন্দের বই সম্পর্কে একটি সংক্ষিপ্ত বায়ো যোগ করুন।'
                        : 'Add a short reader bio about your favorite genres and authors.'}
                    </p>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-center sm:justify-start md:justify-end gap-2 shrink-0 flex-wrap">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsEditModalOpen(true)}
                  icon={<Pencil className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />}
                >
                  {lang === 'bn' ? 'সম্পাদনা' : 'Edit Profile'}
                </Button>

                <a
                  href="#/upload"
                  className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-92 transition-opacity whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{lang === 'bn' ? 'বই আপলোড' : 'Upload Book'}</span>
                </a>
              </div>
            </div>

            {/* Integrated 4-Metric Reader & Contribution Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--line)] border-t border-[var(--line)]">
              {/* Metric 1: Uploaded Books */}
              <button
                type="button"
                onClick={() => {
                  handleFilterChange('all');
                  uploadsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="group px-5 py-4 text-left bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-colors flex flex-col justify-between gap-1 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span>{lang === 'bn' ? 'আপলোডকৃত বই' : 'Uploaded Books'}</span>
                  <Upload className="w-3.5 h-3.5 text-[var(--brand)] opacity-75 group-hover:opacity-100 transition-opacity shrink-0" aria-hidden="true" />
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(uploadCount ?? 0)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {lang === 'bn' ? 'টি' : 'books'}
                  </span>
                </div>
              </button>

              {/* Metric 2: Reading In-Progress */}
              <a
                href="#/library"
                className="group px-5 py-4 text-left bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-colors flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span>{lang === 'bn' ? 'পড়া চলমান' : 'Currently Reading'}</span>
                  <BookOpen className="w-3.5 h-3.5 text-[var(--brand)] opacity-75 group-hover:opacity-100 transition-opacity shrink-0" aria-hidden="true" />
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(readingCount)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {lang === 'bn' ? 'টি' : 'books'}
                  </span>
                </div>
              </a>

              {/* Metric 3: Bookmarks */}
              <a
                href="#/library"
                className="group px-5 py-4 text-left bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-colors flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span>{lang === 'bn' ? 'সংরক্ষিত বই' : 'Bookmarked'}</span>
                  <Bookmark className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 opacity-75 group-hover:opacity-100 transition-opacity shrink-0" aria-hidden="true" />
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(bookmarkCount ?? 0)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {lang === 'bn' ? 'টি' : 'saved'}
                  </span>
                </div>
              </a>

              {/* Metric 4: Book Requests */}
              <a
                href="#/demand"
                className="group px-5 py-4 text-left bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-colors flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span>{lang === 'bn' ? 'বইয়ের চাহিদা' : 'Book Requests'}</span>
                  <Layers className="w-3.5 h-3.5 text-[var(--vote)] opacity-75 group-hover:opacity-100 transition-opacity shrink-0" aria-hidden="true" />
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-2xl font-display font-bold text-[var(--ink)]">
                    {statsLoading ? '—' : formatNumber(requestCount ?? 0)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {lang === 'bn' ? 'টি' : 'requests'}
                  </span>
                </div>
              </a>
            </div>
          </section>

          {statsError && (
            <div className="px-4 py-3 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-xs text-[var(--danger)] flex items-center justify-between gap-3">
              <span>{statsError}</span>
              <button
                type="button"
                onClick={fetchStatsSummary}
                className="font-semibold underline hover:opacity-80 shrink-0 cursor-pointer"
              >
                {t.states.retry}
              </button>
            </div>
          )}

          {/* ================================================================= */}
          {/* 2. TWO-COLUMN DESKTOP WORKSPACE                                   */}
          {/* ================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

            {/* --------------------------------------------------------------- */}
            {/* LEFT MAIN COLUMN (lg:col-span-8)                                */}
            {/* --------------------------------------------------------------- */}
            <div className="lg:col-span-8 flex flex-col gap-6 min-w-0">

              {/* Staff Moderation Shortcut */}
              {isAdminOrMod && (
                <a
                  href="#/admin"
                  className="group px-5 py-4 rounded-xl border border-amber-500/30 bg-neutral-900 text-white dark:bg-[#17191D] flex items-center justify-between gap-4 hover:border-amber-400/60 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-bold font-display text-white group-hover:text-amber-300 transition-colors truncate">
                        {lang === 'bn' ? 'মডারেশন প্যানেল' : 'Moderation Console'}
                      </span>
                      <span className="text-xs text-neutral-400 truncate">
                        {lang === 'bn'
                          ? 'অপেক্ষমাণ বই ও ব্যবহারকারীর রিপোর্ট পর্যালোচনা করুন'
                          : 'Review pending submissions and community reports'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                    <span className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-300 whitespace-nowrap">
                      {formatNumber(pendingBooksCount)} {lang === 'bn' ? 'অপেক্ষমাণ' : 'pending'}
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                  </div>
                </a>
              )}

              {/* My Uploaded Volumes Ledger */}
              <section
                ref={uploadsSectionRef}
                aria-label="My Uploaded Books"
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden scroll-mt-20"
              >
                <div className="px-5 py-4 border-b border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-base sm:text-lg font-bold font-display text-[var(--ink)] tabular-nums">
                      {lang === 'bn' ? 'আমার আপলোডকৃত বই' : 'My Uploaded Books'}
                    </h2>
                    <span className="text-xs font-mono text-[var(--muted)] tabular-nums">
                      ({formatNumber(uploadCount ?? uploadedBooks.length)})
                    </span>
                  </div>

                  {/* Filter Tabs */}
                  <div
                    role="tablist"
                    aria-label={lang === 'bn' ? 'আপলোড ফিল্টার' : 'Filter uploads'}
                    className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] overflow-x-auto no-scrollbar text-xs w-fit max-w-full"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeUploadFilter === 'all'}
                      onClick={() => handleFilterChange('all')}
                      className={`min-h-[30px] px-3 py-1 rounded-md font-semibold transition-colors shrink-0 whitespace-nowrap tabular-nums cursor-pointer ${
                        activeUploadFilter === 'all'
                          ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {lang === 'bn' ? 'সব' : 'All'}
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeUploadFilter === 'approved'}
                      onClick={() => handleFilterChange('approved')}
                      className={`min-h-[30px] px-3 py-1 rounded-md font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                        activeUploadFilter === 'approved'
                          ? 'bg-[var(--surface)] text-[var(--ok)] shadow-2xs'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {lang === 'bn' ? 'অনুমোদিত' : 'Approved'}
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeUploadFilter === 'pending'}
                      onClick={() => handleFilterChange('pending')}
                      className={`min-h-[30px] px-3 py-1 rounded-md font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                        activeUploadFilter === 'pending'
                          ? 'bg-[var(--surface)] text-amber-700 dark:text-amber-400 shadow-2xs'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeUploadFilter === 'rejected'}
                      onClick={() => handleFilterChange('rejected')}
                      className={`min-h-[30px] px-3 py-1 rounded-md font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                        activeUploadFilter === 'rejected'
                          ? 'bg-[var(--surface)] text-[var(--danger)] shadow-2xs'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected'}
                    </button>
                  </div>
                </div>

                {/* Uploaded List Body */}
                {uploadsLoading ? (
                  <div className="p-5 relative animate-fade-in">
                    <div className="flex flex-col gap-3 opacity-35" aria-hidden="true">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-20 rounded-lg bg-[var(--surface-subtle)] shimmer-paper" />
                      ))}
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <BookOpeningLoader size="md" />
                    </div>
                  </div>
                ) : uploadedBooks.length === 0 ? (
                  <div className="p-10 text-center flex flex-col items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] flex items-center justify-center text-[var(--muted)]">
                      <BookOpen className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm text-[var(--muted)] max-w-sm">
                      {activeUploadFilter === 'all'
                        ? (lang === 'bn' ? 'আপনি এখনো কোনো বই আপলোড করেননি।' : 'You have not uploaded any books yet.')
                        : (lang === 'bn' ? 'এই ফিল্টারে কোনো বই পাওয়া যায়নি।' : 'No matching uploads in this status.')}
                    </p>
                    {activeUploadFilter === 'all' && (
                      <a
                        href="#/upload"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)] hover:underline mt-1"
                      >
                        <span>{lang === 'bn' ? 'প্রথম বই আপলোড করুন' : 'Upload your first book'}</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col">
                    <div className="divide-y divide-[var(--line-subtle)]">
                      {uploadedBooks.map((b) => (
                        <div
                          key={b.id}
                          className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/45 transition-colors"
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden shrink-0 border border-[var(--line)] book-spine-effect">
                              <BookCoverVisual book={b} size="sm" />
                            </div>

                            <div className="flex flex-col min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums flex-wrap">
                                {b.category && (
                                  <span className="text-[var(--brand)] font-semibold">{b.category}</span>
                                )}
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
                                {b.author && <span className="truncate max-w-[220px]">{b.author}</span>}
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

                              {b.status === 'rejected' && b.reject_reason && (
                                <div className="mt-2 px-3 py-2 rounded-lg border border-[var(--danger)]/20 bg-[var(--danger-bg)] text-xs text-[var(--danger)]">
                                  <span className="font-semibold">{lang === 'bn' ? 'কারণ: ' : 'Reason: '}</span>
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
                                {lang === 'bn' ? 'বইটি পড়ুন' : 'Read Book'}
                              </Button>
                            )}
                            {b.status === 'rejected' && (
                              <a
                                href="#/upload"
                                className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
                              >
                                {lang === 'bn' ? 'পুনরায় আপলোড' : 'Re-upload'}
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {(uploadsPage > 1 || uploadsHasMore) && (
                      <div className="px-5 py-4 border-t border-[var(--line-subtle)]">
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
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* My Collections / Somogro Quick Overview */}
              {(ownedCollections.length > 0 || savedCollectionsCount > 0) && (
                <section
                  aria-label={t.library.collections}
                  className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h2 className="text-base font-bold font-display text-[var(--ink)] truncate">
                        {lang === 'bn' ? 'আমার সমগ্র ও সংকলন' : 'My Collections & Somogro'}
                      </h2>
                      <span className="text-xs font-mono text-[var(--muted)] tabular-nums shrink-0">
                        ({formatNumber(ownedCollections.length)} · {formatNumber(savedCollectionsCount)} {lang === 'bn' ? 'সংরক্ষিত' : 'saved'})
                      </span>
                    </div>

                    <a
                      href="#/collections"
                      className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                    >
                      <span>{lang === 'bn' ? 'সব সমগ্র' : 'All Collections'}</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  {ownedCollections.length > 0 ? (
                    <div className="divide-y divide-[var(--line-subtle)]">
                      {ownedCollections.slice(0, 3).map((col) => (
                        <a
                          key={col.id}
                          href={`#/collection/${encodeURIComponent(col.slug || col.id)}`}
                          className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/50 transition-colors group"
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-bold font-display text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                              {col.name}
                            </span>
                            <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums mt-0.5">
                              <span>{formatNumber(col.book_count)} {lang === 'bn' ? 'টি বই' : 'books'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{col.is_public ? (lang === 'bn' ? 'পাবলিক' : 'Public') : (lang === 'bn' ? 'ব্যক্তিগত' : 'Private')}</span>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[var(--muted)] group-hover:translate-x-0.5 transition-transform shrink-0" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="px-5 py-4 text-xs text-[var(--muted)] flex items-center justify-between gap-3">
                      <span>
                        {lang === 'bn'
                          ? `আপনার ${formatNumber(savedCollectionsCount)}টি সংরক্ষিত সমগ্র রয়েছে।`
                          : `You have ${formatNumber(savedCollectionsCount)} saved collections in your library.`}
                      </span>
                      <a
                        href="#/library"
                        className="font-semibold text-[var(--brand)] hover:underline shrink-0"
                      >
                        {lang === 'bn' ? 'লাইব্রেরিতে দেখুন →' : 'View in Library →'}
                      </a>
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* --------------------------------------------------------------- */}
            {/* RIGHT UTILITY RAIL (lg:col-span-4)                              */}
            {/* --------------------------------------------------------------- */}
            <aside className="lg:col-span-4 flex flex-col gap-6">

              {/* Daily Quota Meter (when Worker returns quota) */}
              {quota && (
                <section
                  aria-label={lang === 'bn' ? 'দৈনিক ব্যবহারের সীমা' : 'Daily Activity Quota'}
                  className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                      {lang === 'bn' ? 'দৈনিক ব্যবহারের সীমা' : 'Daily Quota'}
                    </h2>
                    {quota.unlimited && (
                      <span className="text-[11px] font-semibold text-[var(--brand)]">
                        {lang === 'bn' ? 'আনলিমিটেড' : 'Unlimited'}
                      </span>
                    )}
                  </div>

                  <div className="p-5 flex flex-col gap-3.5 text-xs">
                    {[
                      {
                        label: lang === 'bn' ? 'ডাউনলোড' : 'Downloads',
                        used: quota.downloads.used,
                        limit: quota.downloads.limit,
                      },
                      {
                        label: lang === 'bn' ? 'পাঠক ভিউ' : 'Reader Views',
                        used: quota.views.used,
                        limit: quota.views.limit,
                      },
                      {
                        label: lang === 'bn' ? 'আপলোড' : 'Uploads',
                        used: quota.uploads.used,
                        limit: quota.uploads.limit,
                      },
                    ].map((row) => {
                      const pct =
                        quota.unlimited || row.limit <= 0
                          ? 0
                          : Math.min(100, Math.round((row.used / row.limit) * 100));
                      return (
                        <div key={row.label} className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between tabular-nums">
                            <span className="text-[var(--muted)] font-medium">{row.label}</span>
                            <span className="font-semibold text-[var(--ink)]">
                              {quota.unlimited
                                ? formatNumber(row.used)
                                : `${formatNumber(row.used)} / ${formatNumber(row.limit)}`}
                            </span>
                          </div>
                          {!quota.unlimited && row.limit > 0 && (
                            <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  pct >= 90 ? 'bg-[var(--danger)]' : 'bg-[var(--brand)]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Preferences Panel */}
              {renderPreferencesPanel()}

              {/* Account Actions Card */}
              <section
                aria-label={lang === 'bn' ? 'অ্যাকাউন্ট পরিচালনা' : 'Account Actions'}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[var(--line)]">
                  <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                    {lang === 'bn' ? 'অ্যাকাউন্ট' : 'Account'}
                  </h2>
                  {user.email && (
                    <p className="text-xs text-[var(--text-muted)] font-mono truncate mt-0.5">
                      {user.email}
                    </p>
                  )}
                </div>

                <div className="divide-y divide-[var(--line-subtle)]">
                  <button
                    type="button"
                    onClick={handleOpenNotifications}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/60 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[var(--ink)]">
                      <Bell className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                      <span>{lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}</span>
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      {unreadCount > 0 && (
                        <span className="text-xs font-bold text-[var(--brand)]">
                          {formatNumber(unreadCount)} {lang === 'bn' ? 'নতুন' : 'unread'}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(true)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/60 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[var(--ink)]">
                      <Pencil className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                      <span>{lang === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={signOut}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--danger-bg)] transition-colors text-[var(--danger)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      <span>{t.profile.logout}</span>
                    </span>
                  </button>
                </div>
              </section>
            </aside>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* EDIT PROFILE MODAL                                                    */}
      {/* ===================================================================== */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => !editLoading && setIsEditModalOpen(false)}
        title={lang === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
        maxWidth="md"
      >
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
          {editError && (
            <div className="p-3.5 rounded-lg border border-[var(--danger)]/20 bg-[var(--danger-bg)] text-xs text-[var(--danger)]">
              {editError}
            </div>
          )}

          {/* Avatar Upload Preview */}
          <div className="flex items-center gap-4 p-3.5 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)]">
            <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-[var(--line)] bg-[var(--surface)] shrink-0">
              {avatarPreviewUrl ? (
                <img src={avatarPreviewUrl} alt="Preview" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-[var(--brand)] text-[var(--brand-ink)] font-display font-bold text-xl flex items-center justify-center">
                  {initialLetter}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <span className="text-xs font-semibold text-[var(--ink)]">
                {lang === 'bn' ? 'প্রোফাইল ছবি' : 'Profile Photo'}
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
                  icon={<Camera className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {lang === 'bn' ? 'ছবি নির্বাচন' : 'Change Photo'}
                </Button>
              </div>
            </div>
          </div>

          {/* Banner Upload Preview */}
          <div className="flex flex-col gap-2.5 p-3.5 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink)]">
                {lang === 'bn' ? 'কভার ব্যানার' : 'Cover Banner'}
              </span>
              {activeBanner && (
                <button
                  type="button"
                  onClick={handleRemoveBanner}
                  className="text-xs text-[var(--danger)] hover:underline flex items-center gap-1 font-medium cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{lang === 'bn' ? 'মুছে ফেলুন' : 'Remove'}</span>
                </button>
              )}
            </div>

            <div className="relative w-full h-24 rounded-lg overflow-hidden border border-[var(--line)] bg-gradient-to-r from-[#0F5E54] via-[#13544B] to-[#072B26]">
              {activeBanner && (
                <img
                  src={activeBanner}
                  alt="Banner Preview"
                  className="w-full h-full object-cover"
                />
              )}
            </div>

            <div className="flex justify-end pt-0.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => bannerFileInputRef.current?.click()}
                icon={<ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {lang === 'bn' ? 'কভার আপলোড' : 'Upload Cover'}
              </Button>
            </div>
          </div>

          <Input
            label={lang === 'bn' ? 'প্রদর্শন নাম' : 'Display Name'}
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            required
            maxLength={50}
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
            maxLength={300}
            rows={3}
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsEditModalOpen(false)}
              disabled={editLoading}
            >
              {t.states.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={editLoading}
              disabled={editLoading}
            >
              {t.states.save}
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

      {/* ===================================================================== */}
      {/* NOTIFICATIONS MODAL                                                   */}
      {/* ===================================================================== */}
      <Modal
        isOpen={isNotifModalOpen}
        onClose={() => setIsNotifModalOpen(false)}
        title={lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}
        maxWidth="md"
      >
        <div className="flex flex-col gap-4 max-h-[60vh] overflow-y-auto">
          {notifications.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleMarkAllNotificationsRead}
                className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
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
                  className={`p-3.5 rounded-lg border text-xs sm:text-sm flex flex-col gap-1 transition-colors ${
                    n.is_read
                      ? 'bg-[var(--surface-subtle)]/75 border-[var(--line)] opacity-80'
                      : 'bg-[var(--surface)] border-[var(--brand)]/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">{n.title}</span>
                    <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums shrink-0">
                      {formatDate(n.created_at)}
                    </span>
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
