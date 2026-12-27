import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { VigillShaderPlane } from '../../components/VigillShaderPlane';
import {
  CLAMP,
  TOKENS,
  expoOut,
  power3In,
  power4In,
  power4Out,
  slideYStyle,
} from '../original/tokens';
import { SIX_TOOLS, ToolLogo, WatchpointIcon } from '../original/ToolLogos';

export const REEL02_FPS = 30;
export const REEL02_WIDTH = 1080;
export const REEL02_HEIGHT = 1920;
export const REEL02_DURATION = 806; // 26.867s @ 30fps — locked to vigill-reel-02-audio.wav

const D = TOKENS.dark;
const L = TOKENS.light;

/**
 * 9:16 Safe-Zone Container:
 * Keeps all text & UI cards clear of top status bar (top >= 196px),
 * right-side Reels action rail (right >= 112px), and bottom caption overlay (bottom >= 356px).
 */
const SAFE_PAD: React.CSSProperties = {
  paddingTop: 196,
  paddingBottom: 356,
  paddingLeft: 68,
  paddingRight: 112,
};

/**
 * Strict Zero-Overlap Seam Helpers (HyperFrames Motion Doctrine Seam Gate):
 * - Outgoing scenes accelerate right up to `durationInFrames` without fading to 0 early (no blank gap).
 * - Incoming scenes ignite mid-flight at frame 0 (`Sequence B.from === Sequence A.from + Sequence A.dur`),
 *   so two scenes NEVER double-expose on the same frame.
 */
function seamCutLeft(
  localFrame: number,
  durationInFrames: number,
  opts: { enter?: boolean; exit?: boolean }
): React.CSSProperties {
  if (opts.enter && localFrame < 10) {
    const x = interpolate(localFrame, [0, 10], [156, 0], { ...CLAMP, easing: power4Out });
    const opacity = interpolate(localFrame, [0, 6], [0.42, 1], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity: opacity < 0.999 ? opacity : undefined,
    };
  }
  const exitStart = durationInFrames - 8;
  if (opts.exit && localFrame >= exitStart) {
    const x = interpolate(localFrame, [exitStart, durationInFrames], [0, -156], {
      ...CLAMP,
      easing: power4In,
    });
    const opacity = interpolate(localFrame, [exitStart, durationInFrames], [1, 0.28], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity,
    };
  }
  return {};
}

function seamZoomForwardExit(localFrame: number, durationInFrames: number): React.CSSProperties {
  const s = durationInFrames - 8;
  if (localFrame < s) return {};
  const scale = interpolate(localFrame, [s, durationInFrames], [1, 1.15], {
    ...CLAMP,
    easing: power3In,
  });
  const opacity = interpolate(localFrame, [s, durationInFrames], [1, 0.26], CLAMP);
  return {
    transform: `scale(${scale.toFixed(4)})`,
    opacity,
  };
}

function seamZoomForwardEnter(localFrame: number): React.CSSProperties {
  if (localFrame >= 12) return {};
  const scale = interpolate(localFrame, [0, 12], [0.85, 1], { ...CLAMP, easing: expoOut });
  const opacity = interpolate(localFrame, [0, 6], [0.4, 1], { ...CLAMP, easing: expoOut });
  return {
    transform: Math.abs(scale - 1) > 0.0005 ? `scale(${scale.toFixed(4)})` : undefined,
    opacity: opacity < 0.999 ? opacity : undefined,
  };
}

function seamInverseZoomExit(localFrame: number, durationInFrames: number): React.CSSProperties {
  const s = durationInFrames - 8;
  if (localFrame < s) return {};
  const scale = interpolate(localFrame, [s, durationInFrames], [1, 0.86], {
    ...CLAMP,
    easing: power3In,
  });
  const opacity = interpolate(localFrame, [s, durationInFrames], [1, 0.26], CLAMP);
  return {
    transform: `scale(${scale.toFixed(4)})`,
    opacity,
  };
}

function seamInverseZoomEnter(localFrame: number): React.CSSProperties {
  if (localFrame >= 14) return {};
  const scale = interpolate(localFrame, [0, 14], [1.18, 1], { ...CLAMP, easing: expoOut });
  const opacity = interpolate(localFrame, [0, 7], [0.42, 1], { ...CLAMP, easing: expoOut });
  return {
    transform: Math.abs(scale - 1) > 0.0005 ? `scale(${scale.toFixed(4)})` : undefined,
    opacity: opacity < 0.999 ? opacity : undefined,
  };
}

