import { clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['xs', 'control', 'inner', 'card', 'sheet', 'pill'],
      shadow: ['popover', 'modal'],
      ease: ['m3', 'm3-decel', 'm3-accel'],
    },
  },
});

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
