import type { CampaignCompositionProps, StoryboardSpec } from './types';

function makeBaseStoryboard(
  partial: Partial<StoryboardSpec> & Pick<StoryboardSpec, 'id' | 'formatId' | 'compositionId'>
): StoryboardSpec {
  return {
    day: 1,
    platform: 'youtube',
    type: 'video',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    targetDurationSec: 12,
    primaryTheme: 'dark',
    shaderPlan: {
      backdrop: 'landing-continuous',
      scenes: ['dot-matrix', 'ascii'],
    },
    motionSpec: {
      curves: ['cubic-bezier(0.23, 1, 0.32, 1)', 'cubic-bezier(0.215, 0.61, 0.355, 1)'],
      idleWobble: false,
      cssBlurForbidden: true,
    },
    typography: {
      display: 'Plus Jakarta Sans',
      mono: 'JetBrains Mono',
    },
    productViews: ['screenshots/web-landing-light.png'],
    copy: {
      caption: 'One private memory shared across all six AI coding tools.',
      utmUrl: 'https://vigill.dev/?utm_source=x&utm_medium=video&utm_campaign=launch-30d&utm_content=preview',
    },
    antiSlopCheck: {
      moats: ['39 ms local search', '82.7% LongMemEval-S', 'ML-KEM-768 + X25519 E2EE'],
      noBinarySizeTrivia: true,
      noInternalPathsOrYaml: true,
      noAiSlopWords: true,
      distinctRationale: 'Distinct parameterized Vigill format preview',
    },
    ...partial,
  };
}

export const DEFAULT_FORMAT_A_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'preview-format-a',
    formatId: 'F-A',
    compositionId: 'VigillFormatA-Race',
    primaryTheme: 'light',
    scenes: [
      {
        id: 'race',
        label: 'Split Race',
        theme: 'light',
        shaderMode: 'ascii',
        eyebrow: 'Split-Screen Handoff',
        headline: ['Manual handoff vs', 'one shared memory.'],
        raceLeft: {
          title: 'Without Vigill',
          timer: '14:20',
          status: 'Re-explaining context across sessions',
          steps: ['Paste architecture notes again', 'Retry a fix that failed yesterday'],
        },
        raceRight: {
          title: 'With Vigill',
          timer: '39 ms',
          status: 'All six tools pick up automatically',
          steps: ['Claude Code decision already available', 'Cursor & Codex skip ruled-out paths'],
        },
      },
      {
        id: 'proof',
        label: 'Measured Proof',
        theme: 'dark',
        shaderMode: 'dot-matrix',
        eyebrow: '2,827 Unseen Questions',
        headline: ['82.7% LongMemEval.', '100% safe abstention.'],
        screenshot: 'screenshots/web-benchmarks-light.png',
        metric: { value: '39 ms', label: 'Median local recall', delta: '0 LLM calls on save · 9-language AST' },
        cta: {
          headline: 'Start free across two devices',
          command: 'curl -fsSL https://vigill.dev/install.sh | sh && vigill setup',
          subline: 'vigill.dev/benchmarks',
        },
      },
    ],
  }),
};

export const DEFAULT_FORMAT_B_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'preview-format-b',
    formatId: 'F-B',
    compositionId: 'VigillFormatB-TerminalDrama',
    platform: 'instagram',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    primaryTheme: 'dark',
    scenes: [
      {
        id: 'hook',
        label: 'Amnesia Hook',
        theme: 'dark',
        shaderMode: 'dot-matrix',
        badge: 'Multi-Tool Coding',
        headline: ['Every tool switch', 'wipes your context.'],
        bullets: [
          'Morning plan in Claude Code',
          'Afternoon refactor in Cursor — blank chat',
          'Evening test run in Codex — starts over',
        ],
        tools: ['claude-code', 'cursor', 'codex'],
      },
      {
        id: 'clarity',
        label: 'Calm Workspace',
        theme: 'light',
        shaderMode: 'ascii',
        headline: ['One shared memory.', 'Zero copy-paste.'],
        screenshot: 'screenshots/web-landing-light.png',
        metric: { value: '39 ms', label: 'Local search latency' },
        cta: {
          headline: 'Free on Starter for two devices',
          command: 'vigill.dev',
          subline: 'All six AI coding tools connected in one step.',
        },
      },
    ],
  }),
};

