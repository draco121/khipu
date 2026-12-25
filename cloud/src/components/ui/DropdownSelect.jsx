import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';

export function DropdownSelect({
  value,
  onChange,
  options = [],
  ariaLabel,
  placeholder = 'Select...',
  align = 'start',
  className = '',
  triggerClassName = '',
  menuClassName = '',
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const optionRefs = useRef([]);
  const listboxId = useId();

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('focusin', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('focusin', handleOutside);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setActiveIndex(selectedIndex >= 0 ? selectedIndex : options.length > 0 ? 0 : -1);
    }
  }, [open, selectedIndex, options.length]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  function selectIndex(idx) {
    const opt = options[idx];
    if (!opt) return;
    onChange?.(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(e) {
    if (options.length === 0) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % options.length);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
        break;
      case 'Home':
        e.preventDefault();
        setActiveIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setActiveIndex(options.length - 1);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (activeIndex >= 0) selectIndex(activeIndex);
        break;
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
        break;
    }
  }

  return (
    <div ref={rootRef} className={cn('relative inline-block', className)}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={cn(
          'inline-flex h-9 items-center justify-between gap-2.5 rounded-full border border-border/70 bg-surface-low px-3.5 text-[0.8125rem] font-medium text-foreground transition-[background-color,border-color] duration-200 ease-m3 motion-reduce:transition-none hover:bg-surface hover:border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 cursor-pointer whitespace-nowrap',
          triggerClassName
        )}
      >
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <ChevronDown
          size={14}
          strokeWidth={1.8}
          aria-hidden="true"
          className={cn(
            'shrink-0 text-muted-foreground transition-transform duration-200 ease-m3 motion-reduce:transition-none',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            'absolute top-[calc(100%+6px)] z-50 min-w-[12rem] max-w-[18rem] max-h-[24rem] overflow-y-auto no-scrollbar rounded-inner border border-border/70 bg-popover p-1.5 shadow-popover animate-dialog motion-reduce:animate-none',
            align === 'end' ? 'right-0' : 'left-0',
            menuClassName
          )}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIndex;
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectIndex(idx)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2.5 rounded-control px-3 py-2 text-left text-[0.8125rem] transition-colors duration-150 ease-m3 motion-reduce:transition-none cursor-pointer',
                    isSelected
                      ? 'bg-primary-container text-on-primary-container font-medium'
                      : isActive
                        ? 'bg-surface text-foreground'
                        : 'text-popover-foreground hover:bg-surface'
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {opt.meta && (
                      <span className="font-mono tabular-nums text-[0.6875rem] opacity-75">{opt.meta}</span>
                    )}
                    {isSelected && <Check size={14} strokeWidth={2.2} aria-hidden="true" />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
