import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, jsonReq } from './helpers/sqlite-d1.mjs';

const PQC_EK_A = 'a'.repeat(2368);
const PQC_EK_B = 'b'.repeat(2368);
const X25519_A = '1'.repeat(64);
const X25519_B = '2'.repeat(64);
const ED_PUB_A = '3'.repeat(64);
const ED_PUB_B = '4'.repeat(64);
const SIG_128 = '5'.repeat(128);
const MACHINE_A = '6'.repeat(64);
const MACHINE_B = '7'.repeat(64);
const FP_1 = '0123456789abcdef';
const FP_2 = 'fedcba9876543210';
const FP_3 = 'aaaaaaaaaaaaaaaa';
const NONCE_48 = '2'.repeat(48);
const FILE_ID_1 = 'a'.repeat(32);
const FILE_ID_2 = 'b'.repeat(32);
const FILE_ID_3 = 'c'.repeat(32);
const HASH_1 = 'd'.repeat(64);
const HASH_2 = 'e'.repeat(64);

function makeBrainFile(fileId, overrides = {}) {
  return {
    fileId,
    version: 1,
    algorithm: 'xchacha20poly1305',
    nonceHex: NONCE_48,
    ciphertextHex: 'deadbeefcafebabe',
    contentHash: HASH_1,
    updatedAt: new Date().toISOString(),
    deleted: false,
    signerPubkeyHex: ED_PUB_A,
    signatureHex: SIG_128,
    ...overrides,
  };
}

