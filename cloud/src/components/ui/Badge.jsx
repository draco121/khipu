import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border-0 px-3 py-1 text-[0.75rem] font-medium leading-none whitespace-nowrap transition-[background-color,color,transform] duration-200',
  {
    variants: {
      variant: {
        default: 'bg-surface text-foreground',
        accent: 'bg-primary-container text-on-primary-container',
        tonal: 'bg-primary-container text-on-primary-container',
        cool: 'bg-primary/12 text-primary',
        ok: 'bg-ok-soft text-ok',
        bad: 'bg-bad-soft text-destructive',
        highlight: 'bg-warn-soft text-warn',
        bay: 'bg-[#1d2029] text-[#eef1f7]',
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
