import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  interpolateColors,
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
  inverseZoomEnterStyle,
  inverseZoomExitStyle,
  power4In,
  power4Out,
  slideYStyle,
  zoomThroughEnterStyle,
  zoomThroughExitStyle,
} from '../original/tokens';
import { SIX_TOOLS, ToolLogo, WatchpointIcon } from '../original/ToolLogos';

export const REEL02_FPS = 30;
export const REEL02_WIDTH = 1080;
export const REEL02_HEIGHT = 1920;
export const REEL02_DURATION = 834; // 27.80s @ 30fps — locked to vigill-reel-02-audio.wav

const D = TOKENS.dark;
const L = TOKENS.light;

/**
 * 9:16 Safe-Zone Container:
 * Keeps all text & UI cards clear of top status bar (top >= 196px),
 * right-side Reels action rail (right >= 120px), and bottom caption overlay (bottom >= 360px).
 */
const SAFE_PAD: React.CSSProperties = {
  paddingTop: 196,
  paddingBottom: 356,
  paddingLeft: 68,
  paddingRight: 112,
};

function cutTheCurve9x16(
  localFrame: number,
  durationInFrames: number,
  opts: { enterLeft?: boolean; exitLeft?: boolean }
): React.CSSProperties {
  if (opts.enterLeft && localFrame < 10) {
    const x = interpolate(localFrame, [0, 10], [156, 0], { ...CLAMP, easing: power4Out });
    const opacity = interpolate(localFrame, [0, 8], [0.35, 1], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity: opacity < 0.999 ? opacity : undefined,
    };
  }
  const exitStart = durationInFrames - 10;
  if (opts.exitLeft && localFrame >= exitStart) {
    const x = interpolate(localFrame, [exitStart, durationInFrames], [0, -156], {
      ...CLAMP,
      easing: power4In,
    });
    const opacity = interpolate(localFrame, [exitStart, durationInFrames - 3], [1, 0], CLAMP);
    return {
      transform: Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : undefined,
      opacity,
    };
  }
  return {};
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const IconX: React.FC = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
);

const IconCheck: React.FC = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const IconSkip: React.FC = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <polygon points="5 4 15 12 5 20 5 4" />
    <line x1="19" x2="19" y1="5" y2="19" />
  </svg>
);

