import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import workWorker from '../worker/work.js';
import { createTestEnv, createTestCtx, jsonReq } from './helpers/sqlite-d1.mjs';

const PQC_EK = 'a'.repeat(2368);
const X25519_KEY = 'b'.repeat(64);
const FP_1 = '0123456789abcdef';

async function registerUser(env, ctx, email = 'alice@example.com', password = 'password123', extra = {}) {
  const res = await worker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email, password, displayName: 'Alice', acceptedTerms: true, ...extra },
    }),
    env,
    ctx
  );
  const data = await res.json();
  if (data?.uid) {
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(data.uid);
  }
  return { res, data };
}

describe('worker auth, account, workspace & analytics', () => {
  let origFetch;
  let fetchCalls;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    fetchCalls = [];
    globalThis.fetch = async (url, init) => {
      fetchCalls.push({ url: String(url), init });
      if (String(url).includes('api.resend.com')) {
        return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
      }
      if (String(url).includes('/state')) {
        return new Response(JSON.stringify({ active_subscriptions: [{ id: 'sub_1' }] }), { status: 200 });
      }
      if (String(url).includes('/v1/subscriptions/')) {
        return new Response(JSON.stringify({ status: 'canceled' }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('handles missing JWT_SECRET, health check, unknown route, and www redirect', async () => {
    const envNoSecret = createTestEnv({ JWT_SECRET: '' });
    const ctx = createTestCtx();
    const r0 = await worker.fetch(jsonReq('https://vigill.dev/api/health'), envNoSecret, ctx);
    assert.equal(r0.status, 500);

    const env = createTestEnv();
    const rHealth = await worker.fetch(jsonReq('https://vigill.dev/api/health'), env, ctx);
    assert.equal(rHealth.status, 200);
    assert.equal((await rHealth.json()).ok, true);

    const r404 = await worker.fetch(jsonReq('https://vigill.dev/api/v1/nope'), env, ctx);
    assert.equal(r404.status, 404);

    const rRedir = await worker.fetch(jsonReq('https://www.vigill.dev/pricing?x=1'), env, ctx);
    assert.equal(rRedir.status, 301);
    assert.equal(rRedir.headers.get('Location'), 'https://vigill.dev/pricing?x=1');
  });

  it('validates registration, duplicate emails, login, refresh, logout, and rate limits', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test_key' });
    const ctx = createTestCtx();

    // Missing consent
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/register', {
        method: 'POST',
        body: { email: 'a@b.co', password: 'password123', acceptedTerms: false },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Invalid email
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/register', {
        method: 'POST',
        body: { email: 'bad', password: 'password123', acceptedTerms: true },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Short password
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/register', {
        method: 'POST',
        body: { email: 'a@b.co', password: 'short', acceptedTerms: true },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Success without ctx.waitUntil
    const reg = await registerUser(env, undefined, 'alice@example.com');
    assert.equal(reg.res.status, 201);
    assert.ok(reg.data.idToken);
    assert.ok(reg.data.refreshToken);

    // Duplicate email
    const dup = await registerUser(env, ctx, 'alice@example.com');
    assert.equal(dup.res.status, 409);

    // Login invalid body / missing Content-Type / bad JSON / payload too large
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', { method: 'POST', body: '{bad' }),
      env,
      ctx
    );
    assert.equal(r.status, 415);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad',
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: 'x'.repeat(9000),
      }),
      env,
      ctx
    );
    assert.equal(r.status, 413);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'bad', password: 'x' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Nonexistent user & wrong password
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'nobody@example.com', password: 'password123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 401);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'alice@example.com', password: 'wrongpassword' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 401);

    // Valid login
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'alice@example.com', password: 'password123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const loginData = await r.json();

    // Refresh missing
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', { method: 'POST', body: {} }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Refresh invalid
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken: 'krt_bad' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 401);

    // Refresh via form-urlencoded
    r = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `refresh_token=${encodeURIComponent(loginData.refreshToken)}`,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const refreshed = await r.json();
    assert.ok(refreshed.idToken);

    // Refresh via JSON
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken: refreshed.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const refreshed2 = await r.json();

    // Expired refresh token cleanup
    env.DB.sqlite.prepare('UPDATE refresh_tokens SET expires_at_ms = 1').run();
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken: refreshed2.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 401);

    // Logout with and without token
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/logout', {
        method: 'POST',
        body: { refreshToken: reg.data.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/logout', { method: 'POST', body: {} }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Rate limiting on auth register/login (with Retry-After & X-RateLimit-* headers)
    for (let i = 0; i < 20; i++) {
      await env.DB.prepare('INSERT INTO rate_limits (key, ts_ms) VALUES (?1, ?2)')
        .bind('auth:1.2.3.4', Date.now())
        .run();
      await env.DB.prepare('INSERT INTO rate_limits (key, ts_ms) VALUES (?1, ?2)')
        .bind('auth_reg:1.2.3.4', Date.now())
        .run();
    }
    const rlReq = (url, body) =>
      new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' },
        body: JSON.stringify(body),
      });
    const rlReg = await worker.fetch(rlReq('https://vigill.dev/api/v1/auth/register', {}), env, ctx);
    assert.equal(rlReg.status, 429);
    assert.ok(rlReg.headers.get('Retry-After'));
    assert.equal(rlReg.headers.get('X-RateLimit-Remaining'), '0');
    assert.equal(rlReg.headers.get('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains');
    assert.equal(rlReg.headers.get('Cross-Origin-Opener-Policy'), 'same-origin');
    assert.equal(rlReg.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
    assert.equal((await worker.fetch(rlReq('https://vigill.dev/api/v1/auth/login', {}), env, ctx)).status, 429);
    assert.equal((await worker.fetch(rlReq('https://vigill.dev/api/v1/auth/cli-login', {}), env, ctx)).status, 410);
    assert.equal((await worker.fetch(rlReq('https://vigill.dev/api/v1/auth/cli-register', {}), env, ctx)).status, 410);

    // Cross-origin CSRF block on state-changing API requests
    const csrfRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.attacker' },
        body: JSON.stringify({}),
      }),
      env,
      ctx
    );
    assert.equal(csrfRes.status, 403);
    assert.equal((await csrfRes.json()).error, 'forbidden_origin');
  });

  it('covers requireAuth failures, /me, profile update, password change, workspace, export & account deletion', async () => {
    const env = createTestEnv({
      RESEND_API_KEY: 're_test',
      ENABLE_TEAMS: 'true',
      POLAR_ACCESS_TOKEN: 'polar_tok',
      POLAR_ENVIRONMENT: 'sandbox',
    });
    const ctx = createTestCtx();

    // Missing / empty / malformed bearer tokens
    assert.equal((await worker.fetch(jsonReq('https://vigill.dev/api/v1/auth/me'), env, ctx)).status, 401);
    assert.equal(
      (
        await worker.fetch(
          jsonReq('https://vigill.dev/api/v1/auth/me', { headers: { Authorization: 'Bearer   ' } }),
          env,
          ctx
        )
      ).status,
      401
    );
    assert.equal(
      (
        await worker.fetch(
          jsonReq('https://vigill.dev/api/v1/auth/me', { headers: { Authorization: 'Bearer a.b' } }),
          env,
          ctx
        )
      ).status,
      401
    );

    const { data: user } = await registerUser(env, ctx, 'bob@example.com');
    const auth = { Authorization: `Bearer ${user.idToken}` };

    // /me
    let r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/auth/me', { headers: auth }), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).uid, user.uid);

    // PATCH /profile
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/profile', {
        method: 'PATCH',
        headers: auth,
        body: { displayName: '' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/profile', {
        method: 'PATCH',
        headers: auth,
        body: { displayName: 'Robert' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).displayName, 'Robert');

    // POST /password validations
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/password', {
        method: 'POST',
        headers: auth,
        body: { currentPassword: '', newPassword: 'newpassword123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/password', {
        method: 'POST',
        headers: auth,
        body: { currentPassword: 'password123', newPassword: 'short' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/password', {
        method: 'POST',
        headers: auth,
        body: { currentPassword: 'wrongpassword', newPassword: 'newpassword123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 401);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/password', {
        method: 'POST',
        headers: auth,
        body: { currentPassword: 'password123', newPassword: 'newpassword123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const pwData = await r.json();
    const auth2 = { Authorization: `Bearer ${pwData.idToken}` };

    // Add device, telemetry, dream run, org, and vault to enrich workspace & export
    const devRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: auth2,
        body: { name: 'Laptop', platform: 'linux-x86_64', keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    const dev = await devRes.json();
    await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${dev.id}/heartbeat`, {
        method: 'POST',
        headers: auth2,
        body: {
          telemetry: {
            cliVersion: '0.1.2',
            daemonRunning: true,
            harnesses: ['claude-code', 'cursor', 'invalid-tool'],
            activeCapsules: 42,
            coldCapsules: 5,
            deadEndsCount: 3,
            astGreen: 20,
            astDrifted: 1,
            astOrphaned: 0,
            secretsScrubbed: 4,
            autoInvariants: 7,
            recallsTotal: 15,
          },
        },
      }),
      env,
      ctx
    );

    // Register device with PQC keys via PKCE handoff + single-account endpoint
    const pkceChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
    const handoffRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: auth2,
        body: { codeChallenge: pkceChallenge },
      }),
      env,
      ctx
    );
    assert.equal(handoffRes.status, 200);
    const handoff = await handoffRes.json();
    assert.equal(handoff.ok, true);
    assert.ok(handoff.code.startsWith('vgc_'));
    assert.equal('idToken' in handoff, false);
    assert.equal('vaults' in handoff, false);
    await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: auth2,
        body: {
          deviceName: 'Laptop',
          platform: 'linux-x86_64',
          keyFingerprint: FP_1,
          machineIdHash: 'a'.repeat(64),
          ed25519PubkeyHex: 'b'.repeat(64),
          pqcPubkeyHex: PQC_EK,
          x25519PubkeyHex: X25519_KEY,
        },
      }),
      env,
      ctx
    );

    await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/runs', {
        method: 'POST',
        headers: auth2,
        body: { mode: 'local', model: 'det', candidatesSeen: 10, synthesizedCreated: 2 },
      }),
      env,
      ctx
    );

    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'team', max_devices = 50, max_bundles = 25000 WHERE owner_id = ?1")
      .run(user.uid);
    await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/orgs', {
        method: 'POST',
        headers: auth2,
        body: { name: 'Bob Org' },
      }),
      env,
      ctx
    );

    // GET /workspace
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/workspace', { headers: auth2 }), env, ctx);
    assert.equal(r.status, 200);
    const ws = await r.json();
    assert.equal(ws.telemetrySummary.hasTelemetry, true);
    assert.equal(ws.telemetrySummary.daemonOnlineCount, 1);
    assert.equal(ws.recentDreamRuns.length, 1);
    assert.equal(ws.devices[0].hasPqcKey, true);

    // GET /account
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/account', { headers: auth2 }), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).activeDevices, 1);

    // GET /account/export includes schemaVersion 3 and brainFiles
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/account/export', { headers: auth2 }), env, ctx);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('Content-Disposition'), /vigill-data-export-/);
    const exp = await r.json();
    assert.equal(exp.schemaVersion, 3);
    assert.equal(exp.user.uid, user.uid);
    assert.equal(exp.devices.length, 1);
    assert.ok(Array.isArray(exp.brainFiles));

    // Seed analytics_events (with uid) & sales_inquiries (with email) to verify erasure
    env.DB.sqlite
      .prepare("INSERT INTO analytics_events (id, event_name, uid, created_at) VALUES ('ae_del_1', 'page_view', ?, ?)")
      .run(user.uid, new Date().toISOString());
    env.DB.sqlite
      .prepare("INSERT INTO sales_inquiries (id, name, email, team_size, topic, message, status, created_at) VALUES ('inq_del_1', 'Bob', 'bob@example.com', '1-5', 'support', 'Help please', 'new', ?)")
      .run(new Date().toISOString());
    env.DB.sqlite
      .prepare("INSERT INTO install_reminders (id, email, created_at) VALUES ('ins_del_1', 'bob@example.com', ?), ('ins_keep_1', 'other@example.com', ?)")
      .run(new Date().toISOString(), new Date().toISOString());

    // DELETE /account validations
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: auth2,
        body: { confirm: 'no', password: 'newpassword123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: auth2,
        body: { confirm: 'DELETE', password: '' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: auth2,
        body: { confirm: 'DELETE', password: 'wrongpassword' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Set polar_subscription_id to exercise Polar revocation branch
    env.DB.sqlite
      .prepare("UPDATE accounts SET polar_subscription_id = 'sub_acc' WHERE owner_id = ?1")
      .run(user.uid);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: auth2,
        body: { confirm: 'DELETE', password: 'newpassword123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).deleted, true);
    assert.equal(
      env.DB.sqlite.prepare("SELECT COUNT(*) AS cnt FROM analytics_events WHERE uid = ?").get(user.uid).cnt,
      0
    );
    assert.equal(
      env.DB.sqlite.prepare("SELECT COUNT(*) AS cnt FROM sales_inquiries WHERE email = 'bob@example.com'").get().cnt,
      0
    );
    assert.deepEqual(
      env.DB.sqlite.prepare('SELECT email FROM install_reminders').all().map((row) => row.email),
      ['other@example.com']
    );

    // The session ended with the account
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: auth2,
        body: { confirm: 'DELETE', password: 'newpassword123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 401);
    await ctx.flush();
  });

  it('covers analytics events, cli-register validations, and scheduled cleanup', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();

    // Invalid event (routed to vigill-work)
    let r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/analytics/event', {
        method: 'POST',
        body: { eventName: 'bogus_event' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid event with and without ctx (on vigill-work)
    r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/analytics/event', {
        method: 'POST',
        body: { eventName: 'page_view', sessionId: 's1', path: '/', meta: { ok: true } },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 202);
    r = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/analytics/event', {
        method: 'POST',
        body: { eventName: 'cta_clicked', meta: { big: 'x'.repeat(2000) } },
      }),
      env,
      undefined
    );
    assert.equal(r.status, 202);

    // Retired direct CLI auth endpoints return 410
    for (const p of ['cli-login', 'cli-register']) {
      r = await worker.fetch(jsonReq(`https://vigill.dev/api/v1/auth/${p}`, { method: 'POST', body: {} }), env, ctx);
      assert.equal(r.status, 410);
      assert.equal((await r.json()).error, 'direct_cli_auth_removed');
    }

    // Legacy device code endpoints return 410
    for (const p of ['start', 'info', 'approve', 'poll']) {
      r = await worker.fetch(jsonReq(`https://vigill.dev/api/v1/cli-auth/${p}`, { method: 'POST' }), env, ctx);
      assert.equal(r.status, 410);
    }

    // Email OTP lifecycle: unverified blocked, wrong OTP locks after 5 tries, reset revokes sessions
    const otpEnv = createTestEnv({ RESEND_API_KEY: 're_test' });
    const otpCtx = createTestCtx();
    const sentCodes = [];
    const savedFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('api.resend.com/emails') && init?.body) {
        const parsed = JSON.parse(init.body);
        const m = String(parsed.text || '').match(/Code: (\d{6})/);
        if (m) sentCodes.push(m[1]);
      }
      return new Response(JSON.stringify({ id: 'em_otp' }), { status: 200 });
    };
    const uReg = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/register', {
          method: 'POST',
          body: { email: 'otp@example.com', password: 'password123', acceptedTerms: true },
        }),
        otpEnv,
        otpCtx
      )
    ).json();
    await otpCtx.flush();
    assert.equal(uReg.emailVerified, false);
    assert.equal(sentCodes.length, 1);
    const verifyCode = sentCodes[0];
    const uAuth = { Authorization: `Bearer ${uReg.idToken}` };

    // Wrong OTP 5 times locks out
    for (let i = 0; i < 4; i++) {
      const bad = await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/otp/verify', {
          method: 'POST',
          headers: uAuth,
          body: { purpose: 'verify_email', code: '000000' === verifyCode ? '999999' : '000000' },
        }),
        otpEnv,
        otpCtx
      );
      assert.equal(bad.status, 400);
    }
    const locked = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: uAuth,
        body: { purpose: 'verify_email', code: '000000' === verifyCode ? '999999' : '000000' },
      }),
      otpEnv,
      otpCtx
    );
    assert.equal(locked.status, 429);
    assert.ok(locked.headers.get('Retry-After'));

    // Clear lockout + reset attempts (simulating fresh code) and verify with real code, then ensure replay fails
    otpEnv.DB.sqlite.prepare('DELETE FROM auth_lockouts').run();
    otpEnv.DB.sqlite.prepare('UPDATE email_otps SET attempts = 0').run();
    const okVer = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: uAuth,
        body: { purpose: 'verify_email', code: verifyCode },
      }),
      otpEnv,
      otpCtx
    );
    assert.equal(okVer.status, 200);
    assert.equal((await okVer.json()).emailVerified, true);

    const replayVer = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: uAuth,
        body: { purpose: 'verify_email', code: verifyCode },
      }),
      otpEnv,
      otpCtx
    );
    assert.equal(replayVer.status, 400);

    // Password reset via OTP revokes all refresh tokens
    sentCodes.length = 0;
    const sendReset = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/otp/send', {
        method: 'POST',
        body: { purpose: 'reset_password', email: 'otp@example.com' },
      }),
      otpEnv,
      otpCtx
    );
    assert.equal(sendReset.status, 200);
    await otpCtx.flush();
    assert.equal(sentCodes.length, 1);

    const resetRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/password/reset', {
        method: 'POST',
        body: { email: 'otp@example.com', code: sentCodes[0], newPassword: 'NewPassword!99' },
      }),
      otpEnv,
      otpCtx
    );
    assert.equal(resetRes.status, 200);
    const oldRefresh = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken: uReg.refreshToken },
      }),
      otpEnv,
      otpCtx
    );
    assert.equal(oldRefresh.status, 401);
    globalThis.fetch = savedFetch;

    // Scheduled cleanup
    env.DB.sqlite
      .prepare('INSERT INTO refresh_tokens (token_hash, uid, device_id, expires_at_ms, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('old_tok', 'u_1', '', 1, '2020-01-01T00:00:00Z');
    await worker.scheduled({}, env);
    const remaining = env.DB.sqlite.prepare('SELECT COUNT(*) AS cnt FROM refresh_tokens WHERE token_hash = ?').get('old_tok');
    assert.equal(remaining.cnt, 0);

    await ctx.flush();
  });

  it('checks email existence and hasPassword via POST /api/v1/auth/email-check', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();

    // Missing Content-Type -> 415
    const r415 = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/email-check', {
        method: 'POST',
        body: JSON.stringify({ email: 'missing@example.com' }),
      }),
      env,
      ctx
    );
    assert.equal(r415.status, 415);

    // Invalid email -> 400
    const r400 = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/email-check', {
        method: 'POST',
        body: { email: 'not-an-email' },
      }),
      env,
      ctx
    );
    assert.equal(r400.status, 400);

    // Unknown email -> exists: false
    const rNew = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/email-check', {
        method: 'POST',
        body: { email: 'new@example.com' },
      }),
      env,
      ctx
    );
    assert.equal(rNew.status, 200);
    assert.deepEqual(await rNew.json(), { exists: false, hasPassword: false });

    // Existing password user -> exists: true, hasPassword: true
    await registerUser(env, ctx, 'pwuser@example.com');
    const rPw = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/email-check', {
        method: 'POST',
        body: { email: 'PWUSER@example.com' },
      }),
      env,
      ctx
    );
    assert.equal(rPw.status, 200);
    assert.deepEqual(await rPw.json(), { exists: true, hasPassword: true });

    // Existing passwordless OAuth user -> exists: true, hasPassword: false
    env.DB.sqlite
      .prepare("UPDATE users SET password_hash = '', password_salt = '' WHERE email = 'pwuser@example.com'")
      .run();
    const rOauth = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/email-check', {
        method: 'POST',
        body: { email: 'pwuser@example.com' },
      }),
      env,
      ctx
    );
    assert.equal(rOauth.status, 200);
    assert.deepEqual(await rOauth.json(), { exists: true, hasPassword: false });
  });

  it('scopes refresh rate limit per token so a stale daemon token cannot starve a browser session on the same IP', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();
    const reg = await registerUser(env, ctx, 'browser@example.com');
    const sharedIp = '203.0.113.42';

    // Exhaust the per-token bucket for a stale refresh token from the same IP
    for (let i = 0; i < 30; i++) {
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/refresh', {
          method: 'POST',
          headers: { 'CF-Connecting-IP': sharedIp },
          body: { refreshToken: 'krt_stale_daemon_token' },
        }),
        env,
        ctx
      );
    }
    const staleBlocked = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': sharedIp },
        body: { refreshToken: 'krt_stale_daemon_token' },
      }),
      env,
      ctx
    );
    assert.equal(staleBlocked.status, 429);

    // Valid browser session on the exact same IP still refreshes cleanly
    const browserOk = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': sharedIp },
        body: { refreshToken: reg.data.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(browserOk.status, 200);
  });
});
