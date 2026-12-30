import React, { useLayoutEffect, useRef } from 'react';
import {
  continueRender,
  delayRender,
  interpolate,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import {
  CLAMP,
  KOWALSKI_EASE_OUT,
  VIGILL_TOKENS,
  kowalskiProgress,
} from './motion';

const imageCache = new Map<string, HTMLImageElement>();

type MotionCardProps = {
  /** Path inside public/, e.g. "screenshots/web-landing-dark.png" */
  src: string;
  alt?: string;
  variant?: 'dark' | 'light';
  width: number;
  height: number;
  borderRadius?: number;
  /** Kowalski entrance delay in frames */
  delay?: number;
  /** Kowalski entrance duration in frames */
  enterFrames?: number;
  /** Skip entrance animation (e.g. Frame 0 cold open or Z-seam arrival) */
  skipEnter?: boolean;
  /** Slide entrance offset in pixels */
  enterY?: number;
  enterX?: number;
  /** Internal screenshot zoom/pan rendered directly on 2D canvas */
  imgScale?: number;
  imgOffsetX?: number;
  imgOffsetY?: number;
  alignTopCenter?: boolean;
  /** Optional sheen sweep progress (0..1), painted directly on 2D canvas */
  sheenProgress?: number;
  opacity?: number;
  style?: React.CSSProperties;
  children?: React.ReactNode;
};

/**
 * Frameless Vigill product surface with deterministic 2D canvas image blitting.
 * Zero 3D CSS perspective/rotate transforms and zero Skia GPU FBO layer eviction;
 * uses Emil Kowalski deceleration curves (`cubic-bezier(0.23, 1, 0.32, 1)`).
 */
export const MotionCard: React.FC<MotionCardProps> = ({
  src,
  alt = '',
  variant = 'dark',
  width,
  height,
  borderRadius = 24,
  delay = 0,
  enterFrames = 14,
  skipEnter = false,
  enterY = 20,
  enterX = 0,
  imgScale = 1,
  imgOffsetX = 0,
  imgOffsetY = 0,
  alignTopCenter = true,
  sheenProgress,
  opacity = 1,
  style,
  children,
}) => {
  const frame = useCurrentFrame();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resolvedSrc = src.startsWith('http') || src.startsWith('/') ? src : staticFile(src);
  const isDark = variant === 'dark';
  const palette = isDark ? VIGILL_TOKENS.dark : VIGILL_TOKENS.light;

  const p = skipEnter ? 1 : kowalskiProgress(frame, delay, enterFrames, KOWALSKI_EASE_OUT);
  const tx = interpolate(p, [0, 1], [enterX, 0], CLAMP);
  const ty = interpolate(p, [0, 1], [enterY, 0], CLAMP);
  const sc = interpolate(p, [0, 1], [0.96, 1], CLAMP);
  const cardOpacity = interpolate(p, [0, 0.45, 1], [0, 0.88, 1], CLAMP) * opacity;

  useLayoutEffect(() => {
    const token = delayRender(`MotionCard blit ${src}`);
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        continueRender(token);
      }
    };

    const draw = (img: HTMLImageElement) => {
      if (settled) return;
      const c = canvasRef.current;
      if (c && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const ctx = c.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          const coverScale = Math.max(width / img.naturalWidth, height / img.naturalHeight) * imgScale;
          const dw = img.naturalWidth * coverScale;
          const dh = img.naturalHeight * coverScale;
          const dx = (alignTopCenter ? (width - dw) * 0.5 : 0) + imgOffsetX;
          const dy = imgOffsetY;
          ctx.fillStyle = palette.card;
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, dx, dy, dw, dh);

          if (typeof sheenProgress === 'number') {
            const clamped = Math.max(0, Math.min(1, sheenProgress));
            const cx = (-0.35 + clamped * 1.7) * width;
            const span = width * 0.36;
            const grad = ctx.createLinearGradient(cx - span, 0, cx + span, height * 0.45);
            const peak = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.28)';
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(0.5, peak);
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, width, height);
          }
        }
      }
      finish();
    };

    const cached = imageCache.get(resolvedSrc);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      draw(cached);
    } else {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imageCache.set(resolvedSrc, img);
        draw(img);
      };
      img.onerror = () => {
        finish();
      };
      img.src = resolvedSrc;
    }

    return () => {
      finish();
    };
  }, [
    resolvedSrc,
    src,
    width,
    height,
    imgScale,
    imgOffsetX,
    imgOffsetY,
    alignTopCenter,
    sheenProgress,
    isDark,
    palette.card,
  ]);

  const transforms: string[] = [];
  if (Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05) {
    transforms.push(`translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`);
  }
  if (Math.abs(sc - 1) > 0.0005) {
    transforms.push(`scale(${sc.toFixed(4)})`);
  }

  return (
    <div
      aria-label={alt}
      style={{
        position: 'relative',
        width,
        height,
        borderRadius,
        overflow: 'hidden',
        border: `1.5px solid ${palette.border}`,
        backgroundColor: palette.card,
        boxShadow: palette.shadow,
        opacity: cardOpacity < 0.999 ? cardOpacity : undefined,
        transform: transforms.length > 0 ? transforms.join(' ') : undefined,
        transformOrigin: 'center center',
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />
      {children}
    </div>
  );
};
