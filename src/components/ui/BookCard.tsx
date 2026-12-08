import React from 'react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';
import { prefetchBookDetail } from '../../api/supabase';

/**
 * Curated literary edition palettes for books without an uploaded cover image.
 * Designed to evoke cloth-bound / paperback editions (Bengal / Penguin editorial feel).
 */
const BOOK_EDITIONS = [
  { bg: 'bg-[#1B332F]', border: 'border-[#335A53]', text: 'text-[#ECF4F2]', muted: 'text-[#A8CBC4]', rule: 'bg-[#4E8077]' }, // Deep Pine Cloth
  { bg: 'bg-[#2C1E1A]', border: 'border-[#543A33]', text: 'text-[#F7EFEA]', muted: 'text-[#D6B8AD]', rule: 'bg-[#8F5F51]' }, // Terracotta Buckram
  { bg: 'bg-[#1A2433]', border: 'border-[#334663]', text: 'text-[#EEF3FA]', muted: 'text-[#AFC2DB]', rule: 'bg-[#526F99]' }, // Indigo Folio
  { bg: 'bg-[#2A261F]', border: 'border-[#4D4539]', text: 'text-[#F5F1E8]', muted: 'text-[#CEC5B4]', rule: 'bg-[#877961]' }, // Archival Linen
  { bg: 'bg-[#2B1B24]', border: 'border-[#523546]', text: 'text-[#F6ECF2]', muted: 'text-[#D4B0C5]', rule: 'bg-[#8C5875]' }, // Plum Edition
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
  const { lang } = useI18n();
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

  // Compact thumbnail mode (e.g. list rows)
  if (size === 'sm') {
    return (
      <div className={`w-full h-full ${edition.bg} ${edition.text} flex flex-col items-center justify-center p-1.5 text-center select-none relative overflow-hidden ${className}`}>
        <div className={`w-full h-full border ${edition.border} flex items-center justify-center px-1`}>
          <span className="font-display font-bold text-sm leading-tight line-clamp-2">
            {titleStr.trim().charAt(0) || 'ব'}
          </span>
        </div>
      </div>
    );
  }

  // Authentic typographic editorial jacket for medium & large covers
  const isLarge = size === 'lg';

  return (
    <div
      className={`w-full h-full ${edition.bg} ${edition.text} ${isLarge ? 'p-4 sm:p-5' : 'p-2.5 sm:p-3'} flex flex-col justify-between select-none relative overflow-hidden ${className}`}
    >
      {/* Inner recessed archival frame */}
      <div className={`w-full h-full border ${edition.border} ${isLarge ? 'p-4 sm:p-5' : 'p-2.5 sm:p-3'} flex flex-col justify-between relative z-10`}>
        {/* Top edition / category line */}
        <div className="flex items-center justify-between gap-2">
          <span className={`${isLarge ? 'text-[11px]' : 'text-[9px]'} tracking-wide ${edition.muted} truncate font-medium`}>
            {book.category || (book.language === 'bn' ? 'বাংলা সংস্করণ' : 'Digital Edition')}
          </span>
        </div>

        {/* Center typeset book title */}
        <div className="my-auto py-2">
          <div className={`w-6 h-px ${edition.rule} mb-2.5`} />
          <div
            className={`font-display font-bold leading-snug ${edition.text} ${
              isLarge ? 'text-xl sm:text-2xl line-clamp-4' : 'text-sm sm:text-[15px] line-clamp-3'
            }`}
          >
            {book.title}
          </div>
        </div>

        {/* Bottom author credit */}
        <div className="pt-2 border-t border-white/10">
          <p className={`${isLarge ? 'text-xs' : 'text-[10px]'} ${edition.muted} truncate font-medium`}>
            {book.author || (lang === 'bn' ? 'অজ্ঞাত লেখক' : 'Unknown Author')}
          </p>
        </div>
      </div>
    </div>
  );
};

interface BookCardProps {
  book: Book;
  onClick: (book: Book) => void;
  priority?: boolean;
}

const BookCardBase: React.FC<BookCardProps> = ({ book, onClick, priority = false }) => {
  const { formatNumber, lang } = useI18n();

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
      {/* 2:3 Physical Book Frame (rounded fore-edge, crisp spine) */}
      <div className="relative aspect-[2/3] w-full rounded-r-xl rounded-l-[3px] overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] border border-[var(--line)]/80">
        <BookCoverVisual book={book} size="md" priority={priority} />

        {/* Subtle paper page-edge reveal on hover */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 right-0 w-1 bg-gradient-to-l from-white/55 via-amber-50/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10"
        />

        {book.status === 'pending' && (
          <div className="absolute top-2 left-3 bg-amber-700/90 text-white text-[10px] font-semibold px-2.5 py-0.5 rounded-full z-20">
            {lang === 'bn' ? 'পর্যালোচনাধীন' : 'Pending Review'}
          </div>
        )}
      </div>

      {/* Clean Unboxed Book Metadata */}
      <div className="mt-2.5 flex flex-col gap-0.5 w-full min-w-0">
        <h4 className="text-sm font-semibold text-[var(--ink)] line-clamp-2 min-h-[2.4rem] leading-snug group-hover:text-[var(--brand)] transition-colors">
          {book.title}
        </h4>
        <p className="text-xs text-[var(--muted)] truncate font-normal leading-4">
          {book.author || (lang === 'bn' ? 'অজ্ঞাত লেখক' : 'Unknown Author')}
        </p>

        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mt-0.5 truncate whitespace-nowrap min-w-0 leading-4 tabular-nums">
          {book.category && (
            <span className="truncate shrink-0 max-w-[55%]">
              {book.category}
            </span>
          )}

          {book.category && (book.rating_avg > 0 || book.download_count > 0) && (
            <span aria-hidden="true" className="shrink-0">·</span>
          )}

          {book.rating_avg > 0 ? (
            <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-400 font-medium shrink-0">
              <span aria-hidden="true">★</span>
              <span>{book.rating_avg.toFixed(1)}</span>
            </span>
          ) : book.download_count > 0 ? (
            <span className="truncate shrink min-w-0">
              {formatNumber(book.download_count)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export const BookCard = React.memo(BookCardBase);
