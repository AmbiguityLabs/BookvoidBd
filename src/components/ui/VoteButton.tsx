import React from 'react';
import { ChevronUp } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import { useTheme } from '../../context/ThemeContext';
import { AnimatedIcon } from './AnimatedIcon';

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
      className={`group w-[48px] h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors select-none focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
        iVoted
          ? 'bg-[var(--vote-bg)] text-[var(--vote)] font-bold'
          : 'bg-[var(--surface-subtle)]/75 text-[var(--muted)] hover:bg-[var(--vote-bg)] hover:text-[var(--vote)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <AnimatedIcon
        icon={ChevronUp}
        motion={iVoted ? 'bounce' : 'float'}
        hoverOnly={!iVoted}
        strokeWidth={iVoted ? 2.5 : 2}
        className="w-4 h-4"
      />
      <span className="text-xs font-semibold tabular-nums leading-none">
        {formatNumber(count, bengaliDigits)}
      </span>
    </button>
  );
};
