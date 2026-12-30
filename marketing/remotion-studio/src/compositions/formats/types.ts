import {
  interpolate,
  interpolateColors,
  useVideoConfig,
} from 'remotion';
import { CLAMP, KOWALSKI_EASE_IN_OUT, VIGILL_TOKENS } from '../../components/motion';
import type { WordTiming } from '../../components/CaptionOverlay';

export type StoryboardScene = {
  id: string;
  label: string;
  startSec?: number;
  endSec?: number;
  theme: 'dark' | 'light';
  shaderMode: 'dot-matrix' | 'ascii' | 'hybrid';
  calm?: number;
  eyebrow?: string;
  headline: string[];
  accentLineIndex?: number;
  subcopy?: string;
  badge?: string;
  metric?: {
    value: string;
    label: string;
    delta?: string;
  };
  bullets?: string[];
  tools?: Array<'claude-code' | 'cursor' | 'codex' | 'antigravity' | 'windsurf' | 'opencode'>;
  screenshot?: string;
  screenshotAlt?: string;
  secondaryScreenshot?: string;
  raceLeft?: {
    title: string;
    timer: string;
    status: string;
    steps: string[];
  };
  raceRight?: {
    title: string;
    timer: string;
    status: string;
    steps: string[];
  };
  noteCards?: Array<{
    category: string;
    title: string;
    body: string;
    tag?: string;
  }>;
  cta?: {
    headline: string;
    command: string;
    subline: string;
  };
};

export type StoryboardSlide = {
  index: number;
  theme: 'dark' | 'light';
  shader: 'dot-matrix' | 'ascii' | 'landing-continuous';
  shaderMode?: number;
  eyebrow: string;
  headline: string[];
  accentLineIndex?: number;
  body: string;
  screenshot?: string;
  screenshotAlt?: string;
  metrics?: Array<{ value: string; label: string }>;
  bullets?: string[];
  tools?: Array<'claude-code' | 'cursor' | 'codex' | 'antigravity' | 'windsurf' | 'opencode'>;
  footerCta?: string;
};

export type StoryboardSpec = {
  id: string;
  day: number;
  platform: string;
  type?: 'video' | 'carousel';
  formatId: 'F-A' | 'F-B' | 'F-C' | 'F-D' | 'F-E' | 'F-F';
  aspectRatio: '9:16' | '16:9' | '4:5' | '1:1';
  width: number;
  height: number;
  fps: number;
  targetDurationSec: number;
  compositionId: string;
  primaryTheme: 'dark' | 'light';
  shaderPlan: {
    backdrop: 'dot-matrix' | 'ascii' | 'landing-continuous';
    scenes: string[];
  };
  motionSpec: {
    curves: string[];
    idleWobble: false;
    cssBlurForbidden: true;
  };
  typography: {
    display: string;
    mono: string;
  };
  productViews: string[];
  voiceover?: {
    voiceId: string;
    modelId?: string;
    script: string;
    sentences?: string[];
    sfxSpec?: Record<string, unknown>;
  };
  scenes?: StoryboardScene[];
  slides?: StoryboardSlide[];
  copy: {
    title?: string;
    caption: string;
    hashtags?: string[];
    utmUrl: string;
    generateSrt?: boolean;
  };
  antiSlopCheck: {
    moats: string[];
    noBinarySizeTrivia: boolean;
    noInternalPathsOrYaml: boolean;
    noAiSlopWords: boolean;
    distinctRationale: string;
  };
};

export type TimingsPayload = {
  provider?: string;
  voiceId?: string;
  durationSec: number;
  sceneCuts?: number[];
  words?: WordTiming[];
};

export type CampaignCompositionProps = {
  storyboard: StoryboardSpec;
  timings?: TimingsPayload;
  audioFile?: string;
  slideIndex?: number;
};

export type SceneWindow = {
  scene: StoryboardScene;
  index: number;
  from: number;
  dur: number;
};

