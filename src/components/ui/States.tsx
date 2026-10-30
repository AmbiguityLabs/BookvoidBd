import React from 'react';
import { Button } from './Button';
import { bn } from '../../i18n/bn';

import { CircularLoader, Spinner, type CircularLoaderProps } from './CircularLoader';

export { CircularLoader, Spinner, type CircularLoaderProps };

/**
 * Skeleton Loader for individual Book Cards
 */
export const BookCardSkeleton: React.FC<{ withSpinner?: boolean }> = ({ withSpinner = false }) => (
  <div className="flex flex-col gap-2.5 animate-pulse w-full rounded-2xl bg-[var(--surface)] border border-[var(--line)] p-2.5">
    <div className="aspect-[2/3] w-full rounded-xl bg-[var(--surface-subtle)] relative overflow-hidden flex items-center justify-center">
      {withSpinner && (
        <CircularLoader size="sm" strokeWidth={2} className="text-[var(--brand)] opacity-60" />
      )}
    </div>
    <div className="h-4 bg-[var(--line)]/60 rounded-lg w-4/5 mt-1" />
    <div className="h-3 bg-[var(--line)]/40 rounded-md w-3/5" />
    <div className="h-3 bg-[var(--line)]/25 rounded-md w-2/5" />
  </div>
);

/**
 * Skeleton Loader for Book Grid with standard circular loader animation alongside
 */
export interface BookListSkeletonProps {
  count?: number;
  label?: string;
  showSpinner?: boolean;
}

export const BookListSkeleton: React.FC<BookListSkeletonProps> = ({
  count = 5,
  label,
  showSpinner = true,
}) => (
  <div className="flex flex-col gap-4 w-full animate-fade-in">
    {showSpinner && (
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs w-fit select-none">
        <div className="flex items-center gap-2.5">
          <CircularLoader size="sm" strokeWidth={2} className="text-[var(--brand)]" />
          <span className="text-xs font-medium text-[var(--muted)]">
            {label || bn.states.loading}
          </span>
        </div>
      </div>
    )}
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
      {Array.from({ length: count }).map((_, i) => (
        <BookCardSkeleton key={i} />
      ))}
    </div>
  </div>
);

/**
 * Wrapper for pairing any skeleton content with the circular standard loader alongside it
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
  sublabel,
  spinnerSize = 'sm',
  position = 'top',
  className = '',
  children,
}) => (
  <div className={`flex flex-col gap-3.5 w-full ${className}`}>
    {position === 'top' && (
      <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs w-fit select-none animate-fade-in">
        <CircularLoader size={spinnerSize} strokeWidth={2} className="text-[var(--brand)] shrink-0" />
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-[var(--ink)]">
            {label || bn.states.loading}
          </span>
          {sublabel && (
            <span className="text-[10px] text-[var(--muted)]">{sublabel}</span>
          )}
        </div>
      </div>
    )}
    <div className="relative w-full">
      {position === 'center' && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none">
          <div className="p-3.5 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-xs border border-[var(--line)] shadow-elevated flex items-center gap-2.5 animate-fade-in">
            <CircularLoader size="md" strokeWidth={2} className="text-[var(--brand)]" />
            <span className="text-xs font-medium text-[var(--ink)]">
              {label || bn.states.loading}
            </span>
          </div>
        </div>
      )}
      {children}
    </div>
  </div>
);

/**
 * Empty state with explanation and call-to-action
 */
interface EmptyStateProps {
  title?: string;
  description: string;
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
  <div className="flex flex-col items-center justify-center text-center p-8 rounded-2xl bg-neutral-50 dark:bg-neutral-900/50 border border-dashed border-neutral-300 dark:border-neutral-800 my-6">
    {icon ? (
      <div className="text-neutral-400 mb-3">{icon}</div>
    ) : (
      <div className="w-12 h-12 rounded-full bg-neutral-200 dark:bg-neutral-800 flex items-center justify-center text-neutral-400 mb-3">
        <svg
          className="w-6 h-6"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
            d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
          />
        </svg>
      </div>
    )}
    <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
      {title}
    </h3>
    <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1 max-w-sm">
      {description}
    </p>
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
 * Error state with friendly Bengali message and retry button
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
    className="flex flex-col items-center justify-center text-center p-6 rounded-2xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/50 my-6"
  >
    <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 flex items-center justify-center mb-2">
      <svg
        className="w-5 h-5"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
        />
      </svg>
    </div>
    <h3 className="text-base font-semibold text-red-900 dark:text-red-200">
      {bn.states.errorTitle}
    </h3>
    <p className="text-sm text-red-700 dark:text-red-300 mt-1 max-w-md">
      {message}
    </p>
    {onRetry && (
      <div className="mt-4">
        <Button variant="danger" size="sm" onClick={onRetry}>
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
      className="w-4 h-4 text-amber-600"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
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
