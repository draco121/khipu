// Vigill Cloud — Zero-Knowledge Sync Relay, Edge Auth & SaaS API (Cloudflare Workers + D1)

import {
  buildAccountDeletedEmail,
  buildAdminEmailPreviews,
  buildBillingEventEmail,
  buildCloudWipedEmail,
  buildContactInquiryEmail,
  buildDevicePairedEmail,
  buildDeviceRevokedEmail,
  buildEmailOtpEmail,
  buildInboundForwardEmail,
  buildPasswordChangedEmail,
  buildSecurityAlertEmail,
  buildTeamInviteEmail,
  buildWelcomeEmail,
} from './email-templates.js';
import {
  buildAtomXml,
  buildLlmsTxt,
  buildRobotsTxt,
  buildRssXml,
  buildSitemapXml,
  injectRouteSeo,
} from './seo.js';

const JWT_ISSUER = 'https://vigill.dev';
const JWT_AUDIENCE = 'vigill-cloud';
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RE = /^\d{6}$/;
const VALID_OTP_PURPOSES = new Set(['verify_email', 'reset_password', 'step_up']);
const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const REFRESH_COOKIE_NAME = 'vigill_rt';
const VALID_OAUTH_PROVIDERS = new Set(['github', 'google']);
const OAUTH_STATE_COOKIE = 'vigill_oauth_state';
const OAUTH_BIND_COOKIE = 'vigill_oauth_bind';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_EXCHANGE_TTL_MS = 60 * 1000;

const CONSENT_VERSION_DEFAULT = '2026-12-23';
const ALLOWED_ANALYTICS_EVENTS = new Set([
  'page_view',
  'cta_clicked',
  'install_copied',
  'pricing_viewed',
  'signup_started',
  'signup_completed',
  'onboarding_step_clicked',
  'upgrade_clicked',
  'billing_portal_opened',
  'refund_policy_viewed',
  'device_paired',
  'first_sync_completed',
  'subscription_activated',
  'account_exported',
  'account_deleted',
  'scroll_depth',
  'time_on_page',
  'rage_click',
  'dead_click',
  'web_vital',
  'ux_error',
  'outbound_click',
  'blog_read',
  'docs_viewed',
  'benchmarks_viewed',
]);

function isAnalyticsAdmin(user, env) {
  const email = String(user?.email || '').trim().toLowerCase();
  if (!email) return false;
  const allowed = [
    ...parseForwardTargets(env?.ANALYTICS_ADMIN_EMAILS, { allowVigillDomain: true }),
    ...parseForwardTargets(env?.INBOUND_FORWARD_TO, { allowVigillDomain: true }),
  ];
  return allowed.includes(email);
}

function p75(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75));
  return sorted[idx];
}

async function recordAnalyticsEvent(env, { eventName, sessionId = '', uid = '', path = '', referrer = '', meta = {} }) {
  try {
    if (!ALLOWED_ANALYTICS_EVENTS.has(eventName)) return;
    let metaJson = '{}';
    try {
      const raw = JSON.stringify(meta && typeof meta === 'object' ? meta : {});
      metaJson = raw.length <= 1024 ? raw : '{}';
    } catch {
      metaJson = '{}';
    }
    await env.DB.prepare(
      `INSERT INTO analytics_events (id, event_name, session_id, uid, path, referrer, meta_json, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
    )
      .bind(
        `ae_${randomHex(10)}`,
        eventName,
        String(sessionId || '').slice(0, 64),
        String(uid || '').slice(0, 64),
        String(path || '').slice(0, 160),
        String(referrer || '').slice(0, 200),
        metaJson,
        nowIso()
      )
      .run();
  } catch (err) {
    console.warn('Analytics event skipped:', err?.message || err);
  }
}

const ensuredAdminDbs = new WeakSet();

async function ensureAdminTables(env) {
  if (!env?.DB || ensuredAdminDbs.has(env.DB)) return;
  try {
    await Promise.all([
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS email_logs (
           id TEXT PRIMARY KEY,
           resend_id TEXT NOT NULL DEFAULT '',
           direction TEXT NOT NULL DEFAULT 'outbound',
           category TEXT NOT NULL DEFAULT 'transactional',
           recipient TEXT NOT NULL,
           sender TEXT NOT NULL DEFAULT '',
           subject TEXT NOT NULL DEFAULT '',
           uid TEXT NOT NULL DEFAULT '',
           status TEXT NOT NULL DEFAULT 'queued',
           http_status INTEGER NOT NULL DEFAULT 0,
           error_detail TEXT NOT NULL DEFAULT '',
           last_event_at TEXT NOT NULL,
           created_at TEXT NOT NULL
         )`
      ).run(),
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS admin_activity_events (
           id TEXT PRIMARY KEY,
           category TEXT NOT NULL,
           action TEXT NOT NULL,
           status TEXT NOT NULL DEFAULT 'ok',
           uid TEXT NOT NULL DEFAULT '',
           email TEXT NOT NULL DEFAULT '',
           provider TEXT NOT NULL DEFAULT '',
           path TEXT NOT NULL DEFAULT '',
           ip_hint TEXT NOT NULL DEFAULT '',
           detail TEXT NOT NULL DEFAULT '',
           meta_json TEXT NOT NULL DEFAULT '{}',
           created_at TEXT NOT NULL
         )`
      ).run(),
    ]);
    ensuredAdminDbs.add(env.DB);
  } catch (err) {
    console.warn('Admin table init warning:', err?.message || err);
  }
}

function maskIpHint(ip) {
  const raw = String(ip || '').trim();
  if (!raw) return '';
  if (raw.includes('.')) {
    const parts = raw.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  if (raw.includes(':')) {
    const parts = raw.split(':').filter(Boolean);
    return parts.length >= 2 ? `${parts.slice(0, 2).join(':')}:*` : 'ipv6:*';
  }
  return '';
}

function inferEmailCategory({ category = '', idempotencyKey = '', subject = '' }) {
  if (category) return String(category).slice(0, 40);
  const key = String(idempotencyKey || '').toLowerCase();
  const sub = String(subject || '').toLowerCase();
  if (key.startsWith('otp/')) {
    if (sub.includes('reset')) return 'otp_reset';
    if (sub.includes('security action')) return 'otp_step_up';
    return 'otp_verify';
  }
  if (key.startsWith('welcome/')) return 'welcome';
  if (key.startsWith('device-paired/')) return 'device_paired';
  if (key.startsWith('device-revoked/')) return 'device_revoked';
  if (key.startsWith('inbound/')) return 'inbound_forward';
  if (key.startsWith('contact/')) return 'contact_inquiry';
  if (key.startsWith('account-deleted/')) return 'account_deleted';
  if (key.startsWith('billing/')) return 'billing';
  if (sub.includes('password was changed')) return 'password_changed';
  if (sub.includes('security alert')) return 'security_alert';
  if (sub.includes('ciphertext wiped')) return 'cloud_wiped';
  if (sub.includes('invited to')) return 'team_invite';
  if (sub.includes('plan is active') || sub.includes('subscription was canceled')) return 'billing';
  return 'transactional';
}

async function recordEmailLog(
  env,
  {
    resendId = '',
    direction = 'outbound',
    category = 'transactional',
    recipient = '',
    sender = '',
    subject = '',
    uid = '',
    status = 'sent',
    httpStatus = 0,
    errorDetail = '',
  }
) {
  try {
    await ensureAdminTables(env);
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO email_logs
       (id, resend_id, direction, category, recipient, sender, subject, uid, status, http_status, error_detail, last_event_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)`
    )
      .bind(
        `eml_${randomHex(10)}`,
        String(resendId || '').slice(0, 80),
        String(direction || 'outbound').slice(0, 16),
        String(category || 'transactional').slice(0, 40),
        String(recipient || '').slice(0, 200),
        String(sender || '').slice(0, 200),
        String(subject || '').slice(0, 200),
        String(uid || '').slice(0, 64),
        String(status || 'sent').slice(0, 32),
        Number.isFinite(Number(httpStatus)) ? Math.round(Number(httpStatus)) : 0,
        String(errorDetail || '').slice(0, 240),
        ts
      )
      .run();
  } catch (err) {
    console.warn('Email log skipped:', err?.message || err);
  }
}

async function recordAdminActivity(
  env,
  {
    category = 'auth',
    action = '',
    status = 'ok',
    uid = '',
    email = '',
    provider = '',
    path = '',
    ip = '',
    detail = '',
    meta = {},
  }
) {
  try {
    if (!action) return;
    await ensureAdminTables(env);
    let metaJson = '{}';
    try {
      const raw = JSON.stringify(meta && typeof meta === 'object' ? meta : {});
      metaJson = raw.length <= 1024 ? raw : '{}';
    } catch {
      metaJson = '{}';
    }
    await env.DB.prepare(
      `INSERT INTO admin_activity_events
       (id, category, action, status, uid, email, provider, path, ip_hint, detail, meta_json, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
    )
      .bind(
        `act_${randomHex(10)}`,
        String(category || 'auth').slice(0, 32),
        String(action).slice(0, 48),
        String(status || 'ok').slice(0, 24),
        String(uid || '').slice(0, 64),
        String(email || '').trim().toLowerCase().slice(0, 160),
        String(provider || '').slice(0, 40),
        String(path || '').slice(0, 160),
        maskIpHint(ip),
        String(detail || '').slice(0, 180),
        metaJson,
        nowIso()
      )
      .run();
  } catch (err) {
    console.warn('Admin activity log skipped:', err?.message || err);
  }
}

const PQC_ALGORITHM_V3 = 'ml-kem-768-x25519-xchacha20poly1305';
const PQC_MLKEM768_EK_HEX_LEN = 2368; // 1184 bytes * 2
const HEX_PQC_EK_RE = /^[a-f0-9]{2368}$/;

const PLAN_LIMITS = {
  free: { maxDevices: 2, maxBundles: 0 },
  pro: { maxDevices: 25, maxBundles: 0 },
  plus: { maxDevices: 0, maxBundles: 0 },
  team: { maxDevices: 50, maxBundles: 0 },
};

const DREAM_MONTHLY_QUOTA = {
  free: 0,
  pro: 400,
  plus: 2000,
  team: 2500,
};

function isTeamsEnabled(env) {
  return String(env?.ENABLE_TEAMS || '').trim().toLowerCase() === 'true';
}

function isPaidDreamPlan(plan) {
  return plan === 'pro' || plan === 'plus' || plan === 'team';
}

const DREAM_MODELS = [
  {
    id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    label: 'Llama 3.3 70B Fast',
    description: 'Balanced quality and reliable structured consolidation.',
    recommended: true,
  },
  {
    id: '@cf/google/gemma-4-26b-a4b-it',
    label: 'Gemma 4 26B',
    description: '256K context reasoning for cross-session graph synthesis.',
    recommended: false,
  },
  {
    id: '@cf/openai/gpt-oss-120b',
    label: 'GPT-OSS 120B',
    description: '128K context deep reasoning for large messy memory graphs.',
    recommended: false,
  },
  {
    id: '@cf/qwen/qwen2.5-coder-32b-instruct',
    label: 'Qwen 2.5 Coder 32B',
    description: 'Strong code-symbol and architecture understanding.',
    recommended: false,
  },
  {
    id: '@cf/zai-org/glm-4.7-flash',
    label: 'GLM-4.7 Flash',
    description: '131K context ultra-fast reasoning for quick daily consolidation.',
    recommended: false,
  },
  {
    id: '@cf/meta/llama-4-scout-17b-16e-instruct',
    label: 'Llama 4 Scout 17B',
    description: '131K context general-purpose consolidation.',
    recommended: false,
  },
  {
    id: '@cf/openai/gpt-oss-20b',
    label: 'GPT-OSS 20B',
    description: '128K context lightweight cleanup with minimal token use.',
    recommended: false,
  },
];

const DREAM_MODEL_IDS = new Set(DREAM_MODELS.map((m) => m.id));
const VALID_DREAM_MODES = new Set(['managed', 'byok', 'acp']);
const DREAM_RUN_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;
const MAX_SHARDS_PER_DREAM_RUN = 6;
const VALID_DREAM_SCHEDULES = new Set(['daily', 'weekly', 'manual']);
const VALID_BYOK_PROVIDERS = new Set(['openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'custom']);
const VALID_ACP_AGENTS = new Set(['agy', 'claude', 'codex']);
const VALID_HARNESS_IDS = new Set([
  'claude-code',
  'antigravity',
  'cursor',
  'codex',
  'windsurf',
  'opencode',
  'copilot',
  'gemini-cli',
]);
const CLI_VERSION_RE = /^[0-9A-Za-z._-]{1,32}$/;

const DREAM_SYSTEM_PROMPT = [
  'You are Vigill Dream, an async Navigator and Factuality Judge for an Obsidian-native typed memory graph.',
  'Given a JSON array of memory nodes (`core`, `episodic`, `latent`, `synaptic`, `temporal`, `decision`, `dead-end`, `fact`, `preference`, `procedure`, `inbox`) and an optional `hintBrief` from the Hot Hint Index:',
  '1. Discover BOTH `general` connections (cross-project rulings/patterns) and `specialized` connections (repo/service/endpoint/incident-specific context).',
  '2. Populate concise `open_to_general` and `open_to_specialized` hints (max 6 each) on every created or evolved node.',
  '3. Tag every link in `typed_links` with `scope: "general" | "specialized"`.',
  '4. Ground EVERY claim in `evidence: [exact input node IDs]`. Do not fabricate facts, IDs, or dates. Put unverifiable claims in `rejected_claims`.',
  '5. Stage single-session hypotheses as `kind: "latent"` (`confidence <= 0.70`). Only mint `core` or `synaptic` with >=2 distinct evidence nodes.',
  '6. Never modify, supersede, or archive any node where `pinned` is true or `trust == "t0"`. Emit a `latent` conflict-review note instead.',
  '7. Re-evaluate expired `temporal` notes via `evolve_nodes` (`temporal_state`) or new `temporal` nodes with `follows`, `valid_from`, `valid_until`.',
  '8. Respond ONLY with valid JSON matching this schema (no prose outside JSON):',
  '{"summary":"one short sentence","create_nodes":[{"kind":"core|episodic|latent|synaptic|temporal|decision|dead-end|fact|preference|procedure","title":"...","body":"...","confidence":0.75,"labels":["..."],"open_to_general":["..."],"open_to_specialized":["..."],"links_general":["..."],"links_specialized":["..."],"evidence":["..."],"valid_from":null,"valid_until":null,"follows":null}],"evolve_nodes":[{"target_id":"...","new_kind":null,"append_body":"...","confidence":null,"add_open_to_general":["..."],"add_open_to_specialized":["..."],"add_links_general":["..."],"add_links_specialized":["..."],"evidence":["..."],"temporal_state":null,"valid_until":null}],"typed_links":[{"from_id":"...","to_id":"...","scope":"general|specialized","reason":"..."}],"rejected_claims":[{"claim":"...","reason":"..."}],"distill":[{"source_id":"...","target_kind":"decision|dead-end|fact|preference|procedure","title":"...","body":"...","labels":["..."],"links":["..."]}],"syntheses":[{"source_ids":["..."],"title":"...","body":"...","kind":"fact|decision|procedure|preference|dead_end|synaptic|milestone","tags":["..."]}],"contradictions":[{"winner_id":"...","loser_ids":["..."],"reason":"..."}],"links":[{"from_id":"...","to_id":"..."}],"archive_stale":[{"id":"...","reason":"..."}]}',
  'If nothing needs consolidation, return empty arrays.',
].join('\n');

function normalizeDreamPlan(obj) {
  return {
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    create_nodes: Array.isArray(obj.create_nodes) ? obj.create_nodes : [],
    evolve_nodes: Array.isArray(obj.evolve_nodes) ? obj.evolve_nodes : [],
    typed_links: Array.isArray(obj.typed_links) ? obj.typed_links : [],
    rejected_claims: Array.isArray(obj.rejected_claims) ? obj.rejected_claims : [],
    distill: Array.isArray(obj.distill) ? obj.distill : [],
    syntheses: Array.isArray(obj.syntheses) ? obj.syntheses : [],
    contradictions: Array.isArray(obj.contradictions) ? obj.contradictions : [],
    links: Array.isArray(obj.links) ? obj.links : [],
    archive_stale: Array.isArray(obj.archive_stale) ? obj.archive_stale : [],
  };
}

function currentMonthKey() {
  return new Date().toISOString().slice(0, 7);
}

function extractDreamJsonPlan(rawText) {
  const trimmed = String(rawText || '').trim();
  const tryParse = (s) => {
    try {
      const obj = JSON.parse(s);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return normalizeDreamPlan(obj);
      }
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParse(trimmed);
  if (direct) return direct;

  const fenceIdx = trimmed.indexOf('```');
  if (fenceIdx >= 0) {
    let body = trimmed.slice(fenceIdx + 3);
    if (body.toLowerCase().startsWith('json')) body = body.slice(4);
    const endIdx = body.indexOf('```');
    if (endIdx >= 0) {
      const fenced = tryParse(body.slice(0, endIdx).trim());
      if (fenced) return fenced;
    }
  }

  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) {
    const wrapped = tryParse(trimmed.slice(first, last + 1));
    if (wrapped) return wrapped;
  }
  return null;
}

async function ensureDreamRunsRunId(env) {
  try {
    await env.DB.prepare("ALTER TABLE dream_runs ADD COLUMN run_id TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // Column already exists or DB read-only in mock.
  }
}

async function getDreamUsage(env, ownerId, plan) {
  const monthKey = currentMonthKey();
  let row;
  try {
    row = await env.DB.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN run_id != '' THEN run_id ELSE id END) AS cnt
       FROM dream_runs
       WHERE owner_id = ?1 AND month_key = ?2 AND mode = 'managed' AND dry_run = 0`
    )
      .bind(ownerId, monthKey)
      .first();
  } catch {
    await ensureDreamRunsRunId(env);
    row = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM dream_runs
       WHERE owner_id = ?1 AND month_key = ?2 AND mode = 'managed' AND dry_run = 0`
    )
      .bind(ownerId, monthKey)
      .first();
  }
  return {
    monthKey,
    monthlyRunsUsed: Number(row?.cnt || 0),
    monthlyQuota: DREAM_MONTHLY_QUOTA[plan] ?? DREAM_MONTHLY_QUOTA.free,
  };
}

async function ensureDreamConfig(env, ownerId, plan = 'free') {
  const isPaid = isPaidDreamPlan(plan);
  const defaultMode = isPaid ? 'managed' : 'acp';
  const existing = await env.DB.prepare('SELECT * FROM dream_configs WHERE owner_id = ?1')
    .bind(ownerId)
    .first();
  if (existing) {
    const rawMode = existing.mode === 'local' ? 'acp' : (existing.mode || defaultMode);
    const effectiveMode = !isPaid && rawMode === 'managed' ? 'acp' : rawMode;
    const rawModel = existing.model || '';
    const effectiveModel =
      effectiveMode === 'managed'
        ? DREAM_MODEL_IDS.has(rawModel)
          ? rawModel
          : DREAM_MODELS[0].id
        : rawModel || 'default';
    return {
      enabled: Boolean(existing.enabled),
      mode: effectiveMode,
      model: effectiveModel,
      acpAgent: existing.acp_agent || 'agy',
      byokProvider: existing.byok_provider || 'openai',
      schedule: VALID_DREAM_SCHEDULES.has(existing.schedule) ? existing.schedule : 'daily',
      inboxThreshold: Number(existing.inbox_threshold || 12),
      idleMinutes: Number(existing.idle_minutes || 60),
      minHoursBetweenRuns: Number(existing.min_hours_between_runs || 12),
      minNewCapsules: Number(existing.min_new_capsules || 4),
      updatedAt: existing.updated_at || null,
    };
  }
  return {
    enabled: true,
    mode: defaultMode,
    model: isPaid ? DREAM_MODELS[0].id : 'default',
    acpAgent: 'agy',
    byokProvider: 'openai',
    schedule: 'daily',
    inboxThreshold: 12,
    idleMinutes: 60,
    minHoursBetweenRuns: 12,
    minNewCapsules: 4,
    updatedAt: null,
  };
}

const PLAN_CATALOG = [
  {
    id: 'free',
    name: 'Starter',
    tagline: 'Free forever locally, plus encrypted sync across two devices.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    maxDevices: PLAN_LIMITS.free.maxDevices,
    maxBundles: PLAN_LIMITS.free.maxBundles,
    highlights: [
      'Unlimited encrypted memories & local notes',
      'All 6 AI coding tools + Obsidian & VS Code native',
      'Single-account post-quantum ready sync',
      'Up to 2 active devices',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For daily builders across laptops, desktops, and cloud devboxes.',
    monthlyUsd: 15,
    yearlyUsd: 12,
    maxDevices: PLAN_LIMITS.pro.maxDevices,
    maxBundles: PLAN_LIMITS.pro.maxBundles,
    popular: true,
    highlights: [
      'Everything in Starter',
      'Unlimited encrypted memories',
      'Up to 25 active synced devices (automatic dedupe)',
      'Managed Cloud Dreaming (400 runs/mo, zero setup)',
    ],
  },
  {
    id: 'plus',
    name: 'Plus',
    tagline: 'Unlimited devices and high-volume Managed Cloud Dreaming for heavy builders.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    maxDevices: PLAN_LIMITS.plus.maxDevices,
    maxBundles: PLAN_LIMITS.plus.maxBundles,
    highlights: [
      'Everything in Pro',
      'Unlimited active devices & unlimited memories',
      'High-volume Managed Cloud Dreaming (2,000 runs/mo)',
      'All open-weight Workers AI models (Llama 3.3, Gemma 4, GPT-OSS 120B, Qwen Coder)',
    ],
  },
];

const HEX_16_RE = /^[a-f0-9]{16}$/;
const HEX_32_RE = /^[a-f0-9]{32}$/;
const HEX_48_RE = /^[a-f0-9]{48}$/;
const HEX_64_RE = /^[a-f0-9]{64}$/;
const HEX_128_RE = /^[a-f0-9]{128}$/;
const MACHINE_ID_RE = /^[a-f0-9]{32,64}$/;
const HEX_DIGEST_RE = /^[a-f0-9]{16,64}$/;
const HEX_EVEN_RE = /^(?:[a-f0-9]{2})+$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_TEAM_SIZES = new Set(['1-5', '6-20', '21-100', '100+']);
const VALID_TOPICS = new Set(['enterprise', 'team-onboarding', 'support', 'security']);

const ACCESS_TTL_SEC = 3600; // 1 hour
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const PBKDF2_ITERS = 100000;

const enc = new TextEncoder();
const dec = new TextDecoder();

function nowIso() {
  return new Date().toISOString();
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(byteLen) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecodeToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  if (typeof crypto?.subtle?.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(ab, bb);
  }
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

const DUMMY_PBKDF2_SALT = '00112233445566778899aabbccddeeff';

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(value)));
  return bytesToHex(new Uint8Array(digest));
}

async function hmacSha256Hex(secret, payloadBytes) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, payloadBytes);
  return bytesToHex(new Uint8Array(sig));
}

async function hashPassword(password, saltHex) {
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations: PBKDF2_ITERS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function signJwt(payload, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyJwt(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('malformed_jwt');
  const [headerB64, bodyB64, sigB64] = parts;
  const header = JSON.parse(dec.decode(base64UrlDecodeToBytes(headerB64)));
  if (!header || header.alg !== 'HS256') throw new Error('invalid_algorithm');
  const signingInput = `${headerB64}.${bodyB64}`;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedSig = base64UrlEncode(
    new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(signingInput)))
  );
  if (!timingSafeEqualStr(sigB64, expectedSig)) throw new Error('invalid_signature');
  const payload = JSON.parse(dec.decode(base64UrlDecodeToBytes(bodyB64)));
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) throw new Error('token_not_active');
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) throw new Error('token_expired');
  if (payload.iss && payload.iss !== JWT_ISSUER) throw new Error('invalid_issuer');
  if (payload.aud && payload.aud !== JWT_AUDIENCE) throw new Error('invalid_audience');
  if (!payload.sub) throw new Error('missing_subject');
  return payload;
}

function generatePairingCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function jsonResp(data, status = 200, extraHeaders = null) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  });
  if (extraHeaders) {
    if (Array.isArray(extraHeaders)) {
      for (const [k, v] of extraHeaders) {
        if (k && v !== undefined && v !== null) headers.append(k, String(v));
      }
    } else {
      for (const [k, v] of Object.entries(extraHeaders)) {
        if (v !== undefined && v !== null) headers.set(k, String(v));
      }
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function isHttpsRequest(request) {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

function getCookieValue(request, name) {
  const raw = request.headers.get('Cookie') || '';
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return part.slice(idx + 1).trim();
  }
  return '';
}

function buildRefreshCookieHeader(token, isHttps = true) {
  return `${REFRESH_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/api/v1/auth; Max-Age=${Math.floor(REFRESH_TTL_MS / 1000)}${isHttps ? '; Secure' : ''}`;
}

function buildClearRefreshCookieHeader(isHttps = true) {
  return `${REFRESH_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/api/v1/auth; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

function getOAuthProviderConfig(env, provider) {
  if (provider === 'github') {
    const clientId = String(env.GITHUB_CLIENT_ID || '').trim();
    const clientSecret = String(env.GITHUB_CLIENT_SECRET || '').trim();
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (provider === 'google') {
    const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  return null;
}

function getOAuthOrigin(request, env) {
  try {
    const url = new URL(request.url);
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      return `${url.protocol}//${url.host}`;
    }
  } catch {
    // Fall through to PUBLIC_ORIGIN
  }
  return String(env.PUBLIC_ORIGIN || inferPublicOrigin(request)).trim().replace(/\/+$/, '');
}

function sanitizeOAuthReturnTo(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 512) return '/app';
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return '/app';
  if (/[\r\n\x00-\x1f\x7f]/.test(s)) return '/app';
  const qIdx = s.indexOf('?');
  const pathOnly = qIdx >= 0 ? s.slice(0, qIdx) : s;
  if (pathOnly === '/app' || pathOnly.startsWith('/app/') || pathOnly === '/cli-connect') {
    return s;
  }
  return '/app';
}

function appendQueryParam(relPath, key, val) {
  const safe = sanitizeOAuthReturnTo(relPath);
  const qIdx = safe.indexOf('?');
  const pathOnly = qIdx >= 0 ? safe.slice(0, qIdx) : safe;
  const params = new URLSearchParams(qIdx >= 0 ? safe.slice(qIdx + 1) : '');
  params.set(key, val);
  const qs = params.toString();
  return qs ? `${pathOnly}?${qs}` : pathOnly;
}

function buildOAuthStateCookie(state, isHttps = true) {
  return `${OAUTH_STATE_COOKIE}=${state}; HttpOnly; SameSite=Lax; Path=/api/v1/auth/oauth; Max-Age=${Math.floor(OAUTH_STATE_TTL_MS / 1000)}${isHttps ? '; Secure' : ''}`;
}

function buildClearOAuthStateCookie(isHttps = true) {
  return `${OAUTH_STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/v1/auth/oauth; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

function buildOAuthBindCookie(bindToken, isHttps = true) {
  return `${OAUTH_BIND_COOKIE}=${bindToken}; HttpOnly; SameSite=Lax; Path=/api/v1/auth/oauth/exchange; Max-Age=120${isHttps ? '; Secure' : ''}`;
}

function buildClearOAuthBindCookie(isHttps = true) {
  return `${OAUTH_BIND_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/v1/auth/oauth/exchange; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

function buildOAuthRedirectResp(location, setCookies = []) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  for (const c of setCookies) {
    if (c) headers.append('Set-Cookie', c);
  }
  return new Response(null, { status: 302, headers });
}

async function generatePkcePair() {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const verifier = base64UrlEncode(raw);
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

async function createOAuthAuthorizationUrl(env, request, { provider, mode = 'login', linkUid = '', returnTo = '/app' }) {
  const cfg = getOAuthProviderConfig(env, provider);
  if (!cfg) return null;
  const state = randomHex(32);
  const stateHash = await sha256Hex(state);
  const { verifier, challenge } = await generatePkcePair();
  const nonce = provider === 'google' ? randomHex(16) : '';
  const safeReturnTo = sanitizeOAuthReturnTo(returnTo);
  const ts = nowIso();
  const origin = getOAuthOrigin(request, env);
  const redirectUri = `${origin}/api/v1/auth/oauth/${provider}/callback`;

  await env.DB.prepare(
    `INSERT INTO oauth_states
     (state_hash, provider, mode, link_uid, pkce_verifier, nonce, return_to, expires_at_ms, consumed_at_ms, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9)`
  )
    .bind(
      stateHash,
      provider,
      mode,
      String(linkUid || ''),
      verifier,
      nonce,
      safeReturnTo,
      Date.now() + OAUTH_STATE_TTL_MS,
      ts
    )
    .run();

  let authorizeUrl = '';
  if (provider === 'github') {
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    authorizeUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;
  } else {
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    authorizeUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
  return { authorizeUrl, state };
}

async function exchangeProviderIdentity(env, request, { provider, code, pkceVerifier, expectedNonce }) {
  const cfg = getOAuthProviderConfig(env, provider);
  if (!cfg) return { ok: false, error: 'oauth_provider_error' };
  const origin = getOAuthOrigin(request, env);
  const redirectUri = `${origin}/api/v1/auth/oauth/${provider}/callback`;

  try {
    if (provider === 'github') {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'Vigill-Cloud/1.0',
        },
        body: JSON.stringify({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: pkceVerifier,
        }),
      });
      if (!tokenRes.ok) return { ok: false, error: 'oauth_provider_error' };
      const tokenData = await tokenRes.json().catch(() => null);
      const accessToken = String(tokenData?.access_token || '').trim();
      if (!accessToken) return { ok: false, error: 'oauth_provider_error' };

      const ghHeaders = {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Vigill-Cloud/1.0',
      };
      const [userRes, emailsRes] = await Promise.all([
        fetch('https://api.github.com/user', { headers: ghHeaders }),
        fetch('https://api.github.com/user/emails', { headers: ghHeaders }),
      ]);
      if (!userRes.ok || !emailsRes.ok) return { ok: false, error: 'oauth_provider_error' };
      const ghUser = await userRes.json().catch(() => null);
      const ghEmails = await emailsRes.json().catch(() => null);
      if (!ghUser?.id || !Array.isArray(ghEmails)) return { ok: false, error: 'oauth_provider_error' };

      const picked =
        ghEmails.find((e) => e && e.primary === true && e.verified === true && typeof e.email === 'string') ||
        ghEmails.find((e) => e && e.verified === true && typeof e.email === 'string');
      if (!picked) return { ok: false, error: 'oauth_email_unverified' };

      const cleanEmail = String(picked.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) {
        return { ok: false, error: 'oauth_email_unverified' };
      }
      const login = String(ghUser.login || '').trim().slice(0, 80);
      const displayName = String(ghUser.name || login || cleanEmail.split('@')[0]).trim().slice(0, 80);
      return {
        ok: true,
        providerAccountId: String(ghUser.id),
        email: cleanEmail,
        displayName,
        login,
      };
    }

    // Google OAuth 2.0 / OIDC
    const form = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: pkceVerifier,
    });
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!tokenRes.ok) return { ok: false, error: 'oauth_provider_error' };
    const tokenData = await tokenRes.json().catch(() => null);
    const idToken = String(tokenData?.id_token || '').trim();
    const parts = idToken.split('.');
    if (parts.length !== 3) return { ok: false, error: 'oauth_provider_error' };

    const claims = JSON.parse(dec.decode(base64UrlDecodeToBytes(parts[1])));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims || (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com')) {
      return { ok: false, error: 'oauth_provider_error' };
    }
    if (claims.aud !== cfg.clientId) return { ok: false, error: 'oauth_provider_error' };
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
      return { ok: false, error: 'oauth_provider_error' };
    }
    if (!expectedNonce || !timingSafeEqualStr(String(claims.nonce || ''), expectedNonce)) {
      return { ok: false, error: 'oauth_provider_error' };
    }
    if (!claims.sub) return { ok: false, error: 'oauth_provider_error' };
    if (claims.email_verified !== true) return { ok: false, error: 'oauth_email_unverified' };

    const cleanEmail = String(claims.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) {
      return { ok: false, error: 'oauth_email_unverified' };
    }
    const displayName = String(claims.name || cleanEmail.split('@')[0]).trim().slice(0, 80);
    return {
      ok: true,
      providerAccountId: String(claims.sub),
      email: cleanEmail,
      displayName,
      login: cleanEmail,
    };
  } catch (err) {
    console.warn(`OAuth ${provider} exchange failed:`, err?.message || err);
    return { ok: false, error: 'oauth_provider_error' };
  }
}

async function listOAuthProvidersForUser(env, uid) {
  try {
    const res = await env.DB.prepare(
      'SELECT provider, email, login, created_at FROM oauth_accounts WHERE uid = ?1 ORDER BY created_at ASC'
    )
      .bind(uid)
      .all();
    return (res.results || []).map((r) => ({
      provider: r.provider,
      email: r.email || '',
      login: r.login || '',
      createdAt: r.created_at,
    }));
  } catch {
    return [];
  }
}

function isAllowedApiOrigin(origin, request) {
  const clean = String(origin || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!clean) return false;
  const selfOrigin = inferPublicOrigin(request).replace(/\/+$/, '').toLowerCase();
  if (clean === selfOrigin || clean === 'https://vigill.dev' || clean === 'https://www.vigill.dev') {
    return true;
  }
  if (/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(clean)) {
    return true;
  }
  return false;
}

function checkOriginCsrf(request, pathname) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  if (pathname.includes('/webhooks/') || pathname.includes('/webhook/')) return null;
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  if (!isAllowedApiOrigin(origin, request)) {
    return jsonResp(
      { error: 'forbidden_origin', message: 'Cross-origin request blocked.' },
      403
    );
  }
  return null;
}

async function readJsonBody(request, maxBytes = 1_500_000, { requireJsonContentType = false } = {}) {
  const clHeader = request.headers.get('Content-Length');
  if (clHeader && Number(clHeader) > maxBytes) {
    return { __error: 'payload_too_large' };
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    return { __error: 'payload_too_large' };
  }
  if (!text) return {};
  if (requireJsonContentType) {
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return { __error: 'unsupported_media_type' };
    }
  }
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : { __error: 'invalid_json' };
  } catch {
    return { __error: 'invalid_json' };
  }
}

function bodyErrorResp(body) {
  if (!body || !body.__error) return null;
  if (body.__error === 'payload_too_large') {
    return jsonResp({ error: 'payload_too_large', message: 'Request body exceeds allowed size.' }, 413);
  }
  if (body.__error === 'unsupported_media_type') {
    return jsonResp({ error: 'unsupported_media_type', message: 'Content-Type must be application/json.' }, 415);
  }
  return jsonResp({ error: 'invalid_json', message: 'Request body must be valid JSON.' }, 400);
}

async function nextMonotonicSeq(env, table, scopeCol, scopeVal) {
  const allowed = table === 'brain_files' ? 'brain_files' : 'team_sync_deltas';
  const col = scopeCol === 'vault_id' ? 'vault_id' : 'owner_id';
  const row = await env.DB.prepare(`SELECT COALESCE(MAX(seq), 0) AS m FROM ${allowed} WHERE ${col} = ?1`)
    .bind(scopeVal)
    .first();
  return Math.max(Date.now(), Number(row?.m || 0) + 1);
}

