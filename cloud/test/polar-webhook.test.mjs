import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import worker from '../worker/index.js';

function createMockDb() {
  const users = new Map();
  const accounts = new Map();
  const billingEvents = [];
  const analyticsEvents = [];

  function matchUserByEmail(email) {
    const target = String(email || '').toLowerCase();
    for (const u of users.values()) {
      if (String(u.email || '').toLowerCase() === target) return u;
    }
    return null;
  }

  return {
    users,
    accounts,
    billingEvents,
    analyticsEvents,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        _params: [],
        bind(...params) {
          this._params = params;
          return this;
        },
        async first() {
          const p = this._params;
          if (normalized.startsWith('SELECT id FROM billing_events WHERE provider_event_id = ?1')) {
            const hit = billingEvents.find((e) => e.provider_event_id === p[0]);
            return hit ? { id: hit.id } : null;
          }
          if (normalized.startsWith('SELECT uid FROM users WHERE LOWER(email) = LOWER(?1)')) {
            const u = matchUserByEmail(p[0]);
            return u ? { uid: u.uid } : null;
          }
          if (normalized.startsWith('SELECT email, display_name FROM users WHERE uid = ?1')) {
            const u = users.get(p[0]);
            return u ? { email: u.email, display_name: u.display_name } : null;
          }
          if (normalized.startsWith('SELECT * FROM accounts WHERE owner_id = ?1')) {
            return accounts.get(p[0]) || null;
          }
          if (normalized.startsWith('SELECT owner_id, plan FROM accounts WHERE polar_customer_id = ?1')) {
            for (const a of accounts.values()) {
              if (a.polar_customer_id === p[0]) return { owner_id: a.owner_id, plan: a.plan };
            }
            if (normalized.startsWith('SELECT COUNT(*) AS cnt, MIN(ts_ms) AS oldest FROM rate_limits')) {
            return { cnt: 0, oldest: Date.now() };
          }
          return null;
          }
          if (normalized.startsWith('SELECT owner_id, plan FROM accounts WHERE owner_id = ?1')) {
            const a = accounts.get(p[0]);
            return a ? { owner_id: a.owner_id, plan: a.plan } : null;
          }
          if (normalized.startsWith('SELECT owner_id FROM accounts WHERE polar_customer_id = ?1')) {
            for (const a of accounts.values()) {
              if (a.polar_customer_id === p[0]) return { owner_id: a.owner_id };
            }
            if (normalized.startsWith('SELECT COUNT(*) AS cnt, MIN(ts_ms) AS oldest FROM rate_limits')) {
            return { cnt: 0, oldest: Date.now() };
          }
          return null;
          }
          if (normalized.startsWith('SELECT COUNT(*) AS cnt, MIN(ts_ms) AS oldest FROM rate_limits')) {
            return { cnt: 0, oldest: Date.now() };
          }
          return null;
        },
        async all() {
          const p = this._params;
          if (normalized.startsWith('SELECT owner_id FROM accounts WHERE polar_customer_id = ?1')) {
            const results = [];
            for (const a of accounts.values()) {
              if (a.polar_customer_id === p[0]) results.push({ owner_id: a.owner_id });
            }
            return { results };
          }
          return { results: [] };
        },
        async run() {
          const p = this._params;
          if (normalized.startsWith('INSERT INTO accounts')) {
            accounts.set(p[0], {
              owner_id: p[0],
              email: p[1],
              plan: 'free',
              max_devices: 2,
              max_bundles: 100,
              bundle_count: 0,
              polar_customer_id: '',
              polar_subscription_id: '',
              subscription_status: 'free',
              created_at: p[2],
              updated_at: p[3],
            });
            return { success: true };
          }
          if (
            normalized.startsWith(
              'UPDATE accounts SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = ?4, polar_subscription_id = ?5, subscription_status = ?6, updated_at = ?7 WHERE owner_id = ?8'
            )
          ) {
            const a = accounts.get(p[7]);
            if (a) {
              Object.assign(a, {
                plan: p[0],
                max_devices: p[1],
                max_bundles: p[2],
                polar_customer_id: p[3],
                polar_subscription_id: p[4],
                subscription_status: p[5],
                updated_at: p[6],
              });
            }
            return { success: true };
          }
          if (
            normalized.startsWith(
              'UPDATE accounts SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = ?4, polar_subscription_id = ?5, subscription_status = \'active\', updated_at = ?6 WHERE owner_id = ?7'
            )
          ) {
            const a = accounts.get(p[6]);
            if (a) {
              Object.assign(a, {
                plan: p[0],
                max_devices: p[1],
                max_bundles: p[2],
                polar_customer_id: p[3],
                polar_subscription_id: p[4],
                subscription_status: 'active',
                updated_at: p[5],
              });
            }
            return { success: true };
          }
          if (
            normalized.startsWith(
              'UPDATE accounts SET plan = ?1, max_devices = ?2, max_bundles = ?3, polar_customer_id = COALESCE(NULLIF(?4, \'\'), polar_customer_id), polar_subscription_id = COALESCE(NULLIF(?5, \'\'), polar_subscription_id), subscription_status = \'active\', updated_at = ?6 WHERE owner_id = ?7'
            )
          ) {
            const a = accounts.get(p[6]);
            if (a) {
              Object.assign(a, {
                plan: p[0],
                max_devices: p[1],
                max_bundles: p[2],
                polar_customer_id: p[3] || a.polar_customer_id,
                polar_subscription_id: p[4] || a.polar_subscription_id,
                subscription_status: 'active',
                updated_at: p[5],
              });
            }
            return { success: true };
          }
          if (normalized.startsWith("UPDATE accounts SET subscription_status = 'canceled', updated_at = ?1 WHERE owner_id = ?2")) {
            const a = accounts.get(p[1]);
            if (a) {
              a.subscription_status = 'canceled';
              a.updated_at = p[0];
            }
            return { success: true };
          }
          if (normalized.startsWith("UPDATE accounts SET subscription_status = 'active', updated_at = ?1 WHERE owner_id = ?2")) {
            const a = accounts.get(p[1]);
            if (a) {
              a.subscription_status = 'active';
              a.updated_at = p[0];
            }
            return { success: true };
          }
          if (
            normalized.startsWith(
              "UPDATE accounts SET plan = 'free', max_devices = ?1, max_bundles = ?2, subscription_status = 'revoked', polar_subscription_id = NULL, updated_at = ?3 WHERE owner_id = ?4"
            )
          ) {
            const a = accounts.get(p[3]);
            if (a) {
              Object.assign(a, {
                plan: 'free',
                max_devices: p[0],
                max_bundles: p[1],
                subscription_status: 'revoked',
                polar_subscription_id: null,
                updated_at: p[2],
              });
            }
            return { success: true };
          }
          if (normalized.startsWith('INSERT OR IGNORE INTO billing_events')) {
            const providerId = p[6];
            if (providerId && billingEvents.some((e) => e.provider_event_id === providerId)) {
              return { success: true, meta: { changes: 0 } };
            }
            billingEvents.push({
              id: p[0],
              owner_id: p[1],
              event_type: p[2],
              plan: p[3],
              amount_cents: p[4],
              currency: p[5],
              provider_event_id: providerId,
              created_at: p[7],
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (normalized.startsWith('INSERT INTO analytics_events')) {
            analyticsEvents.push({
              id: p[0],
              event_name: p[1],
              uid: p[3],
              path: p[4],
              meta_json: p[6],
            });
            return { success: true };
          }
          if (
            normalized.startsWith('DELETE FROM rate_limits') ||
            normalized.startsWith('INSERT INTO rate_limits')
          ) {
            return { success: true };
          }
          throw new Error(`Unhandled mock D1 SQL: ${normalized}`);
        },
      };
    },
  };
}

function signStandardWebhook(secret, id, timestamp, body) {
  const key = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

function makeWebhookRequest(body, { secret, id = 'msg_test_1', timestamp = Math.floor(Date.now() / 1000), signature } = {}) {
  return new Request('https://vigill.dev/api/v1/webhooks/polar', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signature ?? signStandardWebhook(secret, id, timestamp, body),
    },
    body,
  });
}

