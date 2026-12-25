import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, jsonReq, hmacSha256Hex } from './helpers/sqlite-d1.mjs';

const ED_KEY_1 = 'a'.repeat(64);
const X_KEY_1 = 'b'.repeat(64);
const FP_1 = '0123456789abcdef';
const ED_KEY_2 = 'c'.repeat(64);
const X_KEY_2 = 'd'.repeat(64);
const FP_2 = 'fedcba9876543210';
const NONCE_48 = '2'.repeat(48);
const DIGEST_1 = '3'.repeat(64);

async function register(env, ctx, email, name = 'User') {
  const res = await worker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email, password: 'password123', displayName: name, acceptedTerms: true },
    }),
    env,
    ctx
  );
  const data = await res.json();
  env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(data.uid);
  return { ...data, auth: { Authorization: `Bearer ${data.idToken}` } };
}

describe('worker orgs, RBAC, team sync & GitHub webhooks', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('covers org creation, validation, details, member invite/update, and RBAC', async () => {
    const env = createTestEnv({ RESEND_API_KEY: 're_test', ENABLE_TEAMS: 'true' });
    const ctx = createTestCtx();
    const owner = await register(env, ctx, 'owner@acme.dev', 'Owner');
    const teammate = await register(env, ctx, 'dev@acme.dev', 'Dev');
    const outsider = await register(env, ctx, 'outsider@evil.dev', 'Out');

    // Free plan cannot create organizations (requires Team plan -> 402)
    let rFree = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/orgs', {
        method: 'POST',
        headers: owner.auth,
        body: { name: 'Free Blocked' },
      }),
      env,
      ctx
    );
    assert.equal(rFree.status, 402);
    assert.equal((await rFree.json()).error, 'team_plan_required');

    // Pro plan also cannot create organizations (requires Team plan -> 402)
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'pro', max_devices = 10, max_bundles = 5000 WHERE owner_id = ?1")
      .run(owner.uid);
    rFree = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/orgs', {
        method: 'POST',
        headers: owner.auth,
        body: { name: 'Pro Blocked' },
      }),
      env,
      ctx
    );
    assert.equal(rFree.status, 402);

    // Upgrade owner to Team plan
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'team', max_devices = 50, max_bundles = 25000 WHERE owner_id = ?1")
      .run(owner.uid);

    // Validation errors on POST /orgs
    for (const bad of [
      { name: '' },
      { name: 'Acme', ed25519PubkeyHex: 'bad' },
      { name: 'Acme', x25519PubkeyHex: 'bad' },
      { name: 'Acme', keyFingerprint: 'bad' },
    ]) {
      const r = await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/orgs', { method: 'POST', headers: owner.auth, body: bad }),
        env,
        ctx
      );
      assert.equal(r.status, 400);
    }

    // Create org
    let r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/orgs', {
        method: 'POST',
        headers: owner.auth,
        body: {
          name: 'Acme Eng',
          ed25519PubkeyHex: ED_KEY_1,
          x25519PubkeyHex: X_KEY_1,
          keyFingerprint: FP_1,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const org = await r.json();

    // GET /orgs
    r = await worker.fetch(jsonReq('https://vigill.dev/api/v1/orgs', { headers: owner.auth }), env, ctx);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).orgs.length, 1);

    // Outsider denied details
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/details`, { headers: outsider.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Invite validations
    for (const bad of [
      { email: 'bad' },
      { email: 'dev@acme.dev', role: 'superadmin' },
      { email: 'dev@acme.dev', ed25519PubkeyHex: 'bad' },
      { email: 'dev@acme.dev', ed25519PubkeyHex: ED_KEY_2, x25519PubkeyHex: 'bad' },
      { email: 'dev@acme.dev', ed25519PubkeyHex: ED_KEY_2, x25519PubkeyHex: X_KEY_2, keyFingerprint: 'bad' },
    ]) {
      r = await worker.fetch(
        jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members`, {
          method: 'POST',
          headers: owner.auth,
          body: bad,
        }),
        env,
        ctx
      );
      assert.equal(r.status, 400);
    }

    // Outsider cannot invite
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members`, {
        method: 'POST',
        headers: outsider.auth,
        body: { email: 'x@acme.dev' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Valid invite with keys (note: orgs query uses `id` vs `org_id` in worker; check response status)
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members`, {
        method: 'POST',
        headers: owner.auth,
        body: {
          email: 'dev@acme.dev',
          displayName: 'Dev',
          role: 'admin',
          ed25519PubkeyHex: ED_KEY_2,
          x25519PubkeyHex: X_KEY_2,
          keyFingerprint: FP_2,
        },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const member = await r.json();
    assert.equal(member.status, 'active');

    // Invite pending keys (no user + no keys)
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members`, {
        method: 'POST',
        headers: owner.auth,
        body: { email: 'pending@acme.dev', role: 'member' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const pendingMember = await r.json();
    assert.equal(pendingMember.status, 'pending_keys');

    // PATCH pending member to active fails without keys
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/${pendingMember.id}`, {
        method: 'PATCH',
        headers: owner.auth,
        body: { status: 'active' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Admin cannot modify another admin
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/${member.id}`, {
        method: 'PATCH',
        headers: teammate.auth,
        body: { status: 'revoked' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Cannot modify owner
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/${org.orgId}_${owner.uid}`, {
        method: 'PATCH',
        headers: owner.auth,
        body: { status: 'revoked' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Member not found / invalid status / invalid role
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/missing`, {
        method: 'PATCH',
        headers: owner.auth,
        body: { status: 'revoked' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/${member.id}`, {
        method: 'PATCH',
        headers: owner.auth,
        body: { status: 'weird' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/${member.id}`, {
        method: 'PATCH',
        headers: owner.auth,
        body: { role: 'god' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // Valid PATCH
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/members/${member.id}`, {
        method: 'PATCH',
        headers: owner.auth,
        body: { status: 'active', role: 'member' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);

    // GET details as owner
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/details`, { headers: owner.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const details = await r.json();
    assert.ok(details.members.length >= 3);
    assert.ok(details.auditEvents.length >= 2);
    await ctx.flush();
  });

  it('covers repo vaults, team E2EE v2 sync, test-webhook, and GitHub webhook events', async () => {
    const env = createTestEnv({ ENABLE_TEAMS: 'true' });
    const ctx = createTestCtx();
    const owner = await register(env, ctx, 'lead@acme.dev', 'Lead');
    const outsider = await register(env, ctx, 'no@acme.dev', 'No');
    env.DB.sqlite
      .prepare("UPDATE accounts SET plan = 'team', max_devices = 50, max_bundles = 25000 WHERE owner_id = ?1")
      .run(owner.uid);

    const org = await (
      await worker.fetch(
        jsonReq('https://vigill.dev/api/v1/orgs', {
          method: 'POST',
          headers: owner.auth,
          body: {
            name: 'Sync Org',
            ed25519PubkeyHex: ED_KEY_1,
            x25519PubkeyHex: X_KEY_1,
            keyFingerprint: FP_1,
          },
        }),
        env,
        ctx
      )
    ).json();

    // Invalid repo slug & unauthorized
    let r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults`, {
        method: 'POST',
        headers: owner.auth,
        body: { repoSlug: 'invalid-slug' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults`, {
        method: 'POST',
        headers: outsider.auth,
        body: { repoSlug: 'acme/api' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    // Create repo vault
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults`, {
        method: 'POST',
        headers: owner.auth,
        body: { repoSlug: 'acme/api' },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);
    const vault = await r.json();

    // Test webhook (missing vault, outsider, valid)
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/v_missing/test-webhook`, {
        method: 'POST',
        headers: owner.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/test-webhook`, {
        method: 'POST',
        headers: outsider.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/test-webhook`, {
        method: 'POST',
        headers: owner.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);

    // Team sync invalid bundle & valid v2 push + duplicate + pull
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/sync`, {
        method: 'POST',
        headers: outsider.auth,
        body: {},
      }),
      env,
      ctx
    );
    assert.equal(r.status, 403);

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/sync`, {
        method: 'POST',
        headers: owner.auth,
        body: { bundle: { version: 1 }, bundleDigest: DIGEST_1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 400);

    // DELETE org repo vault: outsider -> 403, missing -> 404, owner -> 200 + audit event
    let delOrgRes = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}`, {
        method: 'DELETE',
        headers: outsider.auth,
      }),
      env,
      ctx
    );
    assert.equal(delOrgRes.status, 403);

    delOrgRes = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/v_missing`, {
        method: 'DELETE',
        headers: owner.auth,
      }),
      env,
      ctx
    );
    assert.equal(delOrgRes.status, 404);

    // Create a second throwaway vault and delete it so the rest of the test keeps `vault`
    const tmpVaultRes = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults`, {
        method: 'POST',
        headers: owner.auth,
        body: { repoSlug: 'acme/temp-delete' },
      }),
      env,
      ctx
    );
    assert.equal(tmpVaultRes.status, 201);
    const tmpVault = await tmpVaultRes.json();

    delOrgRes = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${tmpVault.id}`, {
        method: 'DELETE',
        headers: owner.auth,
      }),
      env,
      ctx
    );
    assert.equal(delOrgRes.status, 200);
    assert.equal((await delOrgRes.json()).deletedVaultId, tmpVault.id);
    const auditRow = env.DB.sqlite
      .prepare("SELECT action, target FROM org_audit_events WHERE org_id = ?1 AND action = 'vault_deleted'")
      .get(org.orgId);
    assert.equal(auditRow?.target, 'acme/temp-delete');

    const v2Bundle = {
      version: 2,
      algorithm: 'x25519-xchacha20poly1305',
      sender_fingerprint: FP_1,
      nonce_hex: NONCE_48,
      ciphertext_hex: 'deadbeef',
      recipients: [
        {
          recipient_fingerprint: FP_1,
          ephemeral_x25519_pubkey_hex: X_KEY_1,
          nonce_hex: NONCE_48,
          wrapped_dek_hex: 'e'.repeat(96),
        },
      ],
    };

    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/sync`, {
        method: 'POST',
        headers: owner.auth,
        body: { bundle: v2Bundle, bundleDigest: DIGEST_1, eventCount: 4 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 201);

    // Duplicate
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/sync`, {
        method: 'POST',
        headers: owner.auth,
        body: { bundle: v2Bundle, bundleDigest: DIGEST_1, eventCount: 4 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).duplicate, true);

    // Pull
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/sync?since=0&limit=10`, {
        headers: owner.auth,
      }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const pulled = await r.json();
    assert.equal(pulled.bundles.length, 1);

    // Team bundle quota
    env.DB.sqlite.prepare('UPDATE accounts SET max_bundles = 1 WHERE owner_id = ?1').run(owner.uid);
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/vaults/${vault.id}/sync`, {
        method: 'POST',
        headers: owner.auth,
        body: { bundle: v2Bundle, bundleDigest: '9'.repeat(64), eventCount: 1 },
      }),
      env,
      ctx
    );
    assert.equal(r.status, 402);

    // GitHub webhooks: missing vault, bad sig, ping, pr_merged, workflow failure, ignored
    r = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/webhooks/github/v_nope', { method: 'POST', body: '{}' }),
      env,
      ctx
    );
    assert.equal(r.status, 404);

    const ghSend = async (event, payload, badSig = false) => {
      const raw = JSON.stringify(payload);
      const sig = badSig ? 'sha256=bad' : `sha256=${await hmacSha256Hex(vault.webhookSecret, raw)}`;
      return worker.fetch(
        new Request(`https://vigill.dev/api/v1/webhooks/github/${vault.id}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-GitHub-Event': event,
            'X-Hub-Signature-256': sig,
          },
          body: raw,
        }),
        env,
        ctx
      );
    };

    assert.equal((await ghSend('ping', {}, true)).status, 401);
    assert.equal((await ghSend('ping', {})).status, 200);

    const prRes = await ghSend('pull_request', {
      action: 'closed',
      pull_request: {
        merged: true,
        number: 42,
        title: 'Add PQC',
        body: 'ML-KEM-768',
        base: { ref: 'main' },
        merge_commit_sha: 'abc123',
        user: { login: 'octocat' },
        html_url: 'https://github.com/acme/api/pull/42',
      },
    });
    assert.equal(prRes.status, 201);
    assert.equal((await prRes.json()).kind, 'pr_merged');

    const ciRes = await ghSend('workflow_run', {
      workflow_run: {
        conclusion: 'failure',
        name: 'CI',
        head_branch: 'feat/pqc',
        head_sha: 'def456',
        actor: { login: 'bot' },
        html_url: 'https://github.com/acme/api/actions/1',
      },
    });
    assert.equal(ciRes.status, 201);
    assert.equal((await ciRes.json()).kind, 'ci_dead_end');

    const ignRes = await ghSend('issues', { action: 'opened' });
    assert.equal(ignRes.status, 200);
    assert.equal((await ignRes.json()).ignored, true);

    // Org details includes vaults and ciEvents
    r = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/orgs/${org.orgId}/details`, { headers: owner.auth }),
      env,
      ctx
    );
    assert.equal(r.status, 200);
    const det = await r.json();
    assert.equal(det.vaults.length, 1);
    assert.equal(det.ciEvents.length, 3);
  });
});
