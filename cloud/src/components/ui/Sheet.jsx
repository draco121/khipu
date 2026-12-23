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
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0d0d0d]/55" />
      <Dialog.Content
        className={cn(
          'fixed z-50 flex flex-col bg-[#f4f1ea] text-[#0d0d0d] focus-visible:outline-3 focus-visible:outline-accent focus-visible:outline-offset-[-3px]',
          side === 'right'
            ? 'inset-y-0 right-0 w-full max-w-[440px] border-l-2 border-[#0d0d0d] shadow-[-6px_0_0_#0d0d0d] animate-sheet-in motion-reduce:animate-none'
            : 'inset-y-0 left-0 w-[264px] border-r-2 border-[#0d0d0d] shadow-[6px_0_0_#0d0d0d] animate-sheet-left motion-reduce:animate-none',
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
            <div className="flex items-start justify-between gap-4 border-b-2 border-[#0d0d0d] bg-white px-6 py-4">
              <div className="min-w-0">
                {title && (
                  <Dialog.Title className="font-display text-[18px] font-extrabold tracking-tight text-[#0d0d0d]">
                    {title}
                  </Dialog.Title>
                )}
                {description ? (
                  <Dialog.Description className="mt-1 text-[13.5px] text-[#4f4c45]">
                    {description}
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{title}</Dialog.Description>
                )}
              </div>
              <Dialog.Close
                aria-label="Close panel"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white text-[#0d0d0d] hover:bg-[#ffd600] transition-colors cursor-pointer"
              >
                <X size={16} strokeWidth={2.4} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </>
        )}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
