import React from 'react';
import { Composition } from 'remotion';
import { VigillLaunchMotion } from './compositions/VigillLaunchMotion';
import { VigillReelMotion } from './compositions/VigillReelMotion';

export const RemotionRoot: React.FC = () => {
  return (
    <>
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
