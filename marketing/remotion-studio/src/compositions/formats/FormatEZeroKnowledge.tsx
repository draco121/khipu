import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { VigillShaderPlane } from '../../components/VigillShaderPlane';
import { MotionCard } from '../../components/MotionCard';
import { KineticText } from '../../components/KineticText';
import { CaptionOverlay } from '../../components/CaptionOverlay';
import { ContrastVeil, OptionalAudioTrack, VigillBrandBug } from '../../components/VigillChrome';
import {
  CLAMP,
  KOWALSKI_EASE_OUT,
  VIGILL_TOKENS,
  cutTheCurveLeft,
  inverseZoomEnter,
  kowalskiProgress,
  kowalskiRevealStyle,
} from '../../components/motion';
import {
  CampaignCompositionProps,
  StoryboardScene,
  computeSceneWindows,
  interpolateSceneThemeAndMode,
  useSafeInset,
} from './types';

/**
 * Format E — Zero-Knowledge Security Thriller.
 * Signature visual grammar: local secret scrubbing step -> client-side post-quantum
 * E2EE lock -> opaque cloud relay -> 1-click device revoke, rendered on Obsidian Ink
 * Dot-Matrix with crisp security pipeline cards (zero internal redaction tokens).
 */
const ZeroKnowledgeScene: React.FC<{
  scene: StoryboardScene;
  index: number;
  totalScenes: number;
  dur: number;
}> = ({ scene, index, totalScenes, dur }) => {
  const frame = useCurrentFrame();
  const safe = useSafeInset();
  const isDark = scene.theme === 'dark';
  const p = isDark ? VIGILL_TOKENS.dark : VIGILL_TOKENS.light;
  const isLast = index === totalScenes - 1;

  const seam =
    index === 0
      ? cutTheCurveLeft(frame, dur, { exit: totalScenes > 1 })
      : isLast
      ? inverseZoomEnter(frame)
      : cutTheCurveLeft(frame, dur, { enter: true, exit: true });

  const lockProgress = kowalskiProgress(frame, 8, 22, KOWALSKI_EASE_OUT);

  const stages = [
    {
      step: '01 · On your laptop',
      title: 'Secrets hidden automatically before saving',
      status: 'Protected locally',
      tone: 'ok' as const,
    },
    {
      step: '02 · Client-side E2EE',
      title: 'Locked with ML-KEM-768 + X25519 before sync',
      status: `${Math.round(lockProgress * 100)}% sealed`,
      tone: 'primary' as const,
    },
    {
      step: '03 · Zero-knowledge relay',
      title: 'Cloud only holds unreadable ciphertext',
      status: 'Zero plaintext access',
      tone: 'ok' as const,
    },
  ];

  return (
    <AbsoluteFill
      style={{
        paddingTop: safe.paddingTop,
        paddingBottom: safe.paddingBottom,
        paddingLeft: safe.paddingLeft,
        paddingRight: safe.paddingRight,
        justifyContent: 'center',
        ...seam,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <KineticText
          lines={scene.headline.map((text, idx) => ({
            text,
            accent: idx === (scene.accentLineIndex ?? scene.headline.length - 1),
          }))}
          fontSize={safe.isVertical ? 58 : 62}
          lineHeight={1.05}
          color={p.fg}
          accentColor={p.primary}
          instant={index === 0 || isLast}
          delay={index === 0 || isLast ? 0 : 2}
          stagger={3}
        />

        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              scene.screenshot && !safe.isVertical ? '1fr 1fr' : '1fr',
            gap: 26,
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {stages.map((st, sIdx) => (
              <div
                key={st.step}
                style={{
                  padding: '22px 26px',
                  borderRadius: 20,
                  backgroundColor: p.card,
                  border: `1.5px solid ${p.border}`,
                  boxShadow: p.shadow,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  ...kowalskiRevealStyle(frame, {
                    delay: sIdx * 7,
                    enterFrames: 12,
                    offsetY: 12,
                  }),
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="mono" style={{ fontSize: 15, fontWeight: 700, color: p.primary }}>
                    {st.step}
                  </span>
                  <span
                    className="mono"
                    style={{
                      padding: '4px 12px',
                      borderRadius: 999,
                      backgroundColor: st.tone === 'ok' ? p.okSoft : p.primaryContainer,
                      color: st.tone === 'ok' ? p.ok : p.onPrimaryContainer,
                      fontSize: 14,
                      fontWeight: 600,
                    }}
                  >
                    {st.status}
                  </span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 600, color: p.fg }}>{st.title}</div>
              </div>
            ))}
          </div>

          {scene.screenshot && (
            <MotionCard
              src={scene.screenshot}
              alt={scene.screenshotAlt || scene.label}
              variant={scene.theme}
              width={safe.isVertical ? 900 : 820}
              height={safe.isVertical ? 480 : 520}
              borderRadius={24}
              delay={6}
              enterY={18}
              sheenProgress={interpolate(frame, [6, Math.max(24, dur - 10)], [0, 1], CLAMP)}
            />
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const FormatEZeroKnowledge: React.FC<CampaignCompositionProps> = ({
  storyboard,
  timings,
  audioFile,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const safe = useSafeInset();

  const scenes = storyboard.scenes ?? [];
  const windows = computeSceneWindows(scenes, timings, fps, durationInFrames);
  const { theme, mode, calm, stageBg } = interpolateSceneThemeAndMode(windows, frame);

  return (
    <AbsoluteFill style={{ backgroundColor: stageBg }}>
      <OptionalAudioTrack audioFile={audioFile} />
      <VigillShaderPlane theme={theme} mode={mode} calm={calm} sceneId="dot-matrix" />
      <ContrastVeil theme={theme} />

      <div
        style={{
          position: 'absolute',
          top: safe.isVertical ? 84 : 38,
          left: safe.paddingLeft,
          zIndex: 15,
        }}
      >
        <VigillBrandBug theme={theme > 0.5 ? 'light' : 'dark'} />
      </div>

      {windows.map((w) => (
        <Sequence key={w.scene.id} from={w.from} durationInFrames={w.dur} name={w.scene.label}>
          <ZeroKnowledgeScene
            scene={w.scene}
            index={w.index}
            totalScenes={windows.length}
            dur={w.dur}
          />
        </Sequence>
      ))}

      <CaptionOverlay
        words={timings?.words}
        fps={fps}
        theme={theme > 0.5 ? 'light' : 'dark'}
        bottom={safe.captionBottom}
        horizontalPadding={safe.paddingLeft}
        fontSize={safe.isVertical ? 28 : 26}
      />
    </AbsoluteFill>
  );
};