async function setupUser(env, ctx, email = 'dev@example.com') {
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

describe('single-account devices, ADK wrapping & opaque brain_files relay', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('deduplicates reinstalls by machine_id_hash, clears wrapped_adk on PQC rotation, enforces ADK backup rules & removes personal vaults', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();
    const u = await setupUser(env, ctx);

    // Personal vault routes are gone (404)
    const oldVaults = await worker.fetch(jsonReq('https://vigill.dev/api/v1/vaults', { headers: u.auth }), env, ctx);
    assert.equal(oldVaults.status, 404);

    // Register Device A with machine_id_hash + PQC keys
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: u.auth,
        body: {
          deviceName: 'Laptop A',
          platform: 'linux-x86_64',
          keyFingerprint: FP_1,
          machineIdHash: MACHINE_A,
          ed25519PubkeyHex: ED_PUB_A,
          pqcPubkeyHex: PQC_EK_A,
          x25519PubkeyHex: X25519_A,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const devA1 = await r.json();
    assert.equal(devA1.maxDevices, 1);
    assert.equal(devA1.peerDevices.length, 1);
    assert.equal(devA1.peerDevices[0].needsAdkWrap, true);

    // PUT /api/v1/account/adk stores recovery/password envelopes + selfWrappedAdkJson
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account/adk', {
        method: 'PUT',
        headers: u.auth,
        body: {
          recoveryAdkJson: '{"ct":"rec1"}',
          passwordAdkJson: '{"ct":"pw1"}',
          deviceId: devA1.deviceId,
          selfWrappedAdkJson: '{"ct":"wrapA"}',
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Overwriting existing ADK without force: true is rejected (409)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account/adk', {
        method: 'PUT',
        headers: u.auth,
        body: { recoveryAdkJson: '{"ct":"different"}' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 409);

    // Reinstalling same physical machine (same machineIdHash, NEW keyFingerprint & PQC key)
    // reuses devA1.deviceId in place and clears wrapped_adk_json!
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: u.auth,
        body: {
          deviceName: 'Laptop A Reinstalled',
          platform: 'linux-x86_64',
          keyFingerprint: FP_2,
          machineIdHash: MACHINE_A,
          ed25519PubkeyHex: ED_PUB_B,
          pqcPubkeyHex: PQC_EK_B,
          x25519PubkeyHex: X25519_B,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const devA2 = await r.json();
    assert.equal(devA2.deviceId, devA1.deviceId);
    assert.equal(devA2.wrappedAdkJson, '');

    // Re-wrap device via POST /api/v1/devices/:id/wrap-adk
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${devA1.deviceId}/wrap-adk`, {
        method: 'POST',
        headers: u.auth,
        body: { wrappedAdkJson: '{"ct":"wrapA2"}' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Upgrade to Pro before testing sync push & force-reset ADK wipe
    await env.DB.prepare(
      "UPDATE accounts SET plan = 'pro', max_devices = 25, max_bundles = 0, subscription_status = 'active' WHERE owner_id = ?1"
    )
      .bind(u.uid)
      .run();

    // Force-reset ADK wipes brain_files & clears device wrapped_adk_json
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: devA1.deviceId, files: [makeBrainFile(FILE_ID_1)] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account/adk', {
        method: 'PUT',
        headers: u.auth,
        body: { force: true, recoveryAdkJson: '{"ct":"recNew"}' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    const fileCnt = env.DB.sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM brain_files WHERE owner_id = ?1')
      .get(u.uid);
    assert.equal(fileCnt.cnt, 0);
    const devRow = env.DB.sqlite
      .prepare('SELECT wrapped_adk_json FROM devices WHERE id = ?1')
      .get(devA1.deviceId);
    assert.equal(devRow.wrapped_adk_json, '');

    // Seamless PKCE cli-handoff returns one-time code with NO tokens or vaults key
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: u.auth,
        body: { codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const handoff = await r.json();
    assert.equal(handoff.ok, true);
    assert.ok(handoff.code.startsWith('vgc_'));
    assert.equal('idToken' in handoff, false);
    assert.equal('vaults' in handoff, false);
    await ctx.flush();
  });

  it('covers devices CRUD, heartbeat telemetry, quotas (Free=1, Pro=2), revoke & delete', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();
    const u = await setupUser(env, ctx);

    // Create 1 device (Free max = 1, local-only)
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box 1', platform: 'linux-x86_64', keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const d1 = await r.json();

    // Second device on Free hits quota (402)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box 2', platform: 'linux-aarch64', keyFingerprint: FP_2 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Raise cap to 2 (paid tier) to test multi-device CRUD & third-device quota
    await env.DB.prepare("UPDATE accounts SET plan = 'pro', max_devices = 2, max_bundles = 0 WHERE owner_id = ?1")
      .bind(u.uid)
      .run();

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box 2', platform: 'linux-aarch64', keyFingerprint: FP_2 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const d2 = await r.json();

    // Third device hits quota (402)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box 3', platform: 'linux-x86_64', keyFingerprint: FP_3 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Heartbeat telemetry
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}/heartbeat`, {
        method: 'POST',
        headers: u.auth,
        body: { cliVersion: '0.3.0', daemonRunning: true, harnesses: ['codex'] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Revoke d1 -> heartbeat rejected with 403
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}`, {
        method: 'PATCH',
        headers: u.auth,
        body: { status: 'revoked', name: 'Renamed Box 1' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}/heartbeat`, {
        method: 'POST',
        headers: u.auth,
        body: {},
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Delete d2 (uninstall flow) frees slot immediately
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d2.id}`, { method: 'DELETE', headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Reactivate d1 succeeds
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}`, {
        method: 'PATCH',
        headers: u.auth,
        body: { status: 'active' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    await ctx.flush();
  });

  it('covers opaque brain_files push/pull, upsert, quota, compact tombstones, wipe & workspace summary', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();
    const u = await setupUser(env, ctx);

    const devRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: u.auth,
        body: {
          deviceName: 'Dev',
          platform: 'linux-x86_64',
          keyFingerprint: FP_1,
          machineIdHash: MACHINE_B,
          ed25519PubkeyHex: ED_PUB_A,
          pqcPubkeyHex: PQC_EK_A,
          x25519PubkeyHex: X25519_A,
        },
      }),
      env,
      ctx
    );
    const dev = await devRes.json();

    // Free Starter plan blocks cloud sync push/pull with 402 cloud_sync_requires_pro
    let freePush = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: dev.deviceId, files: [makeBrainFile(FILE_ID_1)] },
      }),
      env,
      ctx
    );
    assert.equal(freePush.status, 402);
    assert.equal((await freePush.json()).error, 'cloud_sync_requires_pro');

    let freePull = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/sync/pull?deviceId=${dev.deviceId}&since=0`, { headers: u.auth }),
      env,
      ctx
    );
    assert.equal(freePull.status, 402);
    assert.equal((await freePull.json()).error, 'cloud_sync_requires_pro');

    // Upgrade account to Pro to test opaque brain_files E2EE relay
    await env.DB.prepare(
      "UPDATE accounts SET plan = 'pro', max_devices = 25, max_bundles = 0, subscription_status = 'active' WHERE owner_id = ?1"
    )
      .bind(u.uid)
      .run();

    // Non-opaque fileId rejected (400)
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: dev.deviceId, files: [makeBrainFile('decisions/my-note.md')] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Push 2 brain files + 1 tombstone
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: {
          deviceId: dev.deviceId,
          files: [
            makeBrainFile(FILE_ID_1),
            makeBrainFile(FILE_ID_2, { contentHash: HASH_2 }),
            makeBrainFile(FILE_ID_3, { deleted: true }),
          ],
          telemetry: { activeCapsules: 2, deadEndsCount: 1 },
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const pushed = await r.json();
    assert.equal(pushed.pushed, 3);
    assert.ok(pushed.latestSeq > 0);

    // Upserting existing FILE_ID_1 does not increase bundle_count
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: dev.deviceId, files: [makeBrainFile(FILE_ID_1, { contentHash: HASH_2 })] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Pull with limit
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/sync/pull?deviceId=${dev.deviceId}&since=0&limit=2`, {
        headers: u.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const pulled = await r.json();
    assert.equal(pulled.files.length, 2);
    assert.equal(pulled.hasMore, true);
    assert.equal(pulled.peerDevices.length, 1);

    // Compact removes deleted tombstones (FILE_ID_3)
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', { method: 'POST', headers: u.auth, body: {} }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const comp = await r.json();
    assert.equal(comp.deleted, 1);
    assert.equal(comp.remaining, 2);

    // Bundle quota exceeded on new fileId
    env.DB.sqlite.prepare('UPDATE accounts SET max_bundles = 2 WHERE owner_id = ?1').run(u.uid);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: dev.deviceId, files: [makeBrainFile('f'.repeat(32))] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Workspace snapshot exposes enriched delta summaries + dreamSummary
    const nowIso = new Date().toISOString();
    const monthKey = nowIso.slice(0, 7);
    env.DB.sqlite
      .prepare(
        `INSERT INTO dream_runs (id, owner_id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at)
         VALUES ('dr_real_1', ?1, 'managed', 'llama', 12, 4, 2, 3, 500, 300, 0, ?2, ?3)`
      )
      .run(u.uid, monthKey, nowIso);
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/workspace', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    const ws = await r.json();
    assert.equal(ws.deltas.length, 2);
    assert.equal(ws.deltas[0].keyFingerprint, FP_1);
    assert.equal(ws.deltas[0].eventCount, 1);
    assert.equal('vaults' in ws, false);
    assert.deepEqual(ws.dreamSummary, {
      totalRuns: 1,
      merged: 4,
      contradictionsResolved: 2,
      staleArchived: 3,
    });

    // Wipe requires WIPE
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/wipe', { method: 'POST', headers: u.auth, body: { confirm: 'no' } }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/wipe', {
        method: 'POST',
        headers: u.auth,
        body: { confirm: 'WIPE', resetKey: true },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).deleted, 2);

    // Revoked device rejected on push & pull
    await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${dev.deviceId}`, {
        method: 'PATCH',
        headers: u.auth,
        body: { status: 'revoked' },
      }),
      env,
      ctx
    );
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: dev.deviceId, files: [makeBrainFile(FILE_ID_1)] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/sync/pull?deviceId=${dev.deviceId}`, { headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 403);
    await ctx.flush();
  });
});
