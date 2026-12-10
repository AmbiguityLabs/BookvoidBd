import React, { useState } from 'react';
import { BookOpen, AlertTriangle, RefreshCw, WifiOff, Info } from 'lucide-react';
import { Button } from './Button';
import { useI18n } from '../../context/I18nContext';
import { CircularLoader, Spinner, type CircularLoaderProps } from './CircularLoader';
import { BookOpeningLoader } from './BookOpeningLoader';
import { AnimatedIcon } from './AnimatedIcon';

export { CircularLoader, Spinner, type CircularLoaderProps, BookOpeningLoader };

export const BookCardSkeleton: React.FC<{ withSpinner?: boolean }> = () => (
  <div className="flex flex-col gap-2 w-full">
    <div className="aspect-[2/3] w-full rounded-r-md rounded-l-[2px] bg-[var(--surface-subtle)] relative overflow-hidden shimmer-paper" />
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
  const [descOpen, setDescOpen] = useState(false);
  const btnLabel = actionLabel || actionText;
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4 my-2">
      {icon ? (
        <div className="text-[var(--muted)] mb-2.5">{icon}</div>
      ) : (
        <div className="text-[var(--muted)] mb-3">
          <AnimatedIcon icon={BookOpen} motion="flutter" className="w-7 h-7" strokeWidth={1.6} />
        </div>
      )}
      <div className="inline-flex items-center gap-1.5">
        <h3 className="text-base font-display font-bold text-[var(--ink)]">
          {title || t.states.emptyTitle}
        </h3>
        {description && (
          <button
            type="button"
            onClick={() => setDescOpen((v) => !v)}
            aria-expanded={descOpen}
            aria-label={title || t.states.emptyTitle}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--brand)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {description && descOpen && (
        <p className="text-xs sm:text-sm text-[var(--muted)] mt-1.5 max-w-sm animate-fade-in">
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
      className="flex flex-col items-center justify-center text-center p-6 rounded-xl bg-[var(--danger-bg)]/65 my-2"
    >
      <div className="text-[var(--danger)] mb-2.5">
        <AnimatedIcon icon={AlertTriangle} motion="wiggle" className="w-6 h-6" />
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
            className="group"
            icon={<AnimatedIcon icon={RefreshCw} motion="sway" hoverOnly className="w-3.5 h-3.5" />}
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
      <AnimatedIcon icon={WifiOff} motion="pulse" className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
      <span>{t.states.offlineNotice}</span>
    </div>
  );
};
