import React from 'react';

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
  const baseClasses = `relative inline-flex items-center justify-center font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:opacity-50 disabled:cursor-not-allowed select-none touch-press whitespace-nowrap shrink-0 rounded-xl ${fullWidth ? 'w-full' : ''}`;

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
          <svg
            className="animate-spin h-4 w-4 text-current"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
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
