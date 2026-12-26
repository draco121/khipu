import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

type KineticLine = {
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
  stagger?: number;
  align?: 'left' | 'center' | 'right';
  style?: React.CSSProperties;
};

/**
 * Crisp masked line-by-line baseline reveal driven strictly by Remotion spring physics.
 */
export const KineticText: React.FC<KineticTextProps> = ({
  lines,
  color = '#FFFFFF',
  accentColor = '#8AB4F8',
  fontSize = 60,
  lineHeight = 1.05,
  fontWeight = 600,
  letterSpacing = '-0.038em',
  delay = 0,
  stagger = 6,
  align = 'left',
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <div style={{ textAlign: align, ...style }}>
      {lines.map((line, i) => {
        const p = spring({
          frame: Math.max(0, frame - delay - i * stagger),
          fps,
          config: { damping: 21, stiffness: 135, mass: 0.85 },
        });
        const y = interpolate(p, [0, 1], [108, 0]);
        const op = interpolate(p, [0, 0.35, 1], [0, 0.9, 1]);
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
