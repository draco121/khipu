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
import {
  REEL02_DURATION,
  REEL02_FPS,
  REEL02_HEIGHT,
  REEL02_WIDTH,
  VigillReel02Film,
} from './compositions/reel02/VigillReel02Film';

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
      <Composition
        id="VigillReel02-9x16"
        component={VigillReel02Film}
        durationInFrames={REEL02_DURATION}
        fps={REEL02_FPS}
        width={REEL02_WIDTH}
        height={REEL02_HEIGHT}
      />
    </>
  );
};
