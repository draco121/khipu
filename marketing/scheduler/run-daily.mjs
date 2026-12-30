#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { publishViaChrome } from './publish-chrome.mjs';

export const REGISTERED_COMPOSITIONS = new Set([
  'VigillFormatA-Race',
  'VigillFormatB-TerminalDrama',
  'VigillFormatC-DataSlam',
  'VigillFormatD-MarkdownTour',
  'VigillFormatE-ZeroKnowledge',
  'VigillFormatF-LoopTake',
  'VigillCarouselStill',
]);

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'to', 'of', 'in', 'on', 'with', 'across', 'from',
  'your', 'you', 'one', 'all', 'that', 'this', 'is', 'are', 'be', 'it', 'we', 'my', 'by',
  'at', 'how', 'why', 'what', 'when', 'vigill', 'dev', 'tools', 'tool', 'coding', 'ai',
]);

const TOPIC_RULES = [
  { tag: 'product-hunt-launch', re: /\b(live on product hunt|launching on product hunt|product hunt today|3 days to product hunt|t-3(?: days)? to product hunt|product hunt launch)\b/i },
  { tag: 'rate-limit-handoff', re: /\b(rate limit|usage limit|14:20|00:08|same bug\.?\s*two developers)\b/i },
  { tag: 'manual-handoffs-amnesia', re: /\b(pouring (?:a ton of )?context|writing (?:huge|giant|2,000-word) handoffs|wakes up with amnesia|every tool switch wipes|re-explaining yesterday)\b/i },
  { tag: 'dead-ends-webhook-loop', re: /\b(failed webhook|already tried that|repeating (?:your )?worst mistake|skips what failed)\b/i },
  { tag: 'benchmarks-longmemeval', re: /\b(82\.7%|longmemeval|2,827 unseen)\b/i },
  { tag: 'safe-abstention', re: /\b(100%\s+safe abstention|30\/30|97\.8%\s+trick-safe)\b/i },
  { tag: 'locomo-dreaming-lift', re: /\b(76\.7%\s+locomo|\+15\.0?\s*pts|\+35\.5\s*pts)\b/i },
  { tag: 'personamem-compression', re: /\b(96\.2%|personamem-32k)\b/i },
  { tag: 'ast-code-anchoring', re: /\b(9-language|9 programming languages|ast)\b/i },
  { tag: 'seven-open-weight-models', re: /\b(7 open-weight|seven open-weight|qwen 2\.5 coder|gemma 4 26b)\b/i },
  { tag: 'pq-e2ee-secret-redaction', re: /\b(ml-kem-768|x25519|zero-knowledge|unreadable ciphertext|accidentally paste an api key)\b/i },
  { tag: 'device-revoke-uninstall', re: /\b(revoke|vigill uninstall|ghost devices)\b/i },
  { tag: 'plain-markdown-obsidian', re: /\b(obsidian|plain markdown|vs code)\b/i },
];