async function loadFixture(name) {
  const raw = await readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
  return JSON.parse(raw);
}

describe('Polar webhook handler', () => {
  const PRO_MONTHLY_ID = '2547b8aa-b51f-44dc-8179-2e75e4b9c1f3';
  const RAW_SECRET = 'polar_whs_test_secret_123456';
  const WHSEC_SECRET = `whsec_${Buffer.from('polar_test_key_bytes_32_length!!').toString('base64')}`;

  function makeEnv(db, secret = RAW_SECRET) {
    return {
      DB: db,
      JWT_SECRET: 'test-jwt-secret-for-unit-tests-only',
      POLAR_ENVIRONMENT: 'sandbox',
      POLAR_WEBHOOK_SECRET: secret,
      POLAR_PRODUCT_PRO_MONTHLY: PRO_MONTHLY_ID,
      POLAR_PRODUCT_PRO_YEARLY: 'b2130bdf-8f63-4325-9d53-a8edbb1d99a3',
      POLAR_PRODUCT_TEAM_MONTHLY: '18dcc7e4-75e7-4149-8d28-45d2ed276aef',
      POLAR_PRODUCT_TEAM_YEARLY: '566b30d6-f8b9-428e-bf4b-a01d123f8f8c',
    };
  }

  it('accepts a valid HMAC-SHA256 signature with raw polar_whs_ secret', async () => {
    const db = createMockDb();
    const payload = await loadFixture('order.paid.json');
    const body = JSON.stringify(payload);
    const res = await worker.fetch(makeWebhookRequest(body, { secret: RAW_SECRET, id: 'msg_raw_1' }), makeEnv(db), {});
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { received: true });
  });

  it('accepts a valid HMAC-SHA256 signature with base64 whsec_ secret', async () => {
    const db = createMockDb();
    const payload = await loadFixture('order.paid.json');
    const body = JSON.stringify(payload);
    const res = await worker.fetch(
      makeWebhookRequest(body, { secret: WHSEC_SECRET, id: 'msg_whsec_1' }),
      makeEnv(db, WHSEC_SECRET),
      {}
    );
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { received: true });
  });

  it('rejects an invalid signature with 403', async () => {
    const db = createMockDb();
    const payload = await loadFixture('order.paid.json');
    const body = JSON.stringify(payload);
    const res = await worker.fetch(
      makeWebhookRequest(body, { secret: RAW_SECRET, id: 'msg_bad_sig', signature: 'v1,invalid' }),
      makeEnv(db),
      {}
    );
    assert.equal(res.status, 403);
    const json = await res.json();
    assert.equal(json.received, false);
    assert.equal(json.error, 'invalid_polar_signature');
  });

  it('rejects a stale timestamp (> 5 minutes old) with 403', async () => {
    const db = createMockDb();
    const payload = await loadFixture('order.paid.json');
    const body = JSON.stringify(payload);
    const staleTs = Math.floor(Date.now() / 1000) - 600;
    const res = await worker.fetch(
      makeWebhookRequest(body, { secret: RAW_SECRET, id: 'msg_stale', timestamp: staleTs }),
      makeEnv(db),
      {}
    );
    assert.equal(res.status, 403);
  });

  it('processes full subscription lifecycle and deduplicates retries', async () => {
    const db = createMockDb();
    const uid = 'usr_lifecycle_1';
    const customerId = 'cus_polar_test_1';
    db.users.set(uid, { uid, email: 'builder@vigill.dev', display_name: 'Builder' });
    db.accounts.set(uid, {
      owner_id: uid,
      email: 'builder@vigill.dev',
      plan: 'free',
      max_devices: 2,
      max_bundles: 100,
      bundle_count: 0,
      polar_customer_id: '',
      polar_subscription_id: '',
      subscription_status: 'free',
    });

    const env = makeEnv(db);

    // 1. subscription.active -> upgrades to pro
    const activePayload = await loadFixture('subscription.active.json');
    activePayload.data.customer_id = customerId;
    activePayload.data.customer.id = customerId;
    activePayload.data.customer.external_id = uid;
    activePayload.data.product_id = PRO_MONTHLY_ID;
    activePayload.data.product.id = PRO_MONTHLY_ID;
    const activeBody = JSON.stringify(activePayload);

    const resActive = await worker.fetch(
      makeWebhookRequest(activeBody, { secret: RAW_SECRET, id: 'msg_sub_active_1' }),
      env,
      {}
    );
    assert.equal(resActive.status, 202);
    assert.deepEqual(await resActive.json(), { received: true });
    assert.equal(db.accounts.get(uid).plan, 'pro');
    assert.equal(db.accounts.get(uid).max_devices, 25);
    assert.equal(db.accounts.get(uid).max_bundles, 0);
    assert.equal(db.accounts.get(uid).subscription_status, 'active');
    assert.equal(db.billingEvents.length, 1);

    // 2. Duplicate replay with same webhook-id -> deduplicated, no extra row
    const resDup = await worker.fetch(
      makeWebhookRequest(activeBody, { secret: RAW_SECRET, id: 'msg_sub_active_1' }),
      env,
      {}
    );
    assert.equal(resDup.status, 202);
    assert.deepEqual(await resDup.json(), { received: true, deduplicated: true });
    assert.equal(db.billingEvents.length, 1);

    // 3. subscription.canceled -> marks canceled while keeping pro limits until period end
    const cancelPayload = await loadFixture('subscription.canceled.json');
    cancelPayload.data.customer_id = customerId;
    cancelPayload.data.customer.id = customerId;
    cancelPayload.data.customer.external_id = uid;
    const resCancel = await worker.fetch(
      makeWebhookRequest(JSON.stringify(cancelPayload), { secret: RAW_SECRET, id: 'msg_sub_cancel_1' }),
      env,
      {}
    );
    assert.equal(resCancel.status, 202);
    assert.equal(db.accounts.get(uid).plan, 'pro');
    assert.equal(db.accounts.get(uid).subscription_status, 'canceled');
    assert.equal(db.billingEvents.length, 2);

    // 4. subscription.uncanceled -> restores active status
    const uncancelPayload = await loadFixture('subscription.uncanceled.json');
    uncancelPayload.data.customer_id = customerId;
    uncancelPayload.data.customer.id = customerId;
    uncancelPayload.data.customer.external_id = uid;
    uncancelPayload.data.product_id = PRO_MONTHLY_ID;
    uncancelPayload.data.product.id = PRO_MONTHLY_ID;
    const resUncancel = await worker.fetch(
      makeWebhookRequest(JSON.stringify(uncancelPayload), { secret: RAW_SECRET, id: 'msg_sub_uncancel_1' }),
      env,
      {}
    );
    assert.equal(resUncancel.status, 202);
    assert.equal(db.accounts.get(uid).plan, 'pro');
    assert.equal(db.accounts.get(uid).subscription_status, 'active');
    assert.equal(db.billingEvents.length, 3);

    // 5. order.paid -> records billing event and returns 202
    const orderPayload = await loadFixture('order.paid.json');
    orderPayload.data.customer_id = customerId;
    orderPayload.data.customer.id = customerId;
    orderPayload.data.customer.external_id = uid;
    orderPayload.data.product_id = PRO_MONTHLY_ID;
    if (orderPayload.data.product) orderPayload.data.product.id = PRO_MONTHLY_ID;
    const resOrder = await worker.fetch(
      makeWebhookRequest(JSON.stringify(orderPayload), { secret: RAW_SECRET, id: 'msg_order_paid_1' }),
      env,
      {}
    );
    assert.equal(resOrder.status, 202);
    assert.equal(db.billingEvents.length, 4);
    assert.equal(db.billingEvents[3].event_type, 'order.paid');

    // 6. subscription.revoked -> downgrades to free
    const revokePayload = await loadFixture('subscription.revoked.json');
    revokePayload.data.customer_id = customerId;
    revokePayload.data.customer.id = customerId;
    revokePayload.data.customer.external_id = uid;
    const resRevoke = await worker.fetch(
      makeWebhookRequest(JSON.stringify(revokePayload), { secret: RAW_SECRET, id: 'msg_sub_revoke_1' }),
      env,
      {}
    );
    assert.equal(resRevoke.status, 202);
    assert.equal(db.accounts.get(uid).plan, 'free');
    assert.equal(db.accounts.get(uid).max_devices, 1);
    assert.equal(db.accounts.get(uid).max_bundles, 100);
    assert.equal(db.accounts.get(uid).subscription_status, 'revoked');
    assert.equal(db.accounts.get(uid).polar_subscription_id, null);
    assert.equal(db.billingEvents.length, 5);
  });
});

