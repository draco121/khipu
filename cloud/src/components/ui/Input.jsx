import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/cn.js';

const fieldBaseClass =
  'w-full rounded-[6px] border border-rule-2 bg-paper-2 px-3 text-[14px] text-ink placeholder:text-muted transition-colors duration-150 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-50 aria-[invalid=true]:border-bad';

export const Input = React.forwardRef(function Input({ className, type = 'text', ...props }, ref) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(fieldBaseClass, 'h-10', className)}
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
        className={cn(fieldBaseClass, 'h-10 pr-10', className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-muted hover:text-ink hover:bg-paper-3 transition-colors cursor-pointer"
      >
        {visible ? (
          <EyeOff size={15} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Eye size={15} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    </div>
  );
});

export const Select = React.forwardRef(function Select({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(fieldBaseClass, 'h-10 pr-8 cursor-pointer', className)}
      {...props}
    >
      {children}
    </select>
  );
});

export const Textarea = React.forwardRef(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(fieldBaseClass, 'py-2.5 leading-relaxed resize-y', className)}
      {...props}
    />
  );
});

export function Field({ label, hint, className, children }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      {label && <span className="text-[12px] font-medium text-ink-2">{label}</span>}
      {children}
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </label>
  );
}
