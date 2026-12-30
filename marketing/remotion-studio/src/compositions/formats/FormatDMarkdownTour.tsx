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
  VIGILL_TOKENS,
  cutTheCurveLeft,
  inverseZoomEnter,
  kowalskiRevealStyle,
  nudgeSlide,
} from '../../components/motion';
import {
  CampaignCompositionProps,
  StoryboardScene,
  computeSceneWindows,
  interpolateSceneThemeAndMode,
  useSafeInset,
} from './types';

/**
 * Format D — Plain Markdown / Obsidian Vault Tour.
 * Signature visual grammar: customer-facing readable Markdown notes (zero internal
 * paths or YAML syntax), Tri-Plane GPU ASCII shader, nudge-curve card fan, and
 * real Dream / Workspace product views.
 */
const MarkdownTourScene: React.FC<{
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

  const nudgeX = nudgeSlide(frame, 8, Math.min(34, Math.max(18, dur - 12)), 24, 0);

  const notes = scene.noteCards ?? [
    {
      category: 'Decision',
      title: 'Transactional webhook outbox',
      body: 'Persist pending delivery before dispatching async callbacks.',
      tag: 'Pinned rule',
    },
    {
      category: 'Dead End',
      title: 'Avoid polling every 2 seconds',
      body: 'Timed out under load — use event stream instead.',
      tag: 'Evidence attached',
    },
    {
      category: 'Preference',
      title: 'Open directly in Obsidian or VS Code',
      body: 'Plain Markdown notes on your laptop — edit any line anytime.',
      tag: 'Yours forever',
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
              scene.screenshot && !safe.isVertical ? '1fr 1.1fr' : '1fr',
            gap: 28,
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              transform: Math.abs(nudgeX) > 0.05 ? `translateX(${nudgeX.toFixed(1)}px)` : undefined,
            }}
          >
            {notes.map((n, nIdx) => (
              <div
                key={n.title}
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
                    delay: 4 + nIdx * 6,
                    enterFrames: 12,
                    offsetY: 14,
                  }),
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span
                    className="mono"
                    style={{ fontSize: 15, fontWeight: 700, color: p.primary, textTransform: 'uppercase' }}
                  >
                    {n.category}
                  </span>
                  {n.tag && (
                    <span
                      className="mono"
                      style={{
                        padding: '4px 12px',
                        borderRadius: 999,
                        backgroundColor: p.primaryContainer,
                        color: p.onPrimaryContainer,
                        fontSize: 14,
                        fontWeight: 600,
                      }}
                    >
                      {n.tag}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 23, fontWeight: 600, color: p.fg }}>{n.title}</div>
                <div style={{ fontSize: 19, lineHeight: 1.4, color: p.muted }}>{n.body}</div>
              </div>
            ))}
          </div>

          {scene.screenshot && (
            <MotionCard
              src={scene.screenshot}
              alt={scene.screenshotAlt || scene.label}
              variant={scene.theme}
              width={safe.isVertical ? 900 : 860}
              height={safe.isVertical ? 480 : 540}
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

export const FormatDMarkdownTour: React.FC<CampaignCompositionProps> = ({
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
      <VigillShaderPlane theme={theme} mode={Math.max(0.65, mode)} calm={calm} sceneId="landing-continuous" />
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
          <MarkdownTourScene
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
