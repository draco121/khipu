#!/usr/bin/env node
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const DEFAULT_CHROME_USER_DATA_DIR =
  '/home/rajeevchourey/.var/app/com.google.Chrome/config/google-chrome';

export const CHANNEL_ORIGIN_MATCHERS = {
  instagram: (u) => u.hostname === 'instagram.com' || u.hostname.endsWith('.instagram.com'),
  threads: (u) =>
    u.hostname === 'threads.com' ||
    u.hostname.endsWith('.threads.com') ||
    u.hostname === 'threads.net' ||
    u.hostname.endsWith('.threads.net'),
  x: (u) =>
    u.hostname === 'x.com' ||
    u.hostname.endsWith('.x.com') ||
    u.hostname === 'twitter.com' ||
    u.hostname.endsWith('.twitter.com'),
  reddit: (u) => u.hostname === 'reddit.com' || u.hostname.endsWith('.reddit.com'),
  youtube: (u) => u.hostname === 'youtube.com' || u.hostname.endsWith('.youtube.com'),
  producthunt: (u) => u.hostname === 'producthunt.com' || u.hostname.endsWith('.producthunt.com'),
};

function buildChildEnv() {
  const extraPaths = [
    '/home/rajeevchourey/.local/share/node/bin',
    '/home/rajeevchourey/.local/bin',
  ];
  const currentPath = process.env.PATH || '/usr/local/bin:/usr/bin:/bin';
  const parts = currentPath.split(':');
  for (const p of extraPaths.reverse()) {
    if (!parts.includes(p)) parts.unshift(p);
  }
  return { ...process.env, PATH: parts.join(':') };
}

export class StdioMcpClient {
  constructor(options = {}) {
    this.command = options.command || 'npx';
    this.args = options.args || [
      '-y',
      'chrome-devtools-mcp@latest',
      '--autoConnect',
      `--userDataDir=${options.userDataDir || DEFAULT_CHROME_USER_DATA_DIR}`,
      '--allow-unrestricted-paths',
    ];
    this.timeoutMs = options.timeoutMs || 45000;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderrLog = '';
    this.closed = false;
  }

  async connect() {
    if (this.proc) return;
    this.proc = spawn(this.command, this.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: buildChildEnv(),
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this.#onStdoutData(chunk));

    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => {
      this.stderrLog = (this.stderrLog + chunk).slice(-4096);
    });

    this.proc.on('error', (err) => {
      this.#rejectAll(new Error(`Chrome DevTools MCP spawn error: ${err.message}`));
    });

    this.proc.on('exit', (code, signal) => {
      this.closed = true;
      this.#rejectAll(
        new Error(
          `Chrome DevTools MCP exited (code=${code}, signal=${signal})${
            this.stderrLog ? `: ${this.stderrLog.trim()}` : ''
          }`
        )
      );
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'vigill-campaign-publisher', version: '1.0.0' },
    });
    this.notify('notifications/initialized', {});
  }

  #onStdoutData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          entry.resolve(msg.result);
        }
      }
    }
  }

  #rejectAll(err) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  notify(method, params = {}) {
    if (!this.proc || this.closed) return;
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n';
    this.proc.stdin.write(payload);
  }

  request(method, params = {}, timeoutMs = this.timeoutMs) {
    if (!this.proc || this.closed) {
      return Promise.reject(new Error('MCP client is not connected'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
      this.proc.stdin.write(payload);
    });
  }

  async callTool(name, args = {}, timeoutMs = this.timeoutMs) {
    const result = await this.request('tools/call', { name, arguments: args }, timeoutMs);
    if (result?.isError) {
      const text = extractToolText(result);
      throw new Error(text || `MCP tool ${name} returned error`);
    }
    return result;
  }

  async close() {
    if (!this.proc) return;
    this.closed = true;
    this.#rejectAll(new Error('MCP client closed'));
    try {
      this.proc.stdin.end();
      this.proc.kill('SIGTERM');
    } catch {
      // ignore
    }
    this.proc = null;
  }
}

export function extractToolText(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  if (Array.isArray(result.content)) {
    return result.content
      .map((c) => (typeof c?.text === 'string' ? c.text : JSON.stringify(c)))
      .join('\n');
  }
  return JSON.stringify(result);
}

