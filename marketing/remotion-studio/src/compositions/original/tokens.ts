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
 * HyperFrames Cut-the-Curve (LEFTWARD current, ±230px partial travel, mirrored power4 eases).
 */
export function cutTheCurveStyle(
  localFrame: number,
  durationInFrames: number,
  opts: { enterLeft?: boolean; exitLeft?: boolean }
) {
  let x = 0;
  let opacity = 1;

  if (opts.enterLeft && localFrame < 10) {
    x = interpolate(localFrame, [0, 10], [230, 0], { ...CLAMP, easing: power4Out });
    opacity = interpolate(localFrame, [0, 8], [0.35, 1], CLAMP);
  }

  const exitStart = durationInFrames - 10;
  if (opts.exitLeft && localFrame >= exitStart) {
    x = interpolate(localFrame, [exitStart, durationInFrames], [0, -230], {
      ...CLAMP,
      easing: power4In,
    });
    // Fade completes early (~70% through travel) per HyperFrames fade trick
    opacity = interpolate(localFrame, [exitStart, durationInFrames - 3], [1, 0], CLAMP);
  }

  return {
    transform: `translate3d(${x.toFixed(1)}px, 0, 0)`,
    opacity,
  };
}

/**
 * HyperFrames Z-Forward Zoom-Through (exit: 1 -> 1.2 + 14px blur; entry: 0.75 -> 1 + 14->0px blur expo.out).
 */
export function zoomThroughExitStyle(localFrame: number, durationInFrames: number) {
  const s = durationInFrames - 7;
  if (localFrame < s) return {};
  const scale = interpolate(localFrame, [s, durationInFrames], [1, 1.2], {
    ...CLAMP,
    easing: power3In,
  });
  const blur = interpolate(localFrame, [s, durationInFrames], [0, 14], {
    ...CLAMP,
    easing: power3In,
  });
  const opacity = interpolate(localFrame, [s, durationInFrames], [1, 0.15], CLAMP);
  return {
    transform: `scale(${scale.toFixed(4)})`,
    filter: `blur(${blur.toFixed(1)}px)`,
    opacity,
  };
}

export function zoomThroughEnterStyle(localFrame: number) {
  if (localFrame >= 15) return {};
  const scale = interpolate(localFrame, [0, 15], [0.75, 1], { ...CLAMP, easing: expoOut });
  const blur = interpolate(localFrame, [0, 15], [14, 0], { ...CLAMP, easing: expoOut });
  const opacity = interpolate(localFrame, [0, 15], [0.15, 1], { ...CLAMP, easing: expoOut });
  return {
    transform: `scale(${scale.toFixed(4)})`,
    filter: `blur(${blur.toFixed(1)}px)`,
    opacity,
  };
}

/**
 * HyperFrames Inverse Zoom-Through (exit: 1 -> 0.8; entry: 1.25 -> 1 composed retraction).
 */
export function inverseZoomExitStyle(localFrame: number, durationInFrames: number) {
  const s = durationInFrames - 7;
  if (localFrame < s) return {};
  const scale = interpolate(localFrame, [s, durationInFrames], [1, 0.8], {
    ...CLAMP,
    easing: power3In,
  });
  const blur = interpolate(localFrame, [s, durationInFrames], [0, 14], {
    ...CLAMP,
    easing: power3In,
  });
  const opacity = interpolate(localFrame, [s, durationInFrames], [1, 0.15], CLAMP);
  return {
    transform: `scale(${scale.toFixed(4)})`,
    filter: `blur(${blur.toFixed(1)}px)`,
    opacity,
  };
}

export function inverseZoomEnterStyle(localFrame: number) {
  if (localFrame >= 16) return {};
  const scale = interpolate(localFrame, [0, 16], [1.25, 1], { ...CLAMP, easing: expoOut });
  const blur = interpolate(localFrame, [0, 16], [14, 0], { ...CLAMP, easing: expoOut });
  const opacity = interpolate(localFrame, [0, 16], [0.15, 1], { ...CLAMP, easing: expoOut });
  return {
    transform: `scale(${scale.toFixed(4)})`,
    filter: `blur(${blur.toFixed(1)}px)`,
    opacity,
  };
}
