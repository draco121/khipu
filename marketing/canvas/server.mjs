import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildSessionCookieHeader,
  createAuthenticator,
  createPinRateLimiter,
  extractClientIp,
  isRequestHttps,
  isValidSixDigitPin,
  signSessionCookie,
  verifyLoginPin,
} from './lib/auth.mjs';
import { renderMinimalLoginShell } from './lib/login-shell.mjs';
import { serveMediaFile } from './lib/media.mjs';
import { createCampaignStore } from './lib/store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MARKETING_ROOT = path.resolve(__dirname, '..');

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function loadEnvFileIfPresent(envFilePath) {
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

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Request body too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON payload');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function serveStaticDistFile(res, distDir, reqPath) {
  const resolvedDist = path.resolve(distDir);
  if (!fs.existsSync(resolvedDist)) {
    return false;
  }

  let cleanPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch {
    return false;
  }
  if (cleanPath.includes('\0') || cleanPath.includes('..')) {
    return false;
  }

  let candidate = path.resolve(resolvedDist, cleanPath);
  const rel = path.relative(resolvedDist, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return false;
  }

  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    // Only fall back to index.html for non-asset SPA routes
    if (cleanPath.startsWith('assets/') || cleanPath.startsWith('fonts/')) {
      return false;
    }
    candidate = path.join(resolvedDist, 'index.html');
    if (!fs.existsSync(candidate)) {
      return false;
    }
  }

  const ext = path.extname(candidate).toLowerCase();
  const contentType = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-store' : 'public, max-age=3600';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  fs.createReadStream(candidate).pipe(res);
  return true;
}