export function parseListPagesResponse(result) {
  if (Array.isArray(result?.pages)) {
    return result.pages
      .map((p) => ({
        pageId: Number(p.pageId ?? p.id ?? p.index),
        url: String(p.url || ''),
        selected: Boolean(p.selected),
      }))
      .filter((p) => Number.isFinite(p.pageId) && p.url);
  }

  const text = extractToolText(result);
  const pages = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^(\d+)\s*:\s*(https?:\/\/\S+)(.*)$/i);
    if (m) {
      pages.push({
        pageId: Number(m[1]),
        url: m[2].replace(/[,\]]+$/, ''),
        selected: /\[selected\]/i.test(m[3] || ''),
      });
      continue;
    }
    const idMatch = line.match(/(?:pageId|id)\s*[:=]\s*(\d+)/i);
    const urlMatch = line.match(/(https?:\/\/[^\s"'<>]+)/i);
    if (idMatch && urlMatch) {
      pages.push({
        pageId: Number(idMatch[1]),
        url: urlMatch[1],
        selected: /selected/i.test(line),
      });
    }
  }
  return pages;
}

export function resolveChannelPage(pages, channel) {
  const matcher = CHANNEL_ORIGIN_MATCHERS[String(channel || '').toLowerCase()];
  if (!matcher || !Array.isArray(pages)) return null;

  const matches = [];
  for (const page of pages) {
    try {
      const u = new URL(page.url);
      if (matcher(u)) {
        matches.push(page);
      }
    } catch {
      // skip invalid URLs
    }
  }
  if (matches.length === 0) return null;

  const preferred =
    matches.find((p) =>
      /studio\.youtube\.com|x\.com\/home|x\.com\/compose|launch-day|threads\.com|instagram\.com/i.test(
        p.url
      )
    ) ||
    matches.find((p) => p.selected) ||
    matches[0];
  return preferred;
}

export function detectAuthOrChallenge(snapshotText, pageUrl = '') {
  const urlStr = String(pageUrl || '').toLowerCase();
  const snap = String(snapshotText || '');

  const authUrlPatterns = [
    /accounts\.google\.com/,
    /\/i\/flow\/login/,
    /\/accounts\/login/,
    /\/login(?:\b|\/|\?)/,
    /\/signin(?:\b|\/|\?)/,
    /\/challenge(?:\b|\/|\?)/,
    /\/checkpoint(?:\b|\/|\?)/,
    /\/two[_-]?factor/,
  ];
  for (const re of authUrlPatterns) {
    if (re.test(urlStr)) {
      return { blocked: true, reason: `Auth/login URL detected: ${pageUrl}` };
    }
  }

  const authSnapshotPatterns = [
    {
      label: 'CAPTCHA / bot check',
      re: /\b(verify you are human|complete the security check|i am not a robot|recaptcha|hcaptcha|arkose)\b/i,
    },
    {
      label: 'Two-factor / verification code prompt',
      re: /\b(two[- ]factor|2fa|enter verification code|enter the code sent|authenticator app|security code)\b/i,
    },
    {
      label: 'Sign-in / password gate',
      re: /(textbox\s+"(?:password|phone, email, or username|email or username|username or email)"|button\s+"(?:log in|sign in|next)"[\s\S]{0,200}(?:password|forgot password|create account))/i,
    },
    {
      label: 'Explicit login prompt',
      re: /\b(sign in to x|log in to instagram|log in to threads|log in to reddit|sign in to continue to youtube)\b/i,
    },
  ];
  for (const pat of authSnapshotPatterns) {
    if (pat.re.test(snap)) {
      return { blocked: true, reason: `${pat.label} detected on ${pageUrl || 'page'}` };
    }
  }

  return { blocked: false, reason: null };
}

export function extractSnapshotElements(snapshotText) {
  const elements = [];
  for (const rawLine of String(snapshotText || '').split('\n')) {
    const m = rawLine.match(/uid=([^\s]+)\s+([a-zA-Z0-9_-]+)(?:\s+"([^"]*)")?(.*)/);
    if (!m) continue;
    elements.push({
      uid: m[1],
      role: m[2].toLowerCase(),
      label: (m[3] || '').trim(),
      rest: (m[4] || '').trim(),
      raw: rawLine.trim(),
    });
  }
  return elements;
}

function findElement(elements, roles, labelRegex, { fromEnd = false } = {}) {
  const roleSet = new Set(Array.isArray(roles) ? roles : [roles]);
  const list = fromEnd ? [...elements].reverse() : elements;
  return (
    list.find(
      (el) =>
        (roleSet.size === 0 || roleSet.has(el.role)) &&
        (labelRegex.test(el.label) || labelRegex.test(el.raw))
    ) || null
  );
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function stageMediaForFlatpakChrome(filePaths) {
  const homeDir = process.env.HOME || os.homedir();
  const downloadsDir = path.join(homeDir, 'Downloads');
  if (!fs.existsSync(downloadsDir)) {
    return { stagedPaths: filePaths, cleanup: () => {} };
  }
  const existing = filePaths.filter((p) => p && fs.existsSync(p));
  if (existing.length === 0) {
    return { stagedPaths: filePaths, cleanup: () => {} };
  }

  const stageDir = path.join(
    downloadsDir,
    'vigill-upload',
    `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  );
  fs.mkdirSync(stageDir, { recursive: true });
  const stagedPaths = filePaths.map((p) => {
    if (!p || !fs.existsSync(p)) return p;
    const dest = path.join(stageDir, path.basename(p));
    fs.copyFileSync(p, dest);
    return dest;
  });

  return {
    stagedPaths,
    cleanup: () => {
      try {
        fs.rmSync(stageDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    },
  };
}

async function safeTakeScreenshot(mcp, pageId, outPath) {
  if (!outPath) return null;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  try {
    await mcp.callTool('take_screenshot', { pageId, filePath: outPath });
    return outPath;
  } catch {
    return null;
  }
}

async function ensureNoChallenge(mcp, pageId, pageUrl) {
  const snapRes = await mcp.callTool('take_snapshot', { pageId });
  const snapText = extractToolText(snapRes);
  const check = detectAuthOrChallenge(snapText, pageUrl);
  return { snapText, elements: extractSnapshotElements(snapText), check };
}

async function safeClick(mcp, pageId, uid) {
  try {
    await mcp.callTool('click', { pageId, uid, includeSnapshot: true }, 12000);
    return true;
  } catch {
    const res = await mcp
      .callTool('evaluate_script', {
        pageId,
        args: [uid],
        function: `(el) => {
          if (!el) return false;
          el.scrollIntoView({ block: 'center' });
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
          el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
          el.click();
          return true;
        }`,
      })
      .catch(() => null);
    return Boolean(res);
  }
}

async function safeFill(mcp, pageId, uid, value) {
  try {
    await mcp.callTool('fill', { pageId, uid, value, includeSnapshot: true }, 12000);
    return true;
  } catch {
    await mcp
      .callTool('evaluate_script', {
        pageId,
        args: [uid],
        function: `(el) => {
          if (!el) return false;
          el.focus();
          return true;
        }`,
      })
      .catch(() => null);
    await mcp.callTool('type_text', { pageId, text: value });
    return true;
  }
}

async function uploadMediaViaInput(
  mcp,
  pageId,
  fallbackUid,
  filePaths,
  { scopeDialog = false, acceptHint = null, selectorHint = null } = {}
) {
  const { stagedPaths, cleanup } = stageMediaForFlatpakChrome(filePaths);
  try {
    const exposeRes = await mcp
      .callTool('evaluate_script', {
        pageId,
        function: `() => {
          const root = ${scopeDialog ? "document.querySelector('[role=\"dialog\"]') || document" : 'document'};
          for (const prev of document.querySelectorAll('input[type="file"][aria-label="Vigill media file input"]')) {
            prev.removeAttribute('aria-label');
          }
          const sel = ${JSON.stringify(selectorHint || '')};
          let target = sel ? root.querySelector(sel) : null;
          if (!target) {
            const inputs = [...root.querySelectorAll('input[type="file"]')];
            if (inputs.length === 0) return { found: false };
            const hint = ${JSON.stringify(acceptHint || '')};
            target = (hint && inputs.find(i => (i.accept || '').includes(hint))) || inputs[inputs.length - 1];
          }
          target.style.display = 'block';
          target.style.visibility = 'visible';
          target.style.opacity = '0.01';
          target.style.position = 'fixed';
          target.style.top = '8px';
          target.style.left = '8px';
          target.style.width = '40px';
          target.style.height = '40px';
          target.style.zIndex = '2147483647';
          target.setAttribute('aria-label', 'Vigill media file input');
          return { found: true, accept: target.accept || '' };
        }`,
      })
      .catch(() => null);

    let uploadUid = fallbackUid;
    if (exposeRes && /"found"\s*:\s*true/i.test(extractToolText(exposeRes))) {
      const snap = await ensureNoChallenge(mcp, pageId, '');
      const fileEl = findElement(snap.elements, [], /Vigill media file input/i);
      if (fileEl) {
        uploadUid = fileEl.uid;
      }
    }

    if (!uploadUid) {
      throw new Error('No file upload control or input[type="file"] found');
    }

    await mcp.callTool('upload_file', {
      pageId,
      uid: uploadUid,
      filePaths: stagedPaths,
      includeSnapshot: true,
    });
  } finally {
    // Allow Chrome a brief moment to open the staged file before cleanup
    await sleep(1500);
    cleanup();
  }
}

function escapeRegexLiteral(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function fitXCaption(caption, utmUrl, hashtags = []) {
  let clean = String(caption || '').trim();
  const extraTags = (Array.isArray(hashtags) ? hashtags : [])
    .map((h) => (String(h).startsWith('#') ? String(h).trim() : `#${String(h).trim()}`))
    .filter((h) => h.length > 1 && !clean.toLowerCase().includes(h.toLowerCase()));
  for (const tag of extraTags.slice(0, 3)) {
    if (clean.length + 1 + tag.length <= 280) {
      clean = `${clean} ${tag}`;
    }
  }
  if (clean.length <= 280) return clean;
  if (!utmUrl) return clean.slice(0, 277) + '...';
  const stripped = clean.replace(utmUrl, '').trim();
  const maxBody = Math.max(40, 280 - utmUrl.length - 4);
  const clipped = stripped.length > maxBody ? stripped.slice(0, maxBody - 1).trimEnd() + '…' : stripped;
  return `${clipped}\n${utmUrl}`;
}

export function fitInstagramCaption(caption, hashtags = []) {
  const MAX_LEN = 2200;
  const clean = String(caption || '').trim();
  const lower = clean.toLowerCase();
  const missing = [];
  const seen = new Set();
  for (const raw of Array.isArray(hashtags) ? hashtags : []) {
    const t = String(raw || '').trim();
    if (!t) continue;
    const tag = t.startsWith('#') ? t : `#${t}`;
    if (tag.length <= 1) continue;
    const key = tag.toLowerCase();
    if (seen.has(key) || lower.includes(key)) continue;
    seen.add(key);
    missing.push(tag);
    if (missing.length >= 6) break;
  }
  if (missing.length === 0) return clean.slice(0, MAX_LEN);
  let out = clean;
  const fitted = [];
  for (const tag of missing) {
    const candidate = `${out}\n\n${[...fitted, tag].join(' ')}`;
    if (candidate.length <= MAX_LEN) {
      fitted.push(tag);
    } else {
      break;
    }
  }
  if (fitted.length === 0) return clean.slice(0, MAX_LEN);
  return `${out}\n\n${fitted.join(' ')}`;
}

async function publishToX(mcp, page, ctx) {
  const { pageId } = page;
  let { elements, check } = await ensureNoChallenge(mcp, pageId, page.url);
  if (check.blocked) return { status: 'awaiting_manual', error: check.reason };

  let composer = findElement(elements, ['textbox'], /post text|what is happening|what's happening/i);
  if (!composer) {
    await mcp.callTool('navigate_page', { pageId, type: 'url', url: 'https://x.com/compose/post' });
    await sleep(2000);
    ({ elements, check } = await ensureNoChallenge(mcp, pageId, 'https://x.com/compose/post'));
    if (check.blocked) return { status: 'awaiting_manual', error: check.reason };
    composer = findElement(elements, ['textbox'], /post text|what is happening|what's happening/i);
  }
  if (!composer) {
    return { status: 'awaiting_manual', error: 'X post composer textbox not found' };
  }

  // Optional X Community audience targeting (graceful fallback if account is not a member)
  if (ctx.xCommunity) {
    try {
      const audienceBtn = findElement(elements, ['button'], /^(everyone|choose audience|my communities)/i);
      if (audienceBtn) {
        await safeClick(mcp, pageId, audienceBtn.uid);
        await sleep(800);
        const audSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const commOpt = findElement(
          audSnap.elements,
          ['menuitem', 'button', 'option'],
          new RegExp(escapeRegexLiteral(ctx.xCommunity), 'i')
        );
        if (commOpt) {
          await safeClick(mcp, pageId, commOpt.uid);
          await sleep(600);
        } else {
          await mcp.callTool('press_key', { key: 'Escape' }).catch(() => {});
          await sleep(400);
        }
      }
    } catch {
      // Non-fatal: continue with default Everyone audience
    }
  }

  if (ctx.mediaFiles.length > 0) {
    const addMediaBtn = findElement(elements, ['button'], /add photos or video|add media|media/i);
    await uploadMediaViaInput(mcp, pageId, addMediaBtn?.uid, ctx.mediaFiles, {
      acceptHint: 'video',
    });
    // Wait for video attachment/upload to complete
    for (let i = 0; i < 20; i++) {
      await sleep(2000);
      const s = await ensureNoChallenge(mcp, pageId, page.url);
      if (s.check.blocked) return { status: 'awaiting_manual', error: s.check.reason };
      if (!/uploading|processing/i.test(s.snapText)) break;
    }

    if (ctx.altText) {
      try {
        const mediaSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const altBtn = findElement(mediaSnap.elements, ['button', 'link'], /add description|alt/i);
        if (altBtn) {
          await safeClick(mcp, pageId, altBtn.uid);
          await sleep(700);
          const altSnap = await ensureNoChallenge(mcp, pageId, page.url);
          const altInput = findElement(altSnap.elements, ['textbox'], /description|alt/i);
          if (altInput) {
            await safeFill(mcp, pageId, altInput.uid, String(ctx.altText).slice(0, 1000));
            const saveBtn = findElement(altSnap.elements, ['button'], /^save$/i);
            if (saveBtn) await safeClick(mcp, pageId, saveBtn.uid);
            await sleep(600);
          }
        }
      } catch {
        // Non-fatal alt text fallback
      }
    }
  }

  const postText = fitXCaption(ctx.caption, ctx.utmUrl, ctx.hashtags);
  const preFill = await ensureNoChallenge(mcp, pageId, page.url);
  const activeComposer =
    findElement(preFill.elements, ['textbox'], /post text|what is happening|what's happening/i) ||
    composer;
  await safeFill(mcp, pageId, activeComposer.uid, postText);

  if (Array.isArray(ctx.threadReplies) && ctx.threadReplies.length > 0) {
    for (const replyText of ctx.threadReplies) {
      const replySnap = await ensureNoChallenge(mcp, pageId, page.url);
      const addPostBtn = findElement(replySnap.elements, ['button'], /add another post|add post/i);
      if (!addPostBtn || /disabled/i.test(addPostBtn.raw)) break;
      await safeClick(mcp, pageId, addPostBtn.uid);
      await sleep(700);
      const nextSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const replyBox = findElement(
        nextSnap.elements,
        ['textbox'],
        /post text|add another post|what is happening/i,
        { fromEnd: true }
      );
      if (replyBox) {
        await safeFill(mcp, pageId, replyBox.uid, fitXCaption(replyText, null));
      }
    }
  }

  let submitBtn = null;
  for (let i = 0; i < 10; i++) {
    await sleep(1000);
    const postSnap = await ensureNoChallenge(mcp, pageId, page.url);
    if (postSnap.check.blocked) return { status: 'awaiting_manual', error: postSnap.check.reason };
    submitBtn = findElement(postSnap.elements, ['button'], /^(post|post all)$/i, { fromEnd: true });
    if (submitBtn && !/disabled/i.test(submitBtn.raw)) break;
  }

  if (!submitBtn || /disabled/i.test(submitBtn.raw)) {
    return { status: 'failed', error: 'X Post submit button unavailable or disabled after upload' };
  }

  await safeClick(mcp, pageId, submitBtn.uid);
  const confirmed = await mcp
    .callTool('wait_for', { pageId, text: ['Your post was sent', 'View'], timeout: 30000 })
    .then(() => true)
    .catch(() => false);
  if (!confirmed) {
    // Check if compose modal closed (post sent) before failing
    await sleep(2000);
    const afterSnap = await ensureNoChallenge(mcp, pageId, page.url);
    const stillComposing = findElement(afterSnap.elements, ['button'], /^(post|post all)$/i);
    if (stillComposing && /create post/i.test(afterSnap.snapText)) {
      const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
      return {
        status: 'awaiting_manual',
        error: 'X Post confirmation not observed and composer remained open',
        screenshotPath,
      };
    }
  }

  let liveUrl = 'https://x.com/Vigilldev';
  try {
    await mcp.callTool('navigate_page', { pageId, type: 'url', url: 'https://x.com/Vigilldev' });
    await sleep(2500);
    const evalRes = await mcp.callTool('evaluate_script', {
      pageId,
      function:
        '() => { const a = document.querySelector(\'article a[href*="/Vigilldev/status/"], a[href*="/status/"]\'); return a ? a.href : window.location.href; }',
    });
    const m = extractToolText(evalRes).match(/https?:\/\/(?:x|twitter)\.com\/[^\s"']+\/status\/\d+/i);
    if (m) liveUrl = m[0];
  } catch {
    // fallback to profile URL
  }

  const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
  return { status: 'published', liveUrl, screenshotPath };
}

async function publishToThreads(mcp, page, ctx) {
  const { pageId } = page;
  if (ctx.caption.length > 500) {
    return {
      status: 'failed',
      error: `Threads caption exceeds 500-character limit (${ctx.caption.length} chars)`,
    };
  }

  let { elements, check } = await ensureNoChallenge(mcp, pageId, page.url);
  if (check.blocked) return { status: 'awaiting_manual', error: check.reason };

  let composer = findElement(elements, ['textbox'], /empty text field|start a thread|what's new|write/i);
  if (!composer) {
    const createBtn = findElement(elements, ['button', 'link'], /new thread|empty text field/i);
    if (createBtn) {
      await safeClick(mcp, pageId, createBtn.uid);
      await sleep(1200);
      ({ elements, check } = await ensureNoChallenge(mcp, pageId, page.url));
      if (check.blocked) return { status: 'awaiting_manual', error: check.reason };
      composer = findElement(elements, ['textbox'], /empty text field|start a thread|what's new|write/i);
    }
  }
  if (!composer) {
    return { status: 'awaiting_manual', error: 'Threads post composer not found' };
  }

  if (ctx.threadsTopicTag) {
    try {
      const topicSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const topicBtn = findElement(topicSnap.elements, ['button'], /community or topic|add a topic|topic/i);
      if (topicBtn) {
        await safeClick(mcp, pageId, topicBtn.uid);
        await sleep(800);
        const searchSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const topicInput = findElement(searchSnap.elements, ['textbox'], /topic|search/i);
        if (topicInput) {
          await safeFill(mcp, pageId, topicInput.uid, ctx.threadsTopicTag);
          await sleep(700);
        }
        const optSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const topicOpt = findElement(
          optSnap.elements,
          ['button', 'menuitem', 'option'],
          new RegExp(`^${escapeRegexLiteral(ctx.threadsTopicTag)}$|${escapeRegexLiteral(ctx.threadsTopicTag)}`, 'i')
        );
        if (topicOpt) {
          await safeClick(mcp, pageId, topicOpt.uid);
          await sleep(500);
        } else {
          await mcp.callTool('press_key', { key: 'Escape' }).catch(() => {});
          await sleep(400);
        }
      }
    } catch {
      // Non-fatal: continue posting if Threads topic dialog structure differs
    }
  }

  if (ctx.mediaFiles.length > 0) {
    const mediaBtn = findElement(elements, ['button'], /attach media|add media|image|photo/i);
    await uploadMediaViaInput(mcp, pageId, mediaBtn?.uid, ctx.mediaFiles, {
      scopeDialog: true,
    });
    await sleep(3000);

    if (ctx.altText) {
      try {
        const mediaSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const altTrigger = findElement(mediaSnap.elements, ['button'], /attachment actions|alt text|^alt$/i);
        if (altTrigger) {
          await safeClick(mcp, pageId, altTrigger.uid);
          await sleep(600);
          const menuSnap = await ensureNoChallenge(mcp, pageId, page.url);
          const addAltBtn = findElement(menuSnap.elements, ['button', 'menuitem'], /alt text|edit alt/i);
          if (addAltBtn) {
            await safeClick(mcp, pageId, addAltBtn.uid);
            await sleep(600);
          }
          const altFormSnap = await ensureNoChallenge(mcp, pageId, page.url);
          const altBox = findElement(altFormSnap.elements, ['textbox'], /alt|describe/i);
          if (altBox) {
            await safeFill(mcp, pageId, altBox.uid, String(ctx.altText).slice(0, 1000));
            const doneBtn = findElement(altFormSnap.elements, ['button'], /^(done|save)$/i);
            if (doneBtn) await safeClick(mcp, pageId, doneBtn.uid);
            await sleep(500);
          }
        }
      } catch {
        // Non-fatal alt text fallback
      }
    }
  }

  const preFill = await ensureNoChallenge(mcp, pageId, page.url);
  const activeComposer =
    findElement(preFill.elements, ['textbox'], /empty text field|start a thread|what's new|write/i) ||
    composer;
  await safeFill(mcp, pageId, activeComposer.uid, ctx.caption);
  await sleep(1000);

  if (Array.isArray(ctx.threadReplies) && ctx.threadReplies.length > 0) {
    for (const replyText of ctx.threadReplies) {
      const replyStr = String(replyText || '').trim();
      if (!replyStr || replyStr.length > 500) continue;
      const rSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const addThreadBtn = findElement(rSnap.elements, ['button'], /add to thread/i);
      if (!addThreadBtn || /disabled/i.test(addThreadBtn.raw)) break;
      await safeClick(mcp, pageId, addThreadBtn.uid);
      await sleep(700);
      const nextSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const replyBox = findElement(
        nextSnap.elements,
        ['textbox'],
        /empty text field|add to thread|say more|write/i,
        { fromEnd: true }
      );
      if (replyBox) {
        await safeFill(mcp, pageId, replyBox.uid, replyStr);
        await sleep(500);
      }
    }
  }

  const afterFill = await ensureNoChallenge(mcp, pageId, page.url);
  const postBtn = findElement(afterFill.elements, ['button'], /^post$/i, { fromEnd: true });
  if (!postBtn || /disabled/i.test(postBtn.raw)) {
    return { status: 'failed', error: 'Threads Post button unavailable or disabled' };
  }

  await safeClick(mcp, pageId, postBtn.uid);
  const confirmed = await mcp
    .callTool('wait_for', { pageId, text: ['Posted', 'View'], timeout: 25000 })
    .then(() => true)
    .catch(() => false);
  if (!confirmed) {
    await sleep(2500);
    const checkClosed = await ensureNoChallenge(mcp, pageId, page.url);
    if (/heading "New thread"/i.test(checkClosed.snapText)) {
      const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
      return {
        status: 'awaiting_manual',
        error: 'Threads Post confirmation not observed and composer remained open',
        screenshotPath,
      };
    }
  }

  let liveUrl = 'https://www.threads.com/@vigill.dev';
  try {
    await mcp.callTool('navigate_page', {
      pageId,
      type: 'url',
      url: 'https://www.threads.com/@vigill.dev',
    });
    await sleep(2500);
    const evalRes = await mcp.callTool('evaluate_script', {
      pageId,
      function:
        '() => { const a = document.querySelector(\'a[href*="/@vigill.dev/post/"], a[href*="/post/"]\'); return a ? a.href : window.location.href; }',
    });
    const m = extractToolText(evalRes).match(
      /https?:\/\/(?:www\.)?threads\.(?:com|net)\/[^\s"']+\/post\/[A-Za-z0-9_-]+/i
    );
    if (m) liveUrl = m[0];
  } catch {
    // ignore
  }

  const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
  return { status: 'published', liveUrl, screenshotPath };
}

async function publishToInstagram(mcp, page, ctx) {
  const { pageId } = page;
  let { snapText, elements, check } = await ensureNoChallenge(mcp, pageId, page.url);
  if (check.blocked) return { status: 'awaiting_manual', error: check.reason };

  let uploadBtn = findElement(elements, ['button'], /select from computer|select other files/i);
  if (!uploadBtn) {
    const createBtn = findElement(elements, ['button', 'link'], /^create$|^post$|new post/i);
    if (createBtn) {
      await safeClick(mcp, pageId, createBtn.uid);
      await sleep(1500);
      ({ snapText, elements, check } = await ensureNoChallenge(mcp, pageId, page.url));
      if (check.blocked) return { status: 'awaiting_manual', error: check.reason };
      uploadBtn = findElement(elements, ['button'], /select from computer|select other files/i);
    }
  }

  if (ctx.mediaFiles.length === 0) {
    return { status: 'awaiting_manual', error: 'Instagram media file missing' };
  }

  await uploadMediaViaInput(mcp, pageId, uploadBtn?.uid, ctx.mediaFiles, {
    scopeDialog: true,
    acceptHint: 'video',
  });

  // Dismiss "Video posts are now shared as reels" dialog if present & keep Original 9:16 crop
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(1800);
    const s = await ensureNoChallenge(mcp, pageId, page.url);
    if (s.check.blocked) return { status: 'awaiting_manual', error: s.check.reason };
    const okBtn = findElement(s.elements, ['button'], /^ok$/i);
    if (okBtn) {
      await safeClick(mcp, pageId, okBtn.uid);
      continue;
    }
    const cropBtn = findElement(s.elements, ['button'], /select crop/i);
    if (cropBtn) {
      await safeClick(mcp, pageId, cropBtn.uid);
      await sleep(600);
      const cropSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const origBtn = findElement(cropSnap.elements, ['button', 'menuitem'], /^original$|9:16/i);
      if (origBtn) {
        await safeClick(mcp, pageId, origBtn.uid);
        await sleep(500);
      }
      break;
    }
    if (findElement(s.elements, ['button'], /^next$/i)) break;
  }

  // Advance Crop -> Edit -> Share screen
  for (let step = 0; step < 3; step++) {
    const nextSnap = await ensureNoChallenge(mcp, pageId, page.url);
    if (findElement(nextSnap.elements, ['textbox'], /write a caption/i)) break;
    const nextBtn = findElement(nextSnap.elements, ['button'], /^next$/i);
    if (nextBtn) {
      await safeClick(mcp, pageId, nextBtn.uid);
      await sleep(1600);
    }
  }

  const captionSnap = await ensureNoChallenge(mcp, pageId, page.url);
  if (captionSnap.check.blocked) return { status: 'awaiting_manual', error: captionSnap.check.reason };
  const captionBox = findElement(captionSnap.elements, ['textbox'], /write a caption|caption/i);
  if (!captionBox) {
    return { status: 'awaiting_manual', error: 'Instagram caption input not reached' };
  }
  await safeFill(mcp, pageId, captionBox.uid, fitInstagramCaption(ctx.caption, ctx.hashtags));
  await sleep(1000);

  const shareSnap = await ensureNoChallenge(mcp, pageId, page.url);
  const shareBtn = findElement(shareSnap.elements, ['button'], /^share$/i);
  if (!shareBtn || /disabled/i.test(shareBtn.raw)) {
    return { status: 'failed', error: 'Instagram Share button unavailable or disabled' };
  }

  await safeClick(mcp, pageId, shareBtn.uid);
  const confirmed = await mcp
    .callTool('wait_for', {
      pageId,
      text: ['Your reel has been shared', 'Reel shared', 'Your post has been shared'],
      timeout: 90000,
    })
    .then(() => true)
    .catch(() => false);

  if (!confirmed) {
    const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
    return {
      status: 'awaiting_manual',
      error: 'Instagram share confirmation text not observed within timeout',
      screenshotPath,
    };
  }

  let liveUrl = 'https://www.instagram.com/vigill.dev/reels/';
  try {
    await mcp.callTool('navigate_page', {
      pageId,
      type: 'url',
      url: 'https://www.instagram.com/vigill.dev/reels/',
    });
    await sleep(2500);
    const evalRes = await mcp.callTool('evaluate_script', {
      pageId,
      function:
        '() => { const a = document.querySelector(\'a[href*="/reel/"], a[href*="/p/"]\'); return a ? a.href : window.location.href; }',
    });
    const m = extractToolText(evalRes).match(
      /https?:\/\/(?:www\.)?instagram\.com\/(?:[^\s"']+\/)?(?:reel|p)\/[A-Za-z0-9_-]+\/?/i
    );
    if (m) liveUrl = m[0];
  } catch {
    // ignore
  }

  const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
  return { status: 'published', liveUrl, screenshotPath };
}

async function publishToYouTube(mcp, page, ctx) {
  const { pageId } = page;
  if (ctx.mediaFiles.length === 0) {
    return { status: 'awaiting_manual', error: 'YouTube video file missing' };
  }

  let { elements, check } = await ensureNoChallenge(mcp, pageId, page.url);
  if (check.blocked) return { status: 'awaiting_manual', error: check.reason };

  let selectFilesBtn = findElement(elements, ['button'], /select files/i);
  if (!selectFilesBtn) {
    await mcp.callTool('navigate_page', { pageId, type: 'url', url: 'https://www.youtube.com/upload' });
    await sleep(4000);
    ({ elements, check } = await ensureNoChallenge(mcp, pageId, page.url));
    if (check.blocked) return { status: 'awaiting_manual', error: check.reason };
    selectFilesBtn = findElement(elements, ['button'], /select files/i);
  }

  await uploadMediaViaInput(mcp, pageId, selectFilesBtn?.uid, ctx.mediaFiles);

  // Wait for upload Details form to appear
  let detailSnap = null;
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    const s = await ensureNoChallenge(mcp, pageId, page.url);
    if (s.check.blocked) return { status: 'awaiting_manual', error: s.check.reason };
    if (findElement(s.elements, ['textbox'], /^title/i)) {
      detailSnap = s;
      break;
    }
  }
  if (!detailSnap) {
    return { status: 'awaiting_manual', error: 'YouTube Studio Details form did not appear after upload' };
  }

  const formattedTitle = (() => {
    const raw = String(ctx.title || '').trim();
    if (ctx.type === 'short' && !/#shorts\b/i.test(raw)) {
      const suffix = ' #Shorts';
      return raw.length + suffix.length <= 100
        ? `${raw}${suffix}`
        : `${raw.slice(0, 100 - suffix.length).trimEnd()}${suffix}`;
    }
    return raw.slice(0, 100);
  })();

  const titleBox = findElement(detailSnap.elements, ['textbox'], /^title/i);
  if (titleBox && formattedTitle) {
    await safeFill(mcp, pageId, titleBox.uid, formattedTitle);
  }
  const descBox = findElement(detailSnap.elements, ['textbox'], /^description/i);
  if (descBox) {
    const description = ctx.utmUrl && !ctx.caption.startsWith(ctx.utmUrl)
      ? `${ctx.utmUrl}\n\n${ctx.caption}`
      : ctx.caption;
    await safeFill(mcp, pageId, descBox.uid, description.slice(0, 5000));
  }

  // Upload custom 1280x720 thumbnail when present on disk
  if (ctx.thumbnailPath && fs.existsSync(ctx.thumbnailPath)) {
    try {
      const thumbSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const thumbBtn = findElement(thumbSnap.elements, ['button'], /upload file|upload thumbnail/i);
      await uploadMediaViaInput(mcp, pageId, thumbBtn?.uid, [ctx.thumbnailPath], {
        acceptHint: 'image',
        selectorHint: 'ytcp-video-thumbnail-with-info input[type="file"], #file-loader[type="file"]',
      });
      await sleep(1500);
    } catch {
      // Non-fatal: channel verification or Shorts layout may omit custom thumbnail input
    }
  }

  const notMadeForKids = findElement(detailSnap.elements, ['radio', 'checkbox'], /not made for kids/i);
  if (notMadeForKids) {
    await safeClick(mcp, pageId, notMadeForKids.uid);
    await sleep(600);
  }

  // Expand "Show more" to enter YouTube keyword tags
  if (Array.isArray(ctx.tags) && ctx.tags.length > 0) {
    try {
      const moreSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const showMoreBtn = findElement(moreSnap.elements, ['button'], /^show more$/i);
      if (showMoreBtn) {
        await safeClick(mcp, pageId, showMoreBtn.uid);
        await sleep(900);
      }
      const tagSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const tagsInput = findElement(tagSnap.elements, ['textbox', 'combobox'], /^tags|add tag/i);
      if (tagsInput) {
        const tagLine = ctx.tags
          .map((t) => String(t).replace(/^#/, '').trim())
          .filter(Boolean)
          .join(', ')
          .slice(0, 500);
        if (tagLine) {
          await safeFill(mcp, pageId, tagsInput.uid, tagLine);
          await mcp.callTool('press_key', { key: 'Enter' }).catch(() => {});
          await sleep(500);
        }
      }
    } catch {
      // Non-fatal tags entry fallback
    }
  }

  // Step 1 -> 2 (Video elements)
  let s1 = await ensureNoChallenge(mcp, pageId, page.url);
  const next1 = findElement(s1.elements, ['button'], /^next$/i);
  if (next1) {
    await safeClick(mcp, pageId, next1.uid);
    await sleep(1800);
  }

  // Best-effort .srt subtitle upload in Video elements
  if (ctx.srtPath && fs.existsSync(ctx.srtPath)) {
    try {
      const s2 = await ensureNoChallenge(mcp, pageId, page.url);
      const addSubBtn = findElement(s2.elements, ['button'], /^add$/i);
      if (addSubBtn && !/disabled/i.test(addSubBtn.raw)) {
        await safeClick(mcp, pageId, addSubBtn.uid);
        await sleep(1200);
        const subSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const uploadFileBtn = findElement(subSnap.elements, ['button', 'menuitem'], /upload file/i);
        if (uploadFileBtn) {
          await safeClick(mcp, pageId, uploadFileBtn.uid);
          await sleep(800);
          const timingSnap = await ensureNoChallenge(mcp, pageId, page.url);
          const continueBtn = findElement(timingSnap.elements, ['button'], /^continue$/i);
          if (continueBtn) await safeClick(mcp, pageId, continueBtn.uid);
          await uploadMediaViaInput(mcp, pageId, null, [ctx.srtPath], { acceptHint: '.srt' });
          await sleep(1500);
          const doneSnap = await ensureNoChallenge(mcp, pageId, page.url);
          const doneBtn = findElement(doneSnap.elements, ['button'], /^done$/i);
          if (doneBtn) await safeClick(mcp, pageId, doneBtn.uid);
          await sleep(1000);
        }
      }
    } catch {
      // Non-fatal: continue publishing even if Studio subtitle dialog delays until SD processing
    }
  }

  // Advance Video elements -> Checks -> Visibility
  for (let step = 0; step < 2; step++) {
    const s = await ensureNoChallenge(mcp, pageId, page.url);
    const nextBtn = findElement(s.elements, ['button'], /^next$/i);
    if (nextBtn) {
      await safeClick(mcp, pageId, nextBtn.uid);
      await sleep(1500);
    }
  }

  // Select Public & wait for upload to allow Publish
  let publishBtn = null;
  for (let i = 0; i < 20; i++) {
    const visSnap = await ensureNoChallenge(mcp, pageId, page.url);
    if (visSnap.check.blocked) return { status: 'awaiting_manual', error: visSnap.check.reason };
    const publicRadio = findElement(visSnap.elements, ['radio'], /^public$/i);
    if (publicRadio && !/checked/i.test(publicRadio.raw)) {
      await safeClick(mcp, pageId, publicRadio.uid);
      await sleep(800);
    }
    publishBtn = findElement(visSnap.elements, ['button'], /^publish$/i);
    if (publishBtn && !/disabled/i.test(publishBtn.raw)) break;
    await sleep(2000);
  }

  if (!publishBtn || /disabled/i.test(publishBtn.raw)) {
    return { status: 'failed', error: 'YouTube Publish button unavailable or disabled' };
  }
  await safeClick(mcp, pageId, publishBtn.uid);

  const confirmed = await mcp
    .callTool('wait_for', { pageId, text: ['Video published', 'youtu.be', 'Share a link'], timeout: 60000 })
    .then(() => true)
    .catch(() => false);
  if (!confirmed) {
    const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
    return {
      status: 'awaiting_manual',
      error: 'YouTube publish confirmation not observed within timeout',
      screenshotPath,
    };
  }

  let liveUrl = 'https://www.youtube.com/@vigilldotdev/videos';
  try {
    const evalRes = await mcp.callTool('evaluate_script', {
      pageId,
      function:
        '() => { const a = document.querySelector(\'a[href*="youtu.be/"], a[href*="youtube.com/watch"]\'); return a ? a.href : window.location.href; }',
    });
    const m = extractToolText(evalRes).match(
      /https?:\/\/(?:youtu\.be\/|www\.youtube\.com\/watch\?v=)[A-Za-z0-9_-]+/i
    );
    if (m) liveUrl = m[0];
  } catch {
    // ignore
  }

  const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
  return { status: 'published', liveUrl, screenshotPath };
}

async function publishToReddit(mcp, page, ctx) {
  const { pageId } = page;
  if (ctx.subreddit) {
    const subNorm = String(ctx.subreddit).trim().replace(/^\/+/, '');
    const subSlug = subNorm.startsWith('r/') ? subNorm : `r/${subNorm}`;
    const submitUrl = `https://www.reddit.com/${subSlug}/submit`;
    if (!String(page.url || '').includes(`/${subSlug}/submit`)) {
      await mcp.callTool('navigate_page', { pageId, type: 'url', url: submitUrl });
      await sleep(2500);
    }
  }

  let { elements, check } = await ensureNoChallenge(mcp, pageId, page.url);
  if (check.blocked) return { status: 'awaiting_manual', error: check.reason };

  if (!ctx.subreddit) {
    const createBtn = findElement(elements, ['button', 'link'], /create post/i);
    if (createBtn) {
      await safeClick(mcp, pageId, createBtn.uid);
      await sleep(1500);
      ({ elements, check } = await ensureNoChallenge(mcp, pageId, page.url));
      if (check.blocked) return { status: 'awaiting_manual', error: check.reason };
    }
  }

  const titleInput = findElement(elements, ['textbox'], /title/i);
  const bodyInput = findElement(elements, ['textbox'], /body|text/i);
  if (!titleInput) {
    return { status: 'awaiting_manual', error: 'Reddit post title input not found' };
  }
  await safeFill(mcp, pageId, titleInput.uid, (ctx.title || ctx.caption).slice(0, 300));
  if (bodyInput) {
    const body = ctx.utmUrl && !String(ctx.caption || '').includes(ctx.utmUrl)
      ? `${ctx.caption}\n\n${ctx.utmUrl}`
      : ctx.caption;
    await safeFill(mcp, pageId, bodyInput.uid, body);
  }

  if (ctx.flair) {
    try {
      const flairSnap = await ensureNoChallenge(mcp, pageId, page.url);
      const flairBtn = findElement(flairSnap.elements, ['button'], /add tags and flair|add flair|flair/i);
      if (flairBtn && !/disabled/i.test(flairBtn.raw)) {
        await safeClick(mcp, pageId, flairBtn.uid);
        await sleep(800);
        const modalSnap = await ensureNoChallenge(mcp, pageId, page.url);
        const flairOpt = findElement(
          modalSnap.elements,
          ['radio', 'button', 'menuitem', 'option'],
          new RegExp(escapeRegexLiteral(ctx.flair), 'i')
        );
        if (flairOpt) {
          await safeClick(mcp, pageId, flairOpt.uid);
          await sleep(400);
          const applySnap = await ensureNoChallenge(mcp, pageId, page.url);
          const applyBtn = findElement(applySnap.elements, ['button'], /^apply$|^save$/i);
          if (applyBtn) await safeClick(mcp, pageId, applyBtn.uid);
          await sleep(500);
        } else {
          await mcp.callTool('press_key', { key: 'Escape' }).catch(() => {});
        }
      }
    } catch {
      // Non-fatal flair selection fallback
    }
  }

  const postSnap = await ensureNoChallenge(mcp, pageId, page.url);
  const submitBtn = findElement(postSnap.elements, ['button'], /^post$/i);
  if (!submitBtn || /disabled/i.test(submitBtn.raw)) {
    return { status: 'awaiting_manual', error: 'Reddit Post button disabled or missing subreddit selection' };
  }
  await safeClick(mcp, pageId, submitBtn.uid);
  await sleep(3000);

  const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
  return { status: 'published', liveUrl: page.url, screenshotPath };
}

async function publishToProductHunt(mcp, page, ctx) {
  const { pageId } = page;
  const { elements, check } = await ensureNoChallenge(mcp, pageId, page.url);
  if (check.blocked) return { status: 'awaiting_manual', error: check.reason };

  const submitBtn = findElement(elements, ['button'], /launch|schedule|publish/i);
  if (!submitBtn || /disabled/i.test(submitBtn.raw)) {
    return { status: 'awaiting_manual', error: 'Product Hunt launch control unavailable' };
  }

  await safeClick(mcp, pageId, submitBtn.uid);
  await sleep(3000);
  const screenshotPath = await safeTakeScreenshot(mcp, pageId, ctx.screenshotOutPath);
  return { status: 'published', liveUrl: page.url, screenshotPath };
}

const PLATFORM_HANDLERS = {
  x: publishToX,
  threads: publishToThreads,
  instagram: publishToInstagram,
  youtube: publishToYouTube,
  reddit: publishToReddit,
  producthunt: publishToProductHunt,
};

export async function publishViaChrome(options = {}) {
  const platform = String(options.platform || '').toLowerCase();
  const day = Number(options.day || 1);
  const allowEarlyProductHunt = Boolean(options.allowEarlyProductHunt);
  const dryRun = Boolean(options.dryRun);
  const mediaFiles = Array.isArray(options.mediaFiles) ? options.mediaFiles.filter(Boolean) : [];
  const caption = String(options.caption || '').trim();
  const title = String(options.title || '').trim();
  const utmUrl = String(options.utmUrl || '').trim();
  const screenshotOutPath = options.screenshotOutPath || null;

  if (!PLATFORM_HANDLERS[platform]) {
    return { status: 'failed', platform, error: `Unsupported platform: ${platform}` };
  }

  if (platform === 'producthunt' && day < 17 && !allowEarlyProductHunt) {
    return {
      status: 'awaiting_manual',
      guardBlocked: true,
      platform,
      error: `Product Hunt Day 17 guard: live launch submission blocked on Day ${day} (requires Day >= 17 or --allow-early-ph).`,
    };
  }

  if (dryRun && !options.mcpClient) {
    return {
      status: 'dry_run',
      platform,
      liveUrl: null,
      screenshotPath: null,
      note: 'Dry-run mode: Chrome DevTools MCP not invoked.',
    };
  }

  const ownsClient = !options.mcpClient;
  const mcp = options.mcpClient || new StdioMcpClient({ userDataDir: options.userDataDir });

  try {
    await mcp.connect();
    const pagesRes = await mcp.callTool('list_pages', {});
    const pages = parseListPagesResponse(pagesRes);
    const targetPage = resolveChannelPage(pages, platform);
    if (!targetPage) {
      return {
        status: 'awaiting_manual',
        platform,
        error: `No open Chrome tab found for platform "${platform}" via list_pages origin matching.`,
      };
    }

    await mcp.callTool('select_page', { pageId: targetPage.pageId, bringToFront: true });

    const handler = PLATFORM_HANDLERS[platform];
    const result = await handler(mcp, targetPage, {
      day,
      platform,
      type: options.type || options.item?.type || 'video',
      mediaFiles,
      caption,
      title,
      utmUrl,
      srtPath: options.srtPath || null,
      thumbnailPath: options.thumbnailPath || null,
      tags: options.tags || options.item?.tags || [],
      hashtags: options.hashtags || options.item?.hashtags || [],
      altText: options.altText || options.item?.altText || '',
      threadsTopicTag: options.threadsTopicTag || options.item?.threadsTopicTag || null,
      subreddit: options.subreddit || options.item?.subreddit || null,
      flair: options.flair || options.item?.flair || null,
      xCommunity: options.xCommunity || options.item?.xCommunity || null,
      threadReplies: options.threadReplies || options.item?.threadReplies || [],
      screenshotOutPath,
    });

    return { platform, pageUrl: targetPage.url, ...result };
  } catch (err) {
    return {
      status: 'awaiting_manual',
      platform,
      error: `Chrome DevTools MCP fail-closed: ${err.message}`,
    };
  } finally {
    if (ownsClient) {
      await mcp.close();
    }
  }
}

function parseCliArgs(argv) {
  const opts = {
    platform: null,
    day: 1,
    caption: '',
    title: '',
    utmUrl: '',
    mediaFiles: [],
    screenshotOutPath: null,
    allowEarlyProductHunt: false,
    dryRun: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--platform' && argv[i + 1]) opts.platform = argv[++i];
    else if (a === '--day' && argv[i + 1]) opts.day = Number(argv[++i]);
    else if (a === '--caption' && argv[i + 1]) opts.caption = argv[++i];
    else if (a === '--title' && argv[i + 1]) opts.title = argv[++i];
    else if (a === '--utm-url' && argv[i + 1]) opts.utmUrl = argv[++i];
    else if (a === '--media' && argv[i + 1]) opts.mediaFiles.push(argv[++i]);
    else if (a === '--screenshot' && argv[i + 1]) opts.screenshotOutPath = argv[++i];
    else if (a === '--allow-early-ph') opts.allowEarlyProductHunt = true;
    else if (a === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseCliArgs(process.argv);
  if (!opts.platform) {
    console.error(
      'Usage: publish-chrome.mjs --platform <instagram|youtube|x|threads|reddit|producthunt> --day <N> [--media <path>] [--caption <text>] [--utm-url <url>] [--screenshot <path>] [--allow-early-ph] [--dry-run]'
    );
    process.exit(2);
  }
  const result = await publishViaChrome(opts);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.status === 'published' || result.status === 'dry_run' ? 0 : 1);
}
