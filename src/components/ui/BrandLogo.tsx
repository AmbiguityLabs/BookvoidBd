import React, { useId } from 'react';

interface BrandLogoProps {
  /**
   * "mark"  = transparent origami emblem with true negative-space facet cutouts
   * "badge" = crisp squircle container framing the emblem
   */
  variant?: 'mark' | 'badge';
  className?: string;
  title?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'mark',
  className = 'w-9 h-9',
  title = 'OpenShelf',
}) => {
  const uid = useId().replace(/:/g, '');
  const topId = `eb-top-${uid}`;
  const bottomId = `eb-bot-${uid}`;
  const navyId = `eb-navy-${uid}`;
  const sheenId = `eb-sheen-${uid}`;
  const creaseId = `eb-crease-${uid}`;
  const maskId = `eb-mask-${uid}`;
  const badgeBgId = `eb-bg-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1024 1024"
      role="img"
      aria-label={title}
      className={className}
    >
      <defs>
        <linearGradient id={topId} x1="0%" y1="0%" x2="100%" y2="38%">
          <stop offset="0%" stopColor="#0D68FF" />
          <stop offset="48%" stopColor="#2245FF" />
          <stop offset="100%" stopColor="#8A00FF" />
        </linearGradient>

        <linearGradient id={bottomId} x1="0%" y1="15%" x2="100%" y2="82%">
          <stop offset="0%" stopColor="#0A239E" />
          <stop offset="50%" stopColor="#2337F5" />
          <stop offset="100%" stopColor="#B000FF" />
        </linearGradient>

        <linearGradient id={navyId} x1="15%" y1="0%" x2="90%" y2="100%">
          <stop offset="0%" stopColor="#1733AD" />
          <stop offset="55%" stopColor="#0A1B70" />
          <stop offset="100%" stopColor="#050F4D" />
        </linearGradient>

        <linearGradient id={sheenId} x1="0%" y1="0%" x2="100%" y2="55%">
          <stop offset="0%" stopColor="#7CC6FF" stopOpacity="0.58" />
          <stop offset="55%" stopColor="#9A8CFF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#E19EFF" stopOpacity="0.06" />
        </linearGradient>

        <linearGradient id={creaseId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#020833" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#020833" stopOpacity="0" />
        </linearGradient>

        {variant === 'badge' && (
          <linearGradient id={badgeBgId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F8FAFF" />
            <stop offset="100%" stopColor="#EEF2FF" />
          </linearGradient>
        )}

        <mask id={maskId}>
          <rect x="-200" y="-200" width="1600" height="1600" fill="#fff" />
          <path d="M525 685 L814 522 L657 447 Z" fill="#000" />
          <path d="M303 899 L493 800 L836 737 L562 932 Z" fill="#000" />
        </mask>
      </defs>

      {variant === 'badge' && (
        <rect
          x="16"
          y="16"
          width="992"
          height="992"
          rx="236"
          fill={`url(#${badgeBgId})`}
          stroke="#123BFF"
          strokeOpacity="0.18"
          strokeWidth="18"
        />
      )}

      <g
        transform={
          variant === 'badge'
            ? 'translate(46.2, 38.6) scale(0.76)'
            : 'translate(-36.13, -52.44) scale(0.906)'
        }
        mask={`url(#${maskId})`}
      >
        {/* Diagonal spine */}
        <path
          d="M153 970 L500 369 L657 447 L525 685 L814 522 L901 623 L493 800 L303 899 L490 802 L562 932 Z"
          fill={`url(#${navyId})`}
        />

        {/* Spine edge light catch */}
        <path
          d="M153 970 L500 369 L516 377 L186 953 Z"
          fill="#4A77FF"
          fillOpacity="0.38"
        />

        {/* Upper wing */}
        <path
          d="M500 370 L544 287 Q550 274 565 277 L868 343 Q887 347 901 365 L1001 482 Q1027 512 994 536 L814 598 L525 685 L657 447 Z"
          fill={`url(#${topId})`}
        />

        {/* Upper bevel specular sheen */}
        <path
          d="M503 370 L544 287 Q550 274 565 277 L868 343 Q887 347 901 365 L996 476 Q1009 492 994 504 L882 406 Q868 392 848 387 L556 322 Z"
          fill={`url(#${sheenId})`}
        />

        {/* Internal origami overlap crease */}
        <path
          d="M500 369 L657 447 L592 564 L484 480 Z"
          fill={`url(#${creaseId})`}
        />

        {/* Lower wing */}
        <path
          d="M727 677 L885 624 Q905 617 919 635 L1042 752 Q1074 783 1038 811 L939 884 Q923 896 897 900 L562 932 L493 800 L836 737 Z"
          fill={`url(#${bottomId})`}
        />

        {/* Lower bevel specular sheen */}
        <path
          d="M727 677 L885 624 Q905 617 919 635 L1033 744 Q1046 757 1036 771 L910 668 Q897 657 878 663 L735 708 Z"
          fill={`url(#${sheenId})`}
        />
      </g>
    </svg>
  );
};
