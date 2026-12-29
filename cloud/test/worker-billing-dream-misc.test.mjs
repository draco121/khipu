import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import workWorker from '../worker/work.js';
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
    const plansPayload = await r.json();
    assert.equal(plansPayload.billingConfigured, false);
    assert.deepEqual(
      plansPayload.plans.map((p) => [p.id, p.name, p.monthlyUsd, p.yearlyUsd, p.maxDevices, p.maxBundles, p.cloudSync]),
      [
        ['free', 'Starter', 0, 0, 1, 100, false],
        ['pro', 'Pro', 15, 12, 25, 0, true],
        ['plus', 'Plus', 25, 20, 0, 0, true],
      ]
    );

    // Teams backend is gated behind ENABLE_TEAMS=true
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/orgs', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 404);
    assert.equal((await r.json()).error, 'teams_disabled');

    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/billing/status', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    const billStatus = await r.json();
    assert.equal(billStatus.plan, 'free');
    assert.equal(billStatus.maxDevices, 1);
    assert.equal(billStatus.maxBundles, 100);
    assert.equal(billStatus.cloudSync, false);

    // Public mobile-to-desktop install link endpoint validation, persistence & rate limit
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/send-install-link', {
        method: 'POST',
        body: { email: 'not-an-email' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'invalid_email');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/send-install-link', {
        method: 'POST',
        body: {
          email: 'mobile-dev@example.com',
          osHint: 'unix',
          utmSource: 'instagram',
          utmMedium: 'reel',
          utmCampaign: 'launch-30d',
          utmContent: 'day02-reel-deadend-trap',
          deviceKind: 'mobile',
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const insBody = await r.json();
    assert.equal(insBody.ok, true);
    const insRow = await env.DB.prepare('SELECT email, utm_source, user_agent_kind FROM install_reminders WHERE id = ?1')
      .bind(insBody.id)
      .first();
    assert.equal(insRow.email, 'mobile-dev@example.com');
    assert.equal(insRow.utm_source, 'instagram');
    assert.equal(insRow.user_agent_kind, 'mobile');

    // Invalid checkout inputs (including gated team plan)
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
        body: { plan: 'team', interval: 'monthly' },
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

    // Configure Polar with Pro and Plus
    const polarEnv = createTestEnv({
      DB: env.DB,
      POLAR_ACCESS_TOKEN: 'polar_secret',
      POLAR_ENVIRONMENT: 'sandbox',
      POLAR_PRODUCT_PRO_MONTHLY: 'prod_pro_m',
      POLAR_PRODUCT_PLUS_YEARLY: 'prod_plus_y',
    });

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: u.auth,
        body: { plan: 'plus', interval: 'yearly' },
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

  it('covers resend inbound webhook aliases, signature checks, native D1 inbox storage, and contact form', async () => {
    const envUnconf = createTestEnv();
    const ctx = createTestCtx();
    let r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', body: '{}' }),
      envUnconf,
      ctx
    );
    assert.equal(r.status, 503);

    const env = createTestEnv({
      RESEND_WEBHOOK_SECRET: SVIX_SECRET,
      RESEND_API_KEY: 're_test',
    });

    // Invalid signature
    r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', body: '{}' }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Invalid JSON with valid sig
    const nowSec = Math.floor(Date.now() / 1000);
    let raw = '{bad';
    let hdrs = await svixSign(SVIX_SECRET, 'msg_bad', nowSec, raw);
    r = await workWorker.fetch(
      jsonReq('https://vigill.dev/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid inbound email stored directly in D1 mailbox_messages (zero external forwarding)
    raw = JSON.stringify({
      type: 'email.received',
      data: { email_id: 'em_in_1', from: 'ext@example.org', to: ['hello@vigill.dev'], subject: 'Hi' },
    });
    hdrs = await svixSign(SVIX_SECRET, 'msg_1', nowSec, raw);
    r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const inJson = await r.json();
    assert.equal(inJson.stored, true);
    assert.equal(inJson.reason, 'stored');

    // Empty email.delivered event without email_id ignored cleanly
    raw = JSON.stringify({ type: 'email.delivered', data: {} });
    hdrs = await svixSign(SVIX_SECRET, 'msg_2', nowSec, raw);
    r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/webhook/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).reason, 'ignored_event');

    // Contact form validation + success (delivers directly to Personal Inbox via WORK_SERVICE)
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
    assert.equal((await r.json()).deliveredToInbox, true);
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

    // A paid plan allows managed runs but never turns them on by itself
    const setPlan = env.DB.sqlite.prepare('UPDATE accounts SET plan = ?1 WHERE owner_id = ?2');
    setPlan.run('pro', u.uid);
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/dream/config', { headers: u.auth }), env, ctx);
    const paid = await r.json();
    assert.equal(paid.managedAllowed, true);
    assert.equal(paid.config.mode, 'acp');
    setPlan.run('free', u.uid);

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
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 25, max_bundles = 0 WHERE owner_id = ?1")
      .run(u.uid);

    // Pro gets 400 runs/mo and full access to all Workers AI models; legacy frontier IDs return 400
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', { headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const proCfg = await r.json();
    assert.equal(proCfg.monthlyQuota, 400);
    assert.equal(proCfg.frontierAllowed, undefined);
    assert.equal(proCfg.availableModels.length, 7);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'managed', model: 'anthropic/claude-opus-5-6' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'invalid_dream_model');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: 'anthropic/claude-opus-5-6', candidates: [{ id: '1' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'invalid_dream_model');

    // Pro can pick and use newer Workers AI models (Gemma 4, GLM-4.7 Flash, GPT-OSS 120B)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'managed', model: '@cf/google/gemma-4-26b-a4b-it' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).config.model, '@cf/google/gemma-4-26b-a4b-it');

    // Legacy zero-LLM local mode rejected cleanly on PUT /dream/config
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'local' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'invalid_dream_mode');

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

    // Multi-shard parallel Dream run counts as 1 monthly run credit (max 6 shards)
    const beforeUsage = (
      await (await worker.fetch(jsonReq('https://vigill.dev/api/v1/dream/runs', { headers: u.auth }), env, ctx)).json()
    ).monthlyRunsUsed;
    const sharedRunId = 'drun_parallel_01';
    for (let s = 0; s < 3; s++) {
      aiResponses.push({
        response: {
          summary: `shard-${s}`,
          create_nodes: [{ kind: 'latent', title: `Hypothesis ${s}`, body: 'Grounded', evidence: ['1'] }],
          evolve_nodes: [],
          typed_links: [{ from_id: '1', to_id: '2', scope: 'general', reason: 'shared pattern' }],
          rejected_claims: [],
          distill: [],
          syntheses: [],
          contradictions: [],
          links: [],
          archive_stale: [],
        },
        usage: { total_tokens: 40 },
      });
      r = await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
          method: 'POST',
          headers: u.auth,
          body: {
            runId: sharedRunId,
            shardIndex: s,
            hintBrief: [{ hint: 'backoff', scope: 'general', noteId: '1' }],
            candidates: [{ id: '1', title: 'A' }],
          },
        }),
        env,
        ctx
      );
      assert.equal(r.status, 200);
      const shardResp = await r.json();
      assert.equal(shardResp.runId, sharedRunId);
      assert.equal(shardResp.plan.create_nodes.length, 1);
      assert.equal(shardResp.plan.typed_links[0].scope, 'general');
      assert.equal(shardResp.monthlyRunsUsed, beforeUsage + 1, 'all parallel shards share 1 monthly credit');
    }

    // Seed 3 more rows for sharedRunId to hit MAX_SHARDS_PER_DREAM_RUN (6) -> 400
    for (let s = 3; s < 6; s++) {
      env.DB.sqlite
        .prepare(
          `INSERT INTO dream_runs (id, owner_id, run_id, mode, model, month_key, created_at)
           VALUES (?1, ?2, ?3, 'managed', 'm', ?4, ?5)`
        )
        .run(`dr_pad_${s}`, u.uid, sharedRunId, new Date().toISOString().slice(0, 7), new Date().toISOString());
    }
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { runId: sharedRunId, shardIndex: 6, candidates: [{ id: '1' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'shard_limit_exceeded');

    // Upgrade to Plus: 2,000 Workers AI runs/mo directly via env.AI.run (no gateway opts)
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'plus', max_devices = 0, max_bundles = 0 WHERE owner_id = ?1")
      .run(u.uid);
    // Simulate a legacy DB row storing a retired frontier model ID -> falls back to default Workers AI model
    env.DB.sqlite
      .prepare("UPDATE dream_configs SET mode = 'managed', model = 'anthropic/claude-opus-5-6' WHERE owner_id = ?1")
      .run(u.uid);
    const aiCalls = [];
    const plusEnv = createTestEnv({
      DB: env.DB,
      AI: {
        async run(model, input, opts) {
          aiCalls.push({ model, opts });
          return { response: { summary: 'workers-ai-ok', syntheses: [], contradictions: [], archive_stale: [] } };
        },
      },
    });
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/dream/config', { headers: u.auth }), plusEnv, ctx);
    assert.equal(r.status, 200);
    const plusCfg = await r.json();
    assert.equal(plusCfg.monthlyQuota, 2000);
    assert.equal(plusCfg.frontierAllowed, undefined);
    assert.equal(plusCfg.config.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: '@cf/zai-org/glm-4.7-flash', candidates: [{ id: '1', title: 'Fast' }] },
      }),
      plusEnv,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).plan.summary, 'workers-ai-ok');
    assert.equal(aiCalls.length, 1);
    assert.equal(aiCalls[0].model, '@cf/zai-org/glm-4.7-flash');
    assert.equal(aiCalls[0].opts, undefined);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: '@cf/openai/gpt-oss-120b', candidates: [{ id: '1', title: 'Deep' }] },
      }),
      plusEnv,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal(aiCalls[1].model, '@cf/openai/gpt-oss-120b');

    // Upstream AI failure -> 503 dream_ai_unavailable
    const envAiErr = createTestEnv({
      DB: env.DB,
      AI: {
        async run() {
          throw new Error('upstream down');
        },
      },
    });
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: '@cf/google/gemma-4-26b-a4b-it', candidates: [{ id: '1' }] },
      }),
      envAiErr,
      ctx
    );
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error, 'dream_ai_unavailable');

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
