import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { cn } from '../../lib/cn.js';

gsap.registerPlugin(ScrollTrigger);

/**
 * Transparent scroll-choreography stage.
 * Renders no backdrop of its own so the single continuous landing shader canvas
 * remains completely unbroken across every section boundary.
 */
export function ScrollyStage({
  id,
  pinHeight = '220vh',
  pin = true,
  onProgress,
  className,
  children,
}) {
  const sectionRef = useRef(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const mm = gsap.matchMedia();

    mm.add(
      {
        desktop: '(min-width: 768px) and (prefers-reduced-motion: no-preference)',
        mobile: '(max-width: 767px) and (prefers-reduced-motion: no-preference)',
      },
      (context) => {
        const { desktop } = context.conditions;
        const st = ScrollTrigger.create({
          trigger: el,
          start: desktop && pin ? 'top top' : 'top bottom',
          end: desktop && pin ? 'bottom bottom' : 'bottom top',
          scrub: 0.45,
          onUpdate: (self) => {
            onProgress?.(self.progress);
          },
        });
        return () => st.kill();
      }
    );

    return () => mm.revert();
  }, [pin, onProgress]);

  return (
    <section
      id={id}
      ref={sectionRef}
      style={pin ? { '--stage-height': pinHeight } : undefined}
      className={cn(
        'relative w-full overflow-x-clip bg-transparent',
        pin ? 'motion-safe:md:h-[var(--stage-height)] min-h-[92svh]' : 'min-h-[100svh]',
        className
      )}
    >
      <div
        className={cn(
          'relative w-full',
          pin ? 'motion-safe:md:sticky motion-safe:md:top-0 motion-safe:md:h-[100svh] min-h-[92svh]' : 'h-[100svh]'
        )}
      >
        <div className="relative z-10 h-full w-full">{children}</div>
      </div>
    </section>
  );
}
