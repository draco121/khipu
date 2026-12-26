import React, { useLayoutEffect, useRef } from 'react';
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { KineticText } from '../../components/KineticText';
import {
  CLAMP,
  TOKENS,
  cutTheCurveStyle,
  expoOut,
  inverseZoomEnterStyle,
  inverseZoomExitStyle,
  m3Decel,
  slideXStyle,
  slideYStyle,
  zoomThroughEnterStyle,
  zoomThroughExitStyle,
} from './tokens';
import { SIX_TOOLS, ToolLogo, WatchpointIcon } from './ToolLogos';

const D = TOKENS.dark;
const L = TOKENS.light;

const imageCache = new Map<string, HTMLImageElement>();

/**
 * Draws high-DPI screenshots onto a single constant-memory 2D canvas per frame,
 * avoiding Chromium Skia's 256 MB GPU rounded-clip FBO cache eviction glitch.
 */
const DeterministicScreenshot: React.FC<{
  src: string;
  width: number;
  height: number;
  zoom: number;
  alignTopCenter?: boolean;
}> = ({ src, width, height, zoom, alignTopCenter = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useLayoutEffect(() => {
    const token = delayRender(`Screenshot draw ${src}`);
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        continueRender(token);
      }
    };

    const draw = (img: HTMLImageElement) => {
      if (settled) return;
      const c = canvasRef.current;
      if (c && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const ctx = c.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          const coverScale = Math.max(width / img.naturalWidth, height / img.naturalHeight) * zoom;
          const dw = img.naturalWidth * coverScale;
          const dh = img.naturalHeight * coverScale;
          const dx = alignTopCenter ? (width - dw) * 0.5 : 0;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, dx, 0, dw, dh);
        }
      }
      finish();
    };

    const cached = imageCache.get(src);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      draw(cached);
    } else {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imageCache.set(src, img);
        draw(img);
      };
      img.onerror = () => {
        finish();
      };
      img.src = src;
    }

    return () => {
      finish();
    };
  }, [src, width, height, zoom, alignTopCenter]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
      }}
    />
  );
};

