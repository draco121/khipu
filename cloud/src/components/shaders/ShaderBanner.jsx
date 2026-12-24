import React from 'react';
import { ShaderCanvas } from './ShaderCanvas.jsx';
import { cn } from '../../lib/cn.js';

export function ShaderBanner({
  shaderId = 'dot-matrix',
  calmValue = 0,
  className,
  innerClassName,
  children,
}) {
  return (
    <section
      className={cn(
        'relative w-full overflow-hidden bg-background pt-24 pb-12 sm:pt-28 sm:pb-16',
        className
      )}
    >
      <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
        <ShaderCanvas shaderId={shaderId} calmValue={calmValue} className="w-full h-full" />
        <div className="absolute inset-0 bg-gradient-to-r from-background/95 via-background/80 to-background/25" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background to-transparent" />
      </div>
      <div
        className={cn(
          'relative z-10 mx-auto max-w-[72.5rem] px-5 sm:px-8',
          innerClassName
        )}
      >
        {children}
      </div>
    </section>
  );
}
