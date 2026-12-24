import React, { useState } from 'react';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/cn.js';

const fieldBaseClass =
  'w-full rounded-[12px] border border-border bg-background px-3.5 text-[0.9062rem] font-normal text-foreground placeholder:text-muted-foreground transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none hover:border-border/90 focus:border-primary/60 focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-destructive/25';

export const Input = React.forwardRef(function Input({ className, type = 'text', ...props }, ref) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(fieldBaseClass, 'h-11', className)}
      {...props}
    />
  );
});

export const PasswordInput = React.forwardRef(function PasswordInput({ className, ...props }, ref) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative w-full">
      <input
        ref={ref}
        type={visible ? 'text' : 'password'}
        className={cn(fieldBaseClass, 'h-11 pr-11', className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-surface transition-colors cursor-pointer"
      >
        {visible ? (
          <EyeOff size={16} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <Eye size={16} strokeWidth={1.8} aria-hidden="true" />
        )}
      </button>
    </div>
  );
});

export const Select = React.forwardRef(function Select({ className, children, ...props }, ref) {
  const isAutoWidth = /\bw-auto\b/.test(className || '');
  return (
    <div className={cn('relative', isAutoWidth ? 'inline-block w-auto' : 'w-full')}>
      <select
        ref={ref}
        className={cn(
          fieldBaseClass,
          'h-11 appearance-none pr-9 cursor-pointer [&>option]:bg-popover [&>option]:text-popover-foreground',
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        size={15}
        strokeWidth={1.8}
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
});

export const Textarea = React.forwardRef(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(fieldBaseClass, 'rounded-[12px] py-3 leading-relaxed resize-y', className)}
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