async function issueSessionTokens(env, user, deviceId = '', familyId = '') {
  const nowSec = Math.floor(Date.now() / 1000);
  const idToken = await signJwt(
    {
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      jti: randomHex(12),
      sub: user.uid,
      email: user.email,
      name: user.display_name || user.email.split('@')[0],
      email_verified: Boolean(user.email_verified),
      iat: nowSec,
      exp: nowSec + ACCESS_TTL_SEC,
    },
    env.JWT_SECRET
  );
  const refreshToken = `krt_${randomHex(32)}`;
  const tokenHash = await sha256Hex(refreshToken);
  const famId = familyId || `fam_${randomHex(12)}`;
  await env.DB.prepare(
    'INSERT INTO refresh_tokens (token_hash, uid, device_id, family_id, revoked_at_ms, expires_at_ms, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)'
  )
    .bind(tokenHash, user.uid, String(deviceId || ''), famId, Date.now() + REFRESH_TTL_MS, nowIso())
    .run();
  return { idToken, refreshToken, familyId: famId };
}

function generateSixDigitOtp() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1_000_000).padStart(6, '0');
}

async function hashOtpCode(env, email, purpose, code) {
  return sha256Hex(`otp:${env.JWT_SECRET}:${email}:${purpose}:${code}`);
}

async function createAndSendOtp(env, ctx, request, { uid = '', email, displayName = '', purpose, ip = '' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const code = generateSixDigitOtp();
  const codeHash = await hashOtpCode(env, cleanEmail, purpose, code);
  const nowMs = Date.now();
  const ts = nowIso();
  const id = `otp_${randomHex(10)}`;

  await env.DB.prepare(
    'UPDATE email_otps SET consumed_at_ms = ?1 WHERE email = ?2 AND purpose = ?3 AND consumed_at_ms = 0'
  )
    .bind(nowMs, cleanEmail, purpose)
    .run();
  await env.DB.prepare(
    `INSERT INTO email_otps
     (id, uid, email, purpose, code_hash, attempts, max_attempts, expires_at_ms, consumed_at_ms, created_ip, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 0, 5, ?6, 0, ?7, ?8)`
  )
    .bind(id, uid || '', cleanEmail, purpose, codeHash, nowMs + OTP_TTL_MS, String(ip || '').slice(0, 64), ts)
    .run();

  const mail = buildEmailOtpEmail({
    name: displayName || cleanEmail.split('@')[0],
    code,
    purpose,
    expiresMinutes: Math.floor(OTP_TTL_MS / 60000),
    origin: inferPublicOrigin(request),
  });
  const otpCategory =
    purpose === 'reset_password' ? 'otp_reset' : purpose === 'step_up' ? 'otp_step_up' : 'otp_verify';
  const sendPromise = sendResendEmail(env, {
    to: cleanEmail,
    ...mail,
    idempotencyKey: `otp/${id}`,
    category: otpCategory,
    uid,
  });
  const actPromise = recordAdminActivity(env, {
    category: 'auth',
    action: 'otp_sent',
    status: 'ok',
    uid,
    email: cleanEmail,
    provider: 'otp',
    path: '/api/v1/auth/otp/send',
    ip,
    detail: `Sent 6-digit code (${purpose.replace(/_/g, ' ')})`,
  });
  if (ctx?.waitUntil) {
    ctx.waitUntil(sendPromise);
    ctx.waitUntil(actPromise);
  } else {
    await sendPromise;
    await actPromise;
  }
  return { id, expiresInSec: Math.floor(OTP_TTL_MS / 1000) };
}

async function isLockedOut(env, key) {
  const row = await env.DB.prepare('SELECT failures, locked_until_ms FROM auth_lockouts WHERE key = ?1')
    .bind(key)
    .first();
  if (!row) return { locked: false, retryAfterSec: 0 };
  const remainingMs = Number(row.locked_until_ms || 0) - Date.now();
  if (remainingMs > 0) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }
  return { locked: false, retryAfterSec: 0 };
}

async function recordAuthFailure(env, key, maxFailures = 5, lockMs = 15 * 60 * 1000) {
  const nowMs = Date.now();
  const ts = nowIso();
  const existing = await env.DB.prepare('SELECT failures, locked_until_ms FROM auth_lockouts WHERE key = ?1')
    .bind(key)
    .first();
  const prevFailures =
    existing && Number(existing.locked_until_ms || 0) > nowMs
      ? Number(existing.failures || 0)
      : existing && Number(existing.locked_until_ms || 0) === 0
        ? Number(existing.failures || 0)
        : 0;
  const failures = prevFailures + 1;
  const lockedUntilMs = failures >= maxFailures ? nowMs + lockMs : 0;
  await env.DB.prepare(
    `INSERT INTO auth_lockouts (key, failures, locked_until_ms, updated_at)
     VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(key) DO UPDATE SET
       failures = excluded.failures,
       locked_until_ms = excluded.locked_until_ms,
       updated_at = excluded.updated_at`
  )
    .bind(key, failures, lockedUntilMs, ts)
    .run();
  return { failures, locked: lockedUntilMs > nowMs, retryAfterSec: lockedUntilMs > nowMs ? Math.ceil(lockMs / 1000) : 0 };
}

async function clearAuthFailures(env, key) {
  await env.DB.prepare('DELETE FROM auth_lockouts WHERE key = ?1').bind(key).run();
}

async function consumeOtp(env, { email, purpose, code }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').trim();
  if (!OTP_RE.test(cleanCode)) {
    return { ok: false, status: 400, error: 'invalid_otp', message: 'Enter the 6-digit verification code.' };
  }
  const lockKey = `otp:${cleanEmail}:${purpose}`;
  const lock = await isLockedOut(env, lockKey);
  if (lock.locked) {
    return {
      ok: false,
      status: 429,
      error: 'otp_locked',
      message: 'Too many invalid codes. Please wait before trying again.',
      retryAfterSec: lock.retryAfterSec,
    };
  }
  const row = await env.DB.prepare(
    `SELECT * FROM email_otps
     WHERE email = ?1 AND purpose = ?2 AND consumed_at_ms = 0
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(cleanEmail, purpose)
    .first();
  if (!row) {
    await recordAuthFailure(env, lockKey);
    return { ok: false, status: 400, error: 'otp_not_found', message: 'No active code found. Request a new code.' };
  }
  if (Date.now() > Number(row.expires_at_ms || 0)) {
    return { ok: false, status: 400, error: 'otp_expired', message: 'This code expired. Request a new code.' };
  }
  if (Number(row.attempts || 0) >= Number(row.max_attempts || 5)) {
    await recordAuthFailure(env, lockKey);
    return { ok: false, status: 429, error: 'otp_locked', message: 'Too many incorrect attempts. Request a new code.' };
  }
  await env.DB.prepare('UPDATE email_otps SET attempts = attempts + 1 WHERE id = ?1')
    .bind(row.id)
    .run();
  const expectedHash = await hashOtpCode(env, cleanEmail, purpose, cleanCode);
  if (!timingSafeEqualStr(expectedHash, row.code_hash)) {
    const fail = await recordAuthFailure(env, lockKey);
    if (fail.locked) {
      return {
        ok: false,
        status: 429,
        error: 'otp_locked',
        message: 'Too many incorrect codes. Please wait 15 minutes before trying again.',
        retryAfterSec: fail.retryAfterSec,
      };
    }
    return { ok: false, status: 400, error: 'invalid_otp', message: 'That code does not match. Please try again.' };
  }
  const updateRes = await env.DB.prepare(
    'UPDATE email_otps SET consumed_at_ms = ?1 WHERE id = ?2 AND consumed_at_ms = 0'
  )
    .bind(Date.now(), row.id)
    .run();
  if (Number(updateRes?.meta?.changes ?? 0) !== 1) {
    return { ok: false, status: 400, error: 'otp_used', message: 'This code has already been used.' };
  }
  await clearAuthFailures(env, lockKey);
  return { ok: true, uid: row.uid || '', email: cleanEmail };
}

async function requireVerifiedEmail(auth, env) {
  const row = await env.DB.prepare('SELECT email_verified FROM users WHERE uid = ?1')
    .bind(auth.user.uid)
    .first();
  if (!row) return null;
  if (!row.email_verified) {
    return jsonResp(
      {
        error: 'email_not_verified',
        message: 'Please verify your email address with the 6-digit code sent to your inbox before continuing.',
      },
      403
    );
  }
  return null;
}

async function verifyStepUpToken(env, uid, token) {
  if (!token) return false;
  try {
    const payload = await verifyJwt(token, env.JWT_SECRET);
    return payload.sub === uid && payload.scope === 'step_up';
  } catch {
    return false;
  }
}

async function verifyTurnstile(request, env, token) {
  const secret = String(env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return { ok: true };
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      response: jsonResp(
        { error: 'captcha_failed', message: 'Please complete the human verification check.' },
        400
      ),
    };
  }
  try {
    const form = new URLSearchParams({
      secret,
      response: cleanToken,
      remoteip: getClientIp(request),
    });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success === true) {
      return { ok: true };
    }
  } catch {
    // Fall through to failure response
  }
  return {
    ok: false,
    response: jsonResp(
      { error: 'captcha_failed', message: 'Human verification failed. Please retry.' },
      400
    ),
  };
}

async function revokeDeviceTokens(env, uid, deviceId) {
  if (!uid || !deviceId) return;
  await env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1 AND device_id = ?2')
    .bind(uid, deviceId)
    .run();
}

async function requireAuth(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { error: jsonResp({ error: 'missing_bearer_token' }, 401) };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return { error: jsonResp({ error: 'empty_bearer_token' }, 401) };
  }
  try {
    const payload = await verifyJwt(idToken, env.JWT_SECRET);
    return {
      user: {
        uid: String(payload.sub),
        email: String(payload.email || ''),
        displayName: String(payload.name || ''),
        emailVerified: Boolean(payload.email_verified),
        idToken,
      },
    };
  } catch (err) {
    return {
      error: jsonResp(
        {
          error: 'invalid_token',
          message: err instanceof Error ? err.message : 'token verification failed',
        },
        401
      ),
    };
  }
}

async function ensureAccount(env, uid, email) {
  const existing = await env.DB.prepare('SELECT * FROM accounts WHERE owner_id = ?1')
    .bind(uid)
    .first();
  if (existing) {
    const recoveryAdkJson = existing.recovery_adk_json || '';
    const passwordAdkJson = existing.password_adk_json || '';
    return {
      ownerId: existing.owner_id,
      email: existing.email,
      plan: existing.plan,
      maxDevices: existing.max_devices,
      maxBundles: existing.max_bundles,
      bundleCount: existing.bundle_count,
      recoveryAdkJson,
      passwordAdkJson,
      adkConfigured: Boolean(recoveryAdkJson || passwordAdkJson),
      polarCustomerId: existing.polar_customer_id || '',
      polarSubscriptionId: existing.polar_subscription_id || '',
      subscriptionStatus: existing.subscription_status || 'free',
      createdAt: existing.created_at,
      updatedAt: existing.updated_at,
    };
  }
  const ts = nowIso();
  await env.DB.prepare(
    `INSERT INTO accounts
     (owner_id, email, plan, max_devices, max_bundles, bundle_count, subscription_status, created_at, updated_at)
     VALUES (?1, ?2, 'free', ?3, ?4, 0, 'free', ?5, ?5)`
  )
    .bind(uid, email || '', PLAN_LIMITS.free.maxDevices, PLAN_LIMITS.free.maxBundles, ts)
    .run();
  return {
    ownerId: uid,
    email: email || '',
    plan: 'free',
    maxDevices: PLAN_LIMITS.free.maxDevices,
    maxBundles: PLAN_LIMITS.free.maxBundles,
    bundleCount: 0,
    recoveryAdkJson: '',
    passwordAdkJson: '',
    adkConfigured: false,
    polarCustomerId: '',
    polarSubscriptionId: '',
    subscriptionStatus: 'free',
    createdAt: ts,
    updatedAt: ts,
  };
}

function validatePqcPubkeys(pqcPubkeyHex, x25519PubkeyHex) {
  const pqc = String(pqcPubkeyHex || '').trim().toLowerCase();
  const x25 = String(x25519PubkeyHex || '').trim().toLowerCase();
  if (pqc && (pqc.length !== PQC_MLKEM768_EK_HEX_LEN || !HEX_PQC_EK_RE.test(pqc))) {
    return { error: 'invalid_pqc_pubkey', message: 'ML-KEM-768 encapsulation key must be 2368 hex characters.' };
  }
  if (x25 && !HEX_64_RE.test(x25)) {
    return { error: 'invalid_x25519_pubkey', message: 'X25519 public key must be 64 hex characters.' };
  }
  return { pqcPubkeyHex: pqc, x25519PubkeyHex: x25 };
}

async function listActivePeerDevices(env, ownerId) {
  const res = await env.DB.prepare(
    `SELECT id, name, key_fingerprint, ed25519_pubkey_hex, pqc_pubkey_hex, x25519_pubkey_hex, wrapped_adk_json
     FROM devices WHERE owner_id = ?1 AND status = 'active' ORDER BY created_at ASC`
  )
    .bind(ownerId)
    .all();
  return (res.results || []).map((d) => ({
    deviceId: d.id,
    deviceName: d.name,
    keyFingerprint: d.key_fingerprint || '',
    ed25519PubkeyHex: d.ed25519_pubkey_hex || '',
    pqcPubkeyHex: d.pqc_pubkey_hex || '',
    x25519PubkeyHex: d.x25519_pubkey_hex || '',
    needsAdkWrap: !d.wrapped_adk_json,
  }));
}

async function checkRateLimit(env, key, maxHits, windowMs) {
  const nowMs = Date.now();
  const cutoff = nowMs - windowMs;
  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?1 AND ts_ms < ?2')
    .bind(key, cutoff)
    .run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS cnt, MIN(ts_ms) AS oldest FROM rate_limits WHERE key = ?1')
    .bind(key)
    .first();
  const count = Number(row?.cnt || 0);
  if (count >= maxHits) {
    const oldest = Number(row?.oldest || nowMs);
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return { limited: true, limit: maxHits, remaining: 0, retryAfterSec };
  }
  await env.DB.prepare('INSERT INTO rate_limits (key, ts_ms) VALUES (?1, ?2)')
    .bind(key, nowMs)
    .run();
  return {
    limited: false,
    limit: maxHits,
    remaining: Math.max(0, maxHits - count - 1),
    retryAfterSec: 0,
  };
}

function rateLimitResp(rl, message = 'Too many requests. Please wait a moment and try again.') {
  return jsonResp(
    { error: 'rate_limited', message, retryAfterSec: rl.retryAfterSec },
    429,
    {
      'Retry-After': String(rl.retryAfterSec || 60),
      'X-RateLimit-Limit': String(rl.limit || 0),
      'X-RateLimit-Remaining': '0',
    }
  );
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
    'unknown'
  );
}

function inferPublicOrigin(request) {
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

function formatDeviceRow(r, telemetry = null) {
  return {
    id: r.id,
    ownerId: r.owner_id,
    name: r.name,
    platform: r.platform,
    keyFingerprint: r.key_fingerprint,
    machineIdHash: r.machine_id_hash || '',
    ed25519PubkeyHex: r.ed25519_pubkey_hex || '',
    pqcAlgorithm: r.pqc_algorithm || PQC_ALGORITHM_V3,
    hasPqcKey: Boolean(r.pqc_pubkey_hex),
    adkReady: Boolean(r.wrapped_adk_json),
    status: r.status,
    createdAt: r.created_at,
    lastSyncAt: r.last_sync_at,
    telemetry: telemetry || null,
  };
}

function sanitizeTelemetryInt(v) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(100000000, Math.floor(n));
}

function sanitizeTelemetryPayload(raw) {
  const cliVersionRaw = String(raw?.cliVersion || '').trim();
  const cliVersion = CLI_VERSION_RE.test(cliVersionRaw) ? cliVersionRaw : '';
  const daemonRunning = Boolean(raw?.daemonRunning);
  const rawHarnesses = Array.isArray(raw?.harnesses) ? raw.harnesses : [];
  const harnessSet = new Set();
  for (const h of rawHarnesses) {
    const slug = String(h || '').trim().toLowerCase();
    if (VALID_HARNESS_IDS.has(slug)) harnessSet.add(slug);
  }
  return {
    cliVersion,
    daemonRunning,
    harnesses: Array.from(harnessSet).sort(),
    activeCapsules: sanitizeTelemetryInt(raw?.activeCapsules),
    coldCapsules: sanitizeTelemetryInt(raw?.coldCapsules),
    deadEndsCount: sanitizeTelemetryInt(raw?.deadEndsCount),
    astGreen: sanitizeTelemetryInt(raw?.astGreen),
    astDrifted: sanitizeTelemetryInt(raw?.astDrifted),
    astOrphaned: sanitizeTelemetryInt(raw?.astOrphaned),
    secretsScrubbed: sanitizeTelemetryInt(raw?.secretsScrubbed),
    autoInvariants: sanitizeTelemetryInt(raw?.autoInvariants),
    recallsTotal: sanitizeTelemetryInt(raw?.recallsTotal),
  };
}

function formatTelemetryRow(r) {
  let harnesses = [];
  try {
    const parsed = JSON.parse(r.harnesses_json || '[]');
    if (Array.isArray(parsed)) {
      harnesses = parsed.filter((h) => VALID_HARNESS_IDS.has(String(h || '').toLowerCase()));
    }
  } catch {
    harnesses = [];
  }
  return {
    deviceId: r.device_id,
    cliVersion: r.cli_version || '',
    daemonRunning: Boolean(r.daemon_running),
    harnesses,
    activeCapsules: Number(r.active_capsules || 0),
    coldCapsules: Number(r.cold_capsules || 0),
    deadEndsCount: Number(r.dead_ends_count || 0),
    astGreen: Number(r.ast_green || 0),
    astDrifted: Number(r.ast_drifted || 0),
    astOrphaned: Number(r.ast_orphaned || 0),
    secretsScrubbed: Number(r.secrets_scrubbed || 0),
    autoInvariants: Number(r.auto_invariants || 0),
    recallsTotal: Number(r.recalls_total || 0),
    updatedAt: r.updated_at || null,
  };
}

async function ensureTelemetryTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS device_telemetry (
      device_id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      cli_version TEXT NOT NULL DEFAULT '',
      daemon_running INTEGER NOT NULL DEFAULT 0,
      harnesses_json TEXT NOT NULL DEFAULT '[]',
      active_capsules INTEGER NOT NULL DEFAULT 0,
      cold_capsules INTEGER NOT NULL DEFAULT 0,
      dead_ends_count INTEGER NOT NULL DEFAULT 0,
      ast_green INTEGER NOT NULL DEFAULT 0,
      ast_drifted INTEGER NOT NULL DEFAULT 0,
      ast_orphaned INTEGER NOT NULL DEFAULT 0,
      secrets_scrubbed INTEGER NOT NULL DEFAULT 0,
      auto_invariants INTEGER NOT NULL DEFAULT 0,
      recalls_total INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`
  ).run();
}

async function upsertDeviceTelemetry(env, ownerId, deviceId, raw) {
  const clean = sanitizeTelemetryPayload(raw);
  const ts = nowIso();
  const runInsert = () =>
    env.DB.prepare(
      `INSERT OR REPLACE INTO device_telemetry (
        device_id, owner_id, cli_version, daemon_running, harnesses_json,
        active_capsules, cold_capsules, dead_ends_count, ast_green, ast_drifted,
        ast_orphaned, secrets_scrubbed, auto_invariants, recalls_total, updated_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`
    )
      .bind(
        deviceId,
        ownerId,
        clean.cliVersion,
        clean.daemonRunning ? 1 : 0,
        JSON.stringify(clean.harnesses),
        clean.activeCapsules,
        clean.coldCapsules,
        clean.deadEndsCount,
        clean.astGreen,
        clean.astDrifted,
        clean.astOrphaned,
        clean.secretsScrubbed,
        clean.autoInvariants,
        clean.recallsTotal,
        ts
      )
      .run();
  try {
    await runInsert();
  } catch {
    await ensureTelemetryTable(env);
    await runInsert();
  }
  return { ...clean, updatedAt: ts };
}

async function ensureOrgAuditTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS org_audit_events (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      actor_uid TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`
  ).run();
}

async function recordOrgAudit(env, orgId, user, action, target, detail = '') {
  const id = `aud_${randomHex(8)}`;
  const ts = nowIso();
  const safeTarget = String(target || '').slice(0, 120);
  const safeDetail = String(detail || '').slice(0, 240);
  const runInsert = () =>
    env.DB.prepare(
      `INSERT INTO org_audit_events (id, org_id, actor_uid, actor_email, action, target, detail, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
    )
      .bind(id, orgId, user.uid || '', user.email || '', action, safeTarget, safeDetail, ts)
      .run();
  try {
    await runInsert();
  } catch {
    try {
      await ensureOrgAuditTable(env);
      await runInsert();
    } catch {
      // Audit logging must never break primary org mutations
    }
  }
}

function formatBrainFileSummary(r, deviceFpById = new Map()) {
  const preview =
    typeof r.ciphertext_preview === 'string'
      ? r.ciphertext_preview
      : typeof r.ciphertext_hex === 'string'
        ? r.ciphertext_hex.slice(0, 281)
        : '';
  const hexLen = Number.isFinite(Number(r.ciphertext_hex_len))
    ? Number(r.ciphertext_hex_len)
    : typeof r.ciphertext_hex === 'string'
      ? r.ciphertext_hex.length
      : 0;
  const deleted = Boolean(r.deleted);
  const keyFingerprint =
    deviceFpById.get(r.device_id) || String(r.signer_pubkey_hex || '').slice(0, 16);
  return {
    id: `${r.owner_id}_${r.file_id}`,
    fileId: r.file_id,
    ownerId: r.owner_id,
    deviceId: r.device_id,
    keyFingerprint,
    version: r.version,
    algorithm: r.algorithm,
    nonceHex: r.nonce_hex,
    ciphertextHex: preview,
    ciphertextBytes: Math.floor(hexLen / 2),
    contentHash: r.content_hash,
    bundleDigest: r.content_hash,
    eventCount: deleted ? 0 : 1,
    updatedAt: r.updated_at,
    deleted,
    seq: r.seq,
    createdAt: r.created_at,
  };
}

function formatMemberRow(r) {
  return {
    id: r.id,
    orgId: r.org_id,
    uid: r.uid,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    ed25519PubkeyHex: r.ed25519_pubkey_hex,
    x25519PubkeyHex: r.x25519_pubkey_hex,
    keyFingerprint: r.key_fingerprint,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function requireTeamPlan(env, uid, email = '') {
  const account = await ensureAccount(env, uid, email);
  if (account.plan !== 'team') {
    return {
      error: jsonResp(
        {
          error: 'team_plan_required',
          plan: account.plan,
          message: 'Shared team organizations, RBAC vaults, and GitHub CI webhooks require the Team plan.',
        },
        402
      ),
    };
  }
  return { account };
}

async function requireOrgTeamPlan(env, orgId, fallbackUid = '') {
  const orgRow = await env.DB.prepare('SELECT owner_id FROM orgs WHERE org_id = ?1').bind(orgId).first();
  if (!orgRow) {
    return { error: jsonResp({ error: 'org_not_found' }, 404) };
  }
  return requireTeamPlan(env, orgRow.owner_id || fallbackUid, '');
}

async function countOwnerBundles(env, ownerId) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM brain_files WHERE owner_id = ?1')
    .bind(ownerId)
    .first()
    .catch(() => ({ cnt: 0 }));
  return Number(row?.cnt || 0);
}

async function findActiveOrgMembership(env, orgId, user) {
  const res = await env.DB.prepare('SELECT * FROM org_members WHERE org_id = ?1 ORDER BY created_at ASC')
    .bind(orgId)
    .all();
  const rows = res.results || [];
  // Require UID match so unverified registrations cannot hijack invited org emails.
  const match = rows.find((m) => m.status === 'active' && m.uid && m.uid === user.uid);
  return match ? { data: formatMemberRow(match), allRows: rows.map(formatMemberRow) } : null;
}

function getPolarEnvironment(env) {
  return String(env.POLAR_ENVIRONMENT || env.POLAR_SERVER || 'production').trim().toLowerCase() === 'sandbox'
    ? 'sandbox'
    : 'production';
}

function getPolarApiBase(env) {
  return getPolarEnvironment(env) === 'sandbox'
    ? 'https://sandbox-api.polar.sh'
    : 'https://api.polar.sh';
}

function formatPolarError(session, fallback) {
  const detail = session?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  if (Array.isArray(detail) && detail.length > 0) {
    const msgs = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && item.msg) {
          const loc = Array.isArray(item.loc) ? item.loc.join('.') : '';
          return loc ? `${loc}: ${item.msg}` : String(item.msg);
        }
        return '';
      })
      .filter(Boolean);
    if (msgs.length > 0) return msgs.join('; ');
  }
  if (typeof session?.error === 'string' && session.error.trim()) return session.error.trim();
  return fallback;
}

function polarHeaders(env) {
  return {
    Authorization: `Bearer ${String(env.POLAR_ACCESS_TOKEN || '').trim()}`,
    'Content-Type': 'application/json',
    'Polar-Version': String(env.POLAR_API_VERSION || '2026-10').trim(),
  };
}

function getPolarProductId(env, plan, interval) {
  const key = `POLAR_PRODUCT_${String(plan).toUpperCase()}_${String(interval).toUpperCase()}`;
  return String(env[key] || '').trim();
}

function resolvePlanFromPolarProductId(env, productId) {
  const pid = String(productId || '').trim();
  if (!pid) return '';
  if (pid === String(env.POLAR_PRODUCT_PRO_MONTHLY || '').trim() || pid === String(env.POLAR_PRODUCT_PRO_YEARLY || '').trim()) {
    return 'pro';
  }
  if (pid === String(env.POLAR_PRODUCT_PLUS_MONTHLY || '').trim() || pid === String(env.POLAR_PRODUCT_PLUS_YEARLY || '').trim()) {
    return 'plus';
  }
  if (
    isTeamsEnabled(env) &&
    (pid === String(env.POLAR_PRODUCT_TEAM_MONTHLY || '').trim() || pid === String(env.POLAR_PRODUCT_TEAM_YEARLY || '').trim())
  ) {
    return 'team';
  }
  return '';
}

const CHECKOUT_ID_RE = /^[0-9a-f-]{16,64}$/i;

async function syncAccountFromPolarState(env, uid, email, checkoutId = '') {
  const polarToken = String(env.POLAR_ACCESS_TOKEN || '').trim();
  if (!polarToken || !uid) return { synced: false };

  const polarBase = getPolarApiBase(env);
  const headers = polarHeaders(env);
  const cleanCheckoutId = String(checkoutId || '').trim();
  const ts = nowIso();

  try {
    const stateRes = await fetch(
      `${polarBase}/v1/customers/external/${encodeURIComponent(uid)}/state`,
      { headers }
    );
    if (stateRes.ok) {
      const state = await stateRes.json().catch(() => ({}));
      const activeSubs = (Array.isArray(state?.active_subscriptions) ? state.active_subscriptions : []).filter((sub) => {
        const st = String(sub?.status || '').trim().toLowerCase();
        return st === 'active' || st === 'trialing';
      });
      if (activeSubs.length > 0) {
        let bestSub = activeSubs[0];
        let bestPlan = String(
          bestSub?.metadata?.plan || resolvePlanFromPolarProductId(env, bestSub?.product_id) || 'pro'
        )
          .trim()
          .toLowerCase();
        if (!PLAN_LIMITS[bestPlan]) bestPlan = 'pro';

        const planRank = (p) => (p === 'team' ? 3 : p === 'plus' ? 2 : p === 'pro' ? 1 : 0);
        for (const sub of activeSubs.slice(1)) {
          let candidatePlan = String(
            sub?.metadata?.plan || resolvePlanFromPolarProductId(env, sub?.product_id) || 'pro'
          )
            .trim()
            .toLowerCase();
          if (!PLAN_LIMITS[candidatePlan]) candidatePlan = 'pro';
          if (planRank(candidatePlan) > planRank(bestPlan)) {
            bestSub = sub;
            bestPlan = candidatePlan;
          }
        }

        const limits = PLAN_LIMITS[bestPlan];
        const effectiveStatus = bestSub?.cancel_at_period_end
          ? 'canceled'
          : String(bestSub?.status || 'active').trim().toLowerCase();
        const customerId = String(state?.id || '').trim();
        const subscriptionId = String(bestSub?.id || '').trim();

        await ensureAccount(env, uid, email);
        await env.DB.prepare(
          `UPDATE accounts
           SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = ?4, polar_subscription_id = ?5, subscription_status = ?6, updated_at = ?7
           WHERE owner_id = ?8`
        )
          .bind(bestPlan, limits.maxDevices, limits.maxBundles, customerId, subscriptionId, effectiveStatus, ts, uid)
          .run();

        return {
          synced: true,
          source: 'customer_state',
          plan: bestPlan,
          subscriptionStatus: effectiveStatus,
          polarCustomerId: customerId,
          polarSubscriptionId: subscriptionId,
        };
      }

      if (!cleanCheckoutId) {
        const existing = await env.DB.prepare('SELECT polar_customer_id FROM accounts WHERE owner_id = ?1')
          .bind(uid)
          .first();
        if (existing?.polar_customer_id) {
          await env.DB.prepare(
            `UPDATE accounts
             SET plan = 'free', max_devices = ?1, max_bundles = ?2, subscription_status = 'revoked', polar_subscription_id = NULL, updated_at = ?3
             WHERE owner_id = ?4`
          )
            .bind(PLAN_LIMITS.free.maxDevices, PLAN_LIMITS.free.maxBundles, ts, uid)
            .run();
          return {
            synced: true,
            source: 'customer_state_empty',
            plan: 'free',
            subscriptionStatus: 'revoked',
          };
        }
      }
    }
  } catch (err) {
    console.warn('Polar customer state sync warning:', err?.message || err);
  }

  if (cleanCheckoutId && CHECKOUT_ID_RE.test(cleanCheckoutId)) {
    try {
      const checkoutRes = await fetch(
        `${polarBase}/v1/checkouts/${encodeURIComponent(cleanCheckoutId)}`,
        { headers }
      );
      if (checkoutRes.ok) {
        const checkout = await checkoutRes.json().catch(() => ({}));
        const checkoutStatus = String(checkout?.status || '').trim().toLowerCase();
        const ownerMatches =
          String(checkout?.external_customer_id || '').trim() === uid ||
          String(checkout?.metadata?.uid || '').trim() === uid;
        if (checkoutStatus === 'succeeded' && ownerMatches) {
          const plan = String(
            checkout?.metadata?.plan || resolvePlanFromPolarProductId(env, checkout?.product_id) || ''
          )
            .trim()
            .toLowerCase();
          if (PLAN_LIMITS[plan]) {
            const limits = PLAN_LIMITS[plan];
            const customerId = String(checkout?.customer_id || '').trim();
            const subscriptionId = String(checkout?.subscription_id || '').trim();
            await ensureAccount(env, uid, email);
            await env.DB.prepare(
              `UPDATE accounts
               SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = ?4, polar_subscription_id = ?5, subscription_status = 'active', updated_at = ?6
               WHERE owner_id = ?7`
            )
              .bind(plan, limits.maxDevices, limits.maxBundles, customerId, subscriptionId, ts, uid)
              .run();
            return {
              synced: true,
              source: 'checkout',
              plan,
              subscriptionStatus: 'active',
              polarCustomerId: customerId,
              polarSubscriptionId: subscriptionId,
            };
          }
        }
      }
    } catch (err) {
      console.warn('Polar checkout sync fallback warning:', err?.message || err);
    }
  }

  return { synced: false };
}

async function verifyPolarWebhookSignature(rawBytes, headers, secret) {
  const webhookId = String(headers.get('webhook-id') || '').trim();
  const webhookTimestamp = String(headers.get('webhook-timestamp') || '').trim();
  const webhookSignature = String(headers.get('webhook-signature') || '').trim();
  if (!webhookId || !webhookTimestamp || !webhookSignature || !secret) return false;

  const ts = Number(webhookTimestamp);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }

  const v1Parts = webhookSignature
    .split(/\s+/)
    .map((p) => p.trim())
    .filter((p) => p.startsWith('v1,'))
    .map((p) => p.slice(3));
  if (v1Parts.length === 0) return false;

  const signedContent = enc.encode(`${webhookId}.${webhookTimestamp}.${dec.decode(rawBytes)}`);
  const trimmedSecret = String(secret).trim();
  const candidateKeys = [];

  // Standard Webhooks base64 key derivation (`whsec_...`)
  if (trimmedSecret.startsWith('whsec_')) {
    try {
      candidateKeys.push(decodeBase64ToBytes(trimmedSecret.slice(6)));
    } catch {
      // Fall through to raw UTF-8 key bytes
    }
  }
  // Polar endpoint secret fallback (`polar_whs_...` or literal UTF-8 secret)
  candidateKeys.push(enc.encode(trimmedSecret));

  for (const keyBytes of candidateKeys) {
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const mac = await crypto.subtle.sign('HMAC', cryptoKey, signedContent);
    const expectedB64 = bytesToBase64(new Uint8Array(mac));
    if (v1Parts.some((sig) => timingSafeEqualStr(sig, expectedB64))) {
      return true;
    }
  }
  return false;
}

function decodeBase64ToBytes(b64) {
  const binary = atob(String(b64 || '').trim());
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i++) {
    binary += String.fromCharCode(view[i]);
  }
  return btoa(binary);
}

function extractBareEmail(addr) {
  const s = String(addr || '').trim();
  const angleMatch = s.match(/<([^<>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : s).trim().toLowerCase();
  return EMAIL_RE.test(candidate) ? candidate : '';
}

function parseForwardTargets(raw, { allowVigillDomain = false } = {}) {
  const cleaned = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!cleaned) return [];
  const seen = new Set();
  const out = [];
  for (const part of cleaned.split(/[,;]/)) {
    const email = extractBareEmail(part);
    if (!email) continue;
    if (!allowVigillDomain && email.endsWith('@vigill.dev')) continue;
    if (!seen.has(email)) {
      seen.add(email);
      out.push(email);
    }
  }
  return out;
}

async function sendResendEmail(
  env,
  { to, subject, text, html, replyTo, idempotencyKey, category = '', uid = '' }
) {
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  const rawList = Array.isArray(to) ? to : [to];
  const recipients = rawList
    .map((addr) => extractBareEmail(addr))
    .filter(Boolean);
  const from = String(env.RESEND_FROM || 'Vigill <hello@vigill.dev>').trim();
  const resolvedCategory = inferEmailCategory({ category, idempotencyKey, subject });
  const recipientJoined = recipients.join(', ');

  if (!apiKey) {
    if (recipientJoined) {
      await recordEmailLog(env, {
        direction: 'outbound',
        category: resolvedCategory,
        recipient: recipientJoined,
        sender: from,
        subject,
        uid,
        status: 'skipped',
        httpStatus: 0,
        errorDetail: 'missing_api_key',
      });
    }
    return { ok: false, skipped: true, error: 'missing_api_key' };
  }
  if (recipients.length === 0) {
    return { ok: false, skipped: true, error: 'no_valid_recipients' };
  }
  const payload = {
    from,
    to: recipients,
    subject: String(subject || '').slice(0, 200),
    text: String(text || ''),
  };
  if (html) payload.html = String(html);
  const cleanReplyTo = extractBareEmail(replyTo);
  if (cleanReplyTo) payload.reply_to = cleanReplyTo;

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = (await res.text()).slice(0, 400);
      console.error('Resend send failed:', res.status, errText);
      await recordEmailLog(env, {
        direction: 'outbound',
        category: resolvedCategory,
        recipient: recipientJoined,
        sender: from,
        subject,
        uid,
        status: 'failed',
        httpStatus: res.status,
        errorDetail: errText,
      });
      return { ok: false, status: res.status, error: errText };
    }
    let id = '';
    try {
      id = String((await res.json())?.id || '');
    } catch {}
    await recordEmailLog(env, {
      resendId: id,
      direction: 'outbound',
      category: resolvedCategory,
      recipient: recipientJoined,
      sender: from,
      subject,
      uid,
      status: 'sent',
      httpStatus: res.status,
    });
    return { ok: true, status: res.status, id };
  } catch (err) {
    console.error('Resend send error:', err?.message || err);
    await recordEmailLog(env, {
      direction: 'outbound',
      category: resolvedCategory,
      recipient: recipientJoined,
      sender: from,
      subject,
      uid,
      status: 'failed',
      httpStatus: 0,
      errorDetail: String(err?.message || 'network_error'),
    });
    return { ok: false, error: 'network_error' };
  }
}

