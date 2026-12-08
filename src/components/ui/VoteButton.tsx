import React from 'react';
import { ChevronUp, Flame } from 'lucide-react';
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
      className={`group w-[54px] h-[60px] folio-slice-sm flex flex-col items-center justify-center gap-0.5 transition-all duration-150 select-none touch-press focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
        iVoted
          ? 'bg-[var(--vote-bg)] text-[var(--vote)] font-bold'
          : 'bg-[var(--surface-subtle)]/80 text-[var(--muted)] hover:bg-[var(--vote-bg)]/70 hover:text-[var(--ink)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <AnimatedIcon
        key={iVoted ? 'voted' : 'unvoted'}
        icon={iVoted ? Flame : ChevronUp}
        motion={iVoted ? 'pulse' : 'bounce'}
        hoverOnly={!iVoted}
        fill={iVoted ? 'currentColor' : 'none'}
        className={`w-4.5 h-4.5 ${iVoted ? 'text-[var(--vote)]' : 'group-hover:text-[var(--vote)]'}`}
      />
      <span className="text-xs font-semibold tabular-nums leading-none">
        {formatNumber(count, bengaliDigits)}
      </span>
    </button>
  );
};
