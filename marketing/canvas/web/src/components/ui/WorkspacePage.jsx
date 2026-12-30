import React from 'react';
import { cn } from '../../lib/cn.js';

export function WorkspacePage({ className, children, ...props }) {
  return (
    <div
      className={cn('mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-7', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function WorkspaceHeader({ title, badge, description, actions, className }) {
  return (
    <header
      className={cn(
        'flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-border/60 pb-5',
        className
      )}
    >
      <div className="min-w-0 flex-1 basis-[18rem]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">{title}</h1>
          {badge}
        </div>
        {description && (
          <p className="mt-1 text-[0.875rem] text-muted-foreground max-w-[58ch]">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
    </header>
  );
}
