import React, { useLayoutEffect, useRef } from 'react';
import {
  continueRender,
  delayRender,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { CLAMP, KOWALSKI_EASE_OUT_CUBIC, VIGILL_TOKENS } from './motion';

export type WordTiming = {
  word: string;
  startMs: number;
  endMs: number;
};

type CaptionOverlayProps = {
  words?: WordTiming[];
  fps?: number;
  theme?: 'dark' | 'light';
  /** Bottom offset in px (respects 9:16 Reels safe zone >= 320px or 16:9 >= 36px) */
  bottom?: number;
  horizontalPadding?: number;
  maxWordsPerLine?: number;
  fontSize?: number;
};

/**
 * Word-synced broadcast caption pill aligned strictly to ElevenLabs timestamps.
 * Rendered deterministically onto a 2D <canvas> inside useLayoutEffect + delayRender
 * so Chromium ANGLE never drops DOM overlay paint passes over shader canvases.
 */
export const CaptionOverlay: React.FC<CaptionOverlayProps> = ({
  words = [],
  fps = 30,
  theme = 'dark',
  bottom = 340,
  horizontalPadding = 72,
  maxWordsPerLine = 5,
  fontSize = 30,
}) => {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasH = 150;

  useLayoutEffect(() => {
    const token = delayRender('CaptionOverlay frame draw');
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        continueRender(token);
      }
    };

    const draw = () => {
      if (settled) return;
      const c = canvasRef.current;
      if (!c) {
        finish();
        return;
      }
      const ctx = c.getContext('2d');
      if (!ctx) {
        finish();
        return;
      }

      ctx.clearRect(0, 0, width, canvasH);

      if (!words || words.length === 0) {
        finish();
        return;
      }

      const nowMs = (frame / fps) * 1000;
      const chunks: WordTiming[][] = [];
      for (let i = 0; i < words.length; i += maxWordsPerLine) {
        chunks.push(words.slice(i, i + maxWordsPerLine));
      }

      const activeChunk = chunks.find((chunk, cIdx) => {
        const start = chunk[0].startMs - 80;
        const nextStart = cIdx + 1 < chunks.length ? chunks[cIdx + 1][0].startMs - 80 : Infinity;
        const rawEnd = chunk[chunk.length - 1].endMs + 220;
        const end = nextStart - rawEnd < 500 ? Math.max(rawEnd, nextStart - 1) : rawEnd;
        return nowMs >= start && nowMs <= end;
      });

      if (!activeChunk) {
        finish();
        return;
      }

      const chunkStart = activeChunk[0].startMs - 80;
      const entryT = interpolate(nowMs, [chunkStart, chunkStart + 140], [0, 1], {
        ...CLAMP,
        easing: KOWALSKI_EASE_OUT_CUBIC,
      });

      const palette = theme === 'dark' ? VIGILL_TOKENS.dark : VIGILL_TOKENS.light;
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      const spaceW = Math.round(fontSize * 0.34);
      const padX = 26;
      const padY = 14;
      const maxTextW = Math.max(300, width - horizontalPadding * 2 - padX * 2);

      // Wrap into up to 2 lines if needed
      const lines: WordTiming[][] = [[]];
      let lineW = 0;
      for (const w of activeChunk) {
        const ww = ctx.measureText(w.word).width;
        const addW = lines[lines.length - 1].length > 0 ? spaceW + ww : ww;
        if (lines[lines.length - 1].length > 0 && lineW + addW > maxTextW) {
          lines.push([w]);
          lineW = ww;
        } else {
          lines[lines.length - 1].push(w);
          lineW += addW;
        }
      }

      const lineWidths = lines.map((ln) => {
        let sum = 0;
        ln.forEach((w, idx) => {
          if (idx > 0) sum += spaceW;
          sum += ctx.measureText(w.word).width;
        });
        return sum;
      });

      const lineH = Math.round(fontSize * 1.28);
      const pillW = Math.ceil(Math.max(...lineWidths) + padX * 2);
      const pillH = Math.ceil(lines.length * lineH + padY * 2);
      const pillX = Math.round((width - pillW) * 0.5);
      const pillY = Math.round(canvasH - pillH - 12);

      ctx.save();
      ctx.globalAlpha = entryT;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 16);
      ctx.fillStyle = theme === 'dark' ? '#11131a' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = palette.border;
      ctx.stroke();

      lines.forEach((ln, lIdx) => {
        const lw = lineWidths[lIdx];
        let x = Math.round((width - lw) * 0.5);
        const y = pillY + padY + lineH * (lIdx + 0.5);
        ln.forEach((w, wIdx) => {
          if (wIdx > 0) x += spaceW;
          const activeStart = w.startMs - 40;
          const activeEnd = Math.max(w.endMs + 80, w.startMs + 160);
          const isCurrent = nowMs >= activeStart && nowMs <= activeEnd;
          const isSpoken = nowMs > activeEnd;
          ctx.fillStyle = isCurrent
            ? palette.primary
            : isSpoken
            ? palette.fg
            : palette.muted;
          ctx.fillText(w.word, x, y);
          x += ctx.measureText(w.word).width;
        });
      });

      ctx.restore();
      finish();
    };

    if (document.fonts && document.fonts.status !== 'loaded') {
      document.fonts.ready.then(draw).catch(draw);
    } else {
      draw();
    }

    return () => {
      finish();
    };
  }, [words, frame, fps, width, theme, horizontalPadding, maxWordsPerLine, fontSize]);

  if (!words || words.length === 0) return null;

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={canvasH}
      style={{
        position: 'absolute',
        left: 0,
        bottom: Math.max(0, bottom - 12),
        width: '100%',
        height: canvasH,
        pointerEvents: 'none',
        zIndex: 20,
      }}
    />
  );
};
