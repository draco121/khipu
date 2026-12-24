import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const cardVariants = cva(
  'rounded-[16px] border border-border/70 shadow-none transition-[background-color,border-color,box-shadow,transform] duration-[250ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none motion-reduce:transform-none',
  {
    variants: {
      tier: {
        low: 'bg-surface-low text-card-foreground',
        surface: 'bg-surface text-foreground',
        high: 'bg-surface-high text-foreground',
        canvas: 'bg-background text-foreground',
      },
      interactive: {
        true: 'hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg',
        false: '',
      },
    },
    defaultVariants: {
      tier: 'low',
      interactive: false,
    },
  }
);

export const Card = React.forwardRef(function Card(
  { className, tier, interactive, ...props },
  ref
) {
  return <div ref={ref} className={cn(cardVariants({ tier, interactive }), className)} {...props} />;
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

export function CardFooter({ className, ...props }) {
  return <div className={cn('flex items-center gap-3 p-6 sm:p-7 pt-0', className)} {...props} />;
}
