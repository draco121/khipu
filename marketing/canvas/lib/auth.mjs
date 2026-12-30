import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'vigill_canvas_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

export function timingSafeSecretEqual(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string') return false;
  if (!candidate || !expected) return false;
  return crypto.timingSafeEqual(sha256(candidate), sha256(expected));
}

export function isValidSixDigitPin(value) {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

export function verifyLoginPin(candidate, expectedPin) {
  if (typeof candidate !== 'string' || typeof expectedPin !== 'string') return false;
  const trimmed = candidate.trim();
  if (!isValidSixDigitPin(trimmed) || !isValidSixDigitPin(expectedPin)) return false;
  return timingSafeSecretEqual(trimmed, expectedPin);
}

export function extractClientIp(req) {
  const cfIp = req?.headers?.['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }
  return req?.socket?.remoteAddress || 'unknown';
}

export function createPinRateLimiter({
  maxAttempts = 5,
  globalMaxAttempts = 25,
  windowMs = 15 * 60 * 1000,
  nowFn = () => Date.now(),
} = {}) {
  const ipBuckets = new Map();
  let globalBucket = { count: 0, resetAt: 0 };

  function pruneIfNeeded(now) {
    if (ipBuckets.size > 5000) {
      for (const [ip, entry] of ipBuckets.entries()) {
        if (entry.resetAt <= now) ipBuckets.delete(ip);
      }
    }
  }

  function check(ip) {
    const now = nowFn();
    if (globalBucket.resetAt <= now) {
      globalBucket = { count: 0, resetAt: now + windowMs };
    }
    if (globalBucket.count >= globalMaxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((globalBucket.resetAt - now) / 1000));
      return { allowed: false, retryAfterSec, scope: 'global' };
    }

    const entry = ipBuckets.get(ip);
    if (entry) {
      if (entry.resetAt <= now) {
        ipBuckets.delete(ip);
      } else if (entry.count >= maxAttempts) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        return { allowed: false, retryAfterSec, scope: 'ip' };
      }
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  function recordFailure(ip) {
    const now = nowFn();
    pruneIfNeeded(now);

    if (globalBucket.resetAt <= now) {
      globalBucket = { count: 1, resetAt: now + windowMs };
    } else {
      globalBucket.count += 1;
    }

    const entry = ipBuckets.get(ip);
    if (!entry || entry.resetAt <= now) {
      const next = { count: 1, resetAt: now + windowMs };
      ipBuckets.set(ip, next);
      return next;
    }
    entry.count += 1;
    return entry;
  }

  function reset(ip) {
    ipBuckets.delete(ip);
  }

  return { check, recordFailure, reset };
}

function deriveCookieKey(secret) {
  return crypto.createHmac('sha256', String(secret)).update('vigill-canvas-session-v1').digest();
}

export function signSessionCookie(secret, nowSec = Math.floor(Date.now() / 1000)) {
  const payload = {
    v: 1,
    sub: 'canvas-operator',
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', deriveCookieKey(secret))
    .update(payloadB64, 'utf8')
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifySessionCookie(token, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || typeof secret !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', deriveCookieKey(secret))
    .update(payloadB64, 'utf8')
    .digest();

  let providedSig;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }

  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || payload.v !== 1 || typeof payload.exp !== 'number') return null;
    if (payload.exp <= nowSec) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function isRequestHttps(req) {
  if (req?.socket?.encrypted) return true;
  const forwarded = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwarded === 'https';
}

export function buildSessionCookieHeader(value, { secure, maxAge = SESSION_TTL_SECONDS } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function normalizeTeamDomain(domain) {
  if (!domain) return '';
  let clean = String(domain).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!clean.includes('.')) {
    clean = `${clean}.cloudflareaccess.com`;
  }
  return clean;
}

function jwtAlgToVerifySpec(alg) {
  switch (alg) {
    case 'RS256':
      return { algorithm: 'RSA-SHA256', dsaEncoding: undefined };
    case 'RS384':
      return { algorithm: 'RSA-SHA384', dsaEncoding: undefined };
    case 'RS512':
      return { algorithm: 'RSA-SHA512', dsaEncoding: undefined };
    case 'ES256':
      return { algorithm: 'SHA256', dsaEncoding: 'ieee-p1363' };
    case 'ES384':
      return { algorithm: 'SHA384', dsaEncoding: 'ieee-p1363' };
    default:
      return null;
  }
}

export function createAuthenticator({
  authSecret,
  cfAccessTeamDomain = '',
  cfAccessAud = '',
  fetchJwks = null,
} = {}) {
  const teamDomain = normalizeTeamDomain(cfAccessTeamDomain);
  const audience = String(cfAccessAud || '').trim();
  const cfEnabled = Boolean(teamDomain && audience);

  let jwksCache = { keys: [], fetchedAt: 0 };

  async function getJwks(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && jwksCache.keys.length > 0 && now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS) {
      return jwksCache.keys;
    }

    let data;
    if (typeof fetchJwks === 'function') {
      data = await fetchJwks(teamDomain);
    } else {
      const resp = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) {
        throw new Error(`Cloudflare Access JWKS fetch failed: ${resp.status}`);
      }
      data = await resp.json();
    }

    const keys = Array.isArray(data?.keys) ? data.keys : [];
    jwksCache = { keys, fetchedAt: now };
    return keys;
  }

  async function verifyCfAccessJwt(token) {
    if (!cfEnabled || !token || typeof token !== 'string') return null;
    const segments = token.split('.');
    if (segments.length !== 3) return null;

    const [headerB64, payloadB64, sigB64] = segments;
    let header;
    let payload;
    try {
      header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      return null;
    }

    const verifySpec = jwtAlgToVerifySpec(header?.alg);
    if (!verifySpec) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload?.exp !== 'number' || payload.exp <= nowSec - 30) return null;
    if (typeof payload?.nbf === 'number' && payload.nbf > nowSec + 30) return null;

    const expectedIss = `https://${teamDomain}`;
    const tokenIss = String(payload?.iss || '').replace(/\/+$/, '');
    if (tokenIss !== expectedIss) return null;

    const audList = Array.isArray(payload?.aud) ? payload.aud : [payload?.aud];
    if (!audList.includes(audience)) return null;

    let keys = await getJwks(false);
    let candidates = header?.kid ? keys.filter((k) => k.kid === header.kid) : keys;
    if (candidates.length === 0 && header?.kid) {
      keys = await getJwks(true);
      candidates = keys.filter((k) => k.kid === header.kid);
    }
    if (candidates.length === 0) return null;

    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    let sigBuf;
    try {
      sigBuf = Buffer.from(sigB64, 'base64url');
    } catch {
      return null;
    }

    for (const jwk of candidates) {
      try {
        const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
        const keyOrOpts = verifySpec.dsaEncoding
          ? { key: publicKey, dsaEncoding: verifySpec.dsaEncoding }
          : publicKey;
        const ok = crypto.verify(verifySpec.algorithm, signingInput, keyOrOpts, sigBuf);
        if (ok) {
          return {
            authenticated: true,
            mode: 'cf_access',
            email: payload.email || payload.sub || 'cf-access-user',
          };
        }
      } catch {
        // Try next candidate JWK
      }
    }
    return null;
  }

  async function authenticateRequest(req, parsedUrl) {
    // Strictly ban query-string ?token= authentication across all authenticated endpoints
    if (parsedUrl && parsedUrl.searchParams.has('token')) {
      return {
        authenticated: false,
        reason: 'query_token_forbidden',
        error: 'Query-string token authentication is forbidden',
      };
    }

    const cfJwt = req.headers['cf-access-jwt-assertion'];
    if (cfJwt && cfEnabled) {
      try {
        const cfAuth = await verifyCfAccessJwt(String(cfJwt));
        if (cfAuth) return cfAuth;
      } catch {
        // Fall through to check other valid credentials if CF verification fails
      }
    }

    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const bearerToken = authHeader.slice('Bearer '.length).trim();
      if (timingSafeSecretEqual(bearerToken, authSecret)) {
        return {
          authenticated: true,
          mode: 'bearer',
          email: 'api-bearer',
        };
      }
    }

    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[SESSION_COOKIE_NAME];
    if (sessionToken) {
      const payload = verifySessionCookie(sessionToken, authSecret);
      if (payload) {
        return {
          authenticated: true,
          mode: 'cookie',
          email: payload.sub || 'canvas-operator',
        };
      }
    }

    return {
      authenticated: false,
      reason: 'unauthorized',
      error: 'Authentication required',
    };
  }

  return {
    authenticateRequest,
    verifyCfAccessJwt,
    cfEnabled,
  };
}
