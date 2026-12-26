import React from 'react';
import { Composition } from 'remotion';
import { VigillLaunch3D } from './compositions/VigillLaunch3D';
import { VigillReel3D } from './compositions/VigillReel3D';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="VigillLaunch3D-16x9"
        component={VigillLaunch3D}
        durationInFrames={240}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="VigillReel3D-9x16"
        component={VigillReel3D}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};
