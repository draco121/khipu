import React from 'react';
import { cn } from '../../lib/cn.js';

const fieldBaseClass =
  'w-full rounded-control border border-border bg-background px-3.5 text-[0.9062rem] font-normal text-foreground placeholder:text-muted-foreground transition-[background-color,border-color] duration-200 ease-m3 motion-reduce:transition-none hover:border-border/90 focus:border-primary/60 focus:bg-background focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50 aria-[invalid=true]:border-destructive';

export const Input = React.forwardRef(function Input({ className, type = 'text', ...props }, ref) {
  return <input ref={ref} type={type} className={cn(fieldBaseClass, 'h-11', className)} {...props} />;
});

export const Textarea = React.forwardRef(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(fieldBaseClass, 'rounded-control py-3 leading-relaxed resize-y', className)}
      {...props}
    />
  );
});

export function Field({ label, hint, className, children }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      {label && <span className="text-[0.8125rem] font-medium text-foreground pl-1">{label}</span>}
      {children}
      {hint && <span className="text-[0.75rem] text-muted-foreground pl-1">{hint}</span>}
    </label>
  );
}
