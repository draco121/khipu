import React from 'react';
import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';

export const Accordion = AccordionPrimitive.Root;

export const AccordionItem = React.forwardRef(function AccordionItem(
  { className, ...props },
  ref
) {
  return (
    <AccordionPrimitive.Item
      ref={ref}
      className={cn('border-b-2 border-[#0d0d0d]', className)}
      {...props}
    />
  );
});

export const AccordionTrigger = React.forwardRef(function AccordionTrigger(
  { className, children, ...props },
  ref
) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        ref={ref}
        className={cn(
          'flex flex-1 items-center justify-between gap-4 py-4 text-left font-display text-[16px] font-bold tracking-[-0.01em] text-[#0d0d0d] transition-colors hover:text-[#b83708] cursor-pointer group',
          className
        )}
        {...props}
      >
        <span>{children}</span>
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white group-data-[state=open]:bg-[#ff5a1f]">
          <ChevronDown
            size={15}
            strokeWidth={2.5}
            aria-hidden="true"
            className="text-[#0d0d0d] transition-transform duration-200 group-data-[state=open]:rotate-180"
          />
        </span>
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
});

export const AccordionContent = React.forwardRef(function AccordionContent(
  { className, children, ...props },
  ref
) {
  return (
    <AccordionPrimitive.Content
      ref={ref}
      className={cn('overflow-hidden text-[15px] leading-relaxed text-[#242424]', className)}
      {...props}
    >
      <div className="pb-5 max-w-[68ch]">{children}</div>
    </AccordionPrimitive.Content>
  );
});