async function verifyResendWebhookSignature(rawBody, headers, secret) {
  if (!secret || !headers) return false;
  const svixId = String(headers.get('svix-id') || '').trim();
  const svixTimestamp = String(headers.get('svix-timestamp') || '').trim();
  const svixSignature = String(headers.get('svix-signature') || '').trim();
  if (!svixId || !svixTimestamp || !svixSignature) return false;

  const ts = Number(svixTimestamp);
  if (!Number.isInteger(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }

  let keyBytes;
  try {
    const rawSecret = String(secret).trim();
    const b64Key = rawSecret.startsWith('whsec_') ? rawSecret.slice(6) : rawSecret;
    keyBytes = decodeBase64ToBytes(b64Key);
    if (keyBytes.length === 0) return false;
  } catch {
    return false;
  }

  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(signedPayload));
  const expected = bytesToBase64(new Uint8Array(sigBuf));

  const v1Sigs = svixSignature
    .split(/\s+/)
    .filter((part) => part.startsWith('v1,'))
    .map((part) => part.slice(3));
  if (v1Sigs.length === 0) return false;
  return v1Sigs.some((sig) => timingSafeEqualStr(sig, expected));
}

async function registerOrReactivateDevice(
  env,
  user,
  {
    deviceName,
    platform,
    keyFingerprint,
    machineIdHash = '',
    ed25519PubkeyHex = '',
    pqcAlgorithm = PQC_ALGORITHM_V3,
    pqcPubkeyHex = '',
    x25519PubkeyHex = '',
    origin,
    ctx,
    sourcePath = '/cli-auth',
  }
) {
  const uid = String(user.uid);
  const email = String(user.email || '');
  const displayName = String(user.display_name || user.displayName || email.split('@')[0] || 'Developer');
  const cleanName = String(deviceName || 'Developer Machine').trim().slice(0, 80) || 'Developer Machine';
  const cleanPlatform = String(platform || 'unknown').trim().slice(0, 40) || 'unknown';
  const cleanMachine = MACHINE_ID_RE.test(String(machineIdHash || '').trim().toLowerCase())
    ? String(machineIdHash).trim().toLowerCase()
    : '';
  const cleanEd = HEX_64_RE.test(String(ed25519PubkeyHex || '').trim().toLowerCase())
    ? String(ed25519PubkeyHex).trim().toLowerCase()
    : '';
  const cleanAlg = String(pqcAlgorithm || PQC_ALGORITHM_V3).trim().slice(0, 64) || PQC_ALGORITHM_V3;

  const account = await ensureAccount(env, uid, email);
  const devRes = await env.DB.prepare('SELECT * FROM devices WHERE owner_id = ?1')
    .bind(uid)
    .all();
  const devices = devRes.results || [];
  // Prefer deterministic machine_id_hash match so reinstalls never leave ghost duplicates.
  const existing =
    (cleanMachine && devices.find((d) => d.machine_id_hash && d.machine_id_hash === cleanMachine)) ||
    devices.find((d) => d.key_fingerprint === keyFingerprint);
  const activeCount = devices.filter((d) => d.status === 'active').length;

  let deviceId;
  let wrappedAdkJson = '';
  let notifyPaired = false;
  const ts = nowIso();
  if (existing) {
    if (existing.status !== 'active' && account.maxDevices > 0 && activeCount >= account.maxDevices) {
      return {
        error: jsonResp(
          {
            error: 'device_quota_exceeded',
            plan: account.plan,
            maxDevices: account.maxDevices,
            message: `Active device limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke or uninstall an unused device first.`,
          },
          402
        ),
      };
    }
    deviceId = existing.id;
    notifyPaired = existing.status !== 'active';
    const pqcChanged = Boolean(pqcPubkeyHex && existing.pqc_pubkey_hex && pqcPubkeyHex !== existing.pqc_pubkey_hex);
    wrappedAdkJson = pqcChanged ? '' : existing.wrapped_adk_json || '';
    await revokeDeviceTokens(env, uid, deviceId);
    await env.DB.prepare(
      `UPDATE devices
       SET name = ?1,
           status = 'active',
           platform = ?2,
           key_fingerprint = ?3,
           machine_id_hash = CASE WHEN ?4 != '' THEN ?4 ELSE machine_id_hash END,
           ed25519_pubkey_hex = CASE WHEN ?5 != '' THEN ?5 ELSE ed25519_pubkey_hex END,
           pqc_algorithm = ?6,
           pqc_pubkey_hex = CASE WHEN ?7 != '' THEN ?7 ELSE pqc_pubkey_hex END,
           x25519_pubkey_hex = CASE WHEN ?8 != '' THEN ?8 ELSE x25519_pubkey_hex END,
           wrapped_adk_json = ?9,
           last_sync_at = ?10
       WHERE id = ?11`
    )
      .bind(
        cleanName,
        cleanPlatform,
        keyFingerprint,
        cleanMachine,
        cleanEd,
        cleanAlg,
        pqcPubkeyHex,
        x25519PubkeyHex,
        wrappedAdkJson,
        ts,
        deviceId
      )
      .run();
  } else {
    if (account.maxDevices > 0 && activeCount >= account.maxDevices) {
      return {
        error: jsonResp(
          {
            error: 'device_quota_exceeded',
            plan: account.plan,
            maxDevices: account.maxDevices,
            message: `Active device limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke or uninstall an unused device first.`,
          },
          402
        ),
      };
    }
    deviceId = `dev_${randomHex(10)}`;
    notifyPaired = true;
    await env.DB.prepare(
      `INSERT INTO devices
       (id, owner_id, name, platform, key_fingerprint, machine_id_hash, ed25519_pubkey_hex, pqc_algorithm, pqc_pubkey_hex, x25519_pubkey_hex, wrapped_adk_json, status, created_at, last_sync_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '', 'active', ?11, ?11)`
    )
      .bind(
        deviceId,
        uid,
        cleanName,
        cleanPlatform,
        keyFingerprint,
        cleanMachine,
        cleanEd,
        cleanAlg,
        pqcPubkeyHex,
        x25519PubkeyHex,
        ts
      )
      .run();
  }

  const tokens = await issueSessionTokens(
    env,
    { uid, email, display_name: displayName },
    deviceId
  );

  if (notifyPaired && email) {
    const pairedMail = buildDevicePairedEmail({
      name: displayName,
      deviceName: cleanName,
      platform: cleanPlatform,
      keyFingerprint,
      pairedAt: ts,
      origin,
    });
    const pairedPromise = sendResendEmail(env, {
      to: email,
      ...pairedMail,
      idempotencyKey: `device-paired/${deviceId}/${ts}`,
    });
    const pairedTrack = recordAnalyticsEvent(env, {
      eventName: 'device_paired',
      uid,
      path: sourcePath,
      meta: { platform: cleanPlatform },
    });
    const pairedAct = recordAdminActivity(env, {
      category: 'device',
      action: 'cli_paired',
      status: 'ok',
      uid,
      email,
      provider: cleanPlatform,
      path: sourcePath,
      detail: `${cleanName} (${cleanPlatform})`,
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(pairedPromise);
      ctx.waitUntil(pairedTrack);
      ctx.waitUntil(pairedAct);
    }
  }

  return { deviceId, deviceName: cleanName, tokens, ts };
}

async function handleApi(request, env, url, ctx) {
  const method = request.method.toUpperCase();
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  if (!env.JWT_SECRET) {
    return jsonResp({ error: 'server_misconfigured', message: 'Missing JWT_SECRET.' }, 500);
  }

  // Cross-origin CSRF protection for state-changing API requests (excludes webhooks)
  const csrfErr = checkOriginCsrf(request, pathname);
  if (csrfErr) return csrfErr;

  // --- Health ---
  if (method === 'GET' && pathname === '/api/health') {
    return jsonResp({ ok: true, service: 'vigill-cloud', version: '0.1.0' });
  }

  // --- Public Auth Configuration (optional Turnstile site key & OAuth providers) ---
  if (method === 'GET' && pathname === '/api/v1/auth/config') {
    return jsonResp({
      turnstileSiteKey: String(env.TURNSTILE_SITE_KEY || '').trim(),
      otpEnabled: true,
      webOnlyCliAuth: true,
      oauthProviders: {
        github: Boolean(getOAuthProviderConfig(env, 'github')),
        google: Boolean(getOAuthProviderConfig(env, 'google')),
      },
    });
  }

  // --- OAuth 2.0 / OIDC (GitHub & Google with PKCE + State/Nonce + Bind Cookie) ---
  const oauthStartMatch = method === 'GET' && pathname.match(/^\/api\/v1\/auth\/oauth\/(github|google)\/start$/);
  if (oauthStartMatch) {
    const provider = oauthStartMatch[1];
    if (!VALID_OAUTH_PROVIDERS.has(provider) || !getOAuthProviderConfig(env, provider)) {
      return jsonResp({ error: 'oauth_not_configured', message: 'OAuth provider is not configured.' }, 404);
    }
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `oauth_start:${ip}`, 20, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many sign-in attempts. Please wait a few minutes.');
    }
    const returnTo = sanitizeOAuthReturnTo(url.searchParams.get('return_to'));
    const created = await createOAuthAuthorizationUrl(env, request, {
      provider,
      mode: 'login',
      returnTo,
    });
    if (!created) {
      return jsonResp({ error: 'oauth_not_configured' }, 404);
    }
    return buildOAuthRedirectResp(created.authorizeUrl, [
      buildOAuthStateCookie(created.state, isHttpsRequest(request)),
    ]);
  }

  const oauthLinkStartMatch =
    method === 'POST' && pathname.match(/^\/api\/v1\/auth\/oauth\/(github|google)\/link-start$/);
  if (oauthLinkStartMatch) {
    const provider = oauthLinkStartMatch[1];
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `oauth_link:${auth.user.uid}`, 15, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl, 'Too many link attempts. Please wait a few minutes.');
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    if (!VALID_OAUTH_PROVIDERS.has(provider) || !getOAuthProviderConfig(env, provider)) {
      return jsonResp({ error: 'oauth_not_configured', message: 'OAuth provider is not configured.' }, 404);
    }
    const created = await createOAuthAuthorizationUrl(env, request, {
      provider,
      mode: 'link',
      linkUid: auth.user.uid,
      returnTo: '/app/settings',
    });
    if (!created) {
      return jsonResp({ error: 'oauth_not_configured' }, 404);
    }
    return jsonResp(
      { ok: true, url: created.authorizeUrl },
      200,
      { 'Set-Cookie': buildOAuthStateCookie(created.state, isHttpsRequest(request)) }
    );
  }

  const oauthCallbackMatch =
    method === 'GET' && pathname.match(/^\/api\/v1\/auth\/oauth\/(github|google)\/callback$/);
  if (oauthCallbackMatch) {
    const provider = oauthCallbackMatch[1];
    const https = isHttpsRequest(request);
    const clearState = buildClearOAuthStateCookie(https);
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `oauth_cb:${ip}`, 30, 10 * 60 * 1000);
    if (rl.limited) {
      return buildOAuthRedirectResp('/app?oauth_error=rate_limited', [clearState]);
    }
    if (!VALID_OAUTH_PROVIDERS.has(provider) || !getOAuthProviderConfig(env, provider)) {
      return buildOAuthRedirectResp('/app?oauth_error=oauth_provider_error', [clearState]);
    }

    const queryState = String(url.searchParams.get('state') || '').trim();
    const queryCode = String(url.searchParams.get('code') || '').trim();
    const queryError = String(url.searchParams.get('error') || '').trim();
    const cookieState = getCookieValue(request, OAUTH_STATE_COOKIE);

    if (queryError) {
      let errReturnTo = '/app';
      if (queryState && cookieState && timingSafeEqualStr(queryState, cookieState)) {
        const sHash = await sha256Hex(queryState);
        const sRow = await env.DB.prepare(
          'SELECT return_to FROM oauth_states WHERE state_hash = ?1 AND provider = ?2'
        )
          .bind(sHash, provider)
          .first();
        if (sRow?.return_to) errReturnTo = sanitizeOAuthReturnTo(sRow.return_to);
        await env.DB.prepare(
          'UPDATE oauth_states SET consumed_at_ms = ?1 WHERE state_hash = ?2 AND consumed_at_ms = 0'
        )
          .bind(Date.now(), sHash)
          .run();
      }
      return buildOAuthRedirectResp(appendQueryParam(errReturnTo, 'oauth_error', 'oauth_denied'), [
        clearState,
      ]);
    }

    if (!queryState || !cookieState || !timingSafeEqualStr(queryState, cookieState)) {
      return buildOAuthRedirectResp('/app?oauth_error=oauth_state_invalid', [clearState]);
    }

    const stateHash = await sha256Hex(queryState);
    const stateRow = await env.DB.prepare(
      'SELECT * FROM oauth_states WHERE state_hash = ?1 AND provider = ?2'
    )
      .bind(stateHash, provider)
      .first();
    if (!stateRow) {
      return buildOAuthRedirectResp('/app?oauth_error=oauth_state_invalid', [clearState]);
    }
    const returnTo = sanitizeOAuthReturnTo(stateRow.return_to || '/app');
    const consumeRes = await env.DB.prepare(
      'UPDATE oauth_states SET consumed_at_ms = ?1 WHERE state_hash = ?2 AND consumed_at_ms = 0 AND provider = ?3'
    )
      .bind(Date.now(), stateHash, provider)
      .run();
    if (
      Number(consumeRes?.meta?.changes ?? 0) !== 1 ||
      Date.now() > Number(stateRow.expires_at_ms || 0)
    ) {
      return buildOAuthRedirectResp(appendQueryParam(returnTo, 'oauth_error', 'oauth_state_invalid'), [
        clearState,
      ]);
    }
    if (!queryCode) {
      return buildOAuthRedirectResp(appendQueryParam(returnTo, 'oauth_error', 'oauth_provider_error'), [
        clearState,
      ]);
    }

    const idRes = await exchangeProviderIdentity(env, request, {
      provider,
      code: queryCode,
      pkceVerifier: stateRow.pkce_verifier,
      expectedNonce: stateRow.nonce || '',
    });
    if (!idRes.ok) {
      return buildOAuthRedirectResp(
        appendQueryParam(returnTo, 'oauth_error', idRes.error || 'oauth_provider_error'),
        [clearState]
      );
    }

    const ts = nowIso();
    const existingLink = await env.DB.prepare(
      'SELECT * FROM oauth_accounts WHERE provider = ?1 AND provider_account_id = ?2'
    )
      .bind(provider, idRes.providerAccountId)
      .first();

    // Case A: Account linking from /app/settings
    if (stateRow.mode === 'link' && stateRow.link_uid) {
      if (existingLink && existingLink.uid !== stateRow.link_uid) {
        return buildOAuthRedirectResp('/app/settings?oauth_error=oauth_already_linked', [clearState]);
      }
      await env.DB.prepare(
        'DELETE FROM oauth_accounts WHERE uid = ?1 AND provider = ?2 AND provider_account_id != ?3'
      )
        .bind(stateRow.link_uid, provider, idRes.providerAccountId)
        .run();
      await env.DB.prepare(
        `INSERT INTO oauth_accounts (provider, provider_account_id, uid, email, login, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT(provider, provider_account_id) DO UPDATE SET
           email = excluded.email,
           login = excluded.login,
           updated_at = excluded.updated_at`
      )
        .bind(provider, idRes.providerAccountId, stateRow.link_uid, idRes.email, idRes.login, ts)
        .run();
      return buildOAuthRedirectResp(`/app/settings?oauth_linked=${provider}`, [clearState]);
    }

    // Case B: Login / Signup
    let targetUid = '';
    if (existingLink) {
      const linkedUser = await env.DB.prepare('SELECT uid, email_verified FROM users WHERE uid = ?1')
        .bind(existingLink.uid)
        .first();
      if (linkedUser) {
        targetUid = linkedUser.uid;
        await env.DB.prepare(
          'UPDATE oauth_accounts SET email = ?1, login = ?2, updated_at = ?3 WHERE provider = ?4 AND provider_account_id = ?5'
        )
          .bind(idRes.email, idRes.login, ts, provider, idRes.providerAccountId)
          .run();
        if (!linkedUser.email_verified) {
          await env.DB.prepare('UPDATE users SET email_verified = 1, updated_at = ?1 WHERE uid = ?2')
            .bind(ts, targetUid)
            .run();
        }
      }
    }

    if (!targetUid) {
      const existingUser = await env.DB.prepare('SELECT * FROM users WHERE email = ?1')
        .bind(idRes.email)
        .first();
      if (existingUser) {
        // Anti-pre-hijacking: never auto-link onto an unverified email/password account.
        if (!existingUser.email_verified) {
          return buildOAuthRedirectResp(
            appendQueryParam(returnTo, 'oauth_error', 'oauth_unverified_account_exists'),
            [clearState]
          );
        }
        await env.DB.prepare(
          `INSERT INTO oauth_accounts (provider, provider_account_id, uid, email, login, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
           ON CONFLICT(provider, provider_account_id) DO UPDATE SET
             uid = excluded.uid,
             email = excluded.email,
             login = excluded.login,
             updated_at = excluded.updated_at`
        )
          .bind(provider, idRes.providerAccountId, existingUser.uid, idRes.email, idRes.login, ts)
          .run();
        targetUid = existingUser.uid;
        const providerLabel = provider === 'github' ? 'GitHub' : 'Google';
        const alertMail = buildSecurityAlertEmail({
          name: existingUser.display_name || existingUser.email.split('@')[0],
          title: `${providerLabel} sign-in linked to your account`,
          detail: `Your verified Vigill account was signed in and linked with ${providerLabel} (${idRes.login || idRes.email}). If this was not you, disconnect it in Settings and change your password right away.`,
          occurredAt: ts,
          origin: getOAuthOrigin(request, env),
        });
        const alertPromise = sendResendEmail(env, {
          to: existingUser.email,
          ...alertMail,
          category: 'security_alert',
          uid: existingUser.uid,
        });
        const linkAct = recordAdminActivity(env, {
          category: 'auth',
          action: 'oauth_linked',
          status: 'ok',
          uid: existingUser.uid,
          email: existingUser.email,
          provider,
          path: `/api/v1/auth/oauth/${provider}/callback`,
          ip: getClientIp(request),
          detail: `Linked ${providerLabel} (${idRes.login || idRes.email})`,
        });
        if (ctx?.waitUntil) {
          ctx.waitUntil(alertPromise);
          ctx.waitUntil(linkAct);
        }
      } else {
        const uid = `u_${randomHex(12)}`;
        await env.DB.prepare(
          `INSERT INTO users (uid, email, password_hash, password_salt, display_name, email_verified, terms_accepted_at, privacy_accepted_at, consent_version, created_at, updated_at)
           VALUES (?1, ?2, '', '', ?3, 1, ?4, ?4, ?5, ?4, ?4)`
        )
          .bind(uid, idRes.email, idRes.displayName, ts, CONSENT_VERSION_DEFAULT)
          .run();
        await ensureAccount(env, uid, idRes.email);
        await env.DB.prepare(
          `INSERT INTO oauth_accounts (provider, provider_account_id, uid, email, login, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`
        )
          .bind(provider, idRes.providerAccountId, uid, idRes.email, idRes.login, ts)
          .run();
        const appOrigin = getOAuthOrigin(request, env);
        const welcomeMail = buildWelcomeEmail({ name: idRes.displayName, origin: appOrigin });
        const welcomePromise = sendResendEmail(env, {
          to: idRes.email,
          ...welcomeMail,
          idempotencyKey: `welcome/${uid}`,
        });
        const trackPromise = recordAnalyticsEvent(env, {
          eventName: 'signup_completed',
          uid,
          path: '/app',
          meta: { provider, consentVersion: CONSENT_VERSION_DEFAULT },
        });
        const signupAct = recordAdminActivity(env, {
          category: 'signup',
          action: 'signup_oauth',
          status: 'ok',
          uid,
          email: idRes.email,
          provider,
          path: `/api/v1/auth/oauth/${provider}/callback`,
          ip: getClientIp(request),
          detail: `Signed up via ${provider === 'github' ? 'GitHub' : 'Google'}`,
        });
        if (ctx?.waitUntil) {
          ctx.waitUntil(welcomePromise);
          ctx.waitUntil(trackPromise);
          ctx.waitUntil(signupAct);
        } else {
          await trackPromise;
          await signupAct;
        }
        targetUid = uid;
      }
    }

    const exchangeCode = `vgo_${randomHex(24)}`;
    const bindToken = randomHex(24);
    const [codeHash, bindHash] = await Promise.all([
      sha256Hex(exchangeCode),
      sha256Hex(bindToken),
    ]);
    await env.DB.prepare(
      `INSERT INTO oauth_exchange_codes (code_hash, bind_hash, uid, expires_at_ms, consumed_at_ms, created_at)
       VALUES (?1, ?2, ?3, ?4, 0, ?5)`
    )
      .bind(codeHash, bindHash, targetUid, Date.now() + OAUTH_EXCHANGE_TTL_MS, ts)
      .run();

    return buildOAuthRedirectResp(appendQueryParam(returnTo, 'oauth_code', exchangeCode), [
      clearState,
      buildOAuthBindCookie(bindToken, https),
    ]);
  }

  if (method === 'POST' && pathname === '/api/v1/auth/oauth/exchange') {
    const https = isHttpsRequest(request);
    const clearBind = buildClearOAuthBindCookie(https);
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `oauth_exch:${ip}`, 20, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many sign-in attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const code = String(body?.code || '').trim();
    const bindCookie = getCookieValue(request, OAUTH_BIND_COOKIE);
    if (!code.startsWith('vgo_') || code.length > 128 || !bindCookie) {
      return jsonResp(
        { error: 'oauth_state_invalid', message: 'Sign-in session expired. Please try again.' },
        401,
        { 'Set-Cookie': clearBind }
      );
    }

    const [codeHash, bindHash] = await Promise.all([
      sha256Hex(code),
      sha256Hex(bindCookie),
    ]);
    const row = await env.DB.prepare('SELECT * FROM oauth_exchange_codes WHERE code_hash = ?1')
      .bind(codeHash)
      .first();
    if (
      !row ||
      Date.now() > Number(row.expires_at_ms || 0) ||
      !timingSafeEqualStr(bindHash, String(row.bind_hash || ''))
    ) {
      return jsonResp(
        { error: 'oauth_state_invalid', message: 'Sign-in session expired. Please try again.' },
        401,
        { 'Set-Cookie': clearBind }
      );
    }

    const consumeRes = await env.DB.prepare(
      'UPDATE oauth_exchange_codes SET consumed_at_ms = ?1 WHERE code_hash = ?2 AND consumed_at_ms = 0'
    )
      .bind(Date.now(), codeHash)
      .run();
    if (Number(consumeRes?.meta?.changes ?? 0) !== 1) {
      return jsonResp(
        { error: 'oauth_state_invalid', message: 'Sign-in code was already used. Please try again.' },
        401,
        { 'Set-Cookie': clearBind }
      );
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1').bind(row.uid).first();
    if (!user) {
      return jsonResp({ error: 'user_not_found' }, 401, { 'Set-Cookie': clearBind });
    }
    await ensureAccount(env, user.uid, user.email);
    const tokens = await issueSessionTokens(env, user);
    const linkedOAuth = await listOAuthProvidersForUser(env, user.uid).catch(() => []);
    const oauthNames = linkedOAuth.map((p) => p.provider).join(',') || 'oauth';
    const loginOauthAct = recordAdminActivity(env, {
      category: 'login',
      action: 'login_oauth',
      status: 'ok',
      uid: user.uid,
      email: user.email,
      provider: oauthNames,
      path: '/api/v1/auth/oauth/exchange',
      ip,
      detail: `Signed in via OAuth (${oauthNames})`,
    });
    if (ctx?.waitUntil) ctx.waitUntil(loginOauthAct);
    else await loginOauthAct;
    return jsonResp(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.display_name || user.email.split('@')[0],
        emailVerified: Boolean(user.email_verified),
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      200,
      [
        ['Set-Cookie', buildRefreshCookieHeader(tokens.refreshToken, https)],
        ['Set-Cookie', clearBind],
      ]
    );
  }

  const oauthUnlinkMatch =
    method === 'DELETE' && pathname.match(/^\/api\/v1\/auth\/oauth\/(github|google)$/);
  if (oauthUnlinkMatch) {
    const provider = oauthUnlinkMatch[1];
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `oauth_unlink:${auth.user.uid}`, 15, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;

    const userRow = await env.DB.prepare('SELECT password_hash FROM users WHERE uid = ?1')
      .bind(auth.user.uid)
      .first();
    if (!userRow) return jsonResp({ error: 'user_not_found' }, 404);
    const linked = await listOAuthProvidersForUser(env, auth.user.uid);
    const remaining = linked.filter((p) => p.provider !== provider);
    if (!userRow.password_hash && remaining.length === 0) {
      return jsonResp(
        {
          error: 'cannot_unlink_last_auth_method',
          message: 'Set a password or connect another sign-in provider before disconnecting this one.',
        },
        400
      );
    }
    await env.DB.prepare('DELETE FROM oauth_accounts WHERE uid = ?1 AND provider = ?2')
      .bind(auth.user.uid, provider)
      .run();
    return jsonResp({ ok: true, provider });
  }

  // --- Email Existence Check (progressive sign-in card) ---
  if (method === 'POST' && pathname === '/api/v1/auth/email-check') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `email_check:${ip}`, 20, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return jsonResp({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400);
    }
    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE email = ?1')
      .bind(email)
      .first();
    return jsonResp({
      exists: Boolean(row),
      hasPassword: Boolean(row?.password_hash),
    });
  }

  // --- Built-In Edge Authentication ---
  if (method === 'POST' && pathname === '/api/v1/auth/register') {
    const ip = getClientIp(request);
    const ipRl = await checkRateLimit(env, `auth_reg:${ip}`, 10, 10 * 60 * 1000);
    if (ipRl.limited) {
      return rateLimitResp(ipRl, 'Too many attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const displayName = String(body?.displayName || '').trim().slice(0, 80);
    const acceptedTerms = body?.acceptedTerms === true;
    const consentVersion = String(body?.consentVersion || CONSENT_VERSION_DEFAULT).trim().slice(0, 32) || CONSENT_VERSION_DEFAULT;

    const captcha = await verifyTurnstile(request, env, body?.turnstileToken);
    if (!captcha.ok) return captcha.response;

    if (!acceptedTerms) {
      return jsonResp(
        {
          error: 'consent_required',
          message: 'Please agree to the Terms of Service and Privacy Policy to create an account.',
        },
        400
      );
    }
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return jsonResp({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400);
    }
    const emailRl = await checkRateLimit(env, `auth_reg_email:${email}`, 5, 10 * 60 * 1000);
    if (emailRl.limited) {
      return rateLimitResp(emailRl, 'Too many signup attempts for this email. Please wait a few minutes.');
    }
    if (password.length < 8 || password.length > 128) {
      return jsonResp({ error: 'invalid_password', message: 'Password must be at least 8 characters.' }, 400);
    }

    const exists = await env.DB.prepare('SELECT uid FROM users WHERE email = ?1').bind(email).first();
    if (exists) {
      return jsonResp({ error: 'email_exists', message: 'An account with this email already exists. Sign in instead.' }, 409);
    }

    const uid = `u_${randomHex(12)}`;
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    const ts = nowIso();
    const name = displayName || email.split('@')[0];

    await env.DB.prepare(
      `INSERT INTO users (uid, email, password_hash, password_salt, display_name, email_verified, terms_accepted_at, privacy_accepted_at, consent_version, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6, ?7, ?6, ?6)`
    )
      .bind(uid, email, hash, salt, name, ts, consentVersion)
      .run();
    await ensureAccount(env, uid, email);
    const tokens = await issueSessionTokens(env, { uid, email, display_name: name, email_verified: 0 });
    const appOrigin = inferPublicOrigin(request);
    const welcomeMail = buildWelcomeEmail({ name, origin: appOrigin });
    const welcomePromise = sendResendEmail(env, {
      to: email,
      ...welcomeMail,
      idempotencyKey: `welcome/${uid}`,
    });
    const otpPromise = createAndSendOtp(env, ctx, request, {
      uid,
      email,
      displayName: name,
      purpose: 'verify_email',
      ip,
    });
    const trackPromise = recordAnalyticsEvent(env, {
      eventName: 'signup_completed',
      uid,
      path: '/app',
      meta: { consentVersion },
    });
    const regAct = recordAdminActivity(env, {
      category: 'signup',
      action: 'signup_email',
      status: 'ok',
      uid,
      email,
      provider: 'email',
      path: '/api/v1/auth/register',
      ip,
      detail: 'Created account with email (verification code sent)',
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(welcomePromise);
      ctx.waitUntil(otpPromise);
      ctx.waitUntil(trackPromise);
      ctx.waitUntil(regAct);
    } else {
      await otpPromise;
      await trackPromise;
      await regAct;
    }
    return jsonResp(
      {
        uid,
        email,
        displayName: name,
        emailVerified: false,
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      201,
      { 'Set-Cookie': buildRefreshCookieHeader(tokens.refreshToken, isHttpsRequest(request)) }
    );
  }

  if (method === 'POST' && pathname === '/api/v1/auth/login') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `auth:${ip}`, 20, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many sign-in attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');

    const captcha = await verifyTurnstile(request, env, body?.turnstileToken);
    if (!captcha.ok) return captcha.response;

    if (!EMAIL_RE.test(email) || !password || password.length > 128) {
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 400);
    }
    const lockKey = `login:${email}`;
    const lock = await isLockedOut(env, lockKey);
    if (lock.locked) {
      return jsonResp(
        { error: 'account_locked', message: 'Too many failed sign-in attempts. Please wait 15 minutes or reset your password.' },
        429,
        { 'Retry-After': String(lock.retryAfterSec) }
      );
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
    if (!user || !user.password_hash || !user.password_salt) {
      await hashPassword(password, DUMMY_PBKDF2_SALT);
      await recordAuthFailure(env, lockKey);
      const missAct = recordAdminActivity(env, {
        category: 'security',
        action: 'login_failed',
        status: 'failed',
        email,
        provider: 'email',
        path: '/api/v1/auth/login',
        ip,
        detail: !user ? 'Unknown email sign-in attempt' : 'OAuth-only account password attempt',
      });
      if (ctx?.waitUntil) ctx.waitUntil(missAct);
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }
    const candidateHash = await hashPassword(password, user.password_salt);
    if (!timingSafeEqualStr(candidateHash, user.password_hash)) {
      const fail = await recordAuthFailure(env, lockKey);
      const failAct = recordAdminActivity(env, {
        category: 'security',
        action: fail.locked ? 'account_locked' : 'login_failed',
        status: fail.locked ? 'blocked' : 'failed',
        uid: user.uid,
        email: user.email,
        provider: 'email',
        path: '/api/v1/auth/login',
        ip,
        detail: fail.locked ? 'Locked 15m after 5 failed attempts' : `Incorrect password (attempt ${fail.failures}/5)`,
      });
      if (ctx?.waitUntil) ctx.waitUntil(failAct);
      if (fail.locked) {
        const alertMail = buildSecurityAlertEmail({
          name: user.display_name || user.email.split('@')[0],
          title: 'Account temporarily locked after failed sign-ins',
          detail: 'There were 5 consecutive failed sign-in attempts. Your account is locked for 15 minutes. If this was not you, reset your password right away.',
          occurredAt: nowIso(),
          origin: inferPublicOrigin(request),
        });
        const alertPromise = sendResendEmail(env, {
          to: user.email,
          ...alertMail,
          category: 'security_alert',
          uid: user.uid,
        });
        if (ctx?.waitUntil) ctx.waitUntil(alertPromise);
      }
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }
    await clearAuthFailures(env, lockKey);
    await ensureAccount(env, user.uid, user.email);
    const tokens = await issueSessionTokens(env, user);
    const loginAct = recordAdminActivity(env, {
      category: 'login',
      action: 'login_email',
      status: 'ok',
      uid: user.uid,
      email: user.email,
      provider: 'email',
      path: '/api/v1/auth/login',
      ip,
      detail: 'Signed in with email & password',
    });
    if (ctx?.waitUntil) ctx.waitUntil(loginAct);
    else await loginAct;
    return jsonResp(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.display_name || user.email.split('@')[0],
        emailVerified: Boolean(user.email_verified),
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      200,
      { 'Set-Cookie': buildRefreshCookieHeader(tokens.refreshToken, isHttpsRequest(request)) }
    );
  }

  // --- Email OTP Send / Verify & Password Reset ---
  if (method === 'POST' && pathname === '/api/v1/auth/otp/send') {
    const ip = getClientIp(request);
    const ipRl = await checkRateLimit(env, `otp_send_ip:${ip}`, 10, 10 * 60 * 1000);
    if (ipRl.limited) {
      return rateLimitResp(ipRl, 'Too many code requests. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const purpose = String(body?.purpose || 'verify_email').trim().toLowerCase();
    if (!VALID_OTP_PURPOSES.has(purpose)) {
      return jsonResp({ error: 'invalid_purpose', message: 'Unsupported verification purpose.' }, 400);
    }

    let targetUid = '';
    let targetEmail = '';
    let targetName = '';

    if (purpose === 'step_up') {
      const auth = await requireAuth(request, env);
      if (auth.error) return auth.error;
      targetUid = auth.user.uid;
      targetEmail = auth.user.email.toLowerCase();
      targetName = auth.user.displayName;
    } else if (purpose === 'verify_email') {
      const auth = await requireAuth(request, env);
      if (auth.error) return auth.error;
      targetUid = auth.user.uid;
      targetEmail = auth.user.email.toLowerCase();
      targetName = auth.user.displayName;
    } else {
      const captcha = await verifyTurnstile(request, env, body?.turnstileToken);
      if (!captcha.ok) return captcha.response;
      targetEmail = String(body?.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(targetEmail) || targetEmail.length > 254) {
        return jsonResp({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400);
      }
    }

    const cdRl = await checkRateLimit(env, `otp_cd:${targetEmail}:${purpose}`, 1, 60 * 1000);
    if (cdRl.limited) {
      return rateLimitResp(cdRl, 'Please wait 60 seconds before requesting another code.');
    }
    const emailRl = await checkRateLimit(env, `otp_send_em:${targetEmail}:${purpose}`, 5, 10 * 60 * 1000);
    if (emailRl.limited) {
      return rateLimitResp(emailRl, 'Too many codes requested for this email. Please wait a few minutes.');
    }

    if (purpose === 'reset_password') {
      const user = await env.DB.prepare('SELECT uid, email, display_name FROM users WHERE email = ?1')
        .bind(targetEmail)
        .first();
      if (user) {
        await createAndSendOtp(env, ctx, request, {
          uid: user.uid,
          email: user.email,
          displayName: user.display_name,
          purpose: 'reset_password',
          ip,
        });
      }
      // Uniform response prevents email enumeration
      return jsonResp({ ok: true, sent: true, expiresInSec: Math.floor(OTP_TTL_MS / 1000) });
    }

    const userRow = await env.DB.prepare('SELECT uid, email, display_name, email_verified FROM users WHERE uid = ?1')
      .bind(targetUid)
      .first();
    if (!userRow) {
      return jsonResp({ error: 'user_not_found' }, 404);
    }
    if (purpose === 'verify_email' && userRow.email_verified) {
      return jsonResp({ ok: true, alreadyVerified: true });
    }
    const sent = await createAndSendOtp(env, ctx, request, {
      uid: userRow.uid,
      email: userRow.email,
      displayName: userRow.display_name || targetName,
      purpose,
      ip,
    });
    return jsonResp({ ok: true, sent: true, expiresInSec: sent.expiresInSec });
  }

  if (method === 'POST' && pathname === '/api/v1/auth/otp/verify') {
    const ip = getClientIp(request);
    const ipRl = await checkRateLimit(env, `otp_ver_ip:${ip}`, 20, 10 * 60 * 1000);
    if (ipRl.limited) {
      return rateLimitResp(ipRl, 'Too many verification attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const purpose = String(body?.purpose || 'verify_email').trim().toLowerCase();
    const code = String(body?.code || '').trim();
    if (purpose !== 'verify_email' && purpose !== 'step_up') {
      return jsonResp({ error: 'invalid_purpose', message: 'Use /api/v1/auth/password/reset for password reset codes.' }, 400);
    }

    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;

    const res = await consumeOtp(env, { email: auth.user.email, purpose, code });
    if (!res.ok) {
      const badOtpAct = recordAdminActivity(env, {
        category: 'security',
        action: 'otp_failed',
        status: 'failed',
        uid: auth.user.uid,
        email: auth.user.email,
        provider: 'otp',
        path: '/api/v1/auth/otp/verify',
        ip,
        detail: `${purpose} failed (${res.error})`,
      });
      if (ctx?.waitUntil) ctx.waitUntil(badOtpAct);
      return jsonResp(
        { error: res.error, message: res.message },
        res.status,
        res.retryAfterSec ? { 'Retry-After': String(res.retryAfterSec) } : null
      );
    }

    const okOtpAct = recordAdminActivity(env, {
      category: 'auth',
      action: 'otp_verified',
      status: 'ok',
      uid: auth.user.uid,
      email: auth.user.email,
      provider: 'otp',
      path: '/api/v1/auth/otp/verify',
      ip,
      detail: purpose === 'verify_email' ? 'Email address verified' : 'Step-up security code verified',
    });
    if (ctx?.waitUntil) ctx.waitUntil(okOtpAct);

    if (purpose === 'verify_email') {
      const ts = nowIso();
      await env.DB.prepare('UPDATE users SET email_verified = 1, updated_at = ?1 WHERE uid = ?2')
        .bind(ts, auth.user.uid)
        .run();
      const userRow = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1')
        .bind(auth.user.uid)
        .first();
      const tokens = await issueSessionTokens(env, userRow || { uid: auth.user.uid, email: auth.user.email, display_name: auth.user.displayName, email_verified: 1 });
      return jsonResp(
        {
          ok: true,
          emailVerified: true,
          idToken: tokens.idToken,
          refreshToken: tokens.refreshToken,
        },
        200,
        { 'Set-Cookie': buildRefreshCookieHeader(tokens.refreshToken, isHttpsRequest(request)) }
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const stepUpToken = await signJwt(
      {
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        jti: randomHex(12),
        sub: auth.user.uid,
        scope: 'step_up',
        iat: nowSec,
        exp: nowSec + 300,
      },
      env.JWT_SECRET
    );
    return jsonResp({ ok: true, stepUpToken, expiresInSec: 300 });
  }

  if (method === 'POST' && pathname === '/api/v1/auth/password/reset') {
    const ip = getClientIp(request);
    const ipRl = await checkRateLimit(env, `pw_reset:${ip}`, 10, 10 * 60 * 1000);
    if (ipRl.limited) {
      return rateLimitResp(ipRl, 'Too many reset attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const captcha = await verifyTurnstile(request, env, body?.turnstileToken);
    if (!captcha.ok) return captcha.response;

    const email = String(body?.email || '').trim().toLowerCase();
    const code = String(body?.code || '').trim();
    const newPassword = String(body?.newPassword || '');
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return jsonResp({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400);
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return jsonResp({ error: 'invalid_password', message: 'New password must be 8-128 characters.' }, 400);
    }

    const otpRes = await consumeOtp(env, { email, purpose: 'reset_password', code });
    if (!otpRes.ok) {
      return jsonResp(
        { error: otpRes.error, message: otpRes.message },
        otpRes.status,
        otpRes.retryAfterSec ? { 'Retry-After': String(otpRes.retryAfterSec) } : null
      );
    }

    const userRow = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
    if (!userRow) {
      return jsonResp({ error: 'invalid_otp', message: 'That code does not match. Please try again.' }, 400);
    }
    const nextSalt = randomHex(16);
    const nextHash = await hashPassword(newPassword, nextSalt);
    const changedAt = nowIso();
    await env.DB.prepare(
      'UPDATE users SET password_hash = ?1, password_salt = ?2, email_verified = 1, updated_at = ?3 WHERE uid = ?4'
    )
      .bind(nextHash, nextSalt, changedAt, userRow.uid)
      .run();
    await env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1').bind(userRow.uid).run();
    await clearAuthFailures(env, `login:${email}`);
    const pwMail = buildPasswordChangedEmail({
      name: userRow.display_name || userRow.email.split('@')[0],
      changedAt,
      origin: inferPublicOrigin(request),
    });
    const mailPromise = sendResendEmail(env, {
      to: userRow.email,
      ...pwMail,
      category: 'password_changed',
      uid: userRow.uid,
    });
    const resetAct = recordAdminActivity(env, {
      category: 'security',
      action: 'password_reset',
      status: 'ok',
      uid: userRow.uid,
      email: userRow.email,
      provider: 'otp',
      path: '/api/v1/auth/password/reset',
      ip,
      detail: 'Password reset via 6-digit OTP',
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(mailPromise);
      ctx.waitUntil(resetAct);
    }
    return jsonResp(
      { ok: true, message: 'Password updated. All previous sessions have been signed out.' },
      200,
      { 'Set-Cookie': buildClearRefreshCookieHeader(isHttpsRequest(request)) }
    );
  }

  if (method === 'POST' && pathname === '/api/v1/auth/refresh') {
    const ip = getClientIp(request);
    // Generous IP ceiling so one stale daemon token cannot starve fresh browser sessions on the same IP.
    const ipRl = await checkRateLimit(env, `refresh:${ip}`, 300, 10 * 60 * 1000);
    if (ipRl.limited) {
      return rateLimitResp(ipRl, 'Too many token refresh attempts. Please wait a few minutes.');
    }
    let refreshToken = '';
    const ct = request.headers.get('Content-Type') || '';
    if (ct.includes('application/x-www-form-urlencoded')) {
      const form = new URLSearchParams(await request.text());
      refreshToken = String(form.get('refresh_token') || form.get('refreshToken') || '').trim();
    } else {
      const body = await readJsonBody(request, 8192);
      refreshToken = String(body?.refreshToken || body?.refresh_token || '').trim();
    }
    if (!refreshToken) {
      refreshToken = getCookieValue(request, REFRESH_COOKIE_NAME);
    }
    if (!refreshToken) {
      return jsonResp({ error: 'missing_refresh_token' }, 400);
    }
    const https = isHttpsRequest(request);
    const hash = await sha256Hex(refreshToken);
    const tokRl = await checkRateLimit(env, `refresh_tok:${ip}:${hash.slice(0, 8)}`, 30, 10 * 60 * 1000);
    if (tokRl.limited) {
      return rateLimitResp(tokRl, 'Too many token refresh attempts. Please wait a few minutes.');
    }
    const row = await env.DB.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?1')
      .bind(hash)
      .first();
    if (!row) {
      return jsonResp(
        { error: 'invalid_refresh_token' },
        401,
        { 'Set-Cookie': buildClearRefreshCookieHeader(https) }
      );
    }
    // Reuse detection: if an already-rotated token is replayed, revoke the entire token family!
    if (Number(row.revoked_at_ms || 0) > 0) {
      if (row.family_id) {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE family_id = ?1').bind(row.family_id).run();
      } else {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1').bind(row.uid).run();
      }
      const affectedUser = await env.DB.prepare('SELECT email, display_name FROM users WHERE uid = ?1')
        .bind(row.uid)
        .first();
      if (affectedUser) {
        const alertMail = buildSecurityAlertEmail({
          name: affectedUser.display_name || affectedUser.email.split('@')[0],
          title: 'Session revoked after suspicious token reuse',
          detail: 'A previously used refresh token was presented again. For your safety, we revoked that session family. Please sign in again and consider changing your password.',
          occurredAt: nowIso(),
          origin: inferPublicOrigin(request),
        });
        const alertPromise = sendResendEmail(env, { to: affectedUser.email, ...alertMail });
        if (ctx?.waitUntil) ctx.waitUntil(alertPromise);
      }
      return jsonResp(
        {
          error: 'refresh_token_reused',
          message: 'Session revoked due to suspicious token reuse. Please sign in again.',
        },
        401,
        { 'Set-Cookie': buildClearRefreshCookieHeader(https) }
      );
    }
    if (Date.now() > row.expires_at_ms) {
      await env.DB.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?1').bind(hash).run();
      return jsonResp(
        { error: 'invalid_refresh_token' },
        401,
        { 'Set-Cookie': buildClearRefreshCookieHeader(https) }
      );
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1').bind(row.uid).first();
    if (!user) {
      return jsonResp(
        { error: 'user_not_found' },
        401,
        { 'Set-Cookie': buildClearRefreshCookieHeader(https) }
      );
    }
    // Atomically mark old token revoked (keeps row briefly for reuse detection!)
    const rotRes = await env.DB.prepare(
      'UPDATE refresh_tokens SET revoked_at_ms = ?1 WHERE token_hash = ?2 AND revoked_at_ms = 0'
    )
      .bind(Date.now(), hash)
      .run();
    if (Number(rotRes?.meta?.changes ?? 0) !== 1) {
      if (row.family_id) {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE family_id = ?1').bind(row.family_id).run();
      } else {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1').bind(row.uid).run();
      }
      return jsonResp(
        { error: 'refresh_token_reused', message: 'Session revoked due to concurrent token reuse.' },
        401,
        { 'Set-Cookie': buildClearRefreshCookieHeader(https) }
      );
    }
    const tokens = await issueSessionTokens(env, user, row.device_id || '', row.family_id || '');
    return jsonResp(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.display_name || user.email.split('@')[0],
        emailVerified: Boolean(user.email_verified),
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
        id_token: tokens.idToken,
        refresh_token: tokens.refreshToken,
      },
      200,
      { 'Set-Cookie': buildRefreshCookieHeader(tokens.refreshToken, https) }
    );
  }

  if (method === 'POST' && pathname === '/api/v1/auth/logout') {
    const body = await readJsonBody(request, 8192);
    const refreshToken = String(body?.refreshToken || getCookieValue(request, REFRESH_COOKIE_NAME) || '').trim();
    if (refreshToken) {
      const hash = await sha256Hex(refreshToken);
      await env.DB.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?1').bind(hash).run();
    }
    return jsonResp(
      { ok: true },
      200,
      { 'Set-Cookie': buildClearRefreshCookieHeader(isHttpsRequest(request)) }
    );
  }

  if (method === 'GET' && pathname === '/api/v1/auth/me') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `me:${auth.user.uid}`, 120, 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const [userRow, oauthProviders] = await Promise.all([
      env.DB.prepare('SELECT email_verified, display_name, password_hash FROM users WHERE uid = ?1')
        .bind(auth.user.uid)
        .first(),
      listOAuthProvidersForUser(env, auth.user.uid),
    ]);
    return jsonResp({
      uid: auth.user.uid,
      email: auth.user.email,
      displayName: userRow?.display_name || auth.user.displayName,
      emailVerified: Boolean(userRow?.email_verified ?? auth.user.emailVerified),
      hasPassword: Boolean(userRow?.password_hash),
      oauthProviders,
    });
  }

  if (method === 'PATCH' && pathname === '/api/v1/auth/profile') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `profile:${auth.user.uid}`, 15, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const displayName = String(body?.displayName || '').trim();
    if (!displayName || displayName.length > 80) {
      return jsonResp({ error: 'invalid_display_name', message: 'Display name must be 1-80 characters.' }, 400);
    }
    const ts = nowIso();
    await env.DB.prepare('UPDATE users SET display_name = ?1, updated_at = ?2 WHERE uid = ?3')
      .bind(displayName, ts, auth.user.uid)
      .run();
    return jsonResp({
      ok: true,
      uid: auth.user.uid,
      email: auth.user.email,
      displayName,
    });
  }

  if (method === 'POST' && pathname === '/api/v1/auth/password') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `pw:${auth.user.uid}:${ip}`, 10, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many password change attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const currentPassword = String(body?.currentPassword || '');
    const newPassword = String(body?.newPassword || '');
    if (newPassword.length < 8 || newPassword.length > 128) {
      return jsonResp({ error: 'invalid_new_password', message: 'New password must be 8-128 characters.' }, 400);
    }
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1')
      .bind(auth.user.uid)
      .first();
    if (!userRow) {
      return jsonResp({ error: 'user_not_found' }, 404);
    }
    if (userRow.password_hash) {
      if (!currentPassword || currentPassword.length > 128) {
        return jsonResp({ error: 'missing_current_password', message: 'Enter your current password.' }, 400);
      }
      const candidateHash = await hashPassword(currentPassword, userRow.password_salt);
      if (!timingSafeEqualStr(candidateHash, userRow.password_hash)) {
        return jsonResp({ error: 'wrong_password', message: 'Current password is incorrect.' }, 401);
      }
    }
    const nextSalt = randomHex(16);
    const nextHash = await hashPassword(newPassword, nextSalt);
    const pwChangedAt = nowIso();
    await env.DB.prepare('UPDATE users SET password_hash = ?1, password_salt = ?2, updated_at = ?3 WHERE uid = ?4')
      .bind(nextHash, nextSalt, pwChangedAt, auth.user.uid)
      .run();
    await env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1').bind(auth.user.uid).run();
    const tokens = await issueSessionTokens(env, userRow);
    const pwMail = buildPasswordChangedEmail({
      name: userRow.display_name || userRow.email.split('@')[0],
      changedAt: pwChangedAt,
      origin: inferPublicOrigin(request),
    });
    const pwPromise = sendResendEmail(env, {
      to: userRow.email,
      ...pwMail,
      idempotencyKey: `password-changed/${auth.user.uid}/${pwChangedAt}`,
    });
    if (ctx?.waitUntil) ctx.waitUntil(pwPromise);
    return jsonResp(
      { ok: true, idToken: tokens.idToken, refreshToken: tokens.refreshToken },
      200,
      { 'Set-Cookie': buildRefreshCookieHeader(tokens.refreshToken, isHttpsRequest(request)) }
    );
  }

  // --- Workspace Snapshot (replaces Firestore client snapshots) ---
  if (method === 'GET' && pathname === '/api/v1/workspace') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `ws:${auth.user.uid}`, 120, 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const [devRes, deltaRes, authUserRow, oauthProviders] = await Promise.all([
      env.DB.prepare('SELECT * FROM devices WHERE owner_id = ?1 ORDER BY last_sync_at DESC')
        .bind(auth.user.uid)
        .all(),
      env.DB.prepare(
        `SELECT owner_id, file_id, device_id, version, algorithm, nonce_hex,
                LENGTH(ciphertext_hex) AS ciphertext_hex_len,
                SUBSTR(ciphertext_hex, 1, 281) AS ciphertext_preview,
                content_hash, updated_at, deleted, signer_pubkey_hex, seq, created_at
         FROM brain_files WHERE owner_id = ?1 ORDER BY seq DESC LIMIT 200`
      )
        .bind(auth.user.uid)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare('SELECT password_hash, email_verified FROM users WHERE uid = ?1')
        .bind(auth.user.uid)
        .first()
        .catch(() => null),
      listOAuthProvidersForUser(env, auth.user.uid),
    ]);

    let telemetryRows = [];
    try {
      const telRes = await env.DB.prepare('SELECT * FROM device_telemetry WHERE owner_id = ?1')
        .bind(auth.user.uid)
        .all();
      telemetryRows = (telRes.results || []).map(formatTelemetryRow);
    } catch {
      telemetryRows = [];
    }

    let recentDreamRuns = [];
    try {
      const dreamRes = await env.DB.prepare(
        `SELECT id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, created_at
         FROM dream_runs WHERE owner_id = ?1 ORDER BY created_at DESC LIMIT 5`
      )
        .bind(auth.user.uid)
        .all();
      recentDreamRuns = (dreamRes.results || []).map((r) => ({
        id: r.id,
        mode: r.mode,
        model: r.model,
        candidatesSeen: r.candidates_seen,
        synthesizedCreated: r.synthesized_created,
        contradictionsResolved: r.contradictions_resolved,
        staleArchived: r.stale_archived,
        tokensUsed: r.tokens_used,
        durationMs: r.duration_ms,
        dryRun: Boolean(r.dry_run),
        createdAt: r.created_at,
      }));
    } catch {
      recentDreamRuns = [];
    }

    let dreamSummary = { totalRuns: 0, merged: 0, contradictionsResolved: 0, staleArchived: 0 };
    try {
      const sumRow = await env.DB.prepare(
        `SELECT COUNT(*) AS total_runs,
                COALESCE(SUM(synthesized_created), 0) AS merged,
                COALESCE(SUM(contradictions_resolved), 0) AS contradictions_resolved,
                COALESCE(SUM(stale_archived), 0) AS stale_archived
         FROM dream_runs WHERE owner_id = ?1 AND dry_run = 0`
      )
        .bind(auth.user.uid)
        .first();
      if (sumRow) {
        dreamSummary = {
          totalRuns: Number(sumRow.total_runs || 0),
          merged: Number(sumRow.merged || 0),
          contradictionsResolved: Number(sumRow.contradictions_resolved || 0),
          staleArchived: Number(sumRow.stale_archived || 0),
        };
      }
    } catch {
      // fallback to zeros
    }

    const telemetryByDevice = new Map();
    for (const t of telemetryRows) telemetryByDevice.set(t.deviceId, t);

    const formattedDevices = (devRes.results || []).map((d) =>
      formatDeviceRow(d, telemetryByDevice.get(d.id) || null)
    );

    const activeTelemetry = formattedDevices
      .filter((d) => d.status === 'active' && d.telemetry)
      .map((d) => d.telemetry)
      .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));

    const harnessUnion = new Set();
    let daemonOnlineCount = 0;
    let activeCapsules = 0;
    let coldCapsules = 0;
    let deadEndsCount = 0;
    let astGreen = 0;
    let astDrifted = 0;
    let astOrphaned = 0;
    let secretsScrubbed = 0;
    let autoInvariants = 0;
    let recallsTotal = 0;
    const onlineCutoff = Date.now() - 15 * 60 * 1000;
    for (const t of activeTelemetry) {
      for (const h of t.harnesses || []) harnessUnion.add(h);
      const updatedMs = t.updatedAt ? Date.parse(t.updatedAt) : 0;
      if (t.daemonRunning && updatedMs >= onlineCutoff) daemonOnlineCount += 1;
      activeCapsules = Math.max(activeCapsules, Number(t.activeCapsules || 0));
      coldCapsules = Math.max(coldCapsules, Number(t.coldCapsules || 0));
      deadEndsCount = Math.max(deadEndsCount, Number(t.deadEndsCount || 0));
      astGreen = Math.max(astGreen, Number(t.astGreen || 0));
      astDrifted = Math.max(astDrifted, Number(t.astDrifted || 0));
      astOrphaned = Math.max(astOrphaned, Number(t.astOrphaned || 0));
      autoInvariants = Math.max(autoInvariants, Number(t.autoInvariants || 0));
      secretsScrubbed += Number(t.secretsScrubbed || 0);
      recallsTotal += Number(t.recallsTotal || 0);
    }

    const latestTel = activeTelemetry[0] || null;
    const telemetrySummary = {
      hasTelemetry: activeTelemetry.length > 0,
      harnesses: Array.from(harnessUnion).sort(),
      daemonOnlineCount,
      activeCapsules,
      coldCapsules,
      deadEndsCount,
      astGreen,
      astDrifted,
      astOrphaned,
      secretsScrubbed,
      autoInvariants,
      recallsTotal,
      updatedAt: latestTel ? latestTel.updatedAt : null,
    };

    return jsonResp({
      account: {
        ownerId: account.ownerId,
        email: account.email,
        plan: account.plan,
        maxDevices: account.maxDevices,
        maxBundles: account.maxBundles,
        bundleCount: account.bundleCount,
        adkConfigured: account.adkConfigured,
        polarCustomerId: account.polarCustomerId,
        polarSubscriptionId: account.polarSubscriptionId,
        subscriptionStatus: account.subscriptionStatus,
        isAdmin: isAnalyticsAdmin(auth.user, env),
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      },
      devices: formattedDevices,
      deltas: (deltaRes.results || []).map((r) =>
        formatBrainFileSummary(
          r,
          new Map((devRes.results || []).map((d) => [d.id, d.key_fingerprint || '']))
        )
      ),
      telemetrySummary,
      recentDreamRuns,
      dreamSummary,
      authSecurity: {
        hasPassword: Boolean(authUserRow?.password_hash),
        emailVerified: Boolean(authUserRow?.email_verified ?? auth.user.emailVerified),
        oauthProviders,
      },
    });
  }

  // --- Account ---
  if (method === 'GET' && pathname === '/api/v1/account') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `acct:${auth.user.uid}`, 120, 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const activeRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM devices WHERE owner_id = ?1 AND status = 'active'"
    )
      .bind(auth.user.uid)
      .first();
    return jsonResp({
      uid: auth.user.uid,
      email: auth.user.email || account.email,
      plan: account.plan,
      maxDevices: account.maxDevices,
      activeDevices: activeRow?.cnt || 0,
      maxBundles: account.maxBundles,
      bundleCount: account.bundleCount,
      adkConfigured: account.adkConfigured,
    });
  }

  // --- Account Data Key (ADK) Backup & Reset ---
  if (method === 'PUT' && pathname === '/api/v1/account/adk') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `adk:${auth.user.uid}`, 15, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    const body = await readJsonBody(request, 32768);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const force = body?.force === true;
    const recoveryAdkJson =
      typeof body?.recoveryAdkJson === 'string' ? body.recoveryAdkJson.trim() : '';
    const passwordAdkJson =
      typeof body?.passwordAdkJson === 'string' ? body.passwordAdkJson.trim() : '';
    const selfWrappedAdkJson =
      typeof body?.selfWrappedAdkJson === 'string' ? body.selfWrappedAdkJson.trim() : '';
    const targetDeviceId =
      typeof body?.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';

    if (recoveryAdkJson.length > 8192 || passwordAdkJson.length > 8192 || selfWrappedAdkJson.length > 16384) {
      return jsonResp({ error: 'invalid_adk_envelope', message: 'ADK envelope exceeds size limit.' }, 400);
    }

    const existingHasAdk = Boolean(account.recoveryAdkJson || account.passwordAdkJson);
    if (force) {
      await env.DB.prepare('DELETE FROM brain_files WHERE owner_id = ?1')
        .bind(auth.user.uid)
        .run()
        .catch(() => {});
      await env.DB.prepare(
        "UPDATE devices SET wrapped_adk_json = '' WHERE owner_id = ?1"
      )
        .bind(auth.user.uid)
        .run();
      await env.DB.prepare(
        'UPDATE accounts SET recovery_adk_json = ?1, password_adk_json = ?2, bundle_count = 0, updated_at = ?3 WHERE owner_id = ?4'
      )
        .bind(recoveryAdkJson, passwordAdkJson, nowIso(), auth.user.uid)
        .run();
    } else if (existingHasAdk) {
      // Allow filling missing backup slots without overwriting an existing recovery/password wrap.
      const nextRecovery = account.recoveryAdkJson || recoveryAdkJson;
      const nextPassword = account.passwordAdkJson || passwordAdkJson;
      if (
        (recoveryAdkJson && account.recoveryAdkJson && recoveryAdkJson !== account.recoveryAdkJson) ||
        (passwordAdkJson && account.passwordAdkJson && passwordAdkJson !== account.passwordAdkJson)
      ) {
        return jsonResp(
          {
            error: 'adk_already_configured',
            message: 'Account Data Key backup already exists. Pass force: true to reset and wipe cloud ciphertext.',
          },
          409
        );
      }
      await env.DB.prepare(
        'UPDATE accounts SET recovery_adk_json = ?1, password_adk_json = ?2, updated_at = ?3 WHERE owner_id = ?4'
      )
        .bind(nextRecovery, nextPassword, nowIso(), auth.user.uid)
        .run();
    } else {
      await env.DB.prepare(
        'UPDATE accounts SET recovery_adk_json = ?1, password_adk_json = ?2, updated_at = ?3 WHERE owner_id = ?4'
      )
        .bind(recoveryAdkJson, passwordAdkJson, nowIso(), auth.user.uid)
        .run();
    }

    if (targetDeviceId && selfWrappedAdkJson) {
      await env.DB.prepare(
        "UPDATE devices SET wrapped_adk_json = ?1 WHERE id = ?2 AND owner_id = ?3 AND status = 'active'"
      )
        .bind(selfWrappedAdkJson, targetDeviceId, auth.user.uid)
        .run();
    }
    return jsonResp({ ok: true, reset: force });
  }

  // --- Single-Account Device Registration (post browser handoff, deduped by machine_id_hash) ---
  if (method === 'POST' && pathname === '/api/v1/devices/register') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dev_reg:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 16384);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const deviceName = String(body?.deviceName || 'Developer Machine').trim().slice(0, 80) || 'Developer Machine';
    const platform = String(body?.platform || 'unknown').trim().slice(0, 40) || 'unknown';
    const keyFingerprint = String(body?.keyFingerprint || '').trim().toLowerCase();
    if (!HEX_16_RE.test(keyFingerprint)) {
      return jsonResp({ error: 'invalid_key_fingerprint', message: 'Invalid device key fingerprint.' }, 400);
    }
    const pqcCheck = validatePqcPubkeys(body?.pqcPubkeyHex, body?.x25519PubkeyHex);
    if (pqcCheck.error) {
      return jsonResp({ error: pqcCheck.error, message: pqcCheck.message }, 400);
    }
    const userRow = {
      uid: auth.user.uid,
      email: auth.user.email,
      display_name: auth.user.displayName || auth.user.email.split('@')[0],
    };
    const reg = await registerOrReactivateDevice(env, userRow, {
      deviceName,
      platform,
      keyFingerprint,
      machineIdHash: body?.machineIdHash,
      ed25519PubkeyHex: body?.ed25519PubkeyHex,
      pqcAlgorithm: body?.pqcAlgorithm || PQC_ALGORITHM_V3,
      pqcPubkeyHex: pqcCheck.pqcPubkeyHex,
      x25519PubkeyHex: pqcCheck.x25519PubkeyHex,
      origin: inferPublicOrigin(request),
      ctx,
      sourcePath: '/api/v1/devices/register',
    });
    if (reg.error) return reg.error;
    const [account, peerDevices, devRow] = await Promise.all([
      ensureAccount(env, auth.user.uid, auth.user.email),
      listActivePeerDevices(env, auth.user.uid),
      env.DB.prepare('SELECT wrapped_adk_json FROM devices WHERE id = ?1').bind(reg.deviceId).first(),
    ]);
    return jsonResp({
      ok: true,
      deviceId: reg.deviceId,
      deviceName: reg.deviceName,
      plan: account.plan,
      maxDevices: account.maxDevices,
      peerDevices,
      wrappedAdkJson: devRow?.wrapped_adk_json || '',
      recoveryAdkJson: account.recoveryAdkJson || '',
      passwordAdkJson: account.passwordAdkJson || '',
      idToken: reg.tokens.idToken,
      refreshToken: reg.tokens.refreshToken,
      apiKey: 'vigill-edge',
    });
  }

  // --- Peer ADK Key Wrapping ---
  const deviceWrapMatch = pathname.match(/^\/api\/v1\/devices\/([^/]+)\/wrap-adk$/);
  if (deviceWrapMatch && method === 'POST') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dev_wrap:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const deviceId = decodeURIComponent(deviceWrapMatch[1]).trim();
    if (!deviceId || deviceId.length > 128) {
      return jsonResp({ error: 'invalid_device_id' }, 400);
    }
    const existing = await env.DB.prepare(
      "SELECT id, owner_id, status FROM devices WHERE id = ?1"
    )
      .bind(deviceId)
      .first();
    if (!existing || existing.owner_id !== auth.user.uid || existing.status !== 'active') {
      return jsonResp({ error: 'device_not_found' }, 404);
    }
    const body = await readJsonBody(request, 24576);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const wrappedAdkJson =
      typeof body?.wrappedAdkJson === 'string' ? body.wrappedAdkJson.trim() : '';
    if (!wrappedAdkJson || wrappedAdkJson.length > 16384) {
      return jsonResp({ error: 'invalid_wrapped_adk', message: 'Provide a valid wrappedAdkJson envelope.' }, 400);
    }
    await env.DB.prepare(
      'UPDATE devices SET wrapped_adk_json = ?1 WHERE id = ?2 AND owner_id = ?3'
    )
      .bind(wrappedAdkJson, deviceId, auth.user.uid)
      .run();
    return jsonResp({ ok: true, deviceId });
  }

  // --- Seamless Browser -> CLI PKCE One-Time Code Handoff (Zero Tokens Over Localhost) ---
  if (method === 'POST' && pathname === '/api/v1/auth/cli-handoff') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `cli_handoff:${auth.user.uid}:${ip}`, 15, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl, 'Too many terminal sign-in attempts. Please wait a few minutes.');
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const codeChallenge = String(body?.codeChallenge || body?.code_challenge || '').trim();
    if (!PKCE_CHALLENGE_RE.test(codeChallenge)) {
      return jsonResp(
        { error: 'invalid_code_challenge', message: 'A valid PKCE S256 codeChallenge is required.' },
        400
      );
    }
    const code = `vgc_${randomHex(32)}`;
    const codeHash = await sha256Hex(code);
    const nowMs = Date.now();
    await env.DB.prepare(
      `INSERT INTO cli_handoff_codes (code_hash, uid, email, display_name, code_challenge, expires_at_ms, consumed_at_ms, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7)`
    )
      .bind(
        codeHash,
        auth.user.uid,
        auth.user.email,
        auth.user.displayName || auth.user.email.split('@')[0],
        codeChallenge,
        nowMs + 60_000,
        nowIso()
      )
      .run();
    return jsonResp({ ok: true, code, expiresInSec: 60 });
  }

  // --- CLI PKCE Exchange (One-Time Code + Verifier -> Session Tokens over HTTPS) ---
  if (method === 'POST' && pathname === '/api/v1/auth/cli-exchange') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `cli_exchange:${ip}`, 20, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl, 'Too many terminal sign-in attempts. Please wait a few minutes.');
    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const code = String(body?.code || '').trim();
    const codeVerifier = String(body?.codeVerifier || body?.code_verifier || '').trim();
    if (!code.startsWith('vgc_') || !PKCE_VERIFIER_RE.test(codeVerifier)) {
      return jsonResp({ error: 'invalid_exchange', message: 'Invalid authorization code or PKCE verifier.' }, 400);
    }
    const codeHash = await sha256Hex(code);
    const row = await env.DB.prepare('SELECT * FROM cli_handoff_codes WHERE code_hash = ?1')
      .bind(codeHash)
      .first();
    if (!row || Number(row.consumed_at_ms || 0) > 0 || Date.now() > Number(row.expires_at_ms || 0)) {
      return jsonResp({ error: 'invalid_code', message: 'Authorization code is invalid or expired.' }, 401);
    }
    const expectedChallenge = base64UrlEncode(
      new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(codeVerifier)))
    );
    if (!timingSafeEqualStr(expectedChallenge, row.code_challenge)) {
      return jsonResp({ error: 'invalid_code_verifier', message: 'PKCE verification failed.' }, 401);
    }
    const consumeRes = await env.DB.prepare(
      'UPDATE cli_handoff_codes SET consumed_at_ms = ?1 WHERE code_hash = ?2 AND consumed_at_ms = 0'
    )
      .bind(Date.now(), codeHash)
      .run();
    if (Number(consumeRes?.meta?.changes ?? 0) !== 1) {
      return jsonResp({ error: 'code_already_used', message: 'Authorization code has already been used.' }, 401);
    }
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1').bind(row.uid).first();
    if (!userRow) {
      return jsonResp({ error: 'user_not_found' }, 401);
    }
    if (!userRow.email_verified) {
      return jsonResp(
        { error: 'email_not_verified', message: 'Please verify your email address in the browser first.' },
        403
      );
    }
    const account = await ensureAccount(env, userRow.uid, userRow.email);
    const tokens = await issueSessionTokens(env, userRow, 'cli-handoff');
    return jsonResp({
      ok: true,
      uid: userRow.uid,
      email: userRow.email,
      displayName: userRow.display_name || userRow.email.split('@')[0],
      emailVerified: true,
      plan: account.plan,
      maxDevices: account.maxDevices,
      idToken: tokens.idToken,
      refreshToken: tokens.refreshToken,
      apiKey: 'vigill-edge',
    });
  }

  // --- First-Party Cookieless Analytics Event Ingestion ---
  if (method === 'POST' && pathname === '/api/v1/analytics/event') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `analytics:${ip}`, 240, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many analytics events.');
    }
    const body = await readJsonBody(request, 4096);
    const eventName = String(body?.eventName || '').trim();
    if (!ALLOWED_ANALYTICS_EVENTS.has(eventName)) {
      return jsonResp({ ok: false, error: 'invalid_event' }, 400);
    }
    const evPromise = recordAnalyticsEvent(env, {
      eventName,
      sessionId: body?.sessionId,
      path: body?.path,
      referrer: body?.referrer,
      meta: body?.meta,
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(evPromise);
    } else {
      await evPromise;
    }
    return jsonResp({ ok: true }, 202);
  }

  // --- Owner-Only First-Party Analytics & UX Dashboard ---
  if (method === 'GET' && pathname === '/api/v1/admin/analytics') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (!isAnalyticsAdmin(auth.user, env)) {
      return jsonResp({ error: 'forbidden', message: 'Admin access required.' }, 403);
    }
    const rawDays = Number(url.searchParams.get('days') || '7');
    const windowDays = Number.isFinite(rawDays) ? Math.min(90, Math.max(1, Math.round(rawDays))) : 7;
    const cutoffIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();

    let rows = [];
    try {
      const res = await env.DB.prepare(
        `SELECT event_name, session_id, path, referrer, meta_json, created_at
         FROM analytics_events
         WHERE created_at >= ?1
         ORDER BY created_at DESC
         LIMIT 5000`
      )
        .bind(cutoffIso)
        .all();
      rows = res.results || [];
    } catch (err) {
      console.error('Admin analytics query failed:', err);
      return jsonResp({ error: 'analytics_query_failed' }, 500);
    }

    const allSessions = new Set();
    const dailyMap = new Map();
    const pageMap = new Map();
    const utmMap = new Map();
    const deviceSessions = new Map(); // sessionId -> vp
    const rageMap = new Map();
    const deadMap = new Map();
    const errorMap = new Map();
    const vitalsMap = { LCP: [], CLS: [], INP: [], TTFB: [] };

    const funnelSets = {
      landing: new Set(),
      explored: new Set(),
      install: new Set(),
      signupStart: new Set(),
      signupDone: new Set(),
    };

    let pageViews = 0;
    let installCopies = 0;
    let signupsStarted = 0;
    let signupsCompleted = 0;
    let ctaClicks = 0;
    let timeSum = 0;
    let timeCount = 0;

    for (const r of rows) {
      const ev = String(r.event_name || '');
      const rawSid = String(r.session_id || '').trim();
      const sid = rawSid || (r.uid ? `u:${r.uid}` : `anon:${r.created_at}`);
      if (rawSid) allSessions.add(rawSid);
      const path = String(r.path || '/').slice(0, 160);
      const day = String(r.created_at || '').slice(0, 10);
      let meta = {};
      try {
        meta = JSON.parse(r.meta_json || '{}') || {};
      } catch {
        meta = {};
      }

      // Daily series
      if (day) {
        const d = dailyMap.get(day) || { date: day, events: 0, views: 0, installs: 0, signups: 0, sessions: new Set() };
        d.events += 1;
        d.sessions.add(sid);
        if (ev === 'page_view') d.views += 1;
        if (ev === 'install_copied') d.installs += 1;
        if (ev === 'signup_completed') d.signups += 1;
        dailyMap.set(day, d);
      }

      // Viewport breakdown (per session)
      const vp = ['mobile', 'tablet', 'desktop'].includes(meta.vp) ? meta.vp : 'unknown';
      if (!deviceSessions.has(sid) || (deviceSessions.get(sid) === 'unknown' && vp !== 'unknown')) {
        deviceSessions.set(sid, vp);
      }

      // Page aggregation
      const pg = pageMap.get(path) || {
        path,
        views: 0,
        sessions: new Set(),
        scrollSum: 0,
        scrollCount: 0,
        timeSum: 0,
        timeCount: 0,
      };
      pg.sessions.add(sid);
      if (ev === 'page_view') {
        pageViews += 1;
        pg.views += 1;
        if (path === '/' || path === '') funnelSets.landing.add(sid);
        if (
          path.startsWith('/benchmarks') ||
          path.startsWith('/pricing') ||
          path.startsWith('/blog') ||
          path.startsWith('/docs')
        ) {
          funnelSets.explored.add(sid);
        }
      }
      if (ev === 'scroll_depth' && Number.isFinite(Number(meta.pct))) {
        pg.scrollSum += Number(meta.pct);
        pg.scrollCount += 1;
      }
      if (ev === 'time_on_page' && Number.isFinite(Number(meta.seconds))) {
        const sec = Math.max(0, Math.min(1800, Number(meta.seconds)));
        pg.timeSum += sec;
        pg.timeCount += 1;
        timeSum += sec;
        timeCount += 1;
      }
      pageMap.set(path, pg);

      if (ev === 'benchmarks_viewed' || ev === 'pricing_viewed' || ev === 'blog_read' || ev === 'docs_viewed') {
        funnelSets.explored.add(sid);
      }
      if (ev === 'cta_clicked') ctaClicks += 1;
      if (ev === 'install_copied') {
        installCopies += 1;
        funnelSets.install.add(sid);
      }
      if (ev === 'signup_started') {
        signupsStarted += 1;
        funnelSets.signupStart.add(sid);
      }
      if (ev === 'signup_completed') {
        signupsCompleted += 1;
        funnelSets.signupDone.add(sid);
      }

      // UTM Attribution
      if (meta.utm_source || meta.utm_campaign || meta.utm_content) {
        const uKey = `${meta.utm_source || 'direct'}|${meta.utm_medium || '-'}|${meta.utm_campaign || '-'}|${meta.utm_content || '-'}`;
        const u = utmMap.get(uKey) || {
          source: String(meta.utm_source || 'direct'),
          medium: String(meta.utm_medium || '-'),
          campaign: String(meta.utm_campaign || '-'),
          content: String(meta.utm_content || '-'),
          sessions: new Set(),
          views: 0,
          installs: 0,
          signups: 0,
        };
        u.sessions.add(sid);
        if (ev === 'page_view') u.views += 1;
        if (ev === 'install_copied') u.installs += 1;
        if (ev === 'signup_completed') u.signups += 1;
        utmMap.set(uKey, u);
      }

      // UX Friction
      if (ev === 'rage_click') {
        const label = String(meta.label || meta.tag || 'element').slice(0, 48);
        const k = `${path}::${label}`;
        const prev = rageMap.get(k) || { path, label, count: 0 };
        prev.count += 1;
        rageMap.set(k, prev);
      }
      if (ev === 'dead_click') {
        const label = String(meta.label || meta.tag || 'element').slice(0, 48);
        const k = `${path}::${label}`;
        const prev = deadMap.get(k) || { path, label, count: 0 };
        prev.count += 1;
        deadMap.set(k, prev);
      }
      if (ev === 'ux_error') {
        const msg = String(meta.message || 'Unknown error').slice(0, 120);
        const k = `${path}::${msg}`;
        const prev = errorMap.get(k) || { path, message: msg, count: 0 };
        prev.count += 1;
        errorMap.set(k, prev);
      }

      // Core Web Vitals
      if (ev === 'web_vital' && vitalsMap[meta.metric] && Number.isFinite(Number(meta.value))) {
        vitalsMap[meta.metric].push(Number(meta.value));
      }
    }

    const devices = { mobile: 0, tablet: 0, desktop: 0, unknown: 0 };
    for (const v of deviceSessions.values()) devices[v] = (devices[v] || 0) + 1;

    const totalSessions = allSessions.size;
    const installRatePct = totalSessions ? Number(((funnelSets.install.size / totalSessions) * 100).toFixed(1)) : 0;
    const signupRatePct = totalSessions ? Number(((funnelSets.signupDone.size / totalSessions) * 100).toFixed(1)) : 0;

    const recentEvents = rows.slice(0, 30).map((r) => {
      let meta = {};
      try {
        meta = JSON.parse(r.meta_json || '{}') || {};
      } catch {
        meta = {};
      }
      const detail =
        meta.label ||
        meta.message ||
        (meta.metric ? `${meta.metric}: ${meta.value}` : '') ||
        (meta.pct ? `${meta.pct}%` : '') ||
        (meta.seconds ? `${meta.seconds}s` : '') ||
        meta.location ||
        meta.source ||
        '';
      return {
        createdAt: r.created_at,
        eventName: r.event_name,
        path: r.path || '/',
        sessionShort: String(r.session_id || '').slice(0, 8) || 'anon',
        utmSource: meta.utm_source || '',
        viewport: meta.vp || 'unknown',
        detail: String(detail).slice(0, 80),
      };
    });

    return jsonResp({
      windowDays,
      summary: {
        totalEvents: rows.length,
        uniqueSessions: totalSessions,
        pageViews,
        installCopies,
        signupsStarted,
        signupsCompleted,
        ctaClicks,
        avgTimeOnPageSec: timeCount ? Math.round(timeSum / timeCount) : 0,
        installRatePct,
        signupRatePct,
      },
      dailySeries: Array.from(dailyMap.values())
        .map((d) => ({
          date: d.date,
          events: d.events,
          views: d.views,
          installs: d.installs,
          signups: d.signups,
          sessions: d.sessions.size,
        }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      funnel: [
        { key: 'landing', label: 'Landing', sessions: funnelSets.landing.size },
        { key: 'explored', label: 'Explored', sessions: funnelSets.explored.size },
        { key: 'install', label: 'Install copied', sessions: funnelSets.install.size },
        { key: 'signup_start', label: 'Signup started', sessions: funnelSets.signupStart.size },
        { key: 'signup_done', label: 'Signup completed', sessions: funnelSets.signupDone.size },
      ],
      topPages: Array.from(pageMap.values())
        .map((p) => ({
          path: p.path,
          views: p.views,
          sessions: p.sessions.size,
          avgScrollPct: p.scrollCount ? Math.round(p.scrollSum / p.scrollCount) : 0,
          avgTimeSec: p.timeCount ? Math.round(p.timeSum / p.timeCount) : 0,
        }))
        .sort((a, b) => b.views - a.views || b.sessions - a.sessions)
        .slice(0, 15),
      utmCampaigns: Array.from(utmMap.values())
        .map((u) => ({
          source: u.source,
          medium: u.medium,
          campaign: u.campaign,
          content: u.content,
          sessions: u.sessions.size,
          views: u.views,
          installs: u.installs,
          signups: u.signups,
        }))
        .sort((a, b) => b.sessions - a.sessions || b.views - a.views)
        .slice(0, 20),
      devices,
      uxFriction: {
        rageClicks: Array.from(rageMap.values()).sort((a, b) => b.count - a.count).slice(0, 10),
        deadClicks: Array.from(deadMap.values()).sort((a, b) => b.count - a.count).slice(0, 10),
        jsErrors: Array.from(errorMap.values()).sort((a, b) => b.count - a.count).slice(0, 10),
      },
      webVitals: {
        LCP: { p75: p75(vitalsMap.LCP), samples: vitalsMap.LCP.length },
        CLS: { p75: p75(vitalsMap.CLS), samples: vitalsMap.CLS.length },
        INP: { p75: p75(vitalsMap.INP), samples: vitalsMap.INP.length },
        TTFB: { p75: p75(vitalsMap.TTFB), samples: vitalsMap.TTFB.length },
      },
      recentEvents,
    });
  }

  // --- Unified Owner Admin Portal (Users, Interactions, Logins, Signups, Email Status & Previews) ---
  if (method === 'GET' && pathname === '/api/v1/admin/portal') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (!isAnalyticsAdmin(auth.user, env)) {
      return jsonResp({ error: 'forbidden', message: 'Admin access required.' }, 403);
    }

    await ensureAdminTables(env);
    const rawDays = Number(url.searchParams.get('days') || '7');
    const windowDays = Number.isFinite(rawDays) ? Math.min(90, Math.max(1, Math.round(rawDays))) : 7;
    const nowMs = Date.now();
    const cutoffIso = new Date(nowMs - windowDays * 24 * 60 * 60 * 1000).toISOString();
    const searchQ = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 80);

    const [
      usersRes,
      oauthRes,
      accountsRes,
      devicesRes,
      brainCountsRes,
      dreamWindowRes,
      sessionsRes,
      lockoutsRes,
      billingWindowRes,
      inquiriesRes,
      emailLogsRes,
      otpsRes,
      activityRes,
      uxEventsRes,
    ] = await Promise.all([
      env.DB.prepare(
        `SELECT uid, email, display_name, email_verified, (password_hash != '') AS has_password, created_at, updated_at
         FROM users ORDER BY created_at DESC LIMIT 300`
      ).all(),
      env.DB.prepare('SELECT uid, provider, login FROM oauth_accounts').all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT owner_id, plan, max_devices, subscription_status, created_at, updated_at FROM accounts'
      ).all(),
      env.DB.prepare(
        'SELECT owner_id, status, platform, last_sync_at FROM devices'
      ).all(),
      env.DB.prepare(
        'SELECT owner_id, COUNT(*) AS cnt FROM brain_files WHERE deleted = 0 GROUP BY owner_id'
      ).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT owner_id, COUNT(*) AS runs, COALESCE(SUM(tokens_used), 0) AS tokens FROM dream_runs WHERE created_at >= ?1 GROUP BY owner_id'
      ).bind(cutoffIso).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT uid, COUNT(*) AS cnt FROM refresh_tokens WHERE revoked_at_ms = 0 AND expires_at_ms > ?1 GROUP BY uid'
      ).bind(nowMs).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT key, failures, locked_until_ms, updated_at FROM auth_lockouts WHERE locked_until_ms > ?1'
      ).bind(nowMs).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT event_type, plan, amount_cents, currency, created_at FROM billing_events WHERE created_at >= ?1 ORDER BY created_at DESC'
      ).bind(cutoffIso).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT id, name, email, team_size, topic, message, status, created_at FROM sales_inquiries ORDER BY created_at DESC LIMIT 40'
      ).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, resend_id, direction, category, recipient, sender, subject, uid, status, http_status, error_detail, last_event_at, created_at
         FROM email_logs WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 150`
      ).bind(cutoffIso).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, uid, email, purpose, attempts, max_attempts, expires_at_ms, consumed_at_ms, created_at
         FROM email_otps WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 80`
      ).bind(cutoffIso).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, category, action, status, uid, email, provider, path, ip_hint, detail, meta_json, created_at
         FROM admin_activity_events WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 150`
      ).bind(cutoffIso).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, event_name, session_id, uid, path, meta_json, created_at
         FROM analytics_events WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 200`
      ).bind(cutoffIso).all().catch(() => ({ results: [] })),
    ]);

    const userRows = usersRes.results || [];
    const oauthByUid = new Map();
    for (const r of oauthRes.results || []) {
      const arr = oauthByUid.get(r.uid) || [];
      if (!arr.includes(r.provider)) arr.push(r.provider);
      oauthByUid.set(r.uid, arr);
    }

    const accountByUid = new Map();
    const planCounts = { starter: 0, pro: 0, plus: 0, paidActive: 0 };
    for (const a of accountsRes.results || []) {
      accountByUid.set(a.owner_id, a);
      const p = String(a.plan || 'free').toLowerCase();
      if (p === 'pro') planCounts.pro += 1;
      else if (p === 'plus') planCounts.plus += 1;
      else planCounts.starter += 1;
      if (p === 'pro' || p === 'plus' || a.subscription_status === 'active') {
        planCounts.paidActive += 1;
      }
    }

    const devStatsByUid = new Map();
    let totalActiveDevices = 0;
    for (const d of devicesRes.results || []) {
      const cur = devStatsByUid.get(d.owner_id) || { active: 0, total: 0, lastSyncAt: '' };
      cur.total += 1;
      if (d.status === 'active') {
        cur.active += 1;
        totalActiveDevices += 1;
      }
      if (d.last_sync_at && (!cur.lastSyncAt || d.last_sync_at > cur.lastSyncAt)) {
        cur.lastSyncAt = d.last_sync_at;
      }
      devStatsByUid.set(d.owner_id, cur);
    }

    const notesByUid = new Map();
    let totalEncryptedNotes = 0;
    for (const b of brainCountsRes.results || []) {
      const c = Number(b.cnt || 0);
      notesByUid.set(b.owner_id, c);
      totalEncryptedNotes += c;
    }

    const dreamByUid = new Map();
    let dreamRunsWindow = 0;
    let dreamTokensWindow = 0;
    for (const dr of dreamWindowRes.results || []) {
      const runs = Number(dr.runs || 0);
      const tokens = Number(dr.tokens || 0);
      dreamByUid.set(dr.owner_id, runs);
      dreamRunsWindow += runs;
      dreamTokensWindow += tokens;
    }

    const sessionsByUid = new Map();
    let totalActiveSessions = 0;
    for (const s of sessionsRes.results || []) {
      const c = Number(s.cnt || 0);
      sessionsByUid.set(s.uid, c);
      totalActiveSessions += c;
    }

    const lastActivityByUid = new Map();
    let successfulLogins = 0;
    let failedLogins = 0;
    for (const act of activityRes.results || []) {
      if (act.uid && (!lastActivityByUid.has(act.uid) || act.created_at > lastActivityByUid.get(act.uid))) {
        lastActivityByUid.set(act.uid, act.created_at);
      }
      if (act.category === 'login' && act.status === 'ok') successfulLogins += 1;
      if (act.action === 'login_failed' || act.action === 'account_locked') failedLogins += 1;
    }

    let verifiedUsers = 0;
    let windowSignups = 0;
    const allDirectoryUsers = userRows.map((u) => {
      const verified = Boolean(u.email_verified);
      if (verified) verifiedUsers += 1;
      if (u.created_at >= cutoffIso) windowSignups += 1;
      const acct = accountByUid.get(u.uid);
      const devs = devStatsByUid.get(u.uid) || { active: 0, total: 0, lastSyncAt: '' };
      const oauthProviders = oauthByUid.get(u.uid) || [];
      const methods = [
        ...(u.has_password ? ['email'] : []),
        ...oauthProviders,
      ];
      const lastCandidates = [
        lastActivityByUid.get(u.uid) || '',
        devs.lastSyncAt || '',
        u.updated_at || '',
        u.created_at || '',
      ].filter(Boolean);
      lastCandidates.sort();
      return {
        uid: u.uid,
        email: u.email,
        displayName: u.display_name || u.email.split('@')[0],
        emailVerified: verified,
        authMethods: methods.length ? methods : ['email'],
        plan: acct?.plan || 'free',
        subscriptionStatus: acct?.subscription_status || 'free',
        activeDevices: devs.active,
        maxDevices: acct?.max_devices ?? 2,
        encryptedNotes: notesByUid.get(u.uid) || 0,
        dreamRunsWindow: dreamByUid.get(u.uid) || 0,
        activeSessions: sessionsByUid.get(u.uid) || 0,
        lastActiveAt: lastCandidates[lastCandidates.length - 1] || u.created_at,
        createdAt: u.created_at,
      };
    });

    const filteredUsers = searchQ
      ? allDirectoryUsers.filter(
          (u) =>
            u.email.toLowerCase().includes(searchQ) ||
            u.displayName.toLowerCase().includes(searchQ) ||
            u.uid.toLowerCase().includes(searchQ)
        )
      : allDirectoryUsers;

    // Email & OTP health aggregation
    const emailRows = emailLogsRes.results || [];
    const emailSummary = {
      total: emailRows.length,
      sent: 0,
      delivered: 0,
      openedOrClicked: 0,
      failed: 0,
      bounced: 0,
      skipped: 0,
      inbound: 0,
      byCategory: {},
    };
    for (const e of emailRows) {
      const st = String(e.status || '');
      if (e.direction === 'inbound') emailSummary.inbound += 1;
      if (st === 'sent') emailSummary.sent += 1;
      else if (st === 'delivered') emailSummary.delivered += 1;
      else if (st === 'opened' || st === 'clicked') {
        emailSummary.delivered += 1;
        emailSummary.openedOrClicked += 1;
      } else if (st === 'bounced' || st === 'complained') emailSummary.bounced += 1;
      else if (st === 'failed' || st.startsWith('resend_send_failed')) emailSummary.failed += 1;
      else if (st === 'skipped') emailSummary.skipped += 1;

      const cat = String(e.category || 'transactional');
      emailSummary.byCategory[cat] = (emailSummary.byCategory[cat] || 0) + 1;
    }

    const otpRows = (otpsRes.results || []).map((o) => {
      const consumed = Number(o.consumed_at_ms || 0) > 0;
      const expired = !consumed && nowMs > Number(o.expires_at_ms || 0);
      const exhausted = !consumed && Number(o.attempts || 0) >= Number(o.max_attempts || 5);
      const status = consumed ? 'verified' : exhausted ? 'locked' : expired ? 'expired' : 'pending';
      return {
        id: o.id,
        email: o.email,
        purpose: o.purpose,
        attempts: Number(o.attempts || 0),
        maxAttempts: Number(o.max_attempts || 5),
        status,
        createdAt: o.created_at,
      };
    });
    const otpVerifiedCount = otpRows.filter((o) => o.status === 'verified').length;

    let revenueCentsWindow = 0;
    for (const b of billingWindowRes.results || []) {
      const amt = Number(b.amount_cents || 0);
      if (Number.isFinite(amt) && amt > 0) revenueCentsWindow += amt;
    }

    // Unified Interaction Stream (Auth/Account events + high-signal Visit/UX events)
    const userEmailByUid = new Map(userRows.map((u) => [u.uid, u.email]));
    const unified = [];
    for (const a of activityRes.results || []) {
      unified.push({
        id: a.id,
        source: 'auth',
        category: a.category,
        action: a.action,
        status: a.status,
        email: a.email || userEmailByUid.get(a.uid) || '',
        uid: a.uid,
        provider: a.provider,
        path: a.path,
        ipHint: a.ip_hint,
        detail: a.detail,
        createdAt: a.created_at,
      });
    }
    for (const ev of uxEventsRes.results || []) {
      if (ev.event_name === 'scroll_depth' || ev.event_name === 'time_on_page' || ev.event_name === 'web_vital') {
        continue;
      }
      let meta = {};
      try {
        meta = JSON.parse(ev.meta_json || '{}') || {};
      } catch {
        meta = {};
      }
      const cat =
        ev.event_name === 'page_view' || ev.event_name === 'blog_read' || ev.event_name === 'docs_viewed' || ev.event_name === 'benchmarks_viewed' || ev.event_name === 'pricing_viewed'
          ? 'visit'
          : ev.event_name === 'signup_started' || ev.event_name === 'signup_completed'
          ? 'signup'
          : ev.event_name === 'rage_click' || ev.event_name === 'dead_click' || ev.event_name === 'ux_error'
          ? 'friction'
          : 'interaction';
      const detailParts = [
        meta.label || meta.message || meta.location || meta.slug || '',
        meta.utm_source ? `utm:${meta.utm_source}` : '',
        meta.vp && meta.vp !== 'unknown' ? meta.vp : '',
      ].filter(Boolean);
      unified.push({
        id: ev.id,
        source: 'web',
        category: cat,
        action: ev.event_name,
        status: cat === 'friction' ? 'warn' : 'ok',
        email: ev.uid ? userEmailByUid.get(ev.uid) || '' : '',
        uid: ev.uid || '',
        provider: meta.utm_source || meta.vp || '',
        path: ev.path || '/',
        ipHint: ev.session_id ? `sess:${String(ev.session_id).slice(0, 8)}` : '',
        detail: detailParts.join(' · '),
        createdAt: ev.created_at,
      });
    }
    unified.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const forwardTargets = parseForwardTargets(env.INBOUND_FORWARD_TO || env.CONTACT_FORWARD_TO, {
      allowVigillDomain: false,
    });
    const inquiries = inquiriesRes.results || [];

    return jsonResp({
      windowDays,
      adminEmail: auth.user.email,
      kpis: {
        totalUsers: userRows.length,
        verifiedUsers,
        unverifiedUsers: Math.max(0, userRows.length - verifiedUsers),
        windowSignups,
        oauthLinkedUsers: oauthByUid.size,
        successfulLogins,
        failedLogins,
        activeLockouts: (lockoutsRes.results || []).length,
        activeSessions: totalActiveSessions,
        activeDevices: totalActiveDevices,
        encryptedNotes: totalEncryptedNotes,
        dreamRunsWindow,
        dreamTokensWindow,
        plans: {
          ...planCounts,
          revenueCentsWindow,
        },
        emails: {
          ...emailSummary,
          otpTotal: otpRows.length,
          otpVerified: otpVerifiedCount,
          otpVerificationRatePct: otpRows.length ? Math.round((otpVerifiedCount / otpRows.length) * 100) : 100,
          resendConfigured: Boolean(String(env.RESEND_API_KEY || '').trim()),
          webhookConfigured: Boolean(String(env.RESEND_WEBHOOK_SECRET || '').trim()),
          fromAddress: String(env.RESEND_FROM || 'Vigill <hello@vigill.dev>').trim(),
          forwardTargetsCount: forwardTargets.length,
        },
        inquiriesNew: inquiries.filter((i) => i.status === 'new').length,
      },
      users: filteredUsers.slice(0, 100),
      interactions: unified.slice(0, 140),
      emailLogs: emailRows.map((e) => ({
        id: e.id,
        resendId: e.resend_id,
        direction: e.direction,
        category: e.category,
        recipient: e.recipient,
        sender: e.sender,
        subject: e.subject,
        status: e.status,
        httpStatus: e.http_status,
        errorDetail: e.error_detail,
        lastEventAt: e.last_event_at,
        createdAt: e.created_at,
      })),
      otpLogs: otpRows,
      lockouts: (lockoutsRes.results || []).map((l) => ({
        key: l.key,
        failures: l.failures,
        lockedUntilMs: l.locked_until_ms,
        updatedAt: l.updated_at,
      })),
      inquiries,
      emailTemplates: buildAdminEmailPreviews(inferPublicOrigin(request)),
    });
  }

  if (method === 'POST' && pathname === '/api/v1/admin/email-test') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (!isAnalyticsAdmin(auth.user, env)) {
      return jsonResp({ error: 'forbidden', message: 'Admin access required.' }, 403);
    }
    const rl = await checkRateLimit(env, `admin_email_test:${auth.user.uid}`, 6, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl, 'Too many test emails sent. Please wait a few minutes.');

    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const templateId = String(body?.templateId || 'otp_verify').trim();
    const previews = buildAdminEmailPreviews(inferPublicOrigin(request));
    const chosen = previews.find((t) => t.id === templateId) || previews[0];
    const res = await sendResendEmail(env, {
      to: auth.user.email,
      subject: `[Test] ${chosen.subject}`,
      text: chosen.text,
      html: chosen.html,
      category: chosen.category || 'transactional',
      uid: auth.user.uid,
    });
    if (!res.ok) {
      return jsonResp(
        {
          ok: false,
          skipped: Boolean(res.skipped),
          error: res.error || 'email_send_failed',
          message: res.skipped
            ? 'RESEND_API_KEY is not configured on this Worker environment.'
            : `Email delivery failed (${res.error || res.status || 'unknown'}).`,
        },
        res.skipped ? 503 : 502
      );
    }
    return jsonResp({ ok: true, id: res.id, sentTo: auth.user.email, templateId: chosen.id });
  }

  const adminInqMatch = method === 'PATCH' && pathname.match(/^\/api\/v1\/admin\/inquiries\/([A-Za-z0-9_-]+)$/);
  if (adminInqMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (!isAnalyticsAdmin(auth.user, env)) {
      return jsonResp({ error: 'forbidden', message: 'Admin access required.' }, 403);
    }
    const body = await readJsonBody(request, 2048, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const nextStatus = String(body?.status || '').trim().toLowerCase();
    if (!['new', 'replied', 'resolved'].includes(nextStatus)) {
      return jsonResp({ error: 'invalid_status', message: 'Status must be new, replied, or resolved.' }, 400);
    }
    await env.DB.prepare('UPDATE sales_inquiries SET status = ?1 WHERE id = ?2')
      .bind(nextStatus, adminInqMatch[1])
      .run();
    return jsonResp({ ok: true, id: adminInqMatch[1], status: nextStatus });
  }

  // --- DPDP / GDPR Self-Serve Data Export (JSON) ---
  if (method === 'GET' && pathname === '/api/v1/account/export') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `export:${auth.user.uid}`, 15, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const uid = auth.user.uid;
    const email = String(auth.user.email || '').toLowerCase();

    const [
      userRow,
      accountRow,
      devicesRes,
      brainFilesRes,
      dreamCfgRow,
      dreamRunsRes,
      orgMembersRes,
      billingRes,
      upgradeRes,
      telemetryRes,
      oauthProviders,
    ] = await Promise.all([
      env.DB.prepare(
        `SELECT uid, email, display_name, email_verified, terms_accepted_at, privacy_accepted_at, consent_version, created_at, updated_at
         FROM users WHERE uid = ?1`
      ).bind(uid).first(),
      env.DB.prepare(
        `SELECT owner_id, email, plan, max_devices, max_bundles, bundle_count, subscription_status, created_at, updated_at
         FROM accounts WHERE owner_id = ?1`
      ).bind(uid).first(),
      env.DB.prepare(
        `SELECT id, name, platform, key_fingerprint, machine_id_hash, pqc_algorithm, status, created_at, last_sync_at
         FROM devices WHERE owner_id = ?1 ORDER BY created_at DESC`
      ).bind(uid).all(),
      env.DB.prepare(
        `SELECT file_id, device_id, version, algorithm, nonce_hex, ciphertext_hex, content_hash, updated_at, deleted, signer_pubkey_hex, signature_hex, seq, created_at
         FROM brain_files WHERE owner_id = ?1 ORDER BY seq ASC`
      ).bind(uid).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT * FROM dream_configs WHERE owner_id = ?1').bind(uid).first(),
      env.DB.prepare(
        `SELECT id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at
         FROM dream_runs WHERE owner_id = ?1 ORDER BY created_at DESC LIMIT 200`
      ).bind(uid).all(),
      env.DB.prepare(
        `SELECT org_id, email, display_name, role, status, key_fingerprint, created_at, updated_at
         FROM org_members WHERE uid = ?1 OR email = ?2`
      ).bind(uid, email).all(),
      env.DB.prepare(
        `SELECT id, event_type, plan, amount_cents, currency, created_at
         FROM billing_events WHERE owner_id = ?1 ORDER BY created_at DESC`
      ).bind(uid).all(),
      env.DB.prepare(
        `SELECT id, requested_plan, interval, status, created_at
         FROM upgrade_requests WHERE owner_id = ?1 ORDER BY created_at DESC`
      ).bind(uid).all(),
      env.DB.prepare(
        `SELECT device_id, cli_version, daemon_running, harnesses_json, active_capsules, cold_capsules, dead_ends_count, ast_green, ast_drifted, ast_orphaned, secrets_scrubbed, auto_invariants, recalls_total, updated_at
         FROM device_telemetry WHERE owner_id = ?1`
      ).bind(uid).all(),
      listOAuthProvidersForUser(env, uid),
    ]);

    const exportPayload = {
      schemaVersion: 3,
      exportedAt: nowIso(),
      note: 'brainFiles contain client-side XChaCha20-Poly1305 ciphertext encrypted with your local Account Data Key. Vigill never holds your decryption keys.',
      user: userRow
        ? {
            uid: userRow.uid,
            email: userRow.email,
            displayName: userRow.display_name,
            emailVerified: Boolean(userRow.email_verified),
            termsAcceptedAt: userRow.terms_accepted_at || null,
            privacyAcceptedAt: userRow.privacy_accepted_at || null,
            consentVersion: userRow.consent_version || null,
            createdAt: userRow.created_at,
            updatedAt: userRow.updated_at,
          }
        : null,
      account: accountRow || null,
      devices: devicesRes.results || [],
      deviceTelemetry: telemetryRes.results || [],
      brainFiles: brainFilesRes.results || [],
      dreamConfig: dreamCfgRow || null,
      dreamRuns: dreamRunsRes.results || [],
      orgMemberships: orgMembersRes.results || [],
      billingEvents: billingRes.results || [],
      upgradeRequests: upgradeRes.results || [],
      linkedProviders: oauthProviders,
    };

    const exportEv = recordAnalyticsEvent(env, {
      eventName: 'account_exported',
      uid,
      path: '/app/settings',
    });
    if (ctx?.waitUntil) ctx.waitUntil(exportEv);

    const dateStamp = nowIso().slice(0, 10);
    return new Response(JSON.stringify(exportPayload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="vigill-data-export-${dateStamp}.json"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // --- DPDP / GDPR Self-Serve Account Deletion (Right to Erasure) ---
  if (method === 'DELETE' && pathname === '/api/v1/account') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `del_acct:${auth.user.uid}`, 10, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    if (String(body?.confirm || '').trim() !== 'DELETE') {
      return jsonResp({ error: 'confirm_required', message: 'Type DELETE in capital letters to confirm.' }, 400);
    }

    const uid = auth.user.uid;
    const userRow = await env.DB.prepare(
      'SELECT uid, email, display_name, password_hash, password_salt FROM users WHERE uid = ?1'
    )
      .bind(uid)
      .first();
    if (!userRow) {
      return jsonResp({ error: 'not_found' }, 404);
    }

    if (userRow.password_hash) {
      const password = String(body?.password || '');
      if (!password) {
        return jsonResp({ error: 'password_required', message: 'Enter your current password to delete your account.' }, 400);
      }
      const candidateHash = await hashPassword(password, userRow.password_salt);
      if (!timingSafeEqualStr(candidateHash, userRow.password_hash)) {
        return jsonResp({ error: 'invalid_credentials', message: 'Current password is incorrect.' }, 403);
      }
      if (body?.stepUpToken && !(await verifyStepUpToken(env, auth.user.uid, String(body.stepUpToken)))) {
        return jsonResp({ error: 'invalid_step_up_token', message: 'Security confirmation expired. Request a new code.' }, 403);
      }
      if (body?.otpCode) {
        const otpRes = await consumeOtp(env, { email: auth.user.email, purpose: 'step_up', code: String(body.otpCode) });
        if (!otpRes.ok) {
          return jsonResp({ error: otpRes.error, message: otpRes.message }, otpRes.status, otpRes.retryAfterSec ? { 'Retry-After': String(otpRes.retryAfterSec) } : null);
        }
      }
    } else {
      let verifiedStepUp = false;
      if (body?.stepUpToken) {
        if (!(await verifyStepUpToken(env, auth.user.uid, String(body.stepUpToken)))) {
          return jsonResp({ error: 'invalid_step_up_token', message: 'Security confirmation expired. Request a new code.' }, 403);
        }
        verifiedStepUp = true;
      }
      if (body?.otpCode) {
        const otpRes = await consumeOtp(env, { email: auth.user.email, purpose: 'step_up', code: String(body.otpCode) });
        if (!otpRes.ok) {
          return jsonResp({ error: otpRes.error, message: otpRes.message }, otpRes.status, otpRes.retryAfterSec ? { 'Retry-After': String(otpRes.retryAfterSec) } : null);
        }
        verifiedStepUp = true;
      }
      if (!verifiedStepUp) {
        return jsonResp(
          { error: 'step_up_required', message: 'Enter the 6-digit security code sent to your email to confirm deletion.' },
          400
        );
      }
    }

    // Best-effort revocation of active Polar.sh subscriptions before erasing account
    const accountRow = await env.DB.prepare(
      'SELECT polar_customer_id, polar_subscription_id FROM accounts WHERE owner_id = ?1'
    )
      .bind(uid)
      .first();
    const polarToken = String(env.POLAR_ACCESS_TOKEN || '').trim();
    if (polarToken) {
      const polarBase = getPolarApiBase(env);
      const subIds = new Set();
      if (accountRow?.polar_subscription_id) subIds.add(accountRow.polar_subscription_id);
      try {
        const stateRes = await fetch(
          `${polarBase}/v1/customers/external/${encodeURIComponent(uid)}/state`,
          { headers: polarHeaders(env) }
        );
        if (stateRes.ok) {
          const stateData = await stateRes.json();
          for (const sub of stateData?.active_subscriptions || []) {
            if (sub?.id) subIds.add(sub.id);
          }
        }
      } catch (err) {
        console.warn('Polar customer state lookup warning during account deletion:', err?.message || err);
      }
      for (const subId of subIds) {
        try {
          await fetch(`${polarBase}/v1/subscriptions/${encodeURIComponent(subId)}`, {
            method: 'DELETE',
            headers: polarHeaders(env),
          });
        } catch (err) {
          console.warn('Polar subscription revoke warning during account deletion:', err?.message || err);
        }
      }
    }

    const ownedOrgs = await env.DB.prepare('SELECT org_id FROM orgs WHERE owner_id = ?1').bind(uid).all();
    for (const org of ownedOrgs.results || []) {
      await Promise.all([
        env.DB.prepare('DELETE FROM team_sync_deltas WHERE org_id = ?1').bind(org.org_id).run(),
        env.DB.prepare('DELETE FROM ci_events WHERE org_id = ?1').bind(org.org_id).run(),
        env.DB.prepare('DELETE FROM org_audit_events WHERE org_id = ?1').bind(org.org_id).run(),
        env.DB.prepare('DELETE FROM repo_vaults WHERE org_id = ?1').bind(org.org_id).run(),
        env.DB.prepare('DELETE FROM org_members WHERE org_id = ?1').bind(org.org_id).run(),
      ]);
      await env.DB.prepare('DELETE FROM orgs WHERE org_id = ?1').bind(org.org_id).run();
    }

    await Promise.all([
      env.DB.prepare('DELETE FROM org_members WHERE uid = ?1 OR email = ?2').bind(uid, userRow.email).run(),
      env.DB.prepare('DELETE FROM brain_files WHERE owner_id = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM dream_leases WHERE owner_id = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM devices WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM device_telemetry WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM dream_runs WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM dream_configs WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM upgrade_requests WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM billing_events WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM analytics_events WHERE uid = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM admin_activity_events WHERE uid = ?1 OR LOWER(email) = LOWER(?2)').bind(uid, userRow.email).run().catch(() => {}),
      env.DB.prepare('DELETE FROM email_logs WHERE uid = ?1 OR LOWER(recipient) = LOWER(?2)').bind(uid, userRow.email).run().catch(() => {}),
      env.DB.prepare('DELETE FROM sales_inquiries WHERE LOWER(email) = LOWER(?1)').bind(userRow.email).run().catch(() => {}),
      env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM oauth_accounts WHERE uid = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM accounts WHERE owner_id = ?1').bind(uid).run(),
    ]);
    await env.DB.prepare('DELETE FROM users WHERE uid = ?1').bind(uid).run();

    try {
      const deletedMail = buildAccountDeletedEmail({
        name: userRow.display_name || userRow.email.split('@')[0],
        email: userRow.email,
        origin: inferPublicOrigin(request),
      });
      const mailPromise = sendResendEmail(env, {
        to: userRow.email,
        ...deletedMail,
        idempotencyKey: `account-deleted/${uid}`,
      });
      if (ctx?.waitUntil) ctx.waitUntil(mailPromise);
    } catch (err) {
      console.warn('Account deleted email skipped:', err?.message || err);
    }
    const evPromise = recordAnalyticsEvent(env, {
      eventName: 'account_deleted',
      path: '/app/settings',
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(evPromise);
    } else {
      await evPromise;
    }

    return jsonResp({ deleted: true });
  }

  // --- Devices CRUD ---
  if (method === 'POST' && pathname === '/api/v1/devices') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dev_crud:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 32768);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const name = String(body?.name || '').trim();
    const platform = String(body?.platform || '').trim();
    const keyFingerprint = String(body?.keyFingerprint || '').trim().toLowerCase();

    if (!name || name.length > 80) {
      return jsonResp({ error: 'invalid_name', message: 'Machine name must be 1-80 characters.' }, 400);
    }
    if (!platform || platform.length > 40) {
      return jsonResp({ error: 'invalid_platform', message: 'Platform must be 1-40 characters.' }, 400);
    }
    if (!HEX_16_RE.test(keyFingerprint)) {
      return jsonResp({ error: 'invalid_key_fingerprint', message: 'Key fingerprint must be 16 lowercase hex characters.' }, 400);
    }

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const activeRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM devices WHERE owner_id = ?1 AND status = 'active'"
    )
      .bind(auth.user.uid)
      .first();
    if (account.maxDevices > 0 && (activeRow?.cnt || 0) >= account.maxDevices) {
      return jsonResp(
        {
          error: 'device_quota_exceeded',
          plan: account.plan,
          maxDevices: account.maxDevices,
          message: `Active machine limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke an unused machine first.`,
        },
        402
      );
    }

    const id = `dev_${randomHex(10)}`;
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO devices (id, owner_id, name, platform, key_fingerprint, status, created_at, last_sync_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?6, ?6)`
    )
      .bind(id, auth.user.uid, name, platform, keyFingerprint, ts)
      .run();

    return jsonResp(
      {
        id,
        ownerId: auth.user.uid,
        name,
        platform,
        keyFingerprint,
        status: 'active',
        createdAt: ts,
        lastSyncAt: ts,
      },
      201
    );
  }

  const deviceHeartbeatMatch = pathname.match(/^\/api\/v1\/devices\/([^/]+)\/heartbeat$/);
  if (deviceHeartbeatMatch && method === 'POST') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const deviceId = decodeURIComponent(deviceHeartbeatMatch[1]).trim();
    if (!deviceId || deviceId.length > 128) {
      return jsonResp({ error: 'invalid_device_id' }, 400);
    }
    const rl = await checkRateLimit(env, `dev_hb:${deviceId}`, 120, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const existing = await env.DB.prepare('SELECT * FROM devices WHERE id = ?1').bind(deviceId).first();
    if (!existing || existing.owner_id !== auth.user.uid) {
      return jsonResp({ error: 'device_not_found' }, 404);
    }
    if (existing.status !== 'active') {
      return jsonResp({ error: 'device_revoked' }, 403);
    }
    const body = await readJsonBody(request, 32768);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const telemetryPayload = body?.telemetry && typeof body.telemetry === 'object' ? body.telemetry : body || {};
    const saved = await upsertDeviceTelemetry(env, auth.user.uid, deviceId, telemetryPayload);
    await env.DB.prepare('UPDATE devices SET last_sync_at = ?1 WHERE id = ?2')
      .bind(saved.updatedAt, deviceId)
      .run();
    return jsonResp({ ok: true, updatedAt: saved.updatedAt });
  }

  const deviceMatch = pathname.match(/^\/api\/v1\/devices\/([^/]+)$/);
  if (deviceMatch && (method === 'PATCH' || method === 'DELETE')) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dev_crud:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const deviceId = decodeURIComponent(deviceMatch[1]).trim();
    if (!deviceId || deviceId.length > 128) {
      return jsonResp({ error: 'invalid_device_id' }, 400);
    }
    const existing = await env.DB.prepare('SELECT * FROM devices WHERE id = ?1').bind(deviceId).first();
    if (!existing || existing.owner_id !== auth.user.uid) {
      return jsonResp({ error: 'device_not_found' }, 404);
    }

    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM devices WHERE id = ?1').bind(deviceId).run();
      await revokeDeviceTokens(env, auth.user.uid, deviceId);
      try {
        await env.DB.prepare('DELETE FROM device_telemetry WHERE device_id = ?1').bind(deviceId).run();
      } catch {
        // Ignore if table not created yet
      }
      const deletedAt = nowIso();
      const rmMail = buildDeviceRevokedEmail({
        name: auth.user.displayName || auth.user.email.split('@')[0],
        deviceName: existing.name,
        keyFingerprint: existing.key_fingerprint,
        action: 'deleted',
        revokedAt: deletedAt,
        origin: inferPublicOrigin(request),
      });
      const rmPromise = sendResendEmail(env, {
        to: auth.user.email,
        ...rmMail,
        idempotencyKey: `device-revoked/${deviceId}/${deletedAt}`,
        category: 'device_revoked',
        uid: auth.user.uid,
      });
      const rmAct = recordAdminActivity(env, {
        category: 'device',
        action: 'device_removed',
        status: 'ok',
        uid: auth.user.uid,
        email: auth.user.email,
        provider: existing.platform,
        path: pathname,
        ip: getClientIp(request),
        detail: `Removed ${existing.name}`,
      });
      if (ctx?.waitUntil) {
        ctx.waitUntil(rmPromise);
        ctx.waitUntil(rmAct);
      }
      return jsonResp({ ok: true, id: deviceId });
    }

    const body = await readJsonBody(request);
    const hasStatus = body?.status !== undefined;
    const hasName = body?.name !== undefined;
    if (!hasStatus && !hasName) {
      return jsonResp({ error: 'empty_patch', message: 'Provide name or status to update.' }, 400);
    }
    const nextStatus = hasStatus ? String(body.status || '').trim() : existing.status;
    if (nextStatus !== 'active' && nextStatus !== 'revoked') {
      return jsonResp({ error: 'invalid_status', message: 'Status must be active or revoked.' }, 400);
    }
    const nextName = hasName ? String(body.name || '').trim() : existing.name;
    if (!nextName || nextName.length > 80) {
      return jsonResp({ error: 'invalid_name', message: 'Device name must be 1-80 characters.' }, 400);
    }
    if (nextStatus === 'active' && existing.status !== 'active') {
      const account = await ensureAccount(env, auth.user.uid, auth.user.email);
      const activeRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM devices WHERE owner_id = ?1 AND status = 'active'"
      )
        .bind(auth.user.uid)
        .first();
      if (account.maxDevices > 0 && (activeRow?.cnt || 0) >= account.maxDevices) {
        return jsonResp(
          {
            error: 'device_quota_exceeded',
            plan: account.plan,
            maxDevices: account.maxDevices,
            message: `Active machine limit (${account.maxDevices}) reached on ${account.plan} plan.`,
          },
          402
        );
      }
    }
    await env.DB.prepare('UPDATE devices SET status = ?1, name = ?2 WHERE id = ?3')
      .bind(nextStatus, nextName, deviceId)
      .run();
    if (nextStatus === 'revoked') {
      await revokeDeviceTokens(env, auth.user.uid, deviceId);
      if (existing.status !== 'revoked') {
        const revokedAt = nowIso();
        const revMail = buildDeviceRevokedEmail({
          name: auth.user.displayName || auth.user.email.split('@')[0],
          deviceName: nextName,
          keyFingerprint: existing.key_fingerprint,
          action: 'revoked',
          revokedAt,
          origin: inferPublicOrigin(request),
        });
        const revPromise = sendResendEmail(env, {
          to: auth.user.email,
          ...revMail,
          idempotencyKey: `device-revoked/${deviceId}/${revokedAt}`,
          category: 'device_revoked',
          uid: auth.user.uid,
        });
        const revAct = recordAdminActivity(env, {
          category: 'device',
          action: 'device_revoked',
          status: 'warn',
          uid: auth.user.uid,
          email: auth.user.email,
          provider: existing.platform,
          path: pathname,
          ip: getClientIp(request),
          detail: `Revoked ${nextName}`,
        });
        if (ctx?.waitUntil) {
          ctx.waitUntil(revPromise);
          ctx.waitUntil(revAct);
        }
      }
    }
    return jsonResp({ id: deviceId, status: nextStatus, name: nextName });
  }

  // --- Direct CLI Password Auth Retired (Web-Only Auth Policy) ---
  if (
    method === 'POST' &&
    (pathname === '/api/v1/auth/cli-login' || pathname === '/api/v1/auth/cli-register')
  ) {
    return jsonResp(
      {
        error: 'direct_cli_auth_removed',
        message: 'Direct terminal login and signup have been removed. Run `vigill login` to sign in through your browser.',
      },
      410
    );
  }

  // --- Legacy Device-Code Approval Endpoints Removed ---
  if (
    pathname === '/api/v1/cli-auth/start' ||
    pathname === '/api/v1/cli-auth/info' ||
    pathname === '/api/v1/cli-auth/approve' ||
    pathname === '/api/v1/cli-auth/poll'
  ) {
    return jsonResp(
      {
        error: 'device_code_removed',
        message: 'Device codes have been removed. Run `vigill login` for seamless vault-bound onboarding.',
      },
      410
    );
  }

  // --- Zero-Knowledge Per-File Brain Sync Relay (`brain_files`, ADK + Ed25519 signed) ---
  if (method === 'POST' && pathname === '/api/v1/sync/push') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `sync_push:${auth.user.uid}`, 180, 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 2_000_000);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const deviceId = String(body?.deviceId || 'cli').trim().slice(0, 128);
    const files = Array.isArray(body?.files) ? body.files : null;
    if (!files || files.length === 0 || files.length > 50) {
      return jsonResp(
        { error: 'invalid_brain_files', message: 'Provide 1 to 50 encrypted brain file envelopes.' },
        400
      );
    }

    if (deviceId && deviceId !== 'cli') {
      const dev = await env.DB.prepare('SELECT owner_id, status FROM devices WHERE id = ?1')
        .bind(deviceId)
        .first();
      if (!dev || dev.owner_id !== auth.user.uid || dev.status !== 'active') {
        return jsonResp(
          { error: 'device_revoked', message: 'This device is revoked or no longer registered.' },
          403
        );
      }
      await env.DB.prepare('UPDATE devices SET last_sync_at = ?1 WHERE id = ?2')
        .bind(nowIso(), deviceId)
        .run();
      if (body?.telemetry && typeof body.telemetry === 'object') {
        try {
          await upsertDeviceTelemetry(env, auth.user.uid, deviceId, body.telemetry);
        } catch {
          // Non-fatal
        }
      }
    }

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    let currentCount = await countOwnerBundles(env, auth.user.uid);
    const hadAny = currentCount > 0;
    let latestSeq = 0;
    let pushed = 0;
    const ts = nowIso();

    for (const f of files) {
      const fileId = String(f?.fileId || '').trim().toLowerCase();
      const version = Number(f?.version ?? 0);
      const algorithm = String(f?.algorithm || '').trim();
      const nonceHex = String(f?.nonceHex || '').trim().toLowerCase();
      const ciphertextHex = String(f?.ciphertextHex || '').trim().toLowerCase();
      const contentHash = String(f?.contentHash || '').trim().toLowerCase();
      const updatedAt = String(f?.updatedAt || ts).trim().slice(0, 64);
      const deleted = f?.deleted ? 1 : 0;
      const signerPubkeyHex = String(f?.signerPubkeyHex || '').trim().toLowerCase();
      const signatureHex = String(f?.signatureHex || '').trim().toLowerCase();

      if (
        !HEX_32_RE.test(fileId) ||
        version !== 1 ||
        algorithm !== 'xchacha20poly1305' ||
        !HEX_48_RE.test(nonceHex) ||
        !ciphertextHex ||
        ciphertextHex.length > 524_288 ||
        !HEX_EVEN_RE.test(ciphertextHex) ||
        !HEX_DIGEST_RE.test(contentHash) ||
        !HEX_64_RE.test(signerPubkeyHex) ||
        !HEX_128_RE.test(signatureHex)
      ) {
        return jsonResp({ error: 'invalid_encrypted_file', message: 'Malformed encrypted brain file envelope.' }, 400);
      }

      const existing = await env.DB.prepare(
        'SELECT seq FROM brain_files WHERE owner_id = ?1 AND file_id = ?2'
      )
        .bind(auth.user.uid, fileId)
        .first();
      if (!existing && account.maxBundles > 0 && currentCount >= account.maxBundles) {
        return jsonResp(
          {
            error: 'bundle_quota_exceeded',
            plan: account.plan,
            maxBundles: account.maxBundles,
            message: `Encrypted brain file limit (${account.maxBundles}) reached on ${account.plan} plan. Compact tombstones or upgrade.`,
          },
          402
        );
      }
      const seq = await nextMonotonicSeq(env, 'brain_files', 'owner_id', auth.user.uid);
      await env.DB.prepare(
        `INSERT INTO brain_files
         (owner_id, file_id, device_id, version, algorithm, nonce_hex, ciphertext_hex, content_hash, updated_at, deleted, signer_pubkey_hex, signature_hex, seq, created_at)
         VALUES (?1, ?2, ?3, 1, 'xchacha20poly1305', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(owner_id, file_id) DO UPDATE SET
           device_id = excluded.device_id,
           version = excluded.version,
           algorithm = excluded.algorithm,
           nonce_hex = excluded.nonce_hex,
           ciphertext_hex = excluded.ciphertext_hex,
           content_hash = excluded.content_hash,
           updated_at = excluded.updated_at,
           deleted = excluded.deleted,
           signer_pubkey_hex = excluded.signer_pubkey_hex,
           signature_hex = excluded.signature_hex,
           seq = excluded.seq`
      )
        .bind(
          auth.user.uid,
          fileId,
          deviceId,
          nonceHex,
          ciphertextHex,
          contentHash,
          updatedAt,
          deleted,
          signerPubkeyHex,
          signatureHex,
          seq,
          ts
        )
        .run();
      if (!existing) currentCount += 1;
      latestSeq = Math.max(latestSeq, seq);
      pushed += 1;
    }

    await env.DB.prepare('UPDATE accounts SET bundle_count = ?1, updated_at = ?2 WHERE owner_id = ?3')
      .bind(currentCount, ts, auth.user.uid)
      .run();
    if (!hadAny && pushed > 0) {
      const firstSyncTrack = recordAnalyticsEvent(env, {
        eventName: 'first_sync_completed',
        uid: auth.user.uid,
        path: '/api/v1/sync/push',
      });
      if (ctx?.waitUntil) ctx.waitUntil(firstSyncTrack);
    }
    const peerDevices = await listActivePeerDevices(env, auth.user.uid);
    return jsonResp({ ok: true, pushed, latestSeq, peerDevices });
  }

  if (method === 'GET' && pathname === '/api/v1/sync/pull') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `sync_pull:${auth.user.uid}`, 180, 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const deviceId = String(url.searchParams.get('deviceId') || '').trim().slice(0, 128);
    let wrappedAdkJson = '';
    if (deviceId && deviceId !== 'cli') {
      const dev = await env.DB.prepare(
        'SELECT owner_id, status, wrapped_adk_json FROM devices WHERE id = ?1'
      )
        .bind(deviceId)
        .first();
      if (!dev || dev.owner_id !== auth.user.uid || dev.status !== 'active') {
        return jsonResp(
          { error: 'device_revoked', message: 'This device is revoked or no longer registered.' },
          403
        );
      }
      wrappedAdkJson = dev.wrapped_adk_json || '';
    }
    const since = Number(url.searchParams.get('since') ?? 0);
    const sinceSeq = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;
    const rawLimit = Number(url.searchParams.get('limit') ?? 100);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(250, Math.floor(rawLimit)) : 100;

    const [account, res, peerDevices] = await Promise.all([
      ensureAccount(env, auth.user.uid, auth.user.email),
      env.DB.prepare(
        `SELECT file_id, device_id, version, algorithm, nonce_hex, ciphertext_hex, content_hash, updated_at, deleted, signer_pubkey_hex, signature_hex, seq
         FROM brain_files WHERE owner_id = ?1 AND seq > ?2 ORDER BY seq ASC LIMIT ?3`
      )
        .bind(auth.user.uid, sinceSeq, limit)
        .all(),
      listActivePeerDevices(env, auth.user.uid),
    ]);
    const rows = res.results || [];
    const latestSeq = rows.reduce((max, r) => Math.max(max, Number(r.seq || 0)), sinceSeq);
    const files = rows.map((row) => ({
      fileId: row.file_id,
      version: row.version,
      algorithm: row.algorithm,
      nonceHex: row.nonce_hex,
      ciphertextHex: row.ciphertext_hex,
      contentHash: row.content_hash,
      updatedAt: row.updated_at,
      deleted: Boolean(row.deleted),
      signerPubkeyHex: row.signer_pubkey_hex,
      signatureHex: row.signature_hex,
      seq: row.seq,
      deviceId: row.device_id,
    }));
    return jsonResp({
      files,
      latestSeq,
      hasMore: rows.length === limit,
      plan: account.plan,
      peerDevices,
      wrappedAdkJson,
      recoveryAdkJson: account.recoveryAdkJson || '',
      passwordAdkJson: account.passwordAdkJson || '',
    });
  }

  if (method === 'POST' && pathname === '/api/v1/sync/wipe') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `sync_wipe:${auth.user.uid}`, 10, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    if (String(body?.confirm || '') !== 'WIPE') {
      return jsonResp({ error: 'confirmation_required', message: 'Type WIPE to confirm deleting cloud ciphertext.' }, 400);
    }
    if (body?.stepUpToken && !(await verifyStepUpToken(env, auth.user.uid, String(body.stepUpToken)))) {
      return jsonResp({ error: 'invalid_step_up_token', message: 'Security confirmation expired. Request a new code.' }, 403);
    }
    if (body?.otpCode) {
      const otpRes = await consumeOtp(env, { email: auth.user.email, purpose: 'step_up', code: String(body.otpCode) });
      if (!otpRes.ok) {
        return jsonResp({ error: otpRes.error, message: otpRes.message }, otpRes.status, otpRes.retryAfterSec ? { 'Retry-After': String(otpRes.retryAfterSec) } : null);
      }
    }
    const deleted = await countOwnerBundles(env, auth.user.uid);
    await env.DB.prepare('DELETE FROM brain_files WHERE owner_id = ?1')
      .bind(auth.user.uid)
      .run()
      .catch(() => {});
    const wipedAt = nowIso();
    if (body?.resetKey === true) {
      await env.DB.prepare(
        "UPDATE accounts SET bundle_count = 0, recovery_adk_json = '', password_adk_json = '', updated_at = ?1 WHERE owner_id = ?2"
      )
        .bind(wipedAt, auth.user.uid)
        .run();
      await env.DB.prepare("UPDATE devices SET wrapped_adk_json = '' WHERE owner_id = ?1")
        .bind(auth.user.uid)
        .run();
    } else {
      await env.DB.prepare('UPDATE accounts SET bundle_count = 0, updated_at = ?1 WHERE owner_id = ?2')
        .bind(wipedAt, auth.user.uid)
        .run();
    }
    const wipeMail = buildCloudWipedEmail({
      name: auth.user.displayName || auth.user.email.split('@')[0],
      deletedCount: deleted,
      wipedAt,
      origin: inferPublicOrigin(request),
    });
    const wipePromise = sendResendEmail(env, {
      to: auth.user.email,
      ...wipeMail,
      idempotencyKey: `cloud-wiped/${auth.user.uid}/${wipedAt}`,
    });
    if (ctx?.waitUntil) ctx.waitUntil(wipePromise);
    return jsonResp({ ok: true, deleted });
  }

  if (method === 'POST' && pathname === '/api/v1/sync/compact') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `sync_compact:${auth.user.uid}`, 10, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 8192);
    const keepLatestRaw = body?.keepLatest;
    const before = await countOwnerBundles(env, auth.user.uid);

    // Compact deleted tombstones first; optionally keep newest N rows when keepLatest is passed.
    await env.DB.prepare('DELETE FROM brain_files WHERE owner_id = ?1 AND deleted = 1')
      .bind(auth.user.uid)
      .run()
      .catch(() => {});
    if (keepLatestRaw !== undefined && keepLatestRaw !== null) {
      const keepCount = Math.min(100000, Math.max(1, Math.floor(Number(keepLatestRaw) || 1000)));
      await env.DB.prepare(
        `DELETE FROM brain_files
         WHERE owner_id = ?1
           AND file_id NOT IN (
             SELECT file_id FROM brain_files
             WHERE owner_id = ?1
             ORDER BY seq DESC
             LIMIT ?2
           )`
      )
        .bind(auth.user.uid, keepCount)
        .run()
        .catch(() => {});
    }

    const remaining = await countOwnerBundles(env, auth.user.uid);
    const deleted = Math.max(0, before - remaining);
    await ensureAccount(env, auth.user.uid, auth.user.email);
    await env.DB.prepare('UPDATE accounts SET bundle_count = ?1, updated_at = ?2 WHERE owner_id = ?3')
      .bind(remaining, nowIso(), auth.user.uid)
      .run();
    return jsonResp({ ok: true, deleted, remaining });
  }

  // --- Organizations, RBAC Keyrings & Shared Repo Vaults (gated via ENABLE_TEAMS=true) ---
  if (pathname.startsWith('/api/v1/orgs')) {
    if (!isTeamsEnabled(env)) {
      return jsonResp(
        { error: 'teams_disabled', message: 'Team workspaces are not currently available.' },
        404
      );
    }
    const orgIp = getClientIp(request);
    const orgRl = await checkRateLimit(env, `orgs:${orgIp}`, 120, 60 * 1000);
    if (orgRl.limited) return rateLimitResp(orgRl);
  }
  if (method === 'GET' && pathname === '/api/v1/orgs') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const res = await env.DB.prepare(
      `SELECT o.*, m.role AS my_role
       FROM org_members m
       JOIN orgs o ON o.org_id = m.org_id
       WHERE m.status = 'active' AND m.uid = ?1
       ORDER BY o.created_at DESC`
    )
      .bind(auth.user.uid)
      .all();

    const seen = new Set();
    const orgs = [];
    for (const r of res.results || []) {
      if (seen.has(r.org_id)) continue;
      seen.add(r.org_id);
      orgs.push({
        id: r.org_id,
        orgId: r.org_id,
        name: r.name,
        slug: r.slug,
        ownerId: r.owner_id,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        myRole: r.my_role,
      });
    }
    return jsonResp({ orgs });
  }

  if (method === 'POST' && pathname === '/api/v1/orgs') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    const teamCheck = await requireTeamPlan(env, auth.user.uid, auth.user.email);
    if (teamCheck.error) return teamCheck.error;
    const body = await readJsonBody(request, 32768);
    const name = String(body?.name || '').trim();
    const ed25519PubkeyHex = String(body?.ed25519PubkeyHex || '').trim().toLowerCase();
    const x25519PubkeyHex = String(body?.x25519PubkeyHex || '').trim().toLowerCase();
    const keyFingerprint = String(body?.keyFingerprint || '').trim().toLowerCase();

    if (!name || name.length > 64) {
      return jsonResp({ error: 'invalid_org_name', message: 'Organization name must be 1-64 characters.' }, 400);
    }
    if (ed25519PubkeyHex && !HEX_64_RE.test(ed25519PubkeyHex)) {
      return jsonResp({ error: 'invalid_ed25519_pubkey', message: 'Ed25519 public key must be 64 lowercase hex characters.' }, 400);
    }
    if (x25519PubkeyHex && !HEX_64_RE.test(x25519PubkeyHex)) {
      return jsonResp({ error: 'invalid_x25519_pubkey', message: 'X25519 public key must be 64 lowercase hex characters.' }, 400);
    }
    if (keyFingerprint && !HEX_16_RE.test(keyFingerprint)) {
      return jsonResp({ error: 'invalid_key_fingerprint', message: 'Key fingerprint must be 16 lowercase hex characters.' }, 400);
    }

    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32) || 'team';
    const orgId = `${slug}-${randomHex(4)}`;
    const ts = nowIso();
    const memberEmail = String(auth.user.email || '').trim().toLowerCase();

    await env.DB.prepare(
      'INSERT INTO orgs (org_id, name, slug, owner_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)'
    )
      .bind(orgId, name, slug, auth.user.uid, ts)
      .run();

    await env.DB.prepare(
      `INSERT INTO org_members
       (id, org_id, uid, email, display_name, role, ed25519_pubkey_hex, x25519_pubkey_hex, key_fingerprint, status, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 'owner', ?6, ?7, ?8, 'active', ?9, ?9)`
    )
      .bind(
        `${orgId}_${auth.user.uid}`,
        orgId,
        auth.user.uid,
        memberEmail,
        memberEmail.split('@')[0] || 'Owner',
        ed25519PubkeyHex,
        x25519PubkeyHex,
        keyFingerprint,
        ts
      )
      .run();

    await recordOrgAudit(env, orgId, auth.user, 'org_created', name, `Created team vault organization (${orgId})`);

    return jsonResp(
      { id: orgId, orgId, name, slug, ownerId: auth.user.uid, createdAt: ts, updatedAt: ts, myRole: 'owner' },
      201
    );
  }

  const orgDetailsMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/details$/);
  if (method === 'GET' && orgDetailsMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(orgDetailsMatch[1]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership) return jsonResp({ error: 'org_access_denied' }, 403);

    const orgRow = await env.DB.prepare('SELECT * FROM orgs WHERE org_id = ?1').bind(orgId).first();
    if (!orgRow) return jsonResp({ error: 'org_not_found' }, 404);

    const [vaultsRes, ciRes] = await Promise.all([
      env.DB.prepare('SELECT * FROM repo_vaults WHERE org_id = ?1 ORDER BY created_at DESC')
        .bind(orgId)
        .all(),
      env.DB.prepare('SELECT * FROM ci_events WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 25')
        .bind(orgId)
        .all(),
    ]);

    const origin = inferPublicOrigin(request);
    const vaults = (vaultsRes.results || []).map((v) => ({
      id: v.vault_id,
      orgId: v.org_id,
      repoSlug: v.repo_slug,
      bundleCount: v.bundle_count || 0,
      createdAt: v.created_at,
      webhookUrl: `${origin}/api/v1/webhooks/github/${v.vault_id}`,
    }));
    const ciEvents = (ciRes.results || []).map((c) => ({
      id: c.id,
      orgId: c.org_id,
      vaultId: c.vault_id,
      repoSlug: c.repo_slug,
      kind: c.kind,
      branch: c.branch,
      headSha: c.head_sha,
      title: c.title,
      summary: c.summary,
      author: c.author,
      url: c.url,
      createdAt: c.created_at,
    }));

    let auditEvents = [];
    try {
      const auditRes = await env.DB.prepare(
        'SELECT * FROM org_audit_events WHERE org_id = ?1 ORDER BY created_at DESC LIMIT 40'
      )
        .bind(orgId)
        .all();
      auditEvents = (auditRes.results || []).map((a) => ({
        id: a.id,
        orgId: a.org_id,
        actorUid: a.actor_uid,
        actorEmail: a.actor_email,
        action: a.action,
        target: a.target,
        detail: a.detail,
        createdAt: a.created_at,
      }));
    } catch {
      auditEvents = [];
    }

    return jsonResp({
      org: {
        id: orgRow.org_id,
        orgId: orgRow.org_id,
        name: orgRow.name,
        slug: orgRow.slug,
        ownerId: orgRow.owner_id,
        createdAt: orgRow.created_at,
        updatedAt: orgRow.updated_at,
      },
      myRole: membership.data.role,
      members: membership.allRows,
      vaults,
      ciEvents,
      auditEvents,
    });
  }

  const orgMembersMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/members$/);
  if (method === 'POST' && orgMembersMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(orgMembersMatch[1]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return jsonResp({ error: 'rbac_denied', message: 'Only organization owners and admins can invite members.' }, 403);
    }
    const orgPlan = await requireOrgTeamPlan(env, orgId, auth.user.uid);
    if (orgPlan.error) return orgPlan.error;

    const body = await readJsonBody(request);
    const email = String(body?.email || '').trim().toLowerCase();
    const displayName = String(body?.displayName || '').trim().slice(0, 80);
    const role = String(body?.role || 'member').trim().toLowerCase();
    const ed25519PubkeyHex = String(body?.ed25519PubkeyHex || '').trim().toLowerCase();
    const x25519PubkeyHex = String(body?.x25519PubkeyHex || '').trim().toLowerCase();
    const keyFingerprint = String(body?.keyFingerprint || '').trim().toLowerCase();

    if (!EMAIL_RE.test(email) || email.length > 254) {
      return jsonResp({ error: 'invalid_email', message: 'Enter a valid teammate email address.' }, 400);
    }
    if (role !== 'admin' && role !== 'member') {
      return jsonResp({ error: 'invalid_role', message: 'Role must be admin or member.' }, 400);
    }
    const anyKeyProvided = Boolean(ed25519PubkeyHex || x25519PubkeyHex || keyFingerprint);
    if (anyKeyProvided) {
      if (!HEX_64_RE.test(ed25519PubkeyHex)) {
        return jsonResp({ error: 'invalid_ed25519_pubkey', message: 'Ed25519 public key must be 64 lowercase hex characters (run vigill team identity).' }, 400);
      }
      if (!HEX_64_RE.test(x25519PubkeyHex)) {
        return jsonResp({ error: 'invalid_x25519_pubkey', message: 'X25519 public key must be 64 lowercase hex characters (run vigill team identity).' }, 400);
      }
      if (!HEX_16_RE.test(keyFingerprint)) {
        return jsonResp({ error: 'invalid_key_fingerprint', message: 'Key fingerprint must be 16 lowercase hex characters.' }, 400);
      }
    }

    const emailHash = (await sha256Hex(email)).slice(0, 16);
    const memberId = `${orgId}_${emailHash}`;
    const existingMember = await env.DB.prepare('SELECT role FROM org_members WHERE id = ?1')
      .bind(memberId)
      .first();
    if (!existingMember) {
      const seatCount = membership.allRows.filter((m) => m.status !== 'revoked').length;
      if (seatCount >= PLAN_LIMITS.team.maxDevices) {
        return jsonResp(
          {
            error: 'seat_quota_exceeded',
            plan: orgPlan.account.plan,
            maxSeats: PLAN_LIMITS.team.maxDevices,
            message: `Organization seat limit (${PLAN_LIMITS.team.maxDevices}) reached. Revoke an unused member first.`,
          },
          402
        );
      }
    }
    if (existingMember) {
      if (existingMember.role === 'owner') {
        return jsonResp({ error: 'cannot_modify_owner', message: 'Organization owner cannot be overwritten.' }, 403);
      }
      if (existingMember.role === 'admin' && membership.data.role !== 'owner') {
        return jsonResp({ error: 'owner_required', message: 'Only an organization owner can modify admins.' }, 403);
      }
    }
    const existingUser = await env.DB.prepare('SELECT uid FROM users WHERE email = ?1')
      .bind(email)
      .first();
    const linkedUid = existingUser ? existingUser.uid : '';
    const memberStatus = anyKeyProvided && linkedUid ? 'active' : 'pending_keys';
    const ts = nowIso();
    const name = displayName || email.split('@')[0];

    await env.DB.prepare(
      `INSERT OR REPLACE INTO org_members
       (id, org_id, uid, email, display_name, role, ed25519_pubkey_hex, x25519_pubkey_hex, key_fingerprint, status, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)`
    )
      .bind(memberId, orgId, linkedUid, email, name, role, ed25519PubkeyHex, x25519PubkeyHex, keyFingerprint, memberStatus, ts)
      .run();

    await recordOrgAudit(
      env,
      orgId,
      auth.user,
      'member_invited',
      email,
      anyKeyProvided && linkedUid ? `Role ${role} with key ${keyFingerprint}` : `Role ${role} (awaiting user/keys)`
    );

    const orgRow = await env.DB.prepare('SELECT name FROM orgs WHERE org_id = ?1').bind(orgId).first();
    const orgName = String(orgRow?.name || orgId).trim();
    const inviteOrigin = inferPublicOrigin(request);
    const inviteMail = buildTeamInviteEmail({
      inviteeName: name,
      inviterEmail: auth.user.email,
      orgName,
      role,
      origin: inviteOrigin,
    });
    const invitePromise = sendResendEmail(env, {
      to: email,
      replyTo: auth.user.email,
      ...inviteMail,
      idempotencyKey: `invite/${orgId}/${memberId}/${ts}`,
    });
    if (ctx?.waitUntil) ctx.waitUntil(invitePromise);

    return jsonResp(
      {
        id: memberId,
        orgId,
        uid: linkedUid,
        email,
        displayName: name,
        role,
        ed25519PubkeyHex,
        x25519PubkeyHex,
        keyFingerprint,
        status: memberStatus,
        createdAt: ts,
        updatedAt: ts,
      },
      201
    );
  }

  const orgMemberPatchMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/members\/([^/]+)$/);
  if (method === 'PATCH' && orgMemberPatchMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(orgMemberPatchMatch[1]).trim();
    const memberId = decodeURIComponent(orgMemberPatchMatch[2]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return jsonResp({ error: 'rbac_denied', message: 'Only organization owners and admins can manage members.' }, 403);
    }
    const orgPlan = await requireOrgTeamPlan(env, orgId, auth.user.uid);
    if (orgPlan.error) return orgPlan.error;

    const target = await env.DB.prepare('SELECT * FROM org_members WHERE id = ?1').bind(memberId).first();
    if (!target || target.org_id !== orgId) return jsonResp({ error: 'member_not_found' }, 404);
    if (target.role === 'owner') {
      return jsonResp({ error: 'cannot_modify_owner', message: 'Organization owner cannot be revoked.' }, 403);
    }
    if (target.role === 'admin' && membership.data.role !== 'owner') {
      return jsonResp({ error: 'owner_required', message: 'Only an organization owner can modify admins.' }, 403);
    }

    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const nextStatus = body?.status ? String(body.status).trim() : target.status;
    const nextRole = body?.role ? String(body.role).trim() : target.role;
    if (nextStatus !== 'active' && nextStatus !== 'revoked' && nextStatus !== target.status) {
      return jsonResp({ error: 'invalid_status', message: 'Status must be active or revoked.' }, 400);
    }
    if (nextStatus === 'active' && (!target.ed25519_pubkey_hex || !target.x25519_pubkey_hex)) {
      return jsonResp({ error: 'missing_keys', message: 'Attach teammate public keys before activating.' }, 400);
    }
    if (nextRole !== 'admin' && nextRole !== 'member') return jsonResp({ error: 'invalid_role', message: 'Role must be admin or member.' }, 400);

    const ts = nowIso();
    await env.DB.prepare('UPDATE org_members SET status = ?1, role = ?2, updated_at = ?3 WHERE id = ?4')
      .bind(nextStatus, nextRole, ts, memberId)
      .run();
    await recordOrgAudit(
      env,
      orgId,
      auth.user,
      'member_updated',
      target.email,
      `Status ${nextStatus}, role ${nextRole}`
    );
    return jsonResp({ id: memberId, status: nextStatus, role: nextRole, updatedAt: ts });
  }

  const orgVaultsMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/vaults$/);
  if (method === 'POST' && orgVaultsMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(orgVaultsMatch[1]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return jsonResp({ error: 'rbac_denied', message: 'Only owners and admins can create repository vaults.' }, 403);
    }
    const orgPlan = await requireOrgTeamPlan(env, orgId, auth.user.uid);
    if (orgPlan.error) return orgPlan.error;
    const body = await readJsonBody(request);
    const repoSlug = String(body?.repoSlug || '').trim();
    if (!REPO_SLUG_RE.test(repoSlug)) {
      return jsonResp({ error: 'invalid_repo_slug', message: 'Repository must use owner/repo format (e.g. acme/payments).' }, 400);
    }
    const vaultId = `v_${randomHex(6)}`;
    const webhookSecret = `vigill_whsec_${randomHex(20)}`;
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO repo_vaults (vault_id, org_id, repo_slug, webhook_secret, bundle_count, created_by, created_at)
       VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)`
    )
      .bind(vaultId, orgId, repoSlug, webhookSecret, auth.user.uid, ts)
      .run();

    await recordOrgAudit(env, orgId, auth.user, 'vault_created', repoSlug, `Vault ${vaultId} initialized`);

    return jsonResp(
      {
        id: vaultId,
        orgId,
        repoSlug,
        bundleCount: 0,
        createdAt: ts,
        webhookUrl: `${inferPublicOrigin(request)}/api/v1/webhooks/github/${vaultId}`,
        webhookSecret,
      },
      201
    );
  }

  const orgVaultItemMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/vaults\/([^/]+)$/);
  if (method === 'DELETE' && orgVaultItemMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(orgVaultItemMatch[1]).trim();
    const vaultId = decodeURIComponent(orgVaultItemMatch[2]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return jsonResp({ error: 'rbac_denied', message: 'Only owners and admins can delete repository vaults.' }, 403);
    }
    const orgPlan = await requireOrgTeamPlan(env, orgId, auth.user.uid);
    if (orgPlan.error) return orgPlan.error;
    const vault = await env.DB.prepare('SELECT * FROM repo_vaults WHERE vault_id = ?1 AND org_id = ?2')
      .bind(vaultId, orgId)
      .first();
    if (!vault) {
      return jsonResp({ error: 'vault_not_found', message: 'Vault not found.' }, 404);
    }
    await env.DB.prepare('DELETE FROM team_sync_deltas WHERE vault_id = ?1 AND org_id = ?2')
      .bind(vaultId, orgId)
      .run();
    await env.DB.prepare('DELETE FROM ci_events WHERE vault_id = ?1 AND org_id = ?2')
      .bind(vaultId, orgId)
      .run();
    await env.DB.prepare('DELETE FROM repo_vaults WHERE vault_id = ?1 AND org_id = ?2')
      .bind(vaultId, orgId)
      .run();
    await recordOrgAudit(
      env,
      orgId,
      auth.user,
      'vault_deleted',
      vault.repo_slug,
      `Vault ${vaultId} and encrypted bundles deleted`
    );
    return jsonResp({ ok: true, deletedVaultId: vaultId, repoSlug: vault.repo_slug });
  }

  const vaultTestMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/vaults\/([^/]+)\/test-webhook$/);
  if (method === 'POST' && vaultTestMatch) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(vaultTestMatch[1]).trim();
    const vaultId = decodeURIComponent(vaultTestMatch[2]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return jsonResp({ error: 'rbac_denied', message: 'Only owners and admins can send test webhook events.' }, 403);
    }
    const orgPlan = await requireOrgTeamPlan(env, orgId, auth.user.uid);
    if (orgPlan.error) return orgPlan.error;
    const vault = await env.DB.prepare('SELECT * FROM repo_vaults WHERE vault_id = ?1 AND org_id = ?2')
      .bind(vaultId, orgId)
      .first();
    if (!vault) return jsonResp({ error: 'vault_not_found' }, 404);
    const id = `ci_${randomHex(8)}`;
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO ci_events (id, org_id, vault_id, repo_slug, kind, branch, head_sha, title, summary, author, url, created_at)
       VALUES (?1, ?2, ?3, ?4, 'test_ping', 'main', 'synthetic', 'Synthetic test signal (dashboard check)', 'Recorded directly from Vigill Cloud console without calling GitHub.', ?5, '', ?6)`
    )
      .bind(id, orgId, vaultId, vault.repo_slug, auth.user.email || 'admin', ts)
      .run();
    await recordOrgAudit(env, orgId, auth.user, 'webhook_tested', vault.repo_slug, 'Synthetic verification signal emitted');
    return jsonResp({ ok: true, id, createdAt: ts }, 201);
  }

  const teamSyncMatch = pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/vaults\/([^/]+)\/sync$/);
  if (teamSyncMatch && (method === 'POST' || method === 'GET')) {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const orgId = decodeURIComponent(teamSyncMatch[1]).trim();
    const vaultId = decodeURIComponent(teamSyncMatch[2]).trim();
    const membership = await findActiveOrgMembership(env, orgId, auth.user);
    if (!membership) return jsonResp({ error: 'org_access_denied' }, 403);

    if (method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0);
      const sinceSeq = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;
      const rawLimit = Number(url.searchParams.get('limit') ?? 100);
      const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(250, Math.floor(rawLimit)) : 100;
      const res = await env.DB.prepare(
        'SELECT * FROM team_sync_deltas WHERE vault_id = ?1 AND org_id = ?2 AND seq > ?3 ORDER BY seq ASC LIMIT ?4'
      )
        .bind(vaultId, orgId, sinceSeq, limit)
        .all();
      const rows = res.results || [];
      const latestSeq = rows.reduce((max, r) => Math.max(max, r.seq), sinceSeq);
      return jsonResp({
        latestSeq,
        hasMore: rows.length === limit,
        bundles: rows.map((r) => ({
          bundleDigest: r.bundle_digest,
          seq: r.seq,
          eventCount: r.event_count,
          bundle: {
            version: r.version,
            algorithm: r.algorithm,
            vault_id: r.vault_id,
            sender_fingerprint: r.sender_fingerprint,
            nonce_hex: r.nonce_hex,
            ciphertext_hex: r.ciphertext_hex,
            recipients: JSON.parse(r.recipients_json || '[]'),
          },
        })),
      });
    }

    const vault = await env.DB.prepare('SELECT * FROM repo_vaults WHERE vault_id = ?1').bind(vaultId).first();
    if (!vault || vault.org_id !== orgId) return jsonResp({ error: 'vault_not_found' }, 404);
    const orgPlan = await requireOrgTeamPlan(env, orgId, auth.user.uid);
    if (orgPlan.error) return orgPlan.error;

    const body = await readJsonBody(request, 1_200_000);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const bundle = body?.bundle;
    const bundleDigest = String(body?.bundleDigest || '').trim().toLowerCase();
    const eventCount = Number(body?.eventCount ?? 0);
    const activeMemberFps = new Set(
      membership.allRows
        .filter((m) => m.status === 'active' && m.keyFingerprint)
        .map((m) => m.keyFingerprint.toLowerCase())
    );
    const validRecipients =
      Array.isArray(bundle?.recipients) &&
      bundle.recipients.length > 0 &&
      bundle.recipients.length <= 100 &&
      bundle.recipients.every(
        (r) =>
          r &&
          HEX_16_RE.test(String(r.recipient_fingerprint || '')) &&
          activeMemberFps.has(String(r.recipient_fingerprint).toLowerCase()) &&
          HEX_64_RE.test(String(r.ephemeral_x25519_pubkey_hex || '')) &&
          HEX_48_RE.test(String(r.nonce_hex || '')) &&
          typeof r.wrapped_dek_hex === 'string' &&
          r.wrapped_dek_hex.length >= 64 &&
          r.wrapped_dek_hex.length <= 256 &&
          HEX_EVEN_RE.test(r.wrapped_dek_hex)
      );
    if (
      !bundle ||
      bundle.version !== 2 ||
      bundle.algorithm !== 'x25519-xchacha20poly1305' ||
      !HEX_16_RE.test(String(bundle.sender_fingerprint || '')) ||
      (membership.data.keyFingerprint &&
        String(bundle.sender_fingerprint).toLowerCase() !== membership.data.keyFingerprint.toLowerCase()) ||
      !HEX_48_RE.test(String(bundle.nonce_hex || '')) ||
      typeof bundle.ciphertext_hex !== 'string' ||
      bundle.ciphertext_hex.length === 0 ||
      bundle.ciphertext_hex.length > 900000 ||
      !HEX_EVEN_RE.test(bundle.ciphertext_hex) ||
      !validRecipients ||
      !HEX_DIGEST_RE.test(bundleDigest)
    ) {
      return jsonResp({ error: 'invalid_team_bundle' }, 400);
    }

    const orgRow = await env.DB.prepare('SELECT owner_id FROM orgs WHERE org_id = ?1').bind(orgId).first();
    const ownerAcct = await ensureAccount(env, orgRow?.owner_id || auth.user.uid, '');
    const teamCountRow = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM team_sync_deltas WHERE org_id = ?1'
    )
      .bind(orgId)
      .first();
    if (ownerAcct.maxBundles > 0 && (teamCountRow?.cnt || 0) >= ownerAcct.maxBundles) {
      return jsonResp(
        {
          error: 'bundle_quota_exceeded',
          plan: ownerAcct.plan,
          maxBundles: ownerAcct.maxBundles,
          message: `Team encrypted bundle limit (${ownerAcct.maxBundles}) reached.`,
        },
        402
      );
    }

    const docId = `${vaultId}_${bundleDigest}`;
    const existing = await env.DB.prepare('SELECT seq FROM team_sync_deltas WHERE doc_id = ?1')
      .bind(docId)
      .first();
    if (existing) {
      return jsonResp({ ok: true, duplicate: true, seq: existing.seq });
    }

    const seq = await nextMonotonicSeq(env, 'team_sync_deltas', 'vault_id', vaultId);
    await env.DB.prepare(
      `INSERT INTO team_sync_deltas
       (doc_id, org_id, vault_id, bundle_digest, sender_uid, sender_fingerprint, version, algorithm, nonce_hex, ciphertext_hex, recipients_json, event_count, seq, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 2, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`
    )
      .bind(
        docId,
        orgId,
        vaultId,
        bundleDigest,
        auth.user.uid,
        bundle.sender_fingerprint,
        bundle.algorithm,
        bundle.nonce_hex,
        bundle.ciphertext_hex,
        JSON.stringify(bundle.recipients),
        Math.max(0, Math.floor(eventCount)),
        seq,
        nowIso()
      )
      .run();
    await env.DB.prepare('UPDATE repo_vaults SET bundle_count = bundle_count + 1 WHERE vault_id = ?1')
      .bind(vaultId)
      .run();
    return jsonResp({ ok: true, seq, bundleDigest }, 201);
  }

  // --- GitHub CI Webhook Bot ---
  const ghMatch = pathname.match(/^\/api\/v1\/webhooks\/github\/([^/]+)$/);
  if (method === 'POST' && ghMatch) {
    const vaultId = decodeURIComponent(ghMatch[1]).trim();
    const ghIp = getClientIp(request);
    const ghRl = await checkRateLimit(env, `gh:${vaultId}:${ghIp}`, 120, 60 * 1000);
    if (ghRl.limited) {
      return rateLimitResp(ghRl, 'Too many webhook events.');
    }
    const vault = await env.DB.prepare('SELECT * FROM repo_vaults WHERE vault_id = ?1').bind(vaultId).first();
    if (!vault) return jsonResp({ error: 'vault_not_found' }, 404);

    const ghCl = Number(request.headers.get('Content-Length') || 0);
    if (ghCl > 512 * 1024) return jsonResp({ error: 'payload_too_large' }, 413);
    const rawBytes = new Uint8Array(await request.arrayBuffer());
    if (rawBytes.byteLength > 512 * 1024) return jsonResp({ error: 'payload_too_large' }, 413);
    const sigHeader = request.headers.get('X-Hub-Signature-256') || '';
    const expectedSig = 'sha256=' + (await hmacSha256Hex(vault.webhook_secret, rawBytes));
    if (!timingSafeEqualStr(sigHeader, expectedSig)) {
      return jsonResp({ error: 'invalid_webhook_signature' }, 401);
    }

    const eventType = request.headers.get('X-GitHub-Event') || 'unknown';
    if (eventType === 'ping') {
      return jsonResp({ ok: true, pong: true, repoSlug: vault.repo_slug });
    }

    let body = {};
    try {
      body = JSON.parse(dec.decode(rawBytes));
    } catch {
      body = {};
    }
    const ts = nowIso();
    if (eventType === 'pull_request' && body?.action === 'closed' && body?.pull_request?.merged) {
      const pr = body.pull_request;
      const id = `ci_${randomHex(10)}`;
      await env.DB.prepare(
        `INSERT INTO ci_events (id, org_id, vault_id, repo_slug, kind, branch, head_sha, title, summary, author, url, created_at)
         VALUES (?1, ?2, ?3, ?4, 'pr_merged', ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
      )
        .bind(
          id,
          vault.org_id,
          vaultId,
          vault.repo_slug,
          String(pr.base?.ref || 'main').slice(0, 80),
          String(pr.merge_commit_sha || pr.head?.sha || '').slice(0, 40),
          `PR #${pr.number}: ${String(pr.title || '').slice(0, 140)}`,
          String(pr.body || 'Merged pull request without body summary.').slice(0, 600),
          String(pr.user?.login || 'github-bot').slice(0, 64),
          String(pr.html_url || '').slice(0, 256),
          ts
        )
        .run();
      return jsonResp({ ok: true, eventId: id, kind: 'pr_merged' }, 201);
    }

    if (
      (eventType === 'workflow_run' && body?.workflow_run?.conclusion === 'failure') ||
      (eventType === 'check_run' && body?.check_run?.conclusion === 'failure')
    ) {
      const run = body.workflow_run || body.check_run;
      const id = `ci_${randomHex(10)}`;
      await env.DB.prepare(
        `INSERT INTO ci_events (id, org_id, vault_id, repo_slug, kind, branch, head_sha, title, summary, author, url, created_at)
         VALUES (?1, ?2, ?3, ?4, 'ci_dead_end', ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
      )
        .bind(
          id,
          vault.org_id,
          vaultId,
          vault.repo_slug,
          String(run.head_branch || run.check_suite?.head_branch || 'main').slice(0, 80),
          String(run.head_sha || '').slice(0, 40),
          `CI failure: ${String(run.name || 'workflow').slice(0, 120)}`,
          String(run.output?.summary || run.conclusion || 'Workflow failed on commit.').slice(0, 600),
          String(run.actor?.login || 'github-actions').slice(0, 64),
          String(run.html_url || '').slice(0, 256),
          ts
        )
        .run();
      return jsonResp({ ok: true, eventId: id, kind: 'ci_dead_end' }, 201);
    }

    return jsonResp({ ok: true, ignored: true, eventType });
  }

  // --- Billing & Polar.sh (Merchant of Record) ---
  if (method === 'GET' && pathname === '/api/v1/billing/plans') {
    const billingConfigured = Boolean(
      String(env.POLAR_ACCESS_TOKEN || '').trim() &&
        (getPolarProductId(env, 'pro', 'monthly') ||
          getPolarProductId(env, 'pro', 'yearly') ||
          getPolarProductId(env, 'plus', 'monthly') ||
          getPolarProductId(env, 'plus', 'yearly'))
    );
    return jsonResp({
      plans: PLAN_CATALOG,
      billingProvider: 'polar',
      billingConfigured,
      billingEnvironment: getPolarEnvironment(env),
    });
  }

  if (method === 'GET' && pathname === '/api/v1/billing/status') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `billing:${auth.user.uid}`, 30, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const [activeRow, reqRes, eventsRes] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM devices WHERE owner_id = ?1 AND status = 'active'")
        .bind(auth.user.uid)
        .first(),
      env.DB.prepare('SELECT * FROM upgrade_requests WHERE owner_id = ?1 ORDER BY created_at DESC LIMIT 5')
        .bind(auth.user.uid)
        .all(),
      env.DB.prepare('SELECT * FROM billing_events WHERE owner_id = ?1 ORDER BY created_at DESC LIMIT 10')
        .bind(auth.user.uid)
        .all(),
    ]);
    const billingConfigured = Boolean(
      String(env.POLAR_ACCESS_TOKEN || '').trim() &&
        (getPolarProductId(env, 'pro', 'monthly') ||
          getPolarProductId(env, 'pro', 'yearly') ||
          getPolarProductId(env, 'plus', 'monthly') ||
          getPolarProductId(env, 'plus', 'yearly'))
    );

    return jsonResp({
      plan: account.plan || 'free',
      maxDevices: account.maxDevices ?? PLAN_LIMITS.free.maxDevices,
      activeDevices: activeRow?.cnt || 0,
      maxBundles: account.maxBundles ?? PLAN_LIMITS.free.maxBundles,
      bundleCount: account.bundleCount ?? 0,
      subscriptionStatus: account.subscriptionStatus || (account.plan === 'free' ? 'free' : 'active'),
      billingProvider: 'polar',
      hasBillingCustomer: Boolean(account.polarCustomerId || account.polarSubscriptionId),
      billingConfigured,
      billingEnvironment: getPolarEnvironment(env),
      plans: PLAN_CATALOG,
      upgradeRequests: (reqRes.results || []).map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        email: r.email,
        requestedPlan: r.requested_plan,
        interval: r.interval,
        status: r.status,
        createdAt: r.created_at,
      })),
      billingEvents: (eventsRes.results || []).map((e) => ({
        id: e.id,
        ownerId: e.owner_id,
        eventType: e.event_type,
        plan: e.plan,
        amountCents: e.amount_cents,
        currency: e.currency,
        createdAt: e.created_at,
      })),
    });
  }

  if (method === 'POST' && pathname === '/api/v1/billing/checkout') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `billing:${auth.user.uid}`, 30, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const unverified = await requireVerifiedEmail(auth, env);
    if (unverified) return unverified;
    const body = await readJsonBody(request, 32768);
    const plan = String(body?.plan || '').trim().toLowerCase();
    const interval = String(body?.interval || 'monthly').trim().toLowerCase();
    const allowedTeamCheckout = plan === 'team' && isTeamsEnabled(env);
    if (plan !== 'pro' && plan !== 'plus' && !allowedTeamCheckout) {
      return jsonResp({ error: 'invalid_plan', message: 'Choose Pro or Plus plan.' }, 400);
    }
    if (interval !== 'monthly' && interval !== 'yearly') {
      return jsonResp({ error: 'invalid_interval', message: 'Choose monthly or yearly billing.' }, 400);
    }

    const polarToken = String(env.POLAR_ACCESS_TOKEN || '').trim();
    const productId = getPolarProductId(env, plan, interval);

    if (polarToken && productId) {
      const origin = inferPublicOrigin(request);
      const customerIp =
        request.headers.get('cf-connecting-ip') ||
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        undefined;
      const payload = {
        products: [productId],
        external_customer_id: auth.user.uid,
        customer_email: auth.user.email || undefined,
        customer_name: auth.user.displayName || undefined,
        customer_ip_address: customerIp,
        success_url: `${origin}/app/billing?checkout=success&checkout_id={CHECKOUT_ID}`,
        return_url: `${origin}/app/billing?checkout=cancelled`,
        metadata: {
          uid: auth.user.uid,
          plan,
          interval,
        },
      };
      if (plan === 'team' && body?.seats !== undefined && body?.seats !== null) {
        const seatsNum = Number(body.seats);
        if (Number.isInteger(seatsNum) && seatsNum >= 1 && seatsNum <= 100) {
          payload.seats = seatsNum;
        }
      }
      const polarRes = await fetch(`${getPolarApiBase(env)}/v1/checkouts/`, {
        method: 'POST',
        headers: polarHeaders(env),
        body: JSON.stringify(payload),
      });
      const session = await polarRes.json().catch(() => ({}));
      if (!polarRes.ok || !session.url) {
        return jsonResp(
          {
            error: 'polar_checkout_failed',
            message: formatPolarError(session, 'Could not initialize Polar checkout session.'),
          },
          502
        );
      }
      return jsonResp({ mode: 'polar', url: session.url, checkoutId: session.id });
    }

    const id = `upg_${randomHex(10)}`;
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO upgrade_requests (id, owner_id, email, requested_plan, interval, status, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 'requested', ?6)`
    )
      .bind(id, auth.user.uid, auth.user.email || '', plan, interval, ts)
      .run();
    const record = {
      id,
      ownerId: auth.user.uid,
      email: auth.user.email || '',
      requestedPlan: plan,
      interval,
      status: 'requested',
      createdAt: ts,
    };
    return jsonResp(
      {
        mode: 'early_access',
        ok: true,
        requestId: id,
        request: record,
        message: `Your ${plan.toUpperCase()} (${interval}) upgrade request is recorded. We will activate your workspace and email you directly.`,
      },
      201
    );
  }

  if (method === 'POST' && pathname === '/api/v1/billing/portal') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `billing:${auth.user.uid}`, 30, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const polarToken = String(env.POLAR_ACCESS_TOKEN || '').trim();
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    if (!polarToken || (!account.polarCustomerId && !account.polarSubscriptionId && account.plan === 'free')) {
      return jsonResp(
        { error: 'portal_unavailable', message: 'Billing portal is available after your first paid subscription invoice.' },
        400
      );
    }
    const origin = inferPublicOrigin(request);
    const body = account.polarCustomerId
      ? { customer_id: account.polarCustomerId, return_url: `${origin}/app/billing?portal=return` }
      : { external_customer_id: auth.user.uid, return_url: `${origin}/app/billing?portal=return` };
    const polarRes = await fetch(`${getPolarApiBase(env)}/v1/customer-sessions/`, {
      method: 'POST',
      headers: polarHeaders(env),
      body: JSON.stringify(body),
    });
    const session = await polarRes.json().catch(() => ({}));
    if (!polarRes.ok || !session.customer_portal_url) {
      return jsonResp(
        {
          error: 'polar_portal_failed',
          message: formatPolarError(session, 'Could not open Polar billing portal.'),
        },
        502
      );
    }
    return jsonResp({ url: session.customer_portal_url });
  }

  if (method === 'POST' && pathname === '/api/v1/billing/sync') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `billing:${auth.user.uid}`, 30, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request);
    const checkoutId = String(body?.checkoutId || '').trim();
    const result = await syncAccountFromPolarState(env, auth.user.uid, auth.user.email, checkoutId);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    return jsonResp({
      ok: true,
      synced: Boolean(result?.synced),
      source: result?.source || null,
      plan: account.plan || 'free',
      maxDevices: account.maxDevices ?? PLAN_LIMITS.free.maxDevices,
      maxBundles: account.maxBundles ?? PLAN_LIMITS.free.maxBundles,
      subscriptionStatus: account.subscriptionStatus || (account.plan === 'free' ? 'free' : 'active'),
      hasBillingCustomer: Boolean(account.polarCustomerId || account.polarSubscriptionId),
    });
  }

  if (method === 'POST' && pathname === '/api/v1/webhooks/polar') {
    const polarIp = getClientIp(request);
    const polarRl = await checkRateLimit(env, `wh_polar:${polarIp}`, 120, 60 * 1000);
    if (polarRl.limited) return rateLimitResp(polarRl, 'Too many webhook events.');
    const cl = Number(request.headers.get('Content-Length') || 0);
    if (cl > 512 * 1024) return jsonResp({ error: 'payload_too_large' }, 413);
    const secret = String(env.POLAR_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      return jsonResp({ error: 'webhook_not_configured' }, 503);
    }
    const rawBytes = new Uint8Array(await request.arrayBuffer());
    if (rawBytes.byteLength > 512 * 1024) return jsonResp({ error: 'payload_too_large' }, 413);
    if (!(await verifyPolarWebhookSignature(rawBytes, request.headers, secret))) {
      return jsonResp({ received: false, error: 'invalid_polar_signature' }, 403);
    }

    let event = {};
    try {
      event = JSON.parse(dec.decode(rawBytes));
    } catch {
      return jsonResp({ error: 'invalid_json' }, 400);
    }

    const eventId = String(request.headers.get('webhook-id') || event?.id || '').trim();
    if (eventId) {
      const dup = await env.DB.prepare('SELECT id FROM billing_events WHERE provider_event_id = ?1')
        .bind(eventId)
        .first();
      if (dup) return jsonResp({ received: true, deduplicated: true }, 202);
    }

    const type = String(event?.type || '');
    const data = event?.data || {};
    const status = String(data?.status || '').trim().toLowerCase();
    const customerId = String(data?.customer_id || data?.customer?.id || '').trim();
    const subscriptionId = String(data?.subscription_id || (type.startsWith('subscription.') ? data?.id : '') || '').trim();
    const externalUid = String(data?.customer?.external_id || data?.metadata?.uid || '').trim();
    const customerEmail = String(data?.customer?.email || '').trim();
    const productId = String(data?.product_id || data?.product?.id || '').trim();
    const resolvedPlan = String(
      data?.metadata?.plan || resolvePlanFromPolarProductId(env, productId) || ''
    )
      .trim()
      .toLowerCase();
    const amountCents = Number(
      data?.total_amount ?? data?.amount ?? data?.price?.price_amount ?? 0
    );
    const currency = String(data?.currency || data?.price?.price_currency || 'usd').toLowerCase();
    const ts = nowIso();

    let resolvedUid = externalUid;
    if (!resolvedUid && customerEmail) {
      const emailUser = await env.DB.prepare('SELECT uid FROM users WHERE LOWER(email) = LOWER(?1)')
        .bind(customerEmail)
        .first();
      if (emailUser?.uid) resolvedUid = String(emailUser.uid);
    }

    if (
      type === 'subscription.active' ||
      (type === 'subscription.created' && (status === 'active' || status === 'trialing'))
    ) {
      const uid = resolvedUid;
      const plan = PLAN_LIMITS[resolvedPlan] ? resolvedPlan : 'pro';
      if (uid && PLAN_LIMITS[plan]) {
        const limits = PLAN_LIMITS[plan];
        await ensureAccount(env, uid, customerEmail);
        await env.DB.prepare(
          `UPDATE accounts
           SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = ?4, polar_subscription_id = ?5, subscription_status = 'active', updated_at = ?6
           WHERE owner_id = ?7`
        )
          .bind(plan, limits.maxDevices, limits.maxBundles, customerId, subscriptionId, ts, uid)
          .run();
        await env.DB.prepare(
          `INSERT OR IGNORE INTO billing_events (id, owner_id, event_type, plan, amount_cents, currency, provider_event_id, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
        )
          .bind(`be_${randomHex(10)}`, uid, type, plan, amountCents, currency, eventId || null, ts)
          .run();

        const userRow = await env.DB.prepare('SELECT email, display_name FROM users WHERE uid = ?1')
          .bind(uid)
          .first();
        const billEmail = String(userRow?.email || customerEmail || '').trim();
        if (billEmail) {
          const billMail = buildBillingEventEmail({
            name: userRow?.display_name || billEmail.split('@')[0],
            kind: 'upgraded',
            plan,
            amountCents,
            currency,
            maxDevices: limits.maxDevices,
            maxBundles: limits.maxBundles,
            origin: inferPublicOrigin(request),
          });
          const billPromise = sendResendEmail(env, {
            to: billEmail,
            ...billMail,
            idempotencyKey: `billing/${eventId || randomHex(8)}`,
          });
          const subTrack = recordAnalyticsEvent(env, {
            eventName: 'subscription_activated',
            uid,
            path: '/api/v1/webhooks/polar',
            meta: { plan, provider: 'polar' },
          });
          const billAct = recordAdminActivity(env, {
            category: 'billing',
            action: 'plan_upgraded',
            status: 'ok',
            uid,
            email: billEmail,
            provider: 'polar',
            path: '/api/v1/webhooks/polar',
            detail: `Upgraded to ${plan}`,
          });
          if (ctx?.waitUntil) {
            ctx.waitUntil(billPromise);
            ctx.waitUntil(subTrack);
            ctx.waitUntil(billAct);
          }
        }
      }
    } else if (type === 'subscription.updated') {
      const targetRow = customerId
        ? await env.DB.prepare('SELECT owner_id FROM accounts WHERE polar_customer_id = ?1')
            .bind(customerId)
            .first()
        : resolvedUid
          ? { owner_id: resolvedUid }
          : null;
      if (targetRow?.owner_id) {
        if (PLAN_LIMITS[resolvedPlan] && (status === 'active' || status === 'trialing')) {
          const limits = PLAN_LIMITS[resolvedPlan];
          await env.DB.prepare(
            `UPDATE accounts
             SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = COALESCE(NULLIF(?4, ''), polar_customer_id), polar_subscription_id = COALESCE(NULLIF(?5, ''), polar_subscription_id), subscription_status = ?6, updated_at = ?7
             WHERE owner_id = ?8`
          )
            .bind(resolvedPlan, limits.maxDevices, limits.maxBundles, customerId, subscriptionId, status, ts, targetRow.owner_id)
            .run();
        } else if (status) {
          await env.DB.prepare(
            'UPDATE accounts SET subscription_status = ?1, updated_at = ?2 WHERE owner_id = ?3'
          )
            .bind(status, ts, targetRow.owner_id)
            .run();
        }
      }
    } else if (type === 'subscription.canceled') {
      const targetRow = customerId
        ? await env.DB.prepare('SELECT owner_id, plan FROM accounts WHERE polar_customer_id = ?1')
            .bind(customerId)
            .first()
        : resolvedUid
          ? await env.DB.prepare('SELECT owner_id, plan FROM accounts WHERE owner_id = ?1')
              .bind(resolvedUid)
              .first()
          : null;
      if (targetRow?.owner_id) {
        await env.DB.prepare(
          "UPDATE accounts SET subscription_status = 'canceled', updated_at = ?1 WHERE owner_id = ?2"
        )
          .bind(ts, targetRow.owner_id)
          .run();
        await env.DB.prepare(
          `INSERT OR IGNORE INTO billing_events (id, owner_id, event_type, plan, amount_cents, currency, provider_event_id, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
        )
          .bind(
            `be_${randomHex(10)}`,
            targetRow.owner_id,
            type,
            targetRow.plan || resolvedPlan || 'pro',
            amountCents,
            currency,
            eventId || null,
            ts
          )
          .run();
      }
    } else if (type === 'subscription.uncanceled') {
      const targetRow = customerId
        ? await env.DB.prepare('SELECT owner_id, plan FROM accounts WHERE polar_customer_id = ?1')
            .bind(customerId)
            .first()
        : resolvedUid
          ? await env.DB.prepare('SELECT owner_id, plan FROM accounts WHERE owner_id = ?1')
              .bind(resolvedUid)
              .first()
          : null;
      if (targetRow?.owner_id) {
        if (PLAN_LIMITS[resolvedPlan]) {
          const limits = PLAN_LIMITS[resolvedPlan];
          await env.DB.prepare(
            `UPDATE accounts
             SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = COALESCE(NULLIF(?4, ''), polar_customer_id), polar_subscription_id = COALESCE(NULLIF(?5, ''), polar_subscription_id), subscription_status = 'active', updated_at = ?6
             WHERE owner_id = ?7`
          )
            .bind(resolvedPlan, limits.maxDevices, limits.maxBundles, customerId, subscriptionId, ts, targetRow.owner_id)
            .run();
        } else {
          await env.DB.prepare(
            "UPDATE accounts SET subscription_status = 'active', updated_at = ?1 WHERE owner_id = ?2"
          )
            .bind(ts, targetRow.owner_id)
            .run();
        }
        await env.DB.prepare(
          `INSERT OR IGNORE INTO billing_events (id, owner_id, event_type, plan, amount_cents, currency, provider_event_id, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
        )
          .bind(
            `be_${randomHex(10)}`,
            targetRow.owner_id,
            type,
            PLAN_LIMITS[resolvedPlan] ? resolvedPlan : targetRow.plan || 'pro',
            amountCents,
            currency,
            eventId || null,
            ts
          )
          .run();
      }
    } else if (type === 'subscription.revoked') {
      const rowsRes = customerId
        ? await env.DB.prepare('SELECT owner_id FROM accounts WHERE polar_customer_id = ?1')
            .bind(customerId)
            .all()
        : resolvedUid
          ? { results: [{ owner_id: resolvedUid }] }
          : { results: [] };
      for (const r of rowsRes.results || []) {
        await env.DB.prepare(
          `UPDATE accounts
           SET plan = 'free', max_devices = ?1, max_bundles = ?2, subscription_status = 'revoked', polar_subscription_id = NULL, updated_at = ?3
           WHERE owner_id = ?4`
        )
          .bind(PLAN_LIMITS.free.maxDevices, PLAN_LIMITS.free.maxBundles, ts, r.owner_id)
          .run();
        await env.DB.prepare(
          `INSERT OR IGNORE INTO billing_events (id, owner_id, event_type, plan, amount_cents, currency, provider_event_id, created_at)
           VALUES (?1, ?2, ?3, 'free', 0, 'usd', ?4, ?5)`
        )
          .bind(`be_${randomHex(10)}`, r.owner_id, type, eventId || null, ts)
          .run();
        const userRow = await env.DB.prepare('SELECT email, display_name FROM users WHERE uid = ?1')
          .bind(r.owner_id)
          .first();
        if (userRow?.email) {
          const cancelMail = buildBillingEventEmail({
            name: userRow.display_name || userRow.email.split('@')[0],
            kind: 'canceled',
            plan: 'free',
            amountCents: 0,
            currency: 'usd',
            maxDevices: PLAN_LIMITS.free.maxDevices,
            maxBundles: PLAN_LIMITS.free.maxBundles,
            origin: inferPublicOrigin(request),
          });
          const cancelPromise = sendResendEmail(env, {
            to: userRow.email,
            ...cancelMail,
            idempotencyKey: `billing/${eventId || randomHex(8)}/${r.owner_id}`,
            category: 'billing',
            uid: r.owner_id,
          });
          const cancelAct = recordAdminActivity(env, {
            category: 'billing',
            action: 'plan_canceled',
            status: 'warn',
            uid: r.owner_id,
            email: userRow.email,
            provider: 'polar',
            path: '/api/v1/webhooks/polar',
            detail: 'Subscription canceled -> Starter',
          });
          if (ctx?.waitUntil) {
            ctx.waitUntil(cancelPromise);
            ctx.waitUntil(cancelAct);
          }
        }
      }
    } else if (type === 'order.paid') {
      const targetRow = resolvedUid
        ? await env.DB.prepare('SELECT owner_id, plan FROM accounts WHERE owner_id = ?1')
            .bind(resolvedUid)
            .first()
        : customerId
          ? await env.DB.prepare('SELECT owner_id, plan FROM accounts WHERE polar_customer_id = ?1')
              .bind(customerId)
              .first()
          : null;
      if (targetRow?.owner_id) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO billing_events (id, owner_id, event_type, plan, amount_cents, currency, provider_event_id, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
        )
          .bind(
            `be_${randomHex(10)}`,
            targetRow.owner_id,
            type,
            resolvedPlan || targetRow.plan || 'pro',
            amountCents,
            currency,
            eventId || null,
            ts
          )
          .run();
      }
    }
    return jsonResp({ received: true }, 202);
  }

  // --- Resend Inbound Email Webhook (Svix-verified) ---
  if (
    method === 'POST' &&
    (pathname === '/api/v1/webhooks/resend' ||
      pathname === '/api/v1/webhook/resend' ||
      pathname === '/api/webhooks/resend' ||
      pathname === '/api/webhook/resend' ||
      pathname === '/webhooks/resend')
  ) {
    const resendIp = getClientIp(request);
    const resendRl = await checkRateLimit(env, `wh_resend:${resendIp}`, 120, 60 * 1000);
    if (resendRl.limited) return rateLimitResp(resendRl, 'Too many webhook events.');
    if (!env.RESEND_WEBHOOK_SECRET) {
      return jsonResp(
        { error: 'webhook_unconfigured', message: 'RESEND_WEBHOOK_SECRET is not configured.' },
        503
      );
    }
    const rawBody = await request.text();
    if (rawBody.length > 512 * 1024) {
      return jsonResp({ error: 'payload_too_large' }, 413);
    }
    const valid = await verifyResendWebhookSignature(
      rawBody,
      request.headers,
      env.RESEND_WEBHOOK_SECRET
    );
    if (!valid) {
      return jsonResp({ error: 'invalid_signature' }, 400);
    }

    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return jsonResp({ error: 'invalid_json' }, 400);
    }

    let forwarded = false;
    let reason = 'ignored_event';
    let resendStatus = null;
    const outboundStatusMap = {
      'email.sent': 'sent',
      'email.delivered': 'delivered',
      'email.delivery_delayed': 'delayed',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
      'email.opened': 'opened',
      'email.clicked': 'clicked',
    };
    if (event?.type && outboundStatusMap[event.type]) {
      const emailId = String(event?.data?.email_id || '').trim();
      const nextStatus = outboundStatusMap[event.type];
      if (emailId) {
        try {
          await ensureAdminTables(env);
          const bounceMsg = String(
            event?.data?.bounce?.message || event?.data?.reason || ''
          ).slice(0, 240);
          await env.DB.prepare(
            `UPDATE email_logs
             SET status = ?1,
                 error_detail = CASE WHEN ?2 != '' THEN ?2 ELSE error_detail END,
                 last_event_at = ?3
             WHERE resend_id = ?4`
          )
            .bind(nextStatus, bounceMsg, nowIso(), emailId)
            .run();
          reason = `updated_${nextStatus}`;
        } catch (err) {
          console.warn('Resend outbound status update warning:', err?.message || err);
        }
      }
    } else if (event?.type === 'email.received') {
      const emailId = String(event?.data?.email_id || '').trim();
      const apiKey = String(env.RESEND_API_KEY || '').trim();
      const targets = parseForwardTargets(env.INBOUND_FORWARD_TO || env.CONTACT_FORWARD_TO, {
        allowVigillDomain: false,
      });
      if (!emailId || !apiKey) {
        reason = 'missing_email_id_or_api_key';
        console.error('Resend inbound forward skipped: missing email_id or RESEND_API_KEY');
      } else if (targets.length === 0) {
        reason = 'invalid_or_loop_forward_to';
        console.error(
          'Resend inbound forward skipped: set INBOUND_FORWARD_TO to a non-@vigill.dev inbox to prevent mail loops'
        );
      } else {
        try {
          let received = null;
          let fallbackNote = '';
          const recvRes = await fetch(
            `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
            {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
              },
            }
          );
          if (recvRes.ok) {
            received = await recvRes.json();
          } else {
            const recvErr = (await recvRes.text()).slice(0, 300);
            console.error('Resend receiving fetch failed:', recvRes.status, recvErr);
            fallbackNote = `[Note: Could not fetch full email body from Resend Receiving API (HTTP ${recvRes.status}). Ensure RESEND_API_KEY has Full access permission.]`;
          }

          const originalFrom = String(received?.from || event?.data?.from || '').trim();
          const originalTo = Array.isArray(received?.to)
            ? received.to.join(', ')
            : String(received?.to || (Array.isArray(event?.data?.to) ? event.data.to.join(', ') : '')).trim();
          const originalSubject = String(received?.subject || event?.data?.subject || '(no subject)').trim();
          const originalText = String(received?.text || '').trim();
          const originalHtml = String(received?.html || '').trim();
          const fwdMail = buildInboundForwardEmail({
            emailId,
            from: originalFrom,
            to: originalTo,
            subject: originalSubject,
            text: originalText,
            html: originalHtml,
            fallbackNote,
            origin: inferPublicOrigin(request),
          });

          const fwdRes = await sendResendEmail(env, {
            to: targets,
            replyTo: extractBareEmail(originalFrom),
            ...fwdMail,
            idempotencyKey: `inbound/${emailId}`,
          });
          forwarded = Boolean(fwdRes.ok);
          resendStatus = fwdRes.status || null;
          reason = fwdRes.ok
            ? received
              ? 'forwarded'
              : 'forwarded_metadata_only'
            : `resend_send_failed_${fwdRes.status || 'network'}`;
          await recordEmailLog(env, {
            resendId: emailId,
            direction: 'inbound',
            category: 'inbound_forward',
            recipient: originalTo || 'hello@vigill.dev',
            sender: originalFrom,
            subject: originalSubject,
            status: forwarded ? 'forwarded' : 'failed',
            httpStatus: resendStatus || 0,
            errorDetail: forwarded ? '' : reason,
          });
        } catch (err) {
          reason = 'exception';
          console.error('Resend inbound forward error:', err?.message || err);
        }
      }
    }

    return jsonResp({ received: true, forwarded, reason, resendStatus });
  }

  // --- Public Contact / Sales Inquiry (Rate-Limited) ---
  if (method === 'POST' && pathname === '/api/v1/contact') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `contact:${ip}`, 5, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(
        rl,
        'Too many requests. Please wait a few minutes before sending another message.'
      );
    }

    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const captcha = await verifyTurnstile(request, env, body?.turnstileToken);
    if (!captcha.ok) return captcha.response;
    const name = String(body?.name || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();
    const teamSize = String(body?.teamSize || '6-20').trim();
    const topic = String(body?.topic || 'enterprise').trim();
    const message = String(body?.message || '').trim();

    if (!name || name.length > 100) {
      return jsonResp({ error: 'invalid_name', message: 'Please enter your name.' }, 400);
    }
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return jsonResp({ error: 'invalid_email', message: 'Please enter a valid work email.' }, 400);
    }
    if (!VALID_TEAM_SIZES.has(teamSize)) {
      return jsonResp({ error: 'invalid_team_size', message: 'Select a valid team size.' }, 400);
    }
    if (!VALID_TOPICS.has(topic)) {
      return jsonResp({ error: 'invalid_topic', message: 'Select a valid inquiry topic.' }, 400);
    }
    if (message.length < 10 || message.length > 2000) {
      return jsonResp(
        { error: 'invalid_message', message: 'Please tell us a little about your team or question (at least 10 characters).' },
        400
      );
    }

    const id = `inq_${randomHex(10)}`;
    await env.DB.prepare(
      `INSERT INTO sales_inquiries (id, name, email, team_size, topic, message, status, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'new', ?7)`
    )
      .bind(id, name, email, teamSize, topic, message, nowIso())
      .run();

    // Best-effort transactional forwarding to the Vigill mailbox via Resend when configured.
    let forwarded = false;
    const forwardTargets = parseForwardTargets(
      env.CONTACT_FORWARD_TO || env.INBOUND_FORWARD_TO || 'hello@vigill.dev',
      { allowVigillDomain: true }
    );
    if (env.RESEND_API_KEY && forwardTargets.length > 0) {
      const contactMail = buildContactInquiryEmail({
        id,
        name,
        email,
        teamSize,
        topic,
        message,
        origin: inferPublicOrigin(request),
      });
      const mailResult = await sendResendEmail(env, {
        to: forwardTargets,
        replyTo: email,
        ...contactMail,
        idempotencyKey: `contact/${id}`,
      });
      forwarded = Boolean(mailResult.ok);
    }

    const contactAct = recordAdminActivity(env, {
      category: 'support',
      action: 'contact_submitted',
      status: 'ok',
      email,
      provider: topic,
      path: '/api/v1/contact',
      ip,
      detail: `${topic} inquiry (${teamSize} devs)`,
    });
    if (ctx?.waitUntil) ctx.waitUntil(contactAct);

    return jsonResp(
      {
        ok: true,
        inquiryId: id,
        forwarded,
        message: 'Thanks for reaching out. Our team will reply to your email within one business day.',
      },
      201
    );
  }

  // --- Vigill Dream (Stateless Managed AI + Non-Secret Config & Run Metrics) ---
  if (method === 'GET' && pathname === '/api/v1/dream/config') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dream:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const config = await ensureDreamConfig(env, auth.user.uid, account.plan);
    const usage = await getDreamUsage(env, auth.user.uid, account.plan);
    return jsonResp({
      config,
      availableModels: DREAM_MODELS,
      monthlyRunsUsed: usage.monthlyRunsUsed,
      monthlyQuota: usage.monthlyQuota,
      managedAllowed: isPaidDreamPlan(account.plan),
      plan: account.plan,
      aiBound: Boolean(env.AI),
    });
  }

  if (method === 'PUT' && pathname === '/api/v1/dream/config') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dream:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    if (
      body &&
      ('apiKey' in body || 'api_key' in body || 'byokApiKey' in body || 'byok_api_key' in body)
    ) {
      return jsonResp(
        {
          error: 'byok_key_not_allowed_in_cloud',
          message: 'API keys stay on your computer only. Never send API keys to Vigill Cloud.',
        },
        400
      );
    }

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const current = await ensureDreamConfig(env, auth.user.uid, account.plan);
    const mode = String(body?.mode ?? current.mode).trim().toLowerCase();
    if (!VALID_DREAM_MODES.has(mode)) {
      return jsonResp(
        {
          error: 'invalid_dream_mode',
          message: 'Zero-LLM local Dreaming is retired (JIT hygiene runs automatically). Choose managed, byok, or acp.',
        },
        400
      );
    }
    if (mode === 'managed' && !isPaidDreamPlan(account.plan)) {
      return jsonResp(
        {
          error: 'dream_plan_required',
          plan: account.plan,
          message: 'Managed Dreaming requires a Pro or Plus plan. Choose ACP or BYOK on Starter, or upgrade.',
        },
        402
      );
    }
    const rawModel = String(body?.model ?? current.model).trim().slice(0, 120);
    if (mode === 'managed' && rawModel && !DREAM_MODEL_IDS.has(rawModel)) {
      return jsonResp(
        { error: 'invalid_dream_model', message: 'Selected model is not available for managed dreaming.' },
        400
      );
    }
    const model = rawModel || (mode === 'managed' ? DREAM_MODELS[0].id : 'default');
    const acpAgent = String(body?.acpAgent ?? current.acpAgent).trim().toLowerCase();
    const safeAcpAgent = VALID_ACP_AGENTS.has(acpAgent) ? acpAgent : 'agy';
    const byokProvider = String(body?.byokProvider ?? current.byokProvider).trim().toLowerCase();
    const safeByokProvider = VALID_BYOK_PROVIDERS.has(byokProvider) ? byokProvider : 'openai';
    const enabled = body?.enabled === undefined ? current.enabled : Boolean(body.enabled);
    const rawSchedule = String(body?.schedule ?? current.schedule ?? 'daily').trim().toLowerCase();
    const safeSchedule = VALID_DREAM_SCHEDULES.has(rawSchedule) ? rawSchedule : 'daily';
    const inboxThreshold = Math.min(
      200,
      Math.max(1, Math.floor(Number(body?.inboxThreshold ?? current.inboxThreshold ?? 12) || 12))
    );
    const idleMinutes = Math.min(1440, Math.max(5, Math.floor(Number(body?.idleMinutes ?? current.idleMinutes) || 60)));
    const minHours = Math.min(168, Math.max(1, Math.floor(Number(body?.minHoursBetweenRuns ?? current.minHoursBetweenRuns) || 12)));
    const minNew = Math.min(100, Math.max(1, Math.floor(Number(body?.minNewCapsules ?? current.minNewCapsules) || 4)));
    const ts = nowIso();

    await env.DB.prepare(
      `INSERT INTO dream_configs
       (owner_id, enabled, mode, model, acp_agent, byok_provider, schedule, inbox_threshold, idle_minutes, min_hours_between_runs, min_new_capsules, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
       ON CONFLICT(owner_id) DO UPDATE SET
         enabled = excluded.enabled,
         mode = excluded.mode,
         model = excluded.model,
         acp_agent = excluded.acp_agent,
         byok_provider = excluded.byok_provider,
         schedule = excluded.schedule,
         inbox_threshold = excluded.inbox_threshold,
         idle_minutes = excluded.idle_minutes,
         min_hours_between_runs = excluded.min_hours_between_runs,
         min_new_capsules = excluded.min_new_capsules,
         updated_at = excluded.updated_at`
    )
      .bind(
        auth.user.uid,
        enabled ? 1 : 0,
        mode,
        model,
        safeAcpAgent,
        safeByokProvider,
        safeSchedule,
        inboxThreshold,
        idleMinutes,
        minHours,
        minNew,
        ts
      )
      .run();

    const config = await ensureDreamConfig(env, auth.user.uid, account.plan);
    return jsonResp({ ok: true, config });
  }

  // --- Atomic 15-min Account-Level Dream Lease ---
  if (method === 'POST' && pathname === '/api/v1/dream/claim') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dream:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 4096);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const deviceId = String(body?.deviceId || 'cli').trim().slice(0, 128) || 'cli';
    const ttlSeconds = Math.min(3600, Math.max(60, Math.floor(Number(body?.ttlSeconds ?? 900) || 900)));
    const nowMs = Date.now();
    const expiresAtMs = nowMs + ttlSeconds * 1000;
    const ts = nowIso();

    const existing = await env.DB.prepare(
      'SELECT device_id, expires_at_ms FROM dream_leases WHERE owner_id = ?1'
    )
      .bind(auth.user.uid)
      .first();

    if (
      existing &&
      Number(existing.expires_at_ms || 0) > nowMs &&
      existing.device_id !== deviceId
    ) {
      return jsonResp({
        granted: false,
        heldByDeviceId: existing.device_id,
        expiresAt: new Date(Number(existing.expires_at_ms)).toISOString(),
      });
    }

    await env.DB.prepare(
      `INSERT INTO dream_leases (owner_id, device_id, expires_at_ms, updated_at)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(owner_id) DO UPDATE SET
         device_id = excluded.device_id,
         expires_at_ms = excluded.expires_at_ms,
         updated_at = excluded.updated_at`
    )
      .bind(auth.user.uid, deviceId, expiresAtMs, ts)
      .run();

    return jsonResp({
      granted: true,
      heldByDeviceId: deviceId,
      expiresAt: new Date(expiresAtMs).toISOString(),
    });
  }

  if (method === 'POST' && pathname === '/api/v1/dream/synthesize') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (!env.AI) {
      return jsonResp({ error: 'dream_ai_unavailable', message: 'Managed AI binding is not configured.' }, 503);
    }

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    if (!isPaidDreamPlan(account.plan)) {
      return jsonResp(
        {
          error: 'dream_plan_required',
          plan: account.plan,
          monthlyQuota: 0,
          message: 'Managed Dreaming is available on Pro and Plus plans. Use ACP or BYOK on Starter, or upgrade to Pro.',
        },
        402
      );
    }
    const usage = await getDreamUsage(env, auth.user.uid, account.plan);
    const body = await readJsonBody(request, 65536);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const isDryRun = Boolean(body?.dryRun);
    const rawRunId = String(body?.runId || '').trim();
    const runId = rawRunId && DREAM_RUN_ID_RE.test(rawRunId) ? rawRunId : '';
    const synthRl = await checkRateLimit(
      env,
      `dream_synth:${auth.user.uid}:${isDryRun ? 'dry' : 'live'}`,
      isDryRun ? 5 : 80,
      60 * 60 * 1000
    );
    if (synthRl.limited) {
      return rateLimitResp(synthRl, 'Dream rate limit reached. Try again later.');
    }

    const requestedModel = String(body?.model || DREAM_MODELS[0].id).trim();
    if (!DREAM_MODEL_IDS.has(requestedModel)) {
      return jsonResp(
        { error: 'invalid_dream_model', message: 'Selected model is not available for managed dreaming.' },
        400
      );
    }

    let existingShardsForRun = 0;
    if (runId && !isDryRun) {
      try {
        const shardRow = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt FROM dream_runs WHERE owner_id = ?1 AND run_id = ?2 AND mode = 'managed'`
        )
          .bind(auth.user.uid, runId)
          .first();
        existingShardsForRun = Number(shardRow?.cnt || 0);
      } catch {
        await ensureDreamRunsRunId(env);
      }
      if (existingShardsForRun >= MAX_SHARDS_PER_DREAM_RUN) {
        return jsonResp(
          {
            error: 'shard_limit_exceeded',
            message: `Maximum ${MAX_SHARDS_PER_DREAM_RUN} parallel shards per Dream run.`,
          },
          400
        );
      }
    }
    const continuesActiveRun = runId && existingShardsForRun > 0;
    if (!isDryRun && !continuesActiveRun && usage.monthlyRunsUsed >= usage.monthlyQuota) {
      return jsonResp(
        {
          error: 'dream_quota_exceeded',
          plan: account.plan,
          monthlyRunsUsed: usage.monthlyRunsUsed,
          monthlyQuota: usage.monthlyQuota,
          message: `Monthly managed dream limit (${usage.monthlyQuota}) reached on ${account.plan} plan. Switch to ACP, BYOK, or upgrade.`,
        },
        402
      );
    }

    const maxCandidates = isDryRun ? 4 : 40;
    const maxSerializedBytes = isDryRun ? 4096 : 48 * 1024;
    const candidates = Array.isArray(body?.candidates) ? body.candidates.slice(0, maxCandidates) : [];
    if (candidates.length === 0) {
      return jsonResp({ error: 'invalid_candidates', message: 'Provide at least one candidate memory.' }, 400);
    }
    const hintBrief = Array.isArray(body?.hintBrief) ? body.hintBrief.slice(0, 24) : [];
    const serialized = JSON.stringify(candidates);
    const serializedHints = hintBrief.length > 0 ? JSON.stringify(hintBrief) : '';
    if (serialized.length + serializedHints.length > maxSerializedBytes) {
      return jsonResp({ error: 'payload_too_large', message: `Candidate batch exceeds ${maxSerializedBytes} byte limit.` }, 413);
    }

    const userPrompt = serializedHints
      ? `Hot Hint Index matches:\n${serializedHints}\n\nConsolidate these active memories:\n\n${serialized}`
      : `Consolidate these active memories:\n\n${serialized}`;

    const startedMs = Date.now();
    const aiInput = {
      messages: [
        { role: 'system', content: DREAM_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.1,
      max_tokens: 2048,
    };
    let aiResp;
    try {
      aiResp = await env.AI.run(requestedModel, aiInput);
    } catch (err) {
      console.warn('Managed Dream AI call failed:', err?.message || err);
      return jsonResp(
        {
          error: 'dream_ai_unavailable',
          message: 'Selected Dream model is temporarily unavailable on Cloudflare AI. Try again or pick another model.',
        },
        503
      );
    }
    const durationMs = Math.max(0, Date.now() - startedMs);

    let rawText = '';
    let plan = null;
    if (aiResp && typeof aiResp === 'object') {
      if (typeof aiResp.response === 'string') {
        rawText = aiResp.response;
      } else if (aiResp.response && typeof aiResp.response === 'object') {
        rawText = JSON.stringify(aiResp.response);
        plan = normalizeDreamPlan(aiResp.response);
      } else if (Array.isArray(aiResp.choices) && aiResp.choices[0]?.message?.content) {
        const content = aiResp.choices[0].message.content;
        rawText = typeof content === 'string' ? content : JSON.stringify(content);
      }
    } else if (typeof aiResp === 'string') {
      rawText = aiResp;
    }

    if (!plan) {
      plan = extractDreamJsonPlan(rawText);
    }
    const tokensUsed = Number(aiResp?.usage?.total_tokens || aiResp?.usage?.totalTokens || 0) || 0;

    // Stateless privacy guarantee: store ONLY numeric metrics in dream_runs, never prompts or memory text.
    const createdCount = plan
      ? plan.syntheses.length + plan.create_nodes.length + plan.evolve_nodes.length
      : 0;
    const insertRun = () =>
      env.DB.prepare(
        `INSERT INTO dream_runs
         (id, owner_id, run_id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at)
         VALUES (?1, ?2, ?3, 'managed', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`
      )
        .bind(
          `dr_${randomHex(10)}`,
          auth.user.uid,
          runId,
          requestedModel,
          candidates.length,
          createdCount,
          plan ? plan.contradictions.reduce((acc, c) => acc + (Array.isArray(c?.loser_ids) ? c.loser_ids.length : 0), 0) : 0,
          plan ? plan.archive_stale.length : 0,
          Math.max(0, Math.floor(tokensUsed)),
          durationMs,
          isDryRun ? 1 : 0,
          usage.monthKey,
          nowIso()
        )
        .run();
    try {
      await insertRun();
    } catch {
      await ensureDreamRunsRunId(env);
      await insertRun();
    }

    const nextUsed =
      isDryRun || continuesActiveRun ? usage.monthlyRunsUsed : usage.monthlyRunsUsed + 1;
    return jsonResp({
      model: requestedModel,
      runId: runId || undefined,
      plan,
      rawText: plan ? undefined : rawText,
      tokensUsed,
      durationMs,
      monthlyRunsUsed: nextUsed,
      monthlyQuota: usage.monthlyQuota,
    });
  }

  if (method === 'GET' && pathname === '/api/v1/dream/runs') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dream:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const usage = await getDreamUsage(env, auth.user.uid, account.plan);
    const res = await env.DB.prepare(
      `SELECT id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, created_at
       FROM dream_runs WHERE owner_id = ?1 ORDER BY created_at DESC LIMIT 25`
    )
      .bind(auth.user.uid)
      .all();
    const runs = (res.results || []).map((r) => ({
      id: r.id,
      mode: r.mode,
      model: r.model,
      candidatesSeen: r.candidates_seen,
      synthesizedCreated: r.synthesized_created,
      contradictionsResolved: r.contradictions_resolved,
      staleArchived: r.stale_archived,
      tokensUsed: r.tokens_used,
      durationMs: r.duration_ms,
      dryRun: Boolean(r.dry_run),
      createdAt: r.created_at,
    }));
    return jsonResp({
      runs,
      monthlyRunsUsed: usage.monthlyRunsUsed,
      monthlyQuota: usage.monthlyQuota,
    });
  }

  if (method === 'POST' && pathname === '/api/v1/dream/runs') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `dream:${auth.user.uid}`, 60, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const mode = String(body?.mode || 'local').trim().toLowerCase();
    const safeMode = VALID_DREAM_MODES.has(mode) ? mode : 'local';
    if (safeMode === 'managed') {
      // Managed runs are already recorded server-side by /api/v1/dream/synthesize.
      return jsonResp({ ok: true, deduplicated: true }, 200);
    }
    const model = String(body?.model || 'default').trim().slice(0, 120);
    const num = (v) => {
      const n = Number(v || 0);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
    };
    const id = `dr_${randomHex(10)}`;
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO dream_runs
       (id, owner_id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`
    )
      .bind(
        id,
        auth.user.uid,
        safeMode,
        model,
        num(body?.candidatesSeen),
        num(body?.synthesizedCreated),
        num(body?.contradictionsResolved),
        num(body?.staleArchived),
        num(body?.tokensUsed),
        num(body?.durationMs),
        body?.dryRun ? 1 : 0,
        currentMonthKey(),
        ts
      )
      .run();
    return jsonResp({ ok: true, id }, 201);
  }

  return jsonResp({ error: 'not_found' }, 404);
}

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com; frame-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:* http://localhost:* https://challenges.cloudflare.com https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const RELEASE_TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const RELEASE_FILE_RE =
  /^vigill-(?:x86_64|aarch64)-(?:apple-darwin|unknown-linux-(?:gnu|musl)|pc-windows-msvc)\.(?:tar\.gz|zip)$|^SHA256SUMS$/;