export const DEFAULT_FORMAT_C_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'preview-format-c',
    formatId: 'F-C',
    compositionId: 'VigillFormatC-DataSlam',
    primaryTheme: 'light',
    scenes: [
      {
        id: 'slam',
        label: 'Benchmark Slam',
        theme: 'light',
        shaderMode: 'ascii',
        eyebrow: 'Public Evaluation · Zero Containers',
        headline: ['0 LLM calls on save.', '39 ms local search.'],
        metric: { value: '100%', label: 'Safe abstention (30/30)', delta: '9-language AST anchoring' },
      },
      {
        id: 'chart',
        label: 'Live Benchmarks',
        theme: 'dark',
        shaderMode: 'dot-matrix',
        headline: ['Inspect every score', 'at vigill.dev/benchmarks.'],
        screenshot: 'screenshots/web-benchmarks-light.png',
        cta: {
          headline: '82.7% LongMemEval-S · 100% safe abstention',
          command: 'vigill.dev/benchmarks',
          subline: '2,827 unseen questions across four public suites.',
        },
      },
    ],
  }),
};

export const DEFAULT_FORMAT_D_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'preview-format-d',
    formatId: 'F-D',
    compositionId: 'VigillFormatD-MarkdownTour',
    primaryTheme: 'light',
    scenes: [
      {
        id: 'notes',
        label: 'Plain Markdown Tour',
        theme: 'light',
        shaderMode: 'ascii',
        headline: ['Plain Markdown notes', 'you actually own.'],
        screenshot: 'screenshots/web-dream-light.png',
      },
    ],
  }),
};

export const DEFAULT_FORMAT_E_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'preview-format-e',
    formatId: 'F-E',
    compositionId: 'VigillFormatE-ZeroKnowledge',
    primaryTheme: 'dark',
    scenes: [
      {
        id: 'e2ee',
        label: 'Zero-Knowledge Pipeline',
        theme: 'dark',
        shaderMode: 'dot-matrix',
        headline: ['Redacted locally.', 'Encrypted before sync.'],
        screenshot: 'screenshots/web-workspace-dark.png',
      },
    ],
  }),
};

export const DEFAULT_FORMAT_F_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'preview-format-f',
    formatId: 'F-F',
    compositionId: 'VigillFormatF-LoopTake',
    platform: 'instagram',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    primaryTheme: 'dark',
    scenes: [
      {
        id: 'loop-start',
        label: 'Loop Thesis',
        theme: 'dark',
        shaderMode: 'dot-matrix',
        badge: '39 ms local search',
        headline: ['Stop repeating', 'yesterday’s fixes.'],
        screenshot: 'screenshots/web-workspace-dark.png',
        cta: {
          headline: 'One memory across six AI tools',
          command: 'vigill.dev',
          subline: 'Starter $0 forever · 2 devices',
        },
      },
    ],
  }),
};

export const DEFAULT_CAROUSEL_PROPS: CampaignCompositionProps = {
  slideIndex: 0,
  storyboard: makeBaseStoryboard({
    id: 'preview-carousel',
    formatId: 'F-D',
    compositionId: 'VigillCarouselStill',
    platform: 'threads',
    type: 'carousel',
    aspectRatio: '4:5',
    width: 1080,
    height: 1350,
    targetDurationSec: 1,
    primaryTheme: 'dark',
    slides: [
      {
        index: 0,
        theme: 'dark',
        shader: 'dot-matrix',
        eyebrow: 'Cross-Tool Context',
        headline: ['Three AI tools.', 'One amnesia bug.'],
        body: 'You plan in Claude Code, refactor in Cursor, and test in Codex — yet every session starts cold.',
        tools: ['claude-code', 'cursor', 'codex', 'antigravity', 'windsurf', 'opencode'],
        footerCta: 'Swipe for how Vigill solves it →',
      },
    ],
  }),
};

export const DEFAULT_YT_THUMB_PROPS: CampaignCompositionProps = {
  storyboard: makeBaseStoryboard({
    id: 'day01-yt-benchmarks-abstention',
    formatId: 'F-C',
    compositionId: 'VigillFormatC-DataSlam',
    platform: 'youtube',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    primaryTheme: 'dark',
    productViews: ['screenshots/web-benchmarks-light.png'],
  }),
};
