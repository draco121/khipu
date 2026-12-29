// Vigill Work (`work.vigill.dev`) — Dedicated Personal @vigill.dev Webmail (Inbox & Outbox),
// Owner Admin Portal, First-Party UX Analytics, and Internal Transactional Email Service RPC.
// Completely isolated from the main customer sync relay (`khipu-cloud` on `vigill.dev`).

import {
  buildAdminEmailPreviews,
  buildPersonalOutboundEmail,
  escapeHtml,
  renderTransactionalTemplate,
  sanitizeInboundHtml,
} from './email-templates.js';

const WORK_JWT_ISSUER = 'https://work.vigill.dev';
const LEGACY_JWT_ISSUER = 'https://vigill.dev';
const WORK_JWT_AUDIENCE = 'vigill-work';
const LEGACY_JWT_AUDIENCE = 'vigill-cloud';
const WORK_REFRESH_COOKIE = 'vigill_work_rt';
const ACCESS_TTL_SEC = 3600;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REFRESH_REUSE_GRACE_MS = 10_000;
const PBKDF2_ITERS = 100000;
const DUMMY_PBKDF2_SALT = '00112233445566778899aabbccddeeff';
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TOPIC_LABELS = {
  enterprise: 'Enterprise',
  'team-onboarding': 'Team Setup',
  support: 'Support',
  security: 'Security',
};

const VALID_MAILBOX_FOLDERS = new Set(['inbox', 'sent', 'archive', 'trash']);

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

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(value)));
  return bytesToHex(new Uint8Array(digest));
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

