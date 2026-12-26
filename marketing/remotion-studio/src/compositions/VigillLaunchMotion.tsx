import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { VigillShaderPlane } from '../components/VigillShaderPlane';
import { MotionCard } from '../components/MotionCard';
import { KineticText } from '../components/KineticText';

const WatchpointMark: React.FC<{ size?: number; color: string }> = ({ size = 28, color }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none">
    <path
      d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8"
      stroke={color}
      strokeWidth={2.0}
      strokeLinecap="round"
    />
    <path
      d="M7.2 14.5L14 23.6L20.8 14.5"
      stroke={color}
      strokeWidth={2.0}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx={14} cy={12.2} r={2.45} fill={color} />
  </svg>
);

const DarkAct: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const exit = interpolate(frame, [106, 128], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
  const driftY = Math.sin(frame / 28) * 6;
  const landingZoom = interpolate(frame, [0, 120], [1.0, 1.045], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const cliTiltY = interpolate(frame, [12, 120], [-5, -1.5], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const pillIn = spring({
    frame: Math.max(0, frame - 2),
    fps,
    config: { damping: 20, stiffness: 130 },
  });
  const beamY = interpolate(frame, [30, 88], [18, 66], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });

  return (
    <AbsoluteFill style={{ opacity: exit, pointerEvents: 'none' }}>
      {/* Left editorial copy column */}
      <div
        style={{
          position: 'absolute',
          left: 88,
          top: '50%',
          transform: 'translateY(-48%)',
          width: 650,
          zIndex: 5,
        }}
      >
        <div
          className="mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 16,
            fontWeight: 600,
            color: '#8AB4F8',
            background: 'rgba(66, 133, 244, 0.13)',
            border: '1px solid rgba(138, 180, 248, 0.28)',
            padding: '8px 18px',
            borderRadius: 999,
            marginBottom: 28,
            opacity: pillIn,
            transform: `translateY(${interpolate(pillIn, [0, 1], [14, 0])}px)`,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: '#8AB4F8',
            }}
          />
          31 MB RAM · 39 ms recall · 0 containers
        </div>

        <KineticText
          lines={[
            { text: 'One private memory' },
            { text: 'for all 6 AI' },
            { text: 'coding tools.', accent: true },
          ]}
          fontSize={70}
          lineHeight={1.06}
          color="#FFFFFF"
          accentColor="#8AB4F8"
          delay={4}
          stagger={6}
        />

        <div
          style={{
            fontSize: 22,
            lineHeight: 1.5,
            color: '#9FB0C8',
            marginTop: 26,
            maxWidth: 560,
            opacity: interpolate(frame, [16, 36], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
            transform: `translateY(${interpolate(frame, [16, 36], [14, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: Easing.out(Easing.cubic),
            })}px)`,
          }}
        >
          Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode — all reading the same
          plain-Markdown notes you own.
        </div>
      </div>

      {/* Right frameless layered stage */}
      <div
        style={{
          position: 'absolute',
          right: 76,
          top: 142,
          width: 980,
          height: 612,
          zIndex: 2,
          transform: `translate3d(0, ${driftY}px, 0)`,
        }}
      >
        <MotionCard
          src="screenshots/web-landing-dark.png"
          alt="Vigill dark mode web app"
          variant="dark"
          width={920}
          height={575}
          borderRadius={20}
          delay={4}
          enterX={40}
          enterY={16}
          tiltY={-4}
          tiltX={1.5}
          imgScale={landingZoom}
          sheenProgress={interpolate(frame, [8, 95], [0, 1])}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          right: 120,
          bottom: 92,
          zIndex: 4,
          transform: `translate3d(0, ${-driftY * 0.7}px, 0)`,
        }}
      >
        <MotionCard
          src="screenshots/cli-brief-recall-dark.png"
          alt="Real vigill brief and recall output"
          variant="dark"
          width={680}
          height={425}
          borderRadius={18}
          delay={16}
          enterY={36}
          enterX={18}
          tiltY={cliTiltY}
          tiltX={2}
          sheenProgress={interpolate(frame, [26, 110], [0, 1])}
          style={{
            border: '1px solid rgba(138, 180, 248, 0.28)',
            boxShadow: '0 44px 104px rgba(0,0,0,0.68), 0 12px 28px rgba(0,0,0,0.44)',
          }}
        >
          {/* Subtle animated focus highlight across the real CLI output */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${beamY}%`,
              height: 68,
              background:
                'linear-gradient(180deg, rgba(66,133,244,0), rgba(66,133,244,0.16), rgba(66,133,244,0))',
              borderTop: '1px solid rgba(138,180,248,0.28)',
              pointerEvents: 'none',
            }}
          />
        </MotionCard>
      </div>
    </AbsoluteFill>
  );
};

const LightAct: React.FC = () => {
  const frame = useCurrentFrame();

  const drift = Math.sin(frame / 30) * 5;
  const truckX = interpolate(frame, [0, 132], [28, -28], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });

  return (
    <AbsoluteFill>
      {/* Top editorial header row with generous whitespace */}
      <div
        style={{
          position: 'absolute',
          left: 88,
          right: 88,
          top: 98,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          zIndex: 6,
        }}
      >
        <div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              color: '#1A73E8',
              marginBottom: 12,
              opacity: interpolate(frame, [8, 24], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
            }}
          >
            Plain Markdown · Automatic Dreaming · Verified Benchmarks
          </div>
          <KineticText
            lines={[
              { text: '82.7% LongMemEval.' },
              { text: '100% safe abstention.', accent: true },
            ]}
            fontSize={58}
            lineHeight={1.06}
            color="#111827"
            accentColor="#1A73E8"
            delay={6}
            stagger={7}
          />
        </div>

        <div
          className="mono"
          style={{
            fontSize: 16,
            fontWeight: 600,
            color: '#174EA6',
            background: 'rgba(26, 115, 232, 0.08)',
            border: '1px solid rgba(26, 115, 232, 0.22)',
            padding: '10px 20px',
            borderRadius: 999,
            marginBottom: 8,
            opacity: interpolate(frame, [18, 34], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
          }}
        >
          2,827 unseen questions · vigill.dev
        </div>
      </div>

      {/* Frameless Light Mode triptych gliding horizontally */}
      <div
        style={{
          position: 'absolute',
          left: 88,
          right: 88,
          top: 320,
          bottom: 84,
          transform: `translate3d(${truckX}px, 0, 0)`,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 28 + drift,
            zIndex: 2,
          }}
        >
          <MotionCard
            src="screenshots/web-workspace-light.png"
            alt="Vigill light mode workspace"
            variant="light"
            width={690}
            height={432}
            borderRadius={18}
            delay={8}
            enterX={-30}
            enterY={24}
            tiltY={3.5}
            sheenProgress={interpolate(frame, [10, 110], [0, 1])}
          />
        </div>

        <div
          style={{
            position: 'absolute',
            left: 480,
            top: 118 - drift * 0.8,
            zIndex: 4,
          }}
        >
          <MotionCard
            src="screenshots/web-benchmarks-light.png"
            alt="Vigill public benchmarks"
            variant="light"
            width={760}
            height={475}
            borderRadius={20}
            delay={18}
            enterY={44}
            imgScale={interpolate(frame, [18, 120], [1.0, 1.03], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })}
            sheenProgress={interpolate(frame, [20, 120], [0, 1])}
            style={{
              border: '1px solid rgba(26, 115, 232, 0.22)',
              boxShadow: '0 44px 100px rgba(15, 23, 42, 0.16), 0 12px 32px rgba(15, 23, 42, 0.08)',
            }}
          />
        </div>

        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 22 + drift * 0.6,
            zIndex: 3,
          }}
        >
          <MotionCard
            src="screenshots/web-dream-light.png"
            alt="Vigill Dream console"
            variant="light"
            width={630}
            height={394}
            borderRadius={18}
            delay={26}
            enterX={30}
            enterY={24}
            tiltY={-3.5}
            sheenProgress={interpolate(frame, [26, 120], [0, 1])}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * 16:9 Frameless Editorial Motion Graphics Showcase (Linear / Apple / Raycast taste).
 * Zero metallic bezels — smooth spring physics, masked kinetic typography, live GLSL shader sweep,
 * and clean real web/CLI screenshots.
 */
export const VigillLaunchMotion: React.FC = () => {
  const frame = useCurrentFrame();

  const theme = interpolate(frame, [104, 138], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
  const shaderMode = interpolate(frame, [88, 120, 152], [0, 0.45, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const isLight = theme > 0.5;
  const brandColor = isLight ? '#111827' : '#FFFFFF';

  return (
    <AbsoluteFill style={{ backgroundColor: isLight ? '#F7F7F8' : '#0E1117' }}>
      <VigillShaderPlane theme={theme} mode={shaderMode} calm={isLight ? 0.34 : 0.46} />

      <AbsoluteFill
        style={{
          background: isLight
            ? 'radial-gradient(ellipse at 50% 45%, rgba(247,247,248,0.28) 0%, rgba(247,247,248,0.58) 100%)'
            : 'radial-gradient(ellipse at 40% 45%, rgba(10,13,20,0.42) 0%, rgba(10,13,20,0.74) 100%)',
        }}
      />

      {/* Persistent minimal Watchpoint bug */}
      <div
        style={{
          position: 'absolute',
          top: 42,
          left: 88,
          display: 'flex',
          alignItems: 'center',
          gap: 11,
          zIndex: 10,
        }}
      >
        <WatchpointMark size={28} color={brandColor} />
        <span style={{ fontSize: 21, fontWeight: 600, letterSpacing: '-0.02em', color: brandColor }}>
          Vigill
        </span>
      </div>

      <Sequence from={0} durationInFrames={130}>
        <DarkAct />
      </Sequence>

      <Sequence from={108} durationInFrames={132}>
        <LightAct />
      </Sequence>
    </AbsoluteFill>
  );
};
