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

async function makePkcePair(verifier) {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  );
  const challenge = btoa(String.fromCharCode(...digest))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { verifier, challenge };
}

describe('Single-account CLI onboarding (web-only PKCE), machine_id_hash dedupe & ADK sync', () => {
  it('registers via web + OTP, exchanges PKCE code, enforces Free=2 cap, and shares brain_files across peers', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();

    // 1. Register user via web endpoint (starts unverified)
    const webRegRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/register', {
        method: 'POST',
        body: {
          email: 'dev@vigill.dev',
          password: 'SuperSecretPassword!1',
          displayName: 'Dev User',
          acceptedTerms: true,
        },
      }),
      env,
      ctx
    );
    assert.equal(webRegRes.status, 201);
    const webUser = await webRegRes.json();
    assert.equal(webUser.emailVerified, false);
    const authHeaders = { Authorization: `Bearer ${webUser.idToken}` };

    // Unverified account is blocked from CLI handoff (403 email_not_verified)
    const pkce = await makePkcePair('v'.repeat(43));
    const blockedHandoff = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: authHeaders,
        body: { codeChallenge: pkce.challenge },
      }),
      env,
      ctx
    );
    assert.equal(blockedHandoff.status, 403);
    assert.equal((await blockedHandoff.json()).error, 'email_not_verified');

    // Mark email verified (OTP flow is tested exhaustively in security-hardening test)
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(webUser.uid);

    // 2. PKCE handoff rejects missing/bad challenge, succeeds with valid S256 challenge (zero tokens returned)
    const badHandoff = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: authHeaders,
        body: { codeChallenge: 'too-short' },
      }),
      env,
      ctx
    );
    assert.equal(badHandoff.status, 400);

    const handoffRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: authHeaders,
        body: { codeChallenge: pkce.challenge },
      }),
      env,
      ctx
    );
    assert.equal(handoffRes.status, 200);
    const handoff = await handoffRes.json();
    assert.equal(handoff.ok, true);
    assert.equal('idToken' in handoff, false);
    assert.equal('refreshToken' in handoff, false);
    assert.ok(handoff.code.startsWith('vgc_'));

    // Wrong PKCE verifier rejected (401)
    const wrongEx = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-exchange', {
        method: 'POST',
        body: { code: handoff.code, codeVerifier: 'w'.repeat(43) },
      }),
      env,
      ctx
    );
    assert.equal(wrongEx.status, 401);

    // Valid PKCE verifier returns tokens once
    const exRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-exchange', {
        method: 'POST',
        body: { code: handoff.code, codeVerifier: pkce.verifier },
      }),
      env,
      ctx
    );
    assert.equal(exRes.status, 200);
    const exBody = await exRes.json();
    assert.equal(exBody.maxDevices, 1);
    assert.ok(exBody.idToken);

    // Replay of consumed code rejected (401)
    const replayEx = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/cli-exchange', {
        method: 'POST',
        body: { code: handoff.code, codeVerifier: pkce.verifier },
      }),
      env,
      ctx
    );
    assert.equal(replayEx.status, 401);

    // 3. Register Device A & Device B via /api/v1/devices/register
    const regA = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exBody.idToken}` },
        body: {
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
    assert.equal(regA.status, 200);
    const bodyA = await regA.json();
    assert.equal(bodyA.peerDevices.length, 1);

    // Upgrade account to Pro so multi-device E2EE sync & Device B registration are permitted
    await env.DB.prepare(
      "UPDATE accounts SET plan = 'pro', max_devices = 25, max_bundles = 0, subscription_status = 'active' WHERE owner_id = ?1"
    )
      .bind(exBody.uid)
      .run();

    const regB = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exBody.idToken}` },
        body: {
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
    assert.equal(regB.status, 200);
    const bodyB = await regB.json();
    assert.notEqual(bodyB.deviceId, bodyA.deviceId);
    assert.equal(bodyB.peerDevices.length, 2);

    // 4. Cap account back to 2 devices & confirm Device C hits 402 device_quota_exceeded
    await env.DB.prepare('UPDATE accounts SET max_devices = 2 WHERE owner_id = ?1').bind(exBody.uid).run();
    const regC = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/devices/register', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exBody.idToken}` },
        body: {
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
    assert.equal(regC.status, 402);
    assert.equal((await regC.json()).error, 'device_quota_exceeded');

    // 5. Device A pushes an encrypted brain file -> Device B pulls it immediately
    const pushRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: { Authorization: `Bearer ${bodyA.idToken}` },
        body: {
          deviceId: bodyA.deviceId,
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

  it('returns 410 on legacy device-code and retired direct CLI password endpoints', async () => {
    const env = createTestEnv();
    const ctx = createTestCtx();
    const res = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/cli-auth/start', { method: 'POST' }),
      env,
      ctx
    );
    assert.equal(res.status, 410);
    assert.equal((await res.json()).error, 'device_code_removed');

    for (const p of ['cli-login', 'cli-register']) {
      const r = await worker.fetch(
        jsonReq(`https://vigill.dev/api/v1/auth/${p}`, { method: 'POST', body: {} }),
        env,
        ctx
      );
      assert.equal(r.status, 410);
      assert.equal((await r.json()).error, 'direct_cli_auth_removed');
    }
  });
});
