import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import mainWorker from '../worker/index.js';
import workWorker from '../worker/work.js';
import { createTestEnv, createTestCtx, jsonReq } from './helpers/sqlite-d1.mjs';

const WORK = 'https://work.vigill.dev';
const PORTAL = `${WORK}/api/v1/admin/portal?days=7`;

async function register(env, ctx, email) {
  const res = await mainWorker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email, password: 'password123', acceptedTerms: true },
    }),
    env,
    ctx
  );
  return { status: res.status, ...(await res.json()) };
}

async function workPost(env, ctx, path, body) {
  const res = await workWorker.fetch(jsonReq(`${WORK}${path}`, { method: 'POST', body }), env, ctx);
  return { status: res.status, ...(await res.json()) };
}

const login = (env, ctx, email) =>
  workPost(env, ctx, '/api/v1/work/auth/login', { email, password: 'password123' });

const portal = async (env, ctx, idToken) =>
  (await workWorker.fetch(new Request(PORTAL, { headers: { Authorization: `Bearer ${idToken}` } }), env, ctx)).status;

describe('operator access requires a verified admin account', () => {
  let origFetch;
  let env;
  let ctx;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'stub' }), { status: 200 });
    env = createTestEnv({ ADMIN_EMAILS: 'owner@vigill.example' });
    ctx = createTestCtx();
  });
  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  const setVerified = (uid, v) =>
    env.DB.sqlite.prepare('UPDATE users SET email_verified = ?1 WHERE uid = ?2').run(v, uid);

  it('rejects password sign-in for an unverified admin address', async () => {
    const reg = await register(env, ctx, 'owner@vigill.example');
    assert.equal(reg.status, 201);
    const res = await login(env, ctx, 'owner@vigill.example');
    assert.equal(res.status, 403);
    assert.equal(res.idToken, undefined);
  });

  it('allows a verified admin, then cuts off open sessions if verification is withdrawn', async () => {
    const reg = await register(env, ctx, 'owner@vigill.example');
    setVerified(reg.uid, 1);
    const ok = await login(env, ctx, 'owner@vigill.example');
    assert.equal(ok.status, 200);
    assert.equal(await portal(env, ctx, ok.idToken), 200);

    setVerified(reg.uid, 0);
    assert.equal(await portal(env, ctx, ok.idToken), 403);
    const refreshed = await workPost(env, ctx, '/api/v1/work/auth/refresh', { refreshToken: ok.refreshToken });
    assert.equal(refreshed.status, 403);
  });

  it('refuses customer refresh tokens but still rotates operator ones', async () => {
    const reg = await register(env, ctx, 'owner@vigill.example');
    setVerified(reg.uid, 1);
    const swapped = await workPost(env, ctx, '/api/v1/work/auth/refresh', { refreshToken: reg.refreshToken });
    assert.equal(swapped.status, 401);
    assert.equal(swapped.idToken, undefined);

    const ok = await login(env, ctx, 'owner@vigill.example');
    const rotated = await workPost(env, ctx, '/api/v1/work/auth/refresh', { refreshToken: ok.refreshToken });
    assert.equal(rotated.status, 200);
    assert.equal(await portal(env, ctx, rotated.idToken), 200);
  });
});

describe('analytics never stores page text', () => {
  it('drops click labels everywhere and error text outside public pages', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();
    const secret = 'Prod DB password rotation';
    for (const [eventName, path, meta] of [
      ['rage_click', '/app/memories', { tag: 'pre', label: secret }],
      ['dead_click', '/pricing', { tag: 'span', label: secret }],
      ['ux_error', '/memories', { kind: 'error', message: secret }],
      ['ux_error', '/docs/cli', { kind: 'error', message: 'Network timeout' }],
    ]) {
      const res = await workWorker.fetch(
        jsonReq('https://vigill.dev/api/v1/analytics/event', {
          method: 'POST',
          body: { eventName, path, sessionId: 's', meta },
        }),
        env,
        ctx
      );
      assert.equal(res.status, 202);
    }
    await ctx.flush();
    const rows = env.DB.sqlite.prepare('SELECT meta_json FROM analytics_events').all();
    assert.equal(rows.length, 4);
    const stored = rows.map((r) => r.meta_json).join('\n');
    assert.ok(!stored.includes(secret), stored);
    assert.ok(stored.includes('Network timeout'));
    assert.ok(stored.includes('"tag":"pre"'));
  });
});
