import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  interpolateColors,
  useCurrentFrame,
} from 'remotion';
import { VigillShaderPlane } from '../components/VigillShaderPlane';
import { MotionCard } from '../components/MotionCard';
import { KineticText } from '../components/KineticText';
import { VigillBrandBug } from '../components/VigillChrome';
import {
  CLAMP,
  KOWALSKI_EASE_IN_OUT,
  KOWALSKI_EASE_OUT,
  VIGILL_TOKENS,
  kowalskiExitStyle,
  kowalskiProgress,
  kowalskiRevealStyle,
} from '../components/motion';

const D = VIGILL_TOKENS.dark;
const L = VIGILL_TOKENS.light;

const DarkAct: React.FC = () => {
  const frame = useCurrentFrame();

  const exitStyle = kowalskiExitStyle(frame, 128, { enterFrames: 16, offsetX: -120, offsetY: 0 });
  const landingZoom = interpolate(frame, [0, 120], [1.0, 1.04], {
    ...CLAMP,
    easing: KOWALSKI_EASE_OUT,
  });
  const pillStyle = kowalskiRevealStyle(frame, { delay: 2, enterFrames: 12, offsetY: 12 });
  const subStyle = kowalskiRevealStyle(frame, { delay: 14, enterFrames: 14, offsetY: 14 });
  const beamY = interpolate(frame, [26, 92], [18, 66], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN_OUT,
  });

  return (
    <AbsoluteFill style={{ ...exitStyle, pointerEvents: 'none' }}>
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
            color: D.primary,
            background: D.primaryContainer,
            border: `1px solid ${D.border}`,
            padding: '8px 18px',
            borderRadius: 999,
            marginBottom: 28,
            ...pillStyle,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: D.primary,
            }}
          />
          39 ms recall · 0 LLM calls on save · 100% abstention
        </div>

        <KineticText
          lines={[
            { text: 'One private memory' },
            { text: 'for all 6 AI' },
            { text: 'coding tools.', accent: true },
          ]}
          fontSize={70}
          lineHeight={1.06}
          color={D.fg}
          accentColor={D.primary}
          delay={4}
          stagger={4}
        />

        <div
          style={{
            fontSize: 22,
            lineHeight: 1.5,
            color: D.muted,
            marginTop: 26,
            maxWidth: 560,
            ...subStyle,
          }}
        >
          Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode — all reading the same
          plain-Markdown notes you own.
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          right: 76,
          top: 142,
          width: 920,
          height: 575,
          zIndex: 2,
        }}
      >
        <MotionCard
          src="screenshots/web-landing-dark.png"
          alt="Vigill dark mode landing view"
          variant="dark"
          width={920}
          height={575}
          borderRadius={24}
          delay={4}
          enterX={36}
          enterY={14}
          imgScale={landingZoom}
          sheenProgress={interpolate(frame, [8, 95], [0, 1], CLAMP)}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          right: 120,
          bottom: 92,
          zIndex: 4,
        }}
      >
        <MotionCard
          src="screenshots/web-workspace-dark.png"
          alt="Vigill workspace memory overview"
          variant="dark"
          width={680}
          height={425}
          borderRadius={20}
          delay={16}
          enterY={28}
          enterX={16}
          sheenProgress={interpolate(frame, [26, 110], [0, 1], CLAMP)}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${beamY}%`,
              height: 68,
              background:
                'linear-gradient(180deg, rgba(66,133,244,0), rgba(66,133,244,0.16), rgba(66,133,244,0))',
              borderTop: '1px solid rgba(96,165,250,0.32)',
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

  const truckX = interpolate(frame, [0, 132], [24, -24], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN_OUT,
  });
  const headerFade = kowalskiProgress(frame, 8, 12, KOWALSKI_EASE_OUT);

  return (
    <AbsoluteFill>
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
              color: L.primary,
              marginBottom: 12,
              opacity: headerFade,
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
            color={L.fg}
            accentColor={L.primary}
            delay={6}
            stagger={4}
          />
        </div>

        <div
          className="mono"
          style={{
            fontSize: 16,
            fontWeight: 600,
            color: L.onPrimaryContainer,
            background: L.primaryContainer,
            border: `1px solid ${L.border}`,
            padding: '10px 20px',
            borderRadius: 999,
            marginBottom: 8,
            opacity: headerFade,
          }}
        >
          2,827 unseen questions · vigill.dev
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 88,
          right: 88,
          top: 320,
          bottom: 84,
          transform: `translate(${truckX.toFixed(1)}px, 0px)`,
        }}
      >
        <div style={{ position: 'absolute', left: 0, top: 28, zIndex: 2 }}>
          <MotionCard
            src="screenshots/web-workspace-light.png"
            alt="Vigill light mode workspace"
            variant="light"
            width={690}
            height={432}
            borderRadius={20}
            delay={8}
            enterX={-24}
            enterY={20}
            sheenProgress={interpolate(frame, [10, 110], [0, 1], CLAMP)}
          />
        </div>

        <div style={{ position: 'absolute', left: 480, top: 118, zIndex: 4 }}>
          <MotionCard
            src="screenshots/web-benchmarks-light.png"
            alt="Vigill public benchmarks"
            variant="light"
            width={760}
            height={475}
            borderRadius={24}
            delay={18}
            enterY={28}
            imgScale={interpolate(frame, [18, 120], [1.0, 1.03], CLAMP)}
            sheenProgress={interpolate(frame, [20, 120], [0, 1], CLAMP)}
          />
        </div>

        <div style={{ position: 'absolute', right: 0, top: 22, zIndex: 3 }}>
          <MotionCard
            src="screenshots/web-dream-light.png"
            alt="Vigill Dream console"
            variant="light"
            width={630}
            height={394}
            borderRadius={20}
            delay={26}
            enterX={24}
            enterY={20}
            sheenProgress={interpolate(frame, [26, 120], [0, 1], CLAMP)}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const VigillLaunchMotion: React.FC = () => {
  const frame = useCurrentFrame();

  const theme = interpolate(frame, [104, 138], [0, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN_OUT,
  });
  const shaderMode = interpolate(frame, [88, 120, 152], [0, 0.45, 0], CLAMP);
  const stageBg = interpolateColors(theme, [0, 1], [D.bg, L.bg]);

  return (
    <AbsoluteFill style={{ backgroundColor: stageBg }}>
      <VigillShaderPlane theme={theme} mode={shaderMode} calm={theme > 0.5 ? 0.34 : 0.46} />

      <AbsoluteFill
        style={{
          background:
            theme > 0.5
              ? 'radial-gradient(ellipse at 50% 45%, rgba(250,250,249,0.28) 0%, rgba(250,250,249,0.62) 100%)'
              : 'radial-gradient(ellipse at 40% 45%, rgba(9,10,15,0.44) 0%, rgba(9,10,15,0.78) 100%)',
        }}
      />

      <div style={{ position: 'absolute', top: 42, left: 88, zIndex: 10 }}>
        <VigillBrandBug theme={theme > 0.5 ? 'light' : 'dark'} />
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
