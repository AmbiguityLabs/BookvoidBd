/**
 * e-bookBd - YouTube-Style Channel Profile Screen
 * Clean channel banner, avatar + handle identity header, sticky desktop tab bar
 * (Home / Books / Playlists / About / Settings), and full account/preferences studio.
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Bell,
  Bookmark,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  ListVideo,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
  User as UserIcon,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { AnimatedIcon, type IconMotion } from '../ui/AnimatedIcon';
import {
  CreatorHeroCard,
  buildCreatorBadges,
  type CreatorMenuOption,
} from '../ui/CreatorHeroCard';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useTheme } from '../../context/ThemeContext';
import {
  supabase,
  getUserUploadedBooks,
  getUserStatsSummary,
  getPublicUploaderStats,
  getUserNotifications,
  markAllNotificationsRead,
} from '../../api/supabase';
import { emitBooksChanged, invalidate, userCacheKey } from '../../api/cache';
import { getMyQuota, setBookVisibility, deleteOwnBook } from '../../api/worker';
import {
  getMyCollections,
  createCollection,
  updateCollection,
  deleteCollection,
  reorderProfileCollections,
} from '../../api/collections';
import { Modal } from '../ui/Modal';
import { ConfirmWarningModal, useDoubleClickConfirm } from '../ui/ConfirmWarningModal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Switch } from '../ui/Switch';
import { Pagination } from '../ui/Pagination';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { BookCoverVisual } from '../ui/BookCard';
import { CollectionCard } from '../ui/CollectionCard';
import { CollectionFormModal } from '../ui/CollectionFormModal';
import { BooklistGuideModal } from '../ui/BooklistGuideModal';
import { BookOpeningLoader } from '../ui/BookOpeningLoader';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import type { ImageEditorResult } from '../../utils/image';
import type {
  Book,
  BookCollection,
  CollectionAccentTone,
  CollectionKind,
  UserQuota,
} from '../../types';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { clearPdfCacheForBook } from '../../utils/pdfCache';

const UPLOADS_PAGE_SIZE = 12;
const NOTIFS_PAGE_SIZE = 15;

type ChannelTab = 'home' | 'books' | 'playlists' | 'about' | 'settings';
type UploadFilter = 'all' | 'approved' | 'pending' | 'rejected';
type UploadSort = 'newest' | 'downloads';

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

  const { t, lang, setLang, formatNumber, formatDate, formatFileSize } = useI18n();
  const {
    themeMode,
    setThemeMode,
    bengaliDigits,
    toggleBengaliDigits,
    palette,
    setPalette,
  } = useTheme();

  // Channel Tab
  const [channelTab, setChannelTab] = useState<ChannelTab>('home');
  const [guestIntroOpen, setGuestIntroOpen] = useState(false);

  // Statistics State
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [uploadCount, setUploadCount] = useState<number | null>(null);
  const [totalChannelDownloads, setTotalChannelDownloads] = useState<number>(0);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [requestCount, setRequestCount] = useState<number | null>(null);
  const [pendingBooksCount, setPendingBooksCount] = useState<number>(0);
  const [readingCount, setReadingCount] = useState<number>(0);

  // Worker Daily Quota & Collections
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [ownedCollections, setOwnedCollections] = useState<BookCollection[]>([]);
  const [savedCollections, setSavedCollections] = useState<BookCollection[]>([]);
  const [isCollectionFormOpen, setIsCollectionFormOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<BookCollection | null>(null);
  const [deletingCollection, setDeletingCollection] = useState<BookCollection | null>(null);
  const [deleteCollectionInProgress, setDeleteCollectionInProgress] = useState(false);
  const [isBooklistGuideOpen, setIsBooklistGuideOpen] = useState(false);
  const [collectionBusyId, setCollectionBusyId] = useState<string | null>(null);

  // Uploaded Books (Books Tab + Home Shelves)
  const [uploadedBooks, setUploadedBooks] = useState<Book[]>([]);
  const [spotlightBook, setSpotlightBook] = useState<Book | null>(null);
  const [activeUploadFilter, setActiveUploadFilter] = useState<UploadFilter>('all');
  const [uploadSort, setUploadSort] = useState<UploadSort>('newest');
  const [bookSearch, setBookSearch] = useState('');
  const [uploadsPage, setUploadsPage] = useState(1);
  const [uploadsHasMore, setUploadsHasMore] = useState(false);
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const [visibilityUpdatingId, setVisibilityUpdatingId] = useState<string | null>(null);
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);
  const [pendingBookVisibility, setPendingBookVisibility] = useState<Book | null>(null);
  const [pendingCollVisibility, setPendingCollVisibility] = useState<BookCollection | null>(null);
  const [pendingCollVisibilityEdit, setPendingCollVisibilityEdit] = useState<{
    collection: BookCollection;
    values: {
      name: string;
      author_focus: string;
      description: string;
      kind: CollectionKind;
      accent_tone: CollectionAccentTone;
      is_public: boolean;
    };
  } | null>(null);
  const [collVisibilityEditBusy, setCollVisibilityEditBusy] = useState(false);
  const [pendingRemoveBanner, setPendingRemoveBanner] = useState(false);
  const [removeBannerBusy, setRemoveBannerBusy] = useState(false);
  const [pendingRemoveAuthorPhoto, setPendingRemoveAuthorPhoto] = useState(false);
  const [pendingSignOut, setPendingSignOut] = useState(false);
  const {
    isArmed,
    trigger: triggerDouble,
    onDoubleClick: onDoubleTrigger,
  } = useDoubleClickConfirm();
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
  const [authorPhotoFile, setAuthorPhotoFile] = useState<File | null>(null);
  const [authorPhotoSource, setAuthorPhotoSource] = useState<File | null>(null);
  const [authorPhotoPreviewUrl, setAuthorPhotoPreviewUrl] = useState<string | null>(null);
  const [editUseAvatarAsAuthor, setEditUseAvatarAsAuthor] = useState<boolean>(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [feedbackToast, showFeedbackToast] = useToast(3000);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);
  const authorPhotoInputRef = useRef<HTMLInputElement>(null);

  // Image fallback
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const activeBanner = bannerPreviewUrl || user?.banner_url || user?.preferences?.banner_url || null;

  const uid = user?.id;
  const userRole = user?.role;
  const langRef = useRef(lang);
  langRef.current = lang;
  const statsSeqRef = useRef(0);
  const collsSeqRef = useRef(0);
  const uploadsSeqRef = useRef(0);

  // Fetch cached user statistics summary + channel total downloads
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
      const [summary, pubStats] = await Promise.all([
        getUserStatsSummary(uid, isStaff),
        getPublicUploaderStats(uid),
      ]);
      if (seq !== statsSeqRef.current) return;
      setUploadCount(summary.uploadCount);
      setTotalChannelDownloads(pubStats.totalDownloads || 0);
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
      setStatsError(langRef.current === 'bn' ? 'পরিসংখ্যান লোড করতে সমস্যা হয়েছে।' : 'Could not load channel stats.');
    } finally {
      if (seq === statsSeqRef.current) setStatsLoading(false);
    }
  }, [authLoading, uid, userRole]);

  // Fetch user's owned and saved collections
  const fetchCollectionsSummary = useCallback(async () => {
    if (authLoading) return;
    const seq = ++collsSeqRef.current;
    if (!uid) {
      setOwnedCollections([]);
      setSavedCollections([]);
      return;
    }
    try {
      const res = await getMyCollections(uid);
      if (seq !== collsSeqRef.current) return;
      setOwnedCollections(res.owned);
      setSavedCollections(res.saved);
    } catch {
      if (seq === collsSeqRef.current) {
        setOwnedCollections([]);
        setSavedCollections([]);
      }
    }
  }, [authLoading, uid]);

  // Fetch live daily quota from Worker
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
      setSpotlightBook(null);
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
      const sliced = rows.slice(0, UPLOADS_PAGE_SIZE);
      setUploadedBooks(sliced);
      setUploadsHasMore(rows.length > UPLOADS_PAGE_SIZE);

      // Keep top-downloaded approved book as Channel Spotlight when on 'all' page 1
      if (activeUploadFilter === 'all' && uploadsPage === 1) {
        const approved = sliced.filter((b) => b.status === 'approved');
        const best =
          approved.slice().sort((a, b) => (b.download_count || 0) - (a.download_count || 0))[0] ||
          sliced[0] ||
          null;
        setSpotlightBook(best);
      }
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
      setAuthorPhotoPreviewUrl(user.preferences?.author_photo_url || null);
      setEditUseAvatarAsAuthor(Boolean(user.preferences?.use_avatar_as_author));
      setImgLoadFailed(false);
    }
  }, [user]);

  // Filtered & sorted channel uploads view
  const displayedUploads = useMemo(() => {
    let list = uploadedBooks.slice();
    const q = bookSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (b) =>
          (b.title || '').toLowerCase().includes(q) ||
          (b.author || '').toLowerCase().includes(q) ||
          (b.category || '').toLowerCase().includes(q)
      );
    }
    if (uploadSort === 'downloads') {
      list.sort((a, b) => (b.download_count || 0) - (a.download_count || 0));
    }
    return list;
  }, [uploadedBooks, bookSearch, uploadSort]);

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

  // Avatar & Banner handlers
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
        } catch {}

        await refreshProfile();
        showFeedbackToast(lang === 'bn' ? 'চ্যানেল ব্যানার আপডেট হয়েছে।' : 'Channel banner updated.');
      } catch (err: any) {
        console.warn('Banner auto-save error:', err);
        showFeedbackToast(lang === 'bn' ? 'ব্যানার সংরক্ষণ ব্যর্থ হয়েছে।' : 'Could not save banner.');
      }
    }
  };

  const handleRemoveBanner = async () => {
    setRemoveBannerBusy(true);
    try {
      if (bannerPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(bannerPreviewUrl);
      setBannerFile(null);
      setBannerPreviewUrl(null);

      if (!isEditModalOpen && user) {
        const newPrefs = { ...(user.preferences || {}), banner_url: null };
        await updatePreferences(newPrefs);
        try {
          await supabase
            .from('profiles')
            .update({ banner_url: null, preferences: newPrefs })
            .eq('id', user.id);
        } catch {}
        await refreshProfile();
        showFeedbackToast(lang === 'bn' ? 'ডিফল্ট ব্যানার সক্রিয় করা হয়েছে।' : 'Default banner restored.');
      }
      setPendingRemoveBanner(false);
    } catch (err) {
      console.warn('Remove banner error:', err);
    } finally {
      setRemoveBannerBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const trimmedName = editDisplayName.trim();
    const cleanUsername = editUsername.trim().toLowerCase();
    const trimmedBio = editBio.trim();

    if (!trimmedName) {
      setEditError(lang === 'bn' ? 'প্রদর্শন নাম খালি রাখা যাবে না।' : 'Channel Name cannot be empty.');
      return;
    }
    if (trimmedName.length < 2 || trimmedName.length > 50) {
      setEditError(lang === 'bn' ? 'প্রদর্শন নাম ২ থেকে ৫০ অক্ষরের মধ্যে হতে হবে।' : 'Name must be between 2 and 50 characters.');
      return;
    }
    if (trimmedBio.length > 300) {
      setEditError(lang === 'bn' ? 'পরিচিতি সর্বোচ্চ ৩০০ অক্ষরের হতে পারবে।' : 'Description cannot exceed 300 characters.');
      return;
    }
    if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
      setEditError(
        lang === 'bn'
          ? 'হ্যান্ডেল ৩ থেকে ৩০ অক্ষরের হতে হবে (ছোট ইংরেজি অক্ষর, সংখ্যা ও _)।'
          : 'Handle must be 3-30 lowercase characters (a-z, 0-9, _).'
      );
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

        if (!bannerUploadErr) {
          const { data: bannerUrlData } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);
          finalBannerUrl = bannerUrlData.publicUrl;
        }
      } else if (bannerPreviewUrl === null) {
        finalBannerUrl = null;
      }

      let finalAuthorPhotoUrl = user.preferences?.author_photo_url || null;

      if (authorPhotoFile) {
        const fileExt = authorPhotoFile.name.split('.').pop() || 'webp';
        const fileName = `author_${Date.now()}.${fileExt}`;
        const filePath = `${user.id}/${fileName}`;

        const { error: authorPhotoErr } = await supabase.storage
          .from('avatars')
          .upload(filePath, authorPhotoFile, { upsert: true, cacheControl: '31536000', contentType: authorPhotoFile.type });

        if (!authorPhotoErr) {
          const { data: authorUrlData } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);
          finalAuthorPhotoUrl = authorUrlData.publicUrl;
        }
      } else if (authorPhotoPreviewUrl === null) {
        finalAuthorPhotoUrl = null;
      }

      const updatedPrefs = {
        ...(user.preferences || {}),
        banner_url: finalBannerUrl,
        author_photo_url: finalAuthorPhotoUrl,
        use_avatar_as_author: editUseAvatarAsAuthor,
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
            throw new Error(
              lang === 'bn'
                ? 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হয়েছে, অন্য একটি বেছে নিন।'
                : 'This handle is already taken. Please choose another.'
            );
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

      invalidate('profile:');
      invalidate(userCacheKey(user.id, 'profile'));
      invalidate('collections:owner:');
      invalidate('authors:');
      await refreshProfile();
      setAuthorPhotoFile(null);
      setIsEditModalOpen(false);
      showFeedbackToast(lang === 'bn' ? 'চ্যানেল প্রোফাইল আপডেট হয়েছে।' : 'Channel profile updated.');
    } catch (err: any) {
      setEditError(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'সংরক্ষণ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Could not save changes.'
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

  const handleConfirmToggleVisibility = async () => {
    const book = pendingBookVisibility;
    if (!book || !token || visibilityUpdatingId) return;
    const nextPrivate = !book.is_private;
    setVisibilityUpdatingId(book.id);
    try {
      const res = await setBookVisibility(book.id, nextPrivate, token);
      const resolvedPrivate = typeof res?.is_private === 'boolean' ? res.is_private : nextPrivate;
      setUploadedBooks((prev) =>
        prev.map((item) => (item.id === book.id ? { ...item, is_private: resolvedPrivate } : item))
      );
      setSpotlightBook((prev) =>
        prev && prev.id === book.id ? { ...prev, is_private: resolvedPrivate } : prev
      );
      setPendingBookVisibility(null);
      showFeedbackToast(
        resolvedPrivate
          ? lang === 'bn'
            ? `"${book.title}" ব্যক্তিগত করা হয়েছে।`
            : `"${book.title}" is now private.`
          : lang === 'bn'
          ? `"${book.title}" সবার জন্য উন্মুক্ত করা হয়েছে।`
          : `"${book.title}" is now public.`
      );
      emitBooksChanged();
    } catch (err: any) {
      showFeedbackToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'দৃশ্যমানতা পরিবর্তন করা যায়নি।' : 'Could not update visibility.'
        )
      );
    } finally {
      setVisibilityUpdatingId(null);
    }
  };

  const handleConfirmDeleteOwnBook = async () => {
    if (!token || !deletingBook || deleteInProgress) return;
    const target = deletingBook;
    setDeleteInProgress(true);
    try {
      const res = await deleteOwnBook(target.id, token);
      if (res && res.deleted === false) {
        throw new Error('Delete did not complete.');
      }
      setUploadedBooks((prev) => prev.filter((item) => item.id !== target.id));
      setSpotlightBook((prev) => (prev && prev.id === target.id ? null : prev));
      setUploadCount((prev) => (prev !== null ? Math.max(0, prev - 1) : prev));
      await clearPdfCacheForBook(target.id, target.sha256);
      setDeletingBook(null);
      showFeedbackToast(
        lang === 'bn'
          ? `"${target.title}" স্থায়ীভাবে মুছে ফেলা হয়েছে।`
          : `"${target.title}" was permanently deleted.`
      );
      emitBooksChanged();
    } catch (err: any) {
      showFeedbackToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'বইটি স্থায়ীভাবে মোছা যায়নি।' : 'Could not permanently delete book.'
        )
      );
    } finally {
      setDeleteInProgress(false);
    }
  };

  const sortProfileOwnedCollections = useCallback((rows: BookCollection[]) => {
    return [...rows].sort((a, b) => {
      const pinDiff = (b.profile_pinned ? 1 : 0) - (a.profile_pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      const ordA = typeof a.profile_order === 'number' ? a.profile_order : 0;
      const ordB = typeof b.profile_order === 'number' ? b.profile_order : 0;
      if (ordA !== ordB) return ordA - ordB;
      return (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || '');
    });
  }, []);

  const handleSaveCollectionForm = async (values: {
    name: string;
    author_focus: string;
    description: string;
    kind: CollectionKind;
    accent_tone: CollectionAccentTone;
    is_public: boolean;
  }) => {
    if (!user) return;
    if (editingCollection) {
      if (editingCollection.is_public !== values.is_public) {
        setPendingCollVisibilityEdit({ collection: editingCollection, values });
        return;
      }
      const updated = await updateCollection(editingCollection.id, user.id, values);
      setOwnedCollections((prev) =>
        sortProfileOwnedCollections(
          prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
        )
      );
      showFeedbackToast(lang === 'bn' ? 'বুকলিস্ট আপডেট করা হয়েছে!' : 'Booklist updated!');
    } else {
      const created = await createCollection(user.id, values);
      setOwnedCollections((prev) => sortProfileOwnedCollections([created, ...prev]));
      showFeedbackToast(lang === 'bn' ? 'নতুন বুকলিস্ট তৈরি হয়েছে!' : 'New booklist created!');
    }
    setEditingCollection(null);
    void fetchCollectionsSummary();
  };

  const handleConfirmCollVisibilityEdit = async () => {
    if (!user || !pendingCollVisibilityEdit || collVisibilityEditBusy) return;
    setCollVisibilityEditBusy(true);
    try {
      const { collection, values } = pendingCollVisibilityEdit;
      const updated = await updateCollection(collection.id, user.id, values);
      setOwnedCollections((prev) =>
        sortProfileOwnedCollections(
          prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
        )
      );
      setPendingCollVisibilityEdit(null);
      setEditingCollection(null);
      showFeedbackToast(lang === 'bn' ? 'বুকলিস্ট আপডেট করা হয়েছে!' : 'Booklist updated!');
      void fetchCollectionsSummary();
    } catch (err: any) {
      showFeedbackToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setCollVisibilityEditBusy(false);
    }
  };

  const handleToggleCollectionPin = async (coll: BookCollection) => {
    if (!user || collectionBusyId) return;
    const nextPinned = !coll.profile_pinned;
    setCollectionBusyId(coll.id);
    try {
      const updated = await updateCollection(coll.id, user.id, { profile_pinned: nextPinned });
      setOwnedCollections((prev) =>
        sortProfileOwnedCollections(
          prev.map((c) => (c.id === coll.id ? { ...c, ...updated, profile_pinned: nextPinned } : c))
        )
      );
      showFeedbackToast(
        nextPinned
          ? lang === 'bn'
            ? `"${coll.name}" প্রোফাইলে পিন করা হয়েছে।`
            : `"${coll.name}" pinned to your profile.`
          : lang === 'bn'
          ? `"${coll.name}" আনপিন করা হয়েছে।`
          : `"${coll.name}" unpinned from profile.`
      );
    } catch (err: any) {
      showFeedbackToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setCollectionBusyId(null);
    }
  };

  const handleConfirmToggleCollectionVisibility = async () => {
    const coll = pendingCollVisibility;
    if (!coll || !user || collectionBusyId) return;
    const nextPublic = !coll.is_public;
    setCollectionBusyId(coll.id);
    try {
      const updated = await updateCollection(coll.id, user.id, { is_public: nextPublic });
      setOwnedCollections((prev) =>
        prev.map((c) => (c.id === coll.id ? { ...c, ...updated, is_public: nextPublic } : c))
      );
      setPendingCollVisibility(null);
      showFeedbackToast(
        nextPublic
          ? lang === 'bn'
            ? `"${coll.name}" সবার জন্য পাবলিক করা হয়েছে।`
            : `"${coll.name}" is now public on your profile.`
          : lang === 'bn'
          ? `"${coll.name}" প্রাইভেট করা হয়েছে।`
          : `"${coll.name}" is now private.`
      );
    } catch (err: any) {
      showFeedbackToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setCollectionBusyId(null);
    }
  };

  const handleMoveCollectionOrder = async (index: number, delta: -1 | 1) => {
    if (!user || collectionBusyId) return;
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= ownedCollections.length) return;
    const previous = ownedCollections;
    const reordered = [...ownedCollections];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIndex, 0, moved);
    const withOrder = reordered.map((c, idx) => ({ ...c, profile_order: idx + 1 }));
    setOwnedCollections(withOrder);
    setCollectionBusyId(moved.id);
    try {
      await reorderProfileCollections(
        user.id,
        withOrder.map((c) => c.id)
      );
      showFeedbackToast(lang === 'bn' ? 'প্রোফাইল ক্রম সংরক্ষিত হয়েছে।' : 'Profile order saved.');
    } catch (err: any) {
      setOwnedCollections(previous);
      showFeedbackToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setCollectionBusyId(null);
    }
  };

  const handleConfirmDeleteCollection = async () => {
    if (!user || !deletingCollection || deleteCollectionInProgress) return;
    const target = deletingCollection;
    setDeleteCollectionInProgress(true);
    try {
      await deleteCollection(target.id, user.id);
      setOwnedCollections((prev) => prev.filter((c) => c.id !== target.id));
      setDeletingCollection(null);
      showFeedbackToast(
        lang === 'bn' ? `"${target.name}" মুছে ফেলা হয়েছে।` : `"${target.name}" deleted.`
      );
    } catch (err: any) {
      showFeedbackToast(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setDeleteCollectionInProgress(false);
    }
  };

  const handleFilterChange = (nextFilter: UploadFilter) => {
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
    { id: 'teal', label: lang === 'bn' ? 'বন-টিয়াল' : 'Forest Teal', swatch: '#0F5E54' },
    { id: 'indigo', label: lang === 'bn' ? 'ইন্ডিগো' : 'Indigo', swatch: '#364FC7' },
    { id: 'crimson', label: lang === 'bn' ? 'ক্রিমসন' : 'Crimson', swatch: '#9F1239' },
    { id: 'amber', label: lang === 'bn' ? 'অ্যাম্বার' : 'Amber', swatch: '#B45309' },
  ];

  const renderPreferencesPanel = () => (
    <section
      aria-label={t.profile.preferences}
      className="flex flex-col"
    >
      <div className="pb-3 border-b border-[var(--line-subtle)] flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold font-display text-[var(--ink)]">
          {lang === 'bn' ? 'পঠন ও ইন্টারফেস' : 'Reading & Appearance'}
        </h2>
      </div>

      <div className="divide-y divide-[var(--line-subtle)]">
        {/* Language */}
        <div className="py-3.5 flex items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium text-[var(--ink)]">
            {t.profile.language}
          </span>

          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] text-xs font-medium shrink-0">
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
        <div className="py-3.5 flex items-center justify-between gap-3 flex-wrap">
          <span className="text-xs sm:text-sm font-medium text-[var(--ink)]">
            {t.profile.themeMode}
          </span>

          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] text-xs font-medium shrink-0 max-w-full">
            <button
              type="button"
              onClick={() => setThemeMode('system')}
              className={`group inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                themeMode === 'system'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <AnimatedIcon icon={Monitor} motion="pop" hoverOnly className="w-3.5 h-3.5" />
              <span>{t.profile.systemTheme}</span>
            </button>
            <button
              type="button"
              onClick={() => setThemeMode('light')}
              className={`group inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                themeMode === 'light'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <AnimatedIcon icon={Sun} motion="pulse" hoverOnly className="w-3.5 h-3.5" />
              <span>{t.profile.lightTheme}</span>
            </button>
            <button
              type="button"
              onClick={() => setThemeMode('dark')}
              className={`group inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                themeMode === 'dark'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <AnimatedIcon icon={Moon} motion="sway" hoverOnly className="w-3.5 h-3.5" />
              <span>{t.profile.darkTheme}</span>
            </button>
          </div>
        </div>

        {/* Brand Palette */}
        <div className="py-4 flex flex-col gap-3">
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
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                    active
                      ? 'bg-[var(--brand-50)] text-[var(--brand)] border-[var(--brand)]/40 font-semibold'
                      : 'bg-[var(--surface-subtle)]/70 border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: p.swatch }}
                    />
                    <span className="truncate">{p.label}</span>
                  </span>
                  {active && <AnimatedIcon icon={Check} motion="pop" className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bengali Numerals */}
        {lang === 'bn' && (
          <div className="py-2">
            <Switch
              label={t.profile.bengaliDigits}
              description={lang === 'bn' ? 'সংখ্যা ও তারিখ বাংলা অঙ্কে দেখুন' : 'Display counts and dates in Bengali numerals'}
              checked={bengaliDigits}
              onChange={() => toggleBengaliDigits()}
            />
          </div>
        )}

        {/* PWA Install Row */}
        <PWAInstallButton variant="card" />
      </div>
    </section>
  );

  const channelTabs: Array<{
    id: ChannelTab;
    label: string;
    icon: LucideIcon;
    motion: IconMotion;
    count?: number;
  }> = [
    { id: 'home', label: t.profile.tabHome, icon: Home, motion: 'pop' },
    { id: 'books', label: t.profile.tabBooks, icon: BookOpen, motion: 'flutter', count: uploadCount ?? undefined },
    {
      id: 'playlists',
      label: t.profile.tabPlaylists,
      icon: ListVideo,
      motion: 'float',
      count: ownedCollections.length + savedCollections.length || undefined,
    },
    { id: 'about', label: t.profile.tabAbout, icon: Info, motion: 'pulse' },
    { id: 'settings', label: t.profile.tabSettings, icon: Settings, motion: 'wiggle' },
  ];

  const totalPlaylistCount = ownedCollections.length + savedCollections.length;

  const handleShareProfile = async () => {
    const publicKey = user?.username || user?.id || '';
    const shareUrl = publicKey
      ? `${window.location.origin}${window.location.pathname}#/u/${encodeURIComponent(publicKey)}`
      : `${window.location.origin}${window.location.pathname}#/profile`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${user?.display_name || user?.username || 'Reader'} — ${t.app.name}`,
          text: user?.bio || t.app.tagline,
          url: shareUrl,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard?.writeText(shareUrl);
      showFeedbackToast(t.profile.linkCopied);
    } catch {
      showFeedbackToast(t.profile.linkCopied);
    }
  };

  const profileMenuOptions: CreatorMenuOption[] = user
    ? [
        {
          label: lang === 'bn' ? 'পাবলিক প্রোফাইল দেখুন' : 'View public profile',
          icon: ExternalLink,
          onClick: () => {
            window.location.hash = `#/u/${encodeURIComponent(user.username || user.id)}`;
          },
        },
        {
          label: t.profile.customizeChannel,
          icon: Pencil,
          onClick: () => setIsEditModalOpen(true),
        },
        {
          label: lang === 'bn' ? 'ব্যানার পরিবর্তন' : 'Change banner',
          icon: Camera,
          onClick: () => bannerFileInputRef.current?.click(),
        },
        ...(activeBanner
          ? [
              {
                label: lang === 'bn' ? 'ডিফল্ট ব্যানারে ফিরুন' : 'Reset banner',
                icon: Trash2,
                onClick: () => setPendingRemoveBanner(true),
              },
            ]
          : []),
        ...(isAdminOrMod
          ? [
              {
                label: `${lang === 'bn' ? 'মডারেশন' : 'Moderation'} (${formatNumber(pendingBooksCount)})`,
                icon: ShieldCheck,
                onClick: () => {
                  window.location.hash = '#/admin';
                },
              },
            ]
          : []),
        {
          label: t.profile.logout,
          icon: LogOut,
          onClick: () => setPendingSignOut(true),
          danger: true,
        },
      ]
    : [];

  const profileBadges = buildCreatorBadges({
    booksCount: uploadCount ?? uploadedBooks.length,
    downloadsCount: totalChannelDownloads,
    bookmarksCount: bookmarkCount ?? 0,
    playlistsCount: totalPlaylistCount,
    isStaff: isAdminOrMod,
    lang,
  });

  return (
    <div className="w-full min-w-0 max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-28 sm:pb-16 flex flex-col gap-6">
      {/* Feedback Toast Notification */}
      {feedbackToast && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated flex items-center gap-2.5 animate-toast-in"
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start max-w-4xl mx-auto w-full my-2 min-w-0">
          <section className="lg:col-span-7 min-w-0 py-4 sm:py-6 flex flex-col items-start text-left gap-5">
            <AnimatedIcon icon={UserIcon} motion="pop" className="w-8 h-8 text-[var(--brand)]" />

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-bold font-display text-[var(--ink)] tracking-tight">
                  {lang === 'bn' ? 'আপনার পাঠক চ্যানেলে প্রবেশ করুন' : 'Sign in to your reader channel'}
                </h1>
                <button
                  type="button"
                  onClick={() => setGuestIntroOpen((prev) => !prev)}
                  aria-expanded={guestIntroOpen}
                  aria-label={lang === 'bn' ? 'বিস্তারিত' : 'Details'}
                  className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                    guestIntroOpen
                      ? 'text-[var(--brand)] bg-[var(--brand)]/10'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Info className="w-4 h-4" />
                </button>
              </div>
              {guestIntroOpen && (
                <p className="text-sm text-[var(--muted)] leading-relaxed animate-fade-in">
                  {lang === 'bn'
                    ? 'আপনার আপলোড করা বই, পঠন অগ্রগতি, সংরক্ষিত বুকলিস্ট এবং চ্যানেল প্রোফাইল এক জায়গায় সাজান।'
                    : 'Curate your uploaded books, booklist playlists, reading history, and public reader channel in one place.'}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="primary" size="md" onClick={() => openAuthModal('signin')}>
                {t.profile.login}
              </Button>
              <Button variant="secondary" size="md" onClick={() => openAuthModal('signup')}>
                {lang === 'bn' ? 'নতুন অ্যাকাউন্ট খুলুন' : 'Create Account'}
              </Button>
            </div>
          </section>

          <div className="lg:col-span-5 min-w-0 w-full">{renderPreferencesPanel()}</div>
        </div>
      ) : (
        <>
          <input
            type="file"
            ref={bannerFileInputRef}
            accept="image/png,image/jpeg,image/webp"
            onChange={handleBannerFileChange}
            className="hidden"
          />

          {/* ================================================================= */}
          {/* CREATOR HERO CARD + TOP HORIZONTAL TABS (Reference Layout)        */}
          {/* ================================================================= */}
          <CreatorHeroCard
            compact={channelTab !== 'home'}
            tabs={channelTabs.map((tab) => ({
              id: tab.id,
              label: tab.id === 'home' ? t.profile.overview : tab.label,
              icon: tab.icon,
              count: tab.count,
            }))}
            activeTabId={channelTab}
            onSelectTab={(id) => {
              setChannelTab(id as ChannelTab);
              if (window.scrollY > 120) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            bannerUrl={activeBanner}
            backdropCoverUrls={uploadedBooks.map((b) => b.cover_url)}
            avatarUrl={imgLoadFailed ? null : user.avatar_url}
            avatarFallbackLetter={initialLetter}
            onEditAvatar={() => setIsEditModalOpen(true)}
            editAvatarTitle={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন' : 'Change profile photo'}
            onShare={handleShareProfile}
            shareLabel={t.profile.shareProfile}
            menuOptions={profileMenuOptions}
            rankBadgeText={roleLabel}
            rankBadgeIcon={isAdminOrMod ? ShieldCheck : Award}
            displayName={user.display_name || user.username}
            verified={isAdminOrMod}
            verifiedTitle={roleLabel}
            handleText={`@${user.username}`}
            subtitle={user.created_at ? t.profile.joinedOn(formatDate(user.created_at)) : undefined}
            bio={user.bio || undefined}
            primaryAction={{
              label: t.profile.customizeChannel,
              icon: Pencil,
              onClick: () => setIsEditModalOpen(true),
            }}
            sideAction={{
              icon: Bell,
              label: lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications',
              onClick: handleOpenNotifications,
              badgeCount: unreadCount,
            }}
            secondaryLeftAction={{
              label: t.profile.manageBooks,
              icon: Upload,
              href: '#/upload',
            }}
            secondaryRightAction={
              isAdminOrMod
                ? {
                    label: `${lang === 'bn' ? 'মডারেশন' : 'Moderation'} (${formatNumber(pendingBooksCount)})`,
                    icon: ShieldCheck,
                    href: '#/admin',
                  }
                : {
                    label: t.profile.myLibrary,
                    icon: BookOpen,
                    href: '#/library',
                  }
            }
            stats={[
              {
                label: t.profile.statBooks,
                value: statsLoading ? '—' : formatNumber(uploadCount ?? 0),
                icon: BookOpen,
                onClick: () => {
                  setChannelTab('books');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                },
              },
              {
                label: t.profile.statDownloads,
                value: statsLoading ? '—' : formatNumber(totalChannelDownloads),
                icon: Download,
                onClick: () => {
                  setChannelTab('about');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                },
              },
              {
                label: t.profile.statBookmarks,
                value: statsLoading ? '—' : formatNumber(bookmarkCount ?? 0),
                icon: Bookmark,
              },
              {
                label: t.profile.statReading,
                value: statsLoading ? '—' : formatNumber(readingCount),
                icon: TrendingUp,
              },
            ]}
            badges={profileBadges}
            badgesTitle={t.profile.badgesTitle}
            showAllLabel={(n) => t.profile.showAllBadges(formatNumber(n))}
            hideBadgesLabel={t.profile.hideBadges}
            footerSlot={
              statsError ? (
                <div className="mt-2 px-4 py-3 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-xs text-[var(--danger)] flex items-center justify-between gap-3">
                  <span>{statsError}</span>
                  <button
                    type="button"
                    onClick={fetchStatsSummary}
                    className="font-semibold underline hover:opacity-80 shrink-0 cursor-pointer"
                  >
                    {t.states.retry}
                  </button>
                </div>
              ) : undefined
            }
          />

          {/* ================================================================= */}
          {/* 4. CHANNEL TAB PANELS                                             */}
          {/* ================================================================= */}
          <div className="min-w-0 flex flex-col gap-8">

            {/* --------------------------------------------------------------- */}
            {/* TAB: HOME (Featured Spotlight + Recent Books + Playlists)       */}
            {/* --------------------------------------------------------------- */}
            {channelTab === 'home' && (
              <div className="flex flex-col gap-8 min-w-0 animate-fade-in">
                {/* Channel Spotlight ("Channel Trailer" / Top Book) */}
                {spotlightBook ? (
                  <section aria-labelledby="channel-spotlight-heading" className="flex flex-col gap-3 min-w-0 pb-6 border-b border-[var(--line-subtle)]">
                    <h2
                      id="channel-spotlight-heading"
                      className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                    >
                      {t.profile.featuredSpotlight}
                    </h2>

                    <div className="flex flex-col sm:flex-row gap-5 sm:gap-6 items-start min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectBook?.(spotlightBook)}
                        className="w-28 sm:w-36 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] shrink-0 cursor-pointer"
                      >
                        <BookCoverVisual book={spotlightBook} size="md" priority />
                      </button>

                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 self-stretch">
                        <div className="flex flex-col gap-1.5 min-w-0">
                          <div className="flex items-center gap-2 text-xs text-[var(--muted)] tabular-nums flex-wrap">
                            {spotlightBook.category && (
                              <span className="font-semibold text-[var(--brand)]">
                                {spotlightBook.category}
                              </span>
                            )}
                            {spotlightBook.category && <span aria-hidden="true">·</span>}
                            <span>{formatDate(spotlightBook.created_at)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="group inline-flex items-center gap-1 font-semibold text-[var(--ink)]">
                              <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)]" />
                              <span>
                                {formatNumber(spotlightBook.download_count || 0)}{' '}
                                {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                              </span>
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => onSelectBook?.(spotlightBook)}
                            className="text-left cursor-pointer group"
                          >
                            <h3 className="text-lg sm:text-xl font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2">
                              {spotlightBook.title}
                            </h3>
                          </button>

                          <p className="text-xs sm:text-sm text-[var(--muted)] truncate">
                            {spotlightBook.author || t.book.unknownAuthor}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 pt-2">
                          {spotlightBook.status === 'approved' && onSelectBook && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => onSelectBook(spotlightBook)}
                            >
                              {lang === 'bn' ? 'বইটি খুলুন' : 'Open Book'}
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => setChannelTab('books')}
                            className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                          >
                            {lang === 'bn' ? 'সব আপলোড দেখুন →' : 'View all uploads →'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="py-4 pb-6 border-b border-[var(--line-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex flex-col gap-1">
                      <h2 className="text-lg font-display font-bold text-[var(--ink)]">
                        {lang === 'bn' ? 'আপনার প্রথম বই শেয়ার করুন' : 'Start your channel library'}
                      </h2>
                      <p className="text-xs sm:text-sm text-[var(--muted)]">
                        {lang === 'bn'
                          ? 'উন্মুক্ত পিডিএফ আপলোড করলে তা এখানে আপনার চ্যানেলে সাজানো থাকবে।'
                          : 'Share open-access PDFs and curate franchises or reading playlists right from your channel.'}
                      </p>
                    </div>
                    <a
                      href="#/upload"
                      className="group min-h-[40px] px-4 py-2 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-center"
                    >
                      <AnimatedIcon icon={Upload} motion="float" hoverOnly className="w-4 h-4" />
                      <span>{t.profile.manageBooks}</span>
                    </a>
                  </section>
                )}

                {/* Shelf 1: Recent Uploads (4-card row) */}
                {uploadedBooks.length > 0 && (
                  <section className="flex flex-col gap-4 min-w-0">
                    <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
                      <h2 className="text-base sm:text-lg font-display font-bold text-[var(--ink)]">
                        {t.profile.recentUploadsShelf}
                      </h2>
                      <button
                        type="button"
                        onClick={() => setChannelTab('books')}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t.home.viewAll} →
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4 min-w-0">
                      {uploadedBooks.slice(0, 4).map((b) => (
                        <article
                          key={b.id}
                          onClick={() => (b.status === 'approved' ? onSelectBook?.(b) : setChannelTab('books'))}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (b.status === 'approved') onSelectBook?.(b);
                              else setChannelTab('books');
                            }
                          }}
                          className="group rounded-xl border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)]/50 p-2.5 flex flex-col justify-between gap-2.5 cursor-pointer transition-colors min-w-0"
                        >
                          <div className="flex flex-col gap-2 min-w-0">
                            <div className="relative aspect-[2/3] w-full rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)]">
                              <BookCoverVisual book={b} size="md" />
                              {(b.is_private || b.status !== 'approved') && (
                                <div
                                  aria-hidden="true"
                                  className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-black/60 to-transparent pointer-events-none z-10"
                                />
                              )}
                              {b.is_private && (
                                <span
                                  title={t.book.privateBadge}
                                  className="absolute top-1.5 right-2 text-[10px] font-semibold text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] z-20 inline-flex items-center gap-1"
                                >
                                  <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  <span>{t.book.privateBadge}</span>
                                </span>
                              )}
                              {b.status !== 'approved' && (
                                <span
                                  className={`absolute top-1.5 left-2.5 text-[10px] font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] z-20 ${
                                    b.status === 'pending' ? 'text-amber-200' : 'text-red-200'
                                  }`}
                                >
                                  {b.status === 'pending'
                                    ? lang === 'bn'
                                      ? 'অপেক্ষমাণ'
                                      : 'Pending'
                                    : lang === 'bn'
                                    ? 'বাতিল'
                                    : 'Rejected'}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-col min-w-0 gap-0.5">
                              <h3 className="text-xs sm:text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] line-clamp-2 leading-snug">
                                {b.title}
                              </h3>
                              <p className="text-[11px] text-[var(--muted)] truncate tabular-nums">
                                {formatNumber(b.download_count || 0)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                              </p>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--line-subtle)] flex items-center justify-between gap-1.5">
                            <span className="text-[11px] font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                              {b.status === 'approved' ? (lang === 'bn' ? 'খুলুন' : 'Open') : (lang === 'bn' ? 'তালিকা' : 'Manage')}
                            </span>
                            <a
                              href={`#/upload?editionOf=${encodeURIComponent(b.id)}`}
                              onClick={(e) => e.stopPropagation()}
                              title={t.profile.uploadNewEdition}
                              className="px-2 py-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] hover:border-[var(--brand)] hover:text-[var(--brand)] text-[10px] font-semibold text-[var(--muted)] transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                            >
                              <Plus className="w-2.5 h-2.5 shrink-0" />
                              <span>{lang === 'bn' ? 'সংস্করণ' : 'Edition'}</span>
                            </a>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                )}

                {/* Shelf 2: Playlists & Booklists */}
                <section className="flex flex-col gap-4 min-w-0">
                  <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5 gap-2 flex-wrap">
                    <div className="flex items-baseline gap-2">
                      <h2 className="text-base sm:text-lg font-display font-bold text-[var(--ink)]">
                        {t.profile.playlistsShelf}
                      </h2>
                      {(ownedCollections.length > 0 || savedCollections.length > 0) && (
                        <span className="text-xs text-[var(--muted)] tabular-nums">
                          ({formatNumber(ownedCollections.length || savedCollections.length)})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setIsBooklistGuideOpen(true)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--brand)] cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>{t.collections.howToCreateBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCollection(null);
                          setIsCollectionFormOpen(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.collections.newCollection}</span>
                      </button>
                      {(ownedCollections.length > 0 || savedCollections.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setChannelTab('playlists')}
                          className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {t.home.viewAll} →
                        </button>
                      )}
                    </div>
                  </div>

                  {ownedCollections.length === 0 && savedCollections.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface-subtle)]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <p className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                          {t.collections.emptyPersonal}
                        </p>
                        <p className="text-xs text-[var(--muted)]">
                          {t.collections.profileBooklistsHint}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        icon={<Plus className="w-3.5 h-3.5" />}
                        onClick={() => {
                          setEditingCollection(null);
                          setIsCollectionFormOpen(true);
                        }}
                        className="shrink-0 self-start sm:self-center"
                      >
                        {t.collections.newCollection}
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 min-w-0">
                      {(ownedCollections.length > 0 ? ownedCollections : savedCollections)
                        .slice(0, 3)
                        .map((coll) => (
                          <div key={coll.id} className="flex flex-col gap-1.5 min-w-0">
                            {coll.owner_id === user.id && (coll.profile_pinned || !coll.is_public) && (
                              <div className="flex items-center gap-2 text-[10px] font-semibold">
                                {coll.profile_pinned && (
                                  <span className="inline-flex items-center gap-1 text-[var(--brand)]">
                                    <Pin className="w-3 h-3" />
                                    <span>{t.collections.pinnedOnProfile}</span>
                                  </span>
                                )}
                                {!coll.is_public && (
                                  <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                    <Lock className="w-3 h-3" />
                                    <span>{t.collections.visibilityPrivateShort}</span>
                                  </span>
                                )}
                              </div>
                            )}
                            <CollectionCard
                              collection={coll}
                              onSelect={(c) => {
                                window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
                              }}
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </section>

                {/* Quick Reader Shortcuts Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 min-w-0">
                  <a
                    href="#/library"
                    className="group rounded-xl bg-[var(--surface-subtle)]/55 hover:bg-[var(--surface-subtle)] p-4 flex flex-col gap-1 transition-colors"
                  >
                    <span className="text-xs text-[var(--muted)] flex items-center justify-between">
                      <span>{lang === 'bn' ? 'পড়া চলমান' : 'Reading'}</span>
                      <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)]" />
                    </span>
                    <span className="text-xl font-display font-bold text-[var(--ink)] tabular-nums">
                      {statsLoading ? '—' : formatNumber(readingCount)}
                    </span>
                  </a>

                  <a
                    href="#/library"
                    className="group rounded-xl bg-[var(--surface-subtle)]/55 hover:bg-[var(--surface-subtle)] p-4 flex flex-col gap-1 transition-colors"
                  >
                    <span className="text-xs text-[var(--muted)] flex items-center justify-between">
                      <span>{lang === 'bn' ? 'সংরক্ষিত বই' : 'Bookmarks'}</span>
                      <AnimatedIcon icon={Bookmark} motion="wiggle" hoverOnly className="w-3.5 h-3.5 text-amber-500" />
                    </span>
                    <span className="text-xl font-display font-bold text-[var(--ink)] tabular-nums">
                      {statsLoading ? '—' : formatNumber(bookmarkCount ?? 0)}
                    </span>
                  </a>

                  <a
                    href="#/demand"
                    className="group rounded-xl bg-[var(--surface-subtle)]/55 hover:bg-[var(--surface-subtle)] p-4 flex flex-col gap-1 transition-colors"
                  >
                    <span className="text-xs text-[var(--muted)] flex items-center justify-between">
                      <span>{lang === 'bn' ? 'বইয়ের চাহিদা' : 'Requests'}</span>
                      <AnimatedIcon icon={Layers} motion="float" hoverOnly className="w-3.5 h-3.5 text-[var(--vote)]" />
                    </span>
                    <span className="text-xl font-display font-bold text-[var(--ink)] tabular-nums">
                      {statsLoading ? '—' : formatNumber(requestCount ?? 0)}
                    </span>
                  </a>

                  <button
                    type="button"
                    onClick={() => setChannelTab('about')}
                    className="group rounded-xl bg-[var(--surface-subtle)]/55 hover:bg-[var(--surface-subtle)] p-4 flex flex-col gap-1 text-left transition-colors cursor-pointer"
                  >
                    <span className="text-xs text-[var(--muted)] flex items-center justify-between">
                      <span>{lang === 'bn' ? 'মোট ডাউনলোড' : 'Total Downloads'}</span>
                      <AnimatedIcon icon={TrendingUp} motion="bounce" hoverOnly className="w-3.5 h-3.5 text-[var(--brand)]" />
                    </span>
                    <span className="text-xl font-display font-bold text-[var(--ink)] tabular-nums">
                      {statsLoading ? '—' : formatNumber(totalChannelDownloads)}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* --------------------------------------------------------------- */}
            {/* TAB: BOOKS (YouTube "Videos" Equivalent — Search + Filter + Grid) */}
            {/* --------------------------------------------------------------- */}
            {channelTab === 'books' && (
              <section
                ref={uploadsSectionRef}
                aria-label={t.profile.tabBooks}
                className="flex flex-col gap-5 min-w-0 animate-fade-in"
              >
                {/* Controls Row */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
                  {/* Icon-First Status Filter Chips */}
                  <div
                    role="tablist"
                    aria-label={lang === 'bn' ? 'আপলোড ফিল্টার' : 'Filter uploads'}
                    className="inline-flex flex-wrap items-center gap-1.5 w-fit max-w-full min-w-0"
                  >
                    {(
                      [
                        { id: 'all', label: lang === 'bn' ? 'সব' : 'All', icon: Layers, motion: 'float' },
                        { id: 'approved', label: lang === 'bn' ? 'অনুমোদিত' : 'Approved', icon: CheckCircle2, motion: 'pop' },
                        { id: 'pending', label: lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending', icon: Clock, motion: 'pulse' },
                        { id: 'rejected', label: lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected', icon: XCircle, motion: 'wiggle' },
                      ] as Array<{
                        id: UploadFilter;
                        label: string;
                        icon: LucideIcon;
                        motion: IconMotion;
                      }>
                    ).map((f) => {
                      const active = activeUploadFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          aria-label={f.label}
                          title={f.label}
                          onClick={() => handleFilterChange(f.id)}
                          className={`group min-h-[36px] py-1 rounded-lg text-xs transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center justify-center cursor-pointer ${
                            active
                              ? 'px-3 bg-[var(--surface)] text-[var(--ink)] font-semibold border border-[var(--line)] shadow-2xs'
                              : 'px-2.5 bg-[var(--surface-subtle)]/75 border border-transparent text-[var(--muted)] font-medium hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                          }`}
                        >
                          <AnimatedIcon icon={f.icon} motion={f.motion} hoverOnly={!active} className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--brand)]' : ''}`} />
                          {active && (
                            <span className="ml-1.5 whitespace-nowrap animate-fade-in">
                              {f.label}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Search + Icon-First Sort (Latest / Most Downloaded) */}
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <div className="group relative flex-1 sm:w-52 min-w-[160px]">
                      <AnimatedIcon
                        icon={Search}
                        motion="pulse"
                        hoverOnly
                        className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      />
                      <input
                        type="search"
                        value={bookSearch}
                        onChange={(e) => setBookSearch(e.target.value)}
                        placeholder={lang === 'bn' ? 'আপলোডে খুঁজুন...' : 'Search channel books...'}
                        aria-label={lang === 'bn' ? 'আপলোডে খুঁজুন' : 'Search channel books'}
                        className="w-full min-h-[36px] pl-8 pr-3 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] text-xs text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/25 transition-colors"
                      />
                    </div>

                    <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] text-xs shrink-0">
                      <button
                        type="button"
                        onClick={() => setUploadSort('newest')}
                        aria-label={t.browse.sortNewest}
                        title={t.browse.sortNewest}
                        aria-pressed={uploadSort === 'newest'}
                        className={`group min-h-[28px] px-2.5 py-1 rounded-md font-medium whitespace-nowrap inline-flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                          uploadSort === 'newest'
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <AnimatedIcon icon={Clock} motion="pulse" hoverOnly className="w-3.5 h-3.5 shrink-0" />
                        <span className="ml-1.5 whitespace-nowrap">
                          {t.browse.sortNewest}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setUploadSort('downloads')}
                        aria-label={t.browse.sortDownloads}
                        title={t.browse.sortDownloads}
                        aria-pressed={uploadSort === 'downloads'}
                        className={`group min-h-[28px] px-2.5 py-1 rounded-md font-medium whitespace-nowrap inline-flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                          uploadSort === 'downloads'
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3.5 h-3.5 shrink-0" />
                        <span className="ml-1.5 whitespace-nowrap">
                          {t.browse.sortDownloads}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {uploadsLoading ? (
                  <div className="py-12 flex justify-center">
                    <BookOpeningLoader size="md" />
                  </div>
                ) : displayedUploads.length === 0 ? (
                  <div className="py-12 text-center flex flex-col items-center gap-3">
                    <AnimatedIcon icon={BookOpen} motion="flutter" className="w-8 h-8 text-[var(--muted)]" />
                    <p className="text-sm text-[var(--muted)] max-w-sm">
                      {bookSearch.trim()
                        ? lang === 'bn'
                          ? 'এই অনুসন্ধানে কোনো বই পাওয়া যায়নি।'
                          : 'No channel books matched your search.'
                        : activeUploadFilter === 'all'
                        ? lang === 'bn'
                          ? 'আপনি এখনো কোনো বই আপলোড করেননি।'
                          : 'You have not uploaded any books yet.'
                        : lang === 'bn'
                        ? 'এই ফিল্টারে কোনো বই পাওয়া যায়নি।'
                        : 'No matching uploads in this status.'}
                    </p>
                    {activeUploadFilter === 'all' && !bookSearch.trim() && (
                      <a
                        href="#/upload"
                        className="group inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)] hover:underline"
                      >
                        <span>{lang === 'bn' ? 'প্রথম বই আপলোড করুন' : 'Upload your first book'}</span>
                        <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4 min-w-0">
                      {displayedUploads.map((b) => (
                        <article
                          key={b.id}
                          className="group rounded-xl border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)]/45 p-2.5 sm:p-3 flex flex-col justify-between gap-2.5 transition-colors min-w-0"
                        >
                          <div className="flex flex-col gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => b.status === 'approved' && onSelectBook?.(b)}
                              className="relative aspect-[2/3] w-full rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] cursor-pointer text-left"
                            >
                              <BookCoverVisual book={b} size="md" />

                              {(b.is_private || b.status !== 'approved') && (
                                <div
                                  aria-hidden="true"
                                  className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-black/60 to-transparent pointer-events-none z-10"
                                />
                              )}

                              {b.is_private && (
                                <span
                                  title={t.book.privateBadge}
                                  className="absolute top-1.5 right-2 text-[10px] font-semibold text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] z-20 inline-flex items-center gap-1"
                                >
                                  <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  <span>{t.book.privateBadge}</span>
                                </span>
                              )}

                              {b.status !== 'approved' && (
                                <span
                                  className={`absolute top-1.5 left-2.5 text-[10px] font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] z-20 ${
                                    b.status === 'pending' ? 'text-amber-200' : 'text-red-200'
                                  }`}
                                >
                                  {b.status === 'pending'
                                    ? lang === 'bn'
                                      ? 'অপেক্ষমাণ'
                                      : 'Pending'
                                    : lang === 'bn'
                                    ? 'বাতিল'
                                    : 'Rejected'}
                                </span>
                              )}
                            </button>

                            <div className="flex flex-col min-w-0 gap-0.5">
                              <div className="flex items-center gap-1 text-[10px] tabular-nums truncate">
                                {b.category && (
                                  <span className="text-[var(--brand)] font-semibold truncate">
                                    {b.category}
                                  </span>
                                )}
                                {b.category && <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>}
                                {b.status === 'approved' && (
                                  <span className="font-semibold text-[var(--ok)] shrink-0">
                                    {lang === 'bn' ? 'লাইভ' : 'Live'}
                                  </span>
                                )}
                                {b.status === 'pending' && (
                                  <span className="font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                                    {lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}
                                  </span>
                                )}
                                {b.status === 'rejected' && (
                                  <span className="font-semibold text-[var(--danger)] shrink-0">
                                    {lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected'}
                                  </span>
                                )}
                              </div>

                              <h3
                                onClick={() => b.status === 'approved' && onSelectBook?.(b)}
                                className={`text-[13px] sm:text-sm font-bold font-display text-[var(--ink)] line-clamp-2 leading-snug ${
                                  b.status === 'approved' ? 'group-hover:text-[var(--brand)] cursor-pointer' : ''
                                }`}
                              >
                                {b.title}
                              </h3>

                              <p className="text-[11px] text-[var(--muted)] truncate">
                                {b.author || t.book.unknownAuthor}
                              </p>

                              <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] tabular-nums truncate pt-0.5">
                                <span>
                                  {formatNumber(b.download_count || 0)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
                                </span>
                                {b.size_bytes > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatFileSize(b.size_bytes)}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            {b.status === 'rejected' && b.reject_reason && (
                              <div className="px-2.5 py-1.5 rounded-lg bg-[var(--danger-bg)]/75 text-[11px] text-[var(--danger)] line-clamp-2">
                                <span className="font-semibold">{lang === 'bn' ? 'কারণ: ' : 'Reason: '}</span>
                                <span>{b.reject_reason}</span>
                              </div>
                            )}

                            <div className="pt-2 border-t border-[var(--line-subtle)] flex flex-col gap-1.5">
                              {b.status === 'approved' && onSelectBook && (
                                <button
                                  type="button"
                                  onClick={() => onSelectBook(b)}
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-95 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
                                >
                                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                                  <span>{lang === 'bn' ? 'বইটি পড়ুন' : 'Open Book'}</span>
                                </button>
                              )}
                              {b.status === 'rejected' && (
                                <a
                                  href="#/upload"
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--ink)] inline-flex items-center justify-center transition-colors"
                                >
                                  {lang === 'bn' ? 'পুনরায় আপলোড' : 'Re-upload'}
                                </a>
                              )}

                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {(() => {
                                  const visArmed = isArmed(`prof-book-vis-${b.id}`);
                                  const delArmed = isArmed(`prof-book-del-${b.id}`);
                                  const visTitle = b.is_private
                                    ? lang === 'bn'
                                      ? 'পাবলিক করতে ডাবল ক্লিক করুন'
                                      : 'Double-click to make public'
                                    : lang === 'bn'
                                    ? 'ব্যক্তিগত করতে ডাবল ক্লিক করুন'
                                    : 'Double-click to make private';
                                  const delTitle =
                                    lang === 'bn'
                                      ? 'স্থায়ীভাবে মুছতে ডাবল ক্লিক করুন'
                                      : 'Double-click to permanently delete';
                                  return (
                                    <>
                                      <button
                                        type="button"
                                        disabled={Boolean(visibilityUpdatingId)}
                                        onClick={() => triggerDouble(`prof-book-vis-${b.id}`, () => setPendingBookVisibility(b))}
                                        onDoubleClick={() => onDoubleTrigger(`prof-book-vis-${b.id}`, () => setPendingBookVisibility(b))}
                                        title={visTitle}
                                        aria-label={visTitle}
                                        className={`min-h-[32px] rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                          visArmed
                                            ? 'px-2.5 bg-amber-500 border-amber-600 text-stone-950 shadow-xs'
                                            : 'w-8 bg-[var(--surface-subtle)]/75 hover:bg-[var(--surface-subtle)] border-[var(--line)] text-[var(--ink)]'
                                        }`}
                                      >
                                        {b.is_private ? (
                                          <Globe className={`w-3.5 h-3.5 shrink-0 ${visArmed ? '' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                        ) : (
                                          <Lock className={`w-3.5 h-3.5 shrink-0 ${visArmed ? '' : 'text-amber-600 dark:text-amber-400'}`} />
                                        )}
                                        {visArmed && (
                                          <span className="ml-1 animate-fade-in">
                                            {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                          </span>
                                        )}
                                      </button>

                                      <a
                                        href={`#/upload?editionOf=${encodeURIComponent(b.id)}`}
                                        title={t.profile.uploadNewEdition}
                                        aria-label={t.profile.uploadNewEdition}
                                        className="min-h-[32px] w-8 rounded-lg bg-[var(--surface-subtle)]/75 hover:border-[var(--brand)] hover:text-[var(--brand)] border border-[var(--line)] text-[var(--muted)] inline-flex items-center justify-center transition-colors shrink-0"
                                      >
                                        <Plus className="w-3.5 h-3.5 shrink-0" />
                                      </a>

                                      <button
                                        type="button"
                                        onClick={() => triggerDouble(`prof-book-del-${b.id}`, () => setDeletingBook(b))}
                                        onDoubleClick={() => onDoubleTrigger(`prof-book-del-${b.id}`, () => setDeletingBook(b))}
                                        aria-label={delTitle}
                                        title={delTitle}
                                        className={`min-h-[32px] rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                                          delArmed
                                            ? 'px-2.5 bg-[var(--danger)] border-[var(--danger)] text-white shadow-xs'
                                            : 'w-8 bg-[var(--surface-subtle)]/75 border-[var(--line)] text-[var(--muted)] hover:text-[var(--danger)] hover:border-[var(--danger)]/50 hover:bg-[var(--danger-bg)]/60'
                                        }`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                        {delArmed && (
                                          <span className="ml-1 animate-fade-in">
                                            {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                          </span>
                                        )}
                                      </button>
                                    </>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>

                    {(uploadsPage > 1 || uploadsHasMore) && (
                      <div className="pt-2">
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
                  </>
                )}
              </section>
            )}

            {/* --------------------------------------------------------------- */}
            {/* TAB: PLAYLISTS (Created & Saved Booklists / Franchises)         */}
            {/* --------------------------------------------------------------- */}
            {channelTab === 'playlists' && (
              <div className="flex flex-col gap-8 min-w-0 animate-fade-in">
                <section className="flex flex-col gap-4 min-w-0">
                  <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5 gap-3 flex-wrap">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-baseline gap-2">
                        <h2 className="text-base sm:text-lg font-display font-bold text-[var(--ink)]">
                          {t.collections.myCollectionsTab}
                        </h2>
                        <span className="text-xs text-[var(--muted)] tabular-nums">
                          ({formatNumber(ownedCollections.length)})
                        </span>
                      </div>
                      <p className="text-xs text-[var(--muted)]">
                        {t.collections.profileBooklistsHint}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setIsBooklistGuideOpen(true)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--ink)] whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--brand)]" />
                        <span>{t.collections.howToCreateBtn}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingCollection(null);
                          setIsCollectionFormOpen(true);
                        }}
                        className="group inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-3.5 h-3.5" />
                        <span>{t.collections.newCollection}</span>
                      </button>
                    </div>
                  </div>

                  {ownedCollections.length === 0 ? (
                    <div className="py-10 text-center flex flex-col items-center gap-3">
                      <AnimatedIcon icon={ListVideo} motion="float" className="w-8 h-8 text-[var(--muted)]" />
                      <p className="text-sm text-[var(--muted)] max-w-md">
                        {t.collections.emptyPersonalDesc}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCollection(null);
                          setIsCollectionFormOpen(true);
                        }}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        {t.collections.newCollection} →
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 min-w-0">
                      {ownedCollections.map((coll, idx) => {
                        const isBusy = collectionBusyId === coll.id;
                        return (
                          <div
                            key={coll.id}
                            className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 flex flex-col gap-3 min-w-0"
                          >
                            {/* Status + Reorder Row */}
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-2 min-w-0">
                                {coll.profile_pinned && (
                                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--brand)]">
                                    <Pin className="w-3 h-3" />
                                    <span>{t.collections.pinnedOnProfile}</span>
                                  </span>
                                )}
                                <span
                                  className={`inline-flex items-center gap-1 font-medium ${
                                    coll.is_public
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  }`}
                                >
                                  {coll.is_public ? (
                                    <Globe className="w-3 h-3" />
                                  ) : (
                                    <Lock className="w-3 h-3" />
                                  )}
                                  <span>
                                    {coll.is_public
                                      ? t.collections.visibilityPublicShort
                                      : t.collections.visibilityPrivateShort}
                                  </span>
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0 || Boolean(collectionBusyId)}
                                  onClick={() => handleMoveCollectionOrder(idx, -1)}
                                  aria-label={t.collections.moveUp}
                                  title={t.collections.moveUp}
                                  className="w-7 h-7 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === ownedCollections.length - 1 || Boolean(collectionBusyId)}
                                  onClick={() => handleMoveCollectionOrder(idx, 1)}
                                  aria-label={t.collections.moveDown}
                                  title={t.collections.moveDown}
                                  className="w-7 h-7 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <CollectionCard
                              collection={coll}
                              frameless
                              onSelect={(c) => {
                                window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
                              }}
                            />

                            {/* Customization Controls Bar (Icon-first + double-click sensitive actions) */}
                            <div className="pt-2.5 border-t border-[var(--line-subtle)] flex items-center justify-between gap-1.5 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleCollectionPin(coll)}
                                  title={
                                    coll.profile_pinned
                                      ? lang === 'bn'
                                        ? 'আনপিন'
                                        : 'Unpin'
                                      : t.collections.pinOnProfile
                                  }
                                  aria-label={
                                    coll.profile_pinned
                                      ? lang === 'bn'
                                        ? 'আনপিন'
                                        : 'Unpin'
                                      : t.collections.pinOnProfile
                                  }
                                  className={`min-h-[32px] w-8 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                                    coll.profile_pinned
                                      ? 'bg-[var(--brand)]/12 border-[var(--brand)]/40 text-[var(--brand)]'
                                      : 'bg-[var(--surface-subtle)]/75 border-[var(--line)] text-[var(--ink)] hover:border-[var(--brand)]'
                                  }`}
                                >
                                  {coll.profile_pinned ? (
                                    <PinOff className="w-3.5 h-3.5 shrink-0" />
                                  ) : (
                                    <Pin className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                </button>

                                {(() => {
                                  const collVisArmed = isArmed(`prof-coll-vis-${coll.id}`);
                                  const collVisTitle = coll.is_public
                                    ? lang === 'bn'
                                      ? 'প্রাইভেট করতে ডাবল ক্লিক করুন'
                                      : 'Double-click to make private'
                                    : lang === 'bn'
                                    ? 'পাবলিক করতে ডাবল ক্লিক করুন'
                                    : 'Double-click to make public';
                                  return (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => triggerDouble(`prof-coll-vis-${coll.id}`, () => setPendingCollVisibility(coll))}
                                      onDoubleClick={() => onDoubleTrigger(`prof-coll-vis-${coll.id}`, () => setPendingCollVisibility(coll))}
                                      title={collVisTitle}
                                      aria-label={collVisTitle}
                                      className={`min-h-[32px] rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                        collVisArmed
                                          ? 'px-2.5 bg-amber-500 border-amber-600 text-stone-950 shadow-xs'
                                          : 'w-8 bg-[var(--surface-subtle)]/75 border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)]'
                                      }`}
                                    >
                                      {coll.is_public ? (
                                        <Lock className={`w-3.5 h-3.5 shrink-0 ${collVisArmed ? '' : 'text-amber-600 dark:text-amber-400'}`} />
                                      ) : (
                                        <Globe className={`w-3.5 h-3.5 shrink-0 ${collVisArmed ? '' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                      )}
                                      {collVisArmed && (
                                        <span className="ml-1 animate-fade-in">
                                          {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })()}

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setEditingCollection(coll);
                                    setIsCollectionFormOpen(true);
                                  }}
                                  title={lang === 'bn' ? 'সম্পাদনা' : 'Edit'}
                                  aria-label={lang === 'bn' ? 'সম্পাদনা' : 'Edit'}
                                  className="min-h-[32px] w-8 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] inline-flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                                </button>

                                <a
                                  href={`#/collection/${encodeURIComponent(coll.slug || coll.id)}`}
                                  title={t.collections.manageBooks}
                                  aria-label={t.collections.manageBooks}
                                  className="min-h-[32px] w-8 rounded-lg bg-[var(--brand)]/12 border border-[var(--brand)]/30 hover:bg-[var(--brand)]/18 text-[var(--brand)] inline-flex items-center justify-center transition-colors"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                                </a>
                              </div>

                              {(() => {
                                const collDelArmed = isArmed(`prof-coll-del-${coll.id}`);
                                return (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => triggerDouble(`prof-coll-del-${coll.id}`, () => setDeletingCollection(coll))}
                                    onDoubleClick={() => onDoubleTrigger(`prof-coll-del-${coll.id}`, () => setDeletingCollection(coll))}
                                    aria-label={t.collections.deleteCollection}
                                    title={
                                      lang === 'bn'
                                        ? 'বুকলিস্ট মুছতে ডাবল ক্লিক করুন'
                                        : 'Double-click to delete booklist'
                                    }
                                    className={`min-h-[32px] rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                                      collDelArmed
                                        ? 'px-2.5 bg-[var(--danger)] border-[var(--danger)] text-white shadow-xs'
                                        : 'w-8 bg-[var(--surface-subtle)]/75 border-[var(--line)] text-[var(--muted)] hover:text-[var(--danger)] hover:border-[var(--danger)]/50 hover:bg-[var(--danger-bg)]/60'
                                    }`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                    {collDelArmed && (
                                      <span className="ml-1 animate-fade-in">
                                        {lang === 'bn' ? 'আবার ক্লিক' : 'Click again'}
                                      </span>
                                    )}
                                  </button>
                                );
                              })()}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {savedCollections.length > 0 && (
                  <section className="flex flex-col gap-4 min-w-0">
                    <div className="flex items-baseline justify-between border-b border-[var(--line)] pb-2.5">
                      <div className="flex items-baseline gap-2">
                        <h2 className="text-base sm:text-lg font-display font-bold text-[var(--ink)]">
                          {t.collections.savedCollectionsTab}
                        </h2>
                        <span className="text-xs text-[var(--muted)] tabular-nums">
                          ({formatNumber(savedCollections.length)})
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 min-w-0">
                      {savedCollections.map((coll) => (
                        <CollectionCard
                          key={coll.id}
                          collection={coll}
                          onSelect={(c) => {
                            window.location.hash = `#/collection/${encodeURIComponent(c.slug || c.id)}`;
                          }}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* --------------------------------------------------------------- */}
            {/* TAB: ABOUT (Channel Bio, Stats & Daily Quota)                   */}
            {/* --------------------------------------------------------------- */}
            {channelTab === 'about' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start min-w-0 animate-fade-in">
                <div className="lg:col-span-7 min-w-0 flex flex-col gap-7">
                  <section className="pb-6 border-b border-[var(--line-subtle)] flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-display font-bold text-[var(--ink)]">
                        {lang === 'bn' ? 'চ্যানেল পরিচিতি' : 'Description'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => setIsEditModalOpen(true)}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        {lang === 'bn' ? 'সম্পাদনা' : 'Edit'}
                      </button>
                    </div>
                    <p className="text-sm text-[var(--muted)] leading-relaxed whitespace-pre-line">
                      {user.bio
                        ? user.bio
                        : lang === 'bn'
                        ? 'আপনার পাঠক পরিচিতি বা পছন্দের বই সম্পর্কে এখনো কিছু লেখা হয়নি।'
                        : 'No channel description added yet.'}
                    </p>
                  </section>

                  <section className="flex flex-col gap-3">
                    <h2 className="text-base font-display font-bold text-[var(--ink)]">
                      {lang === 'bn' ? 'চ্যানেল তথ্য' : 'Channel details'}
                    </h2>
                    <dl className="divide-y divide-[var(--line-subtle)] text-xs sm:text-sm">
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-[var(--muted)]">{lang === 'bn' ? 'হ্যান্ডেল' : 'Handle'}</dt>
                        <dd className="font-mono font-semibold text-[var(--ink)]">@{user.username}</dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-[var(--muted)]">{t.profile.roleLabel.replace(':', '')}</dt>
                        <dd className="font-semibold text-[var(--brand)]">{roleLabel}</dd>
                      </div>
                      {user.created_at && (
                        <div className="py-2.5 flex items-center justify-between gap-3 tabular-nums">
                          <dt className="text-[var(--muted)] inline-flex items-center gap-1.5">
                            <AnimatedIcon icon={Calendar} motion="pop" hoverOnly className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'যুক্ত হয়েছেন' : 'Joined'}</span>
                          </dt>
                          <dd className="font-medium text-[var(--ink)]">{formatDate(user.created_at)}</dd>
                        </div>
                      )}
                      <div className="py-2.5 flex items-center justify-between gap-3 tabular-nums">
                        <dt className="text-[var(--muted)] inline-flex items-center gap-1.5">
                          <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'চ্যানেলে মোট ডাউনলোড' : 'Total channel downloads'}</span>
                        </dt>
                        <dd className="font-semibold text-[var(--ink)]">
                          {statsLoading ? '—' : formatNumber(totalChannelDownloads)}
                        </dd>
                      </div>
                    </dl>
                  </section>
                </div>

                {/* Stats & Quota Column */}
                <aside className="lg:col-span-5 min-w-0 flex flex-col gap-6">
                  <section className="flex flex-col gap-3">
                    <h2 className="text-sm font-bold font-display text-[var(--ink)] pb-2 border-b border-[var(--line-subtle)]">
                      {t.profile.readingStats}
                    </h2>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)]/55 flex flex-col gap-1 tabular-nums">
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'আপলোডকৃত বই' : 'Uploaded'}
                        </span>
                        <span className="text-xl font-display font-bold text-[var(--ink)]">
                          {statsLoading ? '—' : formatNumber(uploadCount ?? 0)}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)]/55 flex flex-col gap-1 tabular-nums">
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'চলমান বই' : 'Reading'}
                        </span>
                        <span className="text-xl font-display font-bold text-[var(--ink)]">
                          {statsLoading ? '—' : formatNumber(readingCount)}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)]/55 flex flex-col gap-1 tabular-nums">
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'সংরক্ষিত বই' : 'Bookmarks'}
                        </span>
                        <span className="text-xl font-display font-bold text-[var(--ink)]">
                          {statsLoading ? '—' : formatNumber(bookmarkCount ?? 0)}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)]/55 flex flex-col gap-1 tabular-nums">
                        <span className="text-xs text-[var(--muted)]">
                          {lang === 'bn' ? 'বইয়ের চাহিদা' : 'Requests'}
                        </span>
                        <span className="text-xl font-display font-bold text-[var(--ink)]">
                          {statsLoading ? '—' : formatNumber(requestCount ?? 0)}
                        </span>
                      </div>
                    </div>
                  </section>

                  {quota && (
                    <section
                      aria-label={lang === 'bn' ? 'দৈনিক ব্যবহারের সীমা' : 'Daily Activity Quota'}
                      className="flex flex-col gap-3 pt-2"
                    >
                      <div className="pb-2 border-b border-[var(--line-subtle)] flex items-center justify-between gap-2">
                        <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                          {lang === 'bn' ? 'দৈনিক ব্যবহারের সীমা' : 'Daily Quota'}
                        </h2>
                        {quota.unlimited && (
                          <span className="text-[11px] font-semibold text-[var(--brand)]">
                            {lang === 'bn' ? 'আনলিমিটেড' : 'Unlimited'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-3.5 text-xs">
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
                                    className={`h-full w-full origin-left rounded-full transition-transform duration-200 ease-out ${
                                      pct >= 90 ? 'bg-[var(--danger)]' : 'bg-[var(--brand)]'
                                    }`}
                                    style={{ transform: `scaleX(${Math.max(0, Math.min(100, pct)) / 100})` }}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </aside>
              </div>
            )}

            {/* --------------------------------------------------------------- */}
            {/* TAB: SETTINGS (Preferences, Studio & Account Actions)           */}
            {/* --------------------------------------------------------------- */}
            {channelTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start min-w-0 animate-fade-in">
                <div className="lg:col-span-7 min-w-0">{renderPreferencesPanel()}</div>

                <aside className="lg:col-span-5 min-w-0 flex flex-col gap-6">
                  {isAdminOrMod && (
                    <a
                      href="#/admin"
                      className="group px-5 py-4 rounded-xl bg-neutral-900 text-white dark:bg-[#17191D] flex items-center justify-between gap-4 hover:opacity-95 transition-opacity"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <AnimatedIcon icon={ShieldCheck} motion="pulse" hoverOnly className="w-6 h-6 text-amber-400 shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-bold font-display text-white group-hover:text-amber-300 transition-colors truncate">
                            {lang === 'bn' ? 'মডারেশন প্যানেল' : 'Moderation Console'}
                          </span>
                          <span className="text-xs text-neutral-400 truncate">
                            {formatNumber(pendingBooksCount)} {lang === 'bn' ? 'অপেক্ষমাণ' : 'pending'}
                          </span>
                        </div>
                      </div>
                      <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-4 h-4 text-neutral-400 shrink-0" />
                    </a>
                  )}

                  <section
                    aria-label={lang === 'bn' ? 'অ্যাকাউন্ট পরিচালনা' : 'Account Actions'}
                    className="flex flex-col"
                  >
                    <div className="pb-3 border-b border-[var(--line-subtle)]">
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
                        className="group w-full px-2 -mx-2 py-3.5 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/55 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[var(--ink)]">
                          <AnimatedIcon icon={Bell} motion="wiggle" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                          <span>{lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Notifications'}</span>
                        </span>
                        <span className="flex items-center gap-2 tabular-nums">
                          {unreadCount > 0 && (
                            <span className="text-xs font-bold text-[var(--brand)]">
                              {formatNumber(unreadCount)} {lang === 'bn' ? 'নতুন' : 'unread'}
                            </span>
                          )}
                          <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsEditModalOpen(true)}
                        className="group w-full px-2 -mx-2 py-3.5 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/55 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[var(--ink)]">
                          <AnimatedIcon icon={SlidersHorizontal} motion="pop" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                          <span>{t.profile.customizeChannel}</span>
                        </span>
                        <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-4 h-4 text-[var(--muted)]" />
                      </button>

                      {(() => {
                        const signOutArmed = isArmed('profile-sign-out');
                        return (
                          <button
                            type="button"
                            onClick={() => triggerDouble('profile-sign-out', () => setPendingSignOut(true))}
                            onDoubleClick={() => onDoubleTrigger('profile-sign-out', () => setPendingSignOut(true))}
                            title={
                              lang === 'bn'
                                ? 'সাইন আউট করতে ডাবল ক্লিক করুন'
                                : 'Double-click to sign out'
                            }
                            className={`group w-full px-2 -mx-2 py-3.5 rounded-lg flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                              signOutArmed
                                ? 'bg-[var(--danger)] text-white'
                                : 'hover:bg-[var(--danger-bg)]/65 text-[var(--danger)]'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
                              <AnimatedIcon icon={LogOut} motion="bounce" hoverOnly={!signOutArmed} className="w-4 h-4" />
                              <span>
                                {signOutArmed
                                  ? lang === 'bn'
                                    ? 'নিশ্চিত করতে আবার ক্লিক করুন'
                                    : 'Click again to sign out'
                                  : t.profile.logout}
                              </span>
                            </span>
                          </button>
                        );
                      })()}
                    </div>
                  </section>
                </aside>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* CUSTOMIZE CHANNEL / EDIT PROFILE MODAL                                */}
      {/* ===================================================================== */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => !editLoading && setIsEditModalOpen(false)}
        title={t.profile.customizeChannel}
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
                {lang === 'bn' ? 'কভার ব্যানার' : 'Channel Banner'}
              </span>
              {activeBanner && (() => {
                const remBanArmed = isArmed('remove-banner-edit');
                return (
                  <button
                    type="button"
                    onClick={() => triggerDouble('remove-banner-edit', () => setPendingRemoveBanner(true))}
                    onDoubleClick={() => onDoubleTrigger('remove-banner-edit', () => setPendingRemoveBanner(true))}
                    title={lang === 'bn' ? 'ব্যানার সরাতে ডাবল ক্লিক করুন' : 'Double-click to remove banner'}
                    className={`text-xs flex items-center gap-1 font-medium cursor-pointer rounded-md px-2 py-1 transition-colors ${
                      remBanArmed
                        ? 'bg-[var(--danger)] text-white'
                        : 'text-[var(--danger)] hover:underline'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {remBanArmed
                        ? lang === 'bn'
                          ? 'আবার ক্লিক'
                          : 'Click again'
                        : lang === 'bn'
                        ? 'মুছে ফেলুন'
                        : 'Remove'}
                    </span>
                  </button>
                );
              })()}
            </div>

            <div className="relative w-full h-24 rounded-lg overflow-hidden border border-[var(--line)] bg-gradient-to-r from-[#0F5E54] via-[#13544B] to-[#072B26]">
              {activeBanner && (
                <img src={activeBanner} alt="Banner Preview" className="w-full h-full object-cover" />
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
                {lang === 'bn' ? 'ব্যানার আপলোড' : 'Upload Banner'}
              </Button>
            </div>
          </div>

          <Input
            label={lang === 'bn' ? 'চ্যানেল নাম' : 'Channel Name'}
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            required
            maxLength={50}
          />

          <Input
            label={lang === 'bn' ? 'হ্যান্ডেল' : 'Handle'}
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value.toLowerCase())}
            required
            maxLength={30}
          />

          <Textarea
            label={lang === 'bn' ? 'পরিচিতি' : 'Description'}
            value={editBio}
            onChange={(e) => setEditBio(e.target.value)}
            maxLength={300}
            rows={3}
          />

          {/* Optional Author Portrait Settings */}
          <div className="flex flex-col gap-2.5 p-3.5 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {t.profile.authorPhotoLabel}
                </span>
                <span className="text-[11px] text-[var(--muted)] leading-snug">
                  {t.profile.authorPhotoDesc}
                </span>
              </div>
              {authorPhotoPreviewUrl && (() => {
                const remAuthArmed = isArmed('remove-author-photo-edit');
                return (
                  <button
                    type="button"
                    onClick={() => triggerDouble('remove-author-photo-edit', () => setPendingRemoveAuthorPhoto(true))}
                    onDoubleClick={() => onDoubleTrigger('remove-author-photo-edit', () => setPendingRemoveAuthorPhoto(true))}
                    title={lang === 'bn' ? 'ছবি সরাতে ডাবল ক্লিক করুন' : 'Double-click to remove photo'}
                    className={`text-xs flex items-center gap-1 font-medium cursor-pointer shrink-0 rounded-md px-2 py-1 transition-colors ${
                      remAuthArmed
                        ? 'bg-[var(--danger)] text-white'
                        : 'text-[var(--danger)] hover:underline'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {remAuthArmed
                        ? lang === 'bn'
                          ? 'আবার ক্লিক'
                          : 'Click again'
                        : lang === 'bn'
                        ? 'মুছে ফেলুন'
                        : 'Remove'}
                    </span>
                  </button>
                );
              })()}
            </div>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full overflow-hidden border border-[var(--line)] bg-[var(--surface)] shrink-0 flex items-center justify-center">
                {authorPhotoPreviewUrl ? (
                  <img src={authorPhotoPreviewUrl} alt="Author portrait" className="w-full h-full object-cover" />
                ) : (
                  <UserIcon className="w-5 h-5 text-[var(--muted)]" />
                )}
              </div>
              <input
                type="file"
                ref={authorPhotoInputRef}
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (file.size > 15 * 1024 * 1024) {
                    setEditError(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ১৫ MB হতে পারবে।' : 'Image must be under 15 MB.');
                    return;
                  }
                  setAuthorPhotoSource(file);
                }}
                className="hidden"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => authorPhotoInputRef.current?.click()}
                icon={<Camera className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {lang === 'bn' ? 'লেখকের ছবি দিন' : 'Upload Author Photo'}
              </Button>
            </div>

            <div className="pt-1 border-t border-[var(--line-subtle)]">
              <Switch
                label={t.profile.useProfileAvatarAsAuthor}
                checked={editUseAvatarAsAuthor}
                onChange={setEditUseAvatarAsAuthor}
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsEditModalOpen(false)}
              disabled={editLoading}
            >
              {t.states.cancel}
            </Button>
            <Button type="submit" variant="primary" loading={editLoading} disabled={editLoading}>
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

      <ImageEditorModal
        isOpen={!!authorPhotoSource}
        mode="avatar"
        initialImageFile={authorPhotoSource}
        onClose={() => setAuthorPhotoSource(null)}
        onApply={(r) => {
          if (authorPhotoPreviewUrl?.startsWith('blob:')) URL.revokeObjectURL(authorPhotoPreviewUrl);
          setAuthorPhotoFile(r.file);
          setAuthorPhotoPreviewUrl(r.previewUrl);
          setAuthorPhotoSource(null);
        }}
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
                      href={`#/${n.link.replace(/^#?\/+/, '')}`}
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

      {/* ===================================================================== */}
      {/* SENSITIVE ACTION WARNING & CONFIRMATION MODALS                        */}
      {/* ===================================================================== */}
      <ConfirmWarningModal
        isOpen={Boolean(pendingBookVisibility)}
        onClose={() => !visibilityUpdatingId && setPendingBookVisibility(null)}
        onConfirm={handleConfirmToggleVisibility}
        tone="warning"
        isLoading={Boolean(visibilityUpdatingId)}
        title={
          pendingBookVisibility?.is_private
            ? lang === 'bn'
              ? 'বইটি পাবলিক করবেন?'
              : 'Make this book public?'
            : lang === 'bn'
            ? 'বইটি ব্যক্তিগত করবেন?'
            : 'Make this book private?'
        }
        targetLabel={pendingBookVisibility?.title}
        description={
          pendingBookVisibility?.is_private
            ? lang === 'bn'
              ? 'পাবলিক করলে বইটি সকল পাঠকের জন্য ক্যাটালগে দৃশ্যমান হবে।'
              : 'Making this book public makes it visible to all readers.'
            : lang === 'bn'
            ? 'ব্যক্তিগত করলে বইটি শুধু আপনার চ্যানেল ও লাইব্রেরিতে থাকবে; অন্যরা খুঁজে পাবে না।'
            : 'Making this book private hides it from public browse and search results.'
        }
        confirmLabel={
          pendingBookVisibility?.is_private
            ? lang === 'bn'
              ? 'পাবলিক করুন'
              : 'Make Public'
            : lang === 'bn'
            ? 'ব্যক্তিগত করুন'
            : 'Make Private'
        }
      />

      <ConfirmWarningModal
        isOpen={Boolean(deletingBook)}
        onClose={() => !deleteInProgress && setDeletingBook(null)}
        onConfirm={handleConfirmDeleteOwnBook}
        tone="danger"
        isLoading={deleteInProgress}
        title={lang === 'bn' ? 'বইটি স্থায়ীভাবে মুছবেন?' : 'Permanently delete book?'}
        targetLabel={deletingBook?.title}
        description={
          lang === 'bn'
            ? 'স্থায়ী পদক্ষেপ: এই বইটি সমস্ত স্টোরেজ থেকে সম্পূর্ণভাবে মুছে ফেলা হবে এবং আর ফিরিয়ে আনা যাবে না।'
            : 'Permanent action: this book will be completely erased from all storage and cannot be recovered.'
        }
        confirmLabel={lang === 'bn' ? 'স্থায়ীভাবে মুছুন' : 'Delete Permanently'}
      />

      <CollectionFormModal
        isOpen={isCollectionFormOpen}
        onClose={() => {
          setIsCollectionFormOpen(false);
          setEditingCollection(null);
        }}
        initialCollection={editingCollection}
        onSubmit={handleSaveCollectionForm}
      />

      <BooklistGuideModal
        isOpen={isBooklistGuideOpen}
        onClose={() => setIsBooklistGuideOpen(false)}
        onCreateClick={() => {
          setEditingCollection(null);
          setIsCollectionFormOpen(true);
        }}
      />

      <ConfirmWarningModal
        isOpen={Boolean(pendingCollVisibility)}
        onClose={() => !collectionBusyId && setPendingCollVisibility(null)}
        onConfirm={handleConfirmToggleCollectionVisibility}
        tone="warning"
        isLoading={Boolean(collectionBusyId)}
        title={
          pendingCollVisibility?.is_public
            ? lang === 'bn'
              ? 'বুকলিস্টটি ব্যক্তিগত করবেন?'
              : 'Make booklist private?'
            : lang === 'bn'
            ? 'বুকলিস্টটি পাবলিক করবেন?'
            : 'Make booklist public?'
        }
        targetLabel={pendingCollVisibility?.name}
        description={
          pendingCollVisibility?.is_public
            ? lang === 'bn'
              ? 'ব্যক্তিগত করলে বুকলিস্টটি অন্য পাঠকদের প্রোফাইল ও তালিকা থেকে লুকানো থাকবে।'
              : 'Making this booklist private hides it from public profiles and directory.'
            : lang === 'bn'
            ? 'পাবলিক করলে সকল পাঠক আপনার বুকলিস্টটি দেখতে ও সেভ করতে পারবেন।'
            : 'Making this booklist public allows everyone to browse and save it.'
        }
        confirmLabel={t.states.confirm}
      />

      <ConfirmWarningModal
        isOpen={Boolean(pendingCollVisibilityEdit)}
        onClose={() => !collVisibilityEditBusy && setPendingCollVisibilityEdit(null)}
        onConfirm={handleConfirmCollVisibilityEdit}
        tone="warning"
        isLoading={collVisibilityEditBusy}
        title={
          pendingCollVisibilityEdit?.values.is_public
            ? lang === 'bn'
              ? 'বুকলিস্টটি পাবলিক করবেন?'
              : 'Make booklist public?'
            : lang === 'bn'
            ? 'বুকলিস্টটি ব্যক্তিগত করবেন?'
            : 'Make booklist private?'
        }
        targetLabel={pendingCollVisibilityEdit?.values.name}
        description={
          pendingCollVisibilityEdit?.values.is_public
            ? lang === 'bn'
              ? 'পাবলিক করলে সকল পাঠক এই বুকলিস্টটি দেখতে ও সেভ করতে পারবেন।'
              : 'Making this booklist public makes it visible to all readers.'
            : lang === 'bn'
            ? 'ব্যক্তিগত করলে বুকলিস্টটি অন্য পাঠকদের কাছ থেকে আড়ালে থাকবে।'
            : 'Making this booklist private hides it from public visitors.'
        }
        confirmLabel={t.states.save}
      />

      <ConfirmWarningModal
        isOpen={Boolean(deletingCollection)}
        onClose={() => !deleteCollectionInProgress && setDeletingCollection(null)}
        onConfirm={handleConfirmDeleteCollection}
        tone="danger"
        isLoading={deleteCollectionInProgress}
        title={t.collections.deleteCollection}
        targetLabel={deletingCollection?.name}
        description={t.collections.confirmDelete}
        confirmLabel={t.collections.deleteCollection}
      />

      <ConfirmWarningModal
        isOpen={pendingRemoveBanner}
        onClose={() => !removeBannerBusy && setPendingRemoveBanner(false)}
        onConfirm={handleRemoveBanner}
        tone="warning"
        isLoading={removeBannerBusy}
        title={lang === 'bn' ? 'চ্যানেল ব্যানার সরাবেন?' : 'Reset channel banner?'}
        description={
          lang === 'bn'
            ? 'আপনার বর্তমান কভার ব্যানারটি মুছে ডিফল্ট ব্যানার সক্রিয় করা হবে।'
            : 'Your custom cover banner will be removed and the default banner restored.'
        }
        confirmLabel={lang === 'bn' ? 'মুছে ফেলুন' : 'Remove'}
      />

      <ConfirmWarningModal
        isOpen={pendingRemoveAuthorPhoto}
        onClose={() => setPendingRemoveAuthorPhoto(false)}
        onConfirm={() => {
          if (authorPhotoPreviewUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(authorPhotoPreviewUrl);
          }
          setAuthorPhotoFile(null);
          setAuthorPhotoPreviewUrl(null);
          setPendingRemoveAuthorPhoto(false);
        }}
        tone="warning"
        title={lang === 'bn' ? 'লেখকের ছবি সরাবেন?' : 'Remove author photo?'}
        description={
          lang === 'bn'
            ? 'বর্তমান লেখকের পোর্ট্রেট ছবিটি সরানো হবে (সেভ করার পর স্থায়ী হবে)।'
            : 'The current author portrait image will be cleared when you save.'
        }
        confirmLabel={lang === 'bn' ? 'মুছে ফেলুন' : 'Remove'}
      />

      <ConfirmWarningModal
        isOpen={pendingSignOut}
        onClose={() => setPendingSignOut(false)}
        onConfirm={() => {
          setPendingSignOut(false);
          signOut();
        }}
        tone="warning"
        title={t.profile.logout}
        description={
          lang === 'bn'
            ? 'আপনি কি অ্যাকাউন্ট থেকে সাইন আউট করতে চান?'
            : 'Sign out of your e-bookBd account on this device?'
        }
        confirmLabel={t.profile.logout}
      />
    </div>
  );
};
