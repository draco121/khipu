#!/usr/bin/env node
/**
 * Vigill Product Hunt Kit — Real CLI & Real Web Screenshot Capturer.
 *
 * 1. Runs the real installed `vigill 0.5.0` binary against a temporary --store
 *    with realistic fictional engineering notes (and a clearly fake sk_live_demo
 *    key to prove genuine local secret scrubbing), captures verbatim stdout and
 *    generated .md frontmatter, and renders crisp 2x retina dark & light terminal
 *    PNGs using JetBrains Mono.
 * 2. Serves the real compiled SPA (`cloud/dist`) locally with deterministic
 *    demo JSON responses (alex@acme.dev, Pro plan, zero PII) and captures 8 real
 *    2x retina web screenshots across Light Mode and Dark Mode.
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'cloud/dist');
const FONTS_DIR = path.join(REPO_ROOT, 'cloud/public/fonts');
const OUT_DIR = path.join(REPO_ROOT, 'marketing/product-hunt/assets/screenshots');
const VIGILL_BIN = '/home/rajeevchourey/.local/bin/vigill';

const CHROME_CANDIDATES = [
  '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  '/home/rajeevchourey/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
];

function contentTypeFor(p) {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js') || p.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.json')) return 'application/json; charset=utf-8';
  if (p.endsWith('.woff2')) return 'font/woff2';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
  if (p.endsWith('.xml')) return 'application/xml; charset=utf-8';
  if (p.endsWith('.txt')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function makeDemoJwt() {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: 'u_demo_ph_01',
    email: 'alex@acme.dev',
    name: 'Alex Rivera',
    email_verified: true,
    exp: 4102444800,
    iat: 1766700000,
  })}.demo_sig`;
}

function buildDemoWorkspaceData() {
  const now = Date.now();
  const isoAgo = (mins) => new Date(now - mins * 60 * 1000).toISOString();
  return {
    account: {
      ownerId: 'u_demo_ph_01',
      email: 'alex@acme.dev',
      plan: 'pro',
      maxDevices: 25,
      maxBundles: 0,
      bundleCount: 42,
      adkConfigured: true,
      polarCustomerId: 'cus_demo_acme',
      polarSubscriptionId: 'sub_demo_pro',
      subscriptionStatus: 'active',
      isAdmin: false,
      createdAt: isoAgo(60 * 24 * 28),
      updatedAt: isoAgo(4),
    },
    devices: [
      {
        id: 'dev_mbp_m4',
        name: 'MacBook Pro M4',
        platform: 'macos-arm64',
        status: 'active',
        adkReady: true,
        keyFingerprint: 'a4f8…91c2',
        lastSeenAt: isoAgo(2),
        createdAt: isoAgo(60 * 24 * 28),
      },
      {
        id: 'dev_fedora_box',
        name: 'Fedora Devbox',
        platform: 'linux-x86_64',
        status: 'active',
        adkReady: true,
        keyFingerprint: '7c3b…08e4',
        lastSeenAt: isoAgo(14),
        createdAt: isoAgo(60 * 24 * 19),
      },
      {
        id: 'dev_studio_ws',
        name: 'Workstation Linux',
        platform: 'linux-x86_64',
        status: 'active',
        adkReady: true,
        keyFingerprint: 'e12d…55a9',
        lastSeenAt: isoAgo(180),
        createdAt: isoAgo(60 * 24 * 11),
      },
    ],
    deltas: [
      {
        id: 'bf_8f31a9c02d44e117',
        fileId: '8f31a9c02d44e117a2c9d001b4e2f308',
        folder: 'decisions',
        title: 'Use transactional outbox for Stripe webhooks',
        deviceId: 'dev_mbp_m4',
        deviceFingerprint: 'a4f8…91c2',
        ciphertextBytes: 1420,
        eventCount: 1,
        createdAt: isoAgo(9),
        updatedAt: isoAgo(9),
      },
      {
        id: 'bf_2a77c4190ef81b22',
        fileId: '2a77c4190ef81b2294a017b5d8c3e109',
        folder: 'dead-ends',
        title: 'PgBouncer session pool_size=500 exhausted connections',
        deviceId: 'dev_fedora_box',
        deviceFingerprint: '7c3b…08e4',
        ciphertextBytes: 980,
        eventCount: 1,
        createdAt: isoAgo(42),
        updatedAt: isoAgo(42),
      },
      {
        id: 'bf_5c18d9024ab713f0',
        fileId: '5c18d9024ab713f081e2c44a9f0b127d',
        folder: 'facts',
        title: 'PKCE OAuth loopback callback preserves dynamic port',
        deviceId: 'dev_mbp_m4',
        deviceFingerprint: 'a4f8…91c2',
        ciphertextBytes: 1120,
        eventCount: 1,
        createdAt: isoAgo(95),
        updatedAt: isoAgo(95),
      },
      {
        id: 'bf_91e0b3771ca45821',
        fileId: '91e0b3771ca45821d33f8a712e4b90c6',
        folder: 'procedures',
        title: 'Rotate staging billing webhook token',
        deviceId: 'dev_fedora_box',
        deviceFingerprint: '7c3b…08e4',
        ciphertextBytes: 860,
        eventCount: 1,
        createdAt: isoAgo(210),
        updatedAt: isoAgo(210),
      },
      {
        id: 'bf_4d02f816a190bc44',
        fileId: '4d02f816a190bc4462c1e9f8a7b3d502',
        folder: 'preferences',
        title: 'Prefer early returns and explicit error types in Rust',
        deviceId: 'dev_studio_ws',
        deviceFingerprint: 'e12d…55a9',
        ciphertextBytes: 740,
        eventCount: 1,
        createdAt: isoAgo(410),
        updatedAt: isoAgo(410),
      },
    ],
    telemetrySummary: {
      hasTelemetry: true,
      harnesses: ['antigravity', 'claude-code', 'codex', 'cursor', 'opencode', 'windsurf'],
      daemonOnlineCount: 2,
      activeCapsules: 42,
      coldCapsules: 11,
      deadEndsCount: 7,
      astGreen: 34,
      astDrifted: 1,
      astOrphaned: 0,
      secretsScrubbed: 4,
      autoInvariants: 5,
      recallsTotal: 318,
      updatedAt: isoAgo(2),
    },
    recentDreamRuns: [
      {
        id: 'dr_01',
        mode: 'managed',
        model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        status: 'completed',
        dryRun: false,
        synthesizedCreated: 6,
        contradictionsResolved: 2,
        staleArchived: 2,
        notesReviewed: 14,
        linksCreated: 6,
        archivedCount: 2,
        durationMs: 4120,
        createdAt: isoAgo(180),
      },
      {
        id: 'dr_02',
        mode: 'managed',
        model: '@cf/qwen/qwen2.5-coder-32b-instruct',
        status: 'completed',
        dryRun: false,
        synthesizedCreated: 4,
        contradictionsResolved: 1,
        staleArchived: 1,
        notesReviewed: 9,
        linksCreated: 4,
        archivedCount: 1,
        durationMs: 3680,
        createdAt: isoAgo(60 * 24),
      },
      {
        id: 'dr_03',
        mode: 'managed',
        model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        status: 'completed',
        dryRun: false,
        synthesizedCreated: 9,
        contradictionsResolved: 3,
        staleArchived: 3,
        notesReviewed: 18,
        linksCreated: 9,
        archivedCount: 3,
        durationMs: 5240,
        createdAt: isoAgo(60 * 48),
      },
    ],
    dreamSummary: {
      enabled: true,
      mode: 'managed',
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      schedule: 'daily',
      inboxThreshold: 12,
      totalRuns: 18,
      merged: 19,
      contradictionsResolved: 6,
      staleArchived: 6,
      monthlyRunsUsed: 18,
      monthlyQuota: 400,
      lastRunAt: isoAgo(180),
    },
    authSecurity: {
      hasPassword: true,
      emailVerified: true,
      oauthProviders: ['github', 'google'],
    },
  };
}

const DEMO_DREAM_MODELS = [
  { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3 70B', description: 'Balanced cross-note reasoning & synthesis.' },
  { id: '@cf/google/gemma-4-26b-a4b-it', label: 'Gemma 4 26B', description: 'Fast instruction-following for structured notes.' },
  { id: '@cf/openai/gpt-oss-120b', label: 'GPT-OSS 120B', description: 'Deep multi-hop synthesis across older workstreams.' },
  { id: '@cf/qwen/qwen2.5-coder-32b-instruct', label: 'Qwen 2.5 Coder 32B', description: 'Code-aware decisions, architecture & dead ends.' },
  { id: '@cf/zai-org/glm-4.7-flash', label: 'GLM-4.7 Flash', description: 'Ultra-low-latency background consolidation.' },
  { id: '@cf/meta/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B', description: 'Long-context transcript summarization.' },
  { id: '@cf/openai/gpt-oss-20b', label: 'GPT-OSS 20B', description: 'Lightweight rapid cleanup & tagging.' },
];

function startDemoServer(cliHtmlMap) {
  const wsData = buildDemoWorkspaceData();
  const demoJwt = makeDemoJwt();
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const p = decodeURIComponent(reqUrl.pathname);

    if (p.startsWith('/cli-capture/')) {
      const key = p.slice('/cli-capture/'.length);
      const html = cliHtmlMap.get(key);
      if (html) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
    }

    if (p === '/api/v1/auth/oauth/config') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ providers: { google: true, github: true }, turnstileSiteKey: '' }));
      return;
    }
    if (p === '/api/v1/auth/refresh') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          uid: 'u_demo_ph_01',
          email: 'alex@acme.dev',
          displayName: 'Alex Rivera',
          emailVerified: true,
          idToken: demoJwt,
          refreshToken: 'demo_refresh_tok_ph',
        })
      );
      return;
    }
    if (p === '/api/v1/workspace') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(wsData));
      return;
    }
    if (p === '/api/v1/dream/config') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          plan: 'pro',
          managedAllowed: true,
          config: {
            enabled: true,
            mode: 'managed',
            model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
            schedule: 'daily',
            inboxThreshold: 12,
          },
          availableModels: DEMO_DREAM_MODELS,
          monthlyRunsUsed: 18,
          monthlyQuota: 400,
        })
      );
      return;
    }
    if (p === '/api/v1/dream/runs') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          runs: wsData.recentDreamRuns,
          monthlyRunsUsed: 18,
          monthlyQuota: 400,
        })
      );
      return;
    }
    if (p === '/api/v1/analytics/event') {
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (p.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (p.startsWith('/fonts/')) {
      const fp = path.join(FONTS_DIR, path.basename(p));
      if (fs.existsSync(fp)) {
        res.writeHead(200, { 'Content-Type': contentTypeFor(fp) });
        fs.createReadStream(fp).pipe(res);
        return;
      }
    }

    let candidate = path.resolve(DIST_DIR, '.' + (p === '/' ? '/index.html' : p));
    if (!candidate.startsWith(DIST_DIR) || !fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
      candidate = path.join(DIST_DIR, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': contentTypeFor(candidate) });
    fs.createReadStream(candidate).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}`, demoJwt });
    });
  });
}

function runVigillCli() {
  const tmpStore = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-ph-cli-'));
  try {
    const run = (args) =>
      execFileSync(VIGILL_BIN, ['--store', tmpStore, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();

    run([
      'remember',
      '-t',
      'Use transactional outbox for Stripe webhooks',
      '-b',
      'Commit webhook events inside the same Postgres transaction before dispatching async workers so retries never drop or duplicate charges.',
      '--kind',
      'decision',
      '--tags',
      'payments,webhooks,postgres',
      '--pinned',
    ]);
    run([
      'dead-end',
      '--attempt',
      'Increase PgBouncer pool size to 500 in session mode',
      '--evidence',
      'Exhausted Postgres max_connections under burst traffic; switched to transaction pooling at pool_size=40.',
    ]);
    run([
      'remember',
      '-t',
      'PKCE OAuth callbacks require exact loopback port preservation',
      '-b',
      'CLI browser sign-in must preserve the dynamic 127.0.0.1 callback URL across OAuth account-switch redirects.',
      '--kind',
      'fact',
      '--tags',
      'auth,oauth,cli',
    ]);
    const fakeKey = 'sk-live-51NxDemoFakeKey99887766554433221100aabbcc';
    run([
      'remember',
      '-t',
      'Rotate staging billing webhook token',
      '-b',
      `Webhook endpoint verified with token ${fakeKey} before vault migration.`,
      '--kind',
      'procedure',
      '--tags',
      'security,billing',
    ]);

    const briefOut = run(['brief']);
    const recallOut = run(['recall', 'stripe webhook retries']);
    const impactOut = run(['impact']);

    const procDir = path.join(tmpStore, 'brain/procedures');
    const procFiles = fs.existsSync(procDir) ? fs.readdirSync(procDir).filter((f) => f.endsWith('.md')) : [];
    const redactedMd = procFiles.length ? fs.readFileSync(path.join(procDir, procFiles[0]), 'utf8').trim() : '';

    const decDir = path.join(tmpStore, 'brain/decisions');
    const decFiles = fs.existsSync(decDir) ? fs.readdirSync(decDir).filter((f) => f.endsWith('.md')) : [];
    const decisionMd = decFiles.length ? fs.readFileSync(path.join(decDir, decFiles[0]), 'utf8').trim() : '';

    if (!redactedMd.includes('[REDACTED') || redactedMd.includes(fakeKey)) {
      throw new Error('Expected vigill CLI to scrub fake sk-live key to [REDACTED:api-secret-key]!');
    }

    return { briefOut, recallOut, impactOut, redactedMd, decisionMd, procFileName: procFiles[0] || 'rotate-token.md', decFileName: decFiles[0] || 'decision.md' };
  } finally {
    fs.rmSync(tmpStore, { recursive: true, force: true });
  }
}

function colorizeBrief(text, dark) {
  const cKey = dark ? '#7AB0FF' : '#1A56DB';
  const cSec = dark ? '#A5B4FC' : '#3B5BDB';
  const cPin = dark ? '#FBBF24' : '#B45309';
  const cDim = dark ? '#8B949E' : '#5F6368';
  const cStr = dark ? '#93C5FD' : '#0F52BA';
  const cBody = dark ? '#E6EDF3' : '#1F2328';
  const lines = text.split('\n');
  const pinnedIdx = lines.findIndex((l) => l.startsWith('pinned:'));
  const keepLines =
    pinnedIdx >= 0
      ? [...lines.slice(0, 14), ...lines.slice(pinnedIdx, pinnedIdx + 7)]
      : lines.slice(0, 20);
  return keepLines
    .map((line) => {
      const esc = escapeHtml(line);
      if (line.startsWith('#')) return `<span style="color:${cDim}">${esc}</span>`;
      if (line.startsWith('  - ')) {
        if (line.includes('dec-')) return `<span style="color:${cPin}">${esc}</span>`;
        if (line.includes('de-')) return `<span style="color:${dark ? '#FCA5A5' : '#B91C1C'}">${esc}</span>`;
        return `<span style="color:${cBody}">${esc}</span>`;
      }
      const m = line.match(/^([a-z_]+:)(.*)$/);
      if (m) {
        return `<span style="color:${cSec}">${escapeHtml(m[1])}</span><span style="color:${cStr}">${escapeHtml(m[2])}</span>`;
      }
      const m2 = line.match(/^(\s+[a-z0-9_-]+:)(.*)$/);
      if (m2) {
        return `<span style="color:${cKey}">${escapeHtml(m2[1])}</span><span style="color:${cBody}">${escapeHtml(m2[2])}</span>`;
      }
      return `<span style="color:${cBody}">${esc}</span>`;
    })
    .join('\n');
}

function colorizeRecall(text, dark) {
  const cPin = dark ? '#FBBF24' : '#B45309';
  const cAccent = dark ? '#7AB0FF' : '#1A73E8';
  const cBody = dark ? '#E6EDF3' : '#1F2328';
  const cDim = dark ? '#9AA4B2' : '#57606A';
  return text
    .split('\n')
    .map((line) => {
      const esc = escapeHtml(line);
      if (line.startsWith('[decision')) {
        return esc
          .replace('[decision | active]', `<span style="color:${cAccent};font-weight:600">[decision | active]</span>`)
          .replace('[pinned]', `<span style="color:${cPin};font-weight:600">[pinned]</span>`);
      }
      if (line.startsWith('  Use ')) return `<span style="color:${cBody};font-weight:600">${esc}</span>`;
      return `<span style="color:${cDim}">${esc}</span>`;
    })
    .join('\n');
}

function colorizeImpact(text, dark) {
  const cHead = dark ? '#7AB0FF' : '#1A73E8';
  const cOk = dark ? '#86EFAC' : '#166534';
  const cDim = dark ? '#8B949E' : '#6B7280';
  const cBody = dark ? '#E6EDF3' : '#1F2328';
  return text
    .split('\n')
    .map((line) => {
      const esc = escapeHtml(line);
      if (line.startsWith('Vigill Impact')) return `<span style="color:${cHead};font-weight:600">${esc}</span>`;
      if (line.startsWith('---')) return `<span style="color:${cDim}">${esc}</span>`;
      if (line.includes('Secrets scrubbed:') || line.includes('Dead ends active:') || line.includes('1 green')) {
        return `<span style="color:${cOk}">${esc}</span>`;
      }
      return `<span style="color:${cBody}">${esc}</span>`;
    })
    .join('\n');
}

function colorizeRedactedMd(text, dark) {
  const cKey = dark ? '#7AB0FF' : '#1A56DB';
  const cRed = dark ? '#FCA5A5' : '#B91C1C';
  const cRedBg = dark ? 'rgba(239,68,68,0.18)' : 'rgba(220,38,38,0.10)';
  const cDim = dark ? '#8B949E' : '#6B7280';
  const cBody = dark ? '#E6EDF3' : '#1F2328';
  return text
    .split('\n')
    .filter((line) => !line.startsWith('created_at:') && !line.startsWith('updated_at:') && !line.startsWith('last_accessed_at:') && !line.startsWith('access_count:') && !line.startsWith('supersedes:'))
    .map((line) => {
      let esc = escapeHtml(line);
      if (line === '---') return `<span style="color:${cDim}">${esc}</span>`;
      if (line.includes('REDACTED')) {
        esc = esc.replace(/\[REDACTED[^\]]*\]/g, (m) => `<span style="color:${cRed};background:${cRedBg};padding:1px 5px;border-radius:4px;font-weight:600">${m}</span>`);
        return `<span style="color:${cBody}">${esc}</span>`;
      }
      const m = line.match(/^([a-z_]+:)(.*)$/);
      if (m) return `<span style="color:${cKey}">${escapeHtml(m[1])}</span><span style="color:${cBody}">${escapeHtml(m[2])}</span>`;
      return `<span style="color:${cBody}">${esc}</span>`;
    })
    .join('\n');
}

function terminalPageHtml({ title, theme, bodyHtml }) {
  const dark = theme === 'dark';
  const bg = dark ? '#0D1017' : '#F8F9FA';
  const bar = dark ? '#141923' : '#ECEEF2';
  const border = dark ? 'rgba(255,255,255,0.09)' : 'rgba(17,24,39,0.11)';
  const titleColor = dark ? '#9AA4B2' : '#4B5563';
  const bodyColor = dark ? '#E6EDF3' : '#1F2328';
  const badgeBg = dark ? 'rgba(66,133,244,0.16)' : 'rgba(26,115,232,0.10)';
  const badgeFg = dark ? '#8AB4F8' : '#1A73E8';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: "JetBrains Mono";
    src: url("/fonts/JetBrainsMono-Variable.woff2") format("woff2");
    font-weight: 100 800;
    font-display: swap;
  }
  @font-face {
    font-family: "Inter";
    src: url("/fonts/Inter-Variable.woff2") format("woff2");
    font-weight: 100 900;
    font-display: swap;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1280px;
    height: 800px;
    overflow: hidden;
    background: ${bg};
    color: ${bodyColor};
    font-family: "JetBrains Mono", monospace;
    -webkit-font-smoothing: antialiased;
  }
  .chrome {
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 20px;
    background: ${bar};
    border-bottom: 1px solid ${border};
  }
  .dots { display: flex; gap: 8px; }
  .dot { width: 12px; height: 12px; border-radius: 50%; }
  .dot.r { background: #FF5F57; }
  .dot.y { background: #FEBC2E; }
  .dot.g { background: #28C840; }
  .title { font-family: "Inter", sans-serif; font-size: 13px; font-weight: 500; color: ${titleColor}; letter-spacing: -0.01em; }
  .pill { font-family: "Inter", sans-serif; font-size: 11px; font-weight: 600; color: ${badgeFg}; background: ${badgeBg}; padding: 4px 10px; border-radius: 999px; letter-spacing: 0.01em; }
  .screen {
    padding: 20px 28px 22px;
    font-size: 13.6px;
    line-height: 1.44;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .cmd {
    display: block;
    margin-bottom: 8px;
    font-weight: 600;
    color: ${dark ? '#FFFFFF' : '#111827'};
  }
  .prompt { color: ${dark ? '#8AB4F8' : '#1A73E8'}; margin-right: 8px; }
  .sep {
    height: 1px;
    background: ${border};
    margin: 16px 0 14px;
  }
  .block-label {
    font-family: "Inter", sans-serif;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${titleColor};
    margin-bottom: 6px;
  }
</style>
</head>
<body>
  <div class="chrome">
    <div class="dots"><div class="dot r"></div><div class="dot y"></div><div class="dot g"></div></div>
    <div class="title">${escapeHtml(title)}</div>
    <div class="pill">vigill 0.5.0 · live CLI</div>
  </div>
  <div class="screen">${bodyHtml}</div>
</body>
</html>`;
}

function launchChrome() {
  const bin = CHROME_CANDIDATES.find((c) => fs.existsSync(c));
  if (!bin) throw new Error('Playwright Chromium not found');
  const proc = spawn(
    bin,
    [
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
      '--window-size=1440,900',
      '--force-device-scale-factor=2',
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error(`Chrome timeout:\n${stderrBuf}`)), 15000);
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
      reject(new Error(`Chrome exited (${code}):\n${stderrBuf}`));
    });
  });
}

async function openCdp(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const cid = id++;
      pending.set(cid, { resolve, reject });
      ws.send(JSON.stringify({ id: cid, method, params }));
    });
  return { ws, send };
}

async function capturePage(cdp, { url, width, height, outPath, initScript = '', waitMs = 1100 }) {
  let scriptId = null;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: false,
  });
  if (initScript) {
    const added = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: initScript });
    scriptId = added.identifier;
  }
  await cdp.send('Page.navigate', { url });
  await new Promise((r) => setTimeout(r, 300));
  for (let i = 0; i < 60; i++) {
    const res = await cdp.send('Runtime.evaluate', {
      expression: 'document.readyState === "complete"',
      returnByValue: true,
    });
    if (res?.result?.value) break;
    await new Promise((r) => setTimeout(r, 120));
  }
  await cdp.send('Runtime.evaluate', {
    expression: 'document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : Promise.resolve(true)',
    awaitPromise: true,
    returnByValue: true,
  });
  await new Promise((r) => setTimeout(r, waitMs));
  // Normalize local dev origin inside landing install snippet text for clean production display
  await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const origin = window.location.origin;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue && node.nodeValue.includes(origin)) {
          node.nodeValue = node.nodeValue.split(origin).join('https://vigill.dev');
        }
      }
      return true;
    })()`,
    returnByValue: true,
  });
  await new Promise((r) => setTimeout(r, 120));
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
  if (scriptId) {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  }
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`Captured ${path.basename(outPath)} (${width*2}x${height*2}, ${kb} KB)`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('Running real vigill 0.5.0 CLI to capture verbatim output...');
  const cli = runVigillCli();
  fs.writeFileSync(
    path.join(OUT_DIR, 'cli-metadata.json'),
    JSON.stringify({ decFileName: cli.decFileName, procFileName: cli.procFileName, redactedVerified: cli.redactedMd.includes('[REDACTED]') }, null, 2)
  );
  console.log('Real CLI scrubbing verified:', cli.redactedMd.includes('[REDACTED'));

  const cliHtmlMap = new Map();
  cliHtmlMap.set(
    'brief-dark.html',
    terminalPageHtml({
      title: 'alex@macbook:~/payments-api  —  vigill brief & recall',
      theme: 'dark',
      bodyHtml:
        `<div class="cmd"><span class="prompt">$</span>vigill brief</div>` +
        `${colorizeBrief(cli.briefOut, true)}` +
        `<div class="sep"></div>` +
        `<div class="cmd"><span class="prompt">$</span>vigill recall "stripe webhook retries"</div>` +
        `${colorizeRecall(cli.recallOut, true)}`,
    })
  );
  cliHtmlMap.set(
    'impact-light.html',
    terminalPageHtml({
      title: 'alex@fedora:~/.vigill/brain  —  local secret redaction & impact',
      theme: 'light',
      bodyHtml:
        `<div class="block-label">Real saved note — procedures/${escapeHtml(cli.procFileName)}</div>` +
        `<div class="cmd"><span class="prompt">$</span>cat ~/.vigill/brain/procedures/${escapeHtml(cli.procFileName)}</div>` +
        `${colorizeRedactedMd(cli.redactedMd, false)}` +
        `<div class="sep"></div>` +
        `<div class="cmd"><span class="prompt">$</span>vigill impact</div>` +
        `${colorizeImpact(cli.impactOut, false)}`,
    })
  );

  const { server, origin, demoJwt } = await startDemoServer(cliHtmlMap);
  const { proc: chrome, port } = await launchChrome();

  try {
    const cdp = await openCdp(port);
    await cdp.send('Page.enable');

    // 1. Real CLI terminal captures (2x retina 1280x800 -> 2560x1600)
    await capturePage(cdp, {
      url: `${origin}/cli-capture/brief-dark.html`,
      width: 1280,
      height: 800,
      outPath: path.join(OUT_DIR, 'cli-brief-recall-dark.png'),
      waitMs: 500,
    });
    await capturePage(cdp, {
      url: `${origin}/cli-capture/impact-light.html`,
      width: 1280,
      height: 800,
      outPath: path.join(OUT_DIR, 'cli-impact-redact-light.png'),
      waitMs: 500,
    });

    // 2. Real Web screenshots (2x retina 1440x900 -> 2880x1800)
    const demoSession = JSON.stringify({
      uid: 'u_demo_ph_01',
      email: 'alex@acme.dev',
      displayName: 'Alex Rivera',
      emailVerified: true,
      idToken: demoJwt,
      refreshToken: 'demo_refresh_tok_ph',
    });

    const mkInit = (theme, authed = false) => `
      try {
        window.localStorage.setItem('vigill_theme', '${theme}');
        window.localStorage.setItem('vigill_analytics_consent_v1', 'granted');
        ${authed ? `window.localStorage.setItem('vigill_cloud_session_v1', ${JSON.stringify(demoSession)});` : `window.localStorage.removeItem('vigill_cloud_session_v1');`}
      } catch (_e) {}
    `;

    const webTargets = [
      { route: '/', theme: 'dark', authed: false, file: 'web-landing-dark.png', waitMs: 1400 },
      { route: '/', theme: 'light', authed: false, file: 'web-landing-light.png', waitMs: 1400 },
      { route: '/benchmarks', theme: 'light', authed: false, file: 'web-benchmarks-light.png', waitMs: 1100 },
      { route: '/benchmarks', theme: 'dark', authed: false, file: 'web-benchmarks-dark.png', waitMs: 1100 },
      { route: '/pricing', theme: 'dark', authed: false, file: 'web-pricing-dark.png', waitMs: 1000 },
      { route: '/app', theme: 'dark', authed: true, file: 'web-workspace-dark.png', waitMs: 1500 },
      { route: '/app', theme: 'light', authed: true, file: 'web-workspace-light.png', waitMs: 1500 },
      { route: '/app/dream', theme: 'light', authed: true, file: 'web-dream-light.png', waitMs: 1300 },
    ];

    for (const t of webTargets) {
      await capturePage(cdp, {
        url: `${origin}${t.route}`,
        width: 1440,
        height: 900,
        outPath: path.join(OUT_DIR, t.file),
        initScript: mkInit(t.theme, t.authed),
        waitMs: t.waitMs,
      });
    }

    cdp.ws.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
