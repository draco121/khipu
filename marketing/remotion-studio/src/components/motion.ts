import type React from 'react';
import { Easing, interpolate } from 'remotion';

/**
 * Emil Kowalski Motion Guidelines + Vigill Mineral Paper / Obsidian Ink Tokens.
 *
 * Rules enforced across every Remotion composition:
 * 1. Exact Kowalski easing curves:
 *    - KOWALSKI_EASE_OUT       = cubic-bezier(0.23, 1, 0.32, 1)
 *    - KOWALSKI_EASE_OUT_CUBIC = cubic-bezier(0.215, 0.61, 0.355, 1)
 *    - KOWALSKI_EASE_IN_OUT    = cubic-bezier(0.645, 0.045, 0.355, 1)
 * 2. Asymmetric exits: exitFrames <= 0.7 * enterFrames.
 * 3. Zero bounce / elastic springs; subtle scale(0.96 -> 1.0) + translateY + opacity.
 * 4. Zero idle sine oscillation — every phase performs with intent.
 * 5. Zero CSS blur filters (prevents Skia GPU FBO artifacts).
 */

export const KOWALSKI_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const KOWALSKI_EASE_OUT_CUBIC = Easing.bezier(0.215, 0.61, 0.355, 1);
export const KOWALSKI_EASE_IN_OUT = Easing.bezier(0.645, 0.045, 0.355, 1);
export const KOWALSKI_EASE_IN = Easing.bezier(0.755, 0.05, 0.855, 0.06);

export const CLAMP = {
  extrapolateLeft: 'clamp' as const,
  extrapolateRight: 'clamp' as const,
};

export const VIGILL_TOKENS = {
  light: {
    bg: '#fafaf9',
    fg: '#14151a',
    surfaceLow: '#f3f3f1',
    surface: '#eaeae6',
    surfaceHigh: '#e0e0da',
    card: '#ffffff',
    border: '#e2e2dd',
    muted: '#474b57',
    primary: '#2563eb',
    primaryContainer: '#dbeafe',
    onPrimaryContainer: '#172554',
    ok: '#059669',
    okSoft: '#ecfdf5',
    warn: '#b45309',
    warnSoft: '#fffbeb',
    destructive: '#c81e1e',
    destructiveSoft: '#fef2f2',
    shadow: '0 24px 60px -12px rgba(20, 21, 26, 0.13), 0 4px 14px rgba(20, 21, 26, 0.06)',
  },
  dark: {
    bg: '#090a0f',
    fg: '#f1f3f9',
    surfaceLow: '#11131a',
    surface: '#181b25',
    surfaceHigh: '#222634',
    card: '#11131a',
    border: '#232736',
    muted: '#adb5c8',
    primary: '#60a5fa',
    primaryContainer: '#172c54',
    onPrimaryContainer: '#dbeafe',
    ok: '#34d399',
    okSoft: 'rgba(52, 211, 153, 0.14)',
    warn: '#fbbf24',
    warnSoft: 'rgba(251, 191, 36, 0.14)',
    destructive: '#ff8a8a',
    destructiveSoft: 'rgba(255, 138, 138, 0.14)',
    shadow: '0 28px 68px -12px rgba(0, 0, 0, 0.66), 0 4px 16px rgba(0, 0, 0, 0.38)',
  },
  gemini: {
    blue: '#4285F4',
    green: '#34A853',
    yellow: '#FBBC04',
    red: '#EA4335',
  },
} as const;

export const DEFAULT_ENTER_FRAMES = 14;

export function asymmetricExitFrames(enterFrames: number = DEFAULT_ENTER_FRAMES): number {
  return Math.max(4, Math.floor(enterFrames * 0.68));
}

export function kowalskiProgress(
  localFrame: number,
  delay: number = 0,
  durationFrames: number = DEFAULT_ENTER_FRAMES,
  easing: (t: number) => number = KOWALSKI_EASE_OUT
): number {
  const f = localFrame - delay;
  if (f <= 0) return 0;
  if (f >= durationFrames) return 1;
  return interpolate(f, [0, durationFrames], [0, 1], { ...CLAMP, easing });
}

export function kowalskiRevealStyle(
  localFrame: number,
  opts: {
    delay?: number;
    enterFrames?: number;
    offsetY?: number;
    offsetX?: number;
    startScale?: number;
    easing?: (t: number) => number;
  } = {}
): React.CSSProperties {
  const {
    delay = 0,
    enterFrames = DEFAULT_ENTER_FRAMES,
    offsetY = 18,
    offsetX = 0,
    startScale = 0.96,
    easing = KOWALSKI_EASE_OUT,
  } = opts;

  const p = kowalskiProgress(localFrame, delay, enterFrames, easing);
  if (p >= 0.9995) return {};

  const tx = interpolate(p, [0, 1], [offsetX, 0], CLAMP);
  const ty = interpolate(p, [0, 1], [offsetY, 0], CLAMP);
  const sc = interpolate(p, [0, 1], [startScale, 1], CLAMP);
  const op = interpolate(p, [0, 0.45, 1], [0, 0.88, 1], CLAMP);

  const transforms: string[] = [];
  if (Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05) {
    transforms.push(`translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`);
  }
  if (Math.abs(sc - 1) > 0.0005) {
    transforms.push(`scale(${sc.toFixed(4)})`);
  }

  return {
    transform: transforms.length > 0 ? transforms.join(' ') : undefined,
    opacity: op < 0.999 ? op : undefined,
  };
}

