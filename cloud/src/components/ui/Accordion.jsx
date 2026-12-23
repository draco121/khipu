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
      className={cn('border-b border-rule', className)}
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
          'flex flex-1 items-center justify-between gap-4 py-4 text-left font-body text-[15px] font-medium tracking-normal text-ink transition-colors hover:text-accent cursor-pointer group',
          className
        )}
        {...props}
      >
        <span>{children}</span>
        <ChevronDown
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-muted transition-transform duration-200 group-data-[state=open]:rotate-180"
        />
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
      className={cn('overflow-hidden text-[14px] leading-relaxed text-ink-2', className)}
      {...props}
    >
      <div className="pb-4 max-w-[68ch]">{children}</div>
    </AccordionPrimitive.Content>
  );
});
