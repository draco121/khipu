// Vigill Cloud — Zero-Knowledge Sync Relay, Edge Auth & SaaS API (Cloudflare Workers + D1)

import {
  buildAccountDeletedEmail,
  buildBillingEventEmail,
  buildCloudWipedEmail,
  buildContactInquiryEmail,
  buildDevicePairedEmail,
  buildDeviceRevokedEmail,
  buildInboundForwardEmail,
  buildPasswordChangedEmail,
  buildTeamInviteEmail,
  buildWelcomeEmail,
} from './email-templates.js';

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
]);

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

const PQC_ALGORITHM_V3 = 'ml-kem-768-x25519-xchacha20poly1305';
const PQC_MLKEM768_EK_HEX_LEN = 2368; // 1184 bytes * 2
const HEX_PQC_EK_RE = /^[a-f0-9]{2368}$/;

const PLAN_LIMITS = {
  free: { maxDevices: 2, maxBundles: 100, maxVaults: 1 },
  pro: { maxDevices: 10, maxBundles: 5000, maxVaults: 10 },
  team: { maxDevices: 50, maxBundles: 25000, maxVaults: 50 },
};

const DREAM_MONTHLY_QUOTA = {
  free: 0,
  pro: 500,
  team: 2500,
};

const DREAM_MODELS = [
  {
    id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    label: 'Llama 3.3 70B Fast',
    description: 'Balanced quality and speed for daily consolidation.',
    recommended: true,
  },
  {
    id: '@cf/qwen/qwen2.5-coder-32b-instruct',
    label: 'Qwen 2.5 Coder 32B',
    description: 'Strong code-symbol and architecture understanding.',
    recommended: false,
  },
  {
    id: '@cf/openai/gpt-oss-120b',
    label: 'GPT-OSS 120B',
    description: 'Deep reasoning for large messy memory graphs.',
    recommended: false,
  },
  {
    id: '@cf/openai/gpt-oss-20b',
    label: 'GPT-OSS 20B',
    description: 'Fast lightweight cleanup with minimal token use.',
    recommended: false,
  },
];

const DREAM_MODEL_IDS = new Set(DREAM_MODELS.map((m) => m.id));
const VALID_DREAM_MODES = new Set(['managed', 'byok', 'acp', 'local']);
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
  'You are Vigill Dream, a careful sleep-time memory consolidation engine for a software project.',
  'Given a JSON array of active engineering memories (each with id, kind, trust, title, body, createdAt, tags, anchors):',
  '1. Merge genuinely complementary memories into concise, durable syntheses (referencing >=2 source_ids).',
  '2. Identify direct contradictions and resolve them in contradictions (keep newer or higher-trust winner_id; list loser_ids). Never pick a t0 capsule as a loser.',
  '3. Flag obsolete or redundant low-trust notes in archive_stale (never t0 capsules).',
  '4. Respond ONLY with valid JSON matching this schema (no prose outside JSON):',
  '{"summary":"one short sentence","syntheses":[{"source_ids":["..."],"title":"...","body":"...","kind":"fact|decision|procedure|preference|dead_end","trust_tier":"t1|t2|t3","tags":["..."]}],"contradictions":[{"winner_id":"...","loser_ids":["..."],"reason":"..."}],"archive_stale":[{"id":"...","reason":"..."}]}',
  'If nothing needs consolidation, return empty arrays.',
].join('\n');

function currentMonthKey() {
  return new Date().toISOString().slice(0, 7);
}

