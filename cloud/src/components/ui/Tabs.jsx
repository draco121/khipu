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
          ? 'inline-flex items-center gap-6 border-b border-border/70'
          : 'inline-flex max-w-full items-center gap-0.5 overflow-x-auto no-scrollbar rounded-full border border-border/70 bg-surface-low p-1',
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
        'inline-flex items-center gap-2 whitespace-nowrap text-[0.8438rem] font-medium transition-[background-color,color,border-color] duration-200 ease-m3 motion-reduce:transition-none motion-reduce:transform-none cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-45',
        variant === 'underline'
          ? '-mb-[1px] border-b-2 border-transparent pb-3 text-muted-foreground hover:text-foreground active:scale-[0.97] data-[state=active]:border-primary data-[state=active]:text-primary'
          : 'h-8 rounded-full px-3.5 text-muted-foreground hover:text-foreground hover:bg-surface active:scale-[0.97] data-[state=active]:bg-primary-container data-[state=active]:text-on-primary-container',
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
      className={cn(
        'animate-tab-panel motion-reduce:animate-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
        className
      )}
      {...props}
    />
  );
});
