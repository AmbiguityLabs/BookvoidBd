import React from 'react';

/**
 * Standard Circular Loader Animation
 * Refined stroke thickness (not too thick, clean and balanced, strokeWidth default 2)
 */
export interface CircularLoaderProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;
  className?: string;
  strokeWidth?: number; // Standard refined stroke (default 2, never chunky or too thick)
  color?: string; // Text color class, e.g. 'text-[var(--brand)]' or 'text-current'
  label?: string; // Accessible description
  showLabel?: boolean;
}

export const CircularLoader: React.FC<CircularLoaderProps> = ({
  size = 'md',
  className = '',
  strokeWidth = 2,
  color = 'text-[var(--brand)]',
  label,
  showLabel = false,
}) => {
  const sizeMap: Record<string, number> = {
    xs: 14,
    sm: 18,
    md: 24,
    lg: 32,
    xl: 40,
  };
  const dimension = typeof size === 'number' ? size : sizeMap[size] || 24;

  return (
    <div
      role="status"
      aria-label={label || 'Loading...'}
      className={`inline-flex items-center gap-2.5 ${color} ${className}`}
    >
      <svg
        className="animate-spin shrink-0"
        width={dimension}
        height={dimension}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        style={{ animationDuration: '0.85s' }}
      >
        {/* Soft circular background track */}
        <circle
          cx="12"
          cy="12"
          r="9.5"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="opacity-20"
        />
        {/* Smooth spinning arc with clean, not-too-thick stroke */}
        <path
          d="M12 2.5a9.5 9.5 0 0 1 9.5 9.5"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          className="opacity-95"
        />
      </svg>
      {showLabel && label && (
        <span className="text-xs font-medium text-[var(--muted)] select-none">{label}</span>
      )}
      {!showLabel && <span className="sr-only">{label || 'Loading...'}</span>}
    </div>
  );
};

export const Spinner = CircularLoader;
