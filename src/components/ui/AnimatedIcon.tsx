import React from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

export type IconMotion =
  | 'flutter'
  | 'drop'
  | 'pulse'
  | 'float'
  | 'bounce'
  | 'wiggle'
  | 'wave'
  | 'sway'
  | 'pop';

interface AnimatedIconProps extends Omit<LucideProps, 'ref'> {
  icon: LucideIcon;
  motion?: IconMotion;
  hoverOnly?: boolean;
}

const MOTION_CLASS: Record<IconMotion, string> = {
  flutter: 'icon-live-flutter',
  drop: 'icon-live-drop',
  pulse: 'icon-live-pulse',
  float: 'icon-live-float',
  bounce: 'icon-live-bounce',
  wiggle: 'icon-live-wiggle',
  wave: 'icon-live-wave',
  sway: 'icon-live-sway',
  pop: 'icon-live-pop',
};

export const AnimatedIcon: React.FC<AnimatedIconProps> = ({
  icon: Icon,
  motion = 'pulse',
  hoverOnly = false,
  className = '',
  ...rest
}) => {
  const baseClass = MOTION_CLASS[motion] || 'icon-live-pulse';
  const motionClass = hoverOnly ? `${baseClass}-hover` : baseClass;

  return (
    <Icon
      aria-hidden="true"
      className={`${motionClass} ${className}`.trim()}
      {...rest}
    />
  );
};
