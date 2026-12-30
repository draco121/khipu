import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createCanvasServer } from '../server.mjs';

function rawHttpGet(baseUrl, rawPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(baseUrl);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: rawPath,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_PIN = '482917';
const CF_DOMAIN = 'vigill-test.cloudflareaccess.com';
const CF_AUD = 'test-aud-tag-123456';

function signRs256Jwt(payload, privateKey, { kid = 'k1', headerOverride = {} } = {}) {
  const header = { alg: 'RS256', typ: 'JWT', kid, ...headerOverride };
  const h = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
  const p = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${h}.${p}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey).toString('base64url');
  return `${signingInput}.${sig}`;
}

describe('Vigill Live Observation & Steering Canvas', () => {
  let tmpDir;
  let marketingDir;
  let outsideFile;
  let statePath;
  let eventsPath;
  let server;
  let baseUrl;
  let rsaPair;
  let rsaJwk;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-canvas-test-'));
    marketingDir = path.join(tmpDir, 'marketing');
    outsideFile = path.join(tmpDir, 'secret-outside.txt');
    fs.mkdirSync(path.join(marketingDir, 'campaign', 'storyboards'), { recursive: true });
    fs.mkdirSync(path.join(marketingDir, 'videos', 'day01'), { recursive: true });
    fs.writeFileSync(outsideFile, 'DO_NOT_LEAK_OUTSIDE_MARKETING', 'utf8');

    // Sample video/binary file & storyboard inside marketing/
    fs.writeFileSync(
      path.join(marketingDir, 'videos', 'day01', 'sample.mp4'),
      Buffer.from('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ')
    );
    try {
      fs.symlinkSync(outsideFile, path.join(marketingDir, 'videos', 'day01', 'escape-link.txt'));
    } catch {
      // ignore if symlinks unsupported
    }

    fs.writeFileSync(
      path.join(marketingDir, 'campaign', 'storyboards', 'day01-reel-context-rot.json'),
      JSON.stringify({
        id: 'day01-reel-context-rot',
        day: 1,
        platform: 'instagram',
        formatId: 'F-B',
        aspectRatio: '9:16',
        shaderPlan: 'dot-matrix',
        motionSpec: { idleWobble: false },
        scenes: [{ id: 's1', label: 'Cold Open', durationSec: 3 }],
      })
    );
    fs.writeFileSync(
      path.join(marketingDir, 'campaign', 'storyboards', 'day01-reel-context-rot.md'),
      '# Day 1 Reel Storyboard\n'
    );

    statePath = path.join(marketingDir, 'campaign', 'state.json');
    eventsPath = path.join(marketingDir, 'campaign', 'events.jsonl');

    rsaPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    rsaJwk = rsaPair.publicKey.export({ format: 'jwk' });
    rsaJwk.kid = 'k1';
    rsaJwk.alg = 'RS256';
    rsaJwk.use = 'sig';

    const created = createCanvasServer({
      marketingRoot: marketingDir,
      statePath,
      eventsPath,
      distDir: path.join(tmpDir, 'dist-missing'),
      authSecret: TEST_SECRET,
      loginPin: TEST_PIN,
      cfAccessTeamDomain: CF_DOMAIN,
      cfAccessAud: CF_AUD,
      fetchJwks: async () => ({ keys: [rsaJwk] }),
    });
    server = created.server;

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves GET /health as 200 { ok: true } with zero campaign data', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { ok: true });
  });

  it('returns 401 on unauthenticated /api/*, /media/*, and minimal login shell on /', async () => {
    const stateRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(stateRes.status, 401);

    const eventsRes = await fetch(`${baseUrl}/api/events`);
    assert.equal(eventsRes.status, 401);

    const sbRes = await fetch(`${baseUrl}/api/storyboard/day01-reel-context-rot`);
    assert.equal(sbRes.status, 401);

    const mediaRes = await fetch(`${baseUrl}/media/videos/day01/sample.mp4`);
    assert.equal(mediaRes.status, 401);

    const steerRes = await fetch(`${baseUrl}/api/steer/campaign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pause' }),
    });
    assert.equal(steerRes.status, 401);

    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 401);
    const rootHtml = await rootRes.text();
    assert.match(rootHtml, /Unlock Observation Canvas/);
    assert.doesNotMatch(rootHtml, /day01-reel-context-rot/);
  });

  it('strictly rejects ?token= query-string authentication even with valid secret or PIN', async () => {
    const routes = [
      `/?token=${TEST_SECRET}`,
      `/api/state?token=${TEST_PIN}`,
      `/api/events?token=${TEST_SECRET}`,
      `/media/videos/day01/sample.mp4?token=${TEST_PIN}`,
    ];
    for (const route of routes) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 401, `Expected 401 for ${route}`);
      const body = await res.json();
      assert.match(body.error, /Query-string token authentication is forbidden/i);
    }

    // Even when combined with Bearer header, ?token= must still be rejected
    const bothRes = await fetch(`${baseUrl}/api/state?token=${TEST_SECRET}`, {
      headers: { Authorization: `Bearer ${TEST_SECRET}` },
    });
    assert.equal(bothRes.status, 401);
  });

  it('authenticates via 6-digit PIN cookie, enforces brute-force 429 lockout, and preserves machine Bearer secret', async () => {
    // Submitting raw CANVAS_AUTH_SECRET to browser PIN login must fail 401
    const rawSecretRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.10',
      },
      body: JSON.stringify({ secret: TEST_SECRET }),
    });
    assert.equal(rawSecretRes.status, 401);

    // Wrong 6-digit PIN returns 401; 5 failures trigger 429 lockout with Retry-After
    for (let i = 0; i < 4; i += 1) {
      const failRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.10',
        },
        body: JSON.stringify({ pin: '000000' }),
      });
      assert.equal(failRes.status, 401);
    }

    const lockedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.10',
      },
      body: JSON.stringify({ pin: TEST_PIN }),
    });
    assert.equal(lockedRes.status, 429);
    const retryAfter = Number.parseInt(lockedRes.headers.get('retry-after') || '0', 10);
    assert.ok(retryAfter > 0);
    const lockedBody = await lockedRes.json();
    assert.match(lockedBody.error, /Too many failed PIN attempts/i);

    // Machine-to-machine Bearer auth with CANVAS_AUTH_SECRET continues to succeed
    const bearerRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Authorization: `Bearer ${TEST_SECRET}` },
    });
    assert.equal(bearerRes.status, 200);

    // Valid 6-digit PIN from an unblocked IP issues HttpOnly SameSite=Lax cookie (+ Secure on HTTPS)
    const httpsLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.20',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ pin: TEST_PIN }),
    });
    assert.equal(httpsLoginRes.status, 200);
    const setCookieHttps = httpsLoginRes.headers.get('set-cookie') || '';
    assert.match(setCookieHttps, /^vigill_canvas_session=/);
    assert.match(setCookieHttps, /HttpOnly/i);
    assert.match(setCookieHttps, /SameSite=Lax/i);
    assert.match(setCookieHttps, /Path=\//);
    assert.match(setCookieHttps, /Secure/i);

    // Local HTTP login omits Secure so plain http://127.0.0.1 browsers work
    const localLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.21',
      },
      body: JSON.stringify({ pin: TEST_PIN }),
    });
    assert.equal(localLoginRes.status, 200);
    const cookieHeader = (localLoginRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookieHeader.startsWith('vigill_canvas_session='));

    // Tampered cookie is rejected
    const tamperedCookie = cookieHeader.slice(0, -4) + 'AAAA';
    const tamperedRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: tamperedCookie },
    });
    assert.equal(tamperedRes.status, 401);

    // Valid cookie accesses /api/state and /api/storyboard/:id
    const stateRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(stateRes.status, 200);
    const stateBody = await stateRes.json();
    assert.equal(stateBody.state.campaignId, 'launch-30d');

    const sbRes = await fetch(`${baseUrl}/api/storyboard/day01-reel-context-rot`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(sbRes.status, 200);
    const sbBody = await sbRes.json();
    assert.equal(sbBody.storyboard.exists, true);
    assert.equal(sbBody.storyboard.json.formatId, 'F-B');
    assert.match(sbBody.storyboard.markdown, /Day 1 Reel Storyboard/);
  });

  it('verifies Cloudflare Access JWT against JWKS and rejects invalid claims', async () => {
    const now = Math.floor(Date.now() / 1000);
    const validJwt = signRs256Jwt(
      {
        aud: [CF_AUD],
        iss: `https://${CF_DOMAIN}`,
        email: 'rajeev@vigill.dev',
        iat: now - 10,
        exp: now + 300,
      },
      rsaPair.privateKey
    );

    const okRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { 'Cf-Access-Jwt-Assertion': validJwt },
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.mode, 'cf_access');
    assert.equal(okBody.email, 'rajeev@vigill.dev');

    const wrongAudJwt = signRs256Jwt(
      {
        aud: ['other-aud'],
        iss: `https://${CF_DOMAIN}`,
        email: 'rajeev@vigill.dev',
        iat: now - 10,
        exp: now + 300,
      },
      rsaPair.privateKey
    );
    const badAudRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { 'Cf-Access-Jwt-Assertion': wrongAudJwt },
    });
    assert.equal(badAudRes.status, 401);

    const expiredJwt = signRs256Jwt(
      {
        aud: [CF_AUD],
        iss: `https://${CF_DOMAIN}`,
        email: 'rajeev@vigill.dev',
        iat: now - 600,
        exp: now - 120,
      },
      rsaPair.privateKey
    );
    const expiredRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { 'Cf-Access-Jwt-Assertion': expiredJwt },
    });
    assert.equal(expiredRes.status, 401);
  });

  it('enforces strict path traversal protection and HTTP Range on /media/*', async () => {
    const headers = { Authorization: `Bearer ${TEST_SECRET}` };

    const traversalPaths = [
      '/media/../secret-outside.txt',
      '/media/videos/../../secret-outside.txt',
      '/media/%2e%2e/secret-outside.txt',
      '/media/videos%5cday01%5csample.mp4',
    ];
    for (const p of traversalPaths) {
      const res = await rawHttpGet(baseUrl, p, headers);
      assert.equal(res.status, 403, `Expected 403 for ${p}`);
      assert.doesNotMatch(res.body, /DO_NOT_LEAK_OUTSIDE_MARKETING/);
    }

    // Symlink pointing outside marketing/ must also be blocked with 403
    if (fs.existsSync(path.join(marketingDir, 'videos', 'day01', 'escape-link.txt'))) {
      const symRes = await fetch(`${baseUrl}/media/videos/day01/escape-link.txt`, { headers });
      assert.equal(symRes.status, 403);
    }

    // Valid Range request returns 206 Partial Content
    const rangeRes = await fetch(`${baseUrl}/media/videos/day01/sample.mp4`, {
      headers: { ...headers, Range: 'bytes=0-9' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(rangeRes.headers.get('content-range'), 'bytes 0-9/62');
    assert.equal(await rangeRes.text(), '0123456789');
  });

  it('streams SSE events and executes all steering & upsert state transitions atomically', async () => {
    // Login via 6-digit PIN cookie
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.30',
      },
      body: JSON.stringify({ pin: TEST_PIN }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];

    // Connect SSE stream
    const ac = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: cookie },
      signal: ac.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    async function waitForSseMatch(regex) {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        if (regex.test(sseBuffer)) return;
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
      }
      assert.match(sseBuffer, regex);
    }

    await waitForSseMatch(/event: snapshot/);

    // Upsert a Day 1 item
    const upsertRes = await fetch(`${baseUrl}/api/internal/upsert`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item: {
          id: 'day01-reel-context-rot',
          day: 1,
          platform: 'instagram',
          formatId: 'F-B',
          aspectRatio: '9:16',
          stage: 'awaiting_approval',
          approval: 'pending',
          title: 'Day 1 Reel',
          copy: {
            caption: 'Initial caption',
            utmUrl: 'https://vigill.dev/?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=day01-reel-context-rot',
          },
        },
      }),
    });
    assert.equal(upsertRes.status, 200);
    await waitForSseMatch(/event: activity[\s\S]*day01-reel-context-rot/);

    // Pause & Resume campaign
    const pauseRes = await fetch(`${baseUrl}/api/steer/campaign`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pause', reason: 'Hold for copy tweak' }),
    });
    assert.equal(pauseRes.status, 200);
    assert.equal((await pauseRes.json()).state.paused, true);

    const resumeRes = await fetch(`${baseUrl}/api/steer/campaign`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resume' }),
    });
    assert.equal(resumeRes.status, 200);
    assert.equal((await resumeRes.json()).state.paused, false);

    // Reject without reason fails 400
    const badReject = await fetch(`${baseUrl}/api/steer/item/day01-reel-context-rot`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject', reason: '   ' }),
    });
    assert.equal(badReject.status, 400);

    // Reject with reason
    const rejectRes = await fetch(`${baseUrl}/api/steer/item/day01-reel-context-rot`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject', reason: 'Tighten hook cadence' }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectedItem = (await rejectRes.json()).item;
    assert.equal(rejectedItem.approval, 'rejected');
    assert.equal(rejectedItem.rejectionReason, 'Tighten hook cadence');

    // Edit copy
    const editRes = await fetch(`${baseUrl}/api/steer/item/day01-reel-context-rot`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'edit_copy',
        copy: { caption: 'Updated Day 1 Reel caption — 39 ms median recall, 100% safe abstention.' },
      }),
    });
    assert.equal(editRes.status, 200);
    assert.match((await editRes.json()).item.copy.caption, /Updated Day 1 Reel caption/);

    // Rerun
    const rerunRes = await fetch(`${baseUrl}/api/steer/item/day01-reel-context-rot`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rerun' }),
    });
    assert.equal(rerunRes.status, 200);
    const rerunItem = (await rerunRes.json()).item;
    assert.equal(rerunItem.stage, 'storyboard');
    assert.equal(rerunItem.approval, 'pending');
    assert.equal(rerunItem.rejectionReason, null);

    // Approve -> transitions to ready
    const approveRes = await fetch(`${baseUrl}/api/steer/item/day01-reel-context-rot`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    });
    assert.equal(approveRes.status, 200);
    const approvedItem = (await approveRes.json()).item;
    assert.equal(approvedItem.approval, 'approved');
    assert.equal(approvedItem.stage, 'ready');

    // Skip
    const skipRes = await fetch(`${baseUrl}/api/steer/item/day01-reel-context-rot`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'skip' }),
    });
    assert.equal(skipRes.status, 200);
    assert.equal((await skipRes.json()).item.stage, 'skipped');

    ac.abort();

    // Verify atomic persistence on disk
    const persistedState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(persistedState.items[0].stage, 'skipped');
    const eventLines = fs.readFileSync(eventsPath, 'utf8').trim().split('\n');
    assert.ok(eventLines.length >= 7);
  });
});