function getWorkJwtSecret(env) {
  return String(env?.WORK_JWT_SECRET || env?.JWT_SECRET || '').trim();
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

async function verifyJwtWithSecret(token, secret, { allowLegacyClaims = false } = {}) {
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
  const validIss = allowLegacyClaims
    ? payload.iss === WORK_JWT_ISSUER || payload.iss === LEGACY_JWT_ISSUER
    : payload.iss === WORK_JWT_ISSUER;
  const validAud = allowLegacyClaims
    ? payload.aud === WORK_JWT_AUDIENCE || payload.aud === LEGACY_JWT_AUDIENCE
    : payload.aud === WORK_JWT_AUDIENCE;
  if (payload.iss && !validIss) throw new Error('invalid_issuer');
  if (payload.aud && !validAud) throw new Error('invalid_audience');
  if (!payload.sub) throw new Error('missing_subject');
  return payload;
}

async function verifyWorkJwt(token, env) {
  const workSecret = String(env?.WORK_JWT_SECRET || '').trim();
  const sharedSecret = String(env?.JWT_SECRET || '').trim();
  if (workSecret) {
    try {
      return await verifyJwtWithSecret(token, workSecret, { allowLegacyClaims: false });
    } catch (err) {
      if (!sharedSecret || sharedSecret === workSecret) throw err;
    }
  }
  if (sharedSecret) {
    return verifyJwtWithSecret(token, sharedSecret, { allowLegacyClaims: true });
  }
  throw new Error('missing_jwt_secret');
}

function extractBareEmail(addr) {
  const s = String(addr || '').trim();
  const angleMatch = s.match(/<([^<>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : s).trim().toLowerCase();
  return EMAIL_RE.test(candidate) ? candidate : '';
}

function extractDisplayName(addr) {
  const s = String(addr || '').trim();
  const angleIdx = s.indexOf('<');
  if (angleIdx > 0) {
    return s
      .slice(0, angleIdx)
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .trim();
  }
  const bare = extractBareEmail(s);
  return bare ? bare.split('@')[0] : '';
}

function parseEmailList(raw) {
  const cleaned = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!cleaned) return [];
  const seen = new Set();
  const out = [];
  for (const part of cleaned.split(/[,;]/)) {
    const email = extractBareEmail(part);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

export function parseMailboxSenders(env) {
  const raw = String(
    env?.MAILBOX_SENDERS || 'Vigill <hello@vigill.dev>,Vigill Support <support@vigill.dev>'
  ).trim();
  const seen = new Set();
  const senders = [];
  for (const entry of raw.split(/[,;]/)) {
    const email = extractBareEmail(entry);
    if (!email || !email.endsWith('@vigill.dev') || seen.has(email)) continue;
    seen.add(email);
    const name = extractDisplayName(entry) || (email.startsWith('support@') ? 'Vigill Support' : 'Vigill');
    senders.push({
      email,
      name,
      formatted: `${name} <${email}>`,
    });
  }
  if (senders.length === 0) {
    senders.push(
      { email: 'hello@vigill.dev', name: 'Vigill', formatted: 'Vigill <hello@vigill.dev>' },
      { email: 'support@vigill.dev', name: 'Vigill Support', formatted: 'Vigill Support <support@vigill.dev>' }
    );
  }
  return senders;
}

// `user` must be a `users` row: an address on the admin list grants nothing until its owner has verified it.
export function isWorkAdmin(user, env) {
  const email = String(user?.email || '').trim().toLowerCase();
  if (!email || Number(user?.email_verified || 0) !== 1) return false;
  const allowed = new Set([
    ...parseEmailList(env?.ADMIN_EMAILS),
    ...parseEmailList(env?.ANALYTICS_ADMIN_EMAILS),
  ]);
  return allowed.has(email);
}

function corsHeadersForAnalytics(request) {
  const origin = String(request.headers.get('Origin') || '').trim();
  const clean = origin.replace(/\/+$/, '').toLowerCase();
  const allowed =
    clean === 'https://vigill.dev' ||
    clean === 'https://www.vigill.dev' ||
    clean === 'https://work.vigill.dev' ||
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(clean);
  if (!allowed) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function jsonResp(data, status = 200, extraHeaders = null) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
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

function buildWorkRefreshCookie(token, isHttps = true) {
  return `${WORK_REFRESH_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/api/v1/work/auth; Max-Age=${Math.floor(REFRESH_TTL_MS / 1000)}${isHttps ? '; Secure' : ''}`;
}

function buildClearWorkRefreshCookie(isHttps = true) {
  return `${WORK_REFRESH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/v1/work/auth; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

function isAllowedWorkOrigin(origin, request) {
  const clean = String(origin || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!clean) return false;
  const selfOrigin = inferOrigin(request).replace(/\/+$/, '').toLowerCase();
  if (
    clean === selfOrigin ||
    clean === 'https://work.vigill.dev' ||
    clean === 'https://vigill.dev' ||
    clean === 'https://www.vigill.dev'
  ) {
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
  if (
    pathname.includes('/webhooks/') ||
    pathname.includes('/webhook/') ||
    pathname.startsWith('/internal/') ||
    pathname === '/api/v1/analytics/event'
  ) {
    return null;
  }
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  if (!isAllowedWorkOrigin(origin, request)) {
    return jsonResp({ error: 'forbidden_origin', message: 'Cross-origin request blocked.' }, 403);
  }
  return null;
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
    'unknown'
  );
}

function inferOrigin(request) {
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

function inferPublicSiteOrigin(env) {
  return String(env?.PUBLIC_ORIGIN || 'https://vigill.dev').trim().replace(/\/+$/, '') || 'https://vigill.dev';
}

async function readJsonBody(request, maxBytes = 512_000, { requireJsonContentType = false } = {}) {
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

async function checkRateLimit(env, key, maxHits, windowMs) {
  const nowMs = Date.now();
  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?1 AND ts_ms < ?2')
    .bind(key, nowMs - windowMs)
    .run();
  // Counting and recording in one statement, so requests that arrive together cannot all pass.
  const hit = await env.DB.prepare(
    'INSERT INTO rate_limits (key, ts_ms) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM rate_limits WHERE key = ?1) < ?3'
  )
    .bind(key, nowMs, maxHits)
    .run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS cnt, MIN(ts_ms) AS oldest FROM rate_limits WHERE key = ?1')
    .bind(key)
    .first();
  if (hit?.meta?.changes === 0) {
    const oldest = Number(row?.oldest || nowMs);
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return { limited: true, limit: maxHits, remaining: 0, retryAfterSec };
  }
  return {
    limited: false,
    limit: maxHits,
    remaining: Math.max(0, maxHits - Number(row?.cnt || 0)),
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

const ensuredWorkDbs = new WeakSet();

async function ensureWorkTables(env) {
  if (!env?.DB || ensuredWorkDbs.has(env.DB)) return;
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
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS mailbox_messages (
           id TEXT PRIMARY KEY,
           resend_id TEXT NOT NULL DEFAULT '',
           thread_id TEXT NOT NULL,
           direction TEXT NOT NULL DEFAULT 'inbound',
           folder TEXT NOT NULL DEFAULT 'inbox',
           mailbox TEXT NOT NULL DEFAULT 'hello@vigill.dev',
           from_name TEXT NOT NULL DEFAULT '',
           from_email TEXT NOT NULL,
           to_addresses TEXT NOT NULL,
           cc_addresses TEXT NOT NULL DEFAULT '',
           bcc_addresses TEXT NOT NULL DEFAULT '',
           reply_to TEXT NOT NULL DEFAULT '',
           subject TEXT NOT NULL DEFAULT '(no subject)',
           snippet TEXT NOT NULL DEFAULT '',
           text_body TEXT NOT NULL DEFAULT '',
           html_body TEXT NOT NULL DEFAULT '',
           message_id_header TEXT NOT NULL DEFAULT '',
           in_reply_to TEXT NOT NULL DEFAULT '',
           references_header TEXT NOT NULL DEFAULT '',
           attachments_json TEXT NOT NULL DEFAULT '[]',
           is_read INTEGER NOT NULL DEFAULT 0,
           is_starred INTEGER NOT NULL DEFAULT 0,
           delivery_status TEXT NOT NULL DEFAULT 'received',
           error_detail TEXT NOT NULL DEFAULT '',
           created_at TEXT NOT NULL,
           updated_at TEXT NOT NULL
         )`
      ).run(),
    ]);
    ensuredWorkDbs.add(env.DB);
  } catch (err) {
    console.warn('Work table init warning:', err?.message || err);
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

function p75(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75));
  return sorted[idx];
}

// Page text must never reach analytics: inside the app it can be a user's private note. Older cached
// clients still send it (`label` on click events, free-form error text), so strip it here as well.
const PUBLIC_PAGE_RE = /^\/(?:$|(?:about|benchmarks|blog|docs|features|pricing|security)(?:\/|$))/;

function stripPageText(eventName, path, meta) {
  const clean = { ...(meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : {}) };
  delete clean.label;
  if (eventName === 'ux_error' && !PUBLIC_PAGE_RE.test(String(path || ''))) delete clean.message;
  return clean;
}

async function recordAnalyticsEvent(
  env,
  { eventName, sessionId = '', uid = '', path = '', referrer = '', meta = {} }
) {
  try {
    if (!ALLOWED_ANALYTICS_EVENTS.has(eventName)) return;
    let metaJson = '{}';
    try {
      const raw = JSON.stringify(stripPageText(eventName, path, meta));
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
    await ensureWorkTables(env);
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
    await ensureWorkTables(env);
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

async function sendResendEmail(
  env,
  {
    fromOverride = '',
    to,
    cc = [],
    bcc = [],
    subject,
    text,
    html,
    replyTo,
    headers: customHeaders = null,
    idempotencyKey,
    category = '',
    uid = '',
  }
) {
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  const rawList = Array.isArray(to) ? to : [to];
  const recipients = rawList.map((addr) => extractBareEmail(addr)).filter(Boolean);
  const ccList = (Array.isArray(cc) ? cc : parseEmailList(cc)).map(extractBareEmail).filter(Boolean);
  const bccList = (Array.isArray(bcc) ? bcc : parseEmailList(bcc)).map(extractBareEmail).filter(Boolean);
  const from = String(fromOverride || env.RESEND_FROM || 'Vigill <hello@vigill.dev>').trim();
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
  if (ccList.length > 0) payload.cc = ccList;
  if (bccList.length > 0) payload.bcc = bccList;
  if (html) payload.html = String(html);
  const cleanReplyTo = extractBareEmail(replyTo);
  if (cleanReplyTo) payload.reply_to = cleanReplyTo;
  if (customHeaders && typeof customHeaders === 'object' && Object.keys(customHeaders).length > 0) {
    payload.headers = customHeaders;
  }

  const reqHeaders = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (idempotencyKey) {
    reqHeaders['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: reqHeaders,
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
    } catch {
      // ignore empty json
    }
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
  // One statement, so failures that arrive together are all counted. An expired lock starts over.
  const row = await env.DB.prepare(
    `INSERT INTO auth_lockouts (key, failures, locked_until_ms, updated_at)
     VALUES (?1, 1, CASE WHEN ?2 <= 1 THEN ?4 ELSE 0 END, ?5)
     ON CONFLICT(key) DO UPDATE SET
       failures = CASE WHEN locked_until_ms > 0 AND locked_until_ms <= ?3 THEN 1 ELSE failures + 1 END,
       locked_until_ms = CASE
         WHEN (CASE WHEN locked_until_ms > 0 AND locked_until_ms <= ?3 THEN 1 ELSE failures + 1 END) >= ?2 THEN ?4
         ELSE 0
       END,
       updated_at = excluded.updated_at
     RETURNING failures, locked_until_ms`
  )
    .bind(key, maxFailures, nowMs, nowMs + lockMs, nowIso())
    .first();
  const locked = Number(row?.locked_until_ms || 0) > nowMs;
  return { failures: Number(row?.failures || 0), locked, retryAfterSec: locked ? Math.ceil(lockMs / 1000) : 0 };
}

async function clearAuthFailures(env, key) {
  await env.DB.prepare('DELETE FROM auth_lockouts WHERE key = ?1').bind(key).run();
}

async function issueWorkSessionTokens(env, user, familyId = '') {
  const secret = getWorkJwtSecret(env);
  const nowSec = Math.floor(Date.now() / 1000);
  const idToken = await signJwt(
    {
      iss: WORK_JWT_ISSUER,
      aud: WORK_JWT_AUDIENCE,
      jti: randomHex(12),
      sub: user.uid,
      email: user.email,
      name: user.display_name || user.email.split('@')[0],
      email_verified: true,
      role: 'work_admin',
      iat: nowSec,
      exp: nowSec + ACCESS_TTL_SEC,
    },
    secret
  );
  const refreshToken = `wrt_${randomHex(32)}`;
  const tokenHash = await sha256Hex(refreshToken);
  const famId = familyId || `wfam_${randomHex(12)}`;
  await env.DB.prepare(
    'INSERT INTO refresh_tokens (token_hash, uid, device_id, family_id, revoked_at_ms, expires_at_ms, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)'
  )
    .bind(tokenHash, user.uid, 'vigill-work', famId, Date.now() + REFRESH_TTL_MS, nowIso())
    .run();
  return { idToken, refreshToken, familyId: famId };
}

async function requireWorkAdmin(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { error: jsonResp({ error: 'missing_bearer_token' }, 401) };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return { error: jsonResp({ error: 'empty_bearer_token' }, 401) };
  }
  try {
    const payload = await verifyWorkJwt(idToken, env);
    // Re-read the account so removed or unverified operators lose access immediately, not at token expiry.
    const row = await env.DB.prepare('SELECT uid, email, display_name, email_verified FROM users WHERE uid = ?1')
      .bind(String(payload.sub))
      .first();
    const user = {
      uid: String(payload.sub),
      email: String(row?.email || '').trim().toLowerCase(),
      displayName: String(row?.display_name || payload.name || ''),
      emailVerified: Boolean(row?.email_verified),
      idToken,
    };
    if (!isWorkAdmin(row, env)) {
      return {
        error: jsonResp(
          { error: 'forbidden', message: 'Operator access is restricted to authorized Vigill administrators.' },
          403
        ),
      };
    }
    return { user };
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

function normalizeSubjectForThread(subject) {
  return String(subject || '')
    .trim()
    .replace(/^(?:\s*(?:re|fwd|fw)\s*(?:\[\d+\])?\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();
}

function buildSnippet(textBody, htmlBody = '') {
  const raw = String(textBody || '').trim() || String(htmlBody || '').replace(/<[^>]+>/g, ' ');
  return raw.replace(/\s+/g, ' ').trim().slice(0, 180);
}

function extractHeaderValue(headersObj, targetName) {
  if (!headersObj) return '';
  const lower = targetName.toLowerCase();
  if (Array.isArray(headersObj)) {
    for (const item of headersObj) {
      if (item && String(item.name || '').toLowerCase() === lower) {
        return String(item.value || '').trim();
      }
    }
    return '';
  }
  if (typeof headersObj === 'object') {
    for (const [k, v] of Object.entries(headersObj)) {
      if (k.toLowerCase() === lower) {
        return Array.isArray(v) ? v.join(' ').trim() : String(v || '').trim();
      }
    }
  }
  return '';
}

function resolveInboundMailbox(toRaw, ccRaw = '') {
  const candidates = [
    ...(Array.isArray(toRaw) ? toRaw : String(toRaw || '').split(/[,;]/)),
    ...(Array.isArray(ccRaw) ? ccRaw : String(ccRaw || '').split(/[,;]/)),
  ]
    .map(extractBareEmail)
    .filter(Boolean);
  const vigillMatch = candidates.find((addr) => addr.endsWith('@vigill.dev'));
  return vigillMatch || 'hello@vigill.dev';
}

async function resolveInboundThreadId(env, { inReplyTo = '', referencesHeader = '', subject = '', counterpartEmail = '' }) {
  const refTokens = `${inReplyTo} ${referencesHeader}`
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 5 && t.length <= 250);

  for (const token of refTokens.slice(0, 8)) {
    const row = await env.DB.prepare(
      'SELECT thread_id FROM mailbox_messages WHERE message_id_header = ?1 ORDER BY created_at DESC LIMIT 1'
    )
      .bind(token)
      .first();
    if (row?.thread_id) return String(row.thread_id);
  }

  const normSub = normalizeSubjectForThread(subject);
  if (normSub && normSub !== '(no subject)' && counterpartEmail && /^re\s*:/i.test(String(subject || '').trim())) {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const recent = await env.DB.prepare(
      `SELECT thread_id, subject FROM mailbox_messages
       WHERE created_at >= ?1 AND (LOWER(from_email) = ?2 OR LOWER(to_addresses) LIKE ?3)
       ORDER BY created_at DESC LIMIT 25`
    )
      .bind(cutoff, counterpartEmail.toLowerCase(), `%${counterpartEmail.toLowerCase()}%`)
      .all();
    for (const r of recent.results || []) {
      if (normalizeSubjectForThread(r.subject) === normSub) {
        return String(r.thread_id);
      }
    }
  }
  return `thr_${randomHex(10)}`;
}

function formatMailboxMessageSummary(r) {
  let attachments = [];
  try {
    const parsed = JSON.parse(r.attachments_json || '[]');
    if (Array.isArray(parsed)) attachments = parsed;
  } catch {
    attachments = [];
  }
  return {
    id: r.id,
    threadId: r.thread_id,
    resendId: r.resend_id || '',
    internetMessageId: r.message_id_header || '',
    direction: r.direction,
    folder: r.folder,
    mailbox: r.mailbox,
    fromName: r.from_name || '',
    fromEmail: r.from_email,
    toEmails: r.to_addresses,
    ccEmails: r.cc_addresses || '',
    replyTo: r.reply_to || '',
    subject: r.subject || '(no subject)',
    snippet: r.snippet || '',
    hasAttachments: attachments.length > 0,
    attachmentCount: attachments.length,
    isRead: Boolean(r.is_read),
    isStarred: Boolean(r.is_starred),
    deliveryStatus: r.delivery_status || '',
    errorDetail: r.error_detail || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function formatMailboxMessageFull(r) {
  let attachments = [];
  try {
    const parsed = JSON.parse(r.attachments_json || '[]');
    if (Array.isArray(parsed)) attachments = parsed;
  } catch {
    attachments = [];
  }
  return {
    ...formatMailboxMessageSummary(r),
    bccEmails: r.bcc_addresses || '',
    inReplyTo: r.in_reply_to || '',
    referencesHeader: r.references_header || '',
    textBody: r.text_body || '',
    htmlBody: r.html_body || '',
    attachments,
  };
}

async function handleInternalRpc(request, env, url) {
  if (request.method.toUpperCase() !== 'POST') {
    return jsonResp({ error: 'method_not_allowed' }, 405);
  }
  const pathname = url.pathname.replace(/\/+$/, '');
  const body = await readJsonBody(request, 256_000, { requireJsonContentType: true });
  const bodyErr = bodyErrorResp(body);
  if (bodyErr) return bodyErr;

  if (pathname === '/internal/v1/email/send') {
    const origin = String(body?.origin || inferPublicSiteOrigin(env)).trim();
    let subject = String(body?.subject || '').trim();
    let text = String(body?.text || '');
    let html = String(body?.html || '');

    if (body?.template) {
      const rendered = renderTransactionalTemplate(String(body.template), body?.params || {}, origin);
      if (!rendered) {
        return jsonResp({ ok: false, error: 'unknown_template' }, 400);
      }
      subject = rendered.subject;
      text = rendered.text;
      html = rendered.html;
    }

    const res = await sendResendEmail(env, {
      fromOverride: body?.from || '',
      to: body?.to,
      replyTo: body?.replyTo,
      subject,
      text,
      html,
      idempotencyKey: body?.idempotencyKey,
      category: body?.category || body?.template || '',
      uid: body?.uid || '',
    });
    return jsonResp(res, res.ok ? 200 : res.skipped ? 202 : 502);
  }

  if (pathname === '/internal/v1/telemetry') {
    const tasks = [];
    if (body?.analytics && typeof body.analytics === 'object') {
      tasks.push(recordAnalyticsEvent(env, body.analytics));
    }
    if (body?.activity && typeof body.activity === 'object') {
      tasks.push(recordAdminActivity(env, body.activity));
    }
    await Promise.all(tasks);
    return jsonResp({ ok: true });
  }

  if (pathname === '/internal/v1/mailbox/ingest-contact') {
    await ensureWorkTables(env);
    const id = String(body?.id || `inq_${randomHex(8)}`).trim();
    const name = String(body?.name || 'Website Visitor').trim().slice(0, 100);
    const email = extractBareEmail(body?.email) || 'unknown@example.invalid';
    const teamSize = String(body?.teamSize || '1-5').trim().slice(0, 32);
    const topic = String(body?.topic || 'support').trim().slice(0, 32);
    const message = String(body?.message || '').trim().slice(0, 4000);
    const ip = String(body?.ip || '').trim();
    const topicLabel = TOPIC_LABELS[topic] || topic;
    const mailbox = topic === 'support' ? 'support@vigill.dev' : 'hello@vigill.dev';
    const subject = `[Vigill ${topicLabel}] ${name}`;
    const textBody = [
      `Contact inquiry (${id}) via vigill.dev`,
      `Topic: ${topicLabel}`,
      `Team size: ${teamSize} developers`,
      `From: ${name} <${email}>`,
      '',
      message,
    ].join('\n');
    const htmlBody = `<div style="font-family:'Plus Jakarta Sans',-apple-system,sans-serif;font-size:14px;line-height:1.65;color:#14151a;">
      <p style="margin:0 0 12px 0;color:#474b57;font-size:12.5px;">Website inquiry <strong>${escapeHtml(id)}</strong> &middot; ${escapeHtml(topicLabel)} &middot; ${escapeHtml(teamSize)} developers</p>
      <div style="padding:14px 16px;background:#f3f3f1;border:1px solid #e2e2dd;border-radius:12px;white-space:pre-wrap;">${escapeHtml(message)}</div>
    </div>`;
    const msgId = `mbx_${randomHex(12)}`;
    const threadId = `thr_${randomHex(10)}`;
    const ts = nowIso();

    await env.DB.prepare(
      `INSERT INTO mailbox_messages
       (id, thread_id, resend_id, message_id_header, in_reply_to, references_header, direction, folder, mailbox,
        from_name, from_email, to_addresses, cc_addresses, bcc_addresses, reply_to, subject, snippet, text_body, html_body,
        attachments_json, is_read, is_starred, delivery_status, error_detail, created_at, updated_at)
       VALUES (?1, ?2, '', ?3, '', '', 'inbound', 'inbox', ?4, ?5, ?6, ?4, '', '', ?6, ?7, ?8, ?9, ?10, '[]', 0, 0, 'received', '', ?11, ?11)`
    )
      .bind(
        msgId,
        threadId,
        `<contact-${id}@vigill.dev>`,
        mailbox,
        name,
        email,
        subject,
        buildSnippet(message),
        textBody,
        htmlBody,
        ts
      )
      .run();

    await recordAdminActivity(env, {
      category: 'support',
      action: 'contact_submitted',
      status: 'ok',
      email,
      provider: topic,
      path: '/api/v1/contact',
      ip,
      detail: `${topic} inquiry (${teamSize} devs) -> ${mailbox}`,
    });

    return jsonResp({ ok: true, stored: true, messageId: msgId, mailbox }, 201);
  }

  return jsonResp({ error: 'not_found' }, 404);
}

async function handleApi(request, env, url, ctx) {
  const method = request.method.toUpperCase();
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  // CORS preflight for cross-subdomain first-party analytics beacons
  if (method === 'OPTIONS' && pathname === '/api/v1/analytics/event') {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeadersForAnalytics(request),
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  // Health endpoint (does not require JWT secret)
  if (method === 'GET' && pathname === '/api/health') {
    return jsonResp({ ok: true, service: 'vigill-work', version: '0.1.0' });
  }

  // First-Party Cookieless Analytics Event Ingestion (routed from vigill.dev/api/v1/analytics/event)
  if (method === 'POST' && pathname === '/api/v1/analytics/event') {
    const cors = corsHeadersForAnalytics(request);
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `analytics:${ip}`, 240, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many analytics events.');
    }
    const body = await readJsonBody(request, 4096);
    const eventName = String(body?.eventName || '').trim();
    if (!ALLOWED_ANALYTICS_EVENTS.has(eventName)) {
      return jsonResp({ ok: false, error: 'invalid_event' }, 400, cors);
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
    return jsonResp({ ok: true }, 202, cors);
  }

  // Resend Inbound & Delivery Webhook (Svix-verified, stores directly into D1 mailbox_messages — ZERO forwarding)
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

    await ensureWorkTables(env);
    let stored = false;
    let reason = 'ignored_event';
    let messageId = '';
    let mailbox = '';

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
          const bounceMsg = String(
            event?.data?.bounce?.message || event?.data?.reason || ''
          ).slice(0, 240);
          const ts = nowIso();
          await Promise.all([
            env.DB.prepare(
              `UPDATE email_logs
               SET status = ?1,
                   error_detail = CASE WHEN ?2 != '' THEN ?2 ELSE error_detail END,
                   last_event_at = ?3
               WHERE resend_id = ?4`
            )
              .bind(nextStatus, bounceMsg, ts, emailId)
              .run(),
            env.DB.prepare(
              `UPDATE mailbox_messages
               SET delivery_status = ?1,
                   error_detail = CASE WHEN ?2 != '' THEN ?2 ELSE error_detail END,
                   updated_at = ?3
               WHERE resend_id = ?4`
            )
              .bind(nextStatus, bounceMsg, ts, emailId)
              .run(),
          ]);
          reason = `updated_${nextStatus}`;
        } catch (err) {
          console.warn('Resend outbound status update warning:', err?.message || err);
        }
      }
    } else if (event?.type === 'email.received') {
      const emailId = String(event?.data?.email_id || '').trim();
      const apiKey = String(env.RESEND_API_KEY || '').trim();
      if (!emailId) {
        reason = 'missing_email_id';
      } else {
        const dup = await env.DB.prepare(
          "SELECT id, mailbox FROM mailbox_messages WHERE resend_id = ?1 AND direction = 'inbound' LIMIT 1"
        )
          .bind(emailId)
          .first();
        if (dup) {
          return jsonResp({
            received: true,
            stored: true,
            deduplicated: true,
            messageId: dup.id,
            mailbox: dup.mailbox,
            reason: 'deduplicated',
          });
        }

        let received = null;
        let fallbackNote = '';
        if (apiKey) {
          try {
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
              const recvErr = (await recvRes.text()).slice(0, 240);
              console.error('Resend receiving fetch failed:', recvRes.status, recvErr);
              fallbackNote = `[Body unavailable from Resend Receiving API (HTTP ${recvRes.status}). Ensure RESEND_API_KEY has Full access permission.]`;
            }
          } catch (err) {
            console.error('Resend receiving fetch error:', err?.message || err);
            fallbackNote = '[Network error fetching full message body from Resend Receiving API.]';
          }
        } else {
          fallbackNote = '[RESEND_API_KEY is not configured on vigill-work; stored webhook envelope metadata.]';
        }

        const rawFrom = String(received?.from || event?.data?.from || '').trim();
        const fromEmail = extractBareEmail(rawFrom) || rawFrom || 'unknown@sender.invalid';
        const fromName = extractDisplayName(rawFrom);
        const rawTo = received?.to ?? event?.data?.to ?? 'hello@vigill.dev';
        const rawCc = received?.cc ?? event?.data?.cc ?? '';
        const toJoined = Array.isArray(rawTo) ? rawTo.join(', ') : String(rawTo || 'hello@vigill.dev').trim();
        const ccJoined = Array.isArray(rawCc) ? rawCc.join(', ') : String(rawCc || '').trim();
        const rawReplyTo = Array.isArray(received?.reply_to)
          ? received.reply_to[0]
          : received?.reply_to || '';
        const replyTo = extractBareEmail(rawReplyTo) || extractBareEmail(rawFrom);
        const subject = String(received?.subject || event?.data?.subject || '(no subject)').trim().slice(0, 240) || '(no subject)';

        const rawText = String(received?.text || '').trim();
        const textBody = [fallbackNote, rawText].filter(Boolean).join('\n\n').slice(0, 200_000);
        const htmlBody = sanitizeInboundHtml(received?.html || '').slice(0, 350_000);

        const internetMessageId = String(
          received?.message_id ||
            event?.data?.message_id ||
            extractHeaderValue(received?.headers, 'message-id') ||
            ''
        )
          .trim()
          .slice(0, 250);
        const inReplyTo = extractHeaderValue(received?.headers, 'in-reply-to').slice(0, 250);
        const referencesHeader = extractHeaderValue(received?.headers, 'references').slice(0, 1000);

        const rawAttachments = Array.isArray(received?.attachments)
          ? received.attachments
          : Array.isArray(event?.data?.attachments)
            ? event.data.attachments
            : [];
        const attachmentsMeta = rawAttachments.slice(0, 25).map((a) => ({
          id: String(a?.id || '').slice(0, 80),
          filename: String(a?.filename || 'attachment').slice(0, 160),
          contentType: String(a?.content_type || 'application/octet-stream').slice(0, 100),
          size: Number(a?.size || 0) || 0,
        }));

        mailbox = resolveInboundMailbox(rawTo, rawCc);
        const threadId = await resolveInboundThreadId(env, {
          inReplyTo,
          referencesHeader,
          subject,
          counterpartEmail: fromEmail,
        });
        messageId = `mbx_${randomHex(12)}`;
        const ts = nowIso();

        await env.DB.prepare(
          `INSERT INTO mailbox_messages
           (id, thread_id, resend_id, message_id_header, in_reply_to, references_header, direction, folder, mailbox,
            from_name, from_email, to_addresses, cc_addresses, bcc_addresses, reply_to, subject, snippet, text_body, html_body,
            attachments_json, is_read, is_starred, delivery_status, error_detail, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'inbound', 'inbox', ?7, ?8, ?9, ?10, ?11, '', ?12, ?13, ?14, ?15, ?16, ?17, 0, 0, 'received', ?18, ?19, ?19)`
        )
          .bind(
            messageId,
            threadId,
            emailId,
            internetMessageId,
            inReplyTo,
            referencesHeader,
            mailbox,
            fromName.slice(0, 120),
            fromEmail.slice(0, 200),
            toJoined.slice(0, 400),
            ccJoined.slice(0, 400),
            replyTo.slice(0, 200),
            subject,
            buildSnippet(rawText || fallbackNote, htmlBody),
            textBody,
            htmlBody,
            JSON.stringify(attachmentsMeta),
            fallbackNote.slice(0, 240),
            ts
          )
          .run();

        await recordEmailLog(env, {
          resendId: emailId,
          direction: 'inbound',
          category: 'inbound_mailbox',
          recipient: mailbox,
          sender: fromEmail,
          subject,
          status: 'received',
          httpStatus: received ? 200 : 0,
          errorDetail: fallbackNote,
        });

        stored = true;
        reason = received ? 'stored' : 'stored_metadata_only';
      }
    }

    return jsonResp({ received: true, stored, messageId: messageId || undefined, mailbox: mailbox || undefined, reason });
  }

  if (!getWorkJwtSecret(env)) {
    return jsonResp({ error: 'server_misconfigured', message: 'Missing WORK_JWT_SECRET.' }, 500);
  }

  const csrfErr = checkOriginCsrf(request, pathname);
  if (csrfErr) return csrfErr;

  // --- Work Auth Public Config ---
  if (method === 'GET' && pathname === '/api/v1/work/auth/config') {
    return jsonResp({
      ssoOrigin: inferPublicSiteOrigin(env),
      senders: parseMailboxSenders(env),
    });
  }

  // --- Work Operator Email + Password Login ---
  if (method === 'POST' && pathname === '/api/v1/work/auth/login') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `work_auth:${ip}`, 15, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many sign-in attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 8192, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    if (!EMAIL_RE.test(email) || !password || password.length > 128) {
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 400);
    }

    const lockKey = `work_login:${email}`;
    const lock = await isLockedOut(env, lockKey);
    if (lock.locked) {
      return jsonResp(
        { error: 'account_locked', message: 'Too many failed sign-in attempts. Please wait 15 minutes.' },
        429,
        { 'Retry-After': String(lock.retryAfterSec) }
      );
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
    if (!user || !user.password_hash || !user.password_salt) {
      await hashPassword(password, DUMMY_PBKDF2_SALT);
      await recordAuthFailure(env, lockKey);
      return jsonResp(
        {
          error: 'invalid_credentials',
          message:
            user && !user.password_hash
              ? 'This operator account signs in with Google or GitHub SSO.'
              : 'Invalid email or password.',
        },
        401
      );
    }
    const candidateHash = await hashPassword(password, user.password_salt);
    if (!timingSafeEqualStr(candidateHash, user.password_hash)) {
      await recordAuthFailure(env, lockKey);
      return jsonResp({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
    }
    if (!isWorkAdmin(user, env)) {
      return jsonResp(
        { error: 'forbidden', message: 'This account is not authorized to access Vigill Work.' },
        403
      );
    }
    await clearAuthFailures(env, lockKey);
    const tokens = await issueWorkSessionTokens(env, user);
    await recordAdminActivity(env, {
      category: 'login',
      action: 'work_login_email',
      status: 'ok',
      uid: user.uid,
      email: user.email,
      provider: 'email',
      path: '/api/v1/work/auth/login',
      ip,
      detail: 'Signed into Vigill Work',
    });
    return jsonResp(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.display_name || user.email.split('@')[0],
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      200,
      { 'Set-Cookie': buildWorkRefreshCookie(tokens.refreshToken, isHttpsRequest(request)) }
    );
  }

  // --- Work SSO PKCE Exchange (from vigill.dev Google / GitHub OAuth handoff) ---
  if (method === 'POST' && pathname === '/api/v1/work/auth/sso-exchange') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `work_sso:${ip}`, 20, 10 * 60 * 1000);
    if (rl.limited) {
      return rateLimitResp(rl, 'Too many sign-in attempts. Please wait a few minutes.');
    }
    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const code = String(body?.code || '').trim();
    const codeVerifier = String(body?.codeVerifier || '').trim();
    if (!code.startsWith('vgw_') || !PKCE_VERIFIER_RE.test(codeVerifier)) {
      return jsonResp({ error: 'invalid_exchange', message: 'Invalid SSO code or PKCE verifier.' }, 400);
    }
    const codeHash = await sha256Hex(code);
    const row = await env.DB.prepare('SELECT * FROM cli_handoff_codes WHERE code_hash = ?1')
      .bind(codeHash)
      .first();
    if (!row || Number(row.consumed_at_ms || 0) > 0 || Date.now() > Number(row.expires_at_ms || 0)) {
      return jsonResp({ error: 'invalid_code', message: 'SSO handoff expired. Please try signing in again.' }, 401);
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
      return jsonResp({ error: 'code_already_used', message: 'SSO code was already used.' }, 401);
    }
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1').bind(row.uid).first();
    if (!userRow || !userRow.email_verified) {
      return jsonResp({ error: 'user_not_found', message: 'Verified account not found.' }, 401);
    }
    if (!isWorkAdmin(userRow, env)) {
      return jsonResp(
        { error: 'forbidden', message: `${userRow.email} is not authorized to access Vigill Work.` },
        403
      );
    }
    const tokens = await issueWorkSessionTokens(env, userRow);
    await recordAdminActivity(env, {
      category: 'login',
      action: 'work_login_sso',
      status: 'ok',
      uid: userRow.uid,
      email: userRow.email,
      provider: 'sso',
      path: '/api/v1/work/auth/sso-exchange',
      ip,
      detail: 'Signed into Vigill Work via SSO',
    });
    return jsonResp(
      {
        uid: userRow.uid,
        email: userRow.email,
        displayName: userRow.display_name || userRow.email.split('@')[0],
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      200,
      { 'Set-Cookie': buildWorkRefreshCookie(tokens.refreshToken, isHttpsRequest(request)) }
    );
  }

  // --- Work Token Refresh & Logout & Me ---
  if (method === 'POST' && pathname === '/api/v1/work/auth/refresh') {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(env, `work_refresh:${ip}`, 120, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl);
    const body = await readJsonBody(request, 8192);
    const refreshToken = String(
      body?.refreshToken || getCookieValue(request, WORK_REFRESH_COOKIE) || ''
    ).trim();
    if (!refreshToken) {
      return jsonResp({ error: 'missing_refresh_token' }, 400);
    }
    const https = isHttpsRequest(request);
    const hash = await sha256Hex(refreshToken);
    const row = await env.DB.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?1')
      .bind(hash)
      .first();
    // `refresh_tokens` is shared with the customer Worker; only operator tokens may be exchanged here.
    if (!row || row.device_id !== 'vigill-work' || Date.now() > Number(row.expires_at_ms || 0)) {
      return jsonResp(
        { error: 'invalid_refresh_token' },
        401,
        { 'Set-Cookie': buildClearWorkRefreshCookie(https) }
      );
    }
    if (Number(row.revoked_at_ms || 0) > 0) {
      const revokedAgeMs = Date.now() - Number(row.revoked_at_ms || 0);
      const sameIp = Boolean(row.revoked_ip) && row.revoked_ip === ip;
      if (sameIp && revokedAgeMs >= 0 && revokedAgeMs <= REFRESH_REUSE_GRACE_MS) {
        return jsonResp({ error: 'refresh_in_progress', retryable: true }, 409);
      }
      if (row.family_id) {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE family_id = ?1').bind(row.family_id).run();
      }
      return jsonResp(
        { error: 'refresh_token_reused' },
        401,
        { 'Set-Cookie': buildClearWorkRefreshCookie(https) }
      );
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE uid = ?1').bind(row.uid).first();
    if (!user || !isWorkAdmin(user, env)) {
      return jsonResp(
        { error: 'forbidden' },
        403,
        { 'Set-Cookie': buildClearWorkRefreshCookie(https) }
      );
    }
    const rotRes = await env.DB.prepare(
      'UPDATE refresh_tokens SET revoked_at_ms = ?1, revoked_ip = ?2 WHERE token_hash = ?3 AND revoked_at_ms = 0'
    )
      .bind(Date.now(), ip, hash)
      .run();
    if (Number(rotRes?.meta?.changes ?? 0) !== 1) {
      const latest = await env.DB.prepare(
        'SELECT revoked_at_ms, revoked_ip FROM refresh_tokens WHERE token_hash = ?1'
      )
        .bind(hash)
        .first();
      const revokedAgeMs = latest ? Date.now() - Number(latest.revoked_at_ms || 0) : -1;
      if (
        latest &&
        Boolean(latest.revoked_ip) &&
        latest.revoked_ip === ip &&
        revokedAgeMs >= 0 &&
        revokedAgeMs <= REFRESH_REUSE_GRACE_MS
      ) {
        return jsonResp({ error: 'refresh_in_progress', retryable: true }, 409);
      }
      if (row.family_id) {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE family_id = ?1').bind(row.family_id).run();
      }
      return jsonResp(
        { error: 'refresh_token_reused' },
        401,
        { 'Set-Cookie': buildClearWorkRefreshCookie(https) }
      );
    }
    const tokens = await issueWorkSessionTokens(env, user, row.family_id || '');
    return jsonResp(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.display_name || user.email.split('@')[0],
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
      },
      200,
      { 'Set-Cookie': buildWorkRefreshCookie(tokens.refreshToken, https) }
    );
  }

  if (method === 'POST' && pathname === '/api/v1/work/auth/logout') {
    const body = await readJsonBody(request, 8192);
    const refreshToken = String(
      body?.refreshToken || getCookieValue(request, WORK_REFRESH_COOKIE) || ''
    ).trim();
    if (refreshToken) {
      const hash = await sha256Hex(refreshToken);
      await env.DB.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?1').bind(hash).run();
    }
    return jsonResp(
      { ok: true },
      200,
      { 'Set-Cookie': buildClearWorkRefreshCookie(isHttpsRequest(request)) }
    );
  }

  if (method === 'GET' && pathname === '/api/v1/work/auth/me') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    return jsonResp({
      uid: auth.user.uid,
      email: auth.user.email,
      displayName: auth.user.displayName,
      senders: parseMailboxSenders(env),
      resendConfigured: Boolean(String(env.RESEND_API_KEY || '').trim()),
      webhookConfigured: Boolean(String(env.RESEND_WEBHOOK_SECRET || '').trim()),
    });
  }

  // =========================================================================
  // PERSONAL @vigill.dev WEBMAIL INBOX & OUTBOX (`/api/v1/mailbox/*`)
  // =========================================================================
  if (method === 'GET' && pathname === '/api/v1/mailbox/messages') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    await ensureWorkTables(env);

    const folder = String(url.searchParams.get('folder') || 'inbox').trim().toLowerCase();
    const mailboxFilter = String(url.searchParams.get('mailbox') || 'all').trim().toLowerCase();
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 120);
    const rawLimit = Number(url.searchParams.get('limit') || '100');
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.round(rawLimit))) : 100;

    const where = [];
    const params = [];

    if (folder === 'starred') {
      where.push("is_starred = 1 AND folder != 'trash'");
    } else if (folder === 'all') {
      where.push("folder != 'trash'");
    } else if (VALID_MAILBOX_FOLDERS.has(folder)) {
      params.push(folder);
      where.push(`folder = ?${params.length}`);
    } else {
      params.push('inbox');
      where.push(`folder = ?${params.length}`);
    }

    if (mailboxFilter && mailboxFilter !== 'all') {
      params.push(mailboxFilter);
      where.push(`LOWER(mailbox) = ?${params.length}`);
    }

    if (q) {
      params.push(`%${q}%`);
      const pIdx = params.length;
      where.push(
        `(LOWER(subject) LIKE ?${pIdx} OR LOWER(from_email) LIKE ?${pIdx} OR LOWER(from_name) LIKE ?${pIdx} OR LOWER(to_addresses) LIKE ?${pIdx} OR LOWER(text_body) LIKE ?${pIdx})`
      );
    }

    params.push(limit);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [listRes, countsRes, mailboxesRes] = await Promise.all([
      env.DB.prepare(
        `SELECT id, thread_id, resend_id, message_id_header, direction, folder, mailbox, from_name, from_email,
                to_addresses, cc_addresses, reply_to, subject, snippet, attachments_json, is_read, is_starred,
                delivery_status, error_detail, created_at, updated_at
         FROM mailbox_messages
         ${whereSql}
         ORDER BY created_at DESC
         LIMIT ?${params.length}`
      )
        .bind(...params)
        .all(),
      env.DB.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN folder = 'inbox' THEN 1 ELSE 0 END), 0) AS inbox,
           COALESCE(SUM(CASE WHEN folder = 'inbox' AND is_read = 0 THEN 1 ELSE 0 END), 0) AS inbox_unread,
           COALESCE(SUM(CASE WHEN folder = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
           COALESCE(SUM(CASE WHEN is_starred = 1 AND folder != 'trash' THEN 1 ELSE 0 END), 0) AS starred,
           COALESCE(SUM(CASE WHEN folder = 'archive' THEN 1 ELSE 0 END), 0) AS archive,
           COALESCE(SUM(CASE WHEN folder = 'trash' THEN 1 ELSE 0 END), 0) AS trash
         FROM mailbox_messages`
      ).first(),
      env.DB.prepare(
        'SELECT DISTINCT LOWER(mailbox) AS addr FROM mailbox_messages ORDER BY addr ASC LIMIT 25'
      ).all(),
    ]);

    const senders = parseMailboxSenders(env);
    const mailboxSet = new Set(senders.map((s) => s.email));
    for (const r of mailboxesRes.results || []) {
      if (r.addr && String(r.addr).endsWith('@vigill.dev')) mailboxSet.add(String(r.addr));
    }

    return jsonResp({
      folder,
      mailbox: mailboxFilter,
      messages: (listRes.results || []).map(formatMailboxMessageSummary),
      counts: {
        inbox: Number(countsRes?.inbox || 0),
        inboxUnread: Number(countsRes?.inbox_unread || 0),
        sent: Number(countsRes?.sent || 0),
        starred: Number(countsRes?.starred || 0),
        archive: Number(countsRes?.archive || 0),
        trash: Number(countsRes?.trash || 0),
      },
      mailboxes: Array.from(mailboxSet),
      senders,
      resendConfigured: Boolean(String(env.RESEND_API_KEY || '').trim()),
      webhookConfigured: Boolean(String(env.RESEND_WEBHOOK_SECRET || '').trim()),
    });
  }

  const mailboxItemMatch = pathname.match(/^\/api\/v1\/mailbox\/messages\/([A-Za-z0-9_-]+)$/);
  if (mailboxItemMatch && method === 'GET') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    await ensureWorkTables(env);

    const msgId = mailboxItemMatch[1];
    const row = await env.DB.prepare('SELECT * FROM mailbox_messages WHERE id = ?1')
      .bind(msgId)
      .first();
    if (!row) {
      return jsonResp({ error: 'message_not_found' }, 404);
    }

    let finalRow = row;
    if (url.searchParams.get('markRead') === '1' && !row.is_read) {
      const ts = nowIso();
      await env.DB.prepare('UPDATE mailbox_messages SET is_read = 1, updated_at = ?1 WHERE id = ?2')
        .bind(ts, msgId)
        .run();
      finalRow = { ...row, is_read: 1, updated_at: ts };
    }

    const threadRes = await env.DB.prepare(
      'SELECT * FROM mailbox_messages WHERE thread_id = ?1 ORDER BY created_at ASC LIMIT 50'
    )
      .bind(finalRow.thread_id)
      .all();

    return jsonResp({
      message: formatMailboxMessageFull(finalRow),
      thread: (threadRes.results || []).map((t) =>
        t.id === finalRow.id ? formatMailboxMessageFull(finalRow) : formatMailboxMessageFull(t)
      ),
    });
  }

  if (mailboxItemMatch && method === 'PATCH') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    await ensureWorkTables(env);

    const msgId = mailboxItemMatch[1];
    const existing = await env.DB.prepare('SELECT * FROM mailbox_messages WHERE id = ?1')
      .bind(msgId)
      .first();
    if (!existing) {
      return jsonResp({ error: 'message_not_found' }, 404);
    }
    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const nextRead =
      body?.isRead !== undefined ? (body.isRead ? 1 : 0) : Number(existing.is_read || 0);
    const nextStarred =
      body?.isStarred !== undefined ? (body.isStarred ? 1 : 0) : Number(existing.is_starred || 0);
    let nextFolder = existing.folder;
    if (body?.folder !== undefined) {
      const cand = String(body.folder || '').trim().toLowerCase();
      if (!VALID_MAILBOX_FOLDERS.has(cand)) {
        return jsonResp({ error: 'invalid_folder', message: 'Folder must be inbox, sent, archive, or trash.' }, 400);
      }
      nextFolder = cand;
    }

    const ts = nowIso();
    await env.DB.prepare(
      'UPDATE mailbox_messages SET is_read = ?1, is_starred = ?2, folder = ?3, updated_at = ?4 WHERE id = ?5'
    )
      .bind(nextRead, nextStarred, nextFolder, ts, msgId)
      .run();

    return jsonResp({
      ok: true,
      id: msgId,
      isRead: Boolean(nextRead),
      isStarred: Boolean(nextStarred),
      folder: nextFolder,
      updatedAt: ts,
    });
  }

  if (mailboxItemMatch && method === 'DELETE') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    await ensureWorkTables(env);

    const msgId = mailboxItemMatch[1];
    await env.DB.prepare('DELETE FROM mailbox_messages WHERE id = ?1').bind(msgId).run();
    return jsonResp({ ok: true, deleted: true, id: msgId });
  }

  if (method === 'POST' && pathname === '/api/v1/mailbox/send') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `mailbox_send:${auth.user.uid}`, 40, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl, 'Rate limit reached for outbound mail. Please wait a minute.');

    await ensureWorkTables(env);
    const body = await readJsonBody(request, 256_000, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;

    const rawFrom = String(body?.from || env.RESEND_FROM || 'Vigill <hello@vigill.dev>').trim();
    const senderEmail = extractBareEmail(rawFrom);
    if (!senderEmail || !senderEmail.endsWith('@vigill.dev')) {
      return jsonResp(
        { error: 'invalid_sender', message: 'Sender address must be a valid @vigill.dev address.' },
        400
      );
    }
    const configuredMatch = parseMailboxSenders(env).find((s) => s.email === senderEmail);
    const senderName =
      String(body?.senderName || '').trim() ||
      (rawFrom.includes('<') ? extractDisplayName(rawFrom) : '') ||
      configuredMatch?.name ||
      'Vigill';
    const formattedFrom = `${senderName} <${senderEmail}>`;

    const toList = Array.isArray(body?.to) ? body.to.map(extractBareEmail).filter(Boolean) : parseEmailList(body?.to);
    const ccList = Array.isArray(body?.cc) ? body.cc.map(extractBareEmail).filter(Boolean) : parseEmailList(body?.cc);
    const bccList = Array.isArray(body?.bcc) ? body.bcc.map(extractBareEmail).filter(Boolean) : parseEmailList(body?.bcc);
    if (toList.length === 0 || toList.length > 25) {
      return jsonResp(
        { error: 'invalid_recipients', message: 'Provide between 1 and 25 valid recipient email addresses.' },
        400
      );
    }

    const subject = String(body?.subject || '').trim().slice(0, 200);
    if (!subject) {
      return jsonResp({ error: 'missing_subject', message: 'Enter an email subject.' }, 400);
    }
    const bodyText = String(body?.text || '').replace(/\r\n/g, '\n').trim();
    if (!bodyText || bodyText.length > 100_000) {
      return jsonResp({ error: 'missing_body', message: 'Enter a message body before sending.' }, 400);
    }

    let threadId = `thr_${randomHex(10)}`;
    let inReplyToHeader = '';
    let referencesHeader = '';
    let quotedText = '';
    let quotedFrom = '';
    let quotedDate = '';

    const inReplyToId = String(body?.inReplyToId || '').trim();
    if (inReplyToId) {
      const parent = await env.DB.prepare('SELECT * FROM mailbox_messages WHERE id = ?1')
        .bind(inReplyToId)
        .first();
      if (parent) {
        threadId = parent.thread_id || threadId;
        if (parent.message_id_header) {
          inReplyToHeader = parent.message_id_header;
          referencesHeader = [parent.references_header, parent.message_id_header]
            .filter(Boolean)
            .join(' ')
            .trim()
            .slice(0, 900);
        }
        if (body?.includeQuote !== false && parent.text_body) {
          quotedText = String(parent.text_body).slice(0, 4000);
          quotedFrom = parent.from_name
            ? `${parent.from_name} <${parent.from_email}>`
            : parent.from_email;
          quotedDate = parent.created_at;
        }
      }
    }

    const msgId = `mbx_${randomHex(12)}`;
    const generatedMessageId = `<${msgId}@vigill.dev>`;
    const mailHeaders = { 'Message-ID': generatedMessageId };
    if (inReplyToHeader) mailHeaders['In-Reply-To'] = inReplyToHeader;
    if (referencesHeader) mailHeaders.References = referencesHeader;

    const rendered = buildPersonalOutboundEmail({
      senderName,
      senderEmail,
      subject,
      bodyText,
      quotedText,
      quotedFrom,
      quotedDate,
      origin: inferPublicSiteOrigin(env),
    });

    const replyTo = extractBareEmail(body?.replyTo) || senderEmail;
    const sendRes = await sendResendEmail(env, {
      fromOverride: formattedFrom,
      to: toList,
      cc: ccList,
      bcc: bccList,
      replyTo,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      headers: mailHeaders,
      idempotencyKey: `outbox/${msgId}`,
      category: 'personal_outbox',
      uid: auth.user.uid,
    });

    const ts = nowIso();
    const deliveryStatus = sendRes.ok ? 'sent' : sendRes.skipped ? 'skipped' : 'failed';
    const errorDetail = sendRes.ok ? '' : String(sendRes.error || 'send_failed').slice(0, 240);

    await env.DB.prepare(
      `INSERT INTO mailbox_messages
       (id, thread_id, resend_id, message_id_header, in_reply_to, references_header, direction, folder, mailbox,
        from_name, from_email, to_addresses, cc_addresses, bcc_addresses, reply_to, subject, snippet, text_body, html_body,
        attachments_json, is_read, is_starred, delivery_status, error_detail, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'outbound', 'sent', ?7, ?8, ?7, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, '[]', 1, 0, ?17, ?18, ?19, ?19)`
    )
      .bind(
        msgId,
        threadId,
        String(sendRes.id || ''),
        generatedMessageId,
        inReplyToHeader,
        referencesHeader,
        senderEmail,
        senderName.slice(0, 120),
        toList.join(', '),
        ccList.join(', '),
        bccList.join(', '),
        replyTo,
        rendered.subject,
        buildSnippet(bodyText),
        rendered.text,
        rendered.html,
        deliveryStatus,
        errorDetail,
        ts
      )
      .run();

    if (!sendRes.ok) {
      return jsonResp(
        {
          ok: false,
          messageId: msgId,
          threadId,
          skipped: Boolean(sendRes.skipped),
          error: sendRes.error || 'email_send_failed',
          message: sendRes.skipped
            ? 'RESEND_API_KEY is not configured on vigill-work yet. Saved to Outbox with status skipped.'
            : `Email delivery failed (${sendRes.error || sendRes.status || 'unknown'}).`,
        },
        sendRes.skipped ? 503 : 502
      );
    }

    return jsonResp(
      {
        ok: true,
        id: msgId,
        threadId,
        resendId: sendRes.id || '',
        from: formattedFrom,
        to: toList,
        subject: rendered.subject,
        deliveryStatus: 'sent',
        createdAt: ts,
      },
      201
    );
  }

  // =========================================================================
  // OWNER UX ANALYTICS & ADMIN PORTAL (`/api/v1/admin/*`)
  // =========================================================================
  if (method === 'GET' && pathname === '/api/v1/admin/analytics') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;

    const rawDays = Number(url.searchParams.get('days') || '7');
    const windowDays = Number.isFinite(rawDays) ? Math.min(90, Math.max(1, Math.round(rawDays))) : 7;
    const cutoffIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();

    let rows = [];
    try {
      const res = await env.DB.prepare(
        `SELECT event_name, session_id, uid, path, referrer, meta_json, created_at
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
    const deviceSessions = new Map();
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

      if (day) {
        const d = dailyMap.get(day) || { date: day, events: 0, views: 0, installs: 0, signups: 0, sessions: new Set() };
        d.events += 1;
        d.sessions.add(sid);
        if (ev === 'page_view') d.views += 1;
        if (ev === 'install_copied') d.installs += 1;
        if (ev === 'signup_completed') d.signups += 1;
        dailyMap.set(day, d);
      }

      const vp = ['mobile', 'tablet', 'desktop'].includes(meta.vp) ? meta.vp : 'unknown';
      if (!deviceSessions.has(sid) || (deviceSessions.get(sid) === 'unknown' && vp !== 'unknown')) {
        deviceSessions.set(sid, vp);
      }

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

      if (ev === 'rage_click') {
        const label = String(meta.tag || 'element').slice(0, 48);
        const k = `${path}::${label}`;
        const prev = rageMap.get(k) || { path, label, count: 0 };
        prev.count += 1;
        rageMap.set(k, prev);
      }
      if (ev === 'dead_click') {
        const label = String(meta.tag || 'element').slice(0, 48);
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
        meta.message ||
        meta.tag ||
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

  if (method === 'GET' && pathname === '/api/v1/admin/portal') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;

    await ensureWorkTables(env);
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
      mailboxStatsRow,
    ] = await Promise.all([
      env.DB.prepare(
        `SELECT uid, email, display_name, email_verified, (password_hash != '') AS has_password, created_at, updated_at
         FROM users ORDER BY created_at DESC LIMIT 300`
      ).all(),
      env.DB.prepare('SELECT uid, provider, login FROM oauth_accounts').all().catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT owner_id, plan, max_devices, subscription_status, created_at, updated_at FROM accounts'
      ).all(),
      env.DB.prepare('SELECT owner_id, status, platform, last_sync_at FROM devices').all(),
      env.DB.prepare(
        'SELECT owner_id, COUNT(*) AS cnt FROM brain_files WHERE deleted = 0 GROUP BY owner_id'
      )
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT owner_id, COUNT(*) AS runs, COALESCE(SUM(tokens_used), 0) AS tokens FROM dream_runs WHERE created_at >= ?1 GROUP BY owner_id'
      )
        .bind(cutoffIso)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT uid, COUNT(*) AS cnt FROM refresh_tokens WHERE revoked_at_ms = 0 AND expires_at_ms > ?1 GROUP BY uid'
      )
        .bind(nowMs)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT key, failures, locked_until_ms, updated_at FROM auth_lockouts WHERE locked_until_ms > ?1'
      )
        .bind(nowMs)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT event_type, plan, amount_cents, currency, created_at FROM billing_events WHERE created_at >= ?1 ORDER BY created_at DESC'
      )
        .bind(cutoffIso)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        'SELECT id, name, email, team_size, topic, message, status, created_at FROM sales_inquiries ORDER BY created_at DESC LIMIT 40'
      )
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, resend_id, direction, category, recipient, sender, subject, uid, status, http_status, error_detail, last_event_at, created_at
         FROM email_logs WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 150`
      )
        .bind(cutoffIso)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, uid, email, purpose, attempts, max_attempts, expires_at_ms, consumed_at_ms, created_at
         FROM email_otps WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 80`
      )
        .bind(cutoffIso)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, category, action, status, uid, email, provider, path, ip_hint, detail, meta_json, created_at
         FROM admin_activity_events WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 150`
      )
        .bind(cutoffIso)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT id, event_name, session_id, uid, path, meta_json, created_at
         FROM analytics_events WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 200`
      )
        .bind(cutoffIso)
        .all()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN folder = 'inbox' THEN 1 ELSE 0 END), 0) AS inbox_total,
           COALESCE(SUM(CASE WHEN folder = 'inbox' AND is_read = 0 THEN 1 ELSE 0 END), 0) AS inbox_unread
         FROM mailbox_messages`
      )
        .first()
        .catch(() => ({ inbox_total: 0, inbox_unread: 0 })),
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
      const methods = [...(u.has_password ? ['email'] : []), ...oauthProviders];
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
      if (st === 'sent' || st === 'received') emailSummary.sent += 1;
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
      if (
        ev.event_name === 'scroll_depth' ||
        ev.event_name === 'time_on_page' ||
        ev.event_name === 'web_vital'
      ) {
        continue;
      }
      let meta = {};
      try {
        meta = JSON.parse(ev.meta_json || '{}') || {};
      } catch {
        meta = {};
      }
      const cat =
        ev.event_name === 'page_view' ||
        ev.event_name === 'blog_read' ||
        ev.event_name === 'docs_viewed' ||
        ev.event_name === 'benchmarks_viewed' ||
        ev.event_name === 'pricing_viewed'
          ? 'visit'
          : ev.event_name === 'signup_started' || ev.event_name === 'signup_completed'
            ? 'signup'
            : ev.event_name === 'rage_click' || ev.event_name === 'dead_click' || ev.event_name === 'ux_error'
              ? 'friction'
              : 'interaction';
      const detailParts = [
        meta.message || meta.tag || meta.location || meta.slug || '',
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

    const inquiries = inquiriesRes.results || [];
    const senders = parseMailboxSenders(env);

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
          mailboxSendersCount: senders.length,
          mailboxInboxTotal: Number(mailboxStatsRow?.inbox_total || 0),
          mailboxUnreadCount: Number(mailboxStatsRow?.inbox_unread || 0),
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
      emailTemplates: buildAdminEmailPreviews(inferPublicSiteOrigin(env)),
    });
  }

  if (method === 'POST' && pathname === '/api/v1/admin/email-test') {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
    const rl = await checkRateLimit(env, `admin_email_test:${auth.user.uid}`, 6, 10 * 60 * 1000);
    if (rl.limited) return rateLimitResp(rl, 'Too many test emails sent. Please wait a few minutes.');

    const body = await readJsonBody(request, 4096, { requireJsonContentType: true });
    const bodyErr = bodyErrorResp(body);
    if (bodyErr) return bodyErr;
    const templateId = String(body?.templateId || 'otp_verify').trim();
    const previews = buildAdminEmailPreviews(inferPublicSiteOrigin(env));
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
            ? 'RESEND_API_KEY is not configured on vigill-work yet.'
            : `Email delivery failed (${res.error || res.status || 'unknown'}).`,
        },
        res.skipped ? 503 : 502
      );
    }
    return jsonResp({ ok: true, id: res.id, sentTo: auth.user.email, templateId: chosen.id });
  }

  const adminInqMatch =
    method === 'PATCH' && pathname.match(/^\/api\/v1\/admin\/inquiries\/([A-Za-z0-9_-]+)$/);
  if (adminInqMatch) {
    const auth = await requireWorkAdmin(request, env);
    if (auth.error) return auth.error;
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

  return jsonResp({ error: 'not_found' }, 404);
}

function withWorkSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; frame-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://vigill.dev https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Internal Service-Binding RPC from khipu-cloud (never reachable over public DNS)
    if (
      url.hostname === 'work.internal' &&
      request.headers.get('X-Vigill-Internal') === '1' &&
      url.pathname.startsWith('/internal/')
    ) {
      try {
        return await handleInternalRpc(request, env, url);
      } catch (err) {
        console.error('Unhandled internal RPC error:', err);
        return jsonResp({ error: 'internal_rpc_error' }, 500);
      }
    }

    if (url.hostname === 'work.vigill.dev' && url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      return withWorkSecurityHeaders(
        new Response('User-agent: *\nDisallow: /\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
        })
      );
    }

    if (
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/webhooks/') ||
      url.pathname.startsWith('/internal/')
    ) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (err) {
        console.error('Unhandled Work API error:', err);
        return jsonResp(
          { error: 'internal_error', message: 'Internal server error. Please try again shortly.' },
          500
        );
      }
    }

    if (!env.ASSETS) {
      return jsonResp({ ok: true, service: 'vigill-work' });
    }
    const assetResp = await env.ASSETS.fetch(request);
    const contentType = String(assetResp.headers.get('Content-Type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      const headers = new Headers(assetResp.headers);
      headers.set('Cache-Control', 'no-store');
      return withWorkSecurityHeaders(
        new Response(assetResp.body, {
          status: assetResp.status,
          statusText: assetResp.statusText,
          headers,
        })
      );
    }
    return withWorkSecurityHeaders(assetResp);
  },

  async scheduled(_event, env) {
    const now = Date.now();
    const rateCutoff = now - 24 * 60 * 60 * 1000;
    const analyticsCutoff = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    const trashCutoff = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await Promise.all([
        env.DB.prepare('DELETE FROM rate_limits WHERE ts_ms < ?1').bind(rateCutoff).run().catch(() => {}),
        env.DB.prepare('DELETE FROM analytics_events WHERE created_at < ?1').bind(analyticsCutoff).run().catch(() => {}),
        env.DB.prepare('DELETE FROM email_logs WHERE created_at < ?1').bind(analyticsCutoff).run().catch(() => {}),
        env.DB.prepare('DELETE FROM admin_activity_events WHERE created_at < ?1').bind(analyticsCutoff).run().catch(() => {}),
        env.DB.prepare("DELETE FROM mailbox_messages WHERE folder = 'trash' AND updated_at < ?1").bind(trashCutoff).run().catch(() => {}),
      ]);
    } catch (err) {
      console.error('Work scheduled cleanup error:', err);
    }
  },
};
