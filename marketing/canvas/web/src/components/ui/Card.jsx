import React from 'react';
import { cn } from '../../lib/cn.js';

const TIER_CLASSES = {
  low: 'bg-surface-low text-card-foreground',
  surface: 'bg-surface text-foreground',
  high: 'bg-surface-high text-foreground',
  canvas: 'bg-background text-foreground',
};

export const Card = React.forwardRef(function Card(
  { className, tier = 'low', interactive = false, ...props },
  ref
) {
  return (
    <div
      ref={ref}
      className={cn(
        'rounded-card border border-border/70 shadow-none transition-[background-color,border-color,transform] duration-[250ms] ease-m3 motion-reduce:transition-none motion-reduce:transform-none',
        TIER_CLASSES[tier] || TIER_CLASSES.low,
        interactive && 'hover:-translate-y-0.5 hover:border-primary/35 hover:bg-surface/75',
        className
      )}
      {...props}
    />
  );
});

export function CardHeader({ className, ...props }) {
  return <div className={cn('flex flex-col gap-1.5 p-6 sm:p-7 pb-0', className)} {...props} />;
}

export function CardTitle({ className, ...props }) {
  return (
    <h3
      className={cn('text-[1.125rem] font-medium tracking-[-0.02em] text-foreground', className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }) {
  return <p className={cn('text-[0.875rem] leading-relaxed text-muted-foreground', className)} {...props} />;
}

export function CardContent({ className, ...props }) {
  return <div className={cn('p-6 sm:p-7', className)} {...props} />;
}
