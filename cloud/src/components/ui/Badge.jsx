import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[12px] font-medium leading-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-paper-3 border-rule-2 text-ink-2',
        accent: 'bg-accent-soft border-accent/35 text-[#b53a0f]',
        cool: 'bg-cool-soft border-cool/30 text-cool',
        ok: 'bg-ok-soft border-ok/35 text-[#126943]',
        bad: 'bg-bad-soft border-bad/35 text-[#9f2720]',
        bay: 'bg-bay-2 border-bay-rule text-bay-ink-2',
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
