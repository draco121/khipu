import React from 'react';
import { AbsoluteFill, useVideoConfig } from 'remotion';
import { VigillShaderPlane } from '../../components/VigillShaderPlane';
import { MotionCard } from '../../components/MotionCard';
import { KineticText } from '../../components/KineticText';
import { ContrastVeil, TOOL_LABELS, ToolLogo, VigillBrandBug } from '../../components/VigillChrome';
import { VIGILL_TOKENS } from '../../components/motion';
import type { CampaignCompositionProps } from './types';

/**
 * Parameterized 4:5 (1080x1350) or 1:1 Architectural Proof Carousel Still.
 * Rendered deterministically per `slideIndex` via `npx remotion still` with
 * live VigillShaderPlane, Mineral Paper / Obsidian Ink tokens, real tool icons,
 * and 2D-canvas product screenshots.
 */
export const CarouselStill: React.FC<CampaignCompositionProps> = ({
  storyboard,
  slideIndex = 0,
}) => {
  const { width, height } = useVideoConfig();
  const slides = storyboard.slides ?? [];
  const slide = slides[Math.max(0, Math.min(slides.length - 1, slideIndex))];

  if (!slide) {
    return (
      <AbsoluteFill style={{ backgroundColor: VIGILL_TOKENS.dark.bg }} />
    );
  }

  const isDark = slide.theme === 'dark';
  const p = isDark ? VIGILL_TOKENS.dark : VIGILL_TOKENS.light;
  const themeVal = isDark ? 0 : 1;
  const shaderMode =
    typeof slide.shaderMode === 'number'
      ? slide.shaderMode
      : slide.shader === 'ascii'
      ? 1
      : slide.shader === 'dot-matrix'
      ? 0
      : 0.45;

  const padX = 76;
  const padY = 76;

  return (
    <AbsoluteFill style={{ backgroundColor: p.bg }}>
      <VigillShaderPlane
        theme={themeVal}
        mode={shaderMode}
        calm={0.44}
        sceneId={slide.shader === 'dot-matrix' ? 'dot-matrix' : 'landing-continuous'}
      />
      <ContrastVeil theme={themeVal} />

      <AbsoluteFill
        style={{
          padding: `${padY}px ${padX}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        {/* Header bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <VigillBrandBug theme={slide.theme} size={30} />
          <span
            className="mono"
            style={{
              padding: '7px 16px',
              borderRadius: 999,
              backgroundColor: p.primaryContainer,
              color: p.onPrimaryContainer,
              fontSize: 16,
              fontWeight: 700,
            }}
          >
            {String(slide.index + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}
          </span>
        </div>

        {/* Main architectural proof stage */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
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
            {slide.eyebrow}
          </div>

          <KineticText
            lines={slide.headline.map((text, idx) => ({
              text,
              accent: idx === (slide.accentLineIndex ?? slide.headline.length - 1),
            }))}
            fontSize={58}
            lineHeight={1.06}
            color={p.fg}
            accentColor={p.primary}
            instant
          />

          <div style={{ fontSize: 24, lineHeight: 1.44, color: p.muted }}>{slide.body}</div>

          {slide.metrics && slide.metrics.length > 0 && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${Math.min(3, slide.metrics.length)}, 1fr)`,
                gap: 16,
              }}
            >
              {slide.metrics.map((m) => (
                <div
                  key={m.label}
                  style={{
                    padding: '22px 22px',
                    borderRadius: 20,
                    backgroundColor: p.card,
                    border: `1.5px solid ${p.border}`,
                    boxShadow: p.shadow,
                  }}
                >
                  <div
                    className="mono"
                    style={{
                      fontSize: 38,
                      fontWeight: 700,
                      color: p.primary,
                      letterSpacing: '-0.03em',
                    }}
                  >
                    {m.value}
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 600, color: p.fg, marginTop: 6 }}>
                    {m.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {slide.bullets && slide.bullets.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {slide.bullets.map((b) => (
                <div
                  key={b}
                  style={{
                    padding: '18px 22px',
                    borderRadius: 16,
                    backgroundColor: p.card,
                    border: `1.5px solid ${p.border}`,
                    boxShadow: p.shadow,
                    fontSize: 21,
                    fontWeight: 500,
                    color: p.fg,
                  }}
                >
                  {b}
                </div>
              ))}
            </div>
          )}

          {slide.screenshot && (
            <MotionCard
              src={slide.screenshot}
              alt={slide.screenshotAlt || slide.eyebrow}
              variant={slide.theme}
              width={width - padX * 2}
              height={Math.round(height * 0.34)}
              borderRadius={24}
              skipEnter
            />
          )}

          {slide.tools && slide.tools.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {slide.tools.map((tid) => (
                <div
                  key={tid}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 9,
                    padding: '10px 16px',
                    borderRadius: 999,
                    backgroundColor: p.card,
                    border: `1px solid ${p.border}`,
                    fontSize: 17,
                    fontWeight: 600,
                    color: p.fg,
                  }}
                >
                  <ToolLogo tool={tid} size={20} theme={slide.theme} />
                  <span>{TOOL_LABELS[tid] || tid}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 20,
            borderTop: `1px solid ${p.border}`,
          }}
        >
          <span className="mono" style={{ fontSize: 18, fontWeight: 600, color: p.fg }}>
            {slide.footerCta || 'vigill.dev'}
          </span>
          <span className="mono" style={{ fontSize: 16, color: p.muted }}>
            Local-first · Post-quantum E2EE
          </span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