function makeTestJwt(payload, secret) {
  const b64u = (input) => Buffer.from(input).toString('base64url');
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

describe('Polar billing sync endpoint', () => {
  const JWT_SECRET = 'test-jwt-secret-for-unit-tests-only';
  const PRO_YEARLY_ID = 'b2130bdf-8f63-4325-9d53-a8edbb1d99a3';

  function makeSyncEnv(db) {
    return {
      DB: db,
      JWT_SECRET,
      POLAR_ENVIRONMENT: 'sandbox',
      POLAR_ACCESS_TOKEN: 'polar_oat_test_token',
      POLAR_PRODUCT_PRO_MONTHLY: '2547b8aa-b51f-44dc-8179-2e75e4b9c1f3',
      POLAR_PRODUCT_PRO_YEARLY: PRO_YEARLY_ID,
      POLAR_PRODUCT_TEAM_MONTHLY: '18dcc7e4-75e7-4149-8d28-45d2ed276aef',
      POLAR_PRODUCT_TEAM_YEARLY: '566b30d6-f8b9-428e-bf4b-a01d123f8f8c',
    };
  }

  function makeSyncRequest(uid, email, body = {}) {
    const token = makeTestJwt(
      { sub: uid, email, name: 'Builder', email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600 },
      JWT_SECRET
    );
    return new Request('https://vigill.dev/api/v1/billing/sync', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  }

  it('upgrades account immediately from Polar customer state active_subscriptions', async () => {
    const db = createMockDb();
    const uid = 'u_sync_state_1';
    db.accounts.set(uid, {
      owner_id: uid,
      email: 'sync1@vigill.dev',
      plan: 'free',
      max_devices: 2,
      max_bundles: 100,
      bundle_count: 0,
      polar_customer_id: '',
      polar_subscription_id: '',
      subscription_status: 'free',
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes(`/v1/customers/external/${uid}/state`)) {
        return Response.json({
          id: 'cus_state_1',
          active_subscriptions: [
            {
              id: 'sub_state_1',
              status: 'active',
              product_id: PRO_YEARLY_ID,
              cancel_at_period_end: false,
              metadata: { uid, plan: 'pro', interval: 'yearly' },
            },
          ],
        });
      }
      return new Response('not found', { status: 404 });
    };

    try {
      const res = await worker.fetch(makeSyncRequest(uid, 'sync1@vigill.dev'), makeSyncEnv(db), {});
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.synced, true);
      assert.equal(data.source, 'customer_state');
      assert.equal(data.plan, 'pro');
      assert.equal(db.accounts.get(uid).plan, 'pro');
      assert.equal(db.accounts.get(uid).max_devices, 25);
      assert.equal(db.accounts.get(uid).max_bundles, 0);
      assert.equal(db.accounts.get(uid).subscription_status, 'active');
      assert.equal(db.accounts.get(uid).polar_customer_id, 'cus_state_1');
      assert.equal(db.accounts.get(uid).polar_subscription_id, 'sub_state_1');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('falls back to succeeded checkout session when customer state returns 404', async () => {
    const db = createMockDb();
    const uid = 'u_sync_checkout_1';
    const checkoutId = 'eb9e7ace-c7f4-4038-a77c-b4203f525228';
    db.accounts.set(uid, {
      owner_id: uid,
      email: 'sync2@vigill.dev',
      plan: 'free',
      max_devices: 2,
      max_bundles: 100,
      bundle_count: 0,
      polar_customer_id: '',
      polar_subscription_id: '',
      subscription_status: 'free',
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes(`/v1/customers/external/${uid}/state`)) {
        return new Response('not found', { status: 404 });
      }
      if (String(url).includes(`/v1/checkouts/${checkoutId}`)) {
        return Response.json({
          id: checkoutId,
          status: 'succeeded',
          created_at: new Date().toISOString(),
          external_customer_id: uid,
          customer_id: 'cus_chk_1',
          subscription_id: 'sub_chk_1',
          product_id: PRO_YEARLY_ID,
          metadata: { uid, plan: 'pro', interval: 'yearly' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    try {
      const res = await worker.fetch(
        makeSyncRequest(uid, 'sync2@vigill.dev', { checkoutId }),
        makeSyncEnv(db),
        {}
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.synced, true);
      assert.equal(data.source, 'checkout');
      assert.equal(data.plan, 'pro');
      assert.equal(db.accounts.get(uid).plan, 'pro');
      assert.equal(db.accounts.get(uid).polar_customer_id, 'cus_chk_1');
      assert.equal(db.accounts.get(uid).polar_subscription_id, 'sub_chk_1');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('rejects a checkout fallback whose external_customer_id belongs to another user', async () => {
    const db = createMockDb();
    const uid = 'u_sync_attacker';
    const checkoutId = '11111111-2222-3333-4444-555555555555';
    db.accounts.set(uid, {
      owner_id: uid,
      email: 'attacker@vigill.dev',
      plan: 'free',
      max_devices: 2,
      max_bundles: 100,
      bundle_count: 0,
      polar_customer_id: '',
      polar_subscription_id: '',
      subscription_status: 'free',
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes('/state')) {
        return new Response('not found', { status: 404 });
      }
      if (String(url).includes(`/v1/checkouts/${checkoutId}`)) {
        return Response.json({
          id: checkoutId,
          status: 'succeeded',
          external_customer_id: 'u_some_other_user',
          customer_id: 'cus_victim',
          subscription_id: 'sub_victim',
          product_id: PRO_YEARLY_ID,
          metadata: { uid: 'u_some_other_user', plan: 'pro', interval: 'yearly' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    try {
      const res = await worker.fetch(
        makeSyncRequest(uid, 'attacker@vigill.dev', { checkoutId }),
        makeSyncEnv(db),
        {}
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.synced, false);
      assert.equal(data.plan, 'free');
      assert.equal(db.accounts.get(uid).plan, 'free');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
