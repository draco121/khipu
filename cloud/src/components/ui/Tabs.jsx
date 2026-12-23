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
          ? 'inline-flex items-center gap-6 border-b-2 border-[#0d0d0d]'
          : 'inline-flex items-center gap-1 rounded-[2px] border-2 border-[#0d0d0d] bg-[#e8e3d8] p-1 shadow-[3px_3px_0_#0d0d0d]',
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
        'inline-flex items-center gap-2 whitespace-nowrap text-[13.5px] font-bold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:opacity-45',
        variant === 'underline'
          ? '-mb-[2px] border-b-4 border-transparent pb-3 text-[#4f4c45] hover:text-[#0d0d0d] data-[state=active]:border-[#ff5a1f] data-[state=active]:text-[#0d0d0d]'
          : 'h-9 rounded-[2px] px-3.5 text-[#242424] hover:bg-white data-[state=active]:bg-[#0d0d0d] data-[state=active]:text-[#f4f1ea]',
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
      className={cn('focus-visible:outline-3 focus-visible:outline-accent focus-visible:outline-offset-2', className)}
      {...props}
    />
  );
});
