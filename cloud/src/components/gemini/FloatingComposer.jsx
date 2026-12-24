import React from 'react';
import { cn } from '../../lib/cn.js';

export function FloatingComposer({
  className,
  glow = false,
  leading = null,
  trailing = null,
  children,
  ...props
}) {
  return (
    <div
      className={cn(
        'group relative flex items-center gap-2 sm:gap-3 rounded-[20px] bg-surface-low border border-border/70 px-4 py-2.5 text-foreground transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
        glow && 'ai-gradient-ring',
        className
      )}
      {...props}
    >
      {leading && <div className="shrink-0 flex items-center">{leading}</div>}
      <div className="min-w-0 flex-1">{children}</div>
      {trailing && <div className="shrink-0 flex items-center gap-1.5">{trailing}</div>}
    </div>
  );
}
