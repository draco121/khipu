import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { VigillShaderPlane } from '../components/VigillShaderPlane';
import { MotionCard } from '../components/MotionCard';
import { KineticText } from '../components/KineticText';
import {
  CLAMP,
  KOWALSKI_EASE_IN_OUT,
  VIGILL_TOKENS,
  kowalskiRevealStyle,
} from '../components/motion';

const D = VIGILL_TOKENS.dark;

export const VigillReelMotion: React.FC = () => {
  const frame = useCurrentFrame();

  const pillStyle = kowalskiRevealStyle(frame, { delay: 0, enterFrames: 12, offsetY: 12 });
  const ctaStyle = kowalskiRevealStyle(frame, { delay: 22, enterFrames: 14, offsetY: 16 });
  const beamY = interpolate(frame, [20, 140], [16, 74], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN_OUT,
  });

  return (
    <AbsoluteFill style={{ backgroundColor: D.bg }}>
      <VigillShaderPlane theme={0} mode={0.35} calm={0.48} />

      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 42%, rgba(9,10,15,0.34) 0%, rgba(9,10,15,0.80) 100%)',
        }}
      />

      <div
        style={{
          position: 'absolute',
          top: 196,
          left: 68,
          right: 112,
          textAlign: 'center',
          zIndex: 6,
        }}
      >
        <div
          className="mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 21,
            fontWeight: 600,
            color: D.primary,
            background: D.primaryContainer,
            border: `1px solid ${D.border}`,
            padding: '10px 24px',
            borderRadius: 999,
            marginBottom: 28,
            ...pillStyle,
          }}
        >
          39 ms recall · 100% safe abstention
        </div>

        <KineticText
          lines={[
            { text: 'Switch AI tools.' },
            { text: 'Keep every decision.', accent: true },
          ]}
          fontSize={72}
          lineHeight={1.06}
          color={D.fg}
          accentColor={D.primary}
          align="center"
          delay={4}
          stagger={4}
        />
      </div>

      <div style={{ position: 'absolute', left: 68, top: 530, zIndex: 4 }}>
        <MotionCard
          src="screenshots/web-workspace-dark.png"
          alt="Vigill workspace memory overview"
          variant="dark"
          width={900}
          height={562}
          borderRadius={24}
          delay={10}
          enterY={28}
          imgScale={interpolate(frame, [10, 180], [1.0, 1.04], CLAMP)}
          sheenProgress={interpolate(frame, [14, 140], [0, 1], CLAMP)}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${beamY}%`,
              height: 78,
              background:
                'linear-gradient(180deg, rgba(66,133,244,0), rgba(66,133,244,0.18), rgba(66,133,244,0))',
              borderTop: '1px solid rgba(96,165,250,0.32)',
              pointerEvents: 'none',
            }}
          />
        </MotionCard>
      </div>

      <div style={{ position: 'absolute', right: 112, top: 1030, zIndex: 5 }}>
        <MotionCard
          src="screenshots/web-benchmarks-light.png"
          alt="Vigill public benchmarks"
          variant="light"
          width={740}
          height={462}
          borderRadius={24}
          delay={20}
          enterY={30}
          sheenProgress={interpolate(frame, [24, 160], [0, 1], CLAMP)}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 356,
          left: 68,
          right: 112,
          textAlign: 'center',
          zIndex: 6,
          ...ctaStyle,
        }}
      >
        <div
          className="mono"
          style={{
            display: 'inline-block',
            fontSize: 24,
            fontWeight: 600,
            color: D.fg,
            background: D.card,
            border: `1.5px solid ${D.border}`,
            padding: '16px 34px',
            borderRadius: 16,
            boxShadow: D.shadow,
          }}
        >
          vigill.dev · Starter $0 forever
        </div>
      </div>
    </AbsoluteFill>
  );
};
