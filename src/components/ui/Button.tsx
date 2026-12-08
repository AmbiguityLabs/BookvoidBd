import React from 'react';
import { CircularLoader } from './CircularLoader';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  icon,
  fullWidth = false,
  className = '',
  ...props
}) => {
  const baseClasses = `group relative inline-flex items-center justify-center font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:opacity-50 disabled:cursor-not-allowed select-none touch-press whitespace-nowrap shrink-0 rounded-xl cursor-pointer ${fullWidth ? 'w-full' : ''}`;

  // Size styling ensuring minimum 44px mobile touch target
  const sizeClasses = {
    sm: 'min-h-[44px] px-3.5 py-2 text-xs sm:text-sm gap-1.5',
    md: 'min-h-[44px] px-4 py-2.5 text-sm sm:text-base gap-2',
    lg: 'min-h-[48px] px-6 py-3 text-base sm:text-lg gap-2.5',
  }[size];

  // Variants using master tokens with balanced light/dark contrast
  const variantClasses = {
    primary:
      'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold hover:opacity-95 active:opacity-90 shadow-2xs border border-[var(--brand)]/30',
    secondary:
      'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--bg)] active:opacity-90 border border-[var(--line)] shadow-2xs',
    ghost:
      'bg-transparent text-[var(--ink)] hover:bg-[var(--surface)] active:bg-[var(--bg)]',
    danger:
      'bg-[var(--danger)] text-white hover:opacity-95 active:opacity-90 shadow-2xs border border-[var(--danger)]/30',
  }[variant];

  return (
    <button
      disabled={disabled || loading}
      className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`}
      {...props}
    >
      {loading ? (
        <span className="flex items-center gap-2">
          <CircularLoader
            size={size === 'lg' ? 'md' : 'sm'}
            strokeWidth={2}
            color="text-current"
          />
          <span>{children}</span>
        </span>
      ) : (
        <>
          {icon && <span className="shrink-0">{icon}</span>}
          <span>{children}</span>
        </>
      )}
    </button>
  );
};
