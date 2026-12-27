import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import workWorker from '../worker/work.js';
import { createTestEnv, createTestCtx, jsonReq, svixSign } from './helpers/sqlite-d1.mjs';

const SVIX_SECRET = 'whsec_' + btoa('12345678901234567890123456789012');

describe('worker edge cases & defensive fallbacks', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('covers telemetry/audit legacy table auto-creation, error branches, and billing sync fallbacks', async () => {
    const env = createTestEnv({
      RESEND_API_KEY: 're_test',
      ENABLE_TEAMS: 'true',
      POLAR_ACCESS_TOKEN: 'polar_tok',
      POLAR_ENVIRONMENT: 'production',
      POLAR_PRODUCT_PRO_MONTHLY: 'prod_pro',
      POLAR_PRODUCT_TEAM_MONTHLY: 'prod_team',
    });
    const ctx = createTestCtx();

    // Register user
    const regRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/register', {
        method: 'POST',
        body: { email: 'edge@example.com', password: 'password123', acceptedTerms: true },
      }),
      env,
      ctx
    );
    const user = await regRes.json();
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(user.uid);
    const auth = { Authorization: `Bearer ${user.idToken}` };

    // Drop device_telemetry & org_audit_events to trigger self-healing CREATE TABLE fallbacks
    env.DB.sqlite.exec('DROP TABLE device_telemetry; DROP TABLE org_audit_events;');

    // Create device & trigger telemetry fallback
    const devRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: auth,
        body: { name: 'Edge Box', platform: 'linux-x86_64', keyFingerprint: '0123456789abcdef' },
      }),
      env,
      ctx
    );
    const dev = await devRes.json();
    const hbRes = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${dev.id}/heartbeat`, {
        method: 'POST',
        headers: auth,
        body: { telemetry: { activeCapsules: 3, harnesses: ['claude-code'] } },
      }),
      env,
      ctx
    );
    assert.equal(hbRes.status, 200);

    // Create org (requires Team plan)
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'team', max_devices = 50, max_bundles = 25000 WHERE owner_id = ?1")
      .run(user.uid);
    const orgRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/orgs', {
        method: 'POST',
        headers: auth,
        body: { name: 'Audit Org' },
      }),
      env,
      ctx
    );
    assert.equal(orgRes.status, 201);

    // Corrupt harnesses_json to cover JSON.parse catch
    env.DB.sqlite
      .prepare("UPDATE device_telemetry SET harnesses_json = '{bad' WHERE device_id = ?1")
      .run(dev.id);
    const wsRes = await worker.fetch(jsonReq('https://vigill.dev/api/v1/workspace', { headers: auth }), env, ctx);
    assert.equal(wsRes.status, 200);
    const ws = await wsRes.json();
    assert.deepEqual(ws.devices[0].telemetry.harnesses, []);

    // Billing status with upgrade request + billing event rows
    env.DB.sqlite
      .prepare(
        "INSERT INTO upgrade_requests (id, owner_id, email, requested_plan, interval, status, created_at) VALUES ('upg_1', ?, 'edge@example.com', 'pro', 'monthly', 'requested', '2026-12-24T00:00:00Z')"
      )
      .run(user.uid);
    env.DB.sqlite
      .prepare(
        "INSERT INTO billing_events (id, owner_id, event_type, plan, amount_cents, currency, created_at) VALUES ('be_1', ?, 'order.paid', 'pro', 1200, 'usd', '2026-12-24T00:00:00Z')"
      )
      .run(user.uid);
    const bs = await (
      await worker.fetch(jsonReq('https://vigill.dev/api/v1/billing/status', { headers: auth }), env, ctx)
    ).json();
    assert.equal(bs.upgradeRequests.length, 1);
    assert.equal(bs.billingEvents.length, 1);

    // Polar customer state with multiple active subs (picks team over pro)
    globalThis.fetch = async (url) => {
      if (String(url).includes('/state')) {
        return new Response(
          JSON.stringify({
            id: 'cus_multi',
            active_subscriptions: [
              { id: 'sub_1', status: 'active', product_id: 'prod_pro' },
              { id: 'sub_2', status: 'trialing', product_id: 'prod_team', cancel_at_period_end: false },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
    let syncRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/sync', { method: 'POST', headers: auth, body: {} }),
      env,
      ctx
    );
    assert.equal((await syncRes.json()).plan, 'team');

    // Empty active_subscriptions downgrades existing polar_customer_id to free/revoked
    globalThis.fetch = async (url) => {
      if (String(url).includes('/state')) {
        return new Response(JSON.stringify({ id: 'cus_multi', active_subscriptions: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
    syncRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/sync', { method: 'POST', headers: auth, body: {} }),
      env,
      ctx
    );
    assert.equal((await syncRes.json()).plan, 'free');

    // Fetch network throw handled gracefully
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    syncRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/sync', {
        method: 'POST',
        headers: auth,
        body: { checkoutId: '12345678-1234-1234-1234-123456789012' },
      }),
      env,
      ctx
    );
    assert.equal((await syncRes.json()).synced, false);

    // Resend receiving fetch failure triggers metadata-only storage in D1 mailbox_messages on vigill-work
    const resendEnv = createTestEnv({
      DB: env.DB,
      RESEND_WEBHOOK_SECRET: SVIX_SECRET,
      RESEND_API_KEY: 're_test',
    });
    const nowSec = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify({
      type: 'email.received',
      data: { email_id: 'em_meta', from: 'a@ext.org', to: ['hello@vigill.dev'], subject: 'Fallback' },
    });
    const hdrs = await svixSign(SVIX_SECRET, 'msg_meta', nowSec, raw);

    globalThis.fetch = async (url) => {
      if (String(url).includes('/receiving/')) {
        return new Response('forbidden', { status: 403 });
      }
      return new Response('rate limit', { status: 429 });
    };
    const rFwd = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      resendEnv,
      ctx
    );
    assert.equal(rFwd.status, 200);
    const rFwdJson = await rFwd.json();
    assert.equal(rFwdJson.stored, true);
    assert.equal(rFwdJson.reason, 'stored_metadata_only');

    // Unhandled DB exception returns 500 JSON
    const brokenEnv = createTestEnv({
      DB: {
        prepare() {
          throw new Error('boom');
        },
      },
    });
    const errRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'x@example.com', password: 'password123' },
      }),
      brokenEnv,
      ctx
    );
    assert.equal(errRes.status, 500);

    // Release download unhandled error returns 500 JSON
    const brokenRelEnv = createTestEnv({
      RELEASES: {
        async get() {
          throw new Error('r2 boom');
        },
      },
    });
    const relErr = await worker.fetch(jsonReq('https://vigill.dev/releases/latest'), brokenRelEnv, ctx);
    assert.equal(relErr.status, 500);

    // Scheduled cleanup error handled gracefully
    await worker.scheduled({}, brokenEnv);
    await ctx.flush();
  });

  it('covers single-account brain_files sync push/pull, machine_id_hash dedupe, and refresh fallback', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();

    // Register & upgrade to pro
    const reg = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/register', {
          method: 'POST',
          body: { email: 'pqc@example.com', password: 'password123', acceptedTerms: true },
        }),
        env,
        ctx
      )
    ).json();
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(reg.uid);
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 10, max_bundles = 25000 WHERE owner_id = ?1")
      .run(reg.uid);

    // Register device with machine_id_hash + PQC keys via /api/v1/devices/register
    const loginRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: { Authorization: `Bearer ${reg.idToken}` },
        body: {
          deviceName: 'PQC Laptop',
          platform: 'linux-x86_64',
          keyFingerprint: '0123456789abcdef',
          machineIdHash: 'a'.repeat(64),
          ed25519PubkeyHex: 'b'.repeat(64),
          pqcPubkeyHex: 'a'.repeat(2368),
          x25519PubkeyHex: 'b'.repeat(64),
        },
      }),
      env,
      ctx
    );
    assert.equal(loginRes.status, 200);
    const login = await loginRes.json();
    assert.equal(login.maxDevices, 10);

    // brain_files push + upsert + pull
    const fileEnv = {
      fileId: '1'.repeat(32),
      version: 1,
      algorithm: 'xchacha20poly1305',
      nonceHex: '2'.repeat(48),
      ciphertextHex: 'cafebabe',
      contentHash: '3'.repeat(64),
      updatedAt: new Date().toISOString(),
      deleted: false,
      signerPubkeyHex: 'b'.repeat(64),
      signatureHex: '4'.repeat(128),
    };
    const auth = { Authorization: `Bearer ${login.idToken}` };
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: auth,
        body: { deviceId: login.deviceId, files: [fileEnv] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).pushed, 1);

    // Pull
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/sync/pull?deviceId=${login.deviceId}&since=0`, {
        headers: auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const pulled = await r.json();
    assert.equal(pulled.files.length, 1);
    assert.equal(pulled.peerDevices.length, 1);

    // Enforce maxBundles quota (402) on novel opaque fileId
    env.DB.sqlite.prepare('UPDATE accounts SET max_bundles = 1 WHERE owner_id = ?1').run(reg.uid);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: auth,
        body: { deviceId: login.deviceId, files: [{ ...fileEnv, fileId: '9'.repeat(32) }] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Wipe deletes brain_files
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/wipe', {
        method: 'POST',
        headers: auth,
        body: { confirm: 'WIPE' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).deleted, 1);
    assert.equal(
      env.DB.sqlite.prepare('SELECT COUNT(*) AS cnt FROM brain_files WHERE owner_id = ?').get(reg.uid).cnt,
      0
    );

    // Re-register with same machineIdHash reuses same deviceId (no ghost duplicate)
    const relogin = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/devices/register', {
          method: 'POST',
          headers: auth,
          body: {
            keyFingerprint: 'fedcba9876543210',
            machineIdHash: 'a'.repeat(64),
          },
        }),
        env,
        ctx
      )
    ).json();
    assert.equal(relogin.deviceId, login.deviceId);

    // Refresh-token rotation + same-IP grace window + cross-IP reuse revocation & alert dedupe
    const ip1 = { 'CF-Connecting-IP': '203.0.113.10' };
    const ip2 = { 'CF-Connecting-IP': '203.0.113.99' };
    await ctx.flush();
    const initialAlerts = env.DB.sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM email_logs WHERE category = 'security_alert'")
      .get().cnt;

    const refRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip1,
        body: { refreshToken: relogin.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(refRes.status, 200);
    const refData = await refRes.json();

    // 1. Same-IP replay within 10s grace window returns 409 refresh_in_progress (no revoke, no email)
    const graceRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip1,
        body: { refreshToken: relogin.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(graceRes.status, 409);
    assert.equal((await graceRes.json()).error, 'refresh_in_progress');
    await ctx.flush();
    assert.equal(
      env.DB.sqlite
        .prepare("SELECT COUNT(*) AS cnt FROM email_logs WHERE category = 'security_alert'")
        .get().cnt,
      initialAlerts
    );

    // Confirm rotated token is still valid after grace-window 409
    const refRes2 = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip1,
        body: { refreshToken: refData.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(refRes2.status, 200);
    const refData2 = await refRes2.json();

    // 2. Different-IP replay immediately revokes family, sends exactly 1 alert, logs activity
    const reuseRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip2,
        body: { refreshToken: refData.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(reuseRes.status, 401);
    assert.equal((await reuseRes.json()).error, 'refresh_token_reused');
    const reuseResDup = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip2,
        body: { refreshToken: refData.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(reuseResDup.status, 401);
    await ctx.flush();
    assert.equal(
      env.DB.sqlite
        .prepare("SELECT COUNT(*) AS cnt FROM email_logs WHERE category = 'security_alert'")
        .get().cnt,
      initialAlerts + 1
    );
    assert.equal(
      env.DB.sqlite
        .prepare(
          "SELECT COUNT(*) AS cnt FROM admin_activity_events WHERE action = 'refresh_token_reused' AND status = 'warn'"
        )
        .get().cnt,
      1
    );

    const revokedNew = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip1,
        body: { refreshToken: refData2.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(revokedNew.status, 401);

    // 3. Same-IP replay AFTER the 10s grace window revokes the session family
    const loginAfter = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/login', {
          method: 'POST',
          headers: ip1,
          body: { email: 'pqc@example.com', password: 'password123' },
        }),
        env,
        ctx
      )
    ).json();
    const rotAfter = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/refresh', {
          method: 'POST',
          headers: ip1,
          body: { refreshToken: loginAfter.refreshToken },
        }),
        env,
        ctx
      )
    ).json();
    env.DB.sqlite
      .prepare('UPDATE refresh_tokens SET revoked_at_ms = revoked_at_ms - 15000 WHERE revoked_at_ms > 0')
      .run();
    const lateReplay = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip1,
        body: { refreshToken: loginAfter.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(lateReplay.status, 401);
    assert.equal((await lateReplay.json()).error, 'refresh_token_reused');
    const lateRevokedNew = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/refresh', {
        method: 'POST',
        headers: ip1,
        body: { refreshToken: rotAfter.refreshToken },
      }),
      env,
      ctx
    );
    assert.equal(lateRevokedNew.status, 401);

    // Re-login succeeds cleanly
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'pqc@example.com', password: 'password123' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
  });

  it('covers formatPolarError string detail, support@vigill.dev mailbox resolution, and plain JSON dream fallback', async () => {
    const env = createTestEnv({
      RESEND_WEBHOOK_SECRET: SVIX_SECRET,
      RESEND_API_KEY: '',
      POLAR_ACCESS_TOKEN: 'polar_tok',
      POLAR_PRODUCT_PRO_MONTHLY: 'prod_pro',
      AI: {
        async run() {
          return {
            response: 'Result: {"summary":"plain","syntheses":[],"contradictions":[],"archive_stale":[]} done',
          };
        },
      },
    });
    const ctx = createTestCtx();

    // Without RESEND_API_KEY, inbound email to support@vigill.dev still stores metadata in support@vigill.dev mailbox
    const nowSec = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify({
      type: 'email.received',
      data: { email_id: 'em_sup_meta', from: 'x@ext.org', to: ['support@vigill.dev'], subject: 'Support Q' },
    });
    const hdrs = await svixSign(SVIX_SECRET, 'msg_loop', nowSec, raw);
    const rSup = await workWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    const rSupJson = await rSup.json();
    assert.equal(rSupJson.stored, true);
    assert.equal(rSupJson.mailbox, 'support@vigill.dev');
    assert.equal(rSupJson.reason, 'stored_metadata_only');

    // Register pro user for polar string detail error + plain dream JSON fallback
    const reg = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/auth/register', {
          method: 'POST',
          body: { email: 'polish@example.com', password: 'password123', acceptedTerms: true },
        }),
        env,
        ctx
      )
    ).json();
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(reg.uid);
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 10, max_bundles = 5000 WHERE owner_id = ?1")
      .run(reg.uid);
    const auth = { Authorization: `Bearer ${reg.idToken}` };

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ detail: 'Polar sandbox rejected card' }), { status: 400 });
    const rChk = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/checkout', {
        method: 'POST',
        headers: auth,
        body: { plan: 'pro', interval: 'monthly' },
      }),
      env,
      ctx
    );
    assert.equal(rChk.status, 502);
    assert.match((await rChk.json()).message, /Polar sandbox rejected card/);

    const rDream = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/dream/synthesize', {
        method: 'POST',
        headers: auth,
        body: { candidates: [{ id: 'c1', title: 'test' }] },
      }),
      env,
      ctx
    );
    assert.equal(rDream.status, 200);
    assert.equal((await rDream.json()).plan.summary, 'plain');

    await ctx.flush();
  });
});
