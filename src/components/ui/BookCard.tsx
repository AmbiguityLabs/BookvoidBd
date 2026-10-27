import React from 'react';
import type { Book } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import { formatNumber } from '../../i18n/bn';

interface BookCardProps {
  book: Book;
  onClick: (book: Book) => void;
  priority?: boolean;
}

export const BookCard: React.FC<BookCardProps> = ({ book, onClick }) => {
  const { bengaliDigits } = useTheme();

  // Pick subtle neutral gradient based on title length
  const gradients = [
    'from-indigo-950 via-slate-900 to-neutral-950',
    'from-blue-950 via-indigo-900 to-slate-900',
    'from-amber-950 via-stone-900 to-neutral-900',
    'from-rose-950 via-stone-900 to-zinc-950',
    'from-slate-900 via-neutral-800 to-zinc-950',
  ];
  const gradientIndex = Math.abs(book.title.charCodeAt(0) || 0) % gradients.length;
  const initialLetter = book.title.trim().charAt(0) || 'ব';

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
      className="group flex flex-col text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand-600)] rounded-xl transition-all duration-200 select-none touch-press"
    >
      {/* 2:3 Fixed Aspect Ratio Cover Container to prevent layout shift */}
      <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden shadow-sm border border-neutral-200/80 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 transition-transform duration-200 group-hover:-translate-y-1">
        {book.cover_url ? (
          <img
            src={book.cover_url}
            alt={book.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-opacity duration-300"
            onError={(e) => {
              // Graceful fallback to styled neutral gradient on load failure
              (e.currentTarget as HTMLElement).style.display = 'none';
            }}
          />
        ) : (
          <div
            className={`w-full h-full bg-gradient-to-br ${gradients[gradientIndex]} p-4 flex flex-col justify-between text-white select-none`}
          >
            {/* Top decorative initial & spine marker */}
            <div className="flex justify-between items-start opacity-75">
              <span className="text-xs font-mono tracking-widest uppercase">
                {book.language === 'bn' ? 'বাংলা' : book.language}
              </span>
              <div className="w-1.5 h-6 bg-white/20 rounded-full" />
            </div>

            {/* Central prominent Bengali Initial */}
            <div className="flex items-center justify-center my-auto">
              <span className="text-5xl font-bold font-serif opacity-80 tracking-normal drop-shadow-sm">
                {initialLetter}
              </span>
            </div>

            {/* Bottom Title Snippet on cover */}
            <div className="border-t border-white/15 pt-2">
              <p className="text-xs font-medium text-white/90 line-clamp-2 leading-tight">
                {book.title}
              </p>
            </div>
          </div>
        )}

        {/* Status badge for pending items if visible to admin */}
        {book.status === 'pending' && (
          <div className="absolute top-2 left-2 bg-amber-500 text-white text-[11px] font-semibold px-2 py-0.5 rounded shadow">
            পর্যালোচনাধীন
          </div>
        )}
      </div>

      {/* Book Metadata - Clean unboxed text per zero-pill rule */}
      <div className="mt-2.5 flex flex-col gap-0.5">
        <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 line-clamp-2 leading-snug group-hover:text-[var(--brand-600)] dark:group-hover:text-[var(--brand-200)] transition-colors">
          {book.title}
        </h4>
        <p className="text-xs text-neutral-600 dark:text-neutral-400 truncate">
          {book.author}
        </p>

        {/* Category & Rating separator line */}
        <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
          <span className="truncate max-w-[90px]">{book.category}</span>
          <span aria-hidden="true" className="text-neutral-400 dark:text-neutral-600">·</span>
          {book.rating_count > 0 ? (
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-amber-500 text-[11px]" aria-hidden="true">★</span>
              <span className="font-medium tabular-nums text-neutral-700 dark:text-neutral-300">
                {formatNumber(book.rating_avg.toFixed(1), bengaliDigits)}
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-neutral-400">নতুন</span>
          )}
        </div>
      </div>
    </div>
  );
};
