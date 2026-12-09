import React from 'react';

export interface BookOpeningLoaderProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  label?: string;
  sublabel?: string;
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-9 h-7', pageW: 'w-4', pageH: 'h-6', ribbonH: 'h-2.5' },
  sm: { box: 'w-12 h-9', pageW: 'w-[22px]', pageH: 'h-8', ribbonH: 'h-3' },
  md: { box: 'w-16 h-12', pageW: 'w-[30px]', pageH: 'h-11', ribbonH: 'h-3.5' },
  lg: { box: 'w-20 h-14', pageW: 'w-[38px]', pageH: 'h-[52px]', ribbonH: 'h-4' },
  xl: { box: 'w-24 h-16', pageW: 'w-[46px]', pageH: 'h-16', ribbonH: 'h-5' },
} as const;

export const BookOpeningLoader: React.FC<BookOpeningLoaderProps> = ({
  size = 'md',
  label,
  sublabel,
  className = '',
}) => {
  const dims = SIZE_MAP[size] || SIZE_MAP.md;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading'}
      className={`book-loader-stage inline-flex flex-col items-center justify-center select-none ${className}`}
    >
      <div className={`book-loader-body relative ${dims.box} flex items-center justify-center`}>
        {/* Soft grounding shadow under open folio */}
        <div
          aria-hidden="true"
          className="absolute -bottom-1.5 inset-x-2 h-2 rounded-full bg-black/15 dark:bg-black/45 blur-[4px]"
        />

        {/* Left Hardcover & Paper Block */}
        <div
          aria-hidden="true"
          className={`book-loader-cover-left relative ${dims.pageW} ${dims.pageH} rounded-l-md bg-[var(--brand)] border border-[var(--brand-700)] shadow-sm flex items-center justify-end pr-0.5 py-0.5`}
        >
          <div className="w-[88%] h-full rounded-l-[3px] bg-[var(--surface)] border-y border-l border-[var(--line)] flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[1.5px] w-4/5 rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-full rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-3/5 rounded-full bg-[var(--line)]" />
          </div>
        </div>

        {/* Center Spine Binding & Bookmark Ribbon */}
        <div
          aria-hidden="true"
          className="relative z-20 w-1 h-[96%] bg-[var(--brand-700)] rounded-[1px] flex justify-center"
        >
          <div
            className={`book-loader-ribbon absolute -bottom-2 w-1.5 ${dims.ribbonH} bg-[var(--vote)] rounded-b-[2px] shadow-2xs`}
          />
        </div>

        {/* Right Hardcover & Flipping Pages */}
        <div
          aria-hidden="true"
          className={`book-loader-cover-right relative ${dims.pageW} ${dims.pageH} rounded-r-md bg-[var(--brand)] border border-[var(--brand-700)] shadow-sm flex items-center justify-start pl-0.5 py-0.5`}
        >
          {/* Base static right page */}
          <div className="w-[88%] h-full rounded-r-[3px] bg-[var(--surface-subtle)] border-y border-r border-[var(--line)] flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[1.5px] w-3/4 rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-full rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-2/3 rounded-full bg-[var(--line)]" />
          </div>

          {/* 3 sequential flipping folio pages */}
          <div className="book-loader-page book-loader-page-1 absolute inset-y-0.5 left-0 right-0.5 rounded-r-[3px] bg-[var(--surface)] border border-[var(--line)] shadow-2xs flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[1.5px] w-4/5 rounded-full bg-[var(--brand)]/25" />
            <span className="h-[1.5px] w-full rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-1/2 rounded-full bg-[var(--line)]" />
          </div>
          <div className="book-loader-page book-loader-page-2 absolute inset-y-0.5 left-0 right-0.5 rounded-r-[3px] bg-[var(--surface-subtle)] border border-[var(--line)] shadow-2xs flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[1.5px] w-3/5 rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-5/6 rounded-full bg-[var(--line)]" />
          </div>
          <div className="book-loader-page book-loader-page-3 absolute inset-y-0.5 left-0 right-0.5 rounded-r-[3px] bg-[var(--surface)] border border-[var(--line)] shadow-2xs flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[1.5px] w-4/5 rounded-full bg-[var(--line)]" />
            <span className="h-[1.5px] w-2/3 rounded-full bg-[var(--line)]" />
          </div>
        </div>
      </div>

      {(label || sublabel) && (
        <div className="mt-3 text-center flex flex-col gap-0.5">
          {label && (
            <span className="text-xs sm:text-sm font-medium text-[var(--ink)]">{label}</span>
          )}
          {sublabel && (
            <span className="text-[11px] text-[var(--muted)]">{sublabel}</span>
          )}
        </div>
      )}
    </div>
  );
};
