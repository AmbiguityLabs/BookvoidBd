import React from 'react';
import { BookOpen, AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from './Button';
import { useI18n } from '../../context/I18nContext';
import { AnimatedIcon } from './AnimatedIcon';
import { BookOpeningLoader } from './BookOpeningLoader';
import { CircularLoader, Spinner, type CircularLoaderProps } from './CircularLoader';

export { BookOpeningLoader, CircularLoader, Spinner, type CircularLoaderProps };

export const BookCardSkeleton: React.FC<{ withSpinner?: boolean }> = () => (
  <div className="flex flex-col gap-2 w-full">
    <div className="aspect-[2/3] w-full rounded-r-xl rounded-l-[3px] bg-[var(--surface-subtle)] border border-[var(--line)]/70 relative overflow-hidden book-spine-effect shimmer-paper" />
    <div className="h-4 bg-[var(--surface-subtle)] rounded-full w-4/5 mt-1 shimmer-paper" />
    <div className="h-3 bg-[var(--surface-subtle)] rounded-full w-3/5 shimmer-paper" />
    <div className="h-3 bg-[var(--surface-subtle)] rounded-full w-2/5 shimmer-paper" />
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
    <div
      className="relative w-full py-6 animate-fade-in"
      aria-label={resolvedLabel}
    >
      <div
        aria-hidden="true"
        className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6 w-full opacity-35 pointer-events-none"
      >
        {Array.from({ length: count }).map((_, i) => (
          <BookCardSkeleton key={i} />
        ))}
      </div>

      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="p-8 rounded-full folio-halo pointer-events-auto">
          <BookOpeningLoader size="md" label={resolvedLabel} />
        </div>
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
      <div className="opacity-35 pointer-events-none">{children}</div>
      <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
        <div className="p-7 rounded-full folio-halo pointer-events-auto">
          <BookOpeningLoader
            size={spinnerSize === 'lg' ? 'lg' : spinnerSize === 'xs' || spinnerSize === 'sm' ? 'sm' : 'md'}
            label={resolvedLabel}
          />
        </div>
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
    <div className="flex flex-col items-center justify-center text-center p-7 sm:p-9 folio-slice folio-blend my-3 group">
      {icon ? (
        <div className="text-[var(--muted)] mb-2.5 transition-transform duration-200 group-hover:scale-105">{icon}</div>
      ) : (
        <div className="w-12 h-12 rounded-full bg-[var(--brand-50)] border border-[var(--brand-200)]/60 flex items-center justify-center text-[var(--brand)] mb-3">
          <AnimatedIcon icon={BookOpen} motion="float" className="w-6 h-6" strokeWidth={1.75} />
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
        <div className="mt-3.5">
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
      className="flex flex-col items-center justify-center text-center p-6 folio-slice bg-[var(--danger-bg)] my-3"
    >
      <div className="w-11 h-11 rounded-full bg-[var(--danger)]/15 text-[var(--danger)] flex items-center justify-center mb-2.5">
        <AnimatedIcon icon={AlertTriangle} motion="wiggle" className="w-5 h-5" />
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
            icon={<RefreshCw className="w-3.5 h-3.5 transition-transform duration-300 group-hover:rotate-180" />}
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
