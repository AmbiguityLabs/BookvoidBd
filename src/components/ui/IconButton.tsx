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
    ghost: 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800',
    secondary: 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700',
    primary: 'bg-[var(--brand-600)] text-white hover:bg-[var(--brand-700)]',
    danger: 'text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30',
  }[variant];

  return (
    <button
      aria-label={ariaLabel}
      className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-600)] disabled:opacity-50 touch-press shrink-0 ${variantStyles} ${className}`}
      {...props}
    >
      {icon}
    </button>
  );
};
