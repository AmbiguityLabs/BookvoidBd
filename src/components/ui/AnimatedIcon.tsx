/**
 * AnimatedIcon — Expressive, living (compositor-only) Lucide vector icon micro-animations.
 * Automatically pauses under `prefers-reduced-motion: reduce`.
 */

import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type IconMotion =
  | 'flutter'
  | 'drop'
  | 'pulse'
  | 'float'
  | 'bounce'
  | 'wiggle'
  | 'wave'
  | 'sway'
  | 'pop'
  | 'none';

interface AnimatedIconProps {
  icon: LucideIcon;
  motion?: IconMotion;
  /** Only animate while parent `.group` is hovered or element itself is hovered */
  hoverOnly?: boolean;
  className?: string;
  strokeWidth?: number;
  fill?: string;
  label?: string;
}

const MOTION_CLASSES: Record<IconMotion, string> = {
  flutter: 'icon-live-flutter',
  drop: 'icon-live-drop',
  pulse: 'icon-live-pulse',
  float: 'icon-live-float',
  bounce: 'icon-live-bounce',
  wiggle: 'icon-live-wiggle',
  wave: 'icon-live-wave',
  sway: 'icon-live-sway',
  pop: 'icon-live-pop',
  none: '',
};

export const AnimatedIcon: React.FC<AnimatedIconProps> = ({
  icon: Icon,
  motion = 'none',
  hoverOnly = false,
  className = 'w-4 h-4',
  strokeWidth = 2,
  fill = 'none',
  label,
}) => {
  const animClass =
    motion === 'none'
      ? ''
      : hoverOnly
      ? `${MOTION_CLASSES[motion]}-hover`
      : MOTION_CLASSES[motion];

  return (
    <Icon
      className={`shrink-0 will-change-transform ${animClass} ${className}`}
      strokeWidth={strokeWidth}
      fill={fill}
      aria-hidden={label ? undefined : true}
      aria-label={label}
    />
  );
};