/* ========================================================================== */
/* SCENE 1 (0..131 · 0.00–4.37s · Obsidian Ink) — Cold Open & Mid-Fix Limit   */
/* ========================================================================== */
const Scene1ColdOpen: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seam = cutTheCurve9x16(frame, dur, { exitLeft: true });

  // Frame 0 Cold Open: Line 1 visible immediately; Line 2 snaps on "Two developers" (f30); Card on "When Claude Code..." (f70)
  const line2 = spring({
    frame: Math.max(0, frame - 26),
    fps,
    config: { damping: 20, stiffness: 150 },
  });
  const limitCard = spring({
    frame: Math.max(0, frame - 68),
    fps,
    config: { damping: 20, stiffness: 135 },
  });

  return (
    <AbsoluteFill
      style={{
        ...SAFE_PAD,
        justifyContent: 'center',
        ...seam,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 44 }}>
        {/* Brand Anchor */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <WatchpointIcon size={36} color={D.fg} />
          <span
            style={{
              fontSize: 30,
              fontWeight: 600,
              letterSpacing: '-0.03em',
              color: D.fg,
            }}
          >
            Vigill
          </span>
        </div>

        {/* Cold-open headline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              fontSize: 82,
              fontWeight: 600,
              lineHeight: 1.03,
              letterSpacing: '-0.04em',
              color: D.fg,
            }}
          >
            Same bug.
          </div>
          <div
            style={{
              fontSize: 82,
              fontWeight: 600,
              lineHeight: 1.03,
              letterSpacing: '-0.04em',
              color: D.primary,
              opacity: frame < 26 ? 0 : line2 < 0.999 ? line2 : undefined,
              transform: frame < 26 ? 'translateY(36px)' : slideYStyle(interpolate(line2, [0, 1], [36, 0])),
            }}
          >
            Two developers.
          </div>
        </div>

        {/* Mid-fix usage limit trigger card */}
        <div
          style={{
            padding: '34px 36px',
            borderRadius: 28,
            backgroundColor: D.surfaceLow,
            border: `1.5px solid rgba(251, 191, 36, 0.36)`,
            boxShadow: D.shadow,
            display: 'flex',
            flexDirection: 'column',
            gap: 22,
            opacity: frame < 68 ? 0 : limitCard < 0.999 ? limitCard : undefined,
            transform:
              frame < 68 ? 'translateY(34px)' : slideYStyle(interpolate(limitCard, [0, 1], [34, 0])),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <ToolLogo tool="claude-code" size={32} theme="dark" />
              <span style={{ fontSize: 28, fontWeight: 600, color: D.fg }}>Claude Code</span>
            </div>
            <span
              className="mono"
              style={{
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: D.warnSoft,
                color: D.warn,
                fontSize: 18,
                fontWeight: 600,
              }}
            >
              Paused mid-fix
            </span>
          </div>

          <div style={{ fontSize: 26, lineHeight: 1.38, color: D.muted }}>
            Usage limit reached right in the middle of fixing a checkout bug.
          </div>

          <div
            style={{
              padding: '16px 20px',
              borderRadius: 16,
              backgroundColor: D.surface,
              color: D.fg,
              fontSize: 22,
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>Switching straight into Cursor…</span>
            <ToolLogo tool="cursor" size={24} theme="dark" />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 2 (131..474 · 4.37–15.80s · Obsidian Ink) — Vertical Split Race      */
/* ========================================================================== */
const Scene2SplitRace: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSeam = cutTheCurve9x16(frame, dur, { enterLeft: true });
  const exitZoom = zoomThroughExitStyle(frame, dur);

  // Top card (Without Vigill): active immediately from local f0..165 ("fourteen minutes... retry a fix that already failed")
  const wastedSeconds = Math.round(
    interpolate(frame, [8, 138], [0, 860], { ...CLAMP, easing: expoOut })
  );
  const retryWarn = spring({
    frame: Math.max(0, frame - 108),
    fps,
    config: { damping: 20, stiffness: 140 },
  });

  // Stillness comma: local f164..176 (0.4s) right before "With Vigill" (global f307 = local f176)
  const vigillCard = spring({
    frame: Math.max(0, frame - 176),
    fps,
    config: { damping: 20, stiffness: 135 },
  });
  const skipBadge = spring({
    frame: Math.max(0, frame - 242), // "skips what failed" (global f376 = local f245)
    fps,
    config: { damping: 21, stiffness: 145 },
  });
  const shippedBadge = spring({
    frame: Math.max(0, frame - 290), // "shipped in eight seconds" (global f422 = local f291)
    fps,
    config: { damping: 19, stiffness: 150 },
  });
  const vigillSeconds = Math.round(interpolate(frame, [184, 294], [0, 8], CLAMP));

  return (
    <AbsoluteFill
      style={{
        ...SAFE_PAD,
        justifyContent: 'center',
        ...enterSeam,
        ...exitZoom,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
        {/* TOP LANE — WITHOUT VIGILL */}
        <div
          style={{
            padding: '30px 34px',
            borderRadius: 28,
            backgroundColor: D.surfaceLow,
            border: `1.5px solid rgba(255, 138, 138, 0.30)`,
            boxShadow: D.shadow,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <ToolLogo tool="cursor" size={26} theme="dark" />
              <span style={{ fontSize: 23, fontWeight: 600, color: D.muted }}>
                Without Vigill
              </span>
            </div>
            <span
              className="mono"
              style={{
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: D.destructiveSoft,
                color: D.destructive,
                fontSize: 24,
                fontWeight: 600,
              }}
            >
              {formatClock(wastedSeconds)} lost
            </span>
          </div>

          <div style={{ fontSize: 24, lineHeight: 1.36, color: D.fg, fontWeight: 500 }}>
            Re-explaining the whole bug from scratch in Cursor…
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '15px 18px',
              borderRadius: 16,
              backgroundColor: D.warnSoft,
              color: D.warn,
              fontSize: 21,
              fontWeight: 500,
              opacity: frame < 108 ? 0 : retryWarn < 0.999 ? retryWarn : undefined,
              transform:
                frame < 108
                  ? 'translateY(16px)'
                  : slideYStyle(interpolate(retryWarn, [0, 1], [16, 0])),
            }}
          >
            <IconX />
            <span>Retries the exact fix that broke 1 hour ago</span>
          </div>
        </div>

        {/* BOTTOM LANE — WITH VIGILL */}
        <div
          style={{
            padding: '32px 34px',
            borderRadius: 28,
            backgroundColor: D.surfaceLow,
            border: `2px solid ${D.primary}`,
            boxShadow: D.shadow,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            opacity: frame < 176 ? 0.18 : vigillCard < 0.999 ? Math.max(0.18, vigillCard) : undefined,
            transform:
              frame < 176
                ? 'translateY(22px)'
                : slideYStyle(interpolate(vigillCard, [0, 1], [22, 0])),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <WatchpointIcon size={28} color={D.primary} />
              <span style={{ fontSize: 25, fontWeight: 600, color: D.fg }}>With Vigill</span>
            </div>
            <span
              className="mono"
              style={{
                padding: '7px 18px',
                borderRadius: 999,
                backgroundColor: frame >= 290 ? D.okSoft : D.primaryContainer,
                color: frame >= 290 ? D.ok : D.onPrimaryContainer,
                fontSize: 24,
                fontWeight: 600,
              }}
            >
              {formatClock(vigillSeconds)} {frame >= 290 ? '· Shipped' : ''}
            </span>
          </div>

          <div style={{ fontSize: 25, lineHeight: 1.36, color: D.fg, fontWeight: 500 }}>
            Cursor already knows what worked in Claude Code.
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '15px 18px',
              borderRadius: 16,
              backgroundColor: D.primaryContainer,
              color: D.onPrimaryContainer,
              fontSize: 21,
              fontWeight: 500,
              opacity: frame < 242 ? 0 : skipBadge < 0.999 ? skipBadge : undefined,
              transform:
                frame < 242
                  ? 'translateY(14px)'
                  : slideYStyle(interpolate(skipBadge, [0, 1], [14, 0])),
            }}
          >
            <IconSkip />
            <span>Skips the failed approach automatically</span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '15px 18px',
              borderRadius: 16,
              backgroundColor: D.okSoft,
              color: D.ok,
              fontSize: 21,
              fontWeight: 600,
              opacity: frame < 290 ? 0 : shippedBadge < 0.999 ? shippedBadge : undefined,
              transform:
                frame < 290
                  ? 'translateY(14px)'
                  : slideYStyle(interpolate(shippedBadge, [0, 1], [14, 0])),
            }}
          >
            <IconCheck />
            <span>Fix verified &amp; shipped in 8 seconds</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 3 (462..588 · 15.40–19.60s · Mineral Paper) — 6 Tools + Plain Notes  */
/* ========================================================================== */
const Scene3AllSixTools: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterZoom = zoomThroughEnterStyle(frame);
  const exitSeam = cutTheCurve9x16(frame, dur, { exitLeft: true });

  // "plain notes on your laptop" starts at global f533 = local f71
  const notesBar = spring({
    frame: Math.max(0, frame - 66),
    fps,
    config: { damping: 20, stiffness: 140 },
  });

  return (
    <AbsoluteFill
      style={{
        ...SAFE_PAD,
        justifyContent: 'center',
        ...enterZoom,
        ...exitSeam,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 34 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <WatchpointIcon size={34} color={L.primary} />
          <span style={{ fontSize: 26, fontWeight: 600, color: L.primary }}>
            One Shared Memory
          </span>
        </div>

        <h2
          style={{
            fontSize: 64,
            fontWeight: 600,
            lineHeight: 1.06,
            letterSpacing: '-0.038em',
            color: L.fg,
          }}
        >
          All six AI tools in sync automatically.
        </h2>

        {/* 2x3 Real Tool Badge Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 18,
          }}
        >
          {SIX_TOOLS.map((tool, idx) => {
            const p = spring({
              frame: Math.max(0, frame - 10 - idx * 5),
              fps,
              config: { damping: 20, stiffness: 145 },
            });
            return (
              <div
                key={tool.id}
                style={{
                  padding: '24px 26px',
                  borderRadius: 24,
                  backgroundColor: L.card,
                  border: `1.5px solid ${L.border}`,
                  boxShadow: L.shadow,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 16,
                  opacity: p < 0.999 ? p : undefined,
                  transform: slideYStyle(interpolate(p, [0, 1], [24, 0])),
                }}
              >
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    backgroundColor: L.surfaceLow,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <ToolLogo tool={tool.id} size={28} theme="light" />
                </div>
                <span
                  style={{
                    fontSize: 25,
                    fontWeight: 600,
                    letterSpacing: '-0.02em',
                    color: L.fg,
                  }}
                >
                  {tool.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Plain Notes Outcome Card */}
        <div
          style={{
            padding: '26px 30px',
            borderRadius: 24,
            backgroundColor: L.primaryContainer,
            color: L.onPrimaryContainer,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            opacity: frame < 66 ? 0 : notesBar < 0.999 ? notesBar : undefined,
            transform:
              frame < 66 ? 'translateY(22px)' : slideYStyle(interpolate(notesBar, [0, 1], [22, 0])),
          }}
        >
          <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>
            Plain, editable notes on your laptop.
          </div>
          <div style={{ fontSize: 21, opacity: 0.88 }}>
            Open in Obsidian or VS Code · Secrets hidden automatically
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 4 (588..690 · 19.60–23.00s · Mineral Paper) — 31 MB & Encrypted Sync */
/* ========================================================================== */
const Scene4LightweightProof: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSeam = cutTheCurve9x16(frame, dur, { enterLeft: true });
  const exitInvZoom = inverseZoomExitStyle(frame, dur);

  const rows = [
    {
      stat: '31 MB',
      title: 'Lightweight on your laptop',
      sub: 'Zero containers · Zero local database servers',
      delay: 4, // "thirty-one megabytes" (global f590 = local f2)
    },
    {
      stat: 'E2EE',
      title: 'Encrypted across devices',
      sub: 'Post-quantum ready client-side encryption',
      delay: 38, // "encrypted across devices" (global f631 = local f43)
    },
    {
      stat: '82.7%',
      title: 'Verified recall accuracy',
      sub: '2,827 public questions · 100% honest abstention',
      delay: 54,
    },
  ];

  return (
    <AbsoluteFill
      style={{
        ...SAFE_PAD,
        justifyContent: 'center',
        ...enterSeam,
        ...exitInvZoom,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <h2
          style={{
            fontSize: 62,
            fontWeight: 600,
            lineHeight: 1.06,
            letterSpacing: '-0.038em',
            color: L.fg,
          }}
        >
          Built to stay quiet, fast, and private.
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {rows.map((r) => {
            const p = spring({
              frame: Math.max(0, frame - r.delay),
              fps,
              config: { damping: 20, stiffness: 145 },
            });
            return (
              <div
                key={r.stat}
                style={{
                  padding: '28px 32px',
                  borderRadius: 26,
                  backgroundColor: L.card,
                  border: `1.5px solid ${L.border}`,
                  boxShadow: L.shadow,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 26,
                  opacity: frame < r.delay ? 0 : p < 0.999 ? p : undefined,
                  transform:
                    frame < r.delay
                      ? 'translateY(24px)'
                      : slideYStyle(interpolate(p, [0, 1], [24, 0])),
                }}
              >
                <div
                  className="mono"
                  style={{
                    minWidth: 164,
                    padding: '14px 18px',
                    borderRadius: 18,
                    backgroundColor: L.primaryContainer,
                    color: L.onPrimaryContainer,
                    fontSize: 36,
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                >
                  {r.stat}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontSize: 27, fontWeight: 600, color: L.fg }}>{r.title}</div>
                  <div style={{ fontSize: 20, color: L.muted }}>{r.sub}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 5 (678..834 · 22.60–27.80s · Obsidian Ink) — Loop Arrival & CTA      */
/* ========================================================================== */
const Scene5ArrivalLoop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Inverse zoom-through rule: arrives composed (no grow-from-small fighting retraction!)
  const enterInv = inverseZoomEnterStyle(frame);

  // "Same bug — solved" lands at global f736 = local f58
  const loopClosing = spring({
    frame: Math.max(0, frame - 58),
    fps,
    config: { damping: 20, stiffness: 145 },
  });

  return (
    <AbsoluteFill
      style={{
        ...SAFE_PAD,
        justifyContent: 'center',
        ...enterInv,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <WatchpointIcon size={48} color={D.fg} />
          <span
            style={{
              fontSize: 40,
              fontWeight: 600,
              letterSpacing: '-0.03em',
              color: D.fg,
            }}
          >
            Vigill
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              fontSize: 74,
              fontWeight: 600,
              lineHeight: 1.04,
              letterSpacing: '-0.04em',
              color: D.fg,
            }}
          >
            Start free at{' '}
            <span style={{ color: D.primary }}>vigill.dev</span>
          </div>
          <div style={{ fontSize: 27, color: D.muted, lineHeight: 1.4 }}>
            Free forever on 2 devices · Unlimited memories
          </div>
        </div>

        {/* Clean Install Command Slab */}
        <div
          style={{
            padding: '28px 30px',
            borderRadius: 24,
            backgroundColor: D.surfaceLow,
            border: `1.5px solid ${D.border}`,
            boxShadow: D.shadow,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={{ fontSize: 18, fontWeight: 600, color: D.muted }}>
            Connect all 6 tools in under a minute
          </span>
          <div
            className="mono"
            style={{
              fontSize: 22,
              fontWeight: 500,
              color: D.fg,
              lineHeight: 1.45,
              wordBreak: 'break-all',
            }}
          >
            <span style={{ color: D.primary }}>$ </span>
            curl -fsSL https://vigill.dev/install.sh | sh &amp;&amp; vigill setup
          </div>
        </div>

        {/* Seamless Replay Loop Payoff ("Same bug — solved.") */}
        <div
          style={{
            display: 'inline-flex',
            alignSelf: 'flex-start',
            alignItems: 'center',
            gap: 14,
            padding: '16px 28px',
            borderRadius: 999,
            backgroundColor: D.primaryContainer,
            color: D.onPrimaryContainer,
            fontSize: 28,
            fontWeight: 600,
            letterSpacing: '-0.02em',
            opacity: frame < 58 ? 0 : loopClosing < 0.999 ? loopClosing : undefined,
            transform:
              frame < 58
                ? 'translateY(22px)'
                : slideYStyle(interpolate(loopClosing, [0, 1], [22, 0])),
          }}
        >
          <span>Same bug — solved.</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* MASTER 9:16 COMPOSITION                                                    */
/* ========================================================================== */
export const VigillReel02Film: React.FC = () => {
  const frame = useCurrentFrame();

  // Smooth 12-frame overlapped Dark <-> Light theme blends (zero 1-frame flash)
  const enterLight = interpolate(frame, [462, 474], [0, 1], CLAMP);
  const exitLight = interpolate(frame, [678, 690], [0, 1], CLAMP);
  const theme = Math.max(0, Math.min(1, enterLight - exitLight));

  const stageBg = interpolateColors(theme, [0, 1], [D.bg, L.bg]);
  const veilCenter = interpolateColors(
    theme,
    [0, 1],
    ['rgba(9, 10, 15, 0.42)', 'rgba(250, 250, 249, 0.50)']
  );
  const veilEdge = interpolateColors(
    theme,
    [0, 1],
    ['rgba(9, 10, 15, 0.84)', 'rgba(250, 250, 249, 0.84)']
  );

  const calm =
    frame < 131
      ? 0.52
      : frame < 468
      ? 0.58
      : frame < 588
      ? 0.44
      : frame < 684
      ? 0.62
      : 0.36;

  const asciiMix = interpolate(frame, [468, 530, 588], [0, 0.32, 0], CLAMP);

  return (
    <AbsoluteFill style={{ backgroundColor: stageBg }}>
      <Audio src={staticFile('audio/vigill-reel-02-audio.wav')} />

      <VigillShaderPlane theme={theme} mode={asciiMix} calm={calm} />

      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse at 50% 44%, ${veilCenter} 0%, ${veilEdge} 100%)`,
        }}
      />

      {/* Scene 1: 0..130 (0.00–4.37s) */}
      <Sequence from={0} durationInFrames={131} name="1. Cold Open — Same Bug">
        <Scene1ColdOpen dur={131} />
      </Sequence>

      {/* Scene 2: 131..473 (4.37–15.80s, overlaps Scene 3 across 462..473) */}
      <Sequence from={131} durationInFrames={343} name="2. Vertical Split Race">
        <Scene2SplitRace dur={343} />
      </Sequence>

      {/* Scene 3: 462..587 (15.40–19.60s, overlaps Scene 2 across 462..473) */}
      <Sequence from={462} durationInFrames={126} name="3. All 6 Tools + Plain Notes">
        <Scene3AllSixTools dur={126} />
      </Sequence>

      {/* Scene 4: 588..689 (19.60–23.00s, overlaps Scene 5 across 678..689) */}
      <Sequence from={588} durationInFrames={102} name="4. 31 MB & Encrypted Sync">
        <Scene4LightweightProof dur={102} />
      </Sequence>

      {/* Scene 5: 678..833 (22.60–27.80s, overlaps Scene 4 across 678..689) */}
      <Sequence from={678} durationInFrames={156} name="5. Arrival & Loop CTA">
        <Scene5ArrivalLoop />
      </Sequence>
    </AbsoluteFill>
  );
};
