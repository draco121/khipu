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
      className={cn(
        'rounded-inner border border-border/70 bg-surface-low px-5 sm:px-6 transition-colors duration-200 ease-m3 motion-reduce:transition-none hover:bg-surface/65 mb-3 last:mb-0',
        className
      )}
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
          'flex flex-1 items-center justify-between gap-4 py-4.5 text-left text-[0.9688rem] font-medium tracking-[-0.01em] text-foreground transition-[color,transform] duration-150 ease-m3 motion-reduce:transition-none motion-reduce:transform-none hover:text-primary active:scale-[0.995] cursor-pointer group',
          className
        )}
        {...props}
      >
        <span>{children}</span>
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-foreground transition-[background-color,color,transform] duration-200 ease-m3 motion-reduce:transition-none motion-reduce:transform-none group-hover:scale-105 group-data-[state=open]:bg-primary-container group-data-[state=open]:text-on-primary-container">
          <ChevronDown
            size={16}
            strokeWidth={2}
            aria-hidden="true"
            className="transition-transform duration-200 ease-m3 motion-reduce:transition-none group-data-[state=open]:rotate-180"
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
      className={cn(
        'overflow-hidden text-[0.9062rem] leading-[1.65] text-muted-foreground animate-accordion-content motion-reduce:animate-none',
        className
      )}
      {...props}
    >
      <div className="pb-5 max-w-[68ch]">{children}</div>
    </AccordionPrimitive.Content>
  );
});
