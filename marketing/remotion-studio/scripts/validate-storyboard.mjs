#!/usr/bin/env node
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const require = createRequire(import.meta.url);
const { analyzeText } = require('../../../.agent/skills/avoid-ai-writing/detector/patterns.js');

const BLOCKED_AI_WRITING_TYPES = new Set([
  'tier1',
  'tier1-clarity',
  'template-phrase',
  'tier3-phrase-cluster',
  'filler',
  'hollow-intensifier',
  'generic-conclusion',
  'social-cta-closer',
  'future-narrative',
  'lets-construction',
  'launch-intro',
  'crowd-contrast',
  'fake-casual-prop',
  'negative-parallelism',
  'negation-chain',
  'dev-blog-boilerplate',
  'tradeoff-free-promise',
  'trailing-significance-participle',
  'less-more-reframe',
]);

const ALLOWED_COMPOSITIONS = new Set([
  'VigillFormatA-Race',
  'VigillFormatB-TerminalDrama',
  'VigillFormatC-DataSlam',
  'VigillFormatD-MarkdownTour',
  'VigillFormatE-ZeroKnowledge',
  'VigillFormatF-LoopTake',
  'VigillCarouselStill',
]);

const ALLOWED_FORMATS = new Set(['F-A', 'F-B', 'F-C', 'F-D', 'F-E', 'F-F']);

const ASPECT_DIMENSIONS = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1080, height: 1080 },
};

const ALLOWED_UTM_SOURCES = new Set([
  'x',
  'threads',
  'instagram',
  'reddit',
  'youtube',
  'producthunt',
  'hackernews',
  'linkedin',
  'devto',
  'hashnode',
]);

const ALLOWED_UTM_MEDIUMS = new Set([
  'reel',
  'video',
  'short',
  'carousel',
  'social',
  'community',
  'launch',
]);

const FORBIDDEN_SCREENSHOTS = [
  'cli-brief-recall-dark.png',
  'cli-impact-redact-light.png',
];

