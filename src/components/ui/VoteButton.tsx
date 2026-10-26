import React from 'react';
import { formatNumber } from '../../i18n/bn';
import { useTheme } from '../../context/ThemeContext';

interface VoteButtonProps {
  count: number;
  iVoted: boolean;
  onToggle: (e: React.MouseEvent) => void;
  disabled?: boolean;
  title?: string;
}

export const VoteButton: React.FC<VoteButtonProps> = ({
  count,
  iVoted,
  onToggle,
  disabled = false,
  title,
}) => {
  const { bengaliDigits } = useTheme();

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={iVoted}
      title={title || (iVoted ? 'ভোট তুলে নিন' : 'ভোট দিন')}
      className={`w-[52px] h-[64px] rounded-xl flex flex-col items-center justify-center gap-1 transition-all select-none touch-press focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
        iVoted
          ? 'bg-[var(--vote-bg)] text-[var(--vote)] border-2 border-[var(--vote)] font-bold shadow-xs'
          : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <svg
        className={`w-5 h-5 transition-transform ${iVoted ? 'scale-110 text-[var(--vote)]' : 'text-neutral-500'}`}
        fill={iVoted ? 'currentColor' : 'none'}
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={iVoted ? '2.5' : '2'}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
      </svg>
      <span className="text-xs font-semibold tabular-nums leading-none">
        {formatNumber(count, bengaliDigits)}
      </span>
    </button>
  );
};
