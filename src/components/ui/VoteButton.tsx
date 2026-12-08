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
      className={`group w-[52px] h-[64px] rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 select-none touch-press focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
        iVoted
          ? 'bg-[var(--vote-bg)] text-[var(--vote)] border border-[var(--vote)] font-bold shadow-2xs'
          : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--line)] hover:border-[var(--vote)] hover:text-[var(--ink)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <svg
        key={iVoted ? 'voted' : 'unvoted'}
        className={`w-5 h-5 transition-transform duration-150 ${
          iVoted
            ? 'text-[var(--vote)] animate-vote-lift'
            : 'text-[var(--muted)] group-hover:-translate-y-0.5 group-hover:text-[var(--vote)]'
        }`}
        fill={iVoted ? 'currentColor' : 'none'}
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={iVoted ? '2.2' : '1.8'}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
      </svg>
      <span className="text-xs font-semibold tabular-nums leading-none">
        {formatNumber(count, bengaliDigits)}
      </span>
    </button>
  );
};
