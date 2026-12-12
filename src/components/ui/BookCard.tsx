import React from 'react';
import { BookOpen, Clock, Download, Lock, Star } from 'lucide-react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';
import { prefetchBookDetail } from '../../api/supabase';
import { AnimatedIcon } from './AnimatedIcon';

const BOOK_EDITIONS = [
  { bg: 'bg-[#1B332F]', border: 'border-[#335A53]', text: 'text-[#ECF4F2]', muted: 'text-[#A8CBC4]', rule: 'bg-[#4E8077]' },
  { bg: 'bg-[#2C1E1A]', border: 'border-[#543A33]', text: 'text-[#F7EFEA]', muted: 'text-[#D6B8AD]', rule: 'bg-[#8F5F51]' },
  { bg: 'bg-[#1A2433]', border: 'border-[#334663]', text: 'text-[#EEF3FA]', muted: 'text-[#AFC2DB]', rule: 'bg-[#526F99]' },
  { bg: 'bg-[#2A261F]', border: 'border-[#4D4539]', text: 'text-[#F5F1E8]', muted: 'text-[#CEC5B4]', rule: 'bg-[#877961]' },
  { bg: 'bg-[#2B1B24]', border: 'border-[#523546]', text: 'text-[#F6ECF2]', muted: 'text-[#D4B0C5]', rule: 'bg-[#8C5875]' },
];

interface BookCoverVisualProps {
  book: Pick<Book, 'title' | 'author' | 'category' | 'cover_url' | 'language' | 'pages'>;
  size?: 'sm' | 'md' | 'lg';
  priority?: boolean;
  className?: string;
}

