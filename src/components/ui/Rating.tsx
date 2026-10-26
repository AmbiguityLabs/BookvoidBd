import React from 'react';

interface RatingProps {
  value: number;
  onChange?: (val: number) => void;
  max?: number;
  size?: 'sm' | 'md' | 'lg';
  readonly?: boolean;
}

export const Rating: React.FC<RatingProps> = ({
  value,
  onChange,
  max = 5,
  size = 'md',
  readonly = false,
}) => {
  const [hoverVal, setHoverVal] = React.useState<number | null>(null);

  const starSizes = {
    sm: 'w-4 h-4 text-xs',
    md: 'w-6 h-6 text-sm',
    lg: 'w-8 h-8 text-base',
  }[size];

  const current = hoverVal ?? Math.round(value);

  return (
    <div
      role={readonly ? 'img' : 'radiogroup'}
      aria-label={`রেটিং: ${value} / ${max}`}
      className="inline-flex items-center gap-1"
    >
      {Array.from({ length: max }, (_, idx) => {
        const starNum = idx + 1;
        const isFilled = starNum <= current;

        if (readonly) {
          return (
            <span
              key={starNum}
              aria-hidden="true"
              className={`${starSizes} inline-flex items-center justify-center ${
                isFilled ? 'text-amber-500' : 'text-neutral-300 dark:text-neutral-700'
              }`}
            >
              ★
            </span>
          );
        }

        return (
          <button
            key={starNum}
            type="button"
            role="radio"
            aria-checked={starNum === Math.round(value)}
            aria-label={`${starNum} স্টার`}
            onClick={() => onChange && onChange(starNum)}
            onMouseEnter={() => setHoverVal(starNum)}
            onMouseLeave={() => setHoverVal(null)}
            className={`min-h-[44px] min-w-[36px] inline-flex items-center justify-center text-xl transition-transform active:scale-125 focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              isFilled ? 'text-amber-500' : 'text-neutral-300 dark:text-neutral-700'
            }`}
          >
            ★
          </button>
        );
      })}
    </div>
  );
};
