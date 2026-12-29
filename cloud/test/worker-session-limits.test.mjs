import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import worker from '../worker/index.js';
import workWorker from '../worker/work.js';
import { createTestCtx, createTestEnv, jsonReq } from './helpers/sqlite-d1.mjs';

const BASE = 'https://vigill.dev';

describe('ending access takes effect immediately and limits hold under parallel requests', () => {
  let env;
  let ctx;
  let realFetch;
  let codes;

  beforeEach(() => {
    realFetch = globalThis.fetch;
    codes = [];
    globalThis.fetch = async (_url, init) => {
      const text = String(JSON.parse(init?.body || '{}').text || '');
      const m = text.match(/Code: (\d{6})/);
      if (m) codes.push(m[1]);
      return Response.json({ id: 'ok' });
    };
    env = createTestEnv({ RESEND_API_KEY: 're_test' });
    ctx = createTestCtx();
  });

  afterEach(async () => {
    await ctx.flush();
    globalThis.fetch = realFetch;
  });

  const call = (path, options = {}) => worker.fetch(jsonReq(`${BASE}${path}`, options), env, ctx);
  const bearer = (token) => ({ Authorization: `Bearer ${token}` });
  const me = async (token) => (await call('/api/v1/auth/me', { headers: bearer(token) })).status;

  async function register(email = 'dev@example.com') {
    const res = await call('/api/v1/auth/register', {
      method: 'POST',
      body: { email, password: 'password123', acceptedTerms: true },
    });
    const user = await res.json();
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(user.uid);
    return user;
  }

  async function addDevice(token) {
    const res = await call('/api/v1/devices/register', {
      method: 'POST',
      headers: bearer(token),
      body: { deviceName: 'Laptop', platform: 'linux', keyFingerprint: 'a'.repeat(16), machineIdHash: 'b'.repeat(64) },
    });
    assert.equal(res.status, 200);
    return res.json();
  }

  it('cuts off a removed device at once and leaves other sessions alone', async () => {
    const web = await register();
    const device = await addDevice(web.idToken);
    assert.equal(await me(device.idToken), 200);

    const res = await call(`/api/v1/devices/${device.deviceId}`, { method: 'DELETE', headers: bearer(web.idToken) });
    assert.equal(res.status, 200);
    assert.equal(await me(device.idToken), 401);
    assert.equal(await me(web.idToken), 200);
  });

  it('cuts off the one-time sign-in session once the device has its own', async () => {
    const web = await register();
    const verifier = 'v'.repeat(43);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const handoff = await (
      await call('/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: bearer(web.idToken),
        body: { codeChallenge: Buffer.from(digest).toString('base64url') },
      })
    ).json();
    const first = await (
      await call('/api/v1/auth/cli-exchange', { method: 'POST', body: { code: handoff.code, codeVerifier: verifier } })
    ).json();
    const device = await addDevice(first.idToken);
    assert.equal(await me(device.idToken), 200);
    assert.equal(await me(first.idToken), 401);
    const refresh = await call('/api/v1/auth/refresh', { method: 'POST', body: { refreshToken: first.refreshToken } });
    assert.equal(refresh.status, 401);
  });

  it('cuts off every session after a password change, and one session after sign-out', async () => {
    const web = await register();
    const device = await addDevice(web.idToken);
    const changed = await (
      await call('/api/v1/auth/password', {
        method: 'POST',
        headers: bearer(web.idToken),
        body: { currentPassword: 'password123', newPassword: 'password456' },
      })
    ).json();
    assert.equal(await me(web.idToken), 401);
    assert.equal(await me(device.idToken), 401);
    assert.equal(await me(changed.idToken), 200);

    const next = await (
      await call('/api/v1/auth/refresh', { method: 'POST', body: { refreshToken: changed.refreshToken } })
    ).json();
    assert.equal(await me(next.idToken), 200);
    await call('/api/v1/auth/logout', { method: 'POST', body: { refreshToken: next.refreshToken } });
    assert.equal(await me(next.idToken), 401);
    assert.equal(await me(changed.idToken), 401);
  });

  it('checks at most five guesses per emailed code, even when they arrive together', async () => {
    const web = await register();
    await call('/api/v1/auth/otp/send', { method: 'POST', headers: bearer(web.idToken), body: { purpose: 'step_up' } });
    await ctx.flush();
    const code = codes.at(-1);
    const wrong = Array.from({ length: 12 }, (_, i) => String((Number(code) + i + 1) % 1_000_000).padStart(6, '0'));
    const guess = (value) =>
      call('/api/v1/auth/otp/verify', { method: 'POST', headers: bearer(web.idToken), body: { purpose: 'step_up', code: value } });
    await Promise.all(wrong.map(guess));
    const { attempts } = env.DB.sqlite.prepare('SELECT attempts FROM email_otps WHERE purpose = \'step_up\'').get();
    assert.equal(attempts, 5);
    const { failures, locked_until_ms: until } = env.DB.sqlite.prepare("SELECT * FROM auth_lockouts WHERE key LIKE 'otp:%'").get();
    assert.ok(failures >= 5 && until > Date.now());
    assert.equal((await guess(code)).status, 429);
  });

  it('holds rate limits when requests arrive together, on both services', async () => {
    const lookups = await Promise.all(
      Array.from({ length: 20 }, () =>
        call('/api/v1/auth/register', { method: 'POST', body: { email: 'x', password: 'y', acceptedTerms: true } })
      )
    );
    assert.equal(lookups.filter((r) => r.status !== 429).length, 10);

    const logins = await Promise.all(
      Array.from({ length: 80 }, () =>
        workWorker.fetch(
          jsonReq('https://work.vigill.dev/api/v1/work/auth/login', { method: 'POST', body: { email: 'x@y.zz', password: 'nope-nope' } }),
          env,
          ctx
        )
      )
    );
    const checked = logins.filter((r) => r.status === 401).length;
    assert.ok(checked <= 15, `${checked} logins were checked`);
  });

  it('does not let the public register company addresses', async () => {
    const res = await call('/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'Support@Vigill.dev', password: 'password123', acceptedTerms: true },
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'reserved_email');
  });
});