export function createCanvasServer(options = {}) {
  const marketingRoot = path.resolve(options.marketingRoot || DEFAULT_MARKETING_ROOT);
  const statePath = path.resolve(
    options.statePath || path.join(marketingRoot, 'campaign', 'state.json')
  );
  const eventsPath = path.resolve(
    options.eventsPath || path.join(marketingRoot, 'campaign', 'events.jsonl')
  );
  const distDir = path.resolve(options.distDir || path.join(__dirname, 'dist'));

  const authSecret = String(options.authSecret || process.env.CANVAS_AUTH_SECRET || '').trim();
  if (authSecret.length < 16) {
    throw new Error('CANVAS_AUTH_SECRET must be at least 16 characters');
  }

  const loginPin = String(options.loginPin ?? process.env.CANVAS_LOGIN_PIN ?? '').trim();
  if (!isValidSixDigitPin(loginPin)) {
    throw new Error('CANVAS_LOGIN_PIN must be a 6-digit numeric string');
  }

  const pinLimiter = createPinRateLimiter({
    maxAttempts: options.rateLimitMaxAttempts ?? 5,
    globalMaxAttempts: options.rateLimitGlobalMaxAttempts ?? 25,
    windowMs: options.rateLimitWindowMs ?? 15 * 60 * 1000,
  });

  const store = createCampaignStore({ statePath, eventsPath, marketingRoot });
  const authenticator = createAuthenticator({
    authSecret,
    cfAccessTeamDomain: options.cfAccessTeamDomain ?? process.env.CF_ACCESS_TEAM_DOMAIN ?? '',
    cfAccessAud: options.cfAccessAud ?? process.env.CF_ACCESS_AUD ?? '',
    fetchJwks: options.fetchJwks ?? null,
  });

  const sseClients = new Set();

  function broadcastSse(eventName, data) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  const keepaliveTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20000);
  keepaliveTimer.unref();

  const server = http.createServer(async (req, res) => {
    const rawPathPart = String(req.url || '/').split('?')[0];
    if (/(?:^|\/)\.\.(?:\/|$)|%2e%2e|%5c|\\/i.test(rawPathPart)) {
      sendJson(res, 403, { ok: false, error: 'Path traversal forbidden' });
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid request URL' });
      return;
    }

    const pathname = parsedUrl.pathname;

    // 1. Public liveness probe (zero campaign data)
    if (req.method === 'GET' && pathname === '/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    // 2. Strictly reject ?token= query-string auth on every other route
    if (parsedUrl.searchParams.has('token')) {
      sendJson(res, 401, {
        ok: false,
        error: 'Query-string token authentication is forbidden',
      });
      return;
    }

    // 3. Cookie PIN login / logout endpoints
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const clientIp = extractClientIp(req);
      const gate = pinLimiter.check(clientIp);
      if (!gate.allowed) {
        sendJson(
          res,
          429,
          {
            ok: false,
            error: `Too many failed PIN attempts. Try again in ${gate.retryAfterSec}s.`,
            retryAfterSec: gate.retryAfterSec,
          },
          { 'Retry-After': String(gate.retryAfterSec) }
        );
        return;
      }

      try {
        const body = await readJsonBody(req);
        const candidate = String(body?.pin ?? body?.secret ?? '').trim();
        if (!verifyLoginPin(candidate, loginPin)) {
          pinLimiter.recordFailure(clientIp);
          sendJson(res, 401, { ok: false, error: 'Invalid 6-digit PIN' });
          return;
        }
        pinLimiter.reset(clientIp);
        const cookieVal = signSessionCookie(authSecret);
        const secureCookie =
          typeof options.cookieSecure === 'boolean'
            ? options.cookieSecure
            : isRequestHttps(req);
        const setCookie = buildSessionCookieHeader(cookieVal, { secure: secureCookie });
        sendJson(
          res,
          200,
          { ok: true, authenticated: true, mode: 'cookie' },
          { 'Set-Cookie': setCookie }
        );
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, error: err.message });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      const secureCookie =
        typeof options.cookieSecure === 'boolean'
          ? options.cookieSecure
          : isRequestHttps(req);
      const clearCookie = buildSessionCookieHeader('', {
        secure: secureCookie,
        maxAge: 0,
      });
      sendJson(res, 200, { ok: true, authenticated: false }, { 'Set-Cookie': clearCookie });
      return;
    }

    // 4. Strict authentication gate for all remaining routes
    const auth = await authenticator.authenticateRequest(req, parsedUrl);
    if (!auth.authenticated) {
      if (pathname === '/' || (!pathname.startsWith('/api/') && !pathname.startsWith('/media/') && !pathname.startsWith('/assets/') && !pathname.startsWith('/fonts/'))) {
        const html = renderMinimalLoginShell();
        res.writeHead(401, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Referrer-Policy': 'no-referrer',
        });
        res.end(html);
        return;
      }

      sendJson(res, 401, { ok: false, error: auth.error || 'Unauthorized' });
      return;
    }

    // 5. Authenticated API routes
    if (req.method === 'GET' && pathname === '/api/auth/session') {
      sendJson(res, 200, {
        ok: true,
        authenticated: true,
        mode: auth.mode,
        email: auth.email,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      const state = store.readState();
      const events = store.readRecentEvents(100);
      sendJson(res, 200, { ok: true, state, events });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
      });
      res.flushHeaders?.();

      const snapshot = {
        state: store.readState(),
        events: store.readRecentEvents(100),
      };
      res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);

      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/api/storyboard/')) {
      const id = decodeURIComponent(pathname.slice('/api/storyboard/'.length));
      const result = store.readStoryboard(id);
      if (!result.ok) {
        sendJson(res, result.status, { ok: false, error: result.error });
        return;
      }
      sendJson(res, 200, { ok: true, storyboard: result.storyboard });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/steer/campaign') {
      try {
        const body = await readJsonBody(req);
        const { state, event } = await store.steerCampaign(body);
        broadcastSse('state', state);
        broadcastSse('activity', event);
        sendJson(res, 200, { ok: true, state, event });
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, error: err.message });
      }
      return;
    }

    if (req.method === 'POST' && pathname.startsWith('/api/steer/item/')) {
      const itemId = decodeURIComponent(pathname.slice('/api/steer/item/'.length));
      if (!itemId) {
        sendJson(res, 400, { ok: false, error: 'Missing item id' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const { state, item, event } = await store.steerItem(itemId, body);
        broadcastSse('state', state);
        broadcastSse('activity', event);
        sendJson(res, 200, { ok: true, item, state, event });
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, error: err.message });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/internal/upsert') {
      try {
        const body = await readJsonBody(req);
        const { state, event } = await store.upsert(body);
        broadcastSse('state', state);
        broadcastSse('activity', event);
        sendJson(res, 200, { ok: true, state, event });
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, error: err.message });
      }
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/media/')) {
      const rawSubpath = pathname.slice('/media/'.length);
      serveMediaFile(req, res, marketingRoot, rawSubpath);
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: `Unknown API route: ${pathname}` });
      return;
    }

    // 6. Authenticated UI static dist
    if (req.method === 'GET' || req.method === 'HEAD') {
      const served = serveStaticDistFile(res, distDir, pathname);
      if (served) return;

      // Fallback minimal placeholder if dist hasn't been built yet
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end('<!doctype html><html><body><h1>Vigill Canvas</h1><p>UI bundle missing; run npm run build in marketing/canvas.</p></body></html>');
      return;
    }

    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  });

  server.on('close', () => {
    clearInterval(keepaliveTimer);
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  });

  return { server, store, authenticator };
}

function runCli() {
  const homeDir = process.env.HOME || '';
  const defaultEnvFile = homeDir ? path.join(homeDir, '.vigill', 'canvas.env') : '';
  const envFromFile = loadEnvFileIfPresent(process.env.CANVAS_ENV_FILE || defaultEnvFile);
  for (const [k, v] of Object.entries(envFromFile)) {
    if (!(k in process.env)) {
      process.env[k] = v;
    }
  }

  const host = process.env.CANVAS_HOST || '127.0.0.1';
  const port = Number.parseInt(process.env.CANVAS_PORT || '7440', 10);
  const { server } = createCanvasServer();

  server.listen(port, host, () => {
    console.log(`[vigill-canvas] Listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
