import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { cn } from '../../lib/cn.js';

gsap.registerPlugin(ScrollTrigger);

/**
 * Transparent scroll-choreography stage.
 * Renders no backdrop of its own so the single continuous landing shader canvas
 * remains completely unbroken across every section boundary.
 *
 * Stages pin only when the viewport is wide and tall enough to hold a whole stage (the `stage`
 * variant in index.css, mirrored in the matchMedia query below). Everywhere else a stage grows
 * with its content, so it never clips or runs into the next section. Children fill it with `flex-1`.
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
        desktop: '(min-width: 768px) and (min-height: 700px) and (prefers-reduced-motion: no-preference)',
        mobile:
          '((max-width: 767.98px) or (max-height: 699.98px)) and (prefers-reduced-motion: no-preference)',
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
        'relative flex w-full flex-col overflow-x-clip bg-transparent',
        pin ? 'stage:block stage:h-[var(--stage-height)]' : 'min-h-[100svh]',
        className
      )}
    >
      <div
        className={cn(
          'relative flex w-full flex-1 flex-col',
          pin && 'stage:sticky stage:top-0 stage:h-[100svh]'
        )}
      >
        <div className="relative z-10 flex w-full flex-1 flex-col">{children}</div>
      </div>
    </section>
  );
}
