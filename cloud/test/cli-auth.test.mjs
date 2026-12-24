import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, jsonReq } from './helpers/sqlite-d1.mjs';

const PQC_ALG = 'ml-kem-768-x25519-xchacha20poly1305';
const FAKE_MLKEM_EK_A = 'a'.repeat(2368);
const FAKE_MLKEM_EK_B = 'b'.repeat(2368);
const FAKE_X25519_A = '1'.repeat(64);
const FAKE_X25519_B = '2'.repeat(64);
const ED_A = '3'.repeat(64);
const ED_B = '4'.repeat(64);
const MACHINE_A = '5'.repeat(64);
const MACHINE_B = '6'.repeat(64);

describe('Single-account CLI onboarding, machine_id_hash dedupe & ADK sync', () => {
  it('registers devices, returns single-account handoff, enforces Free=2 cap, and shares brain_files across peers', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();

    // 1. Register user + Device A with ML-KEM-768 + X25519 + Ed25519 keys
    const regRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-register', {
        method: 'POST',
        body: {
          email: 'dev@vigill.dev',
          password: 'SuperSecretPassword!1',
          displayName: 'Dev User',
          acceptedTerms: true,
          deviceName: 'Laptop A',
          platform: 'linux-x86_64',
          keyFingerprint: '0123456789abcdef',
          machineIdHash: MACHINE_A,
          ed25519PubkeyHex: ED_A,
          pqcAlgorithm: PQC_ALG,
          pqcPubkeyHex: FAKE_MLKEM_EK_A,
          x25519PubkeyHex: FAKE_X25519_A,
        },
      }),
      env,
      ctx
    );
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.maxDevices, 2);
    assert.equal(regBody.peerDevices.length, 1);

    const authHeaders = { Authorization: `Bearer ${regBody.idToken}` };

    // 2. Seamless browser -> CLI handoff returns tokens + device cap (no vaults, no device code)
    const handoffRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: authHeaders,
      }),
      env,
      ctx
    );
    assert.equal(handoffRes.status, 200);
    const handoff = await handoffRes.json();
    assert.equal(handoff.maxDevices, 2);
    assert.equal('vaults' in handoff, false);

    // 3. Register Device B via cli-login (same account, different machineIdHash)
    const loginB = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-login', {
        method: 'POST',
        body: {
          email: 'dev@vigill.dev',
          password: 'SuperSecretPassword!1',
          deviceName: 'Laptop B',
          platform: 'macos-aarch64',
          keyFingerprint: 'fedcba9876543210',
          machineIdHash: MACHINE_B,
          ed25519PubkeyHex: ED_B,
          pqcAlgorithm: PQC_ALG,
          pqcPubkeyHex: FAKE_MLKEM_EK_B,
          x25519PubkeyHex: FAKE_X25519_B,
        },
      }),
      env,
      ctx
    );
    assert.equal(loginB.status, 200);
    const bodyB = await loginB.json();
    assert.notEqual(bodyB.deviceId, regBody.deviceId);
    assert.equal(bodyB.peerDevices.length, 2);

    // 4. Device C on Free plan hits 402 device_quota_exceeded
    const loginC = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-login', {
        method: 'POST',
        body: {
          email: 'dev@vigill.dev',
          password: 'SuperSecretPassword!1',
          deviceName: 'Box C',
          platform: 'linux-x86_64',
          keyFingerprint: 'aaaaaaaaaaaaaaaa',
          machineIdHash: '7'.repeat(64),
          ed25519PubkeyHex: '8'.repeat(64),
        },
      }),
      env,
      ctx
    );
    assert.equal(loginC.status, 402);
    assert.equal((await loginC.json()).error, 'device_quota_exceeded');

    // 5. Device A pushes an encrypted brain file -> Device B pulls it immediately
    const pushRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: authHeaders,
        body: {
          deviceId: regBody.deviceId,
          files: [
            {
              fileId: '0'.repeat(32),
              version: 1,
              algorithm: 'xchacha20poly1305',
              nonceHex: 'a'.repeat(48),
              ciphertextHex: 'deadbeef',
              contentHash: 'c'.repeat(64),
              updatedAt: new Date().toISOString(),
              deleted: false,
              signerPubkeyHex: ED_A,
              signatureHex: 'f'.repeat(128),
            },
          ],
        },
      }),
      env,
      ctx
    );
    assert.equal(pushRes.status, 200);

    const pullB = await (
      await worker.fetch(
        jsonReq(`https://vigill.dev/api/v1/sync/pull?since=0&deviceId=${bodyB.deviceId}`, {
          headers: { Authorization: `Bearer ${bodyB.idToken}` },
        }),
        env,
        ctx
      )
    ).json();
    assert.equal(pullB.files.length, 1);
    assert.equal(pullB.files[0].fileId, '0'.repeat(32));
    assert.equal(pullB.files[0].signerPubkeyHex, ED_A);
    await ctx.flush();
  });

  it('returns 410 device_code_removed on legacy device-code endpoints', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();
    const res = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/cli-auth/start', { method: 'POST' }),
      env,
      ctx
    );
    assert.equal(res.status, 410);
    assert.equal((await res.json()).error, 'device_code_removed');
  });
});
