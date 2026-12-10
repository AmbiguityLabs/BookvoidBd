import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Camera,
  Download,
  FileText,
  Layers,
  PenLine,
  Search,
  Star,
  Upload,
  X,
} from 'lucide-react';
import type { AuthorSummary, Book } from '../../types';
import {
  getAuthorsDirectory,
  getBookPublicationSortTimestamp,
  getBooksByAuthor,
  saveAuthorPhoto,
  supabase,
} from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';
import type { ImageEditorResult } from '../../utils/image';
import { BookCoverVisual } from '../ui/BookCard';
import { ImageEditorModal } from '../ui/ImageEditorModal';
import { EmptyState, ErrorState } from '../ui/States';
import { AnimatedIcon } from '../ui/AnimatedIcon';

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

  const dim = size === 'lg' ? 'w-20 h-20 sm:w-24 sm:h-24 text-2xl' : 'w-14 h-14 sm:w-16 sm:h-16 text-lg';
  const initial = (name || '?').trim().charAt(0).toUpperCase();

  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dim} rounded-full object-cover bg-[var(--surface-subtle)] ring-2 ring-[var(--line-subtle)] shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${dim} rounded-full bg-[var(--brand-50)] text-[var(--brand)] font-display font-bold flex items-center justify-center ring-1 ring-[var(--brand)]/20 shrink-0 select-none`}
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
  const [authorBooks, setAuthorBooks] = useState<Book[]>([]);
  const [authorAvatar, setAuthorAvatar] = useState<string | null>(null);
  const [authorBio, setAuthorBio] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [booksSort, setBooksSort] = useState<AuthorBooksSort>('pub_year_desc');
  const [yearFilter, setYearFilter] = useState<'all' | 'unlisted' | number>('all');

  // Optional Author Photo Editor State
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isPhotoEditorOpen, setIsPhotoEditorOpen] = useState(false);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);

  // Load Directory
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
    if (!authorName) {
      loadDirectory();
    }
  }, [authorName]);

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
      loadAuthorWorks(authorName);
    }
  }, [authorName]);

  useEffect(() => {
    const onChanged = () => {
      if (authorName) loadAuthorWorks(authorName);
      else loadDirectory();
    };
    window.addEventListener('ebookbd:books_changed', onChanged);
    return () => window.removeEventListener('ebookbd:books_changed', onChanged);
  }, [authorName]);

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
      const safeSlug = encodeURIComponent(authorName.trim()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'author';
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

  // ============================================================================
  // AUTHOR DETAIL VIEW
  // ============================================================================
  if (authorName) {
    const totalDownloads = authorBooks.reduce((acc, b) => acc + (b.download_count || 0), 0);
    const earliest = availableYears.years[availableYears.years.length - 1];
    const latest = availableYears.years[0];

    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24 sm:pb-16 flex flex-col gap-6">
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

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToDirectory}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.authors.backToAuthors}</span>
          </button>

          {onUploadForAuthor && (
            <button
              type="button"
              onClick={() => onUploadForAuthor(authorName)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t.authors.uploadBookForAuthor}</span>
            </button>
          )}
        </div>

        {/* Author Portrait & Bibliography Header */}
        <div className="rounded-2xl bg-[var(--surface-subtle)]/55 border border-[var(--line-subtle)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="relative self-start sm:self-center">
            <AuthorAvatar name={authorName} avatarUrl={authorAvatar} size="lg" />
            {user && (
              <button
                type="button"
                disabled={isSavingPhoto}
                onClick={() => photoInputRef.current?.click()}
                title={authorAvatar ? t.authors.changePhoto : t.authors.setPhoto}
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:text-[var(--brand)] shadow-sm flex items-center justify-center cursor-pointer transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--brand)] font-semibold">
              <PenLine className="w-3.5 h-3.5" />
              <span>{t.authors.title}</span>
              {!authorAvatar && (
                <span className="text-[var(--text-muted)] font-normal">
                  · {t.authors.optionalPhotoHint}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-display font-bold text-[var(--ink)] tracking-tight">
              {authorName}
            </h1>

            {authorBio && (
              <p className="text-xs sm:text-sm text-[var(--muted)] max-w-2xl leading-relaxed">
                {authorBio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 text-xs sm:text-sm text-[var(--muted)] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[var(--brand)]" />
                <strong className="text-[var(--ink)]">
                  {t.authors.booksCount(formatNumber(authorBooks.length))}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
                <strong className="text-[var(--ink)]">{formatNumber(totalDownloads)}</strong>
                <span>{t.book.downloads}</span>
              </span>
              {earliest && latest && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[var(--muted)]" />
                  <strong className="text-[var(--ink)]">
                    {t.authors.yearsSpan(formatNumber(earliest), formatNumber(latest))}
                  </strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Publication Year Chips + Sort Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line-subtle)]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setYearFilter('all')}
              className={`px-3 py-1.5 rounded-full text-xs font-medium shrink-0 cursor-pointer transition-colors ${
                yearFilter === 'all'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                  : 'bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.authors.allYears}
            </button>

            {availableYears.years.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setYearFilter(yr)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium shrink-0 tabular-nums cursor-pointer transition-colors ${
                  yearFilter === yr
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                    : 'bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {formatNumber(yr)}
              </button>
            ))}

            {availableYears.hasUnlisted && availableYears.years.length > 0 && (
              <button
                type="button"
                onClick={() => setYearFilter('unlisted')}
                className={`px-3 py-1.5 rounded-full text-xs font-medium shrink-0 cursor-pointer transition-colors ${
                  yearFilter === 'unlisted'
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                    : 'bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)]'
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
            className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[var(--surface-subtle)] text-[var(--ink)] text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <option value="pub_year_desc">{t.authors.pubYearNewest}</option>
            <option value="pub_year_asc">{t.authors.pubYearOldest}</option>
            <option value="newest">{t.authors.uploadNewest}</option>
            <option value="downloads">{t.authors.popularDownloads}</option>
            <option value="rating">{t.authors.topRated}</option>
          </select>
        </div>

        {/* Author Works Timeline List */}
        {detailLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-32 rounded-xl bg-[var(--surface-subtle)] shimmer-paper" />
            ))}
          </div>
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => loadAuthorWorks(authorName)} />
        ) : sortedAuthorBooks.length === 0 ? (
          <EmptyState title={t.authors.emptyTitle} description={t.authors.emptyDesc} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sortedAuthorBooks.map((book) => {
              const pubLabel = book.published_date
                ? formatDate(book.published_date)
                : book.published_year
                  ? t.authors.publishedIn(formatNumber(book.published_year))
                  : null;

              return (
                <div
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
                  className="group flex gap-3.5 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--line-subtle)] hover:border-[var(--brand)]/45 hover:bg-[var(--surface-subtle)]/35 transition-colors cursor-pointer text-left"
                >
                  <div className="w-16 sm:w-20 aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden book-cover-depth bg-[var(--surface-subtle)] shrink-0">
                    <BookCoverVisual book={book} size="md" />
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                        {pubLabel ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--brand-50)] text-[var(--brand)] font-semibold">
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{pubLabel}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{formatDate(book.created_at)}</span>
                          </span>
                        )}

                        {book.edition_label && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[var(--ink)] font-medium">
                            <Layers className="w-3 h-3 shrink-0 text-[var(--muted)]" />
                            <span>{book.edition_label}</span>
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm sm:text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug">
                        {book.title}
                      </h3>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[var(--muted)] tabular-nums">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {book.category && <span className="truncate">{book.category}</span>}
                        {book.pages ? (
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            <FileText className="w-3 h-3" />
                            <span>{formatNumber(book.pages)}</span>
                          </span>
                        ) : null}
                        <span className="inline-flex items-center gap-0.5 shrink-0">
                          <Download className="w-3 h-3" />
                          <span>{formatNumber(book.download_count)}</span>
                        </span>
                        {book.rating_avg > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[var(--ink)] font-medium shrink-0">
                            <Star className="w-3 h-3 text-amber-500" fill="currentColor" />
                            <span>{book.rating_avg.toFixed(1)}</span>
                          </span>
                        )}
                      </div>

                      {onQuickRead && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickRead(book);
                          }}
                          className="px-2.5 py-1 rounded-full bg-[var(--surface-subtle)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] text-[var(--ink)] font-semibold shrink-0 transition-colors cursor-pointer"
                        >
                          {t.home.readNow}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ImageEditorModal
          isOpen={isPhotoEditorOpen}
          onClose={() => setIsPhotoEditorOpen(false)}
          initialImageFile={photoFile}
          initialImageUrl={authorAvatar}
          mode="avatar"
          onApply={handlePhotoApplied}
        />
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
          <div className="inline-flex items-center self-start rounded-full bg-[var(--surface-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={onBackToBrowse}
              className="px-3 py-1 rounded-full text-[var(--muted)] hover:text-[var(--ink)] font-medium transition-colors cursor-pointer"
            >
              {t.browse.modeBooks}
            </button>
            <span className="px-3 py-1 rounded-full bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs">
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
              className="w-full min-h-[40px] pl-10 pr-8 rounded-full bg-[var(--surface-subtle)]/90 focus:bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 text-sm transition-colors"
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
            className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-[var(--surface-subtle)] text-[var(--ink)] text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 cursor-pointer"
          >
            <option value="books">{t.authors.sortMostBooks}</option>
            <option value="latest_pub">{t.authors.sortLatestPub}</option>
            <option value="downloads">{t.authors.sortDownloads}</option>
            <option value="name">{t.authors.sortNameAsc}</option>
          </select>
        </div>
      </div>

      {/* Authors Grid */}
      {dirLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-36 rounded-2xl bg-[var(--surface-subtle)] shimmer-paper" />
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
          {filteredAuthors.map((author) => (
            <button
              key={author.slug}
              type="button"
              onClick={() => onSelectAuthor(author.name)}
              className="group touch-press text-left p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line-subtle)] hover:border-[var(--brand)]/45 hover:bg-[var(--surface-subtle)]/35 transition-all flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <AuthorAvatar name={author.name} avatarUrl={author.avatar_url} size="md" />

                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <h2 className="text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors truncate">
                    {author.name}
                  </h2>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--muted)] tabular-nums">
                    <span className="font-semibold text-[var(--brand)]">
                      {t.authors.booksCount(formatNumber(author.book_count))}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Download className="w-3 h-3" />
                      <span>{formatNumber(author.total_downloads)}</span>
                    </span>
                  </div>

                  {author.earliest_year && author.latest_year && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>
                        {t.authors.yearsSpan(
                          formatNumber(author.earliest_year),
                          formatNumber(author.latest_year)
                        )}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Tiny Spine / Cover Strip of the Author's Books */}
              {author.preview_covers.length > 0 && (
                <div className="flex items-center gap-1.5 pt-2 border-t border-[var(--line-subtle)]/70">
                  {author.preview_covers.slice(0, 5).map((cv) => (
                    <div
                      key={cv.book_id}
                      title={cv.title}
                      className="w-8 aspect-[2/3] rounded-[3px] overflow-hidden bg-[var(--surface-subtle)] ring-1 ring-black/10 shrink-0"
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
                          <span className="text-[7px] font-bold truncate">{cv.title}</span>
                        </div>
                      )}
                    </div>
                  ))}
                  {author.categories.length > 0 && (
                    <span className="text-[11px] text-[var(--text-muted)] truncate ml-auto pl-1">
                      {author.categories[0]}
                    </span>
                  )}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
