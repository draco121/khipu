import React from 'react';
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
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
 * and HyperFrames Motion Doctrine velocity-matched seams.
 */
export const VigillOriginalFilm: React.FC = () => {
  const frame = useCurrentFrame();

  // Audio-clocked cuts:
  // Scene 1:   0..173  (0.00s – 5.80s)  Obsidian Ink
  // Scene 2: 174..515  (5.80s – 17.20s) Obsidian Ink
  // Scene 3: 516..748  (17.20s – 24.97s) Mineral Paper
  // Scene 4: 749..987  (24.97s – 32.93s) Mineral Paper
  // Scene 5: 988..1280 (32.93s – 42.70s) Mineral Paper
  // Scene 6: 1281..1474 (42.70s – 49.15s) Obsidian Ink
  const isLightAct = frame >= 516 && frame < 1281;
  const theme = isLightAct ? 1 : 0;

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
        backgroundColor: isLightAct ? TOKENS.light.bg : TOKENS.dark.bg,
      }}
    >
      <Audio src={staticFile('audio/vigill-launch-audio.wav')} />

      <VigillShaderPlane theme={theme} mode={asciiMix} calm={calm} />

      {/* Soft editorial contrast veil matching Mineral Paper / Obsidian Ink */}
      <AbsoluteFill
        style={{
          background: isLightAct
            ? 'radial-gradient(ellipse at 50% 45%, rgba(250,250,249,0.52) 0%, rgba(250,250,249,0.82) 100%)'
            : 'radial-gradient(ellipse at 50% 45%, rgba(9,10,15,0.44) 0%, rgba(9,10,15,0.82) 100%)',
        }}
      />

      {/* Scene 1: 0.00–5.80s (0..173) */}
      <Sequence from={0} durationInFrames={174} name="1. The Amnesia Pain">
        <Scene1Amnesia dur={174} />
      </Sequence>

      {/* Scene 2: 5.80–17.20s (174..515) */}
      <Sequence from={174} durationInFrames={342} name="2. The Vigill Relay">
        <Scene2Relay dur={342} />
      </Sequence>

      {/* Scene 3: 17.20–24.97s (516..748) */}
      <Sequence from={516} durationInFrames={233} name="3. Every Tool Connected">
        <Scene3Stack dur={233} />
      </Sequence>

      {/* Scene 4: 24.97–32.93s (749..987) */}
      <Sequence from={749} durationInFrames={239} name="4. Yours & Private">
        <Scene4Trust dur={239} />
      </Sequence>

      {/* Scene 5: 32.93–42.70s (988..1280) */}
      <Sequence from={988} durationInFrames={293} name="5. Proven Accuracy">
        <Scene5Proof dur={293} />
      </Sequence>

      {/* Scene 6: 42.70–49.15s (1281..1474) */}
      <Sequence from={1281} durationInFrames={194} name="6. Arrival & CTA">
        <Scene6Arrival />
      </Sequence>
    </AbsoluteFill>
  );
};
