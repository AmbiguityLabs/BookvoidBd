import React from 'react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';

interface BookCardProps {
  book: Book;
  onClick: (book: Book) => void;
  priority?: boolean;
}

export const BookCard: React.FC<BookCardProps> = ({ book, onClick }) => {
  const { formatNumber, lang } = useI18n();

  // Curated literary palettes for books without an uploaded cover
  const bookCovers = [
    { bg: 'from-[#1A2E2B] via-[#0F1E1C] to-[#0A1413]', spine: '#26423E', accent: '#D8EDE9', initial: '#8CE0D6' }, // Forest
    { bg: 'from-[#2B1B17] via-[#1D120F] to-[#120B09]', spine: '#3D2823', accent: '#F5D0C5', initial: '#E09F8C' }, // Terracotta
    { bg: 'from-[#18212D] via-[#101720] to-[#0A0E14]', spine: '#253245', accent: '#D2E0F5', initial: '#8CB4E0' }, // Navy Slate
    { bg: 'from-[#241A28] via-[#18111B] to-[#0E0A10]', spine: '#35273B', accent: '#EAD5F0', initial: '#D19CE0' }, // Plum
    { bg: 'from-[#23201B] via-[#181613] to-[#0F0E0C]', spine: '#36322B', accent: '#EDE6D8', initial: '#D8C59E' }, // Sepia Leather
  ];

  const titleCode = (book.title.charCodeAt(0) || 0) + (book.title.charCodeAt(book.title.length - 1) || 0);
  const theme = bookCovers[titleCode % bookCovers.length];
  const initialLetter = book.title.trim().charAt(0) || 'B';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onClick(book)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(book);
        }
      }}
      className="group flex flex-col text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-2xl transition-all duration-200 select-none touch-press"
    >
      {/* 2:3 Fixed Aspect Ratio Realistic Physical Book Frame */}
      <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden book-cover-depth book-spine-effect bg-[var(--surface-subtle)] border border-[var(--line)]/50">
        {book.cover_url ? (
          <img
            src={book.cover_url}
            alt={book.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-102"
            onError={(e) => {
              (e.currentTarget as HTMLElement).style.display = 'none';
            }}
          />
        ) : (
          <div
            className={`w-full h-full bg-gradient-to-br ${theme.bg} p-4 flex flex-col justify-between text-white relative select-none overflow-hidden`}
          >
            {/* Fine cloth paper grain overlay */}
            <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:12px_12px] pointer-events-none" />

            {/* Top decorative spine marker & language indicator */}
            <div className="flex justify-between items-start relative z-10 opacity-70">
              <span className="text-[10px] font-mono tracking-widest uppercase">
                {book.language === 'bn' ? 'বাংলা' : book.language?.toUpperCase() || 'PDF'}
              </span>
              <div className="w-1.5 h-5 rounded-full bg-white/20" />
            </div>

            {/* Central prominent literary glyph / initial letter */}
            <div className="flex flex-col items-center justify-center my-auto relative z-10 text-center px-1">
              <span
                className="text-4xl sm:text-5xl font-display italic font-semibold leading-none drop-shadow-md transition-transform duration-300 group-hover:scale-105"
                style={{ color: theme.initial }}
              >
                {initialLetter}
              </span>
              {book.pages && (
                <span className="text-[9px] font-mono tracking-wider text-white/50 mt-2">
                  {formatNumber(book.pages)} {lang === 'bn' ? 'পৃষ্ঠা' : 'pages'}
                </span>
              )}
            </div>

            {/* Bottom Title Snippet on cover */}
            <div className="border-t border-white/10 pt-2.5 relative z-10">
              <p
                className="text-xs font-medium line-clamp-2 leading-tight"
                style={{ color: theme.accent }}
              >
                {book.title}
              </p>
              {book.author && (
                <p className="text-[10px] text-white/60 truncate mt-0.5">
                  {book.author}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Status badge for pending items if visible to admin */}
        {book.status === 'pending' && (
          <div className="absolute top-2 left-3 bg-amber-600/90 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded shadow z-20">
            {lang === 'bn' ? 'পর্যালোচনাধীন' : 'Queued Review'}
          </div>
        )}

        {/* Top-Right Soft Read/View Indicator on Hover */}
        <div className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-20">
          <div className="w-7 h-7 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center shadow-md">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </div>
        </div>
      </div>

      {/* Book Metadata - Clean unboxed text strictly adhering to zero-pill rule */}
      <div className="mt-2.5 flex flex-col gap-0.5">
        <h4 className="text-sm font-semibold text-[var(--ink)] line-clamp-2 leading-snug group-hover:text-[var(--brand)] transition-colors">
          {book.title}
        </h4>
        <p className="text-xs text-[var(--muted)] truncate font-normal">
          {book.author || (lang === 'bn' ? 'অজ্ঞাত লেখক' : 'Unknown Author')}
        </p>

        {/* Clean Typographic Separator Line: Category · Rating / Downloads */}
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mt-0.5">
          {book.category && (
            <span className="truncate max-w-[100px] text-[var(--muted)]">
              {book.category}
            </span>
          )}

          {book.category && (book.rating_avg > 0 || book.download_count > 0) && (
            <span aria-hidden="true">·</span>
          )}

          {book.rating_avg > 0 ? (
            <div className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
              <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
              <span>{book.rating_avg.toFixed(1)}</span>
            </div>
          ) : book.download_count > 0 ? (
            <span>
              {formatNumber(book.download_count)} {lang === 'bn' ? 'ডাউনলোড' : 'downloads'}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
};