function extractDreamJsonPlan(rawText) {
  const trimmed = String(rawText || '').trim();
  const tryParse = (s) => {
    try {
      const obj = JSON.parse(s);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return {
          summary: typeof obj.summary === 'string' ? obj.summary : '',
          syntheses: Array.isArray(obj.syntheses) ? obj.syntheses : [],
          contradictions: Array.isArray(obj.contradictions) ? obj.contradictions : [],
          archive_stale: Array.isArray(obj.archive_stale) ? obj.archive_stale : [],
        };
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

async function getDreamUsage(env, ownerId, plan) {
  const monthKey = currentMonthKey();
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM dream_runs
     WHERE owner_id = ?1 AND month_key = ?2 AND mode = 'managed' AND dry_run = 0`
  )
    .bind(ownerId, monthKey)
    .first();
  return {
    monthKey,
    monthlyRunsUsed: Number(row?.cnt || 0),
    monthlyQuota: DREAM_MONTHLY_QUOTA[plan] ?? DREAM_MONTHLY_QUOTA.free,
  };
}

async function ensureDreamConfig(env, ownerId, plan = 'free') {
  const isPaid = plan === 'pro' || plan === 'team';
  const defaultMode = isPaid ? 'managed' : 'acp';
  const existing = await env.DB.prepare('SELECT * FROM dream_configs WHERE owner_id = ?1')
    .bind(ownerId)
    .first();
  if (existing) {
    const rawMode = existing.mode || defaultMode;
    const effectiveMode = !isPaid && rawMode === 'managed' ? 'acp' : rawMode;
    return {
      enabled: Boolean(existing.enabled),
      mode: effectiveMode,
      model: existing.model || (effectiveMode === 'managed' ? DREAM_MODELS[0].id : 'default'),
      acpAgent: existing.acp_agent || 'agy',
      byokProvider: existing.byok_provider || 'openai',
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
    idleMinutes: 60,
    minHoursBetweenRuns: 12,
    minNewCapsules: 4,
    updatedAt: null,
  };
}

const PLAN_CATALOG = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Free forever on your computer, plus private sync across two laptops.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    maxDevices: PLAN_LIMITS.free.maxDevices,
    maxBundles: PLAN_LIMITS.free.maxBundles,
    maxVaults: PLAN_LIMITS.free.maxVaults,
    highlights: [
      'Unlimited local memory on your computer',
      'All 6 AI coding tools (Claude Code, Cursor, Antigravity, Codex, Windsurf, OpenCode)',
      '1 encrypted vault (ML-KEM-768 PQC)',
      'Private cloud sync across up to 2 devices & 100 backups',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For power builders working across laptops, cloud desktops, and large projects.',
    monthlyUsd: 12,
    yearlyUsd: 10,
    maxDevices: PLAN_LIMITS.pro.maxDevices,
    maxBundles: PLAN_LIMITS.pro.maxBundles,
    maxVaults: PLAN_LIMITS.pro.maxVaults,
    popular: true,
    highlights: [
      'Everything in Free',
      'Up to 10 isolated vaults (ML-KEM-768 PQC)',
      'Managed Cloud Dreaming (500 runs/mo, zero setup)',
      'Up to 10 synced devices & 5,000 encrypted backups',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    tagline: 'Shared encrypted memory vaults so your whole engineering team never repeats a mistake.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    perSeat: true,
    maxDevices: PLAN_LIMITS.team.maxDevices,
    maxBundles: PLAN_LIMITS.team.maxBundles,
    maxVaults: PLAN_LIMITS.team.maxVaults,
    highlights: [
      'Everything in Pro, per team member',
      'Up to 50 shared & org vaults (ML-KEM-768 PQC)',
      'GitHub PR & CI updates with private local drafts',
      'Role-based access & instant offboarding revocation',
    ],
  },
];

const HEX_16_RE = /^[a-f0-9]{16}$/;
const HEX_48_RE = /^[a-f0-9]{48}$/;
const HEX_64_RE = /^[a-f0-9]{64}$/;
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

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    },
  });
}

async function readJsonBody(request, maxBytes = 1_500_000) {
  const clHeader = request.headers.get('Content-Length');
  if (clHeader && Number(clHeader) > maxBytes) {
    return { __error: 'payload_too_large' };
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    return { __error: 'payload_too_large' };
  }
  if (!text) return {};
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
  return jsonResp({ error: 'invalid_json', message: 'Request body must be valid JSON.' }, 400);
}

async function nextMonotonicSeq(env, table, scopeCol, scopeVal) {
  const allowed =
    table === 'sync_deltas'
      ? 'sync_deltas'
      : table === 'vault_sync_deltas'
        ? 'vault_sync_deltas'
        : 'team_sync_deltas';
  const col = scopeCol === 'vault_id' ? 'vault_id' : 'owner_id';
  const row = await env.DB.prepare(`SELECT COALESCE(MAX(seq), 0) AS m FROM ${allowed} WHERE ${col} = ?1`)
    .bind(scopeVal)
    .first();
  return Math.max(Date.now(), Number(row?.m || 0) + 1);
}

async function issueSessionTokens(env, user, deviceId = '') {
  const nowSec = Math.floor(Date.now() / 1000);
  const idToken = await signJwt(
    {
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
  try {
    await env.DB.prepare(
      'INSERT INTO refresh_tokens (token_hash, uid, device_id, expires_at_ms, created_at) VALUES (?1, ?2, ?3, ?4, ?5)'
    )
      .bind(tokenHash, user.uid, String(deviceId || ''), Date.now() + REFRESH_TTL_MS, nowIso())
      .run();
  } catch {
    await env.DB.prepare(
      'INSERT INTO refresh_tokens (token_hash, uid, expires_at_ms, created_at) VALUES (?1, ?2, ?3, ?4)'
    )
      .bind(tokenHash, user.uid, Date.now() + REFRESH_TTL_MS, nowIso())
      .run();
  }
  return { idToken, refreshToken };
}

async function revokeDeviceTokens(env, uid, deviceId) {
  if (!uid || !deviceId) return;
  try {
    await env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1 AND device_id = ?2')
      .bind(uid, deviceId)
      .run();
  } catch {
    // Pre-migration database without device_id column
  }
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
    const planLimits = PLAN_LIMITS[existing.plan] || PLAN_LIMITS.free;
    return {
      ownerId: existing.owner_id,
      email: existing.email,
      plan: existing.plan,
      maxDevices: existing.max_devices,
      maxBundles: existing.max_bundles,
      maxVaults: planLimits.maxVaults,
      bundleCount: existing.bundle_count,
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
    maxVaults: PLAN_LIMITS.free.maxVaults,
    bundleCount: 0,
    polarCustomerId: '',
    polarSubscriptionId: '',
    subscriptionStatus: 'free',
    createdAt: ts,
    updatedAt: ts,
  };
}

function slugifyVaultName(name) {
  const s = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || 'vault';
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

async function ensureDefaultVault(env, uid) {
  const res = await env.DB.prepare(
    'SELECT * FROM user_vaults WHERE owner_id = ?1 ORDER BY created_at ASC LIMIT 1'
  )
    .bind(uid)
    .all();
  const rows = res.results || [];
  if (rows.length > 0) {
    return rows[0];
  }
  const vaultId = `vlt_${randomHex(8)}`;
  const ts = nowIso();
  await env.DB.prepare(
    `INSERT INTO user_vaults (vault_id, owner_id, name, slug, pqc_algorithm, created_at, updated_at)
     VALUES (?1, ?2, 'Personal', 'personal', ?3, ?4, ?4)`
  )
    .bind(vaultId, uid, PQC_ALGORITHM_V3, ts)
    .run();
  return {
    vault_id: vaultId,
    owner_id: uid,
    name: 'Personal',
    slug: 'personal',
    pqc_algorithm: PQC_ALGORITHM_V3,
    created_at: ts,
    updated_at: ts,
  };
}

async function getVaultPeerKeys(env, uid, vaultId) {
  const [bindingsRes, devicesRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM device_vaults WHERE owner_id = ?1 AND vault_id = ?2')
      .bind(uid, vaultId)
      .all(),
    env.DB.prepare('SELECT id, name, key_fingerprint, status FROM devices WHERE owner_id = ?1')
      .bind(uid)
      .all(),
  ]);
  const devById = new Map((devicesRes.results || []).map((d) => [d.id, d]));
  const peers = [];
  for (const b of bindingsRes.results || []) {
    const d = devById.get(b.device_id);
    if (!d || d.status !== 'active') continue;
    if (!b.pqc_pubkey_hex || !b.x25519_pubkey_hex) continue;
    peers.push({
      deviceId: d.id,
      deviceName: d.name,
      deviceFingerprint: d.key_fingerprint,
      pqcAlgorithm: b.pqc_algorithm || PQC_ALGORITHM_V3,
      pqcPubkeyHex: b.pqc_pubkey_hex,
      x25519PubkeyHex: b.x25519_pubkey_hex,
    });
  }
  return peers;
}

async function listUserVaults(env, uid) {
  await ensureDefaultVault(env, uid);
  const [vaultRes, bindRes, devRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM user_vaults WHERE owner_id = ?1 ORDER BY created_at ASC')
      .bind(uid)
      .all(),
    env.DB.prepare('SELECT * FROM device_vaults WHERE owner_id = ?1')
      .bind(uid)
      .all(),
    env.DB.prepare('SELECT id, name, platform, key_fingerprint, status FROM devices WHERE owner_id = ?1')
      .bind(uid)
      .all(),
  ]);
  const devById = new Map((devRes.results || []).map((d) => [d.id, d]));
  const bindingsByVault = new Map();
  for (const b of bindRes.results || []) {
    const list = bindingsByVault.get(b.vault_id) || [];
    const d = devById.get(b.device_id);
    if (d) {
      list.push({
        deviceId: d.id,
        name: d.name,
        platform: d.platform,
        keyFingerprint: d.key_fingerprint,
        status: d.status,
        pqcAlgorithm: b.pqc_algorithm || PQC_ALGORITHM_V3,
        hasPqcKey: Boolean(b.pqc_pubkey_hex),
        pqcPubkeyHex: b.pqc_pubkey_hex || '',
        x25519PubkeyHex: b.x25519_pubkey_hex || '',
        boundAt: b.bound_at,
      });
    }
    bindingsByVault.set(b.vault_id, list);
  }
  return (vaultRes.results || []).map((v) => {
    const devices = bindingsByVault.get(v.vault_id) || [];
    return {
      vaultId: v.vault_id,
      name: v.name,
      slug: v.slug,
      pqcAlgorithm: v.pqc_algorithm || PQC_ALGORITHM_V3,
      deviceCount: devices.filter((d) => d.status === 'active').length,
      devices,
      createdAt: v.created_at,
      updatedAt: v.updated_at,
    };
  });
}

async function bindDeviceToVault(
  env,
  uid,
  { deviceId, vaultId, pqcAlgorithm = PQC_ALGORITHM_V3, pqcPubkeyHex = '', x25519PubkeyHex = '' }
) {
  const ts = nowIso();
  const cleanAlg = String(pqcAlgorithm || PQC_ALGORITHM_V3).trim().slice(0, 64) || PQC_ALGORITHM_V3;
  await env.DB.prepare(
    `INSERT INTO device_vaults (device_id, owner_id, vault_id, pqc_algorithm, pqc_pubkey_hex, x25519_pubkey_hex, bound_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(device_id) DO UPDATE SET
       vault_id = excluded.vault_id,
       pqc_algorithm = excluded.pqc_algorithm,
       pqc_pubkey_hex = CASE WHEN excluded.pqc_pubkey_hex != '' THEN excluded.pqc_pubkey_hex ELSE device_vaults.pqc_pubkey_hex END,
       x25519_pubkey_hex = CASE WHEN excluded.x25519_pubkey_hex != '' THEN excluded.x25519_pubkey_hex ELSE device_vaults.x25519_pubkey_hex END,
       bound_at = excluded.bound_at`
  )
    .bind(deviceId, uid, vaultId, cleanAlg, pqcPubkeyHex, x25519PubkeyHex, ts)
    .run();
  return ts;
}

async function resolveOrCreateVaultForLogin(env, uid, account, { vaultId = '', newVaultName = '' } = {}) {
  const trimmedNew = String(newVaultName || '').trim().slice(0, 64);
  if (trimmedNew) {
    const existingVaults = await listUserVaults(env, uid);
    const maxVaults = account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults;
    if (existingVaults.length >= maxVaults) {
      return {
        error: jsonResp(
          {
            error: 'vault_quota_exceeded',
            plan: account.plan,
            maxVaults,
            message: `Free plan is limited to ${maxVaults} vault. Upgrade to Pro or Team for multiple vaults.`,
          },
          402
        ),
      };
    }
    const id = `vlt_${randomHex(8)}`;
    const slug = slugifyVaultName(trimmedNew);
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO user_vaults (vault_id, owner_id, name, slug, pqc_algorithm, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`
    )
      .bind(id, uid, trimmedNew, slug, PQC_ALGORITHM_V3, ts)
      .run();
    return { vault: { vaultId: id, name: trimmedNew, slug, pqcAlgorithm: PQC_ALGORITHM_V3 } };
  }

  const trimmedId = String(vaultId || '').trim();
  if (trimmedId) {
    const found = await env.DB.prepare(
      'SELECT * FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2'
    )
      .bind(trimmedId, uid)
      .first();
    if (!found) {
      return { error: jsonResp({ error: 'vault_not_found', message: 'Selected vault was not found.' }, 404) };
    }
    return {
      vault: {
        vaultId: found.vault_id,
        name: found.name,
        slug: found.slug,
        pqcAlgorithm: found.pqc_algorithm || PQC_ALGORITHM_V3,
      },
    };
  }

  const def = await ensureDefaultVault(env, uid);
  return {
    vault: {
      vaultId: def.vault_id,
      name: def.name,
      slug: def.slug,
      pqcAlgorithm: def.pqc_algorithm || PQC_ALGORITHM_V3,
    },
  };
}

async function checkRateLimit(env, key, maxHits, windowMs) {
  const cutoff = Date.now() - windowMs;
  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?1 AND ts_ms < ?2')
    .bind(key, cutoff)
    .run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM rate_limits WHERE key = ?1')
    .bind(key)
    .first();
  if ((row?.cnt || 0) >= maxHits) {
    return true;
  }
  await env.DB.prepare('INSERT INTO rate_limits (key, ts_ms) VALUES (?1, ?2)')
    .bind(key, Date.now())
    .run();
  return false;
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

function formatDeltaSummary(r) {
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
  return {
    id: r.doc_id,
    ownerId: r.owner_id,
    deviceId: r.device_id,
    keyFingerprint: r.key_fingerprint,
    version: r.version,
    algorithm: r.algorithm,
    nonceHex: r.nonce_hex,
    ciphertextHex: preview,
    ciphertextBytes: Math.floor(hexLen / 2),
    eventCount: r.event_count,
    bundleDigest: r.bundle_digest,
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
  const [legacyRow, vaultRow] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM sync_deltas WHERE owner_id = ?1').bind(ownerId).first(),
    env.DB
      .prepare('SELECT COUNT(*) AS cnt FROM vault_sync_deltas WHERE owner_id = ?1')
      .bind(ownerId)
      .first()
      .catch(() => ({ cnt: 0 })),
  ]);
  return Number(legacyRow?.cnt || 0) + Number(vaultRow?.cnt || 0);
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
  if (pid === String(env.POLAR_PRODUCT_TEAM_MONTHLY || '').trim() || pid === String(env.POLAR_PRODUCT_TEAM_YEARLY || '').trim()) {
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

        for (const sub of activeSubs.slice(1)) {
          let candidatePlan = String(
            sub?.metadata?.plan || resolvePlanFromPolarProductId(env, sub?.product_id) || 'pro'
          )
            .trim()
            .toLowerCase();
          if (!PLAN_LIMITS[candidatePlan]) candidatePlan = 'pro';
          if (candidatePlan === 'team' && bestPlan !== 'team') {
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

async function sendResendEmail(env, { to, subject, text, html, replyTo, idempotencyKey }) {
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return { ok: false, skipped: true, error: 'missing_api_key' };
  }
  const rawList = Array.isArray(to) ? to : [to];
  const recipients = rawList
    .map((addr) => extractBareEmail(addr))
    .filter(Boolean);
  if (recipients.length === 0) {
    return { ok: false, skipped: true, error: 'no_valid_recipients' };
  }
  const from = String(env.RESEND_FROM || 'Vigill <hello@vigill.dev>').trim();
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
      return { ok: false, status: res.status, error: errText };
    }
    let id = '';
    try {
      id = String((await res.json())?.id || '');
    } catch {}
    return { ok: true, status: res.status, id };
  } catch (err) {
    console.error('Resend send error:', err?.message || err);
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
  { deviceName, platform, keyFingerprint, origin, ctx, sourcePath = '/cli-auth' }
) {
  const uid = String(user.uid);
  const email = String(user.email || '');
  const displayName = String(user.display_name || user.displayName || email.split('@')[0] || 'Developer');
  const cleanName = String(deviceName || 'Developer Machine').trim().slice(0, 80) || 'Developer Machine';
  const cleanPlatform = String(platform || 'unknown').trim().slice(0, 40) || 'unknown';

  const account = await ensureAccount(env, uid, email);
  const devRes = await env.DB.prepare('SELECT * FROM devices WHERE owner_id = ?1')
    .bind(uid)
    .all();
  const devices = devRes.results || [];
  const existing = devices.find((d) => d.key_fingerprint === keyFingerprint);
  const activeCount = devices.filter((d) => d.status === 'active').length;

  let deviceId;
  let notifyPaired = false;
  const ts = nowIso();
  if (existing) {
    if (existing.status !== 'active' && activeCount >= account.maxDevices) {
      return {
        error: jsonResp(
          {
            error: 'device_quota_exceeded',
            plan: account.plan,
            maxDevices: account.maxDevices,
            message: `Active device limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke an unused device or upgrade.`,
          },
          402
        ),
      };
    }
    deviceId = existing.id;
    notifyPaired = existing.status !== 'active';
    await env.DB.prepare('UPDATE devices SET name = ?, status = ?, platform = ?, last_sync_at = ? WHERE id = ?')
      .bind(cleanName, 'active', cleanPlatform, ts, deviceId)
      .run();
  } else {
    if (activeCount >= account.maxDevices) {
      return {
        error: jsonResp(
          {
            error: 'device_quota_exceeded',
            plan: account.plan,
            maxDevices: account.maxDevices,
            message: `Active device limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke an unused device or upgrade.`,
          },
          402
        ),
      };
    }
    deviceId = `dev_${randomHex(10)}`;
    notifyPaired = true;
    await env.DB.prepare(
      `INSERT INTO devices (id, owner_id, name, platform, key_fingerprint, status, created_at, last_sync_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?6, ?6)`
    )
      .bind(deviceId, uid, cleanName, cleanPlatform, keyFingerprint, ts)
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
    if (ctx?.waitUntil) {
      ctx.waitUntil(pairedPromise);
      ctx.waitUntil(pairedTrack);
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

  // --- Health ---
  if (method === 'GET' && pathname === '/api/health') {
    return jsonResp({ ok: true, service: 'vigill-cloud', version: '0.1.0' });
  }

  // --- Built-In Edge Authentication ---
  if (method === 'POST' && pathname === '/api/v1/auth/register') {
    const ip = getClientIp(request);
    if (await checkRateLimit(env, `auth:${ip}`, 15, 10 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes.' }, 429);
    }
    const body = await readJsonBody(request);
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const displayName = String(body?.displayName || '').trim().slice(0, 80);
    const acceptedTerms = body?.acceptedTerms === true;
    const consentVersion = String(body?.consentVersion || CONSENT_VERSION_DEFAULT).trim().slice(0, 32) || CONSENT_VERSION_DEFAULT;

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
      `INSERT INTO users (uid, email, password_hash, password_salt, display_name, terms_accepted_at, privacy_accepted_at, consent_version, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?6, ?6)`
    )
      .bind(uid, email, hash, salt, name, ts, consentVersion)
      .run();
    await ensureAccount(env, uid, email);
    const tokens = await issueSessionTokens(env, { uid, email, display_name: name });
    const appOrigin = inferPublicOrigin(request);
    const welcomeMail = buildWelcomeEmail({ name, origin: appOrigin });
    const welcomePromise = sendResendEmail(env, {
      to: email,
      ...welcomeMail,
      idempotencyKey: `welcome/${uid}`,
    });
    const trackPromise = recordAnalyticsEvent(env, {
      eventName: 'signup_completed',
      uid,
      path: '/app',
      meta: { consentVersion },
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(welcomePromise);
      ctx.waitUntil(trackPromise);
    } else {
      await trackPromise;
    }
    return jsonResp(
      {
        uid,
        email,
        displayName: name,
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      201
    );
  }

  if (method === 'POST' && pathname === '/api/v1/auth/login') {
    const ip = getClientIp(request);
    if (await checkRateLimit(env, `auth:${ip}`, 20, 10 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many sign-in attempts. Please wait a few minutes.' }, 429);
    }
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');

    if (!EMAIL_RE.test(email) || !password || password.length > 128) {
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 400);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
    if (!user) {
      await hashPassword(password, DUMMY_PBKDF2_SALT);
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }
    const candidateHash = await hashPassword(password, user.password_salt);
    if (!timingSafeEqualStr(candidateHash, user.password_hash)) {
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }
    await ensureAccount(env, user.uid, user.email);
    const tokens = await issueSessionTokens(env, user);
    return jsonResp({
      uid: user.uid,
      email: user.email,
      displayName: user.display_name || user.email.split('@')[0],
      idToken: tokens.idToken,
      refreshToken: tokens.refreshToken,
    });
  }

  if (method === 'POST' && pathname === '/api/v1/auth/refresh') {
    const ip = getClientIp(request);
    if (await checkRateLimit(env, `refresh:${ip}`, 60, 10 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many token refresh attempts. Please wait a few minutes.' }, 429);
    }
    let refreshToken = '';
    const ct = request.headers.get('Content-Type') || '';
    if (ct.includes('application/x-www-form-urlencoded')) {
      const form = new URLSearchParams(await request.text());
      refreshToken = String(form.get('refresh_token') || form.get('refreshToken') || '').trim();
    } else {
      const body = await readJsonBody(request);
      refreshToken = String(body?.refreshToken || body?.refresh_token || '').trim();
    }
    if (!refreshToken) {
      return jsonResp({ error: 'missing_refresh_token' }, 400);
    }
    const hash = await sha256Hex(refreshToken);
    const row = await env.DB.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?1')
      .bind(hash)
      .first();
    if (!row || Date.now() > row.expires_at_ms) {
      if (row) {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?1').bind(hash).run();
      }
      return jsonResp({ error: 'invalid_refresh_token' }, 401);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1').bind(row.uid).first();
    if (!user) {
      return jsonResp({ error: 'user_not_found' }, 401);
    }
    // Rotate refresh token preserving device_id binding
    await env.DB.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?1').bind(hash).run();
    const tokens = await issueSessionTokens(env, user, row.device_id || '');
    return jsonResp({
      uid: user.uid,
      email: user.email,
      displayName: user.display_name || user.email.split('@')[0],
      idToken: tokens.idToken,
      refreshToken: tokens.refreshToken,
      id_token: tokens.idToken,
      refresh_token: tokens.refreshToken,
    });
  }

  if (method === 'POST' && pathname === '/api/v1/auth/logout') {
    const body = await readJsonBody(request);
    const refreshToken = String(body?.refreshToken || '').trim();
    if (refreshToken) {
      const hash = await sha256Hex(refreshToken);
      await env.DB.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?1').bind(hash).run();
    }
    return jsonResp({ ok: true });
  }

  if (method === 'GET' && pathname === '/api/v1/auth/me') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    return jsonResp({
      uid: auth.user.uid,
      email: auth.user.email,
      displayName: auth.user.displayName,
    });
  }

  if (method === 'PATCH' && pathname === '/api/v1/auth/profile') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const body = await readJsonBody(request);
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
    if (await checkRateLimit(env, `pw:${auth.user.uid}:${ip}`, 10, 10 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many password change attempts. Please wait a few minutes.' }, 429);
    }
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const currentPassword = String(body?.currentPassword || '');
    const newPassword = String(body?.newPassword || '');
    if (!currentPassword || currentPassword.length > 128) {
      return jsonResp({ error: 'missing_current_password', message: 'Enter your current password.' }, 400);
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return jsonResp({ error: 'invalid_new_password', message: 'New password must be 8-128 characters.' }, 400);
    }
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1')
      .bind(auth.user.uid)
      .first();
    if (!userRow) {
      return jsonResp({ error: 'user_not_found' }, 404);
    }
    const candidateHash = await hashPassword(currentPassword, userRow.password_salt);
    if (!timingSafeEqualStr(candidateHash, userRow.password_hash)) {
      return jsonResp({ error: 'wrong_password', message: 'Current password is incorrect.' }, 401);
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
    return jsonResp({ ok: true, idToken: tokens.idToken, refreshToken: tokens.refreshToken });
  }

  // --- Workspace Snapshot (replaces Firestore client snapshots) ---
  if (method === 'GET' && pathname === '/api/v1/workspace') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const [devRes, deltaRes] = await Promise.all([
      env.DB.prepare('SELECT * FROM devices WHERE owner_id = ?1 ORDER BY last_sync_at DESC')
        .bind(auth.user.uid)
        .all(),
      env.DB.prepare(
        `SELECT doc_id, owner_id, device_id, key_fingerprint, version, algorithm, nonce_hex,
                LENGTH(ciphertext_hex) AS ciphertext_hex_len,
                SUBSTR(ciphertext_hex, 1, 281) AS ciphertext_preview,
                event_count, bundle_digest, seq, created_at
         FROM sync_deltas WHERE owner_id = ?1 ORDER BY seq DESC LIMIT 200`
      )
        .bind(auth.user.uid)
        .all(),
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

    let vaults = [];
    try {
      vaults = await listUserVaults(env, auth.user.uid);
      const vaultByDevice = new Map();
      for (const v of vaults) {
        for (const vd of v.devices || []) {
          vaultByDevice.set(vd.deviceId, {
            vaultId: v.vaultId,
            vaultName: v.name,
            pqcAlgorithm: vd.pqcAlgorithm || v.pqcAlgorithm || PQC_ALGORITHM_V3,
            hasPqcKey: Boolean(vd.hasPqcKey),
          });
        }
      }
      for (const fd of formattedDevices) {
        const vb = vaultByDevice.get(fd.id);
        if (vb) {
          fd.vaultId = vb.vaultId;
          fd.vaultName = vb.vaultName;
          fd.pqcAlgorithm = vb.pqcAlgorithm;
          fd.hasPqcKey = vb.hasPqcKey;
        }
      }
    } catch {
      vaults = [];
    }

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
      account,
      devices: formattedDevices,
      vaults,
      deltas: (deltaRes.results || []).map(formatDeltaSummary),
      telemetrySummary,
      recentDreamRuns,
      dreamSummary,
    });
  }

  // --- Account ---
  if (method === 'GET' && pathname === '/api/v1/account') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const activeRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM devices WHERE owner_id = ?1 AND status = 'active'"
    )
      .bind(auth.user.uid)
      .first();
    let vaultCount = 1;
    try {
      const vaultRows = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_vaults WHERE owner_id = ?1')
        .bind(auth.user.uid)
        .first();
      vaultCount = Math.max(0, Number(vaultRows?.cnt || 0));
    } catch {
      vaultCount = 1;
    }
    return jsonResp({
      uid: auth.user.uid,
      email: auth.user.email || account.email,
      plan: account.plan,
      maxDevices: account.maxDevices,
      activeDevices: activeRow?.cnt || 0,
      maxBundles: account.maxBundles,
      bundleCount: account.bundleCount,
      maxVaults: account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults,
      vaultCount,
    });
  }

  // --- Personal / Multi-Vault Management (1 device -> 1 vault, Free=1 vault, Pro/Team=multi-vault) ---
  if (method === 'GET' && pathname === '/api/v1/vaults') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const vaults = await listUserVaults(env, auth.user.uid);
    return jsonResp({
      plan: account.plan,
      maxVaults: account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults,
      vaults,
    });
  }

  if (method === 'POST' && pathname === '/api/v1/vaults') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const name = String(body?.name || '').trim().slice(0, 64);
    if (!name) {
      return jsonResp({ error: 'invalid_vault_name', message: 'Enter a vault name (1–64 characters).' }, 400);
    }
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const existingVaults = await listUserVaults(env, auth.user.uid);
    const maxVaults = account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults;
    if (existingVaults.length >= maxVaults) {
      return jsonResp(
        {
          error: 'vault_quota_exceeded',
          plan: account.plan,
          maxVaults,
          message: `Free plan is limited to ${maxVaults} vault. Upgrade to Pro or Team for multiple vaults.`,
        },
        402
      );
    }
    const vaultId = `vlt_${randomHex(8)}`;
    const slug = slugifyVaultName(name);
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO user_vaults (vault_id, owner_id, name, slug, pqc_algorithm, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`
    )
      .bind(vaultId, auth.user.uid, name, slug, PQC_ALGORITHM_V3, ts)
      .run();
    return jsonResp(
      {
        vault: {
          vaultId,
          name,
          slug,
          pqcAlgorithm: PQC_ALGORITHM_V3,
          deviceCount: 0,
          devices: [],
          createdAt: ts,
          updatedAt: ts,
        },
        plan: account.plan,
        maxVaults,
      },
      201
    );
  }

  const vaultDeleteMatch = pathname.match(/^\/api\/v1\/vaults\/([^/]+)$/);
  if (vaultDeleteMatch && method === 'DELETE') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const vaultId = decodeURIComponent(vaultDeleteMatch[1]).trim();
    const vaultRow = await env.DB.prepare(
      'SELECT * FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2'
    )
      .bind(vaultId, auth.user.uid)
      .first();
    if (!vaultRow) {
      return jsonResp({ error: 'vault_not_found', message: 'Vault not found.' }, 404);
    }
    const existingVaults = await listUserVaults(env, auth.user.uid);
    if (existingVaults.length <= 1) {
      return jsonResp(
        {
          error: 'cannot_delete_last_vault',
          message: 'You must keep at least one vault. Create another vault before deleting this one.',
        },
        400
      );
    }
    const [deltaCntRow, deviceCntRow] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM vault_sync_deltas WHERE owner_id = ?1 AND vault_id = ?2')
        .bind(auth.user.uid, vaultId)
        .first(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM device_vaults WHERE owner_id = ?1 AND vault_id = ?2')
        .bind(auth.user.uid, vaultId)
        .first(),
    ]);
    const deletedDeltas = Number(deltaCntRow?.cnt || 0);
    const detachedDevices = Number(deviceCntRow?.cnt || 0);
    await env.DB.prepare('DELETE FROM vault_sync_deltas WHERE owner_id = ?1 AND vault_id = ?2')
      .bind(auth.user.uid, vaultId)
      .run();
    await env.DB.prepare('DELETE FROM device_vaults WHERE owner_id = ?1 AND vault_id = ?2')
      .bind(auth.user.uid, vaultId)
      .run();
    await env.DB.prepare('DELETE FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2')
      .bind(vaultId, auth.user.uid)
      .run();
    const [legacyRow, vaultRowCnt] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM sync_deltas WHERE owner_id = ?1')
        .bind(auth.user.uid)
        .first(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM vault_sync_deltas WHERE owner_id = ?1')
        .bind(auth.user.uid)
        .first(),
    ]);
    const remainingBundles = Number(legacyRow?.cnt || 0) + Number(vaultRowCnt?.cnt || 0);
    await env.DB.prepare('UPDATE accounts SET bundle_count = ?1, updated_at = ?2 WHERE owner_id = ?3')
      .bind(remainingBundles, nowIso(), auth.user.uid)
      .run();
    return jsonResp({
      ok: true,
      deletedVaultId: vaultId,
      deletedDeltas,
      detachedDevices,
    });
  }

  const vaultAttachMatch = pathname.match(/^\/api\/v1\/vaults\/([^/]+)\/attach$/);
  if (vaultAttachMatch && method === 'POST') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const vaultId = decodeURIComponent(vaultAttachMatch[1]).trim();
    const vaultRow = await env.DB.prepare(
      'SELECT * FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2'
    )
      .bind(vaultId, auth.user.uid)
      .first();
    if (!vaultRow) {
      return jsonResp({ error: 'vault_not_found', message: 'Vault not found.' }, 404);
    }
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
      origin: inferPublicOrigin(request),
      ctx,
      sourcePath: `/api/v1/vaults/${vaultId}/attach`,
    });
    if (reg.error) return reg.error;
    await bindDeviceToVault(env, auth.user.uid, {
      deviceId: reg.deviceId,
      vaultId,
      pqcAlgorithm: body?.pqcAlgorithm || PQC_ALGORITHM_V3,
      pqcPubkeyHex: pqcCheck.pqcPubkeyHex,
      x25519PubkeyHex: pqcCheck.x25519PubkeyHex,
    });
    const peerKeys = await getVaultPeerKeys(env, auth.user.uid, vaultId);
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    return jsonResp({
      ok: true,
      deviceId: reg.deviceId,
      deviceName: reg.deviceName,
      vault: {
        vaultId: vaultRow.vault_id,
        name: vaultRow.name,
        slug: vaultRow.slug,
        pqcAlgorithm: vaultRow.pqc_algorithm || PQC_ALGORITHM_V3,
      },
      plan: account.plan,
      maxVaults: account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults,
      peerKeys,
      idToken: reg.tokens.idToken,
      refreshToken: reg.tokens.refreshToken,
      apiKey: 'vigill-edge',
    });
  }

  // --- Seamless Browser -> CLI Session Handoff (Zero Device Code, Zero Approval Screen) ---
  if (method === 'POST' && pathname === '/api/v1/auth/cli-handoff') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const vaults = await listUserVaults(env, auth.user.uid);
    const tokens = await issueSessionTokens(
      env,
      {
        uid: auth.user.uid,
        email: auth.user.email,
        display_name: auth.user.displayName || auth.user.email.split('@')[0],
      },
      'cli-handoff'
    );
    return jsonResp({
      uid: auth.user.uid,
      email: auth.user.email,
      displayName: auth.user.displayName || auth.user.email.split('@')[0],
      plan: account.plan,
      maxVaults: account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults,
      idToken: tokens.idToken,
      refreshToken: tokens.refreshToken,
      apiKey: 'vigill-edge',
      vaults,
    });
  }

  // --- First-Party Cookieless Analytics Event Ingestion ---
  if (method === 'POST' && pathname === '/api/v1/analytics/event') {
    const ip = getClientIp(request);
    if (await checkRateLimit(env, `analytics:${ip}`, 120, 10 * 60 * 1000)) {
      return jsonResp({ ok: false, error: 'rate_limited' }, 429);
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

  // --- DPDP / GDPR Self-Serve Data Export (JSON) ---
  if (method === 'GET' && pathname === '/api/v1/account/export') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const uid = auth.user.uid;
    const email = String(auth.user.email || '').toLowerCase();

    const [
      userRow,
      accountRow,
      devicesRes,
      deltasRes,
      userVaultsRes,
      deviceVaultsRes,
      vaultDeltasRes,
      dreamCfgRow,
      dreamRunsRes,
      orgMembersRes,
      billingRes,
      upgradeRes,
      telemetryRes,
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
        `SELECT id, name, platform, key_fingerprint, status, created_at, last_sync_at
         FROM devices WHERE owner_id = ?1 ORDER BY created_at DESC`
      ).bind(uid).all(),
      env.DB.prepare(
        `SELECT doc_id, device_id, key_fingerprint, version, algorithm, nonce_hex, ciphertext_hex, event_count, bundle_digest, seq, created_at
         FROM sync_deltas WHERE owner_id = ?1 ORDER BY seq ASC`
      ).bind(uid).all(),
      env.DB.prepare(
        `SELECT vault_id, name, slug, pqc_algorithm, created_at, updated_at
         FROM user_vaults WHERE owner_id = ?1 ORDER BY created_at ASC`
      ).bind(uid).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT device_id, vault_id, pqc_algorithm, pqc_pubkey_hex, x25519_pubkey_hex, bound_at
         FROM device_vaults WHERE owner_id = ?1 ORDER BY bound_at ASC`
      ).bind(uid).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT doc_id, vault_id, device_id, key_fingerprint, version, algorithm, bundle_json, event_count, bundle_digest, seq, created_at
         FROM vault_sync_deltas WHERE owner_id = ?1 ORDER BY seq ASC`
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
    ]);

    const exportPayload = {
      schemaVersion: 2,
      exportedAt: nowIso(),
      note: 'Encrypted sync bundles (syncDeltas and vaultSyncDeltas) contain client-side XChaCha20-Poly1305 / ML-KEM-768 + X25519 ciphertext. Vigill never holds your local decryption keys.',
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
      userVaults: userVaultsRes.results || [],
      deviceVaults: deviceVaultsRes.results || [],
      vaultSyncDeltas: vaultDeltasRes.results || [],
      syncDeltas: deltasRes.results || [],
      dreamConfig: dreamCfgRow || null,
      dreamRuns: dreamRunsRes.results || [],
      orgMemberships: orgMembersRes.results || [],
      billingEvents: billingRes.results || [],
      upgradeRequests: upgradeRes.results || [],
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
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    if (String(body?.confirm || '').trim() !== 'DELETE') {
      return jsonResp({ error: 'confirm_required', message: 'Type DELETE in capital letters to confirm.' }, 400);
    }
    const password = String(body?.password || '');
    if (!password) {
      return jsonResp({ error: 'password_required', message: 'Enter your current password to delete your account.' }, 400);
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

    const candidateHash = await hashPassword(password, userRow.password_salt);
    if (!timingSafeEqualStr(candidateHash, userRow.password_hash)) {
      return jsonResp({ error: 'invalid_credentials', message: 'Current password is incorrect.' }, 403);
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
      env.DB.prepare('DELETE FROM vault_sync_deltas WHERE owner_id = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM device_vaults WHERE owner_id = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM user_vaults WHERE owner_id = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM sync_deltas WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM devices WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM device_telemetry WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM dream_runs WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM dream_configs WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM cli_auth_requests WHERE uid = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM upgrade_requests WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM billing_events WHERE owner_id = ?1').bind(uid).run(),
      env.DB.prepare('DELETE FROM analytics_events WHERE uid = ?1').bind(uid).run().catch(() => {}),
      env.DB.prepare('DELETE FROM sales_inquiries WHERE LOWER(email) = LOWER(?1)').bind(userRow.email).run().catch(() => {}),
      env.DB.prepare('DELETE FROM refresh_tokens WHERE uid = ?1').bind(uid).run(),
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
    const body = await readJsonBody(request);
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
    if ((activeRow?.cnt || 0) >= account.maxDevices) {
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
        await env.DB.prepare('DELETE FROM device_vaults WHERE device_id = ?1').bind(deviceId).run();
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
      });
      if (ctx?.waitUntil) ctx.waitUntil(rmPromise);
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
      if ((activeRow?.cnt || 0) >= account.maxDevices) {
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
        });
        if (ctx?.waitUntil) ctx.waitUntil(revPromise);
      }
    }
    return jsonResp({ id: deviceId, status: nextStatus, name: nextName });
  }

  // --- Direct CLI Account Auth (Auto-Register Device in One Round-Trip) ---
  if (method === 'POST' && pathname === '/api/v1/auth/cli-login') {
    const ip = getClientIp(request);
    if (await checkRateLimit(env, `auth:${ip}`, 20, 10 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many sign-in attempts. Please wait a few minutes.' }, 429);
    }
    const body = await readJsonBody(request, 8192);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const deviceName = String(body?.deviceName || 'Developer Machine').trim().slice(0, 80) || 'Developer Machine';
    const platform = String(body?.platform || 'unknown').trim().slice(0, 40) || 'unknown';
    const keyFingerprint = String(body?.keyFingerprint || '').trim().toLowerCase();

    if (!EMAIL_RE.test(email) || !password || password.length > 128) {
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 400);
    }
    if (!HEX_16_RE.test(keyFingerprint)) {
      return jsonResp({ error: 'invalid_key_fingerprint', message: 'Invalid device key fingerprint.' }, 400);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
    if (!user) {
      await hashPassword(password, DUMMY_PBKDF2_SALT);
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }
    const candidateHash = await hashPassword(password, user.password_salt);
    if (!timingSafeEqualStr(candidateHash, user.password_hash)) {
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }

    const pqcCheck = validatePqcPubkeys(body?.pqcPubkeyHex, body?.x25519PubkeyHex);
    if (pqcCheck.error) {
      return jsonResp({ error: pqcCheck.error, message: pqcCheck.message }, 400);
    }
    const account = await ensureAccount(env, user.uid, user.email);
    const resolvedVault = await resolveOrCreateVaultForLogin(env, user.uid, account, {
      vaultId: body?.vaultId,
      newVaultName: body?.newVaultName,
    });
    if (resolvedVault.error) return resolvedVault.error;

    const reg = await registerOrReactivateDevice(env, user, {
      deviceName,
      platform,
      keyFingerprint,
      origin: inferPublicOrigin(request),
      ctx,
      sourcePath: '/api/v1/auth/cli-login',
    });
    if (reg.error) return reg.error;

    await bindDeviceToVault(env, user.uid, {
      deviceId: reg.deviceId,
      vaultId: resolvedVault.vault.vaultId,
      pqcAlgorithm: body?.pqcAlgorithm || PQC_ALGORITHM_V3,
      pqcPubkeyHex: pqcCheck.pqcPubkeyHex,
      x25519PubkeyHex: pqcCheck.x25519PubkeyHex,
    });
    const [vaults, peerKeys] = await Promise.all([
      listUserVaults(env, user.uid),
      getVaultPeerKeys(env, user.uid, resolvedVault.vault.vaultId),
    ]);

    return jsonResp({
      uid: user.uid,
      email: user.email,
      displayName: user.display_name || user.email.split('@')[0],
      plan: account.plan,
      maxVaults: account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults,
      deviceId: reg.deviceId,
      deviceName: reg.deviceName,
      vault: resolvedVault.vault,
      vaults,
      peerKeys,
      idToken: reg.tokens.idToken,
      refreshToken: reg.tokens.refreshToken,
      apiKey: 'vigill-edge',
    });
  }

  if (method === 'POST' && pathname === '/api/v1/auth/cli-register') {
    const ip = getClientIp(request);
    if (await checkRateLimit(env, `auth:${ip}`, 15, 10 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes.' }, 429);
    }
    const body = await readJsonBody(request, 16384);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const displayName = String(body?.displayName || '').trim().slice(0, 80);
    const acceptedTerms = body?.acceptedTerms === true;
    const consentVersion = String(body?.consentVersion || CONSENT_VERSION_DEFAULT).trim().slice(0, 32) || CONSENT_VERSION_DEFAULT;
    const deviceName = String(body?.deviceName || 'Developer Machine').trim().slice(0, 80) || 'Developer Machine';
    const platform = String(body?.platform || 'unknown').trim().slice(0, 40) || 'unknown';
    const keyFingerprint = String(body?.keyFingerprint || '').trim().toLowerCase();
    const pqcCheck = validatePqcPubkeys(body?.pqcPubkeyHex, body?.x25519PubkeyHex);
    if (pqcCheck.error) {
      return jsonResp({ error: pqcCheck.error, message: pqcCheck.message }, 400);
    }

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
    if (password.length < 8 || password.length > 128) {
      return jsonResp({ error: 'invalid_password', message: 'Password must be at least 8 characters.' }, 400);
    }
    if (!HEX_16_RE.test(keyFingerprint)) {
      return jsonResp({ error: 'invalid_key_fingerprint', message: 'Invalid device key fingerprint.' }, 400);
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
      `INSERT INTO users (uid, email, password_hash, password_salt, display_name, terms_accepted_at, privacy_accepted_at, consent_version, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?6, ?6)`
    )
      .bind(uid, email, hash, salt, name, ts, consentVersion)
      .run();
    const user = { uid, email, display_name: name };
    const appOrigin = inferPublicOrigin(request);
    const reg = await registerOrReactivateDevice(env, user, {
      deviceName,
      platform,
      keyFingerprint,
      origin: appOrigin,
      ctx,
      sourcePath: '/api/v1/auth/cli-register',
    });
    if (reg.error) return reg.error;

    const account = await ensureAccount(env, uid, email);
    const resolvedVault = await resolveOrCreateVaultForLogin(env, uid, account, {
      newVaultName: body?.newVaultName,
    });
    const activeVault = resolvedVault.vault || {
      vaultId: (await ensureDefaultVault(env, uid)).vault_id,
      name: 'Personal',
      slug: 'personal',
      pqcAlgorithm: PQC_ALGORITHM_V3,
    };
    await bindDeviceToVault(env, uid, {
      deviceId: reg.deviceId,
      vaultId: activeVault.vaultId,
      pqcAlgorithm: body?.pqcAlgorithm || PQC_ALGORITHM_V3,
      pqcPubkeyHex: pqcCheck.pqcPubkeyHex,
      x25519PubkeyHex: pqcCheck.x25519PubkeyHex,
    });
    const [vaults, peerKeys] = await Promise.all([
      listUserVaults(env, uid),
      getVaultPeerKeys(env, uid, activeVault.vaultId),
    ]);

    const welcomeMail = buildWelcomeEmail({ name, origin: appOrigin });
    const welcomePromise = sendResendEmail(env, {
      to: email,
      ...welcomeMail,
      idempotencyKey: `welcome/${uid}`,
    });
    const trackPromise = recordAnalyticsEvent(env, {
      eventName: 'signup_completed',
      uid,
      path: '/api/v1/auth/cli-register',
      meta: { consentVersion },
    });
    if (ctx?.waitUntil) {
      ctx.waitUntil(welcomePromise);
      ctx.waitUntil(trackPromise);
    } else {
      await trackPromise;
    }

    return jsonResp(
      {
        uid,
        email,
        displayName: name,
        plan: account.plan,
        maxVaults: account.maxVaults || (PLAN_LIMITS[account.plan] || PLAN_LIMITS.free).maxVaults,
        deviceId: reg.deviceId,
        deviceName: reg.deviceName,
        vault: activeVault,
        vaults,
        peerKeys,
        idToken: reg.tokens.idToken,
        refreshToken: reg.tokens.refreshToken,
        apiKey: 'vigill-edge',
      },
      201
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

  // --- Zero-Knowledge Encrypted Delta Sync Relay (v3 PQC Hybrid + v1 Legacy, Vault-Scoped) ---
  if (method === 'POST' && pathname === '/api/v1/sync/push') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const body = await readJsonBody(request, 1_500_000);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const bundle = body?.bundle;
    const deviceId = String(body?.deviceId || 'cli').trim().slice(0, 128);
    const requestedVaultId = String(body?.vaultId || bundle?.vault_id || '').trim().slice(0, 128);
    const eventCount = Number(body?.eventCount ?? 0);
    const bundleDigest = String(body?.bundleDigest || '').trim().toLowerCase();

    const isV3Pqc =
      bundle &&
      bundle.version === 3 &&
      bundle.algorithm === PQC_ALGORITHM_V3 &&
      Array.isArray(bundle.pqc_recipients) &&
      bundle.pqc_recipients.length > 0;
    const isV1Legacy =
      bundle &&
      bundle.version === 1 &&
      bundle.algorithm === 'xchacha20poly1305';

    if (
      (!isV3Pqc && !isV1Legacy) ||
      !HEX_16_RE.test(String(bundle.key_fingerprint || '')) ||
      !HEX_48_RE.test(String(bundle.nonce_hex || '')) ||
      typeof bundle.ciphertext_hex !== 'string' ||
      bundle.ciphertext_hex.length === 0 ||
      bundle.ciphertext_hex.length > 1_100_000 ||
      !HEX_EVEN_RE.test(bundle.ciphertext_hex) ||
      !HEX_DIGEST_RE.test(bundleDigest)
    ) {
      return jsonResp({ error: 'invalid_encrypted_bundle' }, 400);
    }

    let boundVaultId = requestedVaultId;
    if (deviceId && deviceId !== 'cli') {
      const dev = await env.DB.prepare('SELECT * FROM devices WHERE id = ?1').bind(deviceId).first();
      if (!dev || dev.owner_id !== auth.user.uid || dev.status !== 'active') {
        return jsonResp({ error: 'device_revoked', message: 'This device is revoked or no longer registered.' }, 403);
      }
      await env.DB.prepare('UPDATE devices SET last_sync_at = ?1 WHERE id = ?2')
        .bind(nowIso(), deviceId)
        .run();
      try {
        const dv = await env.DB.prepare('SELECT vault_id FROM device_vaults WHERE device_id = ?1')
          .bind(deviceId)
          .first();
        if (dv?.vault_id) {
          boundVaultId = dv.vault_id;
        }
      } catch {
        // Legacy DB fallback
      }
      if (body?.telemetry && typeof body.telemetry === 'object') {
        try {
          await upsertDeviceTelemetry(env, auth.user.uid, deviceId, body.telemetry);
        } catch {
          // Non-fatal: encrypted sync push still succeeds
        }
      }
    }

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);

    if (boundVaultId) {
      const ownsVault = await env.DB.prepare(
        'SELECT vault_id FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2'
      )
        .bind(boundVaultId, auth.user.uid)
        .first();
      if (!ownsVault) {
        return jsonResp({ error: 'vault_not_found', message: 'Target vault was not found for this account.' }, 404);
      }
      const vDocId = `${auth.user.uid}_${boundVaultId}_${bundleDigest}`;
      const existingV = await env.DB.prepare('SELECT seq FROM vault_sync_deltas WHERE doc_id = ?1')
        .bind(vDocId)
        .first();
      if (existingV) {
        const peerKeys = await getVaultPeerKeys(env, auth.user.uid, boundVaultId);
        return jsonResp({ ok: true, duplicated: true, bundleDigest, vaultId: boundVaultId, seq: existingV.seq, peerKeys });
      }
      const totalCount = await countOwnerBundles(env, auth.user.uid);
      if (totalCount >= account.maxBundles) {
        return jsonResp(
          {
            error: 'bundle_quota_exceeded',
            plan: account.plan,
            maxBundles: account.maxBundles,
            message: `Encrypted bundle limit (${account.maxBundles}) reached on ${account.plan} plan. Run sync compaction or upgrade.`,
          },
          402
        );
      }
      const seq = await nextMonotonicSeq(env, 'vault_sync_deltas', 'owner_id', auth.user.uid);
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO vault_sync_deltas
         (doc_id, owner_id, vault_id, device_id, key_fingerprint, version, algorithm, bundle_json, event_count, bundle_digest, seq, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
      )
        .bind(
          vDocId,
          auth.user.uid,
          boundVaultId,
          deviceId,
          bundle.key_fingerprint,
          bundle.version,
          bundle.algorithm,
          JSON.stringify(bundle),
          Number.isFinite(eventCount) && eventCount >= 0 ? Math.floor(eventCount) : 0,
          bundleDigest,
          seq,
          ts
        )
        .run();
      await env.DB.prepare('UPDATE accounts SET bundle_count = ?1, updated_at = ?2 WHERE owner_id = ?3')
        .bind(totalCount + 1, ts, auth.user.uid)
        .run();
      if (totalCount === 0) {
        const firstSyncTrack = recordAnalyticsEvent(env, {
          eventName: 'first_sync_completed',
          uid: auth.user.uid,
          path: '/api/v1/sync/push',
        });
        if (ctx?.waitUntil) ctx.waitUntil(firstSyncTrack);
      }
      const peerKeys = await getVaultPeerKeys(env, auth.user.uid, boundVaultId);
      return jsonResp({ ok: true, duplicated: false, bundleDigest, vaultId: boundVaultId, seq, peerKeys });
    }

    const docId = `${auth.user.uid}_${bundleDigest}`;
    const existing = await env.DB.prepare('SELECT seq FROM sync_deltas WHERE doc_id = ?1')
      .bind(docId)
      .first();
    if (existing) {
      return jsonResp({ ok: true, duplicated: true, bundleDigest, seq: existing.seq });
    }

    const currentCount = await countOwnerBundles(env, auth.user.uid);
    if (currentCount >= account.maxBundles) {
      return jsonResp(
        {
          error: 'bundle_quota_exceeded',
          plan: account.plan,
          maxBundles: account.maxBundles,
          message: `Encrypted bundle limit (${account.maxBundles}) reached on ${account.plan} plan. Run sync compaction or upgrade.`,
        },
        402
      );
    }

    const seq = await nextMonotonicSeq(env, 'sync_deltas', 'owner_id', auth.user.uid);
    const ts = nowIso();
    await env.DB.prepare(
      `INSERT INTO sync_deltas
       (doc_id, owner_id, device_id, key_fingerprint, version, algorithm, nonce_hex, ciphertext_hex, event_count, bundle_digest, seq, created_at)
       VALUES (?1, ?2, ?3, ?4, 1, 'xchacha20poly1305', ?5, ?6, ?7, ?8, ?9, ?10)`
    )
      .bind(
        docId,
        auth.user.uid,
        deviceId,
        bundle.key_fingerprint,
        bundle.nonce_hex,
        bundle.ciphertext_hex,
        Number.isFinite(eventCount) && eventCount >= 0 ? Math.floor(eventCount) : 0,
        bundleDigest,
        seq,
        ts
      )
      .run();

    await env.DB.prepare('UPDATE accounts SET bundle_count = ?1, updated_at = ?2 WHERE owner_id = ?3')
      .bind(currentCount + 1, ts, auth.user.uid)
      .run();

    if (currentCount === 0) {
      const firstSyncTrack = recordAnalyticsEvent(env, {
        eventName: 'first_sync_completed',
        uid: auth.user.uid,
        path: '/api/v1/sync/push',
      });
      if (ctx?.waitUntil) ctx.waitUntil(firstSyncTrack);
    }

    return jsonResp({ ok: true, duplicated: false, bundleDigest, seq });
  }

  if (method === 'GET' && pathname === '/api/v1/sync/pull') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const deviceId = String(url.searchParams.get('deviceId') || '').trim().slice(0, 128);
    let vaultId = String(url.searchParams.get('vaultId') || '').trim().slice(0, 128);
    if (deviceId && deviceId !== 'cli') {
      const dev = await env.DB.prepare('SELECT owner_id, status FROM devices WHERE id = ?1').bind(deviceId).first();
      if (!dev || dev.owner_id !== auth.user.uid || dev.status !== 'active') {
        return jsonResp({ error: 'device_revoked', message: 'This device is revoked or no longer registered.' }, 403);
      }
      if (!vaultId) {
        try {
          const dv = await env.DB.prepare('SELECT vault_id FROM device_vaults WHERE device_id = ?1')
            .bind(deviceId)
            .first();
          if (dv?.vault_id) vaultId = dv.vault_id;
        } catch {
          // Legacy DB fallback
        }
      }
    }
    const since = Number(url.searchParams.get('since') ?? 0);
    const sinceSeq = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;
    const rawLimit = Number(url.searchParams.get('limit') ?? 100);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(250, Math.floor(rawLimit)) : 100;

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    if (vaultId) {
      const vRes = await env.DB.prepare(
        'SELECT * FROM vault_sync_deltas WHERE owner_id = ?1 AND vault_id = ?2 AND seq > ?3 ORDER BY seq ASC LIMIT ?4'
      )
        .bind(auth.user.uid, vaultId, sinceSeq, limit)
        .all();
      const vRows = vRes.results || [];
      const latestSeq = vRows.reduce((max, r) => Math.max(max, r.seq), sinceSeq);
      const bundles = vRows.map((row) => ({
        bundleDigest: row.bundle_digest,
        seq: row.seq,
        deviceId: row.device_id,
        vaultId: row.vault_id,
        eventCount: row.event_count,
        bundle: JSON.parse(row.bundle_json),
      }));
      const peerKeys = await getVaultPeerKeys(env, auth.user.uid, vaultId);
      return jsonResp({ bundles, latestSeq, vaultId, peerKeys, hasMore: vRows.length === limit, plan: account.plan });
    }

    const res = await env.DB.prepare(
      'SELECT * FROM sync_deltas WHERE owner_id = ?1 AND seq > ?2 ORDER BY seq ASC LIMIT ?3'
    )
      .bind(auth.user.uid, sinceSeq, limit)
      .all();
    const rows = res.results || [];
    const latestSeq = rows.reduce((max, r) => Math.max(max, r.seq), sinceSeq);
    const bundles = rows.map((row) => ({
      bundleDigest: row.bundle_digest,
      seq: row.seq,
      deviceId: row.device_id,
      eventCount: row.event_count,
      bundle: {
        version: row.version,
        algorithm: row.algorithm,
        key_fingerprint: row.key_fingerprint,
        nonce_hex: row.nonce_hex,
        ciphertext_hex: row.ciphertext_hex,
      },
    }));
    return jsonResp({ bundles, latestSeq, hasMore: rows.length === limit, plan: account.plan });
  }

  if (method === 'POST' && pathname === '/api/v1/sync/wipe') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const body = await readJsonBody(request);
    if (String(body?.confirm || '') !== 'WIPE') {
      return jsonResp({ error: 'confirmation_required', message: 'Type WIPE to confirm deleting cloud ciphertext.' }, 400);
    }
    const deleted = await countOwnerBundles(env, auth.user.uid);
    await env.DB.prepare('DELETE FROM sync_deltas WHERE owner_id = ?1')
      .bind(auth.user.uid)
      .run();
    await env.DB.prepare('DELETE FROM vault_sync_deltas WHERE owner_id = ?1')
      .bind(auth.user.uid)
      .run()
      .catch(() => {});
    const wipedAt = nowIso();
    await env.DB.prepare('UPDATE accounts SET bundle_count = 0, updated_at = ?1 WHERE owner_id = ?2')
      .bind(wipedAt, auth.user.uid)
      .run();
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
    const body = await readJsonBody(request);
    const keepDigest = typeof body?.keepDigest === 'string'
      ? body.keepDigest.trim().toLowerCase()
      : '';
    const hasKeepLatest = body?.keepLatest !== undefined && body?.keepLatest !== null;
    const rawKeepLatest = hasKeepLatest ? Number(body.keepLatest) : NaN;
    const validKeepLatest =
      hasKeepLatest && Number.isFinite(rawKeepLatest) && Number.isInteger(rawKeepLatest) && rawKeepLatest >= 1;
    const validKeepDigest = HEX_DIGEST_RE.test(keepDigest);

    if (!validKeepLatest && !validKeepDigest) {
      return jsonResp(
        {
          error: 'invalid_compact_target',
          message: 'Provide keepLatest (number) or keepDigest (64-hex).',
        },
        400
      );
    }

    const before = await countOwnerBundles(env, auth.user.uid);

    if (validKeepLatest) {
      const keepCount = Math.min(1000, Math.max(1, rawKeepLatest));
      await env.DB.prepare(
        `DELETE FROM sync_deltas
         WHERE owner_id = ?1
           AND doc_id NOT IN (
             SELECT doc_id FROM sync_deltas
             WHERE owner_id = ?1
             ORDER BY seq DESC
             LIMIT ?2
           )`
      )
        .bind(auth.user.uid, keepCount)
        .run();
      await env.DB.prepare(
        `DELETE FROM vault_sync_deltas
         WHERE owner_id = ?1
           AND doc_id NOT IN (
             SELECT doc_id FROM vault_sync_deltas
             WHERE owner_id = ?1
             ORDER BY seq DESC
             LIMIT ?2
           )`
      )
        .bind(auth.user.uid, keepCount)
        .run()
        .catch(() => {});
    } else {
      const [targetLegacy, targetVault] = await Promise.all([
        env.DB.prepare(
          'SELECT 1 AS found FROM sync_deltas WHERE owner_id = ?1 AND bundle_digest = ?2 LIMIT 1'
        )
          .bind(auth.user.uid, keepDigest)
          .first(),
        env.DB.prepare(
          'SELECT 1 AS found FROM vault_sync_deltas WHERE owner_id = ?1 AND bundle_digest = ?2 LIMIT 1'
        )
          .bind(auth.user.uid, keepDigest)
          .first()
          .catch(() => null),
      ]);
      if (!targetLegacy && !targetVault) {
        return jsonResp(
          { error: 'digest_not_found', message: 'Target backup digest was not found. No backups were deleted.' },
          404
        );
      }
      await env.DB.prepare('DELETE FROM sync_deltas WHERE owner_id = ?1 AND bundle_digest != ?2')
        .bind(auth.user.uid, keepDigest)
        .run();
      await env.DB.prepare('DELETE FROM vault_sync_deltas WHERE owner_id = ?1 AND bundle_digest != ?2')
        .bind(auth.user.uid, keepDigest)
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

  // --- Organizations, RBAC Keyrings & Shared Repo Vaults ---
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
    const teamCheck = await requireTeamPlan(env, auth.user.uid, auth.user.email);
    if (teamCheck.error) return teamCheck.error;
    const body = await readJsonBody(request);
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
    const webhookSecret = `khipu_whsec_${randomHex(20)}`;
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
    if ((teamCountRow?.cnt || 0) >= ownerAcct.maxBundles) {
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
    if (await checkRateLimit(env, `gh:${vaultId}:${ghIp}`, 120, 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Too many webhook events.' }, 429);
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
        (getPolarProductId(env, 'pro', 'monthly') || getPolarProductId(env, 'pro', 'yearly'))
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
        (getPolarProductId(env, 'pro', 'monthly') || getPolarProductId(env, 'pro', 'yearly'))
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
    const body = await readJsonBody(request);
    const plan = String(body?.plan || '').trim().toLowerCase();
    const interval = String(body?.interval || 'monthly').trim().toLowerCase();
    if (plan !== 'pro' && plan !== 'team') {
      return jsonResp({ error: 'invalid_plan', message: 'Choose Pro or Team plan.' }, 400);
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
      try {
        const dup = await env.DB.prepare('SELECT id FROM billing_events WHERE provider_event_id = ?1')
          .bind(eventId)
          .first();
        if (dup) return jsonResp({ received: true, deduplicated: true }, 202);
      } catch {
        // Ignore if pre-migration table lacks column
      }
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
          if (ctx?.waitUntil) {
            ctx.waitUntil(billPromise);
            ctx.waitUntil(subTrack);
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
          });
          if (ctx?.waitUntil) ctx.waitUntil(cancelPromise);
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
    if (event?.type === 'email.received') {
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
    if (await checkRateLimit(env, `contact:${ip}`, 5, 10 * 60 * 1000)) {
      return jsonResp(
        { error: 'rate_limited', message: 'Too many requests. Please wait a few minutes before sending another message.' },
        429
      );
    }

    const body = await readJsonBody(request);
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
    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    const config = await ensureDreamConfig(env, auth.user.uid, account.plan);
    const usage = await getDreamUsage(env, auth.user.uid, account.plan);
    return jsonResp({
      config,
      availableModels: DREAM_MODELS,
      monthlyRunsUsed: usage.monthlyRunsUsed,
      monthlyQuota: usage.monthlyQuota,
      managedAllowed: account.plan === 'pro' || account.plan === 'team',
      plan: account.plan,
      aiBound: Boolean(env.AI),
    });
  }

  if (method === 'PUT' && pathname === '/api/v1/dream/config') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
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
      return jsonResp({ error: 'invalid_dream_mode', message: 'Choose managed, byok, acp, or local.' }, 400);
    }
    if (mode === 'managed' && account.plan === 'free') {
      return jsonResp(
        {
          error: 'dream_plan_required',
          plan: account.plan,
          message: 'Managed Dreaming requires a Pro or Team plan. Choose ACP, BYOK, or Local on Free, or upgrade.',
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
    const idleMinutes = Math.min(1440, Math.max(5, Math.floor(Number(body?.idleMinutes ?? current.idleMinutes) || 60)));
    const minHours = Math.min(168, Math.max(1, Math.floor(Number(body?.minHoursBetweenRuns ?? current.minHoursBetweenRuns) || 12)));
    const minNew = Math.min(100, Math.max(1, Math.floor(Number(body?.minNewCapsules ?? current.minNewCapsules) || 4)));
    const ts = nowIso();

    await env.DB.prepare(
      `INSERT INTO dream_configs
       (owner_id, enabled, mode, model, acp_agent, byok_provider, idle_minutes, min_hours_between_runs, min_new_capsules, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
       ON CONFLICT(owner_id) DO UPDATE SET
         enabled = excluded.enabled,
         mode = excluded.mode,
         model = excluded.model,
         acp_agent = excluded.acp_agent,
         byok_provider = excluded.byok_provider,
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
        idleMinutes,
        minHours,
        minNew,
        ts
      )
      .run();

    const config = await ensureDreamConfig(env, auth.user.uid, account.plan);
    return jsonResp({ ok: true, config });
  }

  if (method === 'POST' && pathname === '/api/v1/dream/synthesize') {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (!env.AI) {
      return jsonResp({ error: 'dream_ai_unavailable', message: 'Managed AI binding is not configured.' }, 503);
    }

    const account = await ensureAccount(env, auth.user.uid, auth.user.email);
    if (account.plan === 'free') {
      return jsonResp(
        {
          error: 'dream_plan_required',
          plan: account.plan,
          monthlyQuota: 0,
          message: 'Managed Dreaming is available on Pro and Team plans. Use ACP, BYOK, or Local on Free, or upgrade to Pro.',
        },
        402
      );
    }
    const usage = await getDreamUsage(env, auth.user.uid, account.plan);
    const body = await readJsonBody(request, 65536);
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const isDryRun = Boolean(body?.dryRun);
    if (await checkRateLimit(env, `dream_synth:${auth.user.uid}:${isDryRun ? 'dry' : 'live'}`, isDryRun ? 5 : 20, 60 * 60 * 1000)) {
      return jsonResp({ error: 'rate_limited', message: 'Dream rate limit reached. Try again later.' }, 429);
    }
    if (!isDryRun && usage.monthlyRunsUsed >= usage.monthlyQuota) {
      return jsonResp(
        {
          error: 'dream_quota_exceeded',
          plan: account.plan,
          monthlyRunsUsed: usage.monthlyRunsUsed,
          monthlyQuota: usage.monthlyQuota,
          message: `Monthly managed dream limit (${usage.monthlyQuota}) reached on ${account.plan} plan. Switch to Local, ACP, BYOK, or upgrade.`,
        },
        402
      );
    }

    const requestedModel = String(body?.model || DREAM_MODELS[0].id).trim();
    if (!DREAM_MODEL_IDS.has(requestedModel)) {
      return jsonResp(
        { error: 'invalid_dream_model', message: 'Selected model is not available for managed dreaming.' },
        400
      );
    }

    const maxCandidates = isDryRun ? 4 : 40;
    const maxSerializedBytes = isDryRun ? 4096 : 48 * 1024;
    const candidates = Array.isArray(body?.candidates) ? body.candidates.slice(0, maxCandidates) : [];
    if (candidates.length === 0) {
      return jsonResp({ error: 'invalid_candidates', message: 'Provide at least one candidate memory.' }, 400);
    }
    const serialized = JSON.stringify(candidates);
    if (serialized.length > maxSerializedBytes) {
      return jsonResp({ error: 'payload_too_large', message: `Candidate batch exceeds ${maxSerializedBytes} byte limit.` }, 413);
    }

    const startedMs = Date.now();
    const aiResp = await env.AI.run(requestedModel, {
      messages: [
        { role: 'system', content: DREAM_SYSTEM_PROMPT },
        { role: 'user', content: `Consolidate these active memories:\n\n${serialized}` },
      ],
      temperature: 0.1,
      max_tokens: 1800,
    });
    const durationMs = Math.max(0, Date.now() - startedMs);

    let rawText = '';
    let plan = null;
    if (aiResp && typeof aiResp === 'object') {
      if (typeof aiResp.response === 'string') {
        rawText = aiResp.response;
      } else if (aiResp.response && typeof aiResp.response === 'object') {
        rawText = JSON.stringify(aiResp.response);
        plan = {
          summary: typeof aiResp.response.summary === 'string' ? aiResp.response.summary : '',
          syntheses: Array.isArray(aiResp.response.syntheses) ? aiResp.response.syntheses : [],
          contradictions: Array.isArray(aiResp.response.contradictions) ? aiResp.response.contradictions : [],
          archive_stale: Array.isArray(aiResp.response.archive_stale) ? aiResp.response.archive_stale : [],
        };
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
    await env.DB.prepare(
      `INSERT INTO dream_runs
       (id, owner_id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at)
       VALUES (?1, ?2, 'managed', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
    )
      .bind(
        `dr_${randomHex(10)}`,
        auth.user.uid,
        requestedModel,
        candidates.length,
        plan ? plan.syntheses.length : 0,
        plan ? plan.contradictions.reduce((acc, c) => acc + (Array.isArray(c?.loser_ids) ? c.loser_ids.length : 0), 0) : 0,
        plan ? plan.archive_stale.length : 0,
        Math.max(0, Math.floor(tokensUsed)),
        durationMs,
        isDryRun ? 1 : 0,
        usage.monthKey,
        nowIso()
      )
      .run();

    const nextUsed = isDryRun ? usage.monthlyRunsUsed : usage.monthlyRunsUsed + 1;
    return jsonResp({
      model: requestedModel,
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
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:* http://localhost:*; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const RELEASE_TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const RELEASE_FILE_RE =
  /^(?:(?:vigill|khipu)-(?:x86_64|aarch64)-(?:apple-darwin|unknown-linux-(?:gnu|musl)|pc-windows-msvc)\.(?:tar\.gz|zip)|SHA256SUMS)$/;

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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === 'www.vigill.dev') {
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
    const assetResp = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResp);
  },

  async scheduled(_event, env) {
    const now = Date.now();
    const rateCutoff = now - 24 * 60 * 60 * 1000;
    const analyticsCutoff = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await Promise.all([
        env.DB.prepare('DELETE FROM refresh_tokens WHERE expires_at_ms < ?1').bind(now).run(),
        env.DB.prepare('DELETE FROM cli_auth_requests WHERE expires_at_ms < ?1').bind(now).run(),
        env.DB.prepare('DELETE FROM rate_limits WHERE ts_ms < ?1').bind(rateCutoff).run(),
        env.DB.prepare('DELETE FROM analytics_events WHERE created_at < ?1').bind(analyticsCutoff).run(),
      ]);
    } catch (err) {
      console.error('Scheduled cleanup error:', err);
    }
  },
};
