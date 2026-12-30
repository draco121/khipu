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
 * Format C — Brutal Data Slam.
 * Signature visual grammar: high-contrast Mineral Paper / Obsidian Ink tabular-nums
 * telemetry bars, animated benchmark comparisons (82.7% LongMemEval, 100% abstention,
 * 76.7% LoCoMo, 0 LLM calls on save, 39 ms recall), and live benchmark product screenshots.
 */
const DataSlamScene: React.FC<{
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

  const bars = [
    { label: 'LongMemEval-S accuracy', pct: 82.7, display: '82.7%', sub: '139 / 168 unseen questions' },
    { label: 'Safe abstention (unanswerable)', pct: 100.0, display: '100%', sub: '30 / 30 caught' },
    { label: 'LoCoMo with Dreaming', pct: 76.7, display: '76.7%', sub: '+15.0 pts vs raw notes' },
    { label: 'LoCoMo trick-safe prompts', pct: 97.8, display: '97.8%', sub: '131 / 134 false premises' },
  ];

  const barT = kowalskiProgress(frame, 6, 22, KOWALSKI_EASE_OUT);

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: safe.isVertical ? 26 : 32 }}>
        {scene.eyebrow && (
          <div
            className="mono"
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: p.primary,
            }}
          >
            {scene.eyebrow}
          </div>
        )}

        <KineticText
          lines={scene.headline.map((text, idx) => ({
            text,
            accent: idx === (scene.accentLineIndex ?? scene.headline.length - 1),
          }))}
          fontSize={safe.isVertical ? 60 : 64}
          lineHeight={1.04}
          color={p.fg}
          accentColor={p.primary}
          instant={index === 0 || isLast}
          delay={index === 0 || isLast ? 0 : 2}
          stagger={3}
        />

        {/* Hero Big Metric + Bar Race (when no screenshot) */}
        {scene.metric && !scene.screenshot && !scene.cta && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: safe.isVertical ? '1fr' : '0.8fr 1.2fr',
              gap: 28,
              alignItems: 'stretch',
            }}
          >
            <div
              style={{
                padding: '32px 34px',
                borderRadius: 24,
                backgroundColor: p.card,
                border: `2px solid ${p.primary}`,
                boxShadow: p.shadow,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: 10,
              }}
            >
              <div
                className="mono"
                style={{
                  fontSize: safe.isVertical ? 82 : 92,
                  fontWeight: 700,
                  letterSpacing: '-0.04em',
                  color: p.primary,
                  lineHeight: 1.0,
                }}
              >
                {scene.metric.value}
              </div>
              <div style={{ fontSize: 25, fontWeight: 600, color: p.fg }}>{scene.metric.label}</div>
              {scene.metric.delta && (
                <div className="mono" style={{ fontSize: 18, fontWeight: 600, color: p.ok }}>
                  {scene.metric.delta}
                </div>
              )}
            </div>

            <div
              style={{
                padding: '28px 30px',
                borderRadius: 24,
                backgroundColor: p.card,
                border: `1.5px solid ${p.border}`,
                boxShadow: p.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 18,
              }}
            >
              {bars.map((b, idx) => {
                const w = interpolate(barT, [0, 1], [6, b.pct], CLAMP);
                return (
                  <div
                    key={b.label}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      ...kowalskiRevealStyle(frame, { delay: idx * 4, enterFrames: 12, offsetY: 10 }),
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <span style={{ fontSize: 19, fontWeight: 600, color: p.fg }}>{b.label}</span>
                      <span className="mono" style={{ fontSize: 20, fontWeight: 700, color: p.primary }}>
                        {b.display}
                      </span>
                    </div>
                    <div
                      style={{
                        height: 12,
                        borderRadius: 999,
                        backgroundColor: p.surface,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${w.toFixed(1)}%`,
                          height: '100%',
                          borderRadius: 999,
                          backgroundColor: idx === 1 ? p.ok : p.primary,
                        }}
                      />
                    </div>
                    <span className="mono" style={{ fontSize: 14, color: p.muted }}>
                      {b.sub}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Product View Benchmark / Dream Proof (+ optional metric & bullets) */}
        {scene.screenshot && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns:
                !safe.isVertical && (scene.metric || (scene.bullets && scene.bullets.length > 0))
                  ? '1.28fr 0.72fr'
                  : '1fr',
              gap: 28,
              alignItems: 'center',
            }}
          >
            <MotionCard
              src={scene.screenshot}
              alt={scene.screenshotAlt || scene.label}
              variant={scene.theme}
              width={
                safe.isVertical
                  ? 900
                  : scene.metric || (scene.bullets && scene.bullets.length > 0)
                  ? 1000
                  : 1080
              }
              height={safe.isVertical ? 500 : 590}
              borderRadius={24}
              delay={4}
              enterY={18}
              imgScale={interpolate(frame, [0, dur], [1.0, 1.04], CLAMP)}
              sheenProgress={interpolate(frame, [8, Math.max(24, dur - 12)], [0, 1], CLAMP)}
            />

            {(scene.metric || (scene.bullets && scene.bullets.length > 0)) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {scene.metric && (
                  <div
                    style={{
                      padding: '26px 28px',
                      borderRadius: 24,
                      backgroundColor: p.card,
                      border: `2px solid ${p.primary}`,
                      boxShadow: p.shadow,
                      ...kowalskiRevealStyle(frame, { delay: 6, enterFrames: 12, offsetY: 12 }),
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
                      <div className="mono" style={{ fontSize: 16, fontWeight: 600, color: p.ok, marginTop: 6 }}>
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
                      border: `1.5px solid ${p.border}`,
                      boxShadow: p.shadow,
                      fontSize: 20,
                      fontWeight: 500,
                      lineHeight: 1.38,
                      color: p.fg,
                      ...kowalskiRevealStyle(frame, {
                        delay: 10 + bIdx * 5,
                        enterFrames: 12,
                        offsetY: 10,
                      }),
                    }}
                  >
                    {b}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Arrival Bullet Grid + CTA */}
        {!scene.screenshot && scene.cta && scene.bullets && scene.bullets.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: safe.isVertical ? '1fr' : 'repeat(3, 1fr)',
              gap: 16,
            }}
          >
            {scene.bullets.map((b, bIdx) => (
              <div
                key={b}
                style={{
                  padding: '22px 24px',
                  borderRadius: 20,
                  backgroundColor: p.card,
                  border: `1.5px solid ${p.border}`,
                  boxShadow: p.shadow,
                  fontSize: 20,
                  fontWeight: 600,
                  lineHeight: 1.38,
                  color: p.fg,
                  ...kowalskiRevealStyle(frame, {
                    delay: bIdx * 4,
                    enterFrames: 10,
                    offsetY: 10,
                  }),
                }}
              >
                {b}
              </div>
            ))}
          </div>
        )}

        {scene.cta && (
          <div
            style={{
              padding: '28px 34px',
              borderRadius: 24,
              backgroundColor: p.card,
              border: `1.5px solid ${p.border}`,
              boxShadow: p.shadow,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 20,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <WatchpointMark size={36} color={p.fg} dotColor={p.primary} />
              <div>
                <div style={{ fontSize: 25, fontWeight: 600, color: p.fg }}>
                  {scene.cta.headline}
                </div>
                <div style={{ fontSize: 18, color: p.muted }}>{scene.cta.subline}</div>
              </div>
            </div>
            <div
              className="mono"
              style={{
                padding: '12px 22px',
                borderRadius: 12,
                backgroundColor: p.primaryContainer,
                color: p.onPrimaryContainer,
                fontSize: 19,
                fontWeight: 600,
              }}
            >
              {scene.cta.command}
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const FormatCDataSlam: React.FC<CampaignCompositionProps> = ({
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
          <DataSlamScene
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
