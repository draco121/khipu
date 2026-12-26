#!/usr/bin/env node
/**
 * Vigill Studio — Deterministic Frame-by-Frame Motion Graphics Renderer.
 *
 * Uses Playwright's installed Chromium over raw CDP WebSocket (zero npm deps),
 * pipes exact 30 fps PNG frames directly into FFmpeg (libopenh264 + AAC),
 * generates a 3x2 visual QA contact sheet, and prints ffprobe metrics.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const FONTS_DIR = path.join(REPO_ROOT, 'cloud/public/fonts');
const SHADERS_DIR = path.join(REPO_ROOT, 'cloud/src/components/shaders');

const VENV_PYTHON = '/home/rajeevchourey/.local/share/vigill-studio-venv/bin/python';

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

function checkEncoder(ffmpegBin, name) {
  const res = spawnSync(ffmpegBin, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  return res.status === 0 && new RegExp(`\\b${name}\\b`).test(res.stdout);
}

const CHROME_CANDIDATES = [
  '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  '/home/rajeevchourey/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
];

function parseArgs(argv) {
  const out = { fps: 30, width: 1080, height: 1920 };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) out[k.slice(2)] = argv[++i];
  }
  out.fps = Number(out.fps);
  out.width = Number(out.width);
  out.height = Number(out.height);
  if (!out.html || !out.audio || !out.timings || !out.out) {
    throw new Error('Usage: render.mjs --html <file> --audio <wav> --timings <json> --out <mp4> [--qa-sheet <png>] [--fps 30]');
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

function startStaticServer(htmlPath) {
  const htmlAbs = path.resolve(htmlPath);
  const htmlDir = path.dirname(htmlAbs);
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
        const port = new URL(m[1]).port;
        resolve({ proc, port });
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}):\n${stderrBuf}`));
    });
  });
}

async function connectCdp(port) {
  const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await listRes.json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('No page target in Chromium');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.error.message}`));
      else resolve(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  return { ws, send };
}

async function main() {
  const args = parseArgs(process.argv);
  const timings = JSON.parse(fs.readFileSync(args.timings, 'utf8'));
  const totalFrames = Math.floor(timings.durationSec * args.fps);
  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });

  const { server, url } = await startStaticServer(args.html);
  const { proc: chrome, port } = await launchChrome(args.width, args.height);

  try {
    const { ws, send } = await connectCdp(port);
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: args.width,
      height: args.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await send('Page.navigate', { url });
    // Wait for fonts, WebGL shader & DOM ready
    for (let i = 0; i < 80; i++) {
      const ready = await send('Runtime.evaluate', {
        expression: 'document.readyState === "complete" && typeof window.__initReel === "function" && window.__shaderReady === true',
        returnByValue: true,
      });
      if (ready?.result?.value) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    const fontCheck = await send('Runtime.evaluate', {
      expression: 'document.fonts.ready.then(() => [...document.fonts].filter(f => f.status === "loaded").map(f => f.family))',
      awaitPromise: true,
      returnByValue: true,
    });
    console.log('Loaded fonts:', [...new Set(fontCheck?.result?.value || [])]);

    const shaderCheck = await send('Runtime.evaluate', {
      expression: 'window.__shaderStatus || { ok: false, webgl: false, error: "missing __shaderStatus" }',
      returnByValue: true,
    });
    const shaderStatus = shaderCheck?.result?.value || {};
    console.log('Shader status:', JSON.stringify(shaderStatus));
    if (!shaderStatus.ok || !shaderStatus.webgl || !shaderStatus.hasAtlas) {
      throw new Error(`WebGL shader failed to initialize cleanly: ${JSON.stringify(shaderStatus)}`);
    }

    await send('Runtime.evaluate', {
      expression: `window.__initReel(${JSON.stringify(timings)})`,
    });

    const { bin: ffmpegBin, hasLibx264 } = resolveFfmpeg();
    console.log(`FFmpeg: ${ffmpegBin} (libx264=${hasLibx264})`);

    // Universal mobile/social H.264 encode (High@L4.1 BT.709 + AAC-LC + faststart)
    const videoCodecArgs = hasLibx264
      ? [
          '-c:v', 'libx264',
          '-profile:v', 'high',
          '-level:v', '4.1',
          '-preset', 'medium',
          '-crf', '18',
          '-pix_fmt', 'yuv420p',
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
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(args.fps),
      '-i', '-',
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
    const ff = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'inherit', 'pipe'] });
    let ffErr = '';
    ff.stderr.on('data', (d) => { ffErr += d.toString(); });

    let ffClosed = false;
    ff.stdin.on('error', (err) => {
      if (err.code === 'EPIPE') ffClosed = true;
      else throw err;
    });
    ff.on('close', () => { ffClosed = true; });

    const t0 = Date.now();
    for (let f = 0; f < totalFrames; f++) {
      if (ffClosed) break;
      const t = f / args.fps;
      await send('Runtime.evaluate', {
        expression: `window.__renderAt(${t.toFixed(4)})`,
      });
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 96 });
      const buf = Buffer.from(shot.data, 'base64');
      if (!ffClosed && !ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if ((f + 1) % 90 === 0 || f + 1 === totalFrames) {
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`Rendered ${f + 1}/${totalFrames} frames (${elapsed}s)`);
      }
    }
    ff.stdin.end();
    const exitCode = await new Promise((res) => ff.on('close', res));
    if (exitCode !== 0) {
      throw new Error(`ffmpeg failed (${exitCode}):\n${ffErr}`);
    }
    ws.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }

  // Generate 3x2 visual QA contact sheet
  if (args['qa-sheet']) {
    const c = timings.sceneCuts || [0, 4, 9, 14, 19];
    const dur = timings.durationSec;
    const sampleTimes = [
      Math.min(dur - 0.5, c[0] + 1.8),
      Math.min(dur - 0.5, (c[1] || 4) + 2.6),
      Math.min(dur - 0.5, (c[2] || 9) + 2.6),
      Math.min(dur - 0.5, (c[3] || 14) + 2.5),
      Math.min(dur - 0.5, (c[3] || 14) + 3.4),
      Math.max(0.2, dur - 0.6),
    ];
    const filterSelect = sampleTimes
      .map((ts, idx) => `trim=start=${ts.toFixed(2)}:duration=0.05,setpts=PTS-STARTPTS,scale=360:640[v${idx}]`)
      .join(';');
    const splitLabels = sampleTimes.map((_, i) => `[s${i}]`).join('');
    const stackInputs = sampleTimes.map((_, i) => `[v${i}]`).join('');
    const fc = `[0:v]split=${sampleTimes.length}${splitLabels};` +
      sampleTimes.map((ts, i) => `[s${i}]trim=start=${ts.toFixed(2)}:duration=0.1,setpts=PTS-STARTPTS,scale=360:640[v${i}]`).join(';') +
      `;${stackInputs}xstack=inputs=6:layout=0_0|360_0|720_0|0_640|360_640|720_640[grid]`;
    const r = spawnSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', args.out,
      '-filter_complex', fc,
      '-map', '[grid]',
      '-frames:v', '1',
      args['qa-sheet'],
    ], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.warn('QA sheet generation warning:', r.stderr);
    } else {
      console.log('Saved QA contact sheet:', args['qa-sheet']);
    }
  }

  // Report ffprobe summary
  const probe = spawnSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels',
    '-of', 'compact',
    args.out,
  ], { encoding: 'utf8' });
  console.log('=== FFPROBE ===\n' + probe.stdout.trim());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
