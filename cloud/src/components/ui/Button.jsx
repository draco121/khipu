import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn.js';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium tracking-[-0.01em] transition-[background-color,border-color,color,opacity,transform,filter,box-shadow] duration-[180ms] ease-[cubic-bezier(0.2,0,0,1)] cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none',
  {
    variants: {
      variant: {
        primary:
          'bg-primary text-primary-foreground hover:brightness-105 hover:shadow-md shadow-xs',
        tonal:
          'bg-primary-container text-on-primary-container hover:brightness-95 hover:shadow-xs',
        secondary:
          'bg-surface text-foreground hover:bg-surface-high hover:shadow-xs',
        outline:
          'border border-border/70 bg-transparent text-foreground hover:bg-surface-low',
        dark:
          'bg-foreground text-background hover:opacity-90',
        ghost:
          'bg-transparent text-foreground hover:bg-surface-low',
        danger:
          'bg-destructive/12 text-destructive hover:bg-destructive/20',
        bay:
          'bg-[#282a2c] text-[#e3e3e3] hover:bg-[#333537]',
      },
      size: {
        sm: 'h-9 px-4 text-[0.8125rem]',
        md: 'h-10 px-5 text-[0.875rem]',
        lg: 'h-12 px-6 text-[0.9375rem]',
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