export function kowalskiExitStyle(
  localFrame: number,
  durationInFrames: number,
  opts: {
    enterFrames?: number;
    offsetY?: number;
    offsetX?: number;
    endScale?: number;
  } = {}
): React.CSSProperties {
  const {
    enterFrames = DEFAULT_ENTER_FRAMES,
    offsetY = -14,
    offsetX = 0,
    endScale = 0.97,
  } = opts;
  const exitFrames = asymmetricExitFrames(enterFrames);
  const start = durationInFrames - exitFrames;
  if (localFrame < start) return {};

  const p = interpolate(localFrame, [start, durationInFrames], [0, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN_OUT,
  });
  const tx = interpolate(p, [0, 1], [0, offsetX], CLAMP);
  const ty = interpolate(p, [0, 1], [0, offsetY], CLAMP);
  const sc = interpolate(p, [0, 1], [1, endScale], CLAMP);
  const op = interpolate(p, [0, 1], [1, 0], CLAMP);

  return {
    transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${sc.toFixed(4)})`,
    opacity: op,
  };
}

/**
 * Cut-the-Curve (LEFTWARD film current, partial travel ~12%, zero CSS blur).
 * Mirrors fast asymmetric exit (9 frames) into crisp deceleration entry (13 frames).
 */
export function cutTheCurveLeft(
  localFrame: number,
  durationInFrames: number,
  opts: { enter?: boolean; exit?: boolean; travelPx?: number }
): React.CSSProperties {
  const travel = opts.travelPx ?? 180;
  const enterFrames = 13;
  const exitFrames = 9; // <= 0.7 * enterFrames

  if (opts.enter && localFrame < enterFrames) {
    const x = interpolate(localFrame, [0, enterFrames], [travel, 0], {
      ...CLAMP,
      easing: KOWALSKI_EASE_OUT,
    });
    const op = interpolate(localFrame, [0, 7], [0.38, 1], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity: op < 0.999 ? op : undefined,
    };
  }

  const exitStart = durationInFrames - exitFrames;
  if (opts.exit && localFrame >= exitStart) {
    const x = interpolate(localFrame, [exitStart, durationInFrames], [0, -travel], {
      ...CLAMP,
      easing: KOWALSKI_EASE_IN,
    });
    const op = interpolate(localFrame, [exitStart, durationInFrames], [1, 0.25], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity: op,
    };
  }

  return {};
}

/**
 * Z-Forward Zoom-Through (same scale-velocity sign > 0 across cut, zero CSS blur).
 */
export function zoomThroughExit(localFrame: number, durationInFrames: number): React.CSSProperties {
  const exitFrames = 9;
  const s = durationInFrames - exitFrames;
  if (localFrame < s) return {};
  const sc = interpolate(localFrame, [s, durationInFrames], [1, 1.14], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN,
  });
  const op = interpolate(localFrame, [s, durationInFrames], [1, 0.22], CLAMP);
  return { transform: `scale(${sc.toFixed(4)})`, opacity: op };
}

export function zoomThroughEnter(localFrame: number): React.CSSProperties {
  const enterFrames = 14;
  if (localFrame >= enterFrames) return {};
  const sc = interpolate(localFrame, [0, enterFrames], [0.88, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_OUT,
  });
  const op = interpolate(localFrame, [0, 8], [0.35, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_OUT_CUBIC,
  });
  return {
    transform: Math.abs(sc - 1) > 0.0005 ? `scale(${sc.toFixed(4)})` : undefined,
    opacity: op < 0.999 ? op : undefined,
  };
}

/**
 * Inverse Zoom-Through (shrinking Z arrival: d(scale)/dt < 0 both sides, zero CSS blur).
 */
export function inverseZoomExit(localFrame: number, durationInFrames: number): React.CSSProperties {
  const exitFrames = 9;
  const s = durationInFrames - exitFrames;
  if (localFrame < s) return {};
  const sc = interpolate(localFrame, [s, durationInFrames], [1, 0.88], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN,
  });
  const op = interpolate(localFrame, [s, durationInFrames], [1, 0.22], CLAMP);
  return { transform: `scale(${sc.toFixed(4)})`, opacity: op };
}

export function inverseZoomEnter(localFrame: number): React.CSSProperties {
  const enterFrames = 15;
  if (localFrame >= enterFrames) return {};
  const sc = interpolate(localFrame, [0, enterFrames], [1.14, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_OUT,
  });
  const op = interpolate(localFrame, [0, 8], [0.4, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_OUT_CUBIC,
  });
  return {
    transform: Math.abs(sc - 1) > 0.0005 ? `scale(${sc.toFixed(4)})` : undefined,
    opacity: op < 0.999 ? op : undefined,
  };
}

/**
 * Three-phase Nudge Curve (10% ramp / 65% linear burst / 25% long deceleration tail).
 */
export function nudgeSlide(
  localFrame: number,
  startFrame: number,
  durationFrames: number,
  fromPx: number,
  toPx: number
): number {
  const u = Math.max(0, Math.min(1, (localFrame - startFrame) / Math.max(1, durationFrames)));
  if (u <= 0) return fromPx;
  if (u >= 1) return toPx;

  let progress = 0;
  if (u < 0.2) {
    const t = u / 0.2;
    progress = 0.1 * (t * t * t);
  } else if (u < 0.38) {
    const t = (u - 0.2) / 0.18;
    progress = 0.1 + 0.65 * t;
  } else {
    const t = (u - 0.38) / 0.62;
    progress = 0.75 + 0.25 * (1 - Math.pow(1 - t, 4));
  }
  return fromPx + (toPx - fromPx) * progress;
}
