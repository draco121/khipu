import React from 'react';
import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

type MotionCardProps = {
  /** Path inside public/, e.g. "screenshots/web-landing-dark.png" */
  src: string;
  alt?: string;
  variant?: 'dark' | 'light';
  width: number;
  height: number;
  borderRadius?: number;
  /** Optional spring entrance delay in frames */
  delay?: number;
  /** Slide entrance offset in pixels */
  enterY?: number;
  enterX?: number;
  /** Smooth subtle ambient tilt in degrees (kept <= 6deg for editorial taste) */
  tiltX?: number;
  tiltY?: number;
  /** Internal screenshot zoom/pan for focal Ken Burns motion */
  imgScale?: number;
  imgOffsetX?: number;
  imgOffsetY?: number;
  imgObjectPosition?: string;
  /** Optional sheen sweep progress (0..1) */
  sheenProgress?: number;
  opacity?: number;
  style?: React.CSSProperties;
  children?: React.ReactNode;
};

/**
 * Frameless editorial floating surface (Linear / Apple / Raycast aesthetic).
 * Zero metallic bezels or clunky 3D grey boxes — crisp 1px translucent hairline,
 * multi-layer ambient shadow, optional subtle sheen, and smooth focal UI zoom.
 */
export const MotionCard: React.FC<MotionCardProps> = ({
  src,
  alt = '',
  variant = 'dark',
  width,
  height,
  borderRadius = 20,
  delay = 0,
  enterY = 28,
  enterX = 0,
  tiltX = 0,
  tiltY = 0,
  imgScale = 1,
  imgOffsetX = 0,
  imgOffsetY = 0,
  imgObjectPosition = 'top left',
  sheenProgress,
  opacity = 1,
  style,
  children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 20, stiffness: 120, mass: 0.9 },
  });

  const tx = interpolate(enter, [0, 1], [enterX, 0]);
  const ty = interpolate(enter, [0, 1], [enterY, 0]);
  const sc = interpolate(enter, [0, 1], [0.965, 1]);
  const cardOpacity = interpolate(enter, [0, 0.45, 1], [0, 0.85, 1]) * opacity;

  const isDark = variant === 'dark';
  const borderColor = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.10)';
  const shadow = isDark
    ? '0 40px 96px rgba(0, 0, 0, 0.58), 0 12px 32px rgba(0, 0, 0, 0.36), 0 0 0 1px rgba(255, 255, 255, 0.04) inset'
    : '0 34px 82px rgba(15, 23, 42, 0.14), 0 8px 24px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(255, 255, 255, 0.72) inset';

  const sheenX =
    typeof sheenProgress === 'number'
      ? interpolate(sheenProgress, [0, 1], [-80, 120], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : null;

  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        borderRadius,
        overflow: 'hidden',
        border: `1px solid ${borderColor}`,
        background: isDark ? '#0D1017' : '#FFFFFF',
        boxShadow: shadow,
        opacity: cardOpacity,
        transform:
          tiltX !== 0 || tiltY !== 0
            ? `perspective(1800px) translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${sc.toFixed(4)}) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`
            : Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05 || Math.abs(sc - 1) > 0.0005
            ? `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${sc.toFixed(4)})`
            : undefined,
        transformOrigin: 'center center',
        ...style,
      }}
    >
      <Img
        src={staticFile(src)}
        alt={alt}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: imgObjectPosition,
          transform:
            Math.abs(imgOffsetX) > 0.05 || Math.abs(imgOffsetY) > 0.05 || Math.abs(imgScale - 1) > 0.0005
              ? `translate(${imgOffsetX.toFixed(2)}px, ${imgOffsetY.toFixed(2)}px) scale(${imgScale.toFixed(4)})`
              : undefined,
          transformOrigin: 'top left',
        }}
      />
      {sheenX !== null && (
        <div
          style={{
            position: 'absolute',
            inset: '-30% -50%',
            background: isDark
              ? 'linear-gradient(112deg, transparent 42%, rgba(255,255,255,0.09) 50%, transparent 58%)'
              : 'linear-gradient(112deg, transparent 42%, rgba(255,255,255,0.34) 50%, transparent 58%)',
            transform: `translateX(${sheenX}%)`,
            pointerEvents: 'none',
          }}
        />
      )}
      {children}
    </div>
  );
};
