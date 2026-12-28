import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import worker from '../worker/index.js';
import { createTestCtx, createTestEnv, jsonReq } from './helpers/sqlite-d1.mjs';

const PRO = 'prod_pro_monthly';
const PLUS = 'prod_plus_monthly';
const SECRET = 'polar_whs_test_secret';
const CHECKOUT = '11111111-2222-3333-4444-555555555555';
const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();

describe('billing follows what was actually paid for', () => {
  let env;
  let ctx;
  let user;
  let realFetch;
  let polar;

  beforeEach(async () => {
    realFetch = globalThis.fetch;
    polar = { state: null, stateStatus: 200, checkout: null, cancelStatus: 200, cancelBody: {}, cancelled: [] };
    globalThis.fetch = async (url, init) => {
      const s = String(url);
      if (s.includes('/state')) return Response.json(polar.state ?? {}, { status: polar.stateStatus });
      if (s.includes('/v1/checkouts/')) return Response.json(polar.checkout ?? {}, { status: polar.checkout ? 200 : 404 });
      if (s.includes('/v1/subscriptions/') && init?.method === 'DELETE') {
        polar.cancelled.push(s.split('/').pop());
        return Response.json(polar.cancelBody, { status: polar.cancelStatus });
      }
      return Response.json({ id: 'ok' });
    };
    env = createTestEnv({
      POLAR_ACCESS_TOKEN: 'polar_test',
      POLAR_WEBHOOK_SECRET: SECRET,
      POLAR_PRODUCT_PRO_MONTHLY: PRO,
      POLAR_PRODUCT_PLUS_MONTHLY: PLUS,
    });
    ctx = createTestCtx();
    const res = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/register', {
        method: 'POST',
        body: { email: 'payer@example.com', password: 'password123', acceptedTerms: true },
      }),
      env,
      ctx
    );
    user = await res.json();
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(user.uid);
    user.auth = { Authorization: `Bearer ${user.idToken}` };
    await worker.fetch(jsonReq('https://vigill.dev/api/v1/billing/status', { headers: user.auth }), env, ctx);
  });

  afterEach(async () => {
    await ctx.flush();
    globalThis.fetch = realFetch;
  });

  const account = () => env.DB.sqlite.prepare('SELECT * FROM accounts WHERE owner_id = ?1').get(user.uid);
  const setAccount = (plan, customer, subscription, status) =>
    env.DB.sqlite
      .prepare(
        'UPDATE accounts SET plan = ?1, polar_customer_id = ?2, polar_subscription_id = ?3, subscription_status = ?4 WHERE owner_id = ?5'
      )
      .run(plan, customer, subscription, status, user.uid);

  async function sync(body = {}) {
    const res = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/billing/sync', { method: 'POST', headers: user.auth, body }),
      env,
      ctx
    );
    assert.equal(res.status, 200);
    return res.json();
  }

  async function webhook(type, data) {
    const body = JSON.stringify({ type, data });
    const id = `msg_${Math.random().toString(36).slice(2)}`;
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', SECRET).update(`${id}.${ts}.${body}`).digest('base64');
    const res = await worker.fetch(
      new Request('https://vigill.dev/api/v1/webhooks/polar', {
        method: 'POST',
        headers: { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` },
        body,
      }),
      env,
      ctx
    );
    assert.equal(res.status, 202);
  }

  const paidCheckout = (createdAt) => ({
    id: CHECKOUT,
    status: 'succeeded',
    created_at: createdAt,
    external_customer_id: user.uid,
    customer_id: 'cus_1',
    subscription_id: null,
    product_id: PRO,
    metadata: { uid: user.uid, plan: 'pro' },
  });

  it('uses the product, not the plan name saved at checkout, after a plan switch', async () => {
    polar.state = {
      id: 'cus_1',
      active_subscriptions: [{ id: 'sub_1', status: 'active', product_id: PRO, metadata: { plan: 'plus' } }],
    };
    assert.equal((await sync()).plan, 'pro');

    await webhook('subscription.updated', {
      id: 'sub_1',
      status: 'active',
      customer_id: 'cus_1',
      product_id: PLUS,
      metadata: { uid: user.uid, plan: 'pro' },
    });
    assert.equal(account().plan, 'plus');
  });

  it('does not restore a cancelled plan from an old checkout', async () => {
    setAccount('free', 'cus_1', null, 'revoked');
    polar.state = { id: 'cus_1', active_subscriptions: [] };
    polar.checkout = paidCheckout(minutesAgo(60 * 24 * 40));
    await sync({ checkoutId: CHECKOUT });
    assert.equal(account().plan, 'free');
  });

  it('does not restore a plan that was revoked after a recent checkout', async () => {
    setAccount('pro', 'cus_1', 'sub_1', 'active');
    polar.checkout = paidCheckout(minutesAgo(20));
    await webhook('subscription.revoked', { id: 'sub_1', status: 'canceled', customer_id: 'cus_1', product_id: PRO });
    polar.state = { id: 'cus_1', active_subscriptions: [] };
    await sync({ checkoutId: CHECKOUT });
    assert.equal(account().plan, 'free');
  });

  it('still downgrades an ended plan when an old checkout id is sent along', async () => {
    setAccount('pro', 'cus_1', 'sub_1', 'active');
    polar.state = { id: 'cus_1', active_subscriptions: [] };
    polar.checkout = paidCheckout(minutesAgo(60 * 24 * 40));
    await sync({ checkoutId: CHECKOUT });
    assert.equal(account().plan, 'free');
  });

  it('still activates a checkout that was just paid before Polar lists the subscription', async () => {
    polar.state = { id: 'cus_1', active_subscriptions: [] };
    polar.checkout = paidCheckout(minutesAgo(2));
    await sync({ checkoutId: CHECKOUT });
    assert.equal(account().plan, 'pro');
  });

  it('does not report success to a returning customer whose new payment is still settling', async () => {
    setAccount('free', 'cus_1', null, 'revoked');
    polar.state = { id: 'cus_1', active_subscriptions: [] };
    polar.checkout = { ...paidCheckout(minutesAgo(0)), status: 'confirmed' };
    assert.equal((await sync({ checkoutId: CHECKOUT })).synced, false);
  });

  it('ignores the end of an older subscription after the customer moved to a new one', async () => {
    setAccount('plus', 'cus_1', 'sub_new', 'active');
    const old = { id: 'sub_old', status: 'canceled', customer_id: 'cus_1', product_id: PRO };
    await webhook('subscription.canceled', old);
    assert.equal(account().subscription_status, 'active');
    await webhook('subscription.updated', old);
    assert.equal(account().subscription_status, 'active');
    await webhook('subscription.revoked', old);
    assert.equal(account().plan, 'plus');

    await webhook('subscription.revoked', { ...old, id: 'sub_new' });
    assert.equal(account().plan, 'free');
  });

  const deleteAccount = () =>
    worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: user.auth,
        body: { confirm: 'DELETE', password: 'password123' },
      }),
      env,
      ctx
    );

  it('keeps the account when its subscription could not be cancelled', async () => {
    setAccount('pro', 'cus_1', 'sub_1', 'active');
    polar.state = { id: 'cus_1', active_subscriptions: [{ id: 'sub_1', status: 'active', product_id: PRO }] };
    polar.cancelStatus = 500;
    const res = await deleteAccount();
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'billing_cancel_failed');
    assert.equal(account().plan, 'pro');
  });

  it('keeps the account when Polar cannot say whether anything is still billing', async () => {
    setAccount('pro', 'cus_1', null, 'active');
    polar.stateStatus = 503;
    assert.equal((await deleteAccount()).status, 502);
    assert.ok(account());
  });

  it('deletes the account when the subscription had already ended', async () => {
    setAccount('pro', 'cus_1', 'sub_1', 'active');
    polar.state = { id: 'cus_1', active_subscriptions: [] };
    polar.cancelStatus = 403;
    polar.cancelBody = { error: 'AlreadyCanceledSubscription' };
    assert.equal((await deleteAccount()).status, 200);
    assert.deepEqual(polar.cancelled, ['sub_1']);
    assert.equal(account(), undefined);
  });

  it('never removes live notes when an older page asks to keep only the newest', async () => {
    const add = env.DB.sqlite.prepare(
      `INSERT INTO brain_files (owner_id, file_id, device_id, version, algorithm, nonce_hex, ciphertext_hex, content_hash, updated_at, deleted, signer_pubkey_hex, signature_hex, seq, created_at)
       VALUES (?1, ?2, 'd', 1, 'xchacha20poly1305', '', '', '', '', 0, '', '', ?3, '')`
    );
    for (let i = 1; i <= 3; i++) add.run(user.uid, String(i).repeat(32), i);
    const res = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', { method: 'POST', headers: user.auth, body: { keepLatest: 1 } }),
      env,
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal((await res.json()).remaining, 3);
  });
});
