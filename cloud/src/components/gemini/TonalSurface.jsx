import React from 'react';
import { cn } from '../../lib/cn.js';

const TIER_MAP = {
  canvas: 'bg-background text-foreground',
  low: 'bg-surface-low text-foreground',
  surface: 'bg-surface text-foreground',
  high: 'bg-surface-high text-foreground',
};

const RADIUS_MAP = {
  none: 'rounded-none',
  default: 'rounded-[16px]',
  card: 'rounded-[24px]',
  composer: 'rounded-[28px]',
  pill: 'rounded-full',
};

export function TonalSurface({
  as: Tag = 'div',
  tier = 'low',
  radius = 'card',
  className,
  children,
  ...props
}) {
  return (
    <Tag
      className={cn(
        TIER_MAP[tier] || TIER_MAP.low,
        RADIUS_MAP[radius] || RADIUS_MAP.card,
        className
      )}
      {...props}
    >
      {children}
    </Tag>
  );
}
