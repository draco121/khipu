import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] font-medium transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 active:translate-y-[0.5px]',
  {
    variants: {
      variant: {
        primary:
          'bg-[#c94214] text-accent-ink hover:bg-[#b3380e] btn-actuator font-semibold border border-[#a6320c]',
        secondary:
          'bg-paper-2 text-ink border border-rule-2 hover:bg-paper-3 hover:border-ink/35',
        ghost:
          'bg-transparent text-ink-2 hover:text-ink hover:bg-paper-3 border border-transparent',
        danger:
          'bg-bad-soft text-bad border border-bad/40 hover:bg-bad/15 hover:border-bad/60',
        bay:
          'bg-bay-2 text-bay-ink border border-bay-rule hover:border-bay-muted hover:bg-[#282a2e]',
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
