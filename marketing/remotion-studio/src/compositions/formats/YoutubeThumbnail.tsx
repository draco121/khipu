import React from 'react';
import { AbsoluteFill } from 'remotion';
import { VigillShaderPlane } from '../../components/VigillShaderPlane';
import { MotionCard } from '../../components/MotionCard';
import { KineticText } from '../../components/KineticText';
import { ContrastVeil, VigillBrandBug } from '../../components/VigillChrome';
import { VIGILL_TOKENS } from '../../components/motion';
import type { CampaignCompositionProps } from './types';

function deriveThumbContent(props: CampaignCompositionProps) {
  const sb = props.storyboard;
  const firstMetric = sb.scenes?.find((s) => s.metric)?.metric;
  const screenshot =
    sb.productViews?.[0] ||
    sb.scenes?.find((s) => s.screenshot)?.screenshot ||
    'screenshots/web-benchmarks-light.png';

  // Keep thumbnail copy concise (4-6 words total) for instant mobile readability
  if (sb.id === 'day01-yt-benchmarks-abstention') {
    return {
      eyebrow: '2,827 UNSEEN QUESTIONS',
      lines: [
        { text: '82.7% Recall.', accent: false },
        { text: 'Zero Guessing.', accent: true },
      ],
      primaryBadge: '100% Abstention · 30/30',
      secondaryBadge: '+15 pts Dreaming',
      screenshot,
      isDark: true,
    };
  }

  const headlineText = sb.scenes?.[0]?.headline?.slice(0, 2) || ['One Memory.', 'Six AI Tools.'];
  return {
    eyebrow: sb.scenes?.[0]?.eyebrow || 'VIGILL BENCHMARKS',
    lines: headlineText.map((text, idx) => ({
      text,
      accent: idx === headlineText.length - 1,
    })),
    primaryBadge: firstMetric ? `${firstMetric.value} ${firstMetric.label}` : '39 ms local search',
    secondaryBadge: '0 LLM calls · E2EE',
    screenshot,
    isDark: sb.primaryTheme !== 'light',
  };
}

/**
 * High-contrast 1280x720 YouTube Thumbnail (`VigillYoutubeThumb-16x9`).
 * Engineered for mobile legibility: bold 4-6 word display headline, high-contrast
 * tabular metric pills, live Vigill dot-matrix shader, Watchpoint mark, and
 * 2D-canvas product view kept clear of YouTube's bottom-right duration badge.
 */
export const YoutubeThumbnail: React.FC<CampaignCompositionProps> = (props) => {
  const content = deriveThumbContent(props);
  const p = content.isDark ? VIGILL_TOKENS.dark : VIGILL_TOKENS.light;
  const themeVal = content.isDark ? 0 : 1;

  return (
    <AbsoluteFill style={{ backgroundColor: p.bg }}>
      <VigillShaderPlane
        theme={themeVal}
        mode={0}
        calm={content.isDark ? 0.34 : 0.28}
        sceneId="dot-matrix"
      />
      <ContrastVeil theme={themeVal} />

      {/* Left readability scrim so display headline pops at 168px mobile width */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: content.isDark
            ? 'linear-gradient(90deg, rgba(9,10,15,0.92) 0%, rgba(9,10,15,0.78) 52%, rgba(9,10,15,0.18) 100%)'
            : 'linear-gradient(90deg, rgba(250,250,249,0.94) 0%, rgba(250,250,249,0.82) 52%, rgba(250,250,249,0.18) 100%)',
          pointerEvents: 'none',
        }}
      />

      <AbsoluteFill
        style={{
          padding: '54px 64px',
          display: 'grid',
          gridTemplateColumns: '1.08fr 0.92fr',
          gap: 36,
          alignItems: 'center',
        }}
      >
        {/* Left: Bold 4-6 word hook + high-contrast metric pills */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            height: '100%',
            paddingTop: 4,
            paddingBottom: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <VigillBrandBug theme={content.isDark ? 'dark' : 'light'} size={34} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              className="mono"
              style={{
                display: 'inline-flex',
                alignSelf: 'flex-start',
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: p.primaryContainer,
                color: p.onPrimaryContainer,
                fontSize: 18,
                fontWeight: 700,
                letterSpacing: '0.06em',
              }}
            >
              {content.eyebrow}
            </div>

            <KineticText
              lines={content.lines}
              fontSize={86}
              lineHeight={0.98}
              fontWeight={700}
              letterSpacing="-0.042em"
              color={p.fg}
              accentColor={p.primary}
              instant
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'nowrap', gap: 12 }}>
            <div
              className="mono"
              style={{
                padding: '11px 16px',
                borderRadius: 14,
                backgroundColor: p.okSoft,
                border: `1.5px solid ${p.ok}`,
                color: p.ok,
                fontSize: 20,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {content.primaryBadge}
            </div>
            <div
              className="mono"
              style={{
                padding: '11px 16px',
                borderRadius: 14,
                backgroundColor: p.card,
                border: `1.5px solid ${p.border}`,
                color: p.primary,
                fontSize: 20,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {content.secondaryBadge}
            </div>
          </div>
        </div>

        {/* Right: Clean uncropped product view shifted slightly upward away from YT duration chip */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            justifyContent: 'center',
            paddingBottom: 24,
          }}
        >
          <MotionCard
            src={content.screenshot}
            alt="Vigill public benchmark scorecard"
            variant={content.screenshot.includes('light') ? 'light' : 'dark'}
            width={544}
            height={360}
            borderRadius={20}
            skipEnter
            imgScale={1.0}
          />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