export function computeSceneWindows(
  scenes: StoryboardScene[],
  timings: TimingsPayload | undefined,
  fps: number,
  totalFrames: number
): SceneWindow[] {
  if (!scenes || scenes.length === 0) return [];
  const count = scenes.length;
  const cuts = timings?.sceneCuts;

  let startFrames: number[];
  if (cuts && cuts.length >= count) {
    startFrames = cuts.slice(0, count).map((sec, idx) => {
      if (idx === 0) return 0;
      return Math.min(totalFrames - (count - idx) * 15, Math.max(15, Math.round(sec * fps)));
    });
  } else if (scenes.every((s) => typeof s.startSec === 'number')) {
    const rawTotal = scenes[count - 1].endSec || totalFrames / fps;
    const scale = totalFrames / Math.max(1, rawTotal * fps);
    startFrames = scenes.map((s, idx) =>
      idx === 0 ? 0 : Math.round((s.startSec ?? 0) * fps * scale)
    );
  } else {
    startFrames = scenes.map((_, idx) => Math.round((idx * totalFrames) / count));
  }

  // Strictly monotonic non-overlapping zero-gap windows
  for (let i = 1; i < startFrames.length; i++) {
    if (startFrames[i] <= startFrames[i - 1] + 14) {
      startFrames[i] = startFrames[i - 1] + 15;
    }
  }

  return scenes.map((scene, idx) => {
    const from = startFrames[idx];
    const next = idx + 1 < count ? startFrames[idx + 1] : totalFrames;
    return {
      scene,
      index: idx,
      from,
      dur: Math.max(15, next - from),
    };
  });
}

export function interpolateSceneThemeAndMode(
  windows: SceneWindow[],
  frame: number
): { theme: number; mode: number; calm: number; stageBg: string } {
  if (windows.length === 0) {
    return { theme: 0, mode: 0, calm: 0.48, stageBg: VIGILL_TOKENS.dark.bg };
  }
  const activeIdx = Math.max(
    0,
    windows.findIndex((w) => frame >= w.from && frame < w.from + w.dur)
  );
  const current = windows[activeIdx === -1 ? windows.length - 1 : activeIdx];
  const prev = activeIdx > 0 ? windows[activeIdx - 1] : current;

  const targetTheme = current.scene.theme === 'light' ? 1 : 0;
  const prevTheme = prev.scene.theme === 'light' ? 1 : 0;
  const transT = interpolate(frame, [current.from, current.from + 12], [0, 1], {
    ...CLAMP,
    easing: KOWALSKI_EASE_IN_OUT,
  });
  const theme = prevTheme + (targetTheme - prevTheme) * transT;

  const modeOf = (m: StoryboardScene['shaderMode']) =>
    m === 'ascii' ? 1 : m === 'hybrid' ? 0.48 : 0;
  const prevMode = modeOf(prev.scene.shaderMode);
  const targetMode = modeOf(current.scene.shaderMode);
  const mode = prevMode + (targetMode - prevMode) * transT;

  const prevCalm = prev.scene.calm ?? 0.46;
  const targetCalm = current.scene.calm ?? 0.46;
  const calm = prevCalm + (targetCalm - prevCalm) * transT;

  const stageBg = interpolateColors(
    theme,
    [0, 1],
    [VIGILL_TOKENS.dark.bg, VIGILL_TOKENS.light.bg]
  );
  return { theme, mode, calm, stageBg };
}

export function useSafeInset() {
  const { width, height } = useVideoConfig();
  const isVertical = height > width;
  if (isVertical) {
    return {
      isVertical: true,
      paddingTop: 196,
      paddingBottom: 356,
      paddingLeft: 68,
      paddingRight: 112,
      captionBottom: 340,
    };
  }
  return {
    isVertical: false,
    paddingTop: 72,
    paddingBottom: 78,
    paddingLeft: 88,
    paddingRight: 88,
    captionBottom: 36,
  };
}
