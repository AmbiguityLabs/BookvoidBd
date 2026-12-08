import React from 'react';

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string;
  icon: React.ReactNode;
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger';
}

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  'aria-label': ariaLabel,
  variant = 'ghost',
  className = '',
  ...props
}) => {
  const variantStyles = {
    ghost: 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]',
    secondary: 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:border-[var(--brand)]',
    primary: 'bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90',
    danger: 'text-[var(--danger)] hover:bg-[var(--danger-bg)]',
  }[variant];

  return (
    <button
      aria-label={ariaLabel}
      className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:opacity-50 touch-press shrink-0 cursor-pointer ${variantStyles} ${className}`}
      {...props}
    >
      {icon}
    </button>
  );
};
