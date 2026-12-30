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
import { ContrastVeil, OptionalAudioTrack, VigillBrandBug, WatchpointMark } from '../../components/VigillChrome';
import {
  CLAMP,
  VIGILL_TOKENS,
  cutTheCurveLeft,
  inverseZoomEnter,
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
 * Format F — 12–18s Loopable Hot Take.
 * Signature visual grammar: high-contrast single-thesis kinetic cascade whose
 * closing arrival frame visually and verbally echoes Frame 0 for seamless looping.
 */
const LoopSceneView: React.FC<{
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28, alignItems: 'flex-start' }}>
        {scene.badge && (
          <div
            className="mono"
            style={{
              padding: '8px 18px',
              borderRadius: 999,
              backgroundColor: p.primaryContainer,
              color: p.onPrimaryContainer,
              fontSize: 17,
              fontWeight: 700,
            }}
          >
            {scene.badge}
          </div>
        )}

        <KineticText
          lines={scene.headline.map((text, idx) => ({
            text,
            accent: idx === (scene.accentLineIndex ?? scene.headline.length - 1),
          }))}
          fontSize={safe.isVertical ? 70 : 76}
          lineHeight={1.03}
          color={p.fg}
          accentColor={p.primary}
          instant={index === 0 || isLast}
          delay={index === 0 || isLast ? 0 : 2}
          stagger={3}
        />

        {scene.screenshot && (
          <MotionCard
            src={scene.screenshot}
            alt={scene.screenshotAlt || scene.label}
            variant={scene.theme}
            width={safe.isVertical ? 900 : 980}
            height={safe.isVertical ? 520 : 540}
            borderRadius={24}
            skipEnter={index === 0}
            delay={4}
            enterY={16}
            sheenProgress={interpolate(frame, [4, Math.max(18, dur - 8)], [0, 1], CLAMP)}
          />
        )}

        {scene.cta && (
          <div
            style={{
              padding: '22px 28px',
              borderRadius: 20,
              backgroundColor: p.card,
              border: `2px solid ${p.primary}`,
              boxShadow: p.shadow,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 16,
              ...kowalskiRevealStyle(frame, { delay: 4, enterFrames: 10, offsetY: 10 }),
            }}
          >
            <WatchpointMark size={30} color={p.fg} dotColor={p.primary} />
            <span className="mono" style={{ fontSize: 22, fontWeight: 700, color: p.primary }}>
              {scene.cta.command}
            </span>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const FormatFLoopTake: React.FC<CampaignCompositionProps> = ({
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
      <VigillShaderPlane theme={theme} mode={mode} calm={calm} sceneId="landing-continuous" />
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
          <LoopSceneView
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