function releaseContentType(filename) {
  if (filename.endsWith('.tar.gz')) return 'application/gzip';
  if (filename.endsWith('.zip')) return 'application/zip';
  return 'text/plain; charset=utf-8';
}

async function getLatestReleaseTag(env, ctx) {
  const cacheKey = new Request('https://vigill.dev/__r2_latest_tag', { method: 'GET' });
  let cache = null;
  try {
    cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) {
      const cachedTag = (await hit.text()).trim();
      if (RELEASE_TAG_RE.test(cachedTag)) return cachedTag;
    }
  } catch {
    cache = null;
  }

  const obj = await env.RELEASES.get('latest.txt');
  if (!obj) return null;
  const tag = (await obj.text()).trim();
  if (!RELEASE_TAG_RE.test(tag)) return null;

  if (cache) {
    try {
      const putResp = new Response(tag, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        },
      });
      if (ctx?.waitUntil) {
        ctx.waitUntil(cache.put(cacheKey, putResp));
      } else {
        await cache.put(cacheKey, putResp);
      }
    } catch {
      // Cache API unavailable in non-custom-domain preview contexts
    }
  }
  return tag;
}

async function handleReleaseDownload(request, env, url, ctx) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (!env.RELEASES) {
    return jsonResp({ error: 'releases_unavailable' }, 503);
  }

  const path = url.pathname;

  // Route 3: /releases/latest -> JSON metadata
  if (path === '/releases/latest' || path === '/releases/latest/') {
    const tag = await getLatestReleaseTag(env, ctx);
    if (!tag) return jsonResp({ error: 'not_found' }, 404);
    const body = JSON.stringify({
      tag,
      baseUrl: `https://vigill.dev/releases/download/${tag}`,
    });
    return new Response(method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  // Route 1: /releases/latest/download/<filename> -> 302 to immutable tagged URL
  const latestMatch = path.match(/^\/releases\/latest\/download\/([^/]+)$/);
  if (latestMatch) {
    const filename = latestMatch[1];
    if (!RELEASE_FILE_RE.test(filename)) {
      return new Response('Not Found', { status: 404 });
    }
    const tag = await getLatestReleaseTag(env, ctx);
    if (!tag) return new Response('Not Found', { status: 404 });
    return new Response(null, {
      status: 302,
      headers: {
        Location: `/releases/download/${tag}/${filename}`,
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  // Route 2: /releases/download/<tag>/<filename> -> edge-cached immutable R2 serve
  const tagMatch = path.match(/^\/releases\/download\/([^/]+)\/([^/]+)$/);
  if (!tagMatch) {
    return new Response('Not Found', { status: 404 });
  }
  const tag = tagMatch[1];
  const filename = tagMatch[2];
  if (!RELEASE_TAG_RE.test(tag) || !RELEASE_FILE_RE.test(filename)) {
    return new Response('Not Found', { status: 404 });
  }

  const cacheKey = new Request(`https://vigill.dev/releases/download/${tag}/${filename}`, {
    method: 'GET',
  });
  let cache = null;
  try {
    cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) {
      const ifNoneMatch = request.headers.get('If-None-Match');
      const etag = hit.headers.get('ETag');
      if (ifNoneMatch && etag && ifNoneMatch === etag) {
        return new Response(null, { status: 304, headers: hit.headers });
      }
      if (method === 'HEAD') {
        return new Response(null, { status: hit.status, headers: hit.headers });
      }
      return hit;
    }
  } catch {
    cache = null;
  }

  const r2Key = `${tag}/${filename}`;
  const obj = method === 'HEAD' ? await env.RELEASES.head(r2Key) : await env.RELEASES.get(r2Key);
  if (!obj) {
    return new Response('Not Found', { status: 404 });
  }

  const headers = new Headers();
  headers.set('Content-Type', releaseContentType(filename));
  headers.set('Content-Length', String(obj.size));
  if (obj.httpEtag) headers.set('ETag', obj.httpEtag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Access-Control-Allow-Origin', '*');
  if (filename !== 'SHA256SUMS') {
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
  }

  const ifNoneMatch = request.headers.get('If-None-Match');
  if (ifNoneMatch && obj.httpEtag && ifNoneMatch === obj.httpEtag) {
    return new Response(null, { status: 304, headers });
  }

  if (method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }

  const resp = new Response(obj.body, { status: 200, headers });
  if (cache) {
    try {
      const cloned = resp.clone();
      if (ctx?.waitUntil) {
        ctx.waitUntil(cache.put(cacheKey, cloned));
      } else {
        await cache.put(cacheKey, cloned);
      }
    } catch {
      // ignore cache write failure
    }
  }
  return resp;
}

const PUBLIC_MEDIA_ASSET_RE =
  /^\/(?:og-card\.(?:jpg|png)|vigill-logo(?:-(?:dark-)?(?:120|512))?\.png|vigill-logo\.svg)$/;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (
      (url.hostname === 'vigill.dev' || url.hostname === 'www.vigill.dev') &&
      (url.protocol === 'http:' || url.hostname === 'www.vigill.dev')
    ) {
      url.protocol = 'https:';
      url.hostname = 'vigill.dev';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/webhooks/')) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (err) {
        console.error('Unhandled API error:', err);
        return jsonResp(
          { error: 'internal_error', message: 'Internal server error. Please try again shortly.' },
          500
        );
      }
    }
    if (url.pathname.startsWith('/releases/')) {
      try {
        return await handleReleaseDownload(request, env, url, ctx);
      } catch (err) {
        console.error('Unhandled release download error:', err);
        return jsonResp(
          { error: 'release_error', message: 'Could not retrieve release artifact.' },
          500
        );
      }
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      const seoRoutes = {
        '/rss.xml': { body: buildRssXml, type: 'application/rss+xml; charset=utf-8', cache: 'public, max-age=1800' },
        '/feed.xml': { body: buildRssXml, type: 'application/rss+xml; charset=utf-8', cache: 'public, max-age=1800' },
        '/atom.xml': { body: buildAtomXml, type: 'application/atom+xml; charset=utf-8', cache: 'public, max-age=1800' },
        '/sitemap.xml': { body: buildSitemapXml, type: 'application/xml; charset=utf-8', cache: 'public, max-age=3600' },
        '/robots.txt': { body: buildRobotsTxt, type: 'text/plain; charset=utf-8', cache: 'public, max-age=3600' },
        '/llms.txt': { body: buildLlmsTxt, type: 'text/plain; charset=utf-8', cache: 'public, max-age=3600' },
      };
      const feed = seoRoutes[url.pathname];
      if (feed) {
        const xml = feed.body();
        return withSecurityHeaders(
          new Response(request.method === 'HEAD' ? null : xml, {
            status: 200,
            headers: {
              'Content-Type': feed.type,
              'Cache-Control': feed.cache,
              'Access-Control-Allow-Origin': '*',
            },
          })
        );
      }
    }
    const assetResp = await env.ASSETS.fetch(request);
    if (
      PUBLIC_MEDIA_ASSET_RE.test(url.pathname) &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const headers = new Headers(assetResp.headers);
      headers.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      headers.delete('X-Frame-Options');
      headers.delete('Content-Security-Policy');
      return new Response(request.method === 'HEAD' ? null : assetResp.body, {
        status: assetResp.status,
        statusText: assetResp.statusText,
        headers,
      });
    }
    const contentType = String(assetResp.headers.get('Content-Type') || '').toLowerCase();
    if (contentType.includes('text/html') && (request.method === 'GET' || request.method === 'HEAD')) {
      const isPrivateRoute =
        url.pathname === '/app' ||
        url.pathname.startsWith('/app/') ||
        url.pathname.startsWith('/cli-connect');
      const headers = new Headers(assetResp.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      headers.delete('etag');
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set(
        'Cache-Control',
        isPrivateRoute ? 'no-store' : 'public, max-age=300, stale-while-revalidate=3600'
      );
      if (request.method === 'HEAD') {
        return withSecurityHeaders(
          new Response(null, { status: assetResp.status, statusText: assetResp.statusText, headers })
        );
      }
      const html = injectRouteSeo(await assetResp.text(), url.pathname);
      return withSecurityHeaders(
        new Response(html, { status: assetResp.status, statusText: assetResp.statusText, headers })
      );
    }
    return withSecurityHeaders(assetResp);
  },

  async scheduled(_event, env) {
    const now = Date.now();
    const rateCutoff = now - 24 * 60 * 60 * 1000;
    const analyticsCutoff = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await Promise.all([
        env.DB.prepare('DELETE FROM refresh_tokens WHERE expires_at_ms < ?1 OR (revoked_at_ms > 0 AND revoked_at_ms < ?2)').bind(now, now - 24 * 60 * 60 * 1000).run(),
        env.DB.prepare('DELETE FROM email_otps WHERE expires_at_ms < ?1').bind(now - 60 * 60 * 1000).run().catch(() => {}),
        env.DB.prepare('DELETE FROM oauth_states WHERE expires_at_ms < ?1').bind(now - 60 * 60 * 1000).run().catch(() => {}),
        env.DB.prepare('DELETE FROM oauth_exchange_codes WHERE expires_at_ms < ?1').bind(now - 60 * 60 * 1000).run().catch(() => {}),
        env.DB.prepare('DELETE FROM cli_handoff_codes WHERE expires_at_ms < ?1').bind(now - 60 * 60 * 1000).run().catch(() => {}),
        env.DB.prepare('DELETE FROM auth_lockouts WHERE locked_until_ms < ?1').bind(now - 24 * 60 * 60 * 1000).run().catch(() => {}),
        env.DB.prepare('DELETE FROM dream_leases WHERE expires_at_ms < ?1').bind(now).run().catch(() => {}),
        env.DB.prepare('DELETE FROM rate_limits WHERE ts_ms < ?1').bind(rateCutoff).run(),
        env.DB.prepare('DELETE FROM analytics_events WHERE created_at < ?1').bind(analyticsCutoff).run(),
        env.DB.prepare('DELETE FROM email_logs WHERE created_at < ?1').bind(analyticsCutoff).run().catch(() => {}),
        env.DB.prepare('DELETE FROM admin_activity_events WHERE created_at < ?1').bind(analyticsCutoff).run().catch(() => {}),
      ]);
    } catch (err) {
      console.error('Scheduled cleanup error:', err);
    }
  },
};
