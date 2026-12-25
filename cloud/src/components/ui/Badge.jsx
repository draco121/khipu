import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border-0 px-3 py-1 text-[0.75rem] font-medium leading-none whitespace-nowrap transition-[background-color,color,transform] duration-200 ease-m3 motion-reduce:transition-none',
  {
    variants: {
      variant: {
        default: 'bg-surface text-foreground',
        accent: 'bg-primary-container text-on-primary-container',
        ok: 'bg-ok-soft text-ok',
        bad: 'bg-destructive-soft text-destructive',
        warn: 'bg-warn-soft text-warn',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
