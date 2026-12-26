import React from 'react';
import { Composition } from 'remotion';
import { VigillLaunchMotion } from './compositions/VigillLaunchMotion';
import { VigillReelMotion } from './compositions/VigillReelMotion';
import {
  ORIGINAL_DURATION,
  ORIGINAL_FPS,
  ORIGINAL_HEIGHT,
  ORIGINAL_WIDTH,
  VigillOriginalFilm,
} from './compositions/original/VigillOriginalFilm';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="VigillOriginal-16x9"
        component={VigillOriginalFilm}
        durationInFrames={ORIGINAL_DURATION}
        fps={ORIGINAL_FPS}
        width={ORIGINAL_WIDTH}
        height={ORIGINAL_HEIGHT}
      />
      <Composition
        id="VigillLaunch-16x9"
        component={VigillLaunchMotion}
        durationInFrames={240}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="VigillReel-9x16"
        component={VigillReelMotion}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};
