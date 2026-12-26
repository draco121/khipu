import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { VigillShaderPlane } from '../components/VigillShaderPlane';
import { MotionCard } from '../components/MotionCard';
import { KineticText } from '../components/KineticText';

/**
 * 9:16 Vertical Frameless Editorial Motion Graphics Template for Reels / Shorts / X.
 * Zero metallic bezels — crisp translucent hairline cards, masked kinetic type, live GLSL shader.
 */
export const VigillReelMotion: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const drift = Math.sin(frame / 26) * 7;
  const pillIn = spring({
    frame,
    fps,
    config: { damping: 20, stiffness: 130 },
  });
  const ctaIn = spring({
    frame: Math.max(0, frame - 24),
    fps,
    config: { damping: 20, stiffness: 120 },
  });
  const beamY = interpolate(frame, [20, 120], [16, 74], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });

  return (
    <AbsoluteFill style={{ backgroundColor: '#0E1117' }}>
      <VigillShaderPlane theme={0} mode={0.35} calm={0.48} />

      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 42%, rgba(10,13,20,0.34) 0%, rgba(10,13,20,0.78) 100%)',
        }}
      />

      {/* Top safe-zone hook */}
      <div
        style={{
          position: 'absolute',
          top: 168,
          left: 64,
          right: 64,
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
            color: '#8AB4F8',
            background: 'rgba(66, 133, 244, 0.14)',
            border: '1px solid rgba(138, 180, 248, 0.30)',
            padding: '10px 24px',
            borderRadius: 999,
            marginBottom: 28,
            opacity: pillIn,
            transform: `translateY(${interpolate(pillIn, [0, 1], [14, 0])}px)`,
          }}
        >
          31 MB RAM · 39 ms recall
        </div>

        <KineticText
          lines={[
            { text: 'Switch AI tools.' },
            { text: 'Keep every decision.', accent: true },
          ]}
          fontSize={74}
          lineHeight={1.06}
          color="#FFFFFF"
          accentColor="#8AB4F8"
          align="center"
          delay={4}
          stagger={7}
        />
      </div>

      {/* Center frameless layered showcase */}
      <div
        style={{
          position: 'absolute',
          left: 66,
          top: 520 + drift,
          zIndex: 4,
        }}
      >
        <MotionCard
          src="screenshots/cli-brief-recall-dark.png"
          alt="Real vigill CLI output"
          variant="dark"
          width={948}
          height={592}
          borderRadius={22}
          delay={10}
          enterY={36}
          tiltY={-2.5}
          tiltX={1.5}
          imgScale={interpolate(frame, [10, 180], [1.0, 1.045], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })}
          sheenProgress={interpolate(frame, [14, 140], [0, 1])}
          style={{
            border: '1px solid rgba(138, 180, 248, 0.28)',
            boxShadow: '0 44px 104px rgba(0, 0, 0, 0.65), 0 12px 32px rgba(0, 0, 0, 0.42)',
          }}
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
              borderTop: '1px solid rgba(138,180,248,0.32)',
              pointerEvents: 'none',
            }}
          />
        </MotionCard>
      </div>

      <div
        style={{
          position: 'absolute',
          right: 78,
          top: 1030 - drift * 0.8,
          zIndex: 5,
        }}
      >
        <MotionCard
          src="screenshots/web-benchmarks-light.png"
          alt="Vigill public benchmarks"
          variant="light"
          width={760}
          height={475}
          borderRadius={22}
          delay={20}
          enterY={44}
          tiltY={2.5}
          tiltX={-1}
          sheenProgress={interpolate(frame, [24, 160], [0, 1])}
          style={{
            boxShadow: '0 40px 96px rgba(0, 0, 0, 0.56)',
          }}
        />
      </div>

      {/* Bottom safe-zone CTA */}
      <div
        style={{
          position: 'absolute',
          bottom: 180,
          left: 64,
          right: 64,
          textAlign: 'center',
          zIndex: 6,
          opacity: ctaIn,
          transform: `translateY(${interpolate(ctaIn, [0, 1], [18, 0])}px)`,
        }}
      >
        <div
          className="mono"
          style={{
            display: 'inline-block',
            fontSize: 25,
            fontWeight: 500,
            color: '#FFFFFF',
            background: 'rgba(14, 17, 23, 0.86)',
            border: '1px solid rgba(138, 180, 248, 0.34)',
            backdropFilter: 'blur(16px)',
            padding: '16px 34px',
            borderRadius: 16,
            boxShadow: '0 22px 54px rgba(0, 0, 0, 0.45)',
          }}
        >
          vigill.dev · Starter $0 forever
        </div>
      </div>
    </AbsoluteFill>
  );
};
