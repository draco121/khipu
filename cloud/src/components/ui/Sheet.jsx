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
      <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim backdrop-blur-xs animate-overlay motion-reduce:animate-none" />
      <Dialog.Content
        className={cn(
          'fixed z-50 flex flex-col bg-surface-low text-foreground shadow-modal border-border/40 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]',
          side === 'right'
            ? 'inset-y-0 right-0 w-full max-w-[28.75rem] rounded-l-sheet border-l animate-sheet-in motion-reduce:animate-none'
            : 'inset-y-0 left-0 w-[17rem] rounded-r-sheet border-r animate-sheet-left motion-reduce:animate-none',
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
            <div className="flex items-start justify-between gap-4 border-b border-border/50 px-6 py-5">
              <div className="min-w-0">
                {title && (
                  <Dialog.Title className="text-[1.1875rem] font-medium tracking-[-0.02em] text-foreground">
                    {title}
                  </Dialog.Title>
                )}
                {description ? (
                  <Dialog.Description className="mt-1 text-[0.8438rem] text-muted-foreground">
                    {description}
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{title}</Dialog.Description>
                )}
              </div>
              <Dialog.Close
                aria-label="Close panel"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-foreground hover:bg-surface-high active:scale-90 transition-[background-color,transform] duration-150 ease-m3 motion-reduce:transition-none motion-reduce:transform-none cursor-pointer"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </>
        )}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
