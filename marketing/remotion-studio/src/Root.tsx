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
import { FormatARace } from './compositions/formats/FormatARace';
import { FormatBTerminalDrama } from './compositions/formats/FormatBTerminalDrama';
import { FormatCDataSlam } from './compositions/formats/FormatCDataSlam';
import { FormatDMarkdownTour } from './compositions/formats/FormatDMarkdownTour';
import { FormatEZeroKnowledge } from './compositions/formats/FormatEZeroKnowledge';
import { FormatFLoopTake } from './compositions/formats/FormatFLoopTake';
import { CarouselStill } from './compositions/formats/CarouselStill';
import { YoutubeThumbnail } from './compositions/formats/YoutubeThumbnail';
import type { CampaignCompositionProps } from './compositions/formats/types';
import {
  DEFAULT_CAROUSEL_PROPS,
  DEFAULT_FORMAT_A_PROPS,
  DEFAULT_FORMAT_B_PROPS,
  DEFAULT_FORMAT_C_PROPS,
  DEFAULT_FORMAT_D_PROPS,
  DEFAULT_FORMAT_E_PROPS,
  DEFAULT_FORMAT_F_PROPS,
  DEFAULT_YT_THUMB_PROPS,
} from './compositions/formats/defaults';

function resolveMetadata(
  props: CampaignCompositionProps,
  fallback: { width: number; height: number; fps: number; durationSec: number }
) {
  const fps = props?.storyboard?.fps || fallback.fps;
  const width = props?.storyboard?.width || fallback.width;
  const height = props?.storyboard?.height || fallback.height;
  const durationSec =
    props?.timings?.durationSec ||
    props?.storyboard?.targetDurationSec ||
    fallback.durationSec;
  const durationInFrames =
    props?.storyboard?.type === 'carousel'
      ? 1
      : Math.max(30, Math.round(durationSec * fps));

  return { durationInFrames, fps, width, height };
}

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition<any, CampaignCompositionProps>
        id="VigillFormatA-Race"
        component={FormatARace}
        durationInFrames={360}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_FORMAT_A_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1920, height: 1080, fps: 30, durationSec: 12 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillFormatB-TerminalDrama"
        component={FormatBTerminalDrama}
        durationInFrames={870}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_FORMAT_B_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1080, height: 1920, fps: 30, durationSec: 29 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillFormatC-DataSlam"
        component={FormatCDataSlam}
        durationInFrames={720}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_FORMAT_C_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1920, height: 1080, fps: 30, durationSec: 24 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillFormatD-MarkdownTour"
        component={FormatDMarkdownTour}
        durationInFrames={720}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_FORMAT_D_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1920, height: 1080, fps: 30, durationSec: 24 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillFormatE-ZeroKnowledge"
        component={FormatEZeroKnowledge}
        durationInFrames={720}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_FORMAT_E_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1920, height: 1080, fps: 30, durationSec: 24 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillFormatF-LoopTake"
        component={FormatFLoopTake}
        durationInFrames={420}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_FORMAT_F_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1080, height: 1920, fps: 30, durationSec: 14 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillCarouselStill"
        component={CarouselStill}
        durationInFrames={1}
        fps={30}
        width={1080}
        height={1350}
        defaultProps={DEFAULT_CAROUSEL_PROPS}
        calculateMetadata={({ props }) =>
          resolveMetadata(props, { width: 1080, height: 1350, fps: 30, durationSec: 1 })
        }
      />
      <Composition<any, CampaignCompositionProps>
        id="VigillYoutubeThumb-16x9"
        component={YoutubeThumbnail}
        durationInFrames={1}
        fps={30}
        width={1280}
        height={720}
        defaultProps={DEFAULT_YT_THUMB_PROPS}
      />

      {/* Preserved legacy compositions */}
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