export const BookCoverVisual: React.FC<BookCoverVisualProps> = ({
  book,
  size = 'md',
  priority = false,
  className = '',
}) => {
  const { t } = useI18n();
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [book.cover_url]);

  const titleStr = book.title || '';
  const hash = (titleStr.charCodeAt(0) || 0) + (titleStr.charCodeAt(titleStr.length - 1) || 0) + titleStr.length;
  const edition = BOOK_EDITIONS[hash % BOOK_EDITIONS.length];

  if (book.cover_url && !imgFailed) {
    return (
      <img
        src={book.cover_url}
        alt={book.title}
        width={400}
        height={600}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  if (size === 'sm') {
    return (
      <div className={`w-full h-full ${edition.bg} ${edition.text} flex flex-col items-center justify-center p-1.5 text-center select-none relative overflow-hidden ${className}`}>
        <div className={`w-full h-full border ${edition.border} flex items-center justify-center px-1`}>
          <span className="font-display font-bold text-sm leading-tight line-clamp-2">
            {titleStr.trim().charAt(0) || <BookOpen className="w-3.5 h-3.5" />}
          </span>
        </div>
      </div>
    );
  }

  const isLarge = size === 'lg';

  return (
    <div
      className={`w-full h-full ${edition.bg} ${edition.text} ${isLarge ? 'p-3.5 sm:p-5' : 'p-2.5 sm:p-3'} flex flex-col justify-between select-none relative overflow-hidden ${className}`}
    >
      <div className={`w-full h-full border ${edition.border} ${isLarge ? 'p-3 sm:p-4' : 'p-2 sm:p-2.5'} flex flex-col justify-between relative z-10`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`${isLarge ? 'text-[10px] sm:text-[11px]' : 'text-[9px]'} tracking-wide ${edition.muted} truncate font-medium`}>
            {book.category || t.book.digitalEdition}
          </span>
        </div>

        <div className="my-auto py-1.5">
          <div className={`w-5 h-px ${edition.rule} mb-2`} />
          <div
            className={`font-display font-bold leading-snug ${edition.text} ${
              isLarge ? 'text-base sm:text-xl line-clamp-4' : 'text-xs sm:text-[14px] line-clamp-3'
            }`}
          >
            {book.title}
          </div>
        </div>

        <div className="pt-1.5 border-t border-white/10">
          <p className={`${isLarge ? 'text-[11px] sm:text-xs' : 'text-[10px]'} ${edition.muted} truncate font-medium`}>
            {book.author || t.book.unknownAuthor}
          </p>
        </div>
      </div>
    </div>
  );
};

interface BookCardProps {
  book: Book;
  onClick: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  priority?: boolean;
}

const BookCardBase: React.FC<BookCardProps> = ({ book, onClick, onQuickRead, priority = false }) => {
  const { t, formatNumber } = useI18n();

  const warmDetail = () => {
    import('../screens/BookDetailScreen');
    prefetchBookDetail(book);
  };

  const warmReader = () => {
    import('../screens/PdfReaderScreen').catch(() => {});
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onClick(book)}
      onMouseEnter={warmDetail}
      onTouchStart={warmDetail}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(book);
        }
      }}
      className="group touch-press vector-card p-2.5 sm:p-3 flex flex-col justify-between text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] select-none"
    >
      <div className="relative aspect-[2/3] w-full rounded-r-lg rounded-l-[2px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)]">
        <BookCoverVisual book={book} size="md" priority={priority} />

        {(book.is_private || book.status === 'pending') && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-11 bg-gradient-to-b from-black/60 to-transparent pointer-events-none z-10"
          />
        )}

        {book.is_private && (
          <div
            title={t.book.privateBadge}
            className="absolute top-1.5 right-2 z-20 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
          >
            <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{t.book.privateBadge}</span>
          </div>
        )}

        {book.status === 'pending' && (
          <div
            title={t.book.pendingWarning}
            className="absolute top-1.5 left-2.5 z-20 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
          >
            <AnimatedIcon icon={Clock} motion="sway" hoverOnly className="w-3 h-3 shrink-0" />
            <span>{t.book.pendingWarning}</span>
          </div>
        )}

        {onQuickRead && book.status !== 'pending' && (
          <button
            type="button"
            onMouseEnter={warmReader}
            onTouchStart={warmReader}
            onClick={(e) => {
              e.stopPropagation();
              onQuickRead(book);
            }}
            title={t.book.readOnline}
            aria-label={`${t.book.readOnline}: ${book.title}`}
            className="touch-press absolute bottom-2 right-2 z-20 w-8 h-8 vector-dock-control flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition-opacity duration-150 cursor-pointer"
          >
            <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Typographic Metadata */}
      <div className="mt-2.5 flex flex-col gap-0.5 w-full min-w-0">
        <h4 className="text-[13px] sm:text-sm font-semibold text-[var(--ink)] line-clamp-2 leading-snug group-hover:text-[var(--brand)] transition-colors">
          {book.title}
        </h4>
        <p className="text-xs text-[var(--muted)] truncate leading-4">
          {book.author || t.book.unknownAuthor}
        </p>

        {(book.rating_avg > 0 || book.download_count > 0 || book.published_year || book.edition_label || book.category) && (
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mt-0.5 truncate whitespace-nowrap min-w-0 leading-4 tabular-nums">
            {book.rating_avg > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[var(--ink)] font-medium shrink-0">
                <AnimatedIcon icon={Star} motion="pulse" hoverOnly fill="currentColor" className="w-3 h-3 text-amber-500" />
                <span>{book.rating_avg.toFixed(1)}</span>
              </span>
            )}
            {book.rating_avg > 0 && (book.download_count > 0 || book.published_year) && <span aria-hidden="true">·</span>}
            {book.download_count > 0 && (
              <span className="inline-flex items-center gap-0.5 shrink-0">
                <AnimatedIcon icon={Download} motion="drop" hoverOnly className="w-3 h-3" />
                <span>{formatNumber(book.download_count)}</span>
              </span>
            )}
            {book.published_year && (
              <>
                {book.download_count > 0 && <span aria-hidden="true">·</span>}
                <span className="shrink-0">{formatNumber(book.published_year)}</span>
              </>
            )}
            {book.edition_label && (
              <>
                {(book.download_count > 0 || book.published_year) && <span aria-hidden="true">·</span>}
                <span className="truncate text-[var(--brand)] font-medium">{book.edition_label}</span>
              </>
            )}
            {!book.rating_avg && !book.download_count && !book.published_year && !book.edition_label && book.category && (
              <span className="truncate">{book.category}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const BookCard = React.memo(BookCardBase);
