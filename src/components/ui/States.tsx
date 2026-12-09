import React from 'react';
import { BookOpen, AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from './Button';
import { useI18n } from '../../context/I18nContext';
import { CircularLoader, Spinner, type CircularLoaderProps } from './CircularLoader';
import { BookOpeningLoader } from './BookOpeningLoader';

export { CircularLoader, Spinner, type CircularLoaderProps, BookOpeningLoader };

export const BookCardSkeleton: React.FC<{ withSpinner?: boolean }> = () => (
  <div className="flex flex-col gap-2 w-full">
    <div className="aspect-[2/3] w-full rounded-r-md rounded-l-[2px] bg-[var(--surface-subtle)] border border-[var(--line)] relative overflow-hidden shimmer-paper" />
    <div className="h-3.5 bg-[var(--surface-subtle)] rounded w-4/5 mt-1 shimmer-paper" />
    <div className="h-3 bg-[var(--surface-subtle)] rounded w-3/5 shimmer-paper" />
  </div>
);

export interface BookListSkeletonProps {
  count?: number;
  label?: string;
  showSpinner?: boolean;
}

export const BookListSkeleton: React.FC<BookListSkeletonProps> = ({
  count = 5,
  label,
}) => {
  const { t } = useI18n();
  const resolvedLabel = label || t.states.loading;
  return (
    <div className="w-full py-2" aria-label={resolvedLabel}>
      <div
        aria-hidden="true"
        className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5 w-full"
      >
        {Array.from({ length: count }).map((_, i) => (
          <BookCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
};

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
}) => {
  const { t } = useI18n();
  const resolvedLabel = label || t.states.loading;
  return (
    <div className={`relative w-full ${className}`} aria-label={resolvedLabel}>
      <div className="opacity-50 pointer-events-none">{children}</div>
      <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
        <BookOpeningLoader size={spinnerSize} />
      </div>
    </div>
  );
};

interface EmptyStateProps {
  title?: string;
  description?: string;
  actionText?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionText,
  actionLabel,
  onAction,
  icon,
}) => {
  const { t } = useI18n();
  const btnLabel = actionLabel || actionText;
  return (
    <div className="flex flex-col items-center justify-center text-center p-8 rounded-lg border border-[var(--line)] bg-[var(--surface)] my-2">
      {icon ? (
        <div className="text-[var(--muted)] mb-2.5">{icon}</div>
      ) : (
        <div className="w-10 h-10 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] flex items-center justify-center text-[var(--muted)] mb-3">
          <BookOpen className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
        </div>
      )}
      <h3 className="text-base font-display font-bold text-[var(--ink)]">
        {title || t.states.emptyTitle}
      </h3>
      {description && (
        <p className="text-xs sm:text-sm text-[var(--muted)] mt-1 max-w-sm">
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

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  message,
  onRetry,
}) => {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center text-center p-6 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] my-2"
    >
      <div className="w-10 h-10 rounded-lg bg-[var(--danger)]/10 text-[var(--danger)] flex items-center justify-center mb-2.5">
        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-base font-display font-bold text-[var(--danger)]">
        {t.states.errorTitle}
      </h3>
      <p className="text-xs sm:text-sm text-[var(--muted)] mt-1 max-w-md">
        {message || t.states.errorDefault}
      </p>
      {onRetry && (
        <div className="mt-3.5">
          <Button
            variant="danger"
            size="sm"
            onClick={onRetry}
            icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t.states.retry}
          </Button>
        </div>
      )}
    </div>
  );
};

export const OfflineBanner: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="w-full bg-amber-500/10 border-b border-amber-500/20 px-4 py-1.5 text-center text-xs text-amber-800 dark:text-amber-200 flex items-center justify-center gap-1.5">
      <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <span>{t.states.offlineNotice}</span>
    </div>
  );
};
