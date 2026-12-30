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
import { ContrastVeil, OptionalAudioTrack, SIX_TOOLS, ToolLogo, VigillBrandBug, WatchpointMark } from '../../components/VigillChrome';
import {
  CLAMP,
  KOWALSKI_EASE_OUT,
  VIGILL_TOKENS,
  cutTheCurveLeft,
  inverseZoomEnter,
  inverseZoomExit,
  kowalskiRevealStyle,
  zoomThroughEnter,
  zoomThroughExit,
} from '../../components/motion';
import {
  CampaignCompositionProps,
  StoryboardScene,
  computeSceneWindows,
  interpolateSceneThemeAndMode,
  useSafeInset,
} from './types';

/**
 * Format B — 2 AM POV Terminal Drama.
 * Signature visual grammar: cold-open hook on Frame 0, Obsidian Ink multi-tool
 * amnesia pain, Z-forward zoom-through into Mineral Paper calm clarity with real
 * Vigill product cards, and inverse-zoom arrival CTA with word-synced captions.
 */
const DramaSceneView: React.FC<{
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

  // Cohesive camera grammar:
  // Scene 0 exits leftward (or zoom-forward if theme flips on Scene 1)
  // Theme flip boundary uses Z zoom-through; final arrival uses inverse zoom; others use cut-the-curve left.
  let seam: React.CSSProperties = {};
  if (index === 0) {
    seam = cutTheCurveLeft(frame, dur, { exit: totalScenes > 1 });
  } else if (isLast) {
    seam = inverseZoomEnter(frame);
  } else if (index === 1 && !isDark) {
    const enter = zoomThroughEnter(frame);
    const exit = cutTheCurveLeft(frame, dur, { exit: true });
    seam = frame < 14 ? enter : exit;
  } else if (index === totalScenes - 2) {
    const enter = cutTheCurveLeft(frame, dur, { enter: true });
    const exit = inverseZoomExit(frame, dur);
    seam = frame < 14 ? enter : exit;
  } else {
    const enter = cutTheCurveLeft(frame, dur, { enter: true });
    const exit =
      index === 0 ? zoomThroughExit(frame, dur) : cutTheCurveLeft(frame, dur, { exit: true });
    seam = frame < 14 ? enter : exit;
  }

  const lines = scene.headline.map((text, idx) => ({
    text,
    accent: idx === (scene.accentLineIndex ?? scene.headline.length - 1),
  }));

  const cardWidth = safe.isVertical ? 900 : 880;
  const cardHeight = safe.isVertical ? 560 : 550;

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: safe.isVertical ? 28 : 32 }}>
        {scene.badge && (
          <div
            className="mono"
            style={{
              display: 'inline-flex',
              alignSelf: 'flex-start',
              alignItems: 'center',
              gap: 10,
              padding: '8px 18px',
              borderRadius: 999,
              backgroundColor: p.primaryContainer,
              color: p.onPrimaryContainer,
              fontSize: 18,
              fontWeight: 600,
              ...(index === 0
                ? {}
                : kowalskiRevealStyle(frame, { delay: 0, enterFrames: 10, offsetY: 8 })),
            }}
          >
            <WatchpointMark size={20} color={p.onPrimaryContainer} dotColor={p.primary} />
            {scene.badge}
          </div>
        )}

        <KineticText
          lines={lines}
          fontSize={safe.isVertical ? 64 : 66}
          lineHeight={1.05}
          color={p.fg}
          accentColor={p.primary}
          instant={index === 0 || isLast}
          delay={index === 0 || isLast ? 0 : 2}
          stagger={3}
        />

        {scene.subcopy && (
          <div
            style={{
              fontSize: safe.isVertical ? 24 : 24,
              lineHeight: 1.42,
              color: p.muted,
              ...(index === 0
                ? {}
                : kowalskiRevealStyle(frame, { delay: 6, enterFrames: 12, offsetY: 10 })),
            }}
          >
            {scene.subcopy}
          </div>
        )}

        {/* Stacked Amnesia / Outcome Cards when bullets exist without screenshot */}
        {!scene.screenshot && scene.bullets && scene.bullets.length > 0 && (
          <div
            style={{
              padding: safe.isVertical ? '28px 30px' : '32px 38px',
              borderRadius: 24,
              backgroundColor: p.card,
              border: `1.5px solid ${p.border}`,
              boxShadow: p.shadow,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {scene.bullets.map((item, bIdx) => {
              const isAlert = isDark && index === 0 && bIdx > 0;
              return (
                <div
                  key={item}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 14,
                    padding: '16px 20px',
                    borderRadius: 16,
                    backgroundColor: isAlert ? p.destructiveSoft : p.surfaceLow,
                    border: `1px solid ${p.border}`,
                    color: isAlert ? p.destructive : p.fg,
                    fontSize: safe.isVertical ? 22 : 21,
                    fontWeight: 500,
                    ...kowalskiRevealStyle(frame, {
                      delay: index === 0 ? bIdx * 4 : 4 + bIdx * 6,
                      enterFrames: 10,
                      offsetY: 10,
                    }),
                  }}
                >
                  <span>{item}</span>
                  {scene.tools && scene.tools[bIdx] && (
                    <ToolLogo tool={scene.tools[bIdx]} size={24} theme={scene.theme} />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Real Product View Card */}
        {scene.screenshot && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <MotionCard
              src={scene.screenshot}
              alt={scene.screenshotAlt || scene.label}
              variant={scene.theme}
              width={cardWidth}
              height={cardHeight}
              borderRadius={24}
              skipEnter={index === 0 || isLast}
              delay={4}
              enterY={20}
              imgScale={interpolate(frame, [0, dur], [1.0, 1.045], {
                ...CLAMP,
                easing: KOWALSKI_EASE_OUT,
              })}
              sheenProgress={interpolate(frame, [6, Math.max(24, dur - 10)], [0, 1], CLAMP)}
            />
            {scene.metric && (
              <div
                style={{
                  display: 'inline-flex',
                  alignSelf: 'flex-start',
                  alignItems: 'center',
                  gap: 14,
                  padding: '12px 22px',
                  borderRadius: 16,
                  backgroundColor: p.card,
                  border: `1.5px solid ${p.border}`,
                  boxShadow: p.shadow,
                  ...kowalskiRevealStyle(frame, { delay: 10, enterFrames: 12, offsetY: 10 }),
                }}
              >
                <span className="mono" style={{ fontSize: 28, fontWeight: 700, color: p.primary }}>
                  {scene.metric.value}
                </span>
                <span style={{ fontSize: 20, fontWeight: 600, color: p.fg }}>
                  {scene.metric.label}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 6-Tool Grid + CTA on Arrival */}
        {scene.cta && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              {SIX_TOOLS.map((tool, tIdx) => (
                <div
                  key={tool.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '14px 16px',
                    borderRadius: 16,
                    backgroundColor: p.card,
                    border: `1px solid ${p.border}`,
                    fontSize: 18,
                    fontWeight: 600,
                    color: p.fg,
                    ...kowalskiRevealStyle(frame, {
                      delay: tIdx * 3,
                      enterFrames: 10,
                      offsetY: 10,
                    }),
                  }}
                >
                  <ToolLogo tool={tool.id} size={22} theme={scene.theme} />
                  <span>{tool.label}</span>
                </div>
              ))}
            </div>
            <div
              style={{
                padding: '26px 30px',
                borderRadius: 24,
                backgroundColor: p.card,
                border: `2px solid ${p.primary}`,
                boxShadow: p.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ fontSize: 24, fontWeight: 600, color: p.fg }}>
                {scene.cta.headline}
              </div>
              <div
                className="mono"
                style={{
                  padding: '14px 18px',
                  borderRadius: 12,
                  backgroundColor: p.primaryContainer,
                  color: p.onPrimaryContainer,
                  fontSize: safe.isVertical ? 19 : 21,
                  fontWeight: 600,
                }}
              >
                {scene.cta.command}
              </div>
              <div style={{ fontSize: 19, color: p.muted }}>{scene.cta.subline}</div>
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const FormatBTerminalDrama: React.FC<CampaignCompositionProps> = ({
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
          <DramaSceneView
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
