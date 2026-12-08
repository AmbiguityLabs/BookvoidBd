import React, { useState } from 'react';

export interface BookOpeningLoaderProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  label?: string;
}

/**
 * Interactive 3D Book-Opening Loader
 * Opens a cloth-bound literary volume and gently turns pages without any loading text.
 * Clicking or tapping the book triggers a playful page-turn speed burst.
 */
export const BookOpeningLoader: React.FC<BookOpeningLoaderProps> = ({
  size = 'md',
  className = '',
  label = 'Loading',
}) => {
  const [turbo, setTurbo] = useState(false);

  const dims = {
    sm: { box: 'w-14 h-10', pageW: 'w-6', pageH: 'h-8', spineW: 'w-1.5', ribbonH: 'h-2.5' },
    md: { box: 'w-20 h-14', pageW: 'w-9', pageH: 'h-11', spineW: 'w-2', ribbonH: 'h-3' },
    lg: { box: 'w-28 h-20', pageW: 'w-13', pageH: 'h-16', spineW: 'w-2.5', ribbonH: 'h-4' },
  }[size];

  return (
    <div
      role="status"
      aria-label={label}
      onClick={() => setTurbo((prev) => !prev)}
      className={`book-loader-stage inline-flex flex-col items-center justify-center select-none cursor-pointer ${
        turbo ? 'book-loader-turbo' : ''
      } ${className}`}
    >
      <span className="sr-only">{label}</span>

      <div className={`book-loader-body relative ${dims.box} flex items-center justify-center`}>
        {/* Soft cast desk shadow */}
        <div
          aria-hidden="true"
          className="absolute -bottom-1.5 inset-x-2 h-2 rounded-full bg-black/15 dark:bg-black/45 blur-[4px]"
        />

        {/* Left Cover + Base Left Page */}
        <div
          aria-hidden="true"
          className={`book-loader-cover-left relative ${dims.pageW} ${dims.pageH} rounded-l-md bg-[var(--brand)] border border-[var(--brand-700)] shadow-sm flex items-center justify-end pr-0.5 py-0.5`}
        >
          <div className="w-full h-full rounded-l-[3px] bg-[var(--surface)] border border-[var(--line)] flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[2px] w-4/5 rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-full rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-3/5 rounded-full bg-[var(--line)]" />
          </div>
        </div>

        {/* Center Spine & Bookmark Ribbon */}
        <div
          aria-hidden="true"
          className={`relative ${dims.spineW} ${dims.pageH} bg-[var(--brand-700)] rounded-xs shadow-inner z-20 flex justify-center`}
        >
          <span
            className={`book-loader-ribbon absolute -bottom-2 w-1.5 ${dims.ribbonH} bg-[var(--vote)] rounded-b-[2px] shadow-2xs`}
          />
        </div>

        {/* Right Cover + Turning Pages Stack */}
        <div
          aria-hidden="true"
          className={`book-loader-cover-right relative ${dims.pageW} ${dims.pageH} rounded-r-md bg-[var(--brand)] border border-[var(--brand-700)] shadow-sm flex items-center justify-start pl-0.5 py-0.5`}
        >
          {/* Base static right page */}
          <div className="w-full h-full rounded-r-[3px] bg-[var(--surface)] border border-[var(--line)] flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[2px] w-3/4 rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-full rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-2/3 rounded-full bg-[var(--line)]" />
          </div>

          {/* Animated Turning Pages */}
          <div className="book-loader-page book-loader-page-1 absolute inset-y-0.5 left-0 right-0.5 rounded-r-[3px] bg-[var(--surface)] border border-[var(--line)] shadow-2xs flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[2px] w-4/5 rounded-full bg-[var(--brand)]/30" />
            <span className="h-[2px] w-full rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-1/2 rounded-full bg-[var(--line)]" />
          </div>
          <div className="book-loader-page book-loader-page-2 absolute inset-y-0.5 left-0 right-0.5 rounded-r-[3px] bg-[var(--surface-subtle)] border border-[var(--line)] shadow-2xs flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[2px] w-3/5 rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-5/6 rounded-full bg-[var(--line)]" />
          </div>
          <div className="book-loader-page book-loader-page-3 absolute inset-y-0.5 left-0 right-0.5 rounded-r-[3px] bg-[var(--surface)] border border-[var(--line)] shadow-2xs flex flex-col justify-center gap-1 px-1.5">
            <span className="h-[2px] w-4/5 rounded-full bg-[var(--line)]" />
            <span className="h-[2px] w-2/3 rounded-full bg-[var(--line)]" />
          </div>
        </div>
      </div>
    </div>
  );
};
