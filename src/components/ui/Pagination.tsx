/**
 * Pagination Component
 * Clean, accessible, mobile-first pagination control with Bengali numeral support.
 * Complies with WCAG AA and zero-pill discipline.
 */

import React from 'react';
import { useI18n } from '../../context/I18nContext';

interface PaginationProps {
  currentPage: number;
  totalPages?: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  onPageChange: (page: number) => void;
  totalItems?: number;
  itemsPerPage?: number;
  className?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  hasNextPage,
  hasPrevPage,
  onPageChange,
  totalItems,
  itemsPerPage,
  className = '',
}) => {
  const { lang, formatNumber } = useI18n();

  // If we have totalPages, generate page numbers
  const maxButtons = 5;
  const pages: (number | string)[] = [];

  if (totalPages && totalPages > 1) {
    if (totalPages <= maxButtons) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      // Always show first, last, and window around current
      pages.push(1);
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);

      if (start > 2) pages.push('...');
      for (let i = start; i <= end; i++) pages.push(i);
      if (end < totalPages - 1) pages.push('...');
      pages.push(totalPages);
    }
  }

  // If there's only 1 page and no next, hide pagination
  if (totalPages === 1 && !hasNextPage && !hasPrevPage) {
    return null;
  }

  return (
    <nav
      aria-label={lang === 'bn' ? 'পৃষ্ঠা নেভিগেশন' : 'Pagination Navigation'}
      className={`flex flex-col sm:flex-row items-center justify-between gap-3 pt-6 pb-2 border-t border-[var(--line)] ${className}`}
    >
      {/* Information text */}
      <div className="text-xs sm:text-sm text-[var(--muted)] tabular-nums">
        {totalItems !== undefined && itemsPerPage !== undefined ? (
          <span>
            {lang === 'bn' ? 'মোট ' : 'Showing '}
            <strong className="text-[var(--ink)] font-semibold">
              {formatNumber(Math.min((currentPage - 1) * itemsPerPage + 1, totalItems))}
            </strong>
            {' – '}
            <strong className="text-[var(--ink)] font-semibold">
              {formatNumber(Math.min(currentPage * itemsPerPage, totalItems))}
            </strong>
            {lang === 'bn' ? ' (সর্বমোট ' : ' of '}
            <strong className="text-[var(--ink)] font-semibold">{formatNumber(totalItems)}</strong>
            {lang === 'bn' ? 'টি)' : ' items)'}
          </span>
        ) : (
          <span>
            {lang === 'bn' ? 'পৃষ্ঠা ' : 'Page '}
            <strong className="text-[var(--ink)] font-semibold">{formatNumber(currentPage)}</strong>
            {totalPages ? ` / ${formatNumber(totalPages)}` : ''}
          </span>
        )}
      </div>

      {/* Navigation Buttons */}
      <div className="flex items-center gap-1.5 flex-wrap justify-center">
        {/* Previous Button */}
        <button
          type="button"
          disabled={!hasPrevPage}
          onClick={() => hasPrevPage && onPageChange(currentPage - 1)}
          aria-label={lang === 'bn' ? 'আগের পাতা' : 'Previous page'}
          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors border whitespace-nowrap ${
            hasPrevPage
              ? 'bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--brand)] cursor-pointer'
              : 'bg-[var(--surface)] text-[var(--muted)]/40 border-[var(--line)]/50 cursor-not-allowed opacity-50'
          }`}
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
          </svg>
          <span>{lang === 'bn' ? 'আগের পাতা' : 'Previous'}</span>
        </button>

        {/* Number Buttons (if totalPages provided) */}
        {pages.length > 0 && (
          <div className="hidden sm:flex items-center gap-1">
            {pages.map((p, idx) => {
              if (p === '...') {
                return (
                  <span
                    key={`ellipsis-${idx}`}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center text-xs text-[var(--muted)] tabular-nums select-none"
                  >
                    ...
                  </span>
                );
              }

              const pageNum = p as number;
              const isActive = pageNum === currentPage;

              return (
                <button
                  key={`page-${pageNum}`}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onPageChange(pageNum)}
                  className={`min-w-[40px] min-h-[40px] px-2 rounded-xl text-xs sm:text-sm tabular-nums font-semibold transition-colors border cursor-pointer ${
                    isActive
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)] border-[var(--brand)]'
                      : 'bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--brand)]'
                  }`}
                >
                  {formatNumber(pageNum)}
                </button>
              );
            })}
          </div>
        )}

        {/* Next Button */}
        <button
          type="button"
          disabled={!hasNextPage}
          onClick={() => hasNextPage && onPageChange(currentPage + 1)}
          aria-label={lang === 'bn' ? 'পরের পাতা' : 'Next page'}
          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors border whitespace-nowrap ${
            hasNextPage
              ? 'bg-[var(--brand)] hover:opacity-90 text-[var(--brand-ink)] border-[var(--brand)] cursor-pointer'
              : 'bg-[var(--surface)] text-[var(--muted)]/40 border-[var(--line)]/50 cursor-not-allowed opacity-50'
          }`}
        >
          <span>{lang === 'bn' ? 'পরের পাতা' : 'Next'}</span>
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </nav>
  );
};
