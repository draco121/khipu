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
import { ContrastVeil, OptionalAudioTrack, TOOL_LABELS, ToolLogo, VigillBrandBug, WatchpointMark } from '../../components/VigillChrome';
import {
  CLAMP,
  KOWALSKI_EASE_IN_OUT,
  KOWALSKI_EASE_OUT,
  VIGILL_TOKENS,
  cutTheCurveLeft,
  inverseZoomEnter,
  inverseZoomExit,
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
 * Format A — Split-Screen Race (`WITHOUT VIGILL` vs `WITH VIGILL`).
 * Signature visual grammar: high-tension split comparison with live tabular-nums
 * stopwatch contrast, real product views, and tool-to-tool relay flow.
 */
const RaceSceneView: React.FC<{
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

  let seam: React.CSSProperties = {};
  if (index === 0) {
    seam = cutTheCurveLeft(frame, dur, { exit: totalScenes > 1 });
  } else if (isLast) {
    seam = inverseZoomEnter(frame);
  } else if (index === totalScenes - 2) {
    const enter = cutTheCurveLeft(frame, dur, { enter: true });
    const exit = inverseZoomExit(frame, dur);
    seam = frame < 14 ? enter : exit;
  } else {
    seam = cutTheCurveLeft(frame, dur, { enter: true, exit: true });
  }

  const lines = scene.headline.map((text, idx) => ({
    text,
    accent: idx === (scene.accentLineIndex ?? scene.headline.length - 1),
  }));

  // Live race clock contrast when raceLeft/raceRight are present
  const raceT = kowalskiProgress(frame, 6, Math.min(48, Math.max(18, dur - 14)), KOWALSKI_EASE_OUT);
  const wastedSec = Math.round(interpolate(raceT, [0, 1], [12, 860], CLAMP));
  const wastedMin = Math.floor(wastedSec / 60);
  const wastedRem = wastedSec % 60;
  const wastedLabel = `${String(wastedMin).padStart(2, '0')}:${String(wastedRem).padStart(2, '0')}`;
  const shippedMs = Math.round(interpolate(raceT, [0, 1], [4, 39], CLAMP));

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: safe.isVertical ? 28 : 34 }}>
        {/* Header block */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {scene.eyebrow && (
            <div
              className="mono"
              style={{
                fontSize: safe.isVertical ? 18 : 16,
                fontWeight: 600,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                color: p.primary,
                ...kowalskiRevealStyle(frame, { delay: 0, enterFrames: 10, offsetY: 8 }),
              }}
            >
              {scene.eyebrow}
            </div>
          )}
          <KineticText
            lines={lines}
            fontSize={safe.isVertical ? 60 : isLast ? 70 : 62}
            lineHeight={1.04}
            color={p.fg}
            accentColor={p.primary}
            instant={index === 0 || isLast}
            delay={index === 0 || isLast ? 0 : 2}
            stagger={3}
          />
          {scene.subcopy && (
            <div
              style={{
                fontSize: safe.isVertical ? 23 : 24,
                lineHeight: 1.4,
                color: p.muted,
                maxWidth: safe.isVertical ? '100%' : 1120,
                ...kowalskiRevealStyle(frame, { delay: 6, enterFrames: 12, offsetY: 10 }),
              }}
            >
              {scene.subcopy}
            </div>
          )}
        </div>

        {/* Split-Screen Race Board */}
        {scene.raceLeft && scene.raceRight && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: safe.isVertical ? '1fr' : '1fr 1fr',
              gap: safe.isVertical ? 20 : 28,
            }}
          >
            {/* Left / Top: Without Vigill */}
            <div
              style={{
                padding: safe.isVertical ? '24px 26px' : '30px 34px',
                borderRadius: 24,
                backgroundColor: p.card,
                border: `1.5px solid ${isDark ? 'rgba(255,138,138,0.34)' : 'rgba(200,30,30,0.24)'}`,
                boxShadow: p.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span
                  className="mono"
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: p.destructive,
                  }}
                >
                  {scene.raceLeft.title}
                </span>
                <span
                  className="mono"
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    backgroundColor: p.destructiveSoft,
                    color: p.destructive,
                    fontSize: 18,
                    fontWeight: 700,
                  }}
                >
                  {wastedLabel} lost
                </span>
              </div>
              <div style={{ fontSize: 22, fontWeight: 600, color: p.fg }}>
                {scene.raceLeft.status}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {scene.raceLeft.steps.map((st, sIdx) => (
                  <div
                    key={st}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 12,
                      backgroundColor: p.surfaceLow,
                      border: `1px solid ${p.border}`,
                      color: p.muted,
                      fontSize: 18,
                      fontWeight: 500,
                      ...kowalskiRevealStyle(frame, {
                        delay: 8 + sIdx * 6,
                        enterFrames: 10,
                        offsetY: 10,
                      }),
                    }}
                  >
                    {st}
                  </div>
                ))}
              </div>
            </div>

            {/* Right / Bottom: With Vigill */}
            <div
              style={{
                padding: safe.isVertical ? '24px 26px' : '30px 34px',
                borderRadius: 24,
                backgroundColor: p.card,
                border: `2px solid ${p.primary}`,
                boxShadow: p.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span
                  className="mono"
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: p.primary,
                  }}
                >
                  {scene.raceRight.title}
                </span>
                <span
                  className="mono"
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    backgroundColor: p.okSoft,
                    color: p.ok,
                    fontSize: 18,
                    fontWeight: 700,
                  }}
                >
                  {shippedMs} ms recall
                </span>
              </div>
              <div style={{ fontSize: 22, fontWeight: 600, color: p.fg }}>
                {scene.raceRight.status}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {scene.raceRight.steps.map((st, sIdx) => (
                  <div
                    key={st}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 12,
                      backgroundColor: p.primaryContainer,
                      color: p.onPrimaryContainer,
                      fontSize: 18,
                      fontWeight: 600,
                      ...kowalskiRevealStyle(frame, {
                        delay: 10 + sIdx * 6,
                        enterFrames: 10,
                        offsetY: 10,
                      }),
                    }}
                  >
                    {st}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Product View + Proof Metric Split */}
        {!scene.raceLeft && scene.screenshot && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: safe.isVertical ? '1fr' : '1.35fr 0.85fr',
              gap: 32,
              alignItems: 'center',
            }}
          >
            <MotionCard
              src={scene.screenshot}
              alt={scene.screenshotAlt || scene.label}
              variant={scene.theme}
              width={safe.isVertical ? 900 : 1020}
              height={safe.isVertical ? 540 : 620}
              borderRadius={24}
              delay={4}
              enterY={18}
              imgScale={interpolate(frame, [0, dur], [1.0, 1.04], {
                ...CLAMP,
                easing: KOWALSKI_EASE_IN_OUT,
              })}
              sheenProgress={interpolate(frame, [8, Math.max(24, dur - 12)], [0, 1], CLAMP)}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {scene.metric && (
                <div
                  style={{
                    padding: '28px 30px',
                    borderRadius: 24,
                    backgroundColor: p.card,
                    border: `1.5px solid ${p.border}`,
                    boxShadow: p.shadow,
                    ...kowalskiRevealStyle(frame, { delay: 8, enterFrames: 12, offsetY: 14 }),
                  }}
                >
                  <div
                    className="mono"
                    style={{
                      fontSize: 56,
                      fontWeight: 700,
                      letterSpacing: '-0.03em',
                      color: p.primary,
                      lineHeight: 1.05,
                    }}
                  >
                    {scene.metric.value}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 600, color: p.fg, marginTop: 8 }}>
                    {scene.metric.label}
                  </div>
                  {scene.metric.delta && (
                    <div
                      className="mono"
                      style={{ fontSize: 16, color: p.ok, fontWeight: 600, marginTop: 6 }}
                    >
                      {scene.metric.delta}
                    </div>
                  )}
                </div>
              )}

              {scene.bullets?.map((b, bIdx) => (
                <div
                  key={b}
                  style={{
                    padding: '18px 22px',
                    borderRadius: 16,
                    backgroundColor: p.card,
                    border: `1px solid ${p.border}`,
                    fontSize: 20,
                    fontWeight: 500,
                    color: p.fg,
                    ...kowalskiRevealStyle(frame, {
                      delay: 12 + bIdx * 6,
                      enterFrames: 12,
                      offsetY: 12,
                    }),
                  }}
                >
                  {b}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Arrival CTA Card */}
        {scene.cta && (
          <div
            style={{
              padding: safe.isVertical ? '28px 30px' : '34px 42px',
              borderRadius: 24,
              backgroundColor: p.card,
              border: `1.5px solid ${p.border}`,
              boxShadow: p.shadow,
              display: 'flex',
              flexDirection: safe.isVertical ? 'column' : 'row',
              alignItems: safe.isVertical ? 'flex-start' : 'center',
              justifyContent: 'space-between',
              gap: 20,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <WatchpointMark size={40} color={p.fg} dotColor={p.primary} />
              <div>
                <div style={{ fontSize: 26, fontWeight: 600, color: p.fg }}>
                  {scene.cta.headline}
                </div>
                <div style={{ fontSize: 19, color: p.muted, marginTop: 4 }}>
                  {scene.cta.subline}
                </div>
              </div>
            </div>
            <div
              className="mono"
              style={{
                padding: '14px 24px',
                borderRadius: 12,
                backgroundColor: p.primaryContainer,
                color: p.onPrimaryContainer,
                fontSize: safe.isVertical ? 18 : 20,
                fontWeight: 600,
              }}
            >
              {scene.cta.command}
            </div>
          </div>
        )}

        {/* Connected Tools Strip */}
        {scene.tools && scene.tools.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {scene.tools.map((tid, tIdx) => (
              <div
                key={tid}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 18px',
                  borderRadius: 999,
                  backgroundColor: p.card,
                  border: `1px solid ${p.border}`,
                  fontSize: 18,
                  fontWeight: 600,
                  color: p.fg,
                  ...kowalskiRevealStyle(frame, {
                    delay: 8 + tIdx * 4,
                    enterFrames: 10,
                    offsetY: 10,
                  }),
                }}
              >
                <ToolLogo tool={tid} size={22} theme={scene.theme} />
                <span>{TOOL_LABELS[tid] || tid}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const FormatARace: React.FC<CampaignCompositionProps> = ({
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
        <VigillBrandBug theme={theme > 0.5 ? 'light' : 'dark'} badge={storyboard.copy?.title ? undefined : 'vigill.dev'} />
      </div>

      {windows.map((w) => (
        <Sequence key={w.scene.id} from={w.from} durationInFrames={w.dur} name={w.scene.label}>
          <RaceSceneView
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
