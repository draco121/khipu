#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const PYTHON_BIN = '/home/rajeevchourey/.local/share/vigill-studio-venv/bin/python';
const CHROME_BIN = '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

function parseArgs(argv) {
  const opts = {
    storyboard: null,
    outDir: null,
    skipTts: false,
    skipRender: false,
    thumb: false,
    thumbOnly: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--storyboard' && argv[i + 1]) opts.storyboard = argv[++i];
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = argv[++i];
    else if (a === '--skip-tts') opts.skipTts = true;
    else if (a === '--skip-render') opts.skipRender = true;
    else if (a === '--thumb') opts.thumb = true;
    else if (a === '--thumb-only') {
      opts.thumb = true;
      opts.thumbOnly = true;
    }
  }
  return opts;
}

function runOrThrow(cmd, args, cwd, label) {
  console.log(`==> [${label}] ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { cwd, stdio: 'inherit', encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`${label} failed with exit code ${res.status}`);
  }
}

function formatSrtTime(ms) {
  const clamped = Math.max(0, Math.round(ms));
  const hrs = Math.floor(clamped / 3600000);
  const mins = Math.floor((clamped % 3600000) / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const millis = clamped % 1000;
  return (
    String(hrs).padStart(2, '0') +
    ':' +
    String(mins).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    ',' +
    String(millis).padStart(3, '0')
  );
}

function writeSrtFromWords(words, outSrtPath) {
  if (!Array.isArray(words) || words.length === 0) return;
  const lines = [];
  const chunkSize = 6;
  let idx = 1;
  for (let i = 0; i < words.length; i += chunkSize) {
    const chunk = words.slice(i, i + chunkSize);
    const start = formatSrtTime(chunk[0].startMs);
    const end = formatSrtTime(chunk[chunk.length - 1].endMs + 140);
    lines.push(`${idx}`);
    lines.push(`${start} --> ${end}`);
    lines.push(chunk.map((w) => w.word).join(' '));
    lines.push('');
    idx++;
  }
  fs.writeFileSync(outSrtPath, lines.join('\n'), 'utf8');
}

function buildContactSheet(inputs, outPath, tileSize = '540:-1', layout = '2x2') {
  if (inputs.length === 0) return;
  const filter = `concat=n=${inputs.length}:v=1:a=0,scale=${tileSize},tile=${layout}`;
  const args = ['-y', '-v', 'error'];
  for (const inp of inputs) {
    args.push('-i', inp);
  }
  args.push('-filter_complex', filter, '-frames:v', '1', outPath);
  runOrThrow('ffmpeg', args, process.cwd(), 'QA contact sheet');
}

function buildVideoQaSheet(mp4Path, outSheetPath, durationSec, isVertical) {
  const cols = 3;
  const rows = 2;
  const totalTiles = cols * rows;
  const step = Math.max(0.5, durationSec / (totalTiles + 0.5));
  const tmpTiles = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-qa-'));
  try {
    const tilePaths = [];
    for (let i = 0; i < totalTiles; i++) {
      const t = Math.min(Math.max(0.05, i * step + 0.2), Math.max(0.2, durationSec - 0.15));
      const tilePath = path.join(tmpTiles, `tile_${i}.png`);
      runOrThrow(
        'ffmpeg',
        ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', mp4Path, '-frames:v', '1', tilePath],
        process.cwd(),
        `extract QA frame ${i + 1}`
      );
      tilePaths.push(tilePath);
    }
    buildContactSheet(
      tilePaths,
      outSheetPath,
      isVertical ? '420:-1' : '640:-1',
      `${cols}x${rows}`
    );
  } finally {
    fs.rmSync(tmpTiles, { recursive: true, force: true });
  }
}

function main() {
  const opts = parseArgs(process.argv);
  if (!opts.storyboard) {
    console.error('Usage: render-asset.mjs --storyboard <path/to/storyboard.json> [--out-dir <dir>]');
    process.exit(2);
  }

  const studioDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const repoRoot = path.resolve(studioDir, '..', '..');
  const storyboardPath = path.resolve(opts.storyboard);
  const validatorPath = path.join(studioDir, 'scripts', 'validate-storyboard.mjs');

  // 1. Validate storyboard gate first
  runOrThrow('node', [validatorPath, '--file', storyboardPath], studioDir, 'validate-storyboard');

  const storyboard = JSON.parse(fs.readFileSync(storyboardPath, 'utf8'));
  const dayTag = `day${String(storyboard.day).padStart(2, '0')}`;
  const outDir = opts.outDir
    ? path.resolve(opts.outDir)
    : path.join(repoRoot, 'marketing', 'videos', dayTag);
  fs.mkdirSync(outDir, { recursive: true });

  const isCarousel = storyboard.type === 'carousel' || storyboard.compositionId === 'VigillCarouselStill';
  const tmpPropsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-props-'));

  try {
    if (isCarousel) {
      const slides = storyboard.slides || [];
      const slideOutputs = [];
      for (let i = 0; i < slides.length; i++) {
        const slideOut = path.join(outDir, `${storyboard.id}-slide-${String(i + 1).padStart(2, '0')}.png`);
        const propsPath = path.join(tmpPropsDir, `props-slide-${i}.json`);
        fs.writeFileSync(
          propsPath,
          JSON.stringify({ storyboard, slideIndex: i }),
          'utf8'
        );
        if (!opts.skipRender) {
          const args = [
            'remotion',
            'still',
            'src/index.ts',
            storyboard.compositionId,
            slideOut,
            '--frame=0',
            `--props=${propsPath}`,
            '--chrome-mode=chrome-for-testing',
            '--gl=angle',
          ];
          if (fs.existsSync(CHROME_BIN)) {
            args.push(`--browser-executable=${CHROME_BIN}`);
          }
          runOrThrow('npx', args, studioDir, `render slide ${i + 1}/${slides.length}`);
        }
        slideOutputs.push(slideOut);
      }
      const qaSheet = path.join(outDir, `${storyboard.id}-qa-sheet.png`);
      if (!opts.skipRender && slideOutputs.length > 0) {
        const cols = slideOutputs.length <= 2 ? slideOutputs.length : 2;
        const rows = Math.ceil(slideOutputs.length / cols);
        buildContactSheet(slideOutputs, qaSheet, '540:-1', `${cols}x${rows}`);
      }
      const manifest = {
        id: storyboard.id,
        type: 'carousel',
        slides: slideOutputs,
        qaSheet,
        utmUrl: storyboard.copy.utmUrl,
      };
      fs.writeFileSync(
        path.join(outDir, `${storyboard.id}-manifest.json`),
        JSON.stringify(manifest, null, 2),
        'utf8'
      );
      console.log(`Carousel rendered: ${slideOutputs.length} slides -> ${outDir}`);
      return;
    }

    const shouldRenderThumb =
      opts.thumb ||
      (String(storyboard.platform || '').toLowerCase() === 'youtube' &&
        storyboard.aspectRatio === '16:9');
    const thumbOut = path.join(outDir, `${storyboard.id}-thumb.png`);

    if (opts.thumbOnly) {
      const propsPath = path.join(tmpPropsDir, 'props-thumb.json');
      fs.writeFileSync(propsPath, JSON.stringify({ storyboard }), 'utf8');
      const thumbArgs = [
        'remotion',
        'still',
        'src/index.ts',
        'VigillYoutubeThumb-16x9',
        thumbOut,
        '--frame=0',
        `--props=${propsPath}`,
        '--chrome-mode=chrome-for-testing',
        '--gl=angle',
      ];
      if (fs.existsSync(CHROME_BIN)) {
        thumbArgs.push(`--browser-executable=${CHROME_BIN}`);
      }
      runOrThrow('npx', thumbArgs, studioDir, 'render youtube thumbnail');
      const sz = fs.statSync(thumbOut).size;
      if (sz >= 2 * 1024 * 1024) {
        throw new Error(`YouTube thumbnail exceeds 2 MB limit: ${sz} bytes`);
      }
      console.log(`Thumbnail rendered: ${thumbOut} (${Math.round(sz / 1024)} KB)`);
      return;
    }

    // Video workflow: ElevenLabs TTS -> public/audio -> Remotion render -> master-and-verify -> QA sheet
    const audioOut = path.join(outDir, `${storyboard.id}-audio.wav`);
    const timingsOut = path.join(outDir, `${storyboard.id}-timings.json`);
    const publicAudioName = `audio/${storyboard.id}.wav`;
    const publicAudioPath = path.join(studioDir, 'public', publicAudioName);
    fs.mkdirSync(path.dirname(publicAudioPath), { recursive: true });

    if (!opts.skipTts) {
      const ttsScript = path.join(repoRoot, 'marketing', 'studio', 'tts.py');
      const ttsArgs = [
        ttsScript,
        '--text',
        storyboard.voiceover.script,
        '--out-audio',
        audioOut,
        '--out-timings',
        timingsOut,
        '--voice',
        storyboard.voiceover.voiceId || 'CwhRBWXzGAHq8TQ4Fs17',
        '--model',
        storyboard.voiceover.modelId || 'eleven_multilingual_v2',
      ];
      if (Array.isArray(storyboard.voiceover.sentences) && storyboard.voiceover.sentences.length > 0) {
        ttsArgs.push('--sentences-json', JSON.stringify(storyboard.voiceover.sentences));
      }
      if (storyboard.voiceover.sfxSpec) {
        ttsArgs.push('--sfx-spec', JSON.stringify(storyboard.voiceover.sfxSpec));
      }
      runOrThrow(PYTHON_BIN, ttsArgs, repoRoot, 'ElevenLabs tts.py');
    }

    if (!fs.existsSync(audioOut) || !fs.existsSync(timingsOut)) {
      throw new Error(`Missing audio or timings output: ${audioOut} / ${timingsOut}`);
    }
    fs.copyFileSync(audioOut, publicAudioPath);

    const timings = JSON.parse(fs.readFileSync(timingsOut, 'utf8'));
    if (storyboard.copy?.generateSrt !== false) {
      const srtPath = path.join(outDir, `${storyboard.id}-captions.srt`);
      writeSrtFromWords(timings.words, srtPath);
    }

    const rawMp4 = path.join(outDir, `${storyboard.id}-raw.mp4`);
    const finalMp4 = path.join(outDir, `${storyboard.id}.mp4`);
    const qaSheet = path.join(outDir, `${storyboard.id}-qa-sheet.png`);

    if (!opts.skipRender) {
      const propsPath = path.join(tmpPropsDir, 'props-video.json');
      fs.writeFileSync(
        propsPath,
        JSON.stringify({ storyboard, timings, audioFile: publicAudioName }),
        'utf8'
      );
      const renderArgs = [
        'remotion',
        'render',
        'src/index.ts',
        storyboard.compositionId,
        rawMp4,
        `--props=${propsPath}`,
        '--concurrency=2',
        '--chrome-mode=chrome-for-testing',
        '--gl=angle',
      ];
      if (fs.existsSync(CHROME_BIN)) {
        renderArgs.push(`--browser-executable=${CHROME_BIN}`);
      }
      runOrThrow('npx', renderArgs, studioDir, 'remotion render');

      const masterScript = path.join(studioDir, 'scripts', 'master-and-verify.py');
      runOrThrow(
        PYTHON_BIN,
        [
          masterScript,
          '--composition',
          storyboard.compositionId,
          '--raw',
          rawMp4,
          '--out',
          finalMp4,
          '--props',
          propsPath,
        ],
        studioDir,
        'master-and-verify.py'
      );

      if (fs.existsSync(rawMp4)) {
        fs.unlinkSync(rawMp4);
      }

      buildVideoQaSheet(
        finalMp4,
        qaSheet,
        timings.durationSec || storyboard.targetDurationSec,
        storyboard.height > storyboard.width
      );

      if (shouldRenderThumb) {
        const thumbPropsPath = path.join(tmpPropsDir, 'props-thumb.json');
        fs.writeFileSync(thumbPropsPath, JSON.stringify({ storyboard }), 'utf8');
        const thumbArgs = [
          'remotion',
          'still',
          'src/index.ts',
          'VigillYoutubeThumb-16x9',
          thumbOut,
          '--frame=0',
          `--props=${thumbPropsPath}`,
          '--chrome-mode=chrome-for-testing',
          '--gl=angle',
        ];
        if (fs.existsSync(CHROME_BIN)) {
          thumbArgs.push(`--browser-executable=${CHROME_BIN}`);
        }
        runOrThrow('npx', thumbArgs, studioDir, 'render youtube thumbnail');
        const thumbSize = fs.statSync(thumbOut).size;
        if (thumbSize >= 2 * 1024 * 1024) {
          throw new Error(`YouTube thumbnail exceeds 2 MB limit: ${thumbSize} bytes`);
        }
      }
    }

    const manifest = {
      id: storyboard.id,
      type: 'video',
      compositionId: storyboard.compositionId,
      audio: audioOut,
      timings: timingsOut,
      video: finalMp4,
      qaSheet,
      ...(shouldRenderThumb ? { thumbnail: thumbOut } : {}),
      durationSec: timings.durationSec,
      utmUrl: storyboard.copy.utmUrl,
    };
    fs.writeFileSync(
      path.join(outDir, `${storyboard.id}-manifest.json`),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
    console.log(`Video rendered & verified: ${finalMp4}`);
  } finally {
    fs.rmSync(tmpPropsDir, { recursive: true, force: true });
  }
}

main();
