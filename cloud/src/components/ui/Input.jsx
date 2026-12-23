import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/cn.js';

const fieldBaseClass =
  'w-full rounded-[2px] border-2 border-[#0d0d0d] bg-white px-3 text-[14.5px] font-medium text-[#0d0d0d] placeholder:text-[#5c584f] transition-shadow duration-150 focus:outline-none focus:shadow-[3px_3px_0_#ff5a1f] disabled:opacity-50 aria-[invalid=true]:border-[#c81e1e] aria-[invalid=true]:shadow-[3px_3px_0_#c81e1e]';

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
        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-[2px] text-[#4f4c45] hover:text-[#0d0d0d] hover:bg-[#e8e3d8] transition-colors cursor-pointer"
      >
        {visible ? (
          <EyeOff size={15} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Eye size={15} strokeWidth={2} aria-hidden="true" />
        )}
      </button>
    </div>
  );
});

export const Select = React.forwardRef(function Select({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(fieldBaseClass, 'h-10 pr-8 cursor-pointer [&>option]:bg-white [&>option]:text-[#0d0d0d]', className)}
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
      {label && <span className="text-[13px] font-bold text-[#0d0d0d]">{label}</span>}
      {children}
      {hint && <span className="text-[12px] text-[#4f4c45]">{hint}</span>}
    </label>
  );
}
