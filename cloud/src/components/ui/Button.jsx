import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] font-medium transition-colors duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2',
  {
    variants: {
      variant: {
        primary:
          'bg-accent text-accent-ink hover:brightness-105 btn-luminous font-semibold',
        secondary:
          'bg-paper-2 text-ink border border-rule-2 hover:border-ink-2/50 hover:bg-paper-2/80',
        ghost:
          'bg-transparent text-ink-2 hover:text-ink hover:bg-paper-2',
        danger:
          'bg-bad-soft text-bad border border-bad/40 hover:border-bad hover:bg-bad/15',
      },
      size: {
        sm: 'h-8 px-3 text-[13px]',
        md: 'h-10 px-4 text-[14px]',
        lg: 'h-11 px-5 text-[14px]',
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
