import React from 'react';
import { ChevronUp } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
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
  const { t, formatNumber } = useI18n();
  const { bengaliDigits } = useTheme();

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={iVoted}
      title={title || (iVoted ? t.demand.unvoteBtn : t.demand.voteBtn)}
      className={`w-[52px] h-[56px] rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-colors select-none focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
        iVoted
          ? 'bg-[var(--vote-bg)] border-[var(--vote)]/40 text-[var(--vote)] font-bold'
          : 'bg-[var(--surface)] border-[var(--line)] text-[var(--muted)] hover:border-[var(--vote)]/50 hover:text-[var(--ink)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <ChevronUp className="w-4 h-4" strokeWidth={iVoted ? 2.5 : 2} aria-hidden="true" />
      <span className="text-xs font-semibold tabular-nums leading-none">
        {formatNumber(count, bengaliDigits)}
      </span>
    </button>
  );
};
