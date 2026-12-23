import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn.js';

export const Sheet = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;

export function SheetContent({
  className,
  title,
  description,
  side = 'right',
  bare = false,
  children,
  ...props
}) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
      <Dialog.Content
        className={cn(
          'fixed z-50 flex flex-col bg-paper text-ink shadow-[0_16px_48px_rgba(24,25,27,0.22)] focus:outline-none',
          side === 'right'
            ? 'inset-y-0 right-0 w-full max-w-[440px] border-l border-rule-2 animate-sheet-in'
            : 'inset-y-0 left-0 w-[264px] border-r border-rule-2 animate-sheet-left',
          className
        )}
        {...props}
      >
        {bare ? (
          <>
            <Dialog.Title className="sr-only">{title}</Dialog.Title>
            <Dialog.Description className="sr-only">{description || title}</Dialog.Description>
            <div className="h-full overflow-y-auto">{children}</div>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4 border-b border-rule bg-paper-2 px-6 py-4">
              <div className="min-w-0">
                {title && (
                  <Dialog.Title className="font-display text-[17px] font-bold tracking-tight text-ink">
                    {title}
                  </Dialog.Title>
                )}
                {description ? (
                  <Dialog.Description className="mt-1 text-[13px] text-muted">
                    {description}
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{title}</Dialog.Description>
                )}
              </div>
              <Dialog.Close
                aria-label="Close panel"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-transparent text-muted hover:border-rule hover:bg-paper-3 hover:text-ink transition-colors cursor-pointer"
              >
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </>
        )}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