const FORBIDDEN_INTERNAL_PATTERNS = [
  { label: 'internal ~/.vigill/ path', re: /~\/\.vigill|\.vigill\/brain/i },
  { label: 'internal brain folder name', re: /\b(decisions|dead-ends|facts|preferences|procedures|milestones)\//i },
  { label: 'internal ephemeral WIP file', re: /\blocal_wip\.md\b/i },
  { label: 'internal YAML frontmatter key', re: /\bpinned:\s*true\b|\blinks_specialized\b/i },
  { label: 'internal redaction token', re: /\[REDACTED:/i },
  { label: 'internal D1 table name', re: /\b(brain_files|dream_leases)\b/i },
];

const FORBIDDEN_SIZE_TRIVIA_PATTERNS = [
  { label: 'binary/executable/file-size trivia', re: /\b(binary|executable|installer|package|bundle)\s+(file\s+)?size\b/i },
  { label: 'small/tiny binary trivia', re: /\b(small|tiny|compact|lightweight|minimal)\s+(binary|executable|download|file\s*size)\b/i },
  { label: 'MB binary trivia', re: /\b(?:under\s+)?\d+(?:\.\d+)?\s*(?:mb|kb)\s+(?:single\s+)?(?:binary|executable|installer|download|file)\b/i },
  { label: '31 MB RAM / footprint trivia', re: /\b31\s*(?:mb|megabytes)\b|\b(?:ram|cpu|local|tiny)\s+footprint\b|\bfootprint\b|\b(?:local|cpu)\s+ram\b|\b\d+\s*(?:mb|megabytes)\s+(?:of\s+)?(?:local\s+)?ram\b/i },
];

const FORBIDDEN_SLOP_PATTERNS = [
  { label: 'AI slop buzzword', re: /\b(game[- ]changer|supercharge|unlock|revolutionize|delve|unleash|next[- ]gen|paradigm shift|synergy)\b/i },
  { label: 'CSS blur directive', re: /filter:\s*blur\(|backdropFilter/i },
];

function parseArgs(argv) {
  const args = { files: [], dir: null, historyDir: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) args.files.push(argv[++i]);
    else if (a === '--dir' && argv[i + 1]) args.dir = argv[++i];
    else if (a === '--history-dir' && argv[i + 1]) args.historyDir = argv[++i];
    else if (!a.startsWith('-')) args.files.push(a);
  }
  return args;
}

function validateStoryboardFile(filePath, studioPublicDir, siblingDocs) {
  const errors = [];
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    return [`File not found: ${abs}`];
  }

  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (err) {
    return [`Invalid JSON in ${abs}: ${err.message}`];
  }

  const reqFields = [
    'id',
    'day',
    'platform',
    'formatId',
    'aspectRatio',
    'width',
    'height',
    'fps',
    'targetDurationSec',
    'compositionId',
    'shaderPlan',
    'motionSpec',
    'typography',
    'productViews',
    'copy',
    'antiSlopCheck',
  ];
  for (const f of reqFields) {
    if (doc[f] === undefined || doc[f] === null) {
      errors.push(`Missing required field: ${f}`);
    }
  }

  if (typeof doc.day !== 'number' || doc.day < 1) {
    errors.push('Field "day" must be a positive integer');
  }
  if (!ALLOWED_FORMATS.has(doc.formatId)) {
    errors.push(`Invalid formatId "${doc.formatId}" (expected F-A..F-F)`);
  }
  if (!ALLOWED_COMPOSITIONS.has(doc.compositionId)) {
    errors.push(`Invalid compositionId "${doc.compositionId}"`);
  }
  if (doc.fps !== 30) {
    errors.push(`fps must be 30 (got ${doc.fps})`);
  }

  const expectedDim = ASPECT_DIMENSIONS[doc.aspectRatio];
  if (!expectedDim) {
    errors.push(`Unsupported aspectRatio "${doc.aspectRatio}"`);
  } else if (doc.width !== expectedDim.width || doc.height !== expectedDim.height) {
    errors.push(
      `Dimension mismatch for ${doc.aspectRatio}: expected ${expectedDim.width}x${expectedDim.height}, got ${doc.width}x${doc.height}`
    );
  }

  // Platform vs aspect-ratio sanity
  const plat = String(doc.platform || '').toLowerCase();
  const isCarousel = doc.type === 'carousel' || doc.compositionId === 'VigillCarouselStill';
  if (plat === 'instagram' && !isCarousel && doc.aspectRatio !== '9:16') {
    errors.push(`Instagram Reel must be 9:16 (got ${doc.aspectRatio})`);
  }
  if (plat === 'youtube' && doc.aspectRatio !== '16:9' && doc.aspectRatio !== '9:16') {
    errors.push(`YouTube asset must be 16:9 or 9:16 (got ${doc.aspectRatio})`);
  }
  if (isCarousel && doc.aspectRatio !== '4:5' && doc.aspectRatio !== '1:1') {
    errors.push(`Carousel must be 4:5 or 1:1 (got ${doc.aspectRatio})`);
  }

  // Shader plan
  if (!doc.shaderPlan || !['dot-matrix', 'ascii', 'landing-continuous'].includes(doc.shaderPlan.backdrop)) {
    errors.push('shaderPlan.backdrop must be dot-matrix, ascii, or landing-continuous');
  }

  // Motion spec
  if (!doc.motionSpec || doc.motionSpec.idleWobble !== false) {
    errors.push('motionSpec.idleWobble must be strictly false');
  }
  if (!doc.motionSpec || doc.motionSpec.cssBlurForbidden !== true) {
    errors.push('motionSpec.cssBlurForbidden must be strictly true');
  }
  const curvesStr = JSON.stringify(doc.motionSpec?.curves || []);
  if (!curvesStr.includes('0.23, 1, 0.32, 1') && !curvesStr.includes('0.23,1,0.32,1')) {
    errors.push('motionSpec.curves must include Emil Kowalski easeOut cubic-bezier(0.23, 1, 0.32, 1)');
  }

  // Typography
  if (!String(doc.typography?.display || '').includes('Plus Jakarta Sans')) {
    errors.push('typography.display must specify Plus Jakarta Sans');
  }
  if (!String(doc.typography?.mono || '').includes('JetBrains Mono')) {
    errors.push('typography.mono must specify JetBrains Mono');
  }

  // Product views
  if (!Array.isArray(doc.productViews) || doc.productViews.length === 0) {
    errors.push('productViews must include at least one real product screenshot');
  } else {
    for (const pv of doc.productViews) {
      for (const bad of FORBIDDEN_SCREENSHOTS) {
        if (String(pv).includes(bad)) {
          errors.push(`Forbidden legacy CLI screenshot referenced: ${pv}`);
        }
      }
      if (!String(pv).startsWith('http')) {
        const assetPath = path.join(studioPublicDir, String(pv));
        if (!fs.existsSync(assetPath)) {
          errors.push(`Product view asset missing under public/: ${pv}`);
        }
      }
    }
  }

  // Scenes / Slides
  if (isCarousel) {
    if (!Array.isArray(doc.slides) || doc.slides.length < 2) {
      errors.push('Carousel storyboard must include at least 2 slides');
    }
  } else {
    if (!Array.isArray(doc.scenes) || doc.scenes.length < 2) {
      errors.push('Video storyboard must include at least 2 scenes');
    }
    if (!doc.voiceover?.script || String(doc.voiceover.script).trim().length < 20) {
      errors.push('Video storyboard must include a non-empty voiceover.script');
    }
  }

  // Copy & UTM validation
  if (!doc.copy?.caption || String(doc.copy.caption).trim().length < 15) {
    errors.push('copy.caption must be a non-empty customer-facing caption');
  }
  try {
    const u = new URL(doc.copy?.utmUrl || '');
    if (u.origin !== 'https://vigill.dev') {
      errors.push(`copy.utmUrl must target https://vigill.dev (got ${u.origin})`);
    }
    if (u.searchParams.get('utm_campaign') !== 'launch-30d') {
      errors.push('copy.utmUrl must include utm_campaign=launch-30d');
    }
    if (!ALLOWED_UTM_SOURCES.has(u.searchParams.get('utm_source') || '')) {
      errors.push(`Invalid utm_source in copy.utmUrl: ${u.searchParams.get('utm_source')}`);
    }
    if (!ALLOWED_UTM_MEDIUMS.has(u.searchParams.get('utm_medium') || '')) {
      errors.push(`Invalid utm_medium in copy.utmUrl: ${u.searchParams.get('utm_medium')}`);
    }
    if (!u.searchParams.get('utm_content')) {
      errors.push('copy.utmUrl must include utm_content');
    }
  } catch {
    errors.push(`Invalid copy.utmUrl: ${doc.copy?.utmUrl}`);
  }

  // Anti-slop flags
  if (!doc.antiSlopCheck?.noBinarySizeTrivia || !doc.antiSlopCheck?.noInternalPathsOrYaml || !doc.antiSlopCheck?.noAiSlopWords) {
    errors.push('antiSlopCheck boolean guardrails must all be true');
  }
  if (!Array.isArray(doc.antiSlopCheck?.moats) || doc.antiSlopCheck.moats.length === 0) {
    errors.push('antiSlopCheck.moats must list at least one verified moat');
  }

  // Full serialized payload scan (also inspect paired .md if present)
  let scanText = JSON.stringify(doc);
  const mdPath = abs.replace(/\.json$/i, '.md');
  if (fs.existsSync(mdPath)) {
    scanText += '\n' + fs.readFileSync(mdPath, 'utf8');
  }

  for (const bad of FORBIDDEN_SCREENSHOTS) {
    if (scanText.includes(bad)) {
      errors.push(`Forbidden legacy CLI screenshot string found in storyboard: ${bad}`);
    }
  }
  for (const pat of FORBIDDEN_INTERNAL_PATTERNS) {
    const m = scanText.match(pat.re);
    if (m) {
      errors.push(`Visual Secrecy violation (${pat.label}): "${m[0]}"`);
    }
  }
  for (const pat of FORBIDDEN_SIZE_TRIVIA_PATTERNS) {
    const m = scanText.match(pat.re);
    if (m) {
      errors.push(`Forbidden metric violation (${pat.label}): "${m[0]}"`);
    }
  }
  for (const pat of FORBIDDEN_SLOP_PATTERNS) {
    const m = scanText.match(pat.re);
    if (m) {
      errors.push(`Anti-slop violation (${pat.label}): "${m[0]}"`);
    }
  }

  // Instagram hashtag cap <= 6
  if (plat === 'instagram' && Array.isArray(doc.copy?.hashtags) && doc.copy.hashtags.length > 6) {
    errors.push(`Instagram hashtags must be <= 6 (got ${doc.copy.hashtags.length})`);
  }

  // Em-dash splice ban in voiceover.script, copy.title, copy.caption, and copy.threadReplies
  const emDashTargets = [
    ['voiceover.script', doc.voiceover?.script],
    ['copy.title', doc.copy?.title],
    ['copy.caption', doc.copy?.caption],
  ];
  if (Array.isArray(doc.copy?.threadReplies)) {
    doc.copy.threadReplies.forEach((reply, idx) => {
      emDashTargets.push([`copy.threadReplies[${idx}]`, reply]);
    });
  }
  for (const [field, text] of emDashTargets) {
    if (typeof text === 'string' && text.includes('—')) {
      errors.push(`Em-dash ("—") is forbidden in ${field}`);
    }
  }

  // avoid-ai-writing P0/P1 deterministic AI-writing check
  const aiCheckTargets = [];
  if (doc.voiceover?.script) aiCheckTargets.push(['voiceover.script', doc.voiceover.script]);
  if (doc.copy?.title) aiCheckTargets.push(['copy.title', doc.copy.title]);
  if (doc.copy?.caption) aiCheckTargets.push(['copy.caption', doc.copy.caption]);
  if (Array.isArray(doc.copy?.threadReplies)) {
    doc.copy.threadReplies.forEach((reply, idx) => {
      if (reply) aiCheckTargets.push([`copy.threadReplies[${idx}]`, reply]);
    });
  }
  for (const s of doc.scenes || []) {
    const sceneText = [
      ...(s.headline || []),
      s.subcopy || '',
      ...(s.bullets || []),
      s.cta?.headline || '',
      s.cta?.subline || '',
    ]
      .filter(Boolean)
      .join('. ');
    if (sceneText) aiCheckTargets.push([`scene:${s.id || 'unknown'}`, sceneText]);
  }
  for (const s of doc.slides || []) {
    const slideText = [...(s.headline || []), s.body || '', ...(s.bullets || [])]
      .filter(Boolean)
      .join('. ');
    if (slideText) aiCheckTargets.push([`slide:${s.index ?? 'unknown'}`, slideText]);
  }
  for (const [field, text] of aiCheckTargets) {
    const report = analyzeText(String(text), { contextMode: 'marketing', sourceMode: 'plain' });
    for (const issue of report.issues || []) {
      if (BLOCKED_AI_WRITING_TYPES.has(issue.type)) {
        errors.push(`AI-writing detector (${issue.type}) in ${field}: "${issue.text}"`);
      }
    }
  }

  // Consecutive format/layout/theme uniqueness check across sibling storyboards
  const themeKey = doc.primaryTheme || doc.scenes?.[0]?.theme || doc.slides?.[0]?.theme || 'dark';
  const mySig = `${doc.formatId}|${doc.aspectRatio}|${themeKey}`;
  for (const other of siblingDocs) {
    if (!other || other.id === doc.id) continue;
    const otherTheme = other.primaryTheme || other.scenes?.[0]?.theme || other.slides?.[0]?.theme || 'dark';
    const otherSig = `${other.formatId}|${other.aspectRatio}|${otherTheme}`;
    const closeDays = Math.abs((other.day ?? 0) - (doc.day ?? 0)) <= 1;
    if (closeDays && otherSig === mySig) {
      errors.push(
        `Duplicate consecutive format/layout/theme signature (${mySig}) conflicts with ${other.id} (day ${other.day})`
      );
    }
  }

  return errors;
}

function main() {
  const args = parseArgs(process.argv);
  const studioDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const studioPublicDir = path.join(studioDir, 'public');

  let targets = [...args.files];
  if (args.dir) {
    const dirAbs = path.resolve(args.dir);
    for (const entry of fs.readdirSync(dirAbs).sort()) {
      if (entry.endsWith('.json')) {
        targets.push(path.join(dirAbs, entry));
      }
    }
  }

  if (targets.length === 0) {
    console.error('Usage: validate-storyboard.mjs --file <storyboard.json> | --dir <storyboards-dir>');
    process.exit(2);
  }

  const historyDir = args.historyDir
    ? path.resolve(args.historyDir)
    : path.dirname(path.resolve(targets[0]));

  const siblingDocs = [];
  if (fs.existsSync(historyDir)) {
    for (const entry of fs.readdirSync(historyDir).sort()) {
      if (!entry.endsWith('.json')) continue;
      try {
        siblingDocs.push(JSON.parse(fs.readFileSync(path.join(historyDir, entry), 'utf8')));
      } catch {
        // Caught if directly validated
      }
    }
  }

  let failed = false;
  for (const t of targets) {
    const errs = validateStoryboardFile(t, studioPublicDir, siblingDocs);
    if (errs.length > 0) {
      failed = true;
      console.error(`FAIL ${t}:`);
      for (const e of errs) {
        console.error(`  - ${e}`);
      }
    } else {
      console.log(`PASS ${t}`);
    }
  }

  process.exit(failed ? 1 : 0);
}

main();