const IconCheck: React.FC = () => (
  <svg
    width={20}
    height={20}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const IconDoc: React.FC = () => (
  <svg
    width={21}
    height={21}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" x2="8" y1="13" y2="13" />
    <line x1="16" x2="8" y1="17" y2="17" />
  </svg>
);

const IconBolt: React.FC = () => (
  <svg
    width={22}
    height={22}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
  </svg>
);

const IconEye: React.FC = () => (
  <svg
    width={22}
    height={22}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconArrowRight: React.FC = () => (
  <svg
    width={22}
    height={22}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </svg>
);

/* ========================================================================== */
/* SCENE 1 (0..138 · 0.00–4.60s · Obsidian Ink) — Question 1: New Session     */
/* VO: "Have you ever felt stuck pouring a ton of context into every new AI session?" */
/* ========================================================================== */
const Scene1NewSessionQuestion: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seam = seamCutLeft(frame, dur, { exit: true });

  // "pouring" starts at 1369ms (f41); "context" at 2190ms (f66); "every new AI session" at 3047ms (f91)
  const line2 = spring({
    frame: Math.max(0, frame - 32),
    fps,
    config: { damping: 20, stiffness: 155 },
  });
  const card = spring({
    frame: Math.max(0, frame - 48),
    fps,
    config: { damping: 20, stiffness: 145 },
  });

  const pastedItems = [
    { label: 'Project architecture & stack rules', at: 58 },
    { label: 'Auth & billing edge cases', at: 74 },
    { label: 'Fixes we already tried & ruled out…', at: 90 },
  ];

  return (
    <AbsoluteFill style={{ ...SAFE_PAD, justifyContent: 'center', ...seam }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
        {/* Brand Anchor */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <WatchpointIcon size={34} color={D.fg} />
          <span
            style={{
              fontSize: 28,
              fontWeight: 600,
              letterSpacing: '-0.03em',
              color: D.fg,
            }}
          >
            Vigill
          </span>
        </div>

        {/* Question 1 Headline (Frame 0 Cold Open) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            style={{
              fontSize: 66,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: D.fg,
            }}
          >
            Ever feel stuck pouring context
          </div>
          <div
            style={{
              fontSize: 66,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: D.primary,
              display: frame < 32 ? 'none' : 'block',
              transform: slideYStyle(interpolate(line2, [0, 1], [38, 0])),
            }}
          >
            into every new session?
          </div>
        </div>

        {/* 100% Opaque Solid Card (#11131a) — Zero dot-matrix bleed */}
        {frame >= 48 && (
          <div
            style={{
              padding: '32px 34px',
              borderRadius: 28,
              backgroundColor: D.card,
              border: `1.5px solid ${D.border}`,
              boxShadow: D.shadow,
              display: 'flex',
              flexDirection: 'column',
              gap: 18,
              transform: slideYStyle(interpolate(card, [0, 1], [34, 0])),
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ToolLogo tool="claude-code" size={28} theme="dark" />
                <span style={{ fontSize: 25, fontWeight: 600, color: D.fg }}>New AI Session</span>
              </div>
              <span
                className="mono"
                style={{
                  padding: '6px 15px',
                  borderRadius: 999,
                  backgroundColor: D.warnSoft,
                  color: D.warn,
                  fontSize: 17,
                  fontWeight: 600,
                }}
              >
                Blank memory
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {pastedItems.map((item) => {
                if (frame < item.at) return null;
                const p = spring({
                  frame: frame - item.at,
                  fps,
                  config: { damping: 21, stiffness: 155 },
                });
                return (
                  <div
                    key={item.label}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '15px 18px',
                      borderRadius: 16,
                      backgroundColor: D.surface,
                      border: `1px solid ${D.border}`,
                      color: D.fg,
                      fontSize: 21,
                      fontWeight: 500,
                      transform: slideYStyle(interpolate(p, [0, 1], [18, 0])),
                    }}
                  >
                    <span style={{ color: D.warn, display: 'flex' }}>
                      <IconDoc />
                    </span>
                    <span>Pasting: {item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 2 (138..265 · 4.60–8.83s · Obsidian Ink) — Question 2: Large Handoffs */
/* VO: "Or writing massive handoffs just to move work from one agent to another?" */
/* ========================================================================== */
const Scene2LargeHandoffs: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSeam = seamCutLeft(frame, dur, { enter: true });
  const exitZoom = seamZoomForwardExit(frame, dur);
  const seamStyle = frame < 12 ? enterSeam : exitZoom;

  const card = spring({
    frame: Math.max(0, frame - 14),
    fps,
    config: { damping: 20, stiffness: 150 },
  });

  const wordCount = Math.round(
    interpolate(frame, [18, 76], [320, 2480], { ...CLAMP, easing: expoOut })
  );

  const handoffRows = [
    { text: 'Summarizing everything you did over the last 2 hours', at: 28 },
    { text: 'Copy-pasting diffs, decisions, and constraints by hand', at: 46 },
    { text: 'Next agent still starts cold and repeats old mistakes', at: 64 },
  ];

  return (
    <AbsoluteFill style={{ ...SAFE_PAD, justifyContent: 'center', ...seamStyle }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 38 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            style={{
              fontSize: 66,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: D.fg,
            }}
          >
            Or writing huge handoffs
          </div>
          <div
            style={{
              fontSize: 66,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: D.primary,
            }}
          >
            just to switch agents?
          </div>
        </div>

        {/* Solid Opaque Handoff Slab */}
        {frame >= 14 && (
          <div
            style={{
              padding: '32px 34px',
              borderRadius: 28,
              backgroundColor: D.card,
              border: `1.5px solid rgba(251, 191, 36, 0.38)`,
              boxShadow: D.shadow,
              display: 'flex',
              flexDirection: 'column',
              gap: 20,
              transform: slideYStyle(interpolate(card, [0, 1], [30, 0])),
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ToolLogo tool="claude-code" size={28} theme="dark" />
                <span style={{ color: D.muted, display: 'flex' }}>
                  <IconArrowRight />
                </span>
                <ToolLogo tool="cursor" size={26} theme="dark" />
                <span style={{ fontSize: 24, fontWeight: 600, color: D.fg }}>Manual Handoff</span>
              </div>
              <span
                className="mono"
                style={{
                  padding: '6px 15px',
                  borderRadius: 999,
                  backgroundColor: D.destructiveSoft,
                  color: D.destructive,
                  fontSize: 18,
                  fontWeight: 600,
                }}
              >
                {wordCount.toLocaleString()} words
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {handoffRows.map((row) => {
                if (frame < row.at) return null;
                const p = spring({
                  frame: frame - row.at,
                  fps,
                  config: { damping: 21, stiffness: 155 },
                });
                return (
                  <div
                    key={row.text}
                    style={{
                      padding: '15px 18px',
                      borderRadius: 16,
                      backgroundColor: D.surface,
                      border: `1px solid ${D.border}`,
                      color: D.muted,
                      fontSize: 21,
                      fontWeight: 500,
                      lineHeight: 1.35,
                      transform: slideYStyle(interpolate(p, [0, 1], [16, 0])),
                    }}
                  >
                    {row.text}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 3 (265..378 · 8.83–12.60s · Mineral Paper) — Introducing Vigill       */
/* VO: "Introducing Vigill — a brain for your agents that grows with you."     */
/* ========================================================================== */
const Scene3IntroducingVigill: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterZoom = seamZoomForwardEnter(frame);
  const exitSeam = seamCutLeft(frame, dur, { exit: true });
  const seamStyle = frame < 14 ? enterZoom : exitSeam;

  const milestones = [
    { tag: 'Day 1', title: 'Remembers your stack & architecture', at: 20 },
    { tag: 'Week 2', title: 'Skips fixes you already ruled out', at: 40 },
    { tag: 'Month 2', title: 'Knows your conventions automatically', at: 60 },
  ];

  return (
    <AbsoluteFill style={{ ...SAFE_PAD, justifyContent: 'center', ...seamStyle }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 34 }}>
        <div
          style={{
            display: 'inline-flex',
            alignSelf: 'flex-start',
            alignItems: 'center',
            gap: 12,
            padding: '10px 22px',
            borderRadius: 999,
            backgroundColor: L.primaryContainer,
            color: L.onPrimaryContainer,
          }}
        >
          <WatchpointIcon size={26} color={L.primary} />
          <span style={{ fontSize: 23, fontWeight: 600, letterSpacing: '-0.02em' }}>
            Introducing Vigill
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div
            style={{
              fontSize: 68,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: L.fg,
            }}
          >
            A brain for your agents
          </div>
          <div
            style={{
              fontSize: 68,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: L.primary,
            }}
          >
            that grows with you.
          </div>
        </div>

        {/* Compounding Growth Milestones (100% Solid #ffffff Cards) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {milestones.map((m) => {
            if (frame < m.at) return null;
            const p = spring({
              frame: frame - m.at,
              fps,
              config: { damping: 20, stiffness: 150 },
            });
            return (
              <div
                key={m.tag}
                style={{
                  padding: '24px 28px',
                  borderRadius: 24,
                  backgroundColor: L.card,
                  border: `1.5px solid ${L.border}`,
                  boxShadow: L.shadow,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 20,
                  transform: slideYStyle(interpolate(p, [0, 1], [22, 0])),
                }}
              >
                <span
                  className="mono"
                  style={{
                    minWidth: 118,
                    padding: '9px 14px',
                    borderRadius: 12,
                    backgroundColor: L.primaryContainer,
                    color: L.onPrimaryContainer,
                    fontSize: 20,
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                >
                  {m.tag}
                </span>
                <span
                  style={{
                    fontSize: 25,
                    fontWeight: 600,
                    letterSpacing: '-0.02em',
                    color: L.fg,
                  }}
                >
                  {m.title}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 4 (378..548 · 12.60–18.27s · Mineral Paper) — Learns & Milliseconds   */
/* VO: "It quietly watches and learns from your work, helping agents pick up context in milliseconds." */
/* ========================================================================== */
const Scene4LearnsAndRecalls: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const seamStyle = seamCutLeft(frame, dur, { enter: true, exit: true });

  // "watches and learns" (local f15..69); pause (f69..85); "helping agents pick up context in milliseconds" (f85..161)
  const cardLearn = spring({
    frame: Math.max(0, frame - 14),
    fps,
    config: { damping: 20, stiffness: 145 },
  });
  const cardFast = spring({
    frame: Math.max(0, frame - 82),
    fps,
    config: { damping: 20, stiffness: 145 },
  });

  const latencyMs = Math.round(
    interpolate(frame, [88, 128], [4, 38], { ...CLAMP, easing: expoOut })
  );

  return (
    <AbsoluteFill style={{ ...SAFE_PAD, justifyContent: 'center', ...seamStyle }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 34 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div
            style={{
              fontSize: 64,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: L.fg,
            }}
          >
            Watches and learns.
          </div>
          <div
            style={{
              fontSize: 64,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: L.primary,
            }}
          >
            Picked up in milliseconds.
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* Step 1: Watches & Learns */}
          {frame >= 14 && (
            <div
              style={{
                padding: '30px 32px',
                borderRadius: 26,
                backgroundColor: L.card,
                border: `1.5px solid ${L.border}`,
                boxShadow: L.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                transform: slideYStyle(interpolate(cardLearn, [0, 1], [24, 0])),
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    backgroundColor: L.surfaceLow,
                    color: L.primary,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <IconEye />
                </div>
                <span style={{ fontSize: 28, fontWeight: 600, color: L.fg }}>
                  Learns quietly from your work
                </span>
              </div>
              <div style={{ fontSize: 23, lineHeight: 1.4, color: L.muted }}>
                Captures decisions and working fixes in the background — zero manual notes or handoff docs.
              </div>
            </div>
          )}

          {/* Step 2: Millisecond Pickup (enters after natural VO pause at local f82) */}
          {frame >= 82 && (
            <div
              style={{
                padding: '30px 32px',
                borderRadius: 26,
                backgroundColor: L.card,
                border: `2px solid ${L.primary}`,
                boxShadow: L.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
                transform: slideYStyle(interpolate(cardFast, [0, 1], [26, 0])),
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      backgroundColor: L.primaryContainer,
                      color: L.primary,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <IconBolt />
                  </div>
                  <span style={{ fontSize: 28, fontWeight: 600, color: L.fg }}>
                    Instant context pickup
                  </span>
                </div>

                <span
                  className="mono"
                  style={{
                    padding: '8px 18px',
                    borderRadius: 999,
                    backgroundColor: L.primaryContainer,
                    color: L.onPrimaryContainer,
                    fontSize: 24,
                    fontWeight: 700,
                  }}
                >
                  ~{latencyMs} ms
                </span>
              </div>

              <div style={{ fontSize: 23, lineHeight: 1.4, color: L.muted }}>
                Every new session starts with full context right away — no pasting required.
              </div>
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 5 (548..664 · 18.27–22.13s · Mineral Paper) — Any Agent Connected     */
/* VO: "Work in any agent — the brain associates itself with all of them."     */
/* ========================================================================== */
const Scene5AnyAgentConnected: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSeam = seamCutLeft(frame, dur, { enter: true });
  const exitInv = seamInverseZoomExit(frame, dur);
  const seamStyle = frame < 12 ? enterSeam : exitInv;

  return (
    <AbsoluteFill style={{ ...SAFE_PAD, justifyContent: 'center', ...seamStyle }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 30 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div
            style={{
              fontSize: 62,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: L.fg,
            }}
          >
            Work in any agent.
          </div>
          <div
            style={{
              fontSize: 62,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: '-0.038em',
              color: L.primary,
            }}
          >
            Connected to all of them.
          </div>
        </div>

        {/* Central Shared Brain Hub Pill */}
        <div
          style={{
            padding: '20px 26px',
            borderRadius: 22,
            backgroundColor: L.primaryContainer,
            color: L.onPrimaryContainer,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <WatchpointIcon size={30} color={L.primary} />
            <span style={{ fontSize: 25, fontWeight: 600, letterSpacing: '-0.02em' }}>
              One Vigill Brain
            </span>
          </div>
          <span
            className="mono"
            style={{
              fontSize: 19,
              fontWeight: 600,
              color: L.primary,
            }}
          >
            6 / 6 associated
          </span>
        </div>

        {/* 2x3 Solid #ffffff Agent Grid lighting up in sequence */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 18,
          }}
        >
          {SIX_TOOLS.map((tool, idx) => {
            const appearAt = 8 + idx * 4;
            if (frame < appearAt) return null;
            const p = spring({
              frame: frame - appearAt,
              fps,
              config: { damping: 20, stiffness: 150 },
            });
            // Lights up blue as "associates itself with all of them" speaks (local f40..72)
            const linked = frame >= 36 + idx * 5;
            return (
              <div
                key={tool.id}
                style={{
                  padding: '22px 24px',
                  borderRadius: 24,
                  backgroundColor: L.card,
                  border: linked ? `2px solid ${L.primary}` : `1.5px solid ${L.border}`,
                  boxShadow: L.shadow,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  transform: slideYStyle(interpolate(p, [0, 1], [22, 0])),
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 14,
                      backgroundColor: L.surfaceLow,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <ToolLogo tool={tool.id} size={27} theme="light" />
                  </div>
                  <span
                    style={{
                      fontSize: 24,
                      fontWeight: 600,
                      letterSpacing: '-0.02em',
                      color: L.fg,
                    }}
                  >
                    {tool.label}
                  </span>
                </div>

                {linked && (
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      backgroundColor: L.primaryContainer,
                      color: L.primary,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <IconCheck />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 6 (664..806 · 22.13–26.87s · Obsidian Ink) — Clean Closing CTA        */
/* VO: "Start using Vigill today on vigill dot dev."                           */
/* ========================================================================== */
const Scene6CleanCta: React.FC = () => {
  const frame = useCurrentFrame();

  // Inverse zoom-through sign discipline: arrives fully composed, zero extra bottom clutter
  const enterInv = seamInverseZoomEnter(frame);

  return (
    <AbsoluteFill style={{ ...SAFE_PAD, justifyContent: 'center', ...enterInv }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 38 }}>
        {/* Brand Lockup */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <WatchpointIcon size={50} color={D.fg} />
          <span
            style={{
              fontSize: 42,
              fontWeight: 600,
              letterSpacing: '-0.03em',
              color: D.fg,
            }}
          >
            Vigill
          </span>
        </div>

        {/* Spacious Two-Line Headline — vigill.dev on its own accent line */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              fontSize: 66,
              fontWeight: 600,
              lineHeight: 1.06,
              letterSpacing: '-0.038em',
              color: D.fg,
            }}
          >
            Start using Vigill today
          </div>
          <div
            style={{
              fontSize: 78,
              fontWeight: 700,
              lineHeight: 1.04,
              letterSpacing: '-0.035em',
              color: D.primary,
            }}
          >
            vigill.dev
          </div>
        </div>

        {/* Single Solid Install Slab */}
        <div
          style={{
            padding: '30px 32px',
            borderRadius: 26,
            backgroundColor: D.card,
            border: `1.5px solid ${D.border}`,
            boxShadow: D.shadow,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <span style={{ fontSize: 20, fontWeight: 600, color: D.muted }}>
            One-line setup · macOS, Linux &amp; Windows
          </span>
          <div
            className="mono"
            style={{
              fontSize: 23,
              fontWeight: 500,
              color: D.fg,
              lineHeight: 1.45,
            }}
          >
            <span style={{ color: D.primary }}>$ </span>
            curl -fsSL https://vigill.dev/install.sh | sh
          </div>
        </div>

        {/* Quiet Editorial Trust Subline */}
        <div style={{ fontSize: 24, color: D.muted, lineHeight: 1.4 }}>
          Free on 2 devices · Unlimited memories · End-to-end encrypted
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* MASTER 9:16 COMPOSITION — STRICT ZERO-OVERLAP SEQUENCING                   */
/* ========================================================================== */
export const VigillReel02Film: React.FC = () => {
  const frame = useCurrentFrame();

  // Exact hard-cut theme alignment with Scenes 3..5 (frames 265..663) — zero muddy grey overlap!
  const isLight = frame >= 265 && frame < 664;
  const theme = isLight ? 1 : 0;
  const stageBg = isLight ? L.bg : D.bg;
  const veilCenter = isLight ? 'rgba(250, 250, 249, 0.54)' : 'rgba(9, 10, 15, 0.44)';
  const veilEdge = isLight ? 'rgba(250, 250, 249, 0.86)' : 'rgba(9, 10, 15, 0.85)';

  const calm =
    frame < 265
      ? 0.54
      : frame < 378
      ? 0.46
      : frame < 548
      ? 0.58
      : frame < 664
      ? 0.48
      : 0.38;

  const asciiMix = interpolate(frame, [378, 460, 548], [0, 0.32, 0], CLAMP);

  return (
    <AbsoluteFill style={{ backgroundColor: stageBg }}>
      <Audio src={staticFile('audio/vigill-reel-02-audio.wav')} />

      <VigillShaderPlane theme={theme} mode={asciiMix} calm={calm} />

      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse at 50% 44%, ${veilCenter} 0%, ${veilEdge} 100%)`,
        }}
      />

      {/* Scene 1: 0..137 (dur 138 · 0.00–4.60s · Obsidian Ink) */}
      <Sequence from={0} durationInFrames={138} name="1. Question 1 — New Session Context">
        <Scene1NewSessionQuestion dur={138} />
      </Sequence>

      {/* Scene 2: 138..264 (dur 127 · 4.60–8.83s · Obsidian Ink) */}
      <Sequence from={138} durationInFrames={127} name="2. Question 2 — Huge Handoffs">
        <Scene2LargeHandoffs dur={127} />
      </Sequence>

      {/* Scene 3: 265..377 (dur 113 · 8.83–12.60s · Mineral Paper) */}
      <Sequence from={265} durationInFrames={113} name="3. Solution — Introducing Vigill">
        <Scene3IntroducingVigill dur={113} />
      </Sequence>

      {/* Scene 4: 378..547 (dur 170 · 12.60–18.27s · Mineral Paper) */}
      <Sequence from={378} durationInFrames={170} name="4. Watches, Learns & Milliseconds">
        <Scene4LearnsAndRecalls dur={170} />
      </Sequence>

      {/* Scene 5: 548..663 (dur 116 · 18.27–22.13s · Mineral Paper) */}
      <Sequence from={548} durationInFrames={116} name="5. Any Agent — Connected Brain">
        <Scene5AnyAgentConnected dur={116} />
      </Sequence>

      {/* Scene 6: 664..805 (dur 142 · 22.13–26.87s · Obsidian Ink) */}
      <Sequence from={664} durationInFrames={142} name="6. Clean Closing CTA — vigill.dev">
        <Scene6CleanCta />
      </Sequence>
    </AbsoluteFill>
  );
};
