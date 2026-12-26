import type React from 'react';
import { Easing, interpolate } from 'remotion';

/**
 * Exact Vigill Design Tokens from cloud/src/index.css (Mineral Paper & Obsidian Ink).
 */
export const TOKENS = {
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
    destructiveSoft: 'rgba(255, 138, 138, 0.13)',
    shadow: '0 28px 68px -12px rgba(0, 0, 0, 0.66), 0 4px 16px rgba(0, 0, 0, 0.38)',
  },
} as const;

export const CLAMP = {
  extrapolateLeft: 'clamp' as const,
  extrapolateRight: 'clamp' as const,
};

// HyperFrames cut-the-curve exact easing equivalents
export const power4In = (t: number) => t * t * t * t;
export const power4Out = (t: number) => 1 - Math.pow(1 - t, 4);
export const power3In = (t: number) => t * t * t;
export const expoOut = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
export const m3Decel = Easing.bezier(0.05, 0.7, 0.1, 1);

/**
 * Pure 2D slide helpers that return `undefined` once settled (< 0.05px),
 * preventing Chromium from keeping idle GPU-promoted compositor layers alive.
 */
export function slideYStyle(px: number): string | undefined {
  return Math.abs(px) > 0.05 ? `translateY(${px.toFixed(2)}px)` : undefined;
}

export function slideXStyle(px: number): string | undefined {
  return Math.abs(px) > 0.05 ? `translateX(${px.toFixed(2)}px)` : undefined;
}

/**
 * HyperFrames Cut-the-Curve (LEFTWARD current, ±230px partial travel, mirrored power4 eases).
 * Returns `{}` outside the active 10-frame entry/exit windows so steady frames carry zero CSS transform.
 */
export function cutTheCurveStyle(
  localFrame: number,
  durationInFrames: number,
  opts: { enterLeft?: boolean; exitLeft?: boolean }
): React.CSSProperties {
  if (opts.enterLeft && localFrame < 10) {
    const x = interpolate(localFrame, [0, 10], [230, 0], { ...CLAMP, easing: power4Out });
    const opacity = interpolate(localFrame, [0, 8], [0.35, 1], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity: opacity < 0.999 ? opacity : undefined,
    };
  }

  const exitStart = durationInFrames - 10;
  if (opts.exitLeft && localFrame >= exitStart) {
    const x = interpolate(localFrame, [exitStart, durationInFrames], [0, -230], {
      ...CLAMP,
      easing: power4In,
    });
    const opacity = interpolate(localFrame, [exitStart, durationInFrames - 3], [1, 0], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity,
    };
  }

  return {};
}

/**
 * HyperFrames Z-Forward Zoom-Through (12-frame overlapped cross-blend, zero Skia blur FBO tile glitches).
 */
export function zoomThroughExitStyle(localFrame: number, durationInFrames: number): React.CSSProperties {
  const s = durationInFrames - 12;
  if (localFrame < s) return {};
  const scale = interpolate(localFrame, [s, durationInFrames], [1, 1.12], {
    ...CLAMP,
    easing: power3In,
  });
  const opacity = interpolate(localFrame, [s, durationInFrames], [1, 0], CLAMP);
  return {
    transform: `scale(${scale.toFixed(4)})`,
    opacity,
  };
}

export function zoomThroughEnterStyle(localFrame: number): React.CSSProperties {
  if (localFrame >= 14) return {};
  const scale = interpolate(localFrame, [0, 14], [0.92, 1], { ...CLAMP, easing: expoOut });
  const opacity = interpolate(localFrame, [0, 12], [0, 1], { ...CLAMP, easing: expoOut });
  return {
    transform: Math.abs(scale - 1) > 0.0005 ? `scale(${scale.toFixed(4)})` : undefined,
    opacity: opacity < 0.999 ? opacity : undefined,
  };
}

/**
 * HyperFrames Inverse Zoom-Through (12-frame overlapped retraction into final arrival).
 */
export function inverseZoomExitStyle(localFrame: number, durationInFrames: number): React.CSSProperties {
  const s = durationInFrames - 12;
  if (localFrame < s) return {};
  const scale = interpolate(localFrame, [s, durationInFrames], [1, 0.9], {
    ...CLAMP,
    easing: power3In,
  });
  const opacity = interpolate(localFrame, [s, durationInFrames], [1, 0], CLAMP);
  return {
    transform: `scale(${scale.toFixed(4)})`,
    opacity,
  };
}

export function inverseZoomEnterStyle(localFrame: number): React.CSSProperties {
  if (localFrame >= 16) return {};
  const scale = interpolate(localFrame, [0, 16], [1.14, 1], { ...CLAMP, easing: expoOut });
  const opacity = interpolate(localFrame, [0, 12], [0, 1], { ...CLAMP, easing: expoOut });
  return {
    transform: Math.abs(scale - 1) > 0.0005 ? `scale(${scale.toFixed(4)})` : undefined,
    opacity: opacity < 0.999 ? opacity : undefined,
  };
}
