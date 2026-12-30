import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import {
  CLAMP,
  KOWALSKI_EASE_OUT,
  KOWALSKI_EASE_OUT_CUBIC,
  kowalskiProgress,
} from './motion';

export type KineticLine = {
  text: string;
  accent?: boolean;
};

type KineticTextProps = {
  lines: KineticLine[];
  color?: string;
  accentColor?: string;
  fontSize?: number;
  lineHeight?: number;
  fontWeight?: number;
  letterSpacing?: string;
  delay?: number;
  enterFrames?: number;
  stagger?: number;
  /** Render fully settled from frame 0 (e.g. cold open hooks) */
  instant?: boolean;
  align?: 'left' | 'center' | 'right';
  tabularNums?: boolean;
  style?: React.CSSProperties;
};

/**
 * Masked baseline reveal driven strictly by Emil Kowalski deceleration curves
 * (`cubic-bezier(0.23, 1, 0.32, 1)`), with zero bounce and zero CSS blur.
 */
export const KineticText: React.FC<KineticTextProps> = ({
  lines,
  color = '#f1f3f9',
  accentColor = '#60a5fa',
  fontSize = 60,
  lineHeight = 1.05,
  fontWeight = 600,
  letterSpacing = '-0.036em',
  delay = 0,
  enterFrames = 14,
  stagger = 4,
  instant = false,
  align = 'left',
  tabularNums = true,
  style,
}) => {
  const frame = useCurrentFrame();

  return (
    <div
      style={{
        textAlign: align,
        fontVariantNumeric: tabularNums ? 'tabular-nums' : undefined,
        ...style,
      }}
    >
      {lines.map((line, i) => {
        const p = instant
          ? 1
          : kowalskiProgress(frame, delay + i * stagger, enterFrames, KOWALSKI_EASE_OUT);
        const y = interpolate(p, [0, 1], [104, 0], CLAMP);
        const op = interpolate(p, [0, 0.35, 1], [0, 0.9, 1], {
          ...CLAMP,
          easing: KOWALSKI_EASE_OUT_CUBIC,
        });
        return (
          <div
            key={`${i}-${line.text}`}
            style={{
              overflow: 'hidden',
              paddingBottom: Math.round(fontSize * 0.08),
              marginBottom: -Math.round(fontSize * 0.06),
            }}
          >
            <div
              style={{
                fontSize,
                lineHeight,
                fontWeight,
                letterSpacing,
                color: line.accent ? accentColor : color,
                transform: Math.abs(y) > 0.05 ? `translateY(${y.toFixed(2)}%)` : undefined,
                opacity: op < 0.999 ? op : undefined,
              }}
            >
              {line.text}
            </div>
          </div>
        );
      })}
    </div>
  );
};