/* ========================================================================== */
/* SCENE 1 (0–194 · 6.5s · Obsidian Ink) — The Multi-Tool Amnesia Hook        */
/* ========================================================================== */
export const Scene1Amnesia: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seam = cutTheCurveStyle(frame, dur, { exitLeft: true });

  const tools = [
    { id: 'claude-code' as const, name: 'Claude Code', time: '09:15 AM', status: 'Fixed checkout bug' },
    { id: 'cursor' as const, name: 'Cursor', time: '01:40 PM', status: 'No memory of morning session' },
    { id: 'codex' as const, name: 'Codex', time: '04:20 PM', status: 'Starts from a blank chat again' },
  ];

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 110px',
        ...seam,
      }}
    >
      <div style={{ width: '100%', maxWidth: 1520 }}>
        <KineticText
          lines={[
            { text: 'You switch AI coding tools all day.' },
            { text: 'Every new chat starts from zero.', accent: true },
          ]}
          fontSize={74}
          lineHeight={1.06}
          color={D.fg}
          accentColor={D.primary}
          delay={0}
          stagger={7}
        />

        {/* Sequenced UI life: 3 sessions stepping left-to-right showing broken continuity */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 28,
            marginTop: 72,
          }}
        >
          {tools.map((t, i) => {
            const p = spring({
              frame: Math.max(0, frame - 16 - i * 16),
              fps,
              config: { damping: 20, stiffness: 130 },
            });
            const isBroken = i > 0;
            return (
              <div
                key={t.id}
                style={{
                  padding: '30px 34px',
                  borderRadius: 24,
                  backgroundColor: D.surfaceLow,
                  border: `1px solid ${isBroken ? 'rgba(255, 138, 138, 0.28)' : D.border}`,
                  boxShadow: D.shadow,
                  opacity: p < 0.999 ? p : undefined,
                  transform: slideYStyle(interpolate(p, [0, 1], [34, 0])),
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 22,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <ToolLogo tool={t.id} size={26} theme="dark" />
                    <span style={{ fontSize: 22, fontWeight: 600, color: D.fg }}>{t.name}</span>
                  </div>
                  <span className="mono" style={{ fontSize: 15, color: D.muted }}>
                    {t.time}
                  </span>
                </div>

                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 16px',
                    borderRadius: 999,
                    fontSize: 17,
                    fontWeight: 500,
                    backgroundColor: isBroken ? D.destructiveSoft : D.primaryContainer,
                    color: isBroken ? D.destructive : D.onPrimaryContainer,
                  }}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      backgroundColor: isBroken ? D.destructive : D.primary,
                    }}
                  />
                  {t.status}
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
/* SCENE 2 (195–464 · 9.0s · Obsidian Ink) — Live Workday Memory Relay        */
/* ========================================================================== */
export const Scene2Relay: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSeam = cutTheCurveStyle(frame, dur, { enterLeft: true });
  const exitZoom = zoomThroughExitStyle(frame, dur);

  // Audio-locked: morning card enters at 6.60s (local f24); stillness comma f180..200; thread shoots f198..224 (12.40s..13.27s); Cursor springs at "Open Cursor" (13.07s = local f218)
  const card1 = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 21, stiffness: 125 } });
  const threadProgress = interpolate(frame, [198, 224], [0, 1], { ...CLAMP, easing: expoOut });
  const badgePulse =
    threadProgress > 0.001 && threadProgress < 0.999 ? Math.sin(threadProgress * Math.PI) * 0.1 : 0;
  const card2 = spring({ frame: Math.max(0, frame - 218), fps, config: { damping: 21, stiffness: 125 } });

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 96px',
        ...enterSeam,
        ...exitZoom,
      }}
    >
      <div style={{ width: '100%', maxWidth: 1620 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            marginBottom: 18,
          }}
        >
          <WatchpointIcon size={28} color={D.primary} />
          <span
            style={{
              fontSize: 18,
              fontWeight: 600,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: D.primary,
            }}
          >
            Vigill Shared Memory
          </span>
        </div>

        <h2
          style={{
            fontSize: 62,
            fontWeight: 600,
            letterSpacing: '-0.038em',
            color: D.fg,
            marginBottom: 52,
          }}
        >
          Fix it once. Your next tool already knows.
        </h2>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 140px 1fr',
            alignItems: 'center',
            gap: 18,
          }}
        >
          {/* 09:15 AM — Claude Code */}
          <div
            style={{
              padding: '38px 40px',
              borderRadius: 24,
              backgroundColor: D.surfaceLow,
              border: `1px solid ${D.border}`,
              boxShadow: D.shadow,
              opacity: card1 < 0.999 ? card1 : undefined,
              transform: slideYStyle(interpolate(card1, [0, 1], [28, 0])),
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 24,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ToolLogo tool="claude-code" size={28} theme="dark" />
                <span style={{ fontSize: 24, fontWeight: 600, color: D.fg }}>Claude Code</span>
              </div>
              <span className="mono" style={{ fontSize: 16, color: D.muted }}>
                09:15 AM
              </span>
            </div>

            <div style={{ fontSize: 22, color: D.muted, marginBottom: 22 }}>
              “Fix duplicate Stripe checkout charges.”
            </div>

            <div
              style={{
                padding: '16px 20px',
                borderRadius: 16,
                backgroundColor: D.okSoft,
                color: D.ok,
                fontSize: 19,
                fontWeight: 500,
                marginBottom: 14,
              }}
            >
              ✓ Saved: Added idempotency guard on checkout
            </div>

            <div
              style={{
                padding: '16px 20px',
                borderRadius: 16,
                backgroundColor: D.warnSoft,
                color: D.warn,
                fontSize: 19,
                fontWeight: 500,
              }}
            >
              ✕ Ruled out: Raising webhook timeout caused retry storms
            </div>
          </div>

          {/* Continuous Vigill Thread Carrier */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <div
              style={{
                width: '100%',
                height: 3,
                borderRadius: 99,
                backgroundColor: D.border,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${threadProgress * 100}%`,
                  height: '100%',
                  backgroundColor: D.primary,
                }}
              />
            </div>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                backgroundColor: threadProgress > 0.2 ? D.primaryContainer : D.surface,
                border: `1px solid ${threadProgress > 0.2 ? D.primary : D.border}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: badgePulse > 0.001 ? `scale(${(1 + badgePulse).toFixed(4)})` : undefined,
              }}
            >
              <WatchpointIcon size={28} color={D.onPrimaryContainer} />
            </div>
          </div>

          {/* 01:40 PM — Cursor */}
          <div
            style={{
              padding: '38px 40px',
              borderRadius: 24,
              backgroundColor: D.surface,
              border: `1px solid rgba(96, 165, 250, 0.42)`,
              boxShadow: D.shadow,
              opacity: card2 < 0.999 ? card2 : undefined,
              transform: slideXStyle(interpolate(card2, [0, 1], [32, 0])),
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 24,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ToolLogo tool="cursor" size={28} theme="dark" />
                <span style={{ fontSize: 24, fontWeight: 600, color: D.fg }}>Cursor</span>
              </div>
              <span className="mono" style={{ fontSize: 16, color: D.primary }}>
                01:40 PM · Fresh chat
              </span>
            </div>

            <div style={{ fontSize: 22, color: D.muted, marginBottom: 22 }}>
              “Add Apple Pay to checkout.”
            </div>

            <div
              style={{
                padding: '16px 20px',
                borderRadius: 16,
                backgroundColor: D.primaryContainer,
                color: D.onPrimaryContainer,
                fontSize: 19,
                fontWeight: 500,
                marginBottom: 14,
              }}
            >
              ✓ Reused morning idempotency guard automatically
            </div>

            <div
              style={{
                padding: '16px 20px',
                borderRadius: 16,
                backgroundColor: D.surfaceHigh,
                color: D.fg,
                fontSize: 19,
                fontWeight: 500,
              }}
            >
              ✓ Skipped failed webhook timeout tweak — zero re-explaining
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 3 (465–644 · 6.0s · Mineral Paper) — All 6 Tools in Sync             */
/* ========================================================================== */
export const Scene3Stack: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterZoom = zoomThroughEnterStyle(frame);
  const exitSeam = cutTheCurveStyle(frame, dur, { exitLeft: true });

  const panScale = interpolate(frame, [0, dur], [1.0, 1.035], { ...CLAMP, easing: m3Decel });

  return (
    <AbsoluteFill
      style={{
        padding: '84px 104px',
        justifyContent: 'space-between',
        ...enterZoom,
        ...exitSeam,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <KineticText
            lines={[
              { text: 'One memory across' },
              { text: 'your entire stack.', accent: true },
            ]}
            fontSize={66}
            lineHeight={1.05}
            color={L.fg}
            accentColor={L.primary}
            delay={0}
            stagger={5}
          />
        </div>

        {/* 6 real tool pills locking in on their exact spoken word frames */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, maxWidth: 820, justifyContent: 'flex-end' }}>
          {SIX_TOOLS.map((t, i) => {
            const spokenFrames = [9, 42, 68, 87, 120, 145];
            const p = spring({
              frame: Math.max(0, frame - (spokenFrames[i] ?? i * 20)),
              fps,
              config: { damping: 20, stiffness: 140 },
            });
            return (
              <div
                key={t.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 11,
                  padding: '13px 22px',
                  borderRadius: 999,
                  backgroundColor: L.card,
                  border: `1px solid ${L.border}`,
                  boxShadow: '0 6px 20px rgba(20,21,26,0.06)',
                  fontSize: 19,
                  fontWeight: 600,
                  color: L.fg,
                  opacity: p < 0.999 ? p : undefined,
                  transform: slideYStyle(interpolate(p, [0, 1], [18, 0])),
                }}
              >
                <ToolLogo tool={t.id} size={22} theme="light" />
                {t.label}
              </div>
            );
          })}
        </div>
      </div>

      {/* Real vigill.dev Light workspace preview with camera-with-intent subtle push */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 640,
          borderRadius: 24,
          overflow: 'hidden',
          border: `1px solid ${L.border}`,
          backgroundColor: L.card,
          boxShadow: L.shadow,
        }}
      >
        <DeterministicScreenshot
          src={staticFile('screenshots/web-workspace-light.png')}
          width={1712}
          height={640}
          zoom={panScale}
          alignTopCenter
        />
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 4 (645–869 · 7.5s · Mineral Paper) — Ownership, Privacy, Sharpness   */
/* ========================================================================== */
const TRUST_PILLARS = [
  {
    eyebrow: '01 · Ownership',
    title: 'Plain notes you own.',
    body: 'Readable, editable notes right on your laptop — open them in Obsidian or VS Code anytime. Zero servers or containers to run.',
    tag: 'Works 100% offline',
  },
  {
    eyebrow: '02 · Privacy',
    title: 'Private before it saves.',
    body: 'API keys and secrets are hidden on your device automatically. Sync across laptops is end-to-end encrypted — even we cannot read your notes.',
    tag: 'Zero-knowledge sync',
  },
  {
    eyebrow: '03 · Continuity',
    title: 'Encrypted across laptops.',
    body: 'Switch between your laptop and workstation seamlessly — related decisions connect overnight and outdated context steps aside.',
    tag: 'End-to-end encrypted',
  },
];

export const Scene4Trust: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seam = cutTheCurveStyle(frame, dur, { enterLeft: true, exitLeft: true });

  return (
    <AbsoluteFill
      style={{
        padding: '92px 104px',
        justifyContent: 'space-between',
        ...seam,
      }}
    >
      <div>
        <div
          style={{
            fontSize: 16,
            fontWeight: 600,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: L.primary,
            marginBottom: 14,
          }}
        >
          Built for real engineering workflows
        </div>
        <KineticText
          lines={[{ text: 'Yours on disk. Private everywhere.' }]}
          fontSize={64}
          lineHeight={1.06}
          color={L.fg}
          delay={2}
        />
      </div>

      {/* Staged 3-beat reveal synchronized with narration */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 30,
          height: 610,
        }}
      >
        {TRUST_PILLARS.map((item, i) => {
          const spokenDelays = [6, 95, 161];
          const revealDelay = spokenDelays[i] ?? 12 + i * 60;
          const nextDelay = spokenDelays[i + 1] ?? 9999;
          const p = spring({
            frame: Math.max(0, frame - revealDelay),
            fps,
            config: { damping: 21, stiffness: 125 },
          });
          const isActive = frame >= revealDelay && frame < nextDelay;
          return (
            <div
              key={item.title}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '44px 42px',
                borderRadius: 24,
                backgroundColor: L.card,
                border: `1.5px solid ${isActive ? L.primary : L.border}`,
                boxShadow: L.shadow,
                opacity: p < 0.999 ? p : undefined,
                transform: slideYStyle(interpolate(p, [0, 1], [36, 0])),
              }}
            >
              <div>
                <div
                  className="mono"
                  style={{
                    fontSize: 15,
                    fontWeight: 600,
                    color: L.primary,
                    marginBottom: 22,
                  }}
                >
                  {item.eyebrow}
                </div>
                <h3
                  style={{
                    fontSize: 38,
                    fontWeight: 600,
                    letterSpacing: '-0.03em',
                    lineHeight: 1.12,
                    color: L.fg,
                    marginBottom: 20,
                  }}
                >
                  {item.title}
                </h3>
                <p
                  style={{
                    fontSize: 22,
                    lineHeight: 1.52,
                    color: L.muted,
                  }}
                >
                  {item.body}
                </p>
              </div>

              <div
                style={{
                  alignSelf: 'flex-start',
                  padding: '10px 18px',
                  borderRadius: 999,
                  backgroundColor: L.primaryContainer,
                  color: L.onPrimaryContainer,
                  fontSize: 16,
                  fontWeight: 600,
                }}
              >
                {item.tag}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 5 (870–1049 · 6.0s · Mineral Paper) — Public Benchmarks Proof        */
/* ========================================================================== */
export const Scene5Proof: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSeam = cutTheCurveStyle(frame, dur, { enterLeft: true });
  const exitInv = inverseZoomExitStyle(frame, dur);

  // Audio-locked to spoken words: "eighty-two" @ local f94, "one hundred" @ local f170, "thirty-one" @ local f248
  const count1 = interpolate(frame, [94, 128], [0, 82.7], { ...CLAMP, easing: expoOut });
  const count2 = Math.round(interpolate(frame, [170, 202], [0, 100], { ...CLAMP, easing: expoOut }));
  const count3 = Math.round(interpolate(frame, [248, 274], [0, 31], { ...CLAMP, easing: expoOut }));

  const zoomIn = interpolate(frame, [0, dur], [1.0, 1.028], { ...CLAMP, easing: m3Decel });

  const stats = [
    { val: `${count1.toFixed(1)}%`, label: 'LongMemEval recall accuracy', sub: 'Across 2,800+ unseen benchmark questions', hi: true, delay: 90 },
    { val: `${count2}%`, label: 'Honest when nothing matches', sub: 'Zero fabricated or guessed memories', hi: false, delay: 166 },
    { val: `${count3} MB`, label: 'Lightweight on your laptop', sub: 'No Docker containers or external DBs', hi: false, delay: 244 },
  ];

  return (
    <AbsoluteFill
      style={{
        padding: '84px 96px',
        display: 'grid',
        gridTemplateColumns: '510px 1fr',
        gap: 44,
        alignItems: 'center',
        ...enterSeam,
        ...exitInv,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: L.primary,
          }}
        >
          Measured in the open · vigill.dev/benchmarks
        </div>

        <h2
          style={{
            fontSize: 52,
            fontWeight: 600,
            letterSpacing: '-0.038em',
            lineHeight: 1.06,
            color: L.fg,
            marginBottom: 6,
          }}
        >
          Fast recall. Zero guessed answers.
        </h2>

        {stats.map((s) => {
          const p = spring({
            frame: Math.max(0, frame - s.delay),
            fps,
            config: { damping: 21, stiffness: 130 },
          });
          return (
            <div
              key={s.label}
              style={{
                padding: '22px 26px',
                borderRadius: 20,
                backgroundColor: L.card,
                border: `1px solid ${s.hi ? L.primary : L.border}`,
                boxShadow: '0 14px 38px rgba(20,21,26,0.07)',
                opacity: p < 0.999 ? p : undefined,
                transform: slideXStyle(interpolate(p, [0, 1], [-22, 0])),
              }}
            >
              <div
                style={{
                  fontSize: 44,
                  fontWeight: 700,
                  letterSpacing: '-0.035em',
                  color: s.hi ? L.primary : L.fg,
                  lineHeight: 1.05,
                }}
              >
                {s.val}
              </div>
              <div style={{ fontSize: 19, fontWeight: 600, color: L.fg, marginTop: 6 }}>{s.label}</div>
              <div style={{ fontSize: 15, color: L.muted, marginTop: 2 }}>{s.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Real public benchmarks page framed at native 16:10 with subtle camera push (zero right-edge clipping) */}
      <div
        style={{
          width: '100%',
          aspectRatio: '16 / 10',
          borderRadius: 24,
          overflow: 'hidden',
          border: `1px solid ${L.border}`,
          backgroundColor: L.card,
          boxShadow: L.shadow,
        }}
      >
        <DeterministicScreenshot
          src={staticFile('screenshots/web-benchmarks-light.png')}
          width={1172}
          height={732}
          zoom={zoomIn}
          alignTopCenter
        />
      </div>
    </AbsoluteFill>
  );
};

/* ========================================================================== */
/* SCENE 6 (1050–1199 · 5.0s · Obsidian Ink) — Composed Arrival & CTA         */
/* ========================================================================== */
export const Scene6Arrival: React.FC = () => {
  const frame = useCurrentFrame();
  // Inverse Zoom-Through sign discipline: arrives composed at 1.25 -> 1.0 (no grow-from-small fighting!)
  const enterInv = inverseZoomEnterStyle(frame);

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        ...enterInv,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          maxWidth: 1180,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 20,
            marginBottom: 28,
          }}
        >
          <WatchpointIcon size={64} color={D.fg} strokeWidth={2.1} />
          <span
            style={{
              fontSize: 78,
              fontWeight: 700,
              letterSpacing: '-0.045em',
              color: D.fg,
            }}
          >
            Vigill
          </span>
        </div>

        <h1
          style={{
            fontSize: 64,
            fontWeight: 600,
            letterSpacing: '-0.038em',
            lineHeight: 1.08,
            color: D.fg,
            marginBottom: 38,
          }}
        >
          One memory for every AI tool.
        </h1>

        <div
          className="mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 16,
            padding: '22px 38px',
            borderRadius: 18,
            backgroundColor: D.surfaceLow,
            border: `1px solid rgba(96, 165, 250, 0.42)`,
            boxShadow: D.shadow,
            fontSize: 25,
            color: D.fg,
            marginBottom: 34,
          }}
        >
          <span style={{ color: D.primary }}>$</span>
          <span>curl -fsSL https://vigill.dev/install.sh | sh</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 22, marginBottom: 24 }}>
          {SIX_TOOLS.map((t) => (
            <ToolLogo key={t.id} tool={t.id} size={26} theme="dark" />
          ))}
        </div>

        <div style={{ fontSize: 23, fontWeight: 500, color: D.muted }}>
          <strong style={{ color: D.fg }}>vigill.dev</strong> · Free forever on 2 devices · Unlimited memories
        </div>
      </div>
    </AbsoluteFill>
  );
};
