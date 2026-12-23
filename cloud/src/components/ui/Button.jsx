import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[2px] border-2 border-[#0d0d0d] font-bold tracking-[-0.01em] cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-3 focus-visible:outline-accent focus-visible:outline-offset-2 brutal-press',
  {
    variants: {
      variant: {
        primary:
          'bg-[#ff5a1f] text-[#0d0d0d] shadow-[3px_3px_0_#0d0d0d] hover:bg-[#ff6e3a] hover:shadow-[4px_4px_0_#0d0d0d]',
        secondary:
          'bg-white text-[#0d0d0d] shadow-[3px_3px_0_#0d0d0d] hover:bg-[#ffd600] hover:shadow-[4px_4px_0_#0d0d0d]',
        dark:
          'bg-[#0d0d0d] text-[#f4f1ea] shadow-[3px_3px_0_#ff5a1f] hover:bg-[#1f1f1f] hover:shadow-[4px_4px_0_#ff5a1f]',
        ghost:
          'bg-transparent border-transparent text-[#0d0d0d] hover:border-[#0d0d0d] hover:bg-[#e8e3d8]',
        danger:
          'bg-[#fee2e2] text-[#991b1b] shadow-[3px_3px_0_#0d0d0d] hover:bg-[#fecaca]',
        bay:
          'bg-[#1c1c1c] text-[#f4f1ea] border-[#f4f1ea] shadow-[3px_3px_0_#ff5a1f] hover:bg-[#2a2a2a]',
      },
      size: {
        sm: 'h-9 px-3.5 text-[13px]',
        md: 'h-10 px-4 text-[14px]',
        lg: 'h-12 px-6 text-[15px]',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  }
);

export const Button = React.forwardRef(function Button(
  { className, variant, size, type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
});

export { buttonVariants };
