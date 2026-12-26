#!/usr/bin/env node
/**
 * Vigill Studio v2 — Parallel Multi-Tab Deterministic Motion Graphics Renderer.
 *
 * Opens N parallel CDP pages inside one headless Chromium instance sharing the
 * exact production WebGL shaders (cloud/src/components/shaders/vigillShaders.js),
 * renders interleaved 30 fps frames into an ordered temp directory, encodes
 * universal mobile/social H.264 High@L4.1 (BT.709, avc1, AAC-LC, +faststart)
 * via imageio-ffmpeg's libx264, builds a 3x2 visual QA contact sheet, and prints
 * ffprobe + MP4 atom verification.
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const FONTS_DIR = path.join(REPO_ROOT, 'cloud/public/fonts');
const SHADERS_DIR = path.join(REPO_ROOT, 'cloud/src/components/shaders');
const VENV_PYTHON = '/home/rajeevchourey/.local/share/vigill-studio-venv/bin/python';

const CHROME_CANDIDATES = [
  '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  '/home/rajeevchourey/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
];

function checkEncoder(ffmpegBin, name) {
  const res = spawnSync(ffmpegBin, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  return res.status === 0 && new RegExp(`\\b${name}\\b`).test(res.stdout);
}

function resolveFfmpeg() {
  if (process.env.VIGILL_FFMPEG && fs.existsSync(process.env.VIGILL_FFMPEG)) {
    return { bin: process.env.VIGILL_FFMPEG, hasLibx264: checkEncoder(process.env.VIGILL_FFMPEG, 'libx264') };
  }
  if (fs.existsSync(VENV_PYTHON)) {
    const res = spawnSync(VENV_PYTHON, ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' });
    const candidate = res.status === 0 ? res.stdout.trim() : '';
    if (candidate && fs.existsSync(candidate)) {
      return { bin: candidate, hasLibx264: checkEncoder(candidate, 'libx264') };
    }
  }
  return { bin: 'ffmpeg', hasLibx264: checkEncoder('ffmpeg', 'libx264') };
}

function parseArgs(argv) {
  const out = { fps: 30, width: 1080, height: 1920, concurrency: 2 };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) out[k.slice(2)] = argv[++i];
  }
  out.fps = Number(out.fps);
  out.width = Number(out.width);
  out.height = Number(out.height);
  out.concurrency = Math.max(1, Math.min(6, Number(out.concurrency) || 2));
  if (!out.html || !out.audio || !out.timings || !out.out) {
    throw new Error('Usage: render.mjs --html <file> --audio <wav> --timings <json> --out <mp4> [--assets-dir <dir>] [--resume-dir <dir>] [--qa-sheet <png>] [--width 1080] [--height 1920] [--fps 30] [--concurrency 2]');
  }
  return out;
}

function contentTypeFor(p) {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.woff2')) return 'font/woff2';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.js') || p.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

function startStaticServer(htmlPath, assetsDir = null) {
  const htmlAbs = path.resolve(htmlPath);
  const htmlDir = path.dirname(htmlAbs);
  const assetsAbs = assetsDir ? path.resolve(assetsDir) : null;
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    let filePath = null;
    if (urlPath.startsWith('/fonts/')) {
      filePath = path.join(FONTS_DIR, path.basename(urlPath));
    } else if (urlPath.startsWith('/shaders/')) {
      filePath = path.join(SHADERS_DIR, path.basename(urlPath));
    } else if (assetsAbs && urlPath.startsWith('/kit-assets/')) {
      const rel = urlPath.slice('/kit-assets/'.length);
      const candidate = path.resolve(assetsAbs, rel);
      if (candidate.startsWith(assetsAbs + path.sep) || candidate === assetsAbs) {
        filePath = candidate;
      }
    } else if (urlPath === '/' || urlPath === '/reel.html') {
      filePath = htmlAbs;
    } else {
      const candidate = path.resolve(htmlDir, '.' + urlPath);
      if (candidate.startsWith(htmlDir)) filePath = candidate;
    }
    if (!filePath || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentTypeFor(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/reel.html` });
    });
  });
}

function launchChrome(width, height) {
  const bin = CHROME_CANDIDATES.find((c) => fs.existsSync(c));
  if (!bin) throw new Error('Playwright Chromium not found');
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader-webgl',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--hide-scrollbars',
    '--mute-audio',
    `--window-size=${width},${height}`,
    '--force-device-scale-factor=1',
    '--remote-debugging-port=0',
    'about:blank',
  ];
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error(`Chrome startup timed out:\n${stderrBuf}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ proc, port: new URL(m[1]).port });
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}):\n${stderrBuf}`));
    });
  });
}

async function openPageCdp(port, createNew = false) {
  let wsUrl;
  if (createNew) {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    const target = await res.json();
    wsUrl = target.webSocketDebuggerUrl;
  } else {
    const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await listRes.json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('No page target in Chromium');
    wsUrl = page.webSocketDebuggerUrl;
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.error.message}`));
      else resolve(msg.result);
    }
  });
  ws.addEventListener('close', () => {
    for (const [, { reject, timer }] of pending) {
      clearTimeout(timer);
      reject(new Error('CDP WebSocket closed'));
    }
    pending.clear();
  });

  const send = (method, params = {}, timeoutMs = 20000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`CDP timeout after ${timeoutMs}ms on ${method}`));
        }
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });

  return { ws, send };
}

async function initTab(port, createNew, url, width, height, timings, logMeta = false) {
  const tab = await openPageCdp(port, createNew);
  await tab.send('Page.enable');
  await tab.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await tab.send('Page.navigate', { url });
  for (let i = 0; i < 80; i++) {
    const ready = await tab.send('Runtime.evaluate', {
      expression: 'document.readyState === "complete" && typeof window.__initReel === "function" && window.__shaderReady === true',
      returnByValue: true,
    });
    if (ready?.result?.value) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  const shaderCheck = await tab.send('Runtime.evaluate', {
    expression: 'window.__shaderStatus || { ok: false, webgl: false, error: "missing __shaderStatus" }',
    returnByValue: true,
  });
  const shaderStatus = shaderCheck?.result?.value || {};
  if (logMeta) {
    const fontCheck = await tab.send('Runtime.evaluate', {
      expression: 'document.fonts.ready.then(() => [...document.fonts].filter(f => f.status === "loaded").map(f => f.family))',
      awaitPromise: true,
      returnByValue: true,
    });
    console.log('Loaded fonts:', [...new Set(fontCheck?.result?.value || [])]);
    console.log('Shader status:', JSON.stringify(shaderStatus));
  }
  if (!shaderStatus.ok || !shaderStatus.webgl || !shaderStatus.hasAtlas) {
    throw new Error(`WebGL shader failed to initialize cleanly: ${JSON.stringify(shaderStatus)}`);
  }
  await tab.send('Runtime.evaluate', {
    expression: `window.__initReel(${JSON.stringify(timings)})`,
  });
  return tab;
}

async function main() {
  const args = parseArgs(process.argv);
  const timings = JSON.parse(fs.readFileSync(args.timings, 'utf8'));
  const totalFrames = Math.floor(timings.durationSec * args.fps);
  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });

  const { bin: ffmpegBin, hasLibx264 } = resolveFfmpeg();
  console.log(`FFmpeg: ${ffmpegBin} (libx264=${hasLibx264}, concurrency=${args.concurrency})`);

  const resumeMode = Boolean(args['resume-dir']);
  const framesDir = resumeMode
    ? path.resolve(args['resume-dir'])
    : fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-frames-'));
  fs.mkdirSync(framesDir, { recursive: true });
  const { server, url } = await startStaticServer(args.html, args['assets-dir'] || null);
  const { proc: chrome, port } = await launchChrome(args.width, args.height);

  try {
    const tabs = [];
    for (let i = 0; i < args.concurrency; i++) {
      tabs.push(await initTab(port, i > 0, url, args.width, args.height, timings, i === 0));
    }

    const pendingFrames = [];
    let skipped = 0;
    for (let f = 0; f < totalFrames; f++) {
      const fname = path.join(framesDir, `frame_${String(f).padStart(5, '0')}.jpg`);
      if (resumeMode && fs.existsSync(fname) && fs.statSync(fname).size > 1000) {
        skipped += 1;
      } else {
        pendingFrames.push(f);
      }
    }
    if (skipped > 0) {
      console.log(`Resuming: skipped ${skipped}/${totalFrames} existing frames, rendering ${pendingFrames.length} remaining`);
    }

    let rendered = skipped;
    const t0 = Date.now();
    await Promise.all(
      tabs.map(async (initialTab, workerIdx) => {
        let tab = initialTab;
        for (let idx = workerIdx; idx < pendingFrames.length; idx += args.concurrency) {
          const f = pendingFrames[idx];
          const t = f / args.fps;
          const fname = path.join(framesDir, `frame_${String(f).padStart(5, '0')}.jpg`);
          let ok = false;
          for (let attempt = 1; attempt <= 2; attempt++) {
            try {
              await tab.send('Runtime.evaluate', {
                expression: `window.__renderAt(${t.toFixed(4)})`,
              });
              const shot = await tab.send('Page.captureScreenshot', { format: 'jpeg', quality: 96 });
              fs.writeFileSync(fname, Buffer.from(shot.data, 'base64'));
              ok = true;
              break;
            } catch (err) {
              console.warn(`Worker ${workerIdx} frame ${f} attempt ${attempt} failed: ${err.message}`);
              try { tab.ws.close(); } catch {}
              if (attempt < 2) {
                tab = await initTab(port, true, url, args.width, args.height, timings, false);
              } else {
                throw err;
              }
            }
          }
          if (ok) {
            rendered += 1;
            if (rendered % 90 === 0 || rendered === totalFrames || (!resumeMode && rendered % 90 === 0) || (pendingFrames.length <= 120 && (rendered - skipped) % 15 === 0)) {
              console.log(`Rendered ${rendered}/${totalFrames} frames (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
            }
          }
        }
        try { tab.ws.close(); } catch {}
      })
    );
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }

  let encodeOk = false;
  try {
    const videoCodecArgs = hasLibx264
      ? [
          '-c:v', 'libx264',
          '-profile:v', 'high',
          '-level:v', '4.1',
          '-preset', 'medium',
          '-crf', '18',
          '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
          '-colorspace', 'bt709',
          '-color_primaries', 'bt709',
          '-color_trc', 'bt709',
          '-color_range', 'tv',
          '-g', String(args.fps * 2),
          '-keyint_min', String(args.fps * 2),
          '-bf', '2',
          '-tag:v', 'avc1',
        ]
      : [
          '-c:v', 'libopenh264',
          '-b:v', '8M',
          '-maxrate', '10M',
          '-bufsize', '16M',
          '-pix_fmt', 'yuv420p',
          '-g', String(args.fps * 2),
          '-tag:v', 'avc1',
        ];

    const ffArgs = [
      '-y', '-hide_banner', '-loglevel', 'warning',
      '-framerate', String(args.fps),
      '-i', path.join(framesDir, 'frame_%05d.jpg'),
      '-i', args.audio,
      '-map', '0:v:0',
      '-map', '1:a:0',
      ...videoCodecArgs,
      '-c:a', 'aac',
      '-profile:a', 'aac_low',
      '-b:a', '192k',
      '-ar', '48000',
      '-ac', '2',
      '-movflags', '+faststart',
      '-shortest',
      args.out,
    ];
    const enc = spawnSync(ffmpegBin, ffArgs, { encoding: 'utf8' });
    if (enc.status !== 0) {
      throw new Error(`ffmpeg encode failed (${enc.status}):\n${enc.stderr}`);
    }
    encodeOk = true;
  } finally {
    if (!resumeMode || encodeOk) {
      fs.rmSync(framesDir, { recursive: true, force: true });
    } else {
      console.warn(`Preserved resume frames at: ${framesDir}`);
    }
  }

  // Generate 3x2 visual QA contact sheet (aspect-aware for portrait or landscape)
  if (args['qa-sheet']) {
    const c = timings.sceneCuts || [0, 3, 7, 12, 16];
    const dur = timings.durationSec;
    const clamp = (t) => Math.max(0.2, Math.min(dur - 0.3, t));
    const sampleTimes = [
      clamp(0.9),
      clamp((c[1] ?? dur * 0.18) + 1.5),
      clamp((c[2] ?? dur * 0.36) + 1.8),
      clamp((c[3] ?? dur * 0.56) + 1.8),
      clamp((c[4] ?? dur * 0.76) + 1.6),
      clamp(dur - 0.8),
    ];
    const isLandscape = args.width >= args.height;
    const tileW = isLandscape ? 640 : 360;
    const tileH = isLandscape ? 360 : 640;
    const splitLabels = sampleTimes.map((_, i) => `[s${i}]`).join('');
    const stackInputs = sampleTimes.map((_, i) => `[v${i}]`).join('');
    const fc = `[0:v]split=${sampleTimes.length}${splitLabels};` +
      sampleTimes.map((ts, i) => `[s${i}]trim=start=${ts.toFixed(2)}:duration=0.1,setpts=PTS-STARTPTS,scale=${tileW}:${tileH}[v${i}]`).join(';') +
      `;${stackInputs}xstack=inputs=6:layout=0_0|${tileW}_0|${tileW * 2}_0|0_${tileH}|${tileW}_${tileH}|${tileW * 2}_${tileH}[grid]`;
    const r = spawnSync(ffmpegBin, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', args.out,
      '-filter_complex', fc,
      '-map', '[grid]',
      '-frames:v', '1',
      args['qa-sheet'],
    ], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.warn('QA sheet warning:', r.stderr);
    } else {
      console.log('Saved QA contact sheet:', args['qa-sheet']);
    }
  }

  // Report ffprobe summary
  const probe = spawnSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration,size,bit_rate:stream=codec_name,profile,level,codec_tag_string,width,height,pix_fmt,color_space,color_range,r_frame_rate,sample_rate,channels',
    '-of', 'compact',
    args.out,
  ], { encoding: 'utf8' });
  console.log('=== FFPROBE ===\n' + probe.stdout.trim());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
