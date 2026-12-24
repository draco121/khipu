import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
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

    // Resend receiving fetch failure triggers metadata-only fallback + resend send failure branch
    const resendEnv = createTestEnv({
      DB: env.DB,
      RESEND_WEBHOOK_SECRET: SVIX_SECRET,
      RESEND_API_KEY: 're_test',
      INBOUND_FORWARD_TO: 'ops@gmail.com',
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
    const rFwd = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      resendEnv,
      ctx
    );
    assert.equal(rFwd.status, 200);
    assert.equal((await rFwd.json()).forwarded, false);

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

  it('covers vault-scoped v3 PQC sync push/pull, cli-login vault options, and refresh fallback', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();

    // Register & upgrade to pro for multi-vault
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
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 10, max_bundles = 5000 WHERE owner_id = ?1")
      .run(reg.uid);

    // cli-login creating a new vault
    const loginRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-login', {
        method: 'POST',
        body: {
          email: 'pqc@example.com',
          password: 'password123',
          deviceName: 'PQC Laptop',
          platform: 'linux-x86_64',
          keyFingerprint: '0123456789abcdef',
          newVaultName: 'Research Lab',
          pqcPubkeyHex: 'a'.repeat(2368),
          x25519PubkeyHex: 'b'.repeat(64),
        },
      }),
      env,
      ctx
    );
    assert.equal(loginRes.status, 200);
    const login = await loginRes.json();
    assert.equal(login.vault.name, 'Research Lab');

    // v3 PQC push + duplicate + pull scoped to vault
    const v3Bundle = {
      version: 3,
      algorithm: 'ml-kem-768-x25519-xchacha20poly1305',
      key_fingerprint: '0123456789abcdef',
      nonce_hex: '2'.repeat(48),
      ciphertext_hex: 'cafebabe',
      pqc_recipients: [
        {
          device_fingerprint: '0123456789abcdef',
          mlkem_ct_hex: 'c'.repeat(64),
          ephemeral_x25519_pubkey_hex: 'd'.repeat(64),
          nonce_hex: '2'.repeat(48),
          wrapped_dek_hex: 'e'.repeat(96),
        },
      ],
    };
    const auth = { Authorization: `Bearer ${login.idToken}` };
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: auth,
        body: {
          deviceId: login.deviceId,
          bundleDigest: '1'.repeat(64),
          eventCount: 2,
          bundle: v3Bundle,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const p1 = await r.json();
    assert.equal(p1.duplicated, false);
    assert.equal(p1.vaultId, login.vault.vaultId);

    // Duplicate
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: auth,
        body: {
          deviceId: login.deviceId,
          bundleDigest: '1'.repeat(64),
          eventCount: 2,
          bundle: v3Bundle,
        },
      }),
      env,
      ctx
    );
    assert.equal((await r.json()).duplicated, true);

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
    assert.equal(pulled.bundles.length, 1);
    assert.equal(pulled.vaultId, login.vault.vaultId);
    assert.equal(pulled.peerKeys.length, 1);

    // Nonexistent vaultId rejected with 404 (prevents orphan writes)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: auth,
        body: {
          deviceId: 'cli',
          vaultId: 'vlt_nonexistent',
          bundleDigest: '8'.repeat(64),
          eventCount: 1,
          bundle: v3Bundle,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // v3 PQC vault_sync_deltas enforces maxBundles quota (402)
    env.DB.sqlite.prepare('UPDATE accounts SET max_bundles = 1 WHERE owner_id = ?1').run(reg.uid);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: auth,
        body: {
          deviceId: login.deviceId,
          bundleDigest: '7'.repeat(64),
          eventCount: 1,
          bundle: v3Bundle,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Compact keepDigest retains v3 PQC bundle; wipe deletes v3 PQC vault_sync_deltas
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', {
        method: 'POST',
        headers: auth,
        body: { keepDigest: '1'.repeat(64) },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).remaining, 1);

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
      env.DB.sqlite.prepare('SELECT COUNT(*) AS cnt FROM vault_sync_deltas WHERE owner_id = ?').get(reg.uid).cnt,
      0
    );

    // Missing vault on cli-login -> 404
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-login', {
        method: 'POST',
        body: {
          email: 'pqc@example.com',
          password: 'password123',
          keyFingerprint: '0123456789abcdef',
          vaultId: 'vlt_missing',
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // Test refresh_tokens without device_id column fallback
    env.DB.sqlite.exec('DROP TABLE refresh_tokens; CREATE TABLE refresh_tokens (token_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, created_at TEXT NOT NULL);');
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

  it('covers formatPolarError string detail, @vigill.dev loop filter, and plain JSON dream fallback', async () => {
    const env = createTestEnv({
      RESEND_WEBHOOK_SECRET: SVIX_SECRET,
      RESEND_API_KEY: 're_test',
      INBOUND_FORWARD_TO: 'loop@vigill.dev',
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

    // Inbound loop protection drops @vigill.dev forward target
    const nowSec = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify({
      type: 'email.received',
      data: { email_id: 'em_loop', from: 'x@ext.org', to: ['hello@vigill.dev'], subject: 'Loop' },
    });
    const hdrs = await svixSign(SVIX_SECRET, 'msg_loop', nowSec, raw);
    const rLoop = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/resend', { method: 'POST', headers: hdrs, body: raw }),
      env,
      ctx
    );
    assert.equal((await rLoop.json()).reason, 'invalid_or_loop_forward_to');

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
