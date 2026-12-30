import React from 'react';
import { cn } from '../../lib/cn.js';

const BADGE_CLASSES = {
  default: 'bg-surface text-foreground',
  accent: 'bg-primary-container text-on-primary-container',
  ok: 'bg-ok-soft text-ok',
  bad: 'bg-destructive-soft text-destructive',
  warn: 'bg-warn-soft text-warn',
};

export function Badge({ className, variant = 'default', ...props }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border-0 px-3 py-1 text-[0.75rem] font-medium leading-none whitespace-nowrap transition-[background-color,color,transform] duration-200 ease-m3 motion-reduce:transition-none',
        BADGE_CLASSES[variant] || BADGE_CLASSES.default,
        className
      )}
      {...props}
    />
  );
}