function tokenizeForDedupe(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function jaccardSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function extractTopicTags(text, explicitTopics = []) {
  const tags = new Set((explicitTopics || []).map((t) => String(t).toLowerCase()));
  const str = String(text || '');
  for (const rule of TOPIC_RULES) {
    if (rule.re.test(str)) tags.add(rule.tag);
  }
  return [...tags];
}

export function loadExistingPublishedInventory(repoRoot) {
  const invPath = path.join(repoRoot, 'marketing', 'campaign', 'existing-published.json');
  let inventory = { channels: {} };
  if (fs.existsSync(invPath)) {
    try {
      inventory = JSON.parse(fs.readFileSync(invPath, 'utf8'));
    } catch {
      inventory = { channels: {} };
    }
  }

  const priorReceipts = [];
  const pubRoot = path.join(repoRoot, 'marketing', 'campaign', 'published');
  if (fs.existsSync(pubRoot)) {
    for (const dayDir of fs.readdirSync(pubRoot)) {
      const fullDir = path.join(pubRoot, dayDir);
      if (!fs.statSync(fullDir).isDirectory()) continue;
      for (const file of fs.readdirSync(fullDir)) {
        if (!file.endsWith('.receipt.json')) continue;
        try {
          priorReceipts.push(JSON.parse(fs.readFileSync(path.join(fullDir, file), 'utf8')));
        } catch {
          // ignore malformed receipt
        }
      }
    }
  }

  return { inventory, priorReceipts };
}

export function checkDeduplicationOverlap(item, targetPlatforms, inventoryData) {
  const { inventory = { channels: {} }, priorReceipts = [] } = inventoryData || {};
  const itemText = [item.title, item.hook, item.caption, item.voiceoverScript].filter(Boolean).join(' ');
  const itemTokens = tokenizeForDedupe(`${item.title || ''} ${item.hook || ''} ${item.caption || ''}`);
  const itemTags = extractTopicTags(itemText, item.topics || []);

  const conflicts = [];

  for (const platform of targetPlatforms) {
    const chItems = inventory?.channels?.[platform]?.items || [];
    for (const existing of chItems) {
      if (existing.itemId && existing.itemId === item.id) continue; // handled by idempotency

      const exText = [existing.title, existing.caption, ...(existing.hooks || [])].filter(Boolean).join(' ');
      const exTokens = tokenizeForDedupe(`${existing.title || ''} ${existing.caption || ''}`);
      const exTags = extractTopicTags(exText, existing.topics || []);

      const sim = jaccardSimilarity(itemTokens, exTokens);
      const sharedHighSignalTags = itemTags.filter((t) => exTags.includes(t) && t !== 'plain-markdown-obsidian');

      // Check PH launch already live
      if (
        sharedHighSignalTags.includes('product-hunt-launch') &&
        (existing.topics?.includes('product-hunt-launch') || exTags.includes('product-hunt-launch'))
      ) {
        conflicts.push({
          platform,
          url: existing.url,
          reason: `Overlaps existing Product Hunt launch post on ${platform}: ${existing.title || existing.url}`,
        });
        continue;
      }

      // Check hook/concept overlap on same platform
      if (sim >= 0.42 || sharedHighSignalTags.some((t) => ['rate-limit-handoff', 'manual-handoffs-amnesia', 'dead-ends-webhook-loop'].includes(t))) {
        conflicts.push({
          platform,
          url: existing.url,
          similarity: Number(sim.toFixed(2)),
          sharedTags: sharedHighSignalTags,
          reason: `Overlaps existing ${platform} content (${existing.url}): sim=${sim.toFixed(2)}, tags=[${sharedHighSignalTags.join(', ')}]`,
        });
      }
    }

    // Check prior campaign receipts for different itemIds sharing the same hook
    for (const receipt of priorReceipts) {
      if (receipt.id === item.id) continue;
      const pubPlat = (receipt.platforms || []).find((p) => p.platform === platform && p.status === 'published');
      if (!pubPlat) continue;
      const recTokens = tokenizeForDedupe(`${receipt.title || ''} ${receipt.caption || ''}`);
      const sim = jaccardSimilarity(itemTokens, recTokens);
      if (sim >= 0.5) {
        conflicts.push({
          platform,
          url: pubPlat.liveUrl || receipt.id,
          similarity: Number(sim.toFixed(2)),
          reason: `Overlaps prior published campaign receipt ${receipt.id} on ${platform} (sim=${sim.toFixed(2)})`,
        });
      }
    }
  }

  // Also check if Product Hunt launch itself already occurred
  if (targetPlatforms.includes('producthunt')) {
    const phItems = inventory?.channels?.producthunt?.items || [];
    if (phItems.some((p) => p.status === 'launching_today' || p.type === 'launch')) {
      conflicts.push({
        platform: 'producthunt',
        url: phItems[0].url,
        reason: 'Product Hunt launch is already live in existing-published.json',
      });
    }
  }

  return {
    detected: conflicts.length > 0,
    conflicts,
    conflictingUrls: [...new Set(conflicts.map((c) => c.url).filter(Boolean))],
    reason: conflicts.map((c) => c.reason).join('; '),
  };
}

export function analyzeCalendarOverlaps(calendar, inventoryData) {
  const { priorReceipts = [] } = inventoryData || {};
  const publishedByItemPlatform = new Map();
  for (const r of priorReceipts) {
    const set = publishedByItemPlatform.get(r.id) || new Set();
    for (const p of r.platforms || []) {
      if (p.status === 'published') set.add(p.platform);
    }
    publishedByItemPlatform.set(r.id, set);
  }

  const flagged = [];
  for (const dayObj of calendar.days || []) {
    for (const item of dayObj.items || []) {
      const donePlatforms = publishedByItemPlatform.get(item.id) || new Set();
      const targetPlatforms = [item.platform, ...(item.secondaryPlatforms || [])]
        .map((p) => p.toLowerCase())
        .filter((p) => !donePlatforms.has(p));
      if (targetPlatforms.length === 0) continue;

      const res = checkDeduplicationOverlap(item, targetPlatforms, inventoryData);
      if (res.detected) {
        flagged.push({
          day: dayObj.day,
          id: item.id,
          platforms: targetPlatforms,
          conflicts: res.conflicts,
        });
      }
    }
  }
  return flagged;
}

export function loadEnvFile(envFilePath) {
  if (!envFilePath || !fs.existsSync(envFilePath)) return {};
  const out = {};
  const raw = fs.readFileSync(envFilePath, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function resolveCanvasConfig(overrides = {}) {
  const homeDir = process.env.HOME || '';
  const envPath =
    overrides.canvasEnvPath ||
    process.env.CANVAS_ENV_FILE ||
    (homeDir ? path.join(homeDir, '.vigill', 'canvas.env') : '');
  const fileEnv = loadEnvFile(envPath);

  const host = overrides.canvasHost || process.env.CANVAS_HOST || fileEnv.CANVAS_HOST || '127.0.0.1';
  const port = overrides.canvasPort || process.env.CANVAS_PORT || fileEnv.CANVAS_PORT || '7440';
  const secret = String(
    overrides.canvasSecret || process.env.CANVAS_AUTH_SECRET || fileEnv.CANVAS_AUTH_SECRET || ''
  ).trim();
  const baseUrl = overrides.canvasUrl || `http://${host}:${port}`;
  return { baseUrl, secret, envPath };
}

export function computeCampaignDay(startDateStr, now = new Date()) {
  if (!startDateStr) return 1;
  const start = new Date(`${startDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return 1;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.floor((todayUtc - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  return Math.max(1, Math.min(30, diffDays));
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`
  );
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, filePath);
}

async function canvasGetState(baseUrl, secret) {
  const resp = await fetch(`${baseUrl}/api/state`, {
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    throw new Error(`Canvas GET /api/state failed (${resp.status})`);
  }
  const data = await resp.json();
  return data.state;
}

async function canvasUpsert(baseUrl, secret, payload) {
  const resp = await fetch(`${baseUrl}/api/internal/upsert`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    const bodyText = await resp.text().catch(() => '');
    throw new Error(`Canvas POST /api/internal/upsert failed (${resp.status}): ${bodyText}`);
  }
  return resp.json();
}

export function buildStoryboardFromCalendarItem(item) {
  const isCarousel = item.type === 'carousel' || item.compositionId === 'VigillCarouselStill';
  const shaderMode = item.primaryTheme === 'light' ? 'ascii' : 'dot-matrix';
  const altTheme = item.primaryTheme === 'light' ? 'dark' : 'light';
  const altShader = altTheme === 'light' ? 'ascii' : 'dot-matrix';
  const productViews = Array.isArray(item.productViews) && item.productViews.length > 0
    ? item.productViews
    : ['screenshots/web-landing-light.png'];

  const base = {
    id: item.id,
    day: item.day,
    platform: item.platform,
    type: isCarousel ? 'carousel' : 'video',
    formatId: item.formatId,
    aspectRatio: item.aspectRatio,
    width: item.width,
    height: item.height,
    fps: item.fps || 30,
    targetDurationSec: isCarousel ? 1 : item.targetDurationSec || 24,
    compositionId: item.compositionId,
    primaryTheme: item.primaryTheme || 'dark',
    shaderPlan: {
      backdrop: item.shaderBackdrop || 'landing-continuous',
      scenes: [
        `${shaderMode} (${item.primaryTheme === 'light' ? 'Mineral Paper' : 'Obsidian Ink'})`,
        `${altShader} (${altTheme === 'light' ? 'Mineral Paper' : 'Obsidian Ink'})`,
      ],
    },
    motionSpec: {
      curves: [
        'cubic-bezier(0.23, 1, 0.32, 1)',
        'cubic-bezier(0.215, 0.61, 0.355, 1)',
        'cubic-bezier(0.645, 0.045, 0.355, 1)',
      ],
      idleWobble: false,
      cssBlurForbidden: true,
    },
    typography: {
      display: 'Plus Jakarta Sans',
      mono: 'JetBrains Mono',
    },
    productViews,
    copy: {
      title: String(item.title || '').replace(/\s*—\s*/g, ': '),
      caption: String(item.caption || '').replace(/\s*—\s*/g, ', '),
      hashtags: item.hashtags || ['#aicoding', '#devtools', '#localfirst'],
      tags: item.tags || [],
      altText: item.altText || '',
      ...(item.threadsTopicTag ? { threadsTopicTag: item.threadsTopicTag } : {}),
      ...(item.xCommunity ? { xCommunity: item.xCommunity } : {}),
      ...(item.subreddit ? { subreddit: item.subreddit } : {}),
      ...(item.flair ? { flair: item.flair } : {}),
      ...(Array.isArray(item.threadReplies) && item.threadReplies.length > 0
        ? { threadReplies: item.threadReplies.map((r) => String(r || '').replace(/\s*—\s*/g, ', ')) }
        : {}),
      utmUrl: item.utmUrl,
      generateSrt: !isCarousel,
    },
    antiSlopCheck: {
      moats: Array.isArray(item.moats) && item.moats.length > 0
        ? item.moats
        : ['39 ms median local search', '0 LLM calls on save with plain Markdown notes'],
      noBinarySizeTrivia: true,
      noInternalPathsOrYaml: true,
      noAiSlopWords: true,
      distinctRationale: `Day ${item.day} ${item.platform} ${item.formatId} (${item.aspectRatio}, ${item.primaryTheme})`,
    },
  };

  if (isCarousel) {
    base.slides = [
      {
        index: 0,
        theme: item.primaryTheme || 'dark',
        shader: shaderMode,
        eyebrow: `Day ${String(item.day).padStart(2, '0')} · Verified Proof`,
        headline: [item.hook || item.title, 'Zero extra servers.'],
        accentLineIndex: 1,
        body: item.caption,
        screenshot: productViews[0],
        footerCta: 'Slide 1/3 · Architecture →',
      },
      {
        index: 1,
        theme: altTheme,
        shader: altShader,
        eyebrow: 'Measured Benchmarks',
        headline: ['82.7% LongMemEval.', '100% safe abstention.'],
        accentLineIndex: 1,
        body: '39 ms local search with 0 LLM calls on save across 6 AI coding tools and plain Markdown notes.',
        metrics: [
          { value: '39 ms', label: 'Median recall' },
          { value: '0 calls', label: 'LLM on save' },
          { value: '30/30', label: 'Safe abstention' },
        ],
        footerCta: 'Slide 2/3 · Zero-knowledge sync →',
      },
      {
        index: 2,
        theme: item.primaryTheme || 'dark',
        shader: shaderMode,
        eyebrow: 'Starter $0 Forever · 2 Devices',
        headline: ['One calm memory.', 'All 6 AI coding tools.'],
        accentLineIndex: 1,
        body: 'Secrets redact locally before saving and sync locks client-side with ML-KEM-768 + X25519.',
        screenshot: productViews[1] || productViews[0],
        footerCta: 'vigill.dev',
      },
    ];
  } else {
    const dur = item.targetDurationSec || 24;
    const mid = Number((dur * 0.5).toFixed(1));
    const endCue = Number((dur * 0.82).toFixed(1));
    base.voiceover = {
      voiceId: 'CwhRBWXzGAHq8TQ4Fs17',
      modelId: 'eleven_multilingual_v2',
      script: String(item.voiceoverScript || item.caption || '').replace(/\s*—\s*/g, ', '),
    };
    base.scenes = [
      {
        id: 's1-hook',
        label: '1. Hook & Context',
        startSec: 0,
        endSec: mid,
        theme: item.primaryTheme || 'dark',
        shaderMode,
        headline: [item.hook || item.title, 'One shared local memory.'],
        accentLineIndex: 1,
        screenshot: productViews[0],
      },
      {
        id: 's2-proof',
        label: '2. Verified Moat Proof',
        startSec: mid,
        endSec: endCue,
        theme: altTheme,
        shaderMode: altShader,
        headline: ['39 ms local search.', '0 LLM calls on save.'],
        accentLineIndex: 1,
        screenshot: productViews[1] || productViews[0],
        metric: { value: '82.7%', label: 'LongMemEval-S · 100% safe abstention' },
      },
      {
        id: 's3-cta',
        label: '3. Install CTA',
        startSec: endCue,
        endSec: dur,
        theme: item.primaryTheme || 'dark',
        shaderMode,
        headline: ['Six AI coding tools.', 'Starter $0 forever.'],
        accentLineIndex: 1,
        cta: {
          headline: 'Start free across two devices',
          command: 'curl -fsSL https://vigill.dev/install.sh | sh && vigill setup',
          subline: 'vigill.dev',
        },
      },
    ];
  }

  return base;
}

function writeStoryboardPair(repoRoot, item, storyboardObj) {
  const sbRel = item.storyboardPath || `marketing/campaign/storyboards/${item.id}.json`;
  const sbAbs = path.resolve(repoRoot, sbRel);
  const mdAbs = sbAbs.replace(/\.json$/i, '.md');
  fs.mkdirSync(path.dirname(sbAbs), { recursive: true });
  atomicWriteJson(sbAbs, storyboardObj);

  const mdLines = [
    `# Storyboard: \`${storyboardObj.id}\` (Day ${storyboardObj.day} · ${storyboardObj.platform} · ${storyboardObj.aspectRatio})`,
    '',
    `- **Format:** \`${storyboardObj.formatId}\` (\`${storyboardObj.compositionId}\`) · \`${storyboardObj.width}x${storyboardObj.height}\` @ \`30 fps\``,
    `- **Motion:** Emil Kowalski curves (\`idleWobble: false\`, zero CSS blur)`,
    `- **Typography:** \`Plus Jakarta Sans\` + \`JetBrains Mono\``,
    `- **UTM:** \`${storyboardObj.copy.utmUrl}\``,
    '',
    '## Caption',
    storyboardObj.copy.caption,
    '',
  ];
  fs.writeFileSync(mdAbs, mdLines.join('\n'), 'utf8');
  return { sbAbs, sbRel };
}

function readExistingManifest(repoRoot, day, itemId, item = null) {
  const dayTag = `day${String(day).padStart(2, '0')}`;
  const dayDir = path.join(repoRoot, 'marketing', 'videos', dayTag);
  const manifestPath = path.join(dayDir, `${itemId}-manifest.json`);
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (manifest.type === 'carousel') {
        const slides = Array.isArray(manifest.slides) ? manifest.slides : [];
        if (slides.length > 0 && slides.every((s) => fs.existsSync(s))) {
          return { manifest, manifestPath, dayDir };
        }
      } else if (manifest.video && fs.existsSync(manifest.video)) {
        return { manifest, manifestPath, dayDir };
      }
    } catch {
      return null;
    }
  }

  if (item?.mediaOverridePath) {
    const absOverride = path.resolve(repoRoot, item.mediaOverridePath);
    if (fs.existsSync(absOverride)) {
      return {
        manifest: {
          type: 'video',
          video: absOverride,
          durationSec: item.targetDurationSec || null,
          reusedFrom: item.repurposedFrom || null,
        },
        manifestPath: null,
        dayDir: path.dirname(absOverride),
      };
    }
  }

  if (item?.repurposedFrom) {
    const videosRoot = path.join(repoRoot, 'marketing', 'videos');
    if (fs.existsSync(videosRoot)) {
      for (const entry of fs.readdirSync(videosRoot)) {
        const candDir = path.join(videosRoot, entry);
        const candManifestPath = path.join(candDir, `${item.repurposedFrom}-manifest.json`);
        if (!fs.existsSync(candManifestPath)) continue;
        try {
          const manifest = JSON.parse(fs.readFileSync(candManifestPath, 'utf8'));
          if (manifest.video && fs.existsSync(manifest.video)) {
            return { manifest, manifestPath: candManifestPath, dayDir: candDir };
          }
        } catch {
          // ignore malformed reused manifest
        }
      }
    }
  }

  return null;
}

function toMarketingRel(repoRoot, absPath) {
  if (!absPath) return null;
  const marketingRoot = path.join(repoRoot, 'marketing');
  const rel = path.relative(marketingRoot, absPath);
  if (!rel || rel.startsWith('..')) return absPath;
  return rel.split(path.sep).join('/');
}

function runCommandOrFail(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  return {
    ok: res.status === 0,
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

export async function runDailyCampaign(opts = {}) {
  const repoRoot = path.resolve(opts.repoRoot || path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'));
  const calendarPath = path.resolve(repoRoot, opts.calendarPath || 'marketing/scheduler/calendar-30d.json');
  const calendar = JSON.parse(fs.readFileSync(calendarPath, 'utf8'));

  const day = Number(opts.day || computeCampaignDay(calendar.startDate));
  const dryRun = Boolean(opts.dryRun);
  const skipRender = Boolean(opts.skipRender);
  const requireApproval = Boolean(opts.requireApproval);
  const allowEarlyProductHunt = Boolean(opts.allowEarlyProductHunt);
  const syncCanvasInDryRun = Boolean(opts.syncCanvasInDryRun);
  const channelFilter = opts.channel ? String(opts.channel).toLowerCase() : null;

  const canvasCfg = resolveCanvasConfig({
    canvasUrl: opts.canvasUrl,
    canvasSecret: opts.canvasSecret,
    canvasEnvPath: opts.canvasEnvPath,
  });

  if (!canvasCfg.secret) {
    throw new Error('CANVAS_AUTH_SECRET is required (check ~/.vigill/canvas.env or env var)');
  }

  const shouldUpsert = !dryRun || syncCanvasInDryRun;

  // 1. Poll Canvas state & abort immediately if paused
  const initialState = await canvasGetState(canvasCfg.baseUrl, canvasCfg.secret);
  if (initialState?.paused === true) {
    return {
      ok: true,
      aborted: 'paused',
      day,
      results: [],
      message: 'Campaign is paused on Canvas; aborting daily run cleanly.',
    };
  }

  const dayEntry = (calendar.days || []).find((d) => Number(d.day) === day);
  if (!dayEntry) {
    throw new Error(`No schedule found for Day ${day} in ${calendarPath}`);
  }

  const items = (dayEntry.items || []).filter((item) => {
    if (!channelFilter) return true;
    const allTargets = [item.platform, ...(item.secondaryPlatforms || [])].map((p) => p.toLowerCase());
    return allTargets.includes(channelFilter);
  });

  const dayTag = `day${String(day).padStart(2, '0')}`;
  const publishedDir = path.join(repoRoot, 'marketing', 'campaign', 'published', dayTag);
  const storyboardsDir = path.join(repoRoot, 'marketing', 'campaign', 'storyboards');
  const validatorScript = path.join(repoRoot, 'marketing', 'remotion-studio', 'scripts', 'validate-storyboard.mjs');
  const renderScript = path.join(repoRoot, 'marketing', 'remotion-studio', 'scripts', 'render-asset.mjs');
  const inventoryData = loadExistingPublishedInventory(repoRoot);
  const allowOverlap = Boolean(opts.allowOverlap);

  const results = [];

  for (const item of items) {
    const targetPlatforms = [item.platform, ...(item.secondaryPlatforms || [])]
      .map((p) => p.toLowerCase())
      .filter((p) => !channelFilter || p === channelFilter);

    const canvasExisting = (initialState?.items || []).find((s) => s.id === item.id) || null;
    const receiptPath = path.join(publishedDir, `${item.id}.receipt.json`);
    let existingReceipt = null;
    if (fs.existsSync(receiptPath)) {
      try {
        existingReceipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
      } catch {
        existingReceipt = null;
      }
    }

    // 2. Idempotency lock check
    const alreadyPublishedCanvas = canvasExisting?.stage === 'published';
    const publishedPlatformsMap = new Map(
      (existingReceipt?.platforms || [])
        .filter((p) => p.status === 'published')
        .map((p) => [p.platform, p])
    );
    const allPlatformsAlreadyDone =
      alreadyPublishedCanvas ||
      (targetPlatforms.length > 0 && targetPlatforms.every((p) => publishedPlatformsMap.has(p)));

    if (allPlatformsAlreadyDone) {
      results.push({
        id: item.id,
        day,
        status: 'skipped_idempotent',
        reason: 'Already published (Canvas state or receipt lock present)',
      });
      continue;
    }

    if (canvasExisting?.stage === 'skipped') {
      results.push({ id: item.id, day, status: 'skipped_steered', reason: 'Marked skipped on Canvas' });
      continue;
    }

    // 2b. Existing-published & prior-receipt deduplication guard (before drafting/rendering/publishing)
    const remainingPlatforms = targetPlatforms.filter((p) => !publishedPlatformsMap.has(p));
    const dedupe = checkDeduplicationOverlap(item, remainingPlatforms, inventoryData);
    if (
      dedupe.detected &&
      !allowOverlap &&
      !item.dedupeOverride &&
      canvasExisting?.approval !== 'approved'
    ) {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: {
            id: item.id,
            day,
            platform: item.platform,
            secondaryPlatforms: item.secondaryPlatforms || [],
            formatId: item.formatId,
            compositionId: item.compositionId,
            aspectRatio: item.aspectRatio,
            stage: 'awaiting_approval',
            approval: 'pending',
            title: item.title,
            copy: { caption: item.caption, utmUrl: item.utmUrl, notes: item.notes || '' },
            publishResult: {
              status: 'dedupe_blocked',
              reason: dedupe.reason,
              conflictingUrls: dedupe.conflictingUrls,
            },
          },
          message: `Dedupe guard flagged ${item.id}: ${dedupe.reason}`,
        });
      }
      results.push({
        id: item.id,
        day,
        status: 'dedupe_blocked',
        reason: dedupe.reason,
        conflictingUrls: dedupe.conflictingUrls,
      });
      continue;
    }

    // 3. Ensure storyboard exists & check composition registry (fail-closed -> awaiting_composition)
    const sbRel = item.storyboardPath || `marketing/campaign/storyboards/${item.id}.json`;
    const sbAbs = path.resolve(repoRoot, sbRel);
    let storyboard;
    if (fs.existsSync(sbAbs)) {
      storyboard = JSON.parse(fs.readFileSync(sbAbs, 'utf8'));
    } else {
      storyboard = buildStoryboardFromCalendarItem(item);
      writeStoryboardPair(repoRoot, item, storyboard);
    }

    const effectiveCompositionId = storyboard.compositionId || item.compositionId;
    if (!REGISTERED_COMPOSITIONS.has(effectiveCompositionId)) {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: {
            id: item.id,
            day,
            platform: item.platform,
            secondaryPlatforms: item.secondaryPlatforms || [],
            formatId: item.formatId,
            compositionId: effectiveCompositionId,
            aspectRatio: item.aspectRatio,
            stage: 'awaiting_composition',
            title: item.title,
            storyboardPath: sbRel,
            copy: { caption: item.caption, utmUrl: item.utmUrl, notes: item.notes || '' },
            publishResult: {
              status: 'awaiting_composition',
              error: `Unregistered Remotion compositionId: ${effectiveCompositionId}`,
            },
          },
          message: `${item.id} paused: unregistered composition ${effectiveCompositionId}`,
        });
      }
      results.push({
        id: item.id,
        day,
        status: 'awaiting_composition',
        compositionId: effectiveCompositionId,
      });
      continue;
    }

    if (shouldUpsert) {
      await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
        item: {
          id: item.id,
          day,
          platform: item.platform,
          secondaryPlatforms: item.secondaryPlatforms || [],
          formatId: storyboard.formatId || item.formatId,
          compositionId: effectiveCompositionId,
          aspectRatio: storyboard.aspectRatio || item.aspectRatio,
          stage: 'storyboard',
          title: item.title,
          storyboardPath: sbRel,
          copy: {
            caption: canvasExisting?.copy?.caption || item.caption,
            utmUrl: canvasExisting?.copy?.utmUrl || item.utmUrl,
            notes: item.notes || '',
          },
        },
        message: `Validating storyboard for ${item.id}`,
      });
    }

    // 4. Storyboard gate validation
    let emptyHistDir = null;
    let valRes;
    try {
      let histDir = storyboardsDir;
      if (item.repurposedFrom) {
        emptyHistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-repurpose-hist-'));
        histDir = emptyHistDir;
      }
      valRes = runCommandOrFail(
        'node',
        [validatorScript, '--file', sbAbs, '--history-dir', histDir],
        repoRoot
      );
    } finally {
      if (emptyHistDir) {
        fs.rmSync(emptyHistDir, { recursive: true, force: true });
      }
    }
    if (!valRes.ok) {
      const errMsg = (valRes.stderr || valRes.stdout || 'Storyboard validation failed').trim();
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: {
            id: item.id,
            stage: 'failed',
            publishResult: { status: 'failed', error: errMsg },
          },
          message: `Storyboard gate failed for ${item.id}`,
        });
      }
      results.push({ id: item.id, day, status: 'failed', stage: 'storyboard', error: errMsg });
      continue;
    }

    // 5. Render / reuse verified assets
    let manifestInfo = readExistingManifest(repoRoot, day, item.id, item);
    if (!manifestInfo && !skipRender && !dryRun && !item.repurposedFrom) {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: { id: item.id, stage: 'voiceover' },
          message: `Synthesizing ElevenLabs voiceover for ${item.id}`,
        });
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: { id: item.id, stage: 'render' },
          message: `Rendering Remotion asset for ${item.id}`,
        });
      }
      const renRes = runCommandOrFail('node', [renderScript, '--storyboard', sbAbs], repoRoot);
      if (!renRes.ok) {
        const errMsg = (renRes.stderr || renRes.stdout || 'render-asset.mjs failed').trim();
        if (shouldUpsert) {
          await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
            item: {
              id: item.id,
              stage: 'failed',
              publishResult: { status: 'failed', error: errMsg },
            },
            message: `Render failed for ${item.id}`,
          });
        }
        results.push({ id: item.id, day, status: 'failed', stage: 'render', error: errMsg });
        continue;
      }
      manifestInfo = readExistingManifest(repoRoot, day, item.id, item);
    }

    const mediaPayload = manifestInfo
      ? {
          videoPath: toMarketingRel(repoRoot, manifestInfo.manifest.video),
          stillPaths: (manifestInfo.manifest.slides || []).map((p) => toMarketingRel(repoRoot, p)),
          qaSheetPath: toMarketingRel(repoRoot, manifestInfo.manifest.qaSheet),
          audioPath: toMarketingRel(repoRoot, manifestInfo.manifest.audio),
        }
      : { videoPath: null, stillPaths: [], qaSheetPath: null, audioPath: null };

    if (shouldUpsert) {
      await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
        item: {
          id: item.id,
          stage: 'qa_gate',
          media: mediaPayload,
          qaMetrics: {
            storyboardValidated: true,
            assetReady: Boolean(manifestInfo),
            durationSec: manifestInfo?.manifest?.durationSec || item.targetDurationSec,
          },
        },
        message: `QA gate checked for ${item.id}`,
      });
    }

    // 6. Re-read Canvas steering state right before publishing
    const freshState = await canvasGetState(canvasCfg.baseUrl, canvasCfg.secret);
    if (freshState?.paused === true) {
      return {
        ok: true,
        aborted: 'paused',
        day,
        results,
        message: `Campaign paused before publishing ${item.id}.`,
      };
    }

    const steeredItem = (freshState?.items || []).find((s) => s.id === item.id) || canvasExisting;
    if (steeredItem?.stage === 'skipped') {
      results.push({ id: item.id, day, status: 'skipped_steered' });
      continue;
    }
    if (steeredItem?.approval === 'rejected') {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: { id: item.id, stage: 'awaiting_approval' },
          message: `${item.id} held: rejected by operator`,
        });
      }
      results.push({ id: item.id, day, status: 'awaiting_approval', reason: 'rejected' });
      continue;
    }
    if (requireApproval && steeredItem?.approval !== 'approved') {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: { id: item.id, stage: 'awaiting_approval' },
          message: `${item.id} awaiting explicit operator approval`,
        });
      }
      results.push({ id: item.id, day, status: 'awaiting_approval', reason: 'pending_approval' });
      continue;
    }

    if (shouldUpsert) {
      await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
        item: { id: item.id, stage: 'ready' },
        message: `${item.id} ready for channel publishing`,
      });
    }

    // Apply any edit_copy overrides from Canvas steering
    const effectiveTitle = (storyboard?.copy?.title && storyboard.copy.title.trim()) || item.title;
    const effectiveCaption =
      (steeredItem?.copy?.caption && steeredItem.copy.caption.trim()) ||
      (storyboard?.copy?.caption && storyboard.copy.caption.trim()) ||
      item.caption;
    const overrideUtm =
      steeredItem?.copy?.utmUrl && steeredItem.copy.utmUrl.trim() ? steeredItem.copy.utmUrl.trim() : null;

    // 7. Media files, captions & thumbnail resolution for publish-chrome.mjs
    const mediaFiles = [];
    if (manifestInfo?.manifest?.video) {
      mediaFiles.push(manifestInfo.manifest.video);
    } else if (Array.isArray(manifestInfo?.manifest?.slides)) {
      mediaFiles.push(...manifestInfo.manifest.slides);
    }
    const srtCandidate = item.captionsSrtPath
      ? path.resolve(repoRoot, item.captionsSrtPath)
      : manifestInfo
        ? path.join(manifestInfo.dayDir, `${item.repurposedFrom || item.id}-captions.srt`)
        : null;
    const srtPath = srtCandidate && fs.existsSync(srtCandidate) ? srtCandidate : null;

    const thumbCandidate = item.thumbnailPath
      ? path.resolve(repoRoot, item.thumbnailPath)
      : manifestInfo
        ? path.join(manifestInfo.dayDir, `${item.id}-thumb.png`)
        : null;
    const thumbnailPath = thumbCandidate && fs.existsSync(thumbCandidate) ? thumbCandidate : null;

    if (!dryRun && mediaFiles.length === 0) {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: {
            id: item.id,
            stage: 'failed',
            publishResult: {
              status: 'failed',
              error: `No rendered media files found for ${item.id}`,
            },
          },
          message: `${item.id} missing rendered media files`,
        });
      }
      results.push({ id: item.id, day, status: 'failed', error: 'Missing rendered media files' });
      continue;
    }

    // 8. Dispatch to each target platform via publish-chrome.mjs
    const platformReceipts = [...publishedPlatformsMap.values()];
    let haltedStatus = null;
    let haltedError = null;

    for (const targetPlatform of targetPlatforms) {
      if (publishedPlatformsMap.has(targetPlatform)) continue;

      const platformUtm =
        (targetPlatform === item.platform && overrideUtm) ||
        item.platformUtmUrls?.[targetPlatform] ||
        overrideUtm ||
        item.utmUrl;

      let platformCaption = effectiveCaption;
      if (platformUtm && !platformCaption.includes('utm_campaign=launch-30d')) {
        platformCaption = `${platformCaption}\n${platformUtm}`;
      } else if (platformUtm && effectiveCaption.includes('utm_source=') && !effectiveCaption.includes(`utm_source=${targetPlatform}`)) {
        platformCaption = effectiveCaption.replace(
          /https:\/\/vigill\.dev[^\s)"]*utm_campaign=launch-30d[^\s)"]*/,
          platformUtm
        );
      }

      const screenshotOutPath = path.join(publishedDir, `${item.id}-${targetPlatform}.png`);

      const pubFn = opts.publisher || publishViaChrome;
      const pubRes = await pubFn({
        day,
        platform: targetPlatform,
        type: item.type,
        item,
        mediaFiles,
        caption: platformCaption,
        title: effectiveTitle,
        utmUrl: platformUtm,
        srtPath,
        thumbnailPath,
        tags: item.tags || [],
        hashtags: item.hashtags || [],
        altText: item.altText || '',
        threadsTopicTag: item.threadsTopicTag || null,
        subreddit: item.subreddit || null,
        flair: item.flair || null,
        xCommunity: item.xCommunity || null,
        threadReplies:
          (Array.isArray(storyboard?.copy?.threadReplies) && storyboard.copy.threadReplies.length > 0
            ? storyboard.copy.threadReplies
            : item.threadReplies) || [],
        screenshotOutPath,
        allowEarlyProductHunt,
        dryRun,
        mcpClient: opts.mcpClient,
      });

      if (pubRes.status === 'published') {
        platformReceipts.push({
          platform: targetPlatform,
          status: 'published',
          liveUrl: pubRes.liveUrl || null,
          utmUrl: platformUtm,
          screenshotPath: toMarketingRel(repoRoot, pubRes.screenshotPath),
          publishedAt: new Date().toISOString(),
        });
      } else if (pubRes.status === 'dry_run') {
        platformReceipts.push({
          platform: targetPlatform,
          status: 'dry_run',
          utmUrl: platformUtm,
        });
      } else {
        haltedStatus = pubRes.status === 'failed' ? 'failed' : 'awaiting_manual';
        haltedError = pubRes.error || `Publish failed on ${targetPlatform}`;
        platformReceipts.push({
          platform: targetPlatform,
          status: haltedStatus,
          error: haltedError,
          guardBlocked: Boolean(pubRes.guardBlocked),
          screenshotPath: toMarketingRel(repoRoot, pubRes.screenshotPath),
          attemptedAt: new Date().toISOString(),
        });
        break;
      }
    }

    if (dryRun) {
      results.push({
        id: item.id,
        day,
        status: haltedStatus || 'dry_run',
        platforms: platformReceipts,
        effectiveCaption,
        error: haltedError,
      });
      continue;
    }

    fs.mkdirSync(publishedDir, { recursive: true });
    const receiptDoc = {
      campaignId: calendar.campaignId || 'launch-30d',
      id: item.id,
      day,
      title: item.title,
      formatId: item.formatId,
      compositionId: effectiveCompositionId,
      aspectRatio: item.aspectRatio,
      caption: effectiveCaption,
      platforms: platformReceipts,
      updatedAt: new Date().toISOString(),
    };
    atomicWriteJson(receiptPath, receiptDoc);

    if (haltedStatus) {
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: {
            id: item.id,
            stage: haltedStatus,
            publishResult: {
              status: haltedStatus,
              error: haltedError,
              platforms: platformReceipts,
              receiptPath: toMarketingRel(repoRoot, receiptPath),
            },
          },
          message: `${item.id} halted (${haltedStatus}): ${haltedError}`,
        });
      }
      results.push({ id: item.id, day, status: haltedStatus, error: haltedError, platforms: platformReceipts });
    } else {
      const primaryPub = platformReceipts.find((p) => p.platform === item.platform) || platformReceipts[0];
      if (shouldUpsert) {
        await canvasUpsert(canvasCfg.baseUrl, canvasCfg.secret, {
          item: {
            id: item.id,
            stage: 'published',
            publishResult: {
              status: 'published',
              liveUrl: primaryPub?.liveUrl || null,
              screenshotPath: primaryPub?.screenshotPath || null,
              receiptPath: toMarketingRel(repoRoot, receiptPath),
              platforms: platformReceipts,
              publishedAt: primaryPub?.publishedAt || new Date().toISOString(),
            },
          },
          message: `Published ${item.id} across ${platformReceipts.map((p) => p.platform).join(', ')}`,
        });
      }
      results.push({ id: item.id, day, status: 'published', platforms: platformReceipts });
    }
  }

  return {
    ok: true,
    day,
    dryRun,
    results,
  };
}

