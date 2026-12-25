import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, createMockCache, svixSign, jsonReq } from './helpers/sqlite-d1.mjs';

const SVIX_SECRET = 'whsec_' + btoa('12345678901234567890123456789012');

async function register(env, ctx, email = 'bill@example.com') {
  const res = await worker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email, password: 'password123', acceptedTerms: true },
    }),
    env,
    ctx
  );
  const data = await res.json();
  env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(data.uid);
  return { ...data, auth: { Authorization: `Bearer ${data.idToken}` } };
}

describe('worker billing, resend webhook, contact, dream & releases', () => {
  let origFetch;
  let origCaches;
  let mockCache;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    origCaches = globalThis.caches;
    mockCache = createMockCache();
    globalThis.caches = { default: mockCache };
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('api.resend.com/emails/receiving/')) {
        return new Response(
          JSON.stringify({
            from: 'Sender <sender@ext.org>',
            to: ['hello@vigill.dev'],
            subject: 'Question',
            text: 'Plain body',
            html: '<p>HTML body</p>',
          }),
          { status: 200 }
        );
      }
      if (s.includes('api.resend.com/emails')) {
        return new Response(JSON.stringify({ id: 'em_sent' }), { status: 200 });
      }
      if (s.includes('/v1/checkouts/')) {
        return new Response(JSON.stringify({ id: 'chk_1', url: 'https://polar.sh/checkout/chk_1' }), { status: 200 });
      }
      if (s.includes('/v1/customer-sessions/')) {
        return new Response(JSON.stringify({ customer_portal_url: 'https://polar.sh/portal/1' }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    globalThis.caches = origCaches;
  });

  it('covers billing plans, status, checkout (polar + early access) & portal', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();
    const u = await register(env, ctx);

    let r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/billing/plans'), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).billingConfigured, false);

    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/billing/status', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).plan, 'free');

    // Invalid checkout inputs
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: u.auth,
        body: { plan: 'ultra' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: u.auth,
        body: { plan: 'pro', interval: 'daily' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Early access mode
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: u.auth,
        body: { plan: 'pro', interval: 'monthly' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    assert.equal((await r.json()).mode, 'early_access');

    // Portal unavailable for free user
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/portal', { method: 'POST', headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Configure Polar
    const polarEnv = createTestEnv({
      DB: env.DB,
      POLAR_ACCESS_TOKEN: 'polar_secret',
      POLAR_ENVIRONMENT: 'sandbox',
      POLAR_PRODUCT_PRO_MONTHLY: 'prod_pro_m',
      POLAR_PRODUCT_TEAM_YEARLY: 'prod_team_y',
    });

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: u.auth,
        body: { plan: 'team', interval: 'yearly', seats: 5 },
      }),
      polarEnv,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).mode, 'polar');

    // Portal after upgrading
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', polar_customer_id = 'cus_1' WHERE owner_id = ?1")
      .run(u.uid);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/portal', { method: 'POST', headers: u.auth }),
      polarEnv,
      ctx
    );
    assert.equal(r.status, 200);
    assert.match((await r.json()).url, /polar\.sh\/portal/);

    // Polar API errors return 502
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ detail: [{ loc: ['body', 'products'], msg: 'invalid' }] }), { status: 422 });
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: u.auth,
        body: { plan: 'pro', interval: 'monthly' },
      }),
      polarEnv,
      ctx
    );
    assert.equal(r.status, 502);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/portal', { method: 'POST', headers: u.auth }),
      polarEnv,
      ctx
    );
    assert.equal(r.status, 502);
  });

  it('covers resend inbound webhook aliases, signature checks, and contact form', async () => {
    const envUnconf = createTestEnv();
    const ctx = createTestCtx();
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', body: '{}' }),
      envUnconf,
      ctx
    );
    assert.equal(r.status, 503);

    const env = createTestEnv({
      RESEND_WEBHOOK_SECRET: SVIX_SECRET,
      RESEND_API_KEY: 're_test',
      INBOUND_FORWARD_TO: 'owner@gmail.com',
      CONTACT_FORWARD_TO: 'hello@vigill.dev',
    });

    // Invalid signature
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', body: '{}' }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Invalid JSON with valid sig
    const nowSec = Math.floor(Date.now() / 1000);
    let raw = '{bad';
    let hdrs = await svixSign(SVIX_SECRET, 'msg_bad', nowSec, raw);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid inbound email forwarded
    raw = JSON.stringify({
      type: 'email.received',
      data: { email_id: 'em_in_1', from: 'ext@example.org', to: ['hello@vigill.dev'], subject: 'Hi' },
    });
    hdrs = await svixSign(SVIX_SECRET, 'msg_1', nowSec, raw);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).reason, 'forwarded');

    // Non-email.received event ignored
    raw = JSON.stringify({ type: 'email.delivered', data: {} });
    hdrs = await svixSign(SVIX_SECRET, 'msg_2', nowSec, raw);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/webhook/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).reason, 'ignored_event');

    // Contact form validation + success
    for (const bad of [
      { name: '', email: 'a@b.co', teamSize: '1-5', topic: 'support', message: 'hello world!' },
      { name: 'A', email: 'bad', teamSize: '1-5', topic: 'support', message: 'hello world!' },
      { name: 'A', email: 'a@b.co', teamSize: 'huge', topic: 'support', message: 'hello world!' },
      { name: 'A', email: 'a@b.co', teamSize: '1-5', topic: 'other', message: 'hello world!' },
      { name: 'A', email: 'a@b.co', teamSize: '1-5', topic: 'support', message: 'short' },
    ]) {
      r = await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/contact', { method: 'POST', body: bad }),
        env,
        ctx
      );
      assert.equal(r.status, 400);
    }

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/contact', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '9.9.9.9' },
        body: {
          name: 'Alice',
          email: 'alice@company.com',
          teamSize: '6-20',
          topic: 'enterprise',
          message: 'We want team vaults for 15 engineers.',
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    assert.equal((await r.json()).forwarded, true);
  });

  it('covers dream config, synthesize (free/pro, fenced JSON, errors) & runs', async () => {
    const aiResponses = [];
    const env = createTestEnv({
      AI: {
        async run() {
          return aiResponses.shift();
        },
      },
    });
    const ctx = createTestCtx();
    const u = await register(env, ctx, 'dreamer@example.com');

    // GET default free config
    let r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/dream/config', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).managedAllowed, false);

    // Reject API key in cloud config
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { apiKey: 'sk-secret' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Invalid mode
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'magic' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Free user cannot pick managed
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'managed' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Free user cannot synthesize
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { candidates: [{ id: '1', title: 'a' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Upgrade to pro
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 10, max_bundles = 5000 WHERE owner_id = ?1")
      .run(u.uid);

    // Invalid managed model
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'managed', model: 'bad-model' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid PUT config with periodic schedule & inboxThreshold
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: {
          mode: 'managed',
          model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          acpAgent: 'claude',
          byokProvider: 'anthropic',
          schedule: 'weekly',
          inboxThreshold: 8,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const savedCfg = (await r.json()).config;
    assert.equal(savedCfg.mode, 'managed');
    assert.equal(savedCfg.schedule, 'weekly');
    assert.equal(savedCfg.inboxThreshold, 8);

    // 15-min atomic Dream lease: dev_1 claims, dev_2 denied, dev_1 renews
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/claim', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: 'dev_1', ttlSeconds: 900 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).granted, true);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/claim', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: 'dev_2', ttlSeconds: 900 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const denied = await r.json();
    assert.equal(denied.granted, false);
    assert.equal(denied.heldByDeviceId, 'dev_1');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/claim', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: 'dev_1', ttlSeconds: 900 },
      }),
      env,
      ctx
    );
    assert.equal((await r.json()).granted, true);

    // Synthesize validation errors
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: 'bad-model', candidates: [{ id: '1' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { candidates: [] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Synthesize with fenced JSON string
    aiResponses.push({
      response: 'Here you go:\n```json\n{"summary":"ok","syntheses":[{"source_ids":["1","2"],"title":"T"}],"contradictions":[{"winner_id":"1","loser_ids":["2"]}],"archive_stale":[]}\n```',
      usage: { total_tokens: 120 },
    });
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { candidates: [{ id: '1' }, { id: '2' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const s1 = await r.json();
    assert.equal(s1.plan.syntheses.length, 1);
    assert.equal(s1.tokensUsed, 120);

    // Synthesize with structured object response
    aiResponses.push({
      response: { summary: 'obj', syntheses: [], contradictions: [], archive_stale: [{ id: '3' }] },
      usage: { totalTokens: 50 },
    });
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { dryRun: true, candidates: [{ id: '3' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).plan.archive_stale.length, 1);

    // Synthesize with OpenAI choices shape & unparseable string fallback
    aiResponses.push({ choices: [{ message: { content: 'plain non-json text' } }] });
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { candidates: [{ id: '4' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).rawText, 'plain non-json text');

    // No AI binding -> 503
    const envNoAi = createTestEnv({ DB: env.DB });
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { candidates: [{ id: '1' }] },
      }),
      envNoAi,
      ctx
    );
    assert.equal(r.status, 503);

    // POST /dream/runs dedupes managed and records local
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/runs', {
        method: 'POST',
        headers: u.auth,
        body: { mode: 'managed' },
      }),
      env,
      ctx
    );
    assert.equal((await r.json()).deduplicated, true);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/runs', {
        method: 'POST',
        headers: u.auth,
        body: { mode: 'acp', model: 'agy', candidatesSeen: 8, synthesizedCreated: 1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);

    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/dream/runs', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    assert.ok((await r.json()).runs.length >= 4);
  });

  it('covers release downloads (latest, redirect, GET/HEAD, ETag 304, cache hit) and ASSETS security headers', async () => {
    const r2Objects = new Map([
      ['latest.txt', { body: 'v0.1.2\n', size: 7, httpEtag: '"etag-latest"' }],
      ['v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz', { body: 'TARBYTES', size: 8, httpEtag: '"etag-tar"' }],
      ['v0.1.2/SHA256SUMS', { body: 'abcd  vigill.tar.gz\n', size: 20, httpEtag: '"etag-sum"' }],
    ]);
    const RELEASES = {
      async get(key) {
        const obj = r2Objects.get(key);
        if (!obj) return null;
        return {
          size: obj.size,
          httpEtag: obj.httpEtag,
          body: obj.body,
          async text() {
            return obj.body;
          },
        };
      },
      async head(key) {
        const obj = r2Objects.get(key);
        if (!obj) return null;
        return { size: obj.size, httpEtag: obj.httpEtag };
      },
    };
    const ASSETS = {
      async fetch() {
        return new Response('<html>ok</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      },
    };
    const ctx = createTestCtx();

    // Unavailable R2 -> 503
    let r = await worker.fetch(jsonReq('https://vigill.dev/releases/latest'), createTestEnv(), ctx);
    assert.equal(r.status, 503);

    const env = createTestEnv({ RELEASES, ASSETS });

    // Method not allowed
    r = await worker.fetch(jsonReq('https://vigill.dev/releases/latest', { method: 'POST' }), env, ctx);
    assert.equal(r.status, 405);

    // Latest JSON
    r = await worker.fetch(jsonReq('https://vigill.dev/releases/latest'), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).tag, 'v0.1.2');

    // Latest redirect (valid & invalid filename)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/latest/download/bad-file.exe'),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/latest/download/vigill-x86_64-unknown-linux-gnu.tar.gz'),
      env,
      ctx
    );
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('Location'), '/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz');

    // Tagged download: invalid tag, missing object, HEAD, GET, 304, cache hit
    assert.equal(
      (await worker.fetch(jsonReq('https://vigill.dev/releases/download/bad/SHA256SUMS'), env, ctx)).status,
      404
    );
    assert.equal(
      (await worker.fetch(jsonReq('https://vigill.dev/releases/download/v9.9.9/SHA256SUMS'), env, ctx)).status,
      404
    );

    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz', {
        method: 'HEAD',
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Content-Type'), 'application/gzip');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz', {
        headers: { 'If-None-Match': '"etag-tar"' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 304);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz'),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    await ctx.flush();

    // Cache hit path + 304 from cache + HEAD from cache
    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz'),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz', {
        headers: { 'If-None-Match': '"etag-tar"' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 304);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/releases/download/v0.1.2/vigill-x86_64-unknown-linux-gnu.tar.gz', {
        method: 'HEAD',
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Static asset fallback has security headers
    r = await worker.fetch(jsonReq('https://vigill.dev/'), env, ctx);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
    assert.ok(r.headers.get('Content-Security-Policy'));
  });
});
