import React from 'react';
import { Button } from './Button';
import { bn } from '../../i18n/bn';
import { BookOpeningLoader } from './BookOpeningLoader';
import { CircularLoader, Spinner, type CircularLoaderProps } from './CircularLoader';

export { BookOpeningLoader, CircularLoader, Spinner, type CircularLoaderProps };

/**
 * Paper-shimmer skeleton card shaped like a bound book
 */
export const BookCardSkeleton: React.FC<{ withSpinner?: boolean }> = () => (
  <div className="flex flex-col gap-2 w-full">
    <div className="aspect-[2/3] w-full rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] relative overflow-hidden book-spine-effect shimmer-paper" />
    <div className="h-4 bg-[var(--surface-subtle)] rounded w-4/5 mt-1 shimmer-paper" />
    <div className="h-3 bg-[var(--surface-subtle)] rounded w-3/5 shimmer-paper" />
    <div className="h-3 bg-[var(--surface-subtle)] rounded w-2/5 shimmer-paper" />
  </div>
);

/**
 * Book-opening stage paired with subtle paper-shimmering book silhouettes (zero loading text)
 */
export interface BookListSkeletonProps {
  count?: number;
  label?: string;
  showSpinner?: boolean;
}

export const BookListSkeleton: React.FC<BookListSkeletonProps> = ({
  count = 5,
  label,
}) => (
  <div
    className="relative w-full py-6 animate-fade-in"
    aria-label={label || bn.states.loading}
  >
    {/* Subtle book grid silhouette underneath */}
    <div
      aria-hidden="true"
      className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6 w-full opacity-35 pointer-events-none"
    >
      {Array.from({ length: count }).map((_, i) => (
        <BookCardSkeleton key={i} />
      ))}
    </div>

    {/* Centered interactive book-opening loader */}
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="p-5 rounded-2xl bg-[var(--surface)]/85 backdrop-blur-xs border border-[var(--line)] shadow-elevated">
        <BookOpeningLoader size="md" label={label || bn.states.loading} />
      </div>
    </div>
  </div>
);

/**
 * Wrapper pairing any content skeleton with an expressive book-opening animation (no visible text)
 */
export interface SkeletonWithLoaderProps {
  label?: string;
  sublabel?: string;
  spinnerSize?: 'xs' | 'sm' | 'md' | 'lg';
  position?: 'top' | 'inline' | 'center';
  className?: string;
  children: React.ReactNode;
}

export const SkeletonWithLoader: React.FC<SkeletonWithLoaderProps> = ({
  label,
  spinnerSize = 'md',
  className = '',
  children,
}) => (
  <div className={`relative w-full ${className}`} aria-label={label || bn.states.loading}>
    <div className="opacity-40 pointer-events-none">{children}</div>
    <div className="absolute inset-0 z-10 flex items-center justify-center">
      <div className="p-4 rounded-2xl bg-[var(--surface)]/88 backdrop-blur-xs border border-[var(--line)] shadow-elevated">
        <BookOpeningLoader
          size={spinnerSize === 'lg' ? 'lg' : spinnerSize === 'xs' || spinnerSize === 'sm' ? 'sm' : 'md'}
          label={label || bn.states.loading}
        />
      </div>
    </div>
  </div>
);

/**
 * Empty state with expressive animated open-book visual and optional action
 */
interface EmptyStateProps {
  title?: string;
  description?: string;
  actionText?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title = bn.states.emptyTitle,
  description,
  actionText,
  actionLabel,
  onAction,
  icon,
}) => {
  const btnLabel = actionLabel || actionText;
  return (
    <div className="flex flex-col items-center justify-center text-center p-8 rounded-2xl bg-[var(--surface)] border border-dashed border-[var(--line)] my-4 group">
      {icon ? (
        <div className="text-[var(--muted)] mb-3 transition-transform duration-200 group-hover:scale-105">{icon}</div>
      ) : (
        <div className="w-14 h-14 rounded-2xl bg-[var(--brand-50)] border border-[var(--brand-200)] flex items-center justify-center text-[var(--brand)] mb-3.5 animate-book-rock">
          <svg
            className="w-7 h-7"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.65"
              d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
            />
          </svg>
        </div>
      )}
      <h3 className="text-base font-display font-bold text-[var(--ink)]">
        {title}
      </h3>
      {description && (
        <p className="text-sm text-[var(--muted)] mt-1 max-w-sm">
          {description}
        </p>
      )}
      {btnLabel && onAction && (
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={onAction}>
            {btnLabel}
          </Button>
        </div>
      )}
    </div>
  );
};

/**
 * Error state with expressive alert icon and animated retry control
 */
interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  message = 'তথ্য লোড করার সময় একটি ত্রুটি ঘটেছে।',
  onRetry,
}) => (
  <div
    role="alert"
    className="flex flex-col items-center justify-center text-center p-6 rounded-2xl bg-[var(--danger-bg)] border border-[var(--danger)]/20 my-4"
  >
    <div className="w-11 h-11 rounded-full bg-[var(--danger)]/15 text-[var(--danger)] flex items-center justify-center mb-2.5 animate-icon-pop">
      <svg
        className="w-5 h-5"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
        />
      </svg>
    </div>
    <h3 className="text-base font-display font-bold text-[var(--danger)]">
      {bn.states.errorTitle}
    </h3>
    <p className="text-sm text-[var(--muted)] mt-1 max-w-md">
      {message}
    </p>
    {onRetry && (
      <div className="mt-4">
        <Button
          variant="danger"
          size="sm"
          onClick={onRetry}
          icon={
            <svg className="w-4 h-4 transition-transform duration-300 group-hover:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          }
        >
          {bn.states.retry}
        </Button>
      </div>
    )}
  </div>
);

/**
 * Offline / slow network banner
 */
export const OfflineBanner: React.FC = () => (
  <div className="w-full bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-center text-xs text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2">
    <svg
      className="w-4 h-4 text-amber-600 animate-icon-pop"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M13 10V3L4 14h7v7l9-11h-7z"
      />
    </svg>
    <span>{bn.states.offlineNotice}</span>
  </div>
);
