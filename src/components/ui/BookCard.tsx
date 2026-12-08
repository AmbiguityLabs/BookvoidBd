import React from 'react';
import { BookOpen, Clock, Star, Download } from 'lucide-react';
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
        width={size === 'lg' ? 600 : 400}
        height={size === 'lg' ? 900 : 600}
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
      className="group flex flex-col text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-xl select-none touch-press"
    >
      <div className="relative aspect-[2/3] w-full rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] border border-[var(--line)]/80">
        <BookCoverVisual book={book} size="md" priority={priority} />

        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 right-0 w-1 bg-gradient-to-l from-white/55 via-amber-50/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10"
        />

        {book.status === 'pending' && (
          <div className="absolute top-2 left-3 bg-amber-700/90 text-white text-[10px] font-semibold px-2 py-0.5 rounded-full z-20 inline-flex items-center gap-1">
            <Clock className="w-3 h-3" aria-hidden="true" />
            <span>{t.book.pendingWarning}</span>
          </div>
        )}

        {/* Instant 1-tap Read icon button right on the cover */}
        {onQuickRead && book.status !== 'pending' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickRead(book);
            }}
            title={t.book.readOnline}
            aria-label={`${t.book.readOnline}: ${book.title}`}
            className="absolute bottom-2 right-2 z-20 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--brand)]/95 text-[var(--brand-ink)] shadow-md flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition-all duration-150 hover:scale-105 cursor-pointer"
          >
            <AnimatedIcon icon={BookOpen} motion="flutter" className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Compact Icon-Driven Metadata */}
      <div className="mt-2 flex flex-col gap-0.5 w-full min-w-0">
        <h4 className="text-[13px] sm:text-sm font-semibold text-[var(--ink)] line-clamp-2 min-h-[2.2rem] leading-snug group-hover:text-[var(--brand)] transition-colors">
          {book.title}
        </h4>
        <p className="text-[11px] sm:text-xs text-[var(--muted)] truncate font-normal leading-4">
          {book.author || t.book.unknownAuthor}
        </p>

        <div className="flex items-center gap-2.5 text-[11px] text-[var(--text-muted)] mt-0.5 truncate whitespace-nowrap min-w-0 leading-4 tabular-nums">
          {book.rating_avg > 0 && (
            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium shrink-0">
              <Star className="w-3 h-3 fill-current" aria-hidden="true" />
              <span>{book.rating_avg.toFixed(1)}</span>
            </span>
          )}
          {book.download_count > 0 && (
            <span className="inline-flex items-center gap-0.5 shrink-0">
              <Download className="w-3 h-3" aria-hidden="true" />
              <span>{formatNumber(book.download_count)}</span>
            </span>
          )}
          {!book.rating_avg && !book.download_count && book.category && (
            <span className="truncate">{book.category}</span>
          )}
        </div>
      </div>
    </div>
  );
};

export const BookCard = React.memo(BookCardBase);
