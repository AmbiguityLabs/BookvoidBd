import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  BookOpen,
  Calendar,
  Camera,
  Check,
  Download,
  Eye,
  FileText,
  Home,
  Info,
  Layers,
  PenLine,
  Rss,
  Search,
  Share2,
  Star,
  Upload,
  X,
} from 'lucide-react';
import type { AuthorSummary, Book } from '../../types';
import {
  getAuthorsDirectory,
  getBookPublicationSortTimestamp,
  getBooksByAuthor,
  getUserAuthorFollows,
  saveAuthorPhoto,
  supabase,
  toggleAuthorFollowDB,
  toggleAuthorNotifyDB,
} from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import type { ImageEditorResult } from '../../utils/image';
import { BookCoverVisual } from '../ui/BookCard';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState } from '../ui/States';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import {
  CreatorHeroCard,
  HexBadgeMedallion,
  buildCreatorBadges,
  type CreatorMenuOption,
} from '../ui/CreatorHeroCard';

interface AuthorsScreenProps {
  authorName: string | null;
  onSelectAuthor: (authorName: string) => void;
  onBackToDirectory: () => void;
  onBackToBrowse: () => void;
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onUploadForAuthor?: (authorName: string) => void;
}

type DirectorySort = 'books' | 'downloads' | 'latest_pub' | 'name';
type AuthorBooksSort = 'pub_year_desc' | 'pub_year_asc' | 'newest' | 'downloads' | 'rating';
type AuthorDetailTab = 'overview' | 'works' | 'timeline' | 'about';

const FOLLOWED_AUTHORS_KEY = 'ebookbd_followed_authors_v1';
const NOTIFIED_AUTHORS_KEY = 'ebookbd_notified_authors_v1';

function readStringSet(key: string): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function writeStringSet(key: string, set: Set<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {}
}

