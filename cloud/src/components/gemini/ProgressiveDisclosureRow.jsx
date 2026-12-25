import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { EXPRESSIVE_SPRING } from '../../lib/motion.js';

export function ProgressiveDisclosureRow({
  icon: Icon,
  title,
  summary,
  badge,
  defaultOpen = false,
  className,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={cn(
        'rounded-inner border border-border/70 bg-surface-low overflow-hidden transition-colors duration-200 ease-m3 motion-reduce:transition-none hover:bg-surface/80',
        className
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
      >
        <div className="min-w-0 flex items-center gap-3">
          {Icon && (
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container">
              <Icon size={15} strokeWidth={2} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[0.8438rem] font-medium text-foreground truncate">{title}</span>
              {badge}
            </div>
            {summary && (
              <div className="text-[0.75rem] text-muted-foreground truncate mt-0.5">{summary}</div>
            )}
          </div>
        </div>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={EXPRESSIVE_SPRING}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground"
        >
          <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={EXPRESSIVE_SPRING}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 pt-1 border-t border-border/40 text-[0.8125rem] text-muted-foreground">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
