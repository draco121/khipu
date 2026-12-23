import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[2px] border-2 border-[#0d0d0d] px-2 py-0.5 font-mono text-[11.5px] font-semibold leading-tight whitespace-nowrap uppercase tracking-[0.02em]',
  {
    variants: {
      variant: {
        default: 'bg-[#e8e3d8] text-[#0d0d0d]',
        accent: 'bg-[#ff5a1f] text-[#0d0d0d]',
        cool: 'bg-[#dbeafe] text-[#0d0d0d]',
        ok: 'bg-[#bbf7d0] text-[#0d0d0d]',
        bad: 'bg-[#fecaca] text-[#991b1b]',
        highlight: 'bg-[#ffd600] text-[#0d0d0d]',
        bay: 'bg-[#111111] text-[#f4f1ea]',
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
