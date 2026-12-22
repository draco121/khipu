import React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../../lib/cn.js';

export const Tabs = TabsPrimitive.Root;

export const TabsList = React.forwardRef(function TabsList(
  { className, variant = 'underline', ...props },
  ref
) {
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        variant === 'underline'
          ? 'inline-flex items-center gap-6 border-b border-rule'
          : 'inline-flex items-center gap-1 rounded-[6px] bg-paper-3 p-1 border border-rule',
        className
      )}
      {...props}
    />
  );
});

export const TabsTrigger = React.forwardRef(function TabsTrigger(
  { className, variant = 'underline', ...props },
  ref
) {
  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        'inline-flex items-center gap-2 whitespace-nowrap text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:opacity-45',
        variant === 'underline'
          ? '-mb-px border-b-2 border-transparent pb-3 text-muted hover:text-ink data-[state=active]:border-accent data-[state=active]:text-ink'
          : 'h-8 rounded-[4px] px-3 text-muted hover:text-ink data-[state=active]:bg-paper-2 data-[state=active]:text-ink',
        className
      )}
      {...props}
    />
  );
});

export const TabsContent = React.forwardRef(function TabsContent({ className, ...props }, ref) {
  return (
    <TabsPrimitive.Content
      ref={ref}
      className={cn('focus-visible:outline-none', className)}
      {...props}
    />
  );
});
