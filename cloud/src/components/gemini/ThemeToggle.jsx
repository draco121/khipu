import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../lib/theme.js';
import { cn } from '../../lib/cn.js';
import { M3_EASE } from '../../lib/motion.js';

export function ThemeToggle({ className, size = 'md' }) {
  const { isDark, toggleTheme } = useTheme();
  const dim = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-low text-foreground hover:bg-surface-high active:scale-90 transition-[background-color,transform] duration-200 ease-m3 motion-reduce:transition-none motion-reduce:transform-none cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
        dim,
        className
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={isDark ? 'sun' : 'moon'}
          initial={{ rotate: -35, scale: 0.7, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          exit={{ rotate: 35, scale: 0.7, opacity: 0 }}
          transition={{ duration: 0.18, ease: M3_EASE }}
          className="inline-flex items-center justify-center"
        >
          {isDark ? (
            <Sun size={16} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Moon size={16} strokeWidth={1.9} aria-hidden="true" />
          )}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