function parseCliArgs(argv) {
  const opts = {
    day: null,
    dryRun: false,
    skipRender: false,
    requireApproval: false,
    allowEarlyProductHunt: false,
    allowOverlap: false,
    checkOverlaps: false,
    syncCanvasInDryRun: false,
    channel: null,
    canvasUrl: null,
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--day' && argv[i + 1]) opts.day = Number(argv[++i]);
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--skip-render') opts.skipRender = true;
    else if (a === '--require-approval') opts.requireApproval = true;
    else if (a === '--allow-early-ph') opts.allowEarlyProductHunt = true;
    else if (a === '--allow-overlap') opts.allowOverlap = true;
    else if (a === '--check-overlaps') opts.checkOverlaps = true;
    else if (a === '--sync-canvas') opts.syncCanvasInDryRun = true;
    else if (a === '--channel' && argv[i + 1]) opts.channel = argv[++i];
    else if (a === '--canvas-url' && argv[i + 1]) opts.canvasUrl = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseCliArgs(process.argv);
  if (opts.help) {
    console.log(
      'Usage: run-daily.mjs [--day <N>] [--dry-run] [--skip-render] [--channel <name>] [--require-approval] [--allow-early-ph] [--allow-overlap] [--check-overlaps] [--sync-canvas] [--canvas-url <url>]'
    );
    process.exit(0);
  }
  if (opts.checkOverlaps) {
    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
    const calendar = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'marketing/scheduler/calendar-30d.json'), 'utf8')
    );
    const inventoryData = loadExistingPublishedInventory(repoRoot);
    const overlaps = analyzeCalendarOverlaps(calendar, inventoryData);
    console.log(JSON.stringify({ ok: true, overlapCount: overlaps.length, overlaps }, null, 2));
    process.exit(0);
  }
  try {
    const summary = await runDailyCampaign(opts);
    console.log(JSON.stringify(summary, null, 2));
    const hasFailure = summary.results?.some((r) => r.status === 'failed');
    process.exit(hasFailure ? 1 : 0);
  } catch (err) {
    console.error(`[run-daily] Fatal error: ${err.message}`);
    process.exit(1);
  }
}