function AuthorAvatar({
  name,
  avatarUrl,
  size = 'md',
}: {
  name: string;
  avatarUrl: string | null;
  size?: 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);

  const dim = size === 'lg' ? 'w-20 h-20 text-2xl' : 'w-16 h-16 text-xl';
  const initial = (name || '?').trim().charAt(0).toUpperCase();

  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dim} rounded-full object-cover bg-[var(--surface-subtle)] ring-3 ring-[var(--surface)] shadow-md shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${dim} rounded-full bg-gradient-to-br from-[#0F5E54] to-[#052320] text-[#B2DDD6] font-display font-bold flex items-center justify-center ring-3 ring-[var(--surface)] shadow-md shrink-0 select-none`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export const AuthorsScreen: React.FC<AuthorsScreenProps> = ({
  authorName,
  onSelectAuthor,
  onBackToDirectory,
  onBackToBrowse,
  onSelectBook,
  onQuickRead,
  onUploadForAuthor,
}) => {
  const { user } = useAuth();
  const { t, formatNumber, formatDate, lang } = useI18n();
  const [toastMsg, showToast] = useToast(3000);

  // Directory State
  const [authors, setAuthors] = useState<AuthorSummary[]>([]);
  const [dirLoading, setDirLoading] = useState(true);
  const [dirError, setDirError] = useState<string | null>(null);
  const [dirQuery, setDirQuery] = useState('');
  const [dirSort, setDirSort] = useState<DirectorySort>('books');

  // Author Detail State
  const [detailTab, setDetailTab] = useState<AuthorDetailTab>('overview');
  const [authorBooks, setAuthorBooks] = useState<Book[]>([]);
  const [authorAvatar, setAuthorAvatar] = useState<string | null>(null);
  const [authorBio, setAuthorBio] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [booksSort, setBooksSort] = useState<AuthorBooksSort>('pub_year_desc');
  const [yearFilter, setYearFilter] = useState<'all' | 'unlisted' | number>('all');

  // Follow & Notify local preferences
  const [followedAuthors, setFollowedAuthors] = useState<Set<string>>(() =>
    readStringSet(FOLLOWED_AUTHORS_KEY)
  );
  const [notifiedAuthors, setNotifiedAuthors] = useState<Set<string>>(() =>
    readStringSet(NOTIFIED_AUTHORS_KEY)
  );

  // Optional Author Photo & Bio Editor State
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isPhotoEditorOpen, setIsPhotoEditorOpen] = useState(false);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);

  const [isBioModalOpen, setIsBioModalOpen] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [isSavingBio, setIsSavingBio] = useState(false);

  // Load Directory (also gives us real rank for author detail)
  const loadDirectory = async () => {
    setDirLoading(true);
    setDirError(null);
    try {
      const list = await getAuthorsDirectory();
      setAuthors(list);
    } catch (err) {
      setDirError(toUserFriendlyError(err, lang));
    } finally {
      setDirLoading(false);
    }
  };

  useEffect(() => {
    loadDirectory();
  }, []);

  useEffect(() => {
    let active = true;
    if (!user?.id) return;
    getUserAuthorFollows(user.id).then((res) => {
      if (!active || !res.fromDb) return;
      setFollowedAuthors(res.followed);
      setNotifiedAuthors(res.notified);
      writeStringSet(FOLLOWED_AUTHORS_KEY, res.followed);
      writeStringSet(NOTIFIED_AUTHORS_KEY, res.notified);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Load Author Books
  const loadAuthorWorks = async (targetName: string) => {
    setDetailLoading(true);
    setDetailError(null);
    setYearFilter('all');
    try {
      const res = await getBooksByAuthor(targetName);
      setAuthorBooks(res.books);
      setAuthorAvatar(res.avatar_url);
      setAuthorBio(res.bio);
    } catch (err) {
      setDetailError(toUserFriendlyError(err, lang));
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (authorName) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      setDetailTab('overview');
      loadAuthorWorks(authorName);
    }
  }, [authorName]);

  useEffect(() => {
    const onChanged = () => {
      loadDirectory();
      if (authorName) loadAuthorWorks(authorName);
    };
    window.addEventListener('ebookbd:books_changed', onChanged);
    return () => window.removeEventListener('ebookbd:books_changed', onChanged);
  }, [authorName]);

  const rankedAuthorsByDownloads = useMemo(() => {
    const list = [...authors].sort(
      (a, b) => b.total_downloads - a.total_downloads || b.book_count - a.book_count
    );
    const map = new Map<string, number>();
    list.forEach((a, idx) => map.set(a.name.trim().toLowerCase(), idx + 1));
    return map;
  }, [authors]);

  const filteredAuthors = useMemo(() => {
    const q = dirQuery.trim().toLowerCase();
    let list = q
      ? authors.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            a.categories.some((c) => c.toLowerCase().includes(q))
        )
      : [...authors];

    list.sort((a, b) => {
      switch (dirSort) {
        case 'downloads':
          return b.total_downloads - a.total_downloads || b.book_count - a.book_count;
        case 'latest_pub': {
          const yrA = a.latest_year ?? 0;
          const yrB = b.latest_year ?? 0;
          if (yrA !== yrB) return yrB - yrA;
          return b.latest_upload_at.localeCompare(a.latest_upload_at);
        }
        case 'name':
          return a.name.localeCompare(b.name);
        case 'books':
        default:
          return b.book_count - a.book_count || b.total_downloads - a.total_downloads;
      }
    });
    return list;
  }, [authors, dirQuery, dirSort]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    let hasUnlisted = false;
    for (const b of authorBooks) {
      if (typeof b.published_year === 'number' && b.published_year > 0) {
        yrs.add(b.published_year);
      } else {
        hasUnlisted = true;
      }
    }
    return {
      years: Array.from(yrs).sort((a, b) => b - a),
      hasUnlisted,
    };
  }, [authorBooks]);

  const sortedAuthorBooks = useMemo(() => {
    let list = [...authorBooks];
    if (yearFilter === 'unlisted') {
      list = list.filter((b) => !b.published_year);
    } else if (typeof yearFilter === 'number') {
      list = list.filter((b) => b.published_year === yearFilter);
    }

    list.sort((a, b) => {
      switch (booksSort) {
        case 'pub_year_desc': {
          const tsA = getBookPublicationSortTimestamp(a);
          const tsB = getBookPublicationSortTimestamp(b);
          return tsB - tsA;
        }
        case 'pub_year_asc': {
          const tsA = getBookPublicationSortTimestamp(a);
          const tsB = getBookPublicationSortTimestamp(b);
          return tsA - tsB;
        }
        case 'downloads':
          return (b.download_count || 0) - (a.download_count || 0);
        case 'rating':
          return (b.rating_avg || 0) - (a.rating_avg || 0);
        case 'newest':
        default:
          return b.created_at.localeCompare(a.created_at);
      }
    });
    return list;
  }, [authorBooks, yearFilter, booksSort]);

  const timelineGroups = useMemo(() => {
    const map = new Map<string, Book[]>();
    const ordered = [...authorBooks].sort(
      (a, b) => getBookPublicationSortTimestamp(b) - getBookPublicationSortTimestamp(a)
    );
    for (const b of ordered) {
      const key =
        typeof b.published_year === 'number' && b.published_year > 0
          ? String(b.published_year)
          : 'unlisted';
      const arr = map.get(key) || [];
      arr.push(b);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [authorBooks]);

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast(lang === 'bn' ? 'ছবি ১০ MB এর কম হতে হবে।' : 'Image must be under 10 MB.');
      return;
    }
    setPhotoFile(file);
    setIsPhotoEditorOpen(true);
  };

  const handlePhotoApplied = async (result: ImageEditorResult) => {
    if (!user || !authorName) return;
    setIsSavingPhoto(true);
    try {
      const ext = result.file.name.split('.').pop() || 'webp';
      const safeSlug =
        encodeURIComponent(authorName.trim()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'author';
      const path = `${user.id}/author_${safeSlug}_${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(path, result.file, {
          upsert: true,
          cacheControl: '31536000',
          contentType: result.file.type,
        });

      let publicUrl = result.previewUrl;
      if (!uploadErr) {
        const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
        publicUrl = urlData.publicUrl;
      }

      await saveAuthorPhoto(authorName, publicUrl);
      setAuthorAvatar(publicUrl);
      showToast(t.authors.photoUpdated);
    } catch (err) {
      showToast(toUserFriendlyError(err, lang));
    } finally {
      setIsSavingPhoto(false);
      setIsPhotoEditorOpen(false);
    }
  };

  const handleSaveBio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !authorName) return;
    setIsSavingBio(true);
    try {
      const clean = bioDraft.trim() || null;
      await saveAuthorPhoto(authorName, authorAvatar, clean);
      setAuthorBio(clean);
      setIsBioModalOpen(false);
      showToast(lang === 'bn' ? 'লেখকের পরিচিতি সংরক্ষিত হয়েছে।' : 'Author bio updated.');
    } catch (err) {
      showToast(toUserFriendlyError(err, lang));
    } finally {
      setIsSavingBio(false);
    }
  };

  const handleShareAuthor = async () => {
    if (!authorName) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}#/author/${encodeURIComponent(authorName)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${authorName} — ${t.app.name}`,
          text: `${authorName} — ${t.authors.title}`,
          url: shareUrl,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard?.writeText(shareUrl);
      showToast(t.authors.authorLinkCopied);
    } catch {
      showToast(t.authors.authorLinkCopied);
    }
  };

  const toggleFollowAuthor = (name: string) => {
    const key = name.trim().toLowerCase();
    const next = new Set(followedAuthors);
    const nowFollowing = !next.has(key);
    if (nowFollowing) next.add(key);
    else next.delete(key);
    setFollowedAuthors(next);
    writeStringSet(FOLLOWED_AUTHORS_KEY, next);
    if (user?.id) {
      toggleAuthorFollowDB(user.id, name, nowFollowing).catch(() => {});
    }
    showToast(
      nowFollowing
        ? lang === 'bn'
          ? `${name} অনুসরণ করা হচ্ছে`
          : `Following ${name}`
        : lang === 'bn'
        ? 'অনুসরণ বাতিল করা হয়েছে'
        : `Unfollowed ${name}`
    );
  };

  const toggleNotifyAuthor = (name: string) => {
    const key = name.trim().toLowerCase();
    const next = new Set(notifiedAuthors);
    const active = !next.has(key);
    if (active) next.add(key);
    else next.delete(key);
    setNotifiedAuthors(next);
    writeStringSet(NOTIFIED_AUTHORS_KEY, next);
    if (user?.id) {
      toggleAuthorNotifyDB(user.id, name, active).catch(() => {});
    }
    showToast(
      active
        ? lang === 'bn'
          ? 'নতুন বইয়ের নোটিফিকেশন চালু হয়েছে'
          : 'New release alerts enabled'
        : lang === 'bn'
        ? 'নোটিফিকেশন বন্ধ করা হয়েছে'
        : 'Alerts muted'
    );
  };

  const renderBookCard = (book: Book) => {
    const pubLabel = book.published_date
      ? formatDate(book.published_date)
      : book.published_year
      ? formatNumber(book.published_year)
      : null;

    return (
      <article
        key={book.id}
        onClick={() => onSelectBook(book)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectBook(book);
          }
        }}
        className="group rounded-xl border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)]/50 p-2.5 sm:p-3 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer text-left min-w-0"
      >
        <div className="flex flex-col gap-2.5 min-w-0">
          <div className="relative aspect-[2/3] w-full rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)]">
            <BookCoverVisual book={book} size="md" />
          </div>

          <div className="flex flex-col min-w-0 gap-1">
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] tabular-nums text-[var(--muted)] truncate">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--brand)] shrink-0">
                <Calendar className="w-3 h-3 shrink-0" />
                <span>{pubLabel || formatDate(book.created_at)}</span>
              </span>
              {book.category && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{book.category}</span>
                </>
              )}
            </div>

            <h3 className="text-[13px] sm:text-sm font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug">
              {book.title}
            </h3>

            {book.edition_label && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[var(--brand)] font-semibold truncate">
                <Layers className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{book.edition_label}</span>
              </span>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums truncate pt-0.5">
              <span className="inline-flex items-center gap-0.5 shrink-0">
                <Download className="w-3 h-3" />
                <span>{formatNumber(book.download_count)}</span>
              </span>
              {book.pages ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    <FileText className="w-3 h-3" />
                    <span>{formatNumber(book.pages)}</span>
                  </span>
                </>
              ) : null}
              {book.rating_avg > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 text-[var(--ink)] font-medium shrink-0">
                    <Star className="w-3 h-3 text-amber-500" fill="currentColor" />
                    <span>{book.rating_avg.toFixed(1)}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--line-subtle)] flex items-center gap-1.5">
          {onQuickRead ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickRead(book);
              }}
              className="w-full min-h-[32px] px-2.5 rounded-lg bg-[var(--surface-subtle)]/75 hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] hover:border-[var(--brand)] border border-[var(--line)] text-[var(--ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{t.home.readNow}</span>
            </button>
          ) : (
            <span className="w-full min-h-[32px] px-2.5 rounded-lg bg-[var(--surface-subtle)]/75 border border-[var(--line)] group-hover:border-[var(--brand)]/50 group-hover:text-[var(--brand)] text-[var(--ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{t.home.readNow}</span>
            </span>
          )}
        </div>
      </article>
    );
  };

  // ============================================================================
  // AUTHOR DETAIL VIEW
  // ============================================================================
  if (authorName) {
    const authorKey = authorName.trim().toLowerCase();
    const isFollowing = followedAuthors.has(authorKey);
    const isNotified = notifiedAuthors.has(authorKey);
    const totalDownloads = authorBooks.reduce((acc, b) => acc + (b.download_count || 0), 0);
    const totalViews = authorBooks.reduce((acc, b) => acc + (b.view_count || 0), 0);
    const ratedBooks = authorBooks.filter((b) => b.rating_count > 0 && b.rating_avg > 0);
    const avgRating =
      ratedBooks.length > 0
        ? ratedBooks.reduce((acc, b) => acc + b.rating_avg * b.rating_count, 0) /
          ratedBooks.reduce((acc, b) => acc + b.rating_count, 0)
        : 0;
    const earliest = availableYears.years[availableYears.years.length - 1];
    const latest = availableYears.years[0];
    const categories = Array.from(new Set(authorBooks.map((b) => b.category).filter(Boolean)));
    const authorRank = rankedAuthorsByDownloads.get(authorKey);

    const subtitleParts: string[] = [];
    if (earliest && latest) {
      subtitleParts.push(t.authors.yearsSpan(formatNumber(earliest), formatNumber(latest)));
    }
    if (categories.length > 0) {
      subtitleParts.push(categories.slice(0, 2).join(' · '));
    }

    const menuOptions: CreatorMenuOption[] = [
      {
        label: t.authors.shareAuthor,
        icon: Share2,
        onClick: handleShareAuthor,
      },
      ...(user
        ? [
            {
              label: authorAvatar ? t.authors.changePhoto : t.authors.setPhoto,
              icon: Camera,
              onClick: () => photoInputRef.current?.click(),
            },
            {
              label: t.authors.editBio,
              icon: PenLine,
              onClick: () => {
                setBioDraft(authorBio || '');
                setIsBioModalOpen(true);
              },
            },
          ]
        : []),
      ...(onUploadForAuthor
        ? [
            {
              label: t.authors.uploadBookForAuthor,
              icon: Upload,
              onClick: () => onUploadForAuthor(authorName),
            },
          ]
        : []),
    ];

    const badges = buildCreatorBadges({
      booksCount: authorBooks.length,
      downloadsCount: totalDownloads,
      avgRating,
      lang,
    });

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 pb-24 sm:pb-16 flex flex-col gap-5">
        {toastMsg && (
          <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold shadow-lg">
            {toastMsg}
          </div>
        )}

        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handlePhotoFileChange}
        />

        {/* Compact Top Back Navigation */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToDirectory}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.authors.backToAuthors}</span>
          </button>
        </div>

        {/* Creator-Style Author Hero Card + Top Horizontal Tabs */}
        <CreatorHeroCard
          compact={detailTab !== 'overview'}
          tabs={[
            { id: 'overview', label: t.profile.overview, icon: Home },
            {
              id: 'works',
              label: t.authors.tabWorks,
              icon: BookOpen,
              count: authorBooks.length,
            },
            { id: 'timeline', label: t.authors.tabTimeline, icon: Calendar },
            { id: 'about', label: t.authors.tabAbout, icon: Info },
          ]}
          activeTabId={detailTab}
          onSelectTab={(id) => {
            setDetailTab(id as AuthorDetailTab);
            if (window.scrollY > 120) {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          backdropCoverUrls={authorBooks.map((b) => b.cover_url)}
          avatarUrl={authorAvatar}
          avatarFallbackLetter={(authorName || '?').trim().charAt(0).toUpperCase()}
          onEditAvatar={user && !isSavingPhoto ? () => photoInputRef.current?.click() : undefined}
          editAvatarTitle={authorAvatar ? t.authors.changePhoto : t.authors.setPhoto}
          onShare={handleShareAuthor}
          shareLabel={t.authors.shareAuthor}
          menuOptions={menuOptions}
          rankBadgeText={
            authorRank
              ? t.authors.authorRank(formatNumber(authorRank))
              : t.authors.title
          }
          rankBadgeIcon={Award}
          displayName={authorName}
          subtitle={subtitleParts.length > 0 ? subtitleParts.join(' · ') : t.authors.booksCount(formatNumber(authorBooks.length))}
          bio={authorBio || undefined}
          primaryAction={{
            label: isFollowing ? t.authors.followingAuthor : t.authors.followAuthor,
            icon: isFollowing ? Check : Rss,
            onClick: () => toggleFollowAuthor(authorName),
            active: isFollowing,
          }}
          sideAction={{
            icon: Bell,
            label: lang === 'bn' ? 'বিজ্ঞপ্তি' : 'Alerts',
            onClick: () => toggleNotifyAuthor(authorName),
            active: isNotified,
          }}
          secondaryLeftAction={
            onUploadForAuthor
              ? {
                  label: t.authors.uploadBookForAuthor,
                  icon: Upload,
                  onClick: () => onUploadForAuthor(authorName),
                }
              : {
                  label: t.authors.tabWorks,
                  icon: BookOpen,
                  onClick: () => setDetailTab('works'),
                }
          }
          secondaryRightAction={{
            label: t.authors.shareAuthor,
            icon: Share2,
            onClick: handleShareAuthor,
          }}
          stats={[
            {
              label: t.profile.statBooks,
              value: formatNumber(authorBooks.length),
              icon: BookOpen,
              onClick: () => {
                setDetailTab('works');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              },
            },
            {
              label: t.profile.statDownloads,
              value: formatNumber(totalDownloads),
              icon: Download,
            },
            {
              label: t.profile.statViews,
              value: formatNumber(totalViews),
              icon: Eye,
            },
            {
              label: t.profile.statRating,
              value: avgRating > 0 ? avgRating.toFixed(1) : '—',
              icon: Star,
            },
          ]}
          badges={badges}
          badgesTitle={t.profile.badgesTitle}
          showAllLabel={(n) => t.profile.showAllBadges(formatNumber(n))}
          hideBadgesLabel={t.profile.hideBadges}
        />

        {/* Tab Body */}
        {detailTab === 'overview' && (
          <div className="flex flex-col gap-5 pt-1 animate-fade-in">
            <div className="flex items-center justify-between border-b border-[var(--line-subtle)] pb-2.5">
              <h2 className="text-base sm:text-lg font-display font-bold text-[var(--ink)]">
                {t.authors.tabWorks}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDetailTab('works');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="text-xs font-semibold text-[var(--brand)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.home.viewAll} →
              </button>
            </div>

            {detailLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="aspect-[2/3] rounded-xl bg-[var(--surface-subtle)] shimmer-paper" />
                ))}
              </div>
            ) : detailError ? (
              <ErrorState message={detailError} onRetry={() => loadAuthorWorks(authorName)} />
            ) : sortedAuthorBooks.length === 0 ? (
              <EmptyState title={t.authors.emptyTitle} description={t.authors.emptyDesc} />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-4">
                {sortedAuthorBooks.slice(0, 4).map(renderBookCard)}
              </div>
            )}
          </div>
        )}

        {detailTab === 'works' && (
          <div className="flex flex-col gap-4 pt-1 animate-fade-in">
            {/* Publication Year Chips + Sort Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line-subtle)]">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
                <button
                  type="button"
                  onClick={() => setYearFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs shrink-0 cursor-pointer transition-colors border ${
                    yearFilter === 'all'
                      ? 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] font-semibold shadow-2xs'
                      : 'bg-[var(--surface-subtle)]/75 border-transparent text-[var(--muted)] font-medium hover:text-[var(--ink)]'
                  }`}
                >
                  {t.authors.allYears}
                </button>

                {availableYears.years.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setYearFilter(yr)}
                    className={`px-3 py-1.5 rounded-lg text-xs shrink-0 tabular-nums cursor-pointer transition-colors border ${
                      yearFilter === yr
                        ? 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] font-semibold shadow-2xs'
                        : 'bg-[var(--surface-subtle)]/75 border-transparent text-[var(--muted)] font-medium hover:text-[var(--ink)]'
                    }`}
                  >
                    {formatNumber(yr)}
                  </button>
                ))}

                {availableYears.hasUnlisted && availableYears.years.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setYearFilter('unlisted')}
                    className={`px-3 py-1.5 rounded-lg text-xs shrink-0 cursor-pointer transition-colors border ${
                      yearFilter === 'unlisted'
                        ? 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] font-semibold shadow-2xs'
                        : 'bg-[var(--surface-subtle)]/75 border-transparent text-[var(--muted)] font-medium hover:text-[var(--ink)]'
                    }`}
                  >
                    {t.authors.unspecifiedYear}
                  </button>
                )}
              </div>

              <select
                value={booksSort}
                onChange={(e) => setBooksSort(e.target.value as AuthorBooksSort)}
                aria-label={t.browse.sort}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <option value="pub_year_desc">{t.authors.pubYearNewest}</option>
                <option value="pub_year_asc">{t.authors.pubYearOldest}</option>
                <option value="newest">{t.authors.uploadNewest}</option>
                <option value="downloads">{t.authors.popularDownloads}</option>
                <option value="rating">{t.authors.topRated}</option>
              </select>
            </div>

            {detailLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="aspect-[2/3] rounded-xl bg-[var(--surface-subtle)] shimmer-paper" />
                ))}
              </div>
            ) : detailError ? (
              <ErrorState message={detailError} onRetry={() => loadAuthorWorks(authorName)} />
            ) : sortedAuthorBooks.length === 0 ? (
              <EmptyState title={t.authors.emptyTitle} description={t.authors.emptyDesc} />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-4">
                {sortedAuthorBooks.map(renderBookCard)}
              </div>
            )}
          </div>
        )}

        {detailTab === 'timeline' && (
          <div className="flex flex-col gap-5 pt-1">
            {detailLoading ? (
              <div className="h-40 rounded-xl bg-[var(--surface-subtle)] shimmer-paper" />
            ) : timelineGroups.length === 0 ? (
              <EmptyState title={t.authors.emptyTitle} description={t.authors.emptyDesc} />
            ) : (
              timelineGroups.map(([yrKey, booksInYear]) => (
                <section key={yrKey} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--line-subtle)]">
                    <h2 className="text-base font-display font-bold text-[var(--ink)] tabular-nums">
                      {yrKey === 'unlisted'
                        ? t.authors.unspecifiedYear
                        : formatNumber(Number(yrKey))}
                    </h2>
                    <span className="text-xs text-[var(--muted)] tabular-nums">
                      {t.authors.booksCount(formatNumber(booksInYear.length))}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-4">
                    {booksInYear.map(renderBookCard)}
                  </div>
                </section>
              ))
            )}
          </div>
        )}

        {detailTab === 'about' && (
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] p-5 sm:p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--line-subtle)]">
              <h2 className="text-base font-display font-bold text-[var(--ink)]">
                {t.authors.tabAbout}
              </h2>
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setBioDraft(authorBio || '');
                    setIsBioModalOpen(true);
                  }}
                  className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                >
                  {t.authors.editBio}
                </button>
              )}
            </div>

            <p className="text-sm text-[var(--muted)] leading-relaxed whitespace-pre-line">
              {authorBio || t.authors.bioPlaceholder}
            </p>

            <dl className="divide-y divide-[var(--line-subtle)] text-xs sm:text-sm">
              <div className="py-3 flex items-center justify-between gap-3">
                <dt className="text-[var(--muted)]">{t.upload.author}</dt>
                <dd className="font-semibold text-[var(--ink)]">{authorName}</dd>
              </div>
              {earliest && latest && (
                <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                  <dt className="text-[var(--muted)]">{t.authors.tabTimeline}</dt>
                  <dd className="font-medium text-[var(--ink)]">
                    {t.authors.yearsSpan(formatNumber(earliest), formatNumber(latest))}
                  </dd>
                </div>
              )}
              {categories.length > 0 && (
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-[var(--muted)]">{t.book.category}</dt>
                  <dd className="font-medium text-[var(--ink)] text-right">
                    {categories.join(' · ')}
                  </dd>
                </div>
              )}
              <div className="py-3 flex items-center justify-between gap-3 tabular-nums">
                <dt className="text-[var(--muted)]">{t.profile.statDownloads}</dt>
                <dd className="font-semibold text-[var(--ink)]">{formatNumber(totalDownloads)}</dd>
              </div>
            </dl>
          </section>
        )}

        <ImageEditorModal
          isOpen={isPhotoEditorOpen}
          onClose={() => setIsPhotoEditorOpen(false)}
          initialImageFile={photoFile}
          initialImageUrl={authorAvatar}
          mode="avatar"
          onApply={handlePhotoApplied}
        />

        <Modal
          isOpen={isBioModalOpen}
          onClose={() => !isSavingBio && setIsBioModalOpen(false)}
          title={t.authors.editBio}
          maxWidth="md"
        >
          <form onSubmit={handleSaveBio} className="flex flex-col gap-4">
            <Textarea
              label={authorName}
              value={bioDraft}
              onChange={(e) => setBioDraft(e.target.value)}
              rows={4}
              maxLength={400}
              placeholder={t.authors.bioPlaceholder}
            />
            <div className="flex justify-end gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsBioModalOpen(false)}
                disabled={isSavingBio}
              >
                {t.states.cancel}
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={isSavingBio}>
                {t.authors.saveBio}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // ============================================================================
  // AUTHORS DIRECTORY VIEW
  // ============================================================================
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Header + Browse/Authors Mode Toggle + Search */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="flex flex-col gap-2 min-w-0">
          <div className="inline-flex items-center self-start rounded-lg bg-[var(--surface-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={onBackToBrowse}
              className="px-3 py-1 rounded-md text-[var(--muted)] hover:text-[var(--ink)] font-medium transition-colors cursor-pointer"
            >
              {t.browse.modeBooks}
            </button>
            <span className="px-3 py-1 rounded-md bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs">
              {t.browse.modeAuthors}
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
            {t.authors.title}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--muted)] max-w-2xl">
            {t.authors.subtitle}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <div className="group relative w-full sm:w-[260px]">
            <AnimatedIcon
              icon={Search}
              motion="pop"
              hoverOnly
              className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="search"
              value={dirQuery}
              onChange={(e) => setDirQuery(e.target.value)}
              placeholder={t.authors.searchPlaceholder}
              aria-label={t.authors.searchPlaceholder}
              className="w-full min-h-[40px] pl-10 pr-8 rounded-lg bg-[var(--surface-subtle)]/90 focus:bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 text-sm transition-colors"
            />
            {dirQuery && (
              <button
                type="button"
                onClick={() => setDirQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--ink)] p-1 rounded-full cursor-pointer"
                aria-label="Clear"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={dirSort}
            onChange={(e) => setDirSort(e.target.value as DirectorySort)}
            aria-label={t.browse.sort}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)] text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 cursor-pointer"
          >
            <option value="books">{t.authors.sortMostBooks}</option>
            <option value="latest_pub">{t.authors.sortLatestPub}</option>
            <option value="downloads">{t.authors.sortDownloads}</option>
            <option value="name">{t.authors.sortNameAsc}</option>
          </select>
        </div>
      </div>

      {/* Authors Showcase Grid */}
      {dirLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-64 rounded-2xl bg-[var(--surface-subtle)] shimmer-paper" />
          ))}
        </div>
      ) : dirError ? (
        <ErrorState message={dirError} onRetry={loadDirectory} />
      ) : filteredAuthors.length === 0 ? (
        <EmptyState
          title={t.authors.emptyTitle}
          description={t.authors.emptyDesc}
          actionLabel={dirQuery ? t.browse.clearFilters : undefined}
          onAction={dirQuery ? () => setDirQuery('') : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAuthors.map((author) => {
            const rank = rankedAuthorsByDownloads.get(author.name.trim().toLowerCase());
            const unlockedBadges = buildCreatorBadges({
              booksCount: author.book_count,
              downloadsCount: author.total_downloads,
              avgRating: author.avg_rating,
              lang,
            }).filter((b) => b.unlocked);

            const coverBackdrops = author.preview_covers
              .map((c) => c.cover_url)
              .filter((u): u is string => Boolean(u));

            return (
              <button
                key={author.slug}
                type="button"
                onClick={() => onSelectAuthor(author.name)}
                className="group touch-press text-center rounded-2xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--brand)]/50 shadow-card overflow-hidden transition-all flex flex-col cursor-pointer"
              >
                {/* Mini Hero Banner + Overlapping Portrait */}
                <div className="relative h-24 w-full bg-gradient-to-br from-[#0F5E54] via-[#134E46] to-[#082420] dark:from-[#0A1F1D] dark:via-[#122D2A] dark:to-[#071110] overflow-hidden">
                  {coverBackdrops.length > 0 && (
                    <div aria-hidden="true" className="absolute inset-0 grid grid-cols-3 gap-0.5 opacity-30 blur-[1px]">
                      {coverBackdrops.slice(0, 3).map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ))}
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[var(--surface)] via-[var(--surface)]/55 to-transparent"
                  />
                  {rank && (
                    <span className="absolute top-2.5 left-3 text-[11px] font-bold tracking-wide text-white/95 bg-black/45 backdrop-blur-xs px-2 py-0.5 rounded-md tabular-nums">
                      #{formatNumber(rank)}
                    </span>
                  )}
                </div>

                {/* Centered Portrait overlapping banner */}
                <div className="-mt-9 relative z-10 flex justify-center">
                  <AuthorAvatar name={author.name} avatarUrl={author.avatar_url} size="md" />
                </div>

                {/* Centered Identity & Metrics */}
                <div className="px-4 pt-2.5 pb-4 flex-1 flex flex-col items-center gap-2.5 min-w-0">
                  <div className="flex flex-col items-center gap-0.5 min-w-0 w-full">
                    <h2 className="text-base font-display font-bold text-[var(--brand)] group-hover:underline transition-colors truncate max-w-full">
                      {author.name}
                    </h2>
                    <div className="flex items-center justify-center gap-2 text-[11px] text-[var(--muted)] tabular-nums">
                      {author.earliest_year && author.latest_year && (
                        <span>
                          {t.authors.yearsSpan(
                            formatNumber(author.earliest_year),
                            formatNumber(author.latest_year)
                          )}
                        </span>
                      )}
                      {author.earliest_year && author.latest_year && author.categories.length > 0 && (
                        <span aria-hidden="true">·</span>
                      )}
                      {author.categories.length > 0 && (
                        <span className="truncate max-w-[140px]">{author.categories[0]}</span>
                      )}
                    </div>
                  </div>

                  {/* Mini 3-column metrics strip */}
                  <div className="w-full py-2.5 border-y border-[var(--line-subtle)] grid grid-cols-3 gap-2 text-center tabular-nums">
                    <div className="flex flex-col items-center">
                      <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                        {formatNumber(author.book_count)}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        {t.profile.statBooks}
                      </span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                        {formatNumber(author.total_downloads)}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        {t.profile.statDownloads}
                      </span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                        {author.avg_rating > 0 ? author.avg_rating.toFixed(1) : '—'}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        {t.profile.statRating}
                      </span>
                    </div>
                  </div>

                  {/* Mini Unlocked Hexagonal Badges or Book Covers */}
                  <div className="w-full flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1 min-w-0">
                      {author.preview_covers.slice(0, 4).map((cv) => (
                        <div
                          key={cv.book_id}
                          title={cv.title}
                          className="w-6 aspect-[2/3] rounded-[2px] overflow-hidden bg-[var(--surface-subtle)] ring-1 ring-black/10 shrink-0"
                        >
                          {cv.cover_url ? (
                            <img
                              src={cv.cover_url}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-[#1B332F] text-[#ECF4F2] p-0.5 flex items-end justify-center">
                              <span className="text-[6px] font-bold truncate">{cv.title}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {unlockedBadges.length > 0 && (
                      <div className="flex items-center -space-x-1 shrink-0">
                        {unlockedBadges.slice(0, 3).map((b) => (
                          <HexBadgeMedallion key={b.id} badge={b} size="sm" />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
