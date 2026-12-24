import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, jsonReq } from './helpers/sqlite-d1.mjs';

const PQC_EK = 'a'.repeat(2368);
const X25519_KEY = '1'.repeat(64);
const FP_1 = '0123456789abcdef';
const FP_2 = 'fedcba9876543210';
const FP_3 = 'aaaaaaaaaaaaaaaa';
const NONCE_48 = '2'.repeat(48);
const DIGEST_1 = '3'.repeat(64);
const DIGEST_2 = '4'.repeat(64);
const DIGEST_3 = '5'.repeat(64);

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
  return { ...data, auth: { Authorization: `Bearer ${data.idToken}` } };
}

describe('worker vaults, devices & sync relay', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('covers vaults CRUD, quota enforcement, and device attach validation', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();
    const u = await setupUser(env, ctx);

    // GET /vaults creates default Personal vault
    let r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/vaults', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    const vList = await r.json();
    assert.equal(vList.vaults.length, 1);
    const defaultVaultId = vList.vaults[0].vaultId;

    // Empty name
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/vaults', {
        method: 'POST',
        headers: u.auth,
        body: { name: '   ' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Free plan capped at 1 vault
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/vaults', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Work' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Upgrade to pro
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 10, max_bundles = 5000 WHERE owner_id = ?1")
      .run(u.uid);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/vaults', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Work Vault' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const workVault = (await r.json()).vault;

    // Attach to nonexistent vault
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/vaults/vlt_missing/attach', {
        method: 'POST',
        headers: u.auth,
        body: { keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // Attach invalid fingerprint / pqc / x25519
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/vaults/${workVault.vaultId}/attach`, {
        method: 'POST',
        headers: u.auth,
        body: { keyFingerprint: 'bad' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/vaults/${workVault.vaultId}/attach`, {
        method: 'POST',
        headers: u.auth,
        body: { keyFingerprint: FP_1, x25519PubkeyHex: 'short' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid attach
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/vaults/${workVault.vaultId}/attach`, {
        method: 'POST',
        headers: u.auth,
        body: {
          deviceName: 'Work Laptop',
          platform: 'macos-aarch64',
          keyFingerprint: FP_1,
          pqcPubkeyHex: PQC_EK,
          x25519PubkeyHex: X25519_KEY,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const attached = await r.json();
    assert.equal(attached.vault.vaultId, workVault.vaultId);
    assert.equal(attached.peerKeys.length, 1);

    // Re-attach same device to default vault (updates binding)
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/vaults/${defaultVaultId}/attach`, {
        method: 'POST',
        headers: u.auth,
        body: { deviceName: 'Work Laptop', platform: 'macos-aarch64', keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Seed a vault delta and device binding on workVault, then test DELETE /api/v1/vaults/:id
    const nowTs = new Date().toISOString();
    env.DB.sqlite
      .prepare(
        `INSERT INTO vault_sync_deltas (doc_id, owner_id, vault_id, device_id, key_fingerprint, version, algorithm, bundle_json, event_count, bundle_digest, seq, created_at)
         VALUES ('vd_1', ?1, ?2, 'dev_x', ?3, 3, 'ml-kem-768-x25519-xchacha20poly1305', '{"version":3}', 2, ?4, 1, ?5)`
      )
      .run(u.uid, workVault.vaultId, FP_1, DIGEST_1, nowTs);
    env.DB.sqlite
      .prepare('UPDATE accounts SET bundle_count = 1 WHERE owner_id = ?1')
      .run(u.uid);

    // Deleting missing vault -> 404
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/vaults/vlt_missing', {
        method: 'DELETE',
        headers: u.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // Deleting secondary vault -> 200 and cleans deltas + recomputes bundle_count
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/vaults/${workVault.vaultId}`, {
        method: 'DELETE',
        headers: u.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const delBody = await r.json();
    assert.equal(delBody.ok, true);
    assert.equal(delBody.deletedVaultId, workVault.vaultId);
    assert.equal(delBody.deletedDeltas, 1);

    const remainingAcct = env.DB.sqlite
      .prepare('SELECT bundle_count FROM accounts WHERE owner_id = ?1')
      .get(u.uid);
    assert.equal(remainingAcct.bundle_count, 0);

    // Deleting the last remaining vault -> 400 cannot_delete_last_vault
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/vaults/${defaultVaultId}`, {
        method: 'DELETE',
        headers: u.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'cannot_delete_last_vault');

    await ctx.flush();
  });

  it('covers devices CRUD, heartbeat telemetry, quotas, revoke & delete', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();
    const u = await setupUser(env, ctx);

    // Validation errors
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: '', platform: 'linux', keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box', platform: '', keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box', platform: 'linux', keyFingerprint: 'bad' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Create 2 devices (Free max = 2)
    r = await worker.fetch(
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

    // Third device hits quota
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

    // Heartbeat missing device
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/dev_missing/heartbeat', {
        method: 'POST',
        headers: u.auth,
        body: {},
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // Heartbeat valid
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}/heartbeat`, {
        method: 'POST',
        headers: u.auth,
        body: { cliVersion: '0.1.2', daemonRunning: true, harnesses: ['codex'] },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // PATCH validations
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}`, {
        method: 'PATCH',
        headers: u.auth,
        body: {},
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}`, {
        method: 'PATCH',
        headers: u.auth,
        body: { status: 'paused' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}`, {
        method: 'PATCH',
        headers: u.auth,
        body: { name: '' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Revoke d1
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

    // Heartbeat on revoked device -> 403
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

    // Fill slot with d3, then re-activating d1 hits quota
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Box 3', platform: 'linux-x86_64', keyFingerprint: FP_3 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d1.id}`, {
        method: 'PATCH',
        headers: u.auth,
        body: { status: 'active' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Delete nonexistent device
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/dev_nope', { method: 'DELETE', headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // Delete d2
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${d2.id}`, { method: 'DELETE', headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // Reactivate d1 now succeeds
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

  it('covers legacy v1 sync push/pull, dedupe, quota, compact, wipe, and revoked device', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test' });
    const ctx = createTestCtx();
    const u = await setupUser(env, ctx);

    const devRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices', {
        method: 'POST',
        headers: u.auth,
        body: { name: 'Dev', platform: 'linux-x86_64', keyFingerprint: FP_1 },
      }),
      env,
      ctx
    );
    const dev = await devRes.json();

    // Invalid bundle
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { bundle: { version: 99 }, bundleDigest: DIGEST_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid legacy v1 push with telemetry
    const v1Bundle = {
      version: 1,
      algorithm: 'xchacha20poly1305',
      key_fingerprint: FP_1,
      nonce_hex: NONCE_48,
      ciphertext_hex: 'aabbccdd',
    };
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: {
          deviceId: dev.id,
          eventCount: 3,
          bundleDigest: DIGEST_1,
          bundle: v1Bundle,
          telemetry: { activeCapsules: 5 },
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).duplicated, false);

    // Duplicate push
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: dev.id, eventCount: 3, bundleDigest: DIGEST_1, bundle: v1Bundle },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).duplicated, true);

    // Second & third bundles
    for (const d of [DIGEST_2, DIGEST_3]) {
      r = await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/sync/push', {
          method: 'POST',
          headers: u.auth,
          body: { deviceId: 'cli', eventCount: 1, bundleDigest: d, bundle: v1Bundle },
        }),
        env,
        ctx
      );
      assert.equal(r.status, 200);
    }

    // Pull with limit
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/sync/pull?deviceId=${dev.id}&since=0&limit=2`, {
        headers: u.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const pulled = await r.json();
    assert.equal(pulled.bundles.length, 2);
    assert.equal(pulled.hasMore, true);

    // Compact validations
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', { method: 'POST', headers: u.auth, body: {} }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', {
        method: 'POST',
        headers: u.auth,
        body: { keepDigest: 'f'.repeat(64) },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    // Compact keepLatest
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', {
        method: 'POST',
        headers: u.auth,
        body: { keepLatest: 2 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).remaining, 2);

    // Compact keepDigest
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/compact', {
        method: 'POST',
        headers: u.auth,
        body: { keepDigest: DIGEST_3 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).remaining, 1);

    // Bundle quota exceeded
    env.DB.sqlite.prepare('UPDATE accounts SET max_bundles = 1 WHERE owner_id = ?1').run(u.uid);
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: u.auth,
        body: { deviceId: 'cli', eventCount: 1, bundleDigest: '6'.repeat(64), bundle: v1Bundle },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // Wipe validation + success
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/wipe', {
        method: 'POST',
        headers: u.auth,
        body: { confirm: 'nope' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/wipe', {
        method: 'POST',
        headers: u.auth,
        body: { confirm: 'WIPE' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).deleted, 1);

    // Revoked device rejected on push & pull
    await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/devices/${dev.id}`, {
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
        body: { deviceId: dev.id, eventCount: 1, bundleDigest: DIGEST_1, bundle: v1Bundle },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/sync/pull?deviceId=${dev.id}`, { headers: u.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // GET /api/v1/workspace includes all-time non-dry-run dreamSummary totals
    const nowIso = new Date().toISOString();
    const monthKey = nowIso.slice(0, 7);
    env.DB.sqlite
      .prepare(
        `INSERT INTO dream_runs (id, owner_id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at)
         VALUES (?1, ?2, 'managed', 'llama', 12, 4, 2, 3, 500, 300, 0, ?3, ?4)`
      )
      .run('dr_real_1', u.uid, monthKey, nowIso);
    env.DB.sqlite
      .prepare(
        `INSERT INTO dream_runs (id, owner_id, mode, model, candidates_seen, synthesized_created, contradictions_resolved, stale_archived, tokens_used, duration_ms, dry_run, month_key, created_at)
         VALUES (?1, ?2, 'managed', 'llama', 4, 9, 9, 9, 100, 100, 1, ?3, ?4)`
      )
      .run('dr_dry_1', u.uid, monthKey, nowIso);
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/workspace', { headers: u.auth }), env, ctx);
    assert.equal(r.status, 200);
    const wsData = await r.json();
    assert.deepEqual(wsData.dreamSummary, {
      totalRuns: 1,
      merged: 4,
      contradictionsResolved: 2,
      staleArchived: 3,
    });

    await ctx.flush();
  });
});
