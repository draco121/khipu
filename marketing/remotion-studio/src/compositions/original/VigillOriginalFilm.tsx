import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  interpolateColors,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import { VigillShaderPlane } from '../../components/VigillShaderPlane';
import { CLAMP, TOKENS } from './tokens';
import {
  Scene1Amnesia,
  Scene2Relay,
  Scene3Stack,
  Scene4Trust,
  Scene5Proof,
  Scene6Arrival,
} from './Scenes';

export const ORIGINAL_FPS = 30;
export const ORIGINAL_WIDTH = 1920;
export const ORIGINAL_HEIGHT = 1080;
export const ORIGINAL_DURATION = 1475; // 49.167s @ 30fps — locked to mastered -14 LUFS voiceover

/**
 * 100% Original Vigill Launch Film (49.15s · 1920x1080 · 30 fps).
 * Audio-clocked to exact spoken word timestamps with Mineral Paper & Obsidian Ink tokens
 * and HyperFrames Motion Doctrine overlapped velocity-matched seams.
 */
export const VigillOriginalFilm: React.FC = () => {
  const frame = useCurrentFrame();

  // Smooth 12-frame theme transitions across the two Dark <-> Light zoom seams
  // (510..522 into Mineral Paper, 1275..1287 back into Obsidian Ink) — zero 1-frame flash!
  const enterLight = interpolate(frame, [510, 522], [0, 1], CLAMP);
  const exitLight = interpolate(frame, [1275, 1287], [0, 1], CLAMP);
  const theme = Math.max(0, Math.min(1, enterLight - exitLight));

  const stageBg = interpolateColors(theme, [0, 1], [TOKENS.dark.bg, TOKENS.light.bg]);
  const veilCenter = interpolateColors(
    theme,
    [0, 1],
    ['rgba(9, 10, 15, 0.44)', 'rgba(250, 250, 249, 0.52)']
  );
  const veilEdge = interpolateColors(
    theme,
    [0, 1],
    ['rgba(9, 10, 15, 0.82)', 'rgba(250, 250, 249, 0.82)']
  );

  const calm =
    frame < 174
      ? 0.55
      : frame < 516
      ? 0.58
      : frame < 749
      ? 0.42
      : frame < 1281
      ? 0.68
      : 0.34;

  const asciiMix = interpolate(frame, [745, 870, 995], [0, 0.35, 0], CLAMP);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: stageBg,
      }}
    >
      <Audio src={staticFile('audio/vigill-launch-audio.wav')} />

      <VigillShaderPlane theme={theme} mode={asciiMix} calm={calm} />

      {/* Smoothly interpolated editorial contrast veil matching Mineral Paper / Obsidian Ink */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse at 50% 45%, ${veilCenter} 0%, ${veilEdge} 100%)`,
        }}
      />

      {/* Scene 1: 0.00–5.80s (0..173) */}
      <Sequence from={0} durationInFrames={174} name="1. The Amnesia Pain">
        <Scene1Amnesia dur={174} />
      </Sequence>

      {/* Scene 2: 5.80–17.40s (174..521, overlaps Scene 3 across 510..521 per seam-craft) */}
      <Sequence from={174} durationInFrames={348} name="2. The Vigill Relay">
        <Scene2Relay dur={348} />
      </Sequence>

      {/* Scene 3: 17.00–24.97s (510..748, overlaps Scene 2 across 510..521) */}
      <Sequence from={510} durationInFrames={239} name="3. Every Tool Connected">
        <Scene3Stack dur={239} />
      </Sequence>

      {/* Scene 4: 24.97–32.93s (749..987) */}
      <Sequence from={749} durationInFrames={239} name="4. Yours & Private">
        <Scene4Trust dur={239} />
      </Sequence>

      {/* Scene 5: 32.93–42.90s (988..1286, overlaps Scene 6 across 1275..1286) */}
      <Sequence from={988} durationInFrames={299} name="5. Proven Accuracy">
        <Scene5Proof dur={299} />
      </Sequence>

      {/* Scene 6: 42.50–49.15s (1275..1474, overlaps Scene 5 across 1275..1286) */}
      <Sequence from={1275} durationInFrames={200} name="6. Arrival & CTA">
        <Scene6Arrival />
      </Sequence>
    </AbsoluteFill>
  );
};
