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
    const plansPayload = await r.json();
    assert.equal(plansPayload.billingConfigured, false);
    assert.deepEqual(
      plansPayload.plans.map((p) => [p.id, p.name, p.monthlyUsd, p.yearlyUsd, p.maxDevices, p.maxBundles]),
      [
        ['free', 'Starter', 0, 0, 2, 0],
        ['pro', 'Pro', 15, 12, 25, 0],
        ['plus', 'Plus', 39, 32, 0, 0],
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
    assert.equal(billStatus.maxDevices, 2);
    assert.equal(billStatus.maxBundles, 0);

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
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 25, max_bundles = 0 WHERE owner_id = ?1")
      .run(u.uid);

    // Pro cannot pick frontier Plus model
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', { headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).frontierAllowed, false);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'managed', model: 'anthropic/claude-opus-5-6' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);
    assert.equal((await r.json()).requiredPlan, 'plus');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: 'anthropic/claude-opus-5-6', candidates: [{ id: '1' }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);
    assert.equal((await r.json()).requiredPlan, 'plus');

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

    // Upgrade to Plus: unlocks frontier model + passes CF_AI_GATEWAY_ID options
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'plus', max_devices = 0, max_bundles = 0 WHERE owner_id = ?1")
      .run(u.uid);
    const aiCalls = [];
    const gwEnv = createTestEnv({
      DB: env.DB,
      CF_AI_GATEWAY_ID: 'vigill-prod-gw',
      AI: {
        async run(model, input, opts) {
          aiCalls.push({ model, opts });
          return { response: { summary: 'frontier-ok', syntheses: [], contradictions: [], archive_stale: [] } };
        },
      },
    });
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/dream/config', { headers: u.auth }), gwEnv, ctx);
    assert.equal(r.status, 200);
    const plusCfg = await r.json();
    assert.equal(plusCfg.frontierAllowed, true);
    assert.equal(plusCfg.monthlyQuota, 1000);
    assert.equal(plusCfg.frontierQuota, 100);
    const stdBeforePlus = plusCfg.monthlyRunsUsed;
    const frontierBeforePlus = plusCfg.frontierCreditsUsed;

    // Pro quota verification (switch check via DB snapshot is already covered; verify mixed_run_tier on sharedRunId)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { runId: 'drun_mixed_01', shardIndex: 0, model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', candidates: [{ id: '1', title: 'Std' }] },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 200);
    const stdRun = await r.json();
    assert.equal(stdRun.monthlyRunsUsed, stdBeforePlus + 1);
    assert.equal(stdRun.frontierCreditsUsed, frontierBeforePlus);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { runId: 'drun_mixed_01', shardIndex: 1, model: 'anthropic/claude-opus-5-6', candidates: [{ id: '1', title: 'Frontier' }] },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'mixed_run_tier');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/config', {
        method: 'PUT',
        headers: u.auth,
        body: { mode: 'managed', model: 'anthropic/claude-opus-5-6' },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 200);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: 'anthropic/claude-opus-5-6', candidates: [{ id: '1', title: 'Frontier' }] },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 200);
    const opusResp = await r.json();
    assert.equal(opusResp.plan.summary, 'frontier-ok');
    assert.equal(opusResp.monthlyRunsUsed, stdBeforePlus + 1, 'frontier run must not consume standard quota');
    assert.equal(opusResp.frontierCreditsUsed, frontierBeforePlus + 1);
    assert.equal(opusResp.creditCost, 1);
    assert.equal(aiCalls.length, 2);
    assert.equal(aiCalls[1].model, 'anthropic/claude-opus-5-6');
    assert.deepEqual(aiCalls[1].opts, { gateway: { id: 'vigill-prod-gw', skipCache: true } });

    // GPT-6.3 Astra deducts 2 frontier credits
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: 'openai/gpt-6.3-astra', candidates: [{ id: '1', title: 'Astra' }] },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 200);
    const astraResp = await r.json();
    assert.equal(astraResp.frontierCreditsUsed, frontierBeforePlus + 3);
    assert.equal(astraResp.creditCost, 2);

    // Exhaust frontier credits -> 402 frontier_quota_exceeded while standard Workers AI still succeeds
    for (let i = 0; i < 96; i++) {
      env.DB.sqlite
        .prepare(
          `INSERT INTO dream_runs (id, owner_id, run_id, mode, model, month_key, created_at)
           VALUES (?1, ?2, '', 'managed', 'anthropic/claude-opus-5-6', ?3, ?4)`
        )
        .run(`dr_fpad_${i}`, u.uid, new Date().toISOString().slice(0, 7), new Date().toISOString());
    }
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: 'openai/gpt-6.3-astra', candidates: [{ id: '1', title: 'Over' }] },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 402);
    assert.equal((await r.json()).error, 'frontier_quota_exceeded');

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: u.auth,
        body: { model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', candidates: [{ id: '1', title: 'FallbackStd' }] },
      }),
      gwEnv,
      ctx
    );
    assert.equal(r.status, 200);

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
        body: { model: 'google-ai-studio/gemini-4-neon', candidates: [{ id: '1' }] },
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
