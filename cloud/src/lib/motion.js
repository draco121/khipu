// Canonical Material 3 Expressive motion constants matching DESIGN.md.
export const EXPRESSIVE_SPRING = { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 };
export const GENTLE_SPRING = { type: 'spring', stiffness: 220, damping: 28, mass: 1.0 };
export const M3_EASE = [0.2, 0, 0, 1];

export function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}
