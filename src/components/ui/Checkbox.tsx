import React from 'react';

interface CheckboxProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: React.ReactNode;
  error?: string | null;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, error, id, className = '', ...props }, ref) => {
    const inputId = id || `check-${Math.random().toString(36).slice(2, 8)}`;
    const errorId = `${inputId}-error`;

    return (
      <div className="flex flex-col gap-1">
        <label
          htmlFor={inputId}
          className="flex items-start gap-3 min-h-[44px] cursor-pointer py-1 select-none"
        >
          <input
            ref={ref}
            id={inputId}
            type="checkbox"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className={`mt-1 h-5 w-5 rounded border-neutral-300 dark:border-neutral-700 text-[var(--brand-600)] focus:ring-[var(--brand-600)] transition-colors shrink-0 ${className}`}
            {...props}
          />
          <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200 leading-snug pt-0.5">
            {label}
          </span>
        </label>
        {error && (
          <p id={errorId} role="alert" className="text-xs font-medium text-red-600 dark:text-red-400 pl-8">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Checkbox.displayName = 'Checkbox';
