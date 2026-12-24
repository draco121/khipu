import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import worker from '../worker/index.js';

const PQC_ALG = 'ml-kem-768-x25519-xchacha20poly1305';
const FAKE_MLKEM_EK_A = 'a'.repeat(2368);
const FAKE_MLKEM_EK_B = 'b'.repeat(2368);
const FAKE_X25519_A = '1'.repeat(64);
const FAKE_X25519_B = '2'.repeat(64);

function createMockAuthDb() {
  const users = new Map();
  const accounts = new Map();
  const devices = new Map();
  const userVaults = new Map();
  const deviceVaults = new Map();
  const vaultSyncDeltas = new Map();
  const refreshTokens = new Map();
  const analyticsEvents = [];

  return {
    users,
    accounts,
    devices,
    userVaults,
    deviceVaults,
    vaultSyncDeltas,
    refreshTokens,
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
          if (normalized.startsWith('SELECT COUNT(*) AS cnt FROM rate_limits')) {
            return { cnt: 0 };
          }
          if (normalized.startsWith('SELECT uid FROM users WHERE email = ?1')) {
            for (const u of users.values()) if (u.email === p[0]) return { uid: u.uid };
            return null;
          }
          if (normalized.startsWith('SELECT * FROM users WHERE email = ?1')) {
            for (const u of users.values()) if (u.email === p[0]) return u;
            return null;
          }
          if (normalized.startsWith('SELECT * FROM accounts WHERE owner_id = ?1')) {
            return accounts.get(p[0]) || null;
          }
          if (
            normalized.startsWith('SELECT * FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2') ||
            normalized.startsWith('SELECT vault_id FROM user_vaults WHERE vault_id = ?1 AND owner_id = ?2')
          ) {
            const v = userVaults.get(p[0]);
            return v && v.owner_id === p[1] ? v : null;
          }
          if (normalized.startsWith('SELECT COUNT(*) AS cnt FROM vault_sync_deltas WHERE owner_id = ?1')) {
            let cnt = 0;
            for (const r of vaultSyncDeltas.values()) if (r.owner_id === p[0]) cnt += 1;
            return { cnt };
          }
          if (normalized.startsWith('SELECT COUNT(*) AS cnt FROM sync_deltas WHERE owner_id = ?1')) {
            return { cnt: 0 };
          }
          if (normalized.startsWith('SELECT * FROM devices WHERE id = ?1')) {
            return devices.get(p[0]) || null;
          }
          if (normalized.startsWith('SELECT owner_id, status FROM devices WHERE id = ?1')) {
            const d = devices.get(p[0]);
            return d ? { owner_id: d.owner_id, status: d.status } : null;
          }
          if (normalized.startsWith('SELECT vault_id FROM device_vaults WHERE device_id = ?1')) {
            const dv = deviceVaults.get(p[0]);
            return dv ? { vault_id: dv.vault_id } : null;
          }
          if (normalized.startsWith('SELECT seq FROM vault_sync_deltas WHERE doc_id = ?1')) {
            const r = vaultSyncDeltas.get(p[0]);
            return r ? { seq: r.seq } : null;
          }
          if (normalized.startsWith('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM vault_sync_deltas')) {
            let maxSeq = 0;
            for (const r of vaultSyncDeltas.values()) {
              if (r.owner_id === p[0]) maxSeq = Math.max(maxSeq, r.seq);
            }
            return { max_seq: maxSeq };
          }
          if (normalized.startsWith('SELECT MAX(seq) AS max_seq FROM vault_sync_deltas')) {
            let maxSeq = 0;
            for (const r of vaultSyncDeltas.values()) {
              if (r.owner_id === p[0]) maxSeq = Math.max(maxSeq, r.seq);
            }
            return { max_seq: maxSeq };
          }
          if (normalized.startsWith('SELECT COUNT(*) AS cnt FROM user_vaults WHERE owner_id = ?1')) {
            let cnt = 0;
            for (const v of userVaults.values()) if (v.owner_id === p[0]) cnt += 1;
            return { cnt };
          }
          return null;
        },
        async all() {
          const p = this._params;
          if (normalized.startsWith('SELECT * FROM devices WHERE owner_id = ?1')) {
            return { results: [...devices.values()].filter((d) => d.owner_id === p[0]) };
          }
          if (normalized.startsWith('SELECT id, name, key_fingerprint, status FROM devices WHERE owner_id = ?1')) {
            return { results: [...devices.values()].filter((d) => d.owner_id === p[0]) };
          }
          if (normalized.startsWith('SELECT id, name, platform, key_fingerprint, status FROM devices WHERE owner_id = ?1')) {
            return { results: [...devices.values()].filter((d) => d.owner_id === p[0]) };
          }
          if (normalized.startsWith('SELECT * FROM user_vaults WHERE owner_id = ?1 ORDER BY created_at ASC')) {
            const list = [...userVaults.values()]
              .filter((v) => v.owner_id === p[0])
              .sort((a, b) => a.created_at.localeCompare(b.created_at));
            return { results: normalized.includes('LIMIT 1') ? list.slice(0, 1) : list };
          }
          if (normalized.startsWith('SELECT * FROM device_vaults WHERE owner_id = ?1 AND vault_id = ?2')) {
            return {
              results: [...deviceVaults.values()].filter(
                (dv) => dv.owner_id === p[0] && dv.vault_id === p[1]
              ),
            };
          }
          if (normalized.startsWith('SELECT * FROM device_vaults WHERE owner_id = ?1')) {
            return { results: [...deviceVaults.values()].filter((dv) => dv.owner_id === p[0]) };
          }
          if (
            normalized.startsWith(
              'SELECT * FROM vault_sync_deltas WHERE owner_id = ?1 AND vault_id = ?2 AND seq > ?3'
            )
          ) {
            return {
              results: [...vaultSyncDeltas.values()]
                .filter((r) => r.owner_id === p[0] && r.vault_id === p[1] && r.seq > p[2])
                .sort((a, b) => a.seq - b.seq)
                .slice(0, p[3]),
            };
          }
          return { results: [] };
        },
        async run() {
          const p = this._params;
          if (normalized.startsWith('INSERT INTO rate_limits')) return { success: true };
          if (normalized.startsWith('DELETE FROM rate_limits')) return { success: true };
          if (normalized.startsWith('INSERT INTO users')) {
            users.set(p[0], {
              uid: p[0],
              email: p[1],
              password_hash: p[2],
              password_salt: p[3],
              display_name: p[4],
              terms_accepted_at: p[5],
              privacy_accepted_at: p[5],
              consent_version: p[6],
              created_at: p[5],
              updated_at: p[5],
            });
            return { success: true };
          }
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
              updated_at: p[2],
            });
            return { success: true };
          }
          if (normalized.startsWith('UPDATE accounts SET bundle_count = bundle_count + 1')) {
            const a = accounts.get(p[1]);
            if (a) a.bundle_count += 1;
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO devices')) {
            devices.set(p[0], {
              id: p[0],
              owner_id: p[1],
              name: p[2],
              platform: p[3],
              key_fingerprint: p[4],
              status: 'active',
              created_at: p[5],
              last_sync_at: p[5],
            });
            return { success: true };
          }
          if (normalized.startsWith('UPDATE devices SET last_sync_at = ?1 WHERE id = ?2')) {
            const d = devices.get(p[1]);
            if (d) d.last_sync_at = p[0];
            return { success: true };
          }
          if (normalized.startsWith('UPDATE devices SET name = ?, status = ?, platform = ?, last_sync_at = ? WHERE id = ?')) {
            const d = devices.get(p[4]);
            if (d) {
              d.name = p[0];
              d.status = p[1];
              d.platform = p[2];
              d.last_sync_at = p[3];
            }
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO user_vaults')) {
            userVaults.set(p[0], {
              vault_id: p[0],
              owner_id: p[1],
              name: normalized.includes("'Personal'") ? 'Personal' : p[2],
              slug: normalized.includes("'Personal'") ? 'personal' : p[3],
              pqc_algorithm: normalized.includes("'Personal'") ? p[2] : p[4],
              created_at: normalized.includes("'Personal'") ? p[3] : p[5],
              updated_at: normalized.includes("'Personal'") ? p[3] : p[5],
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO device_vaults')) {
            const prev = deviceVaults.get(p[0]);
            deviceVaults.set(p[0], {
              device_id: p[0],
              owner_id: p[1],
              vault_id: p[2],
              pqc_algorithm: p[3],
              pqc_pubkey_hex: p[4] || prev?.pqc_pubkey_hex || '',
              x25519_pubkey_hex: p[5] || prev?.x25519_pubkey_hex || '',
              bound_at: p[6],
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO vault_sync_deltas')) {
            vaultSyncDeltas.set(p[0], {
              doc_id: p[0],
              owner_id: p[1],
              vault_id: p[2],
              device_id: p[3],
              key_fingerprint: p[4],
              version: p[5],
              algorithm: p[6],
              bundle_json: p[7],
              event_count: p[8],
              bundle_digest: p[9],
              seq: p[10],
              created_at: p[11],
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO refresh_tokens')) {
            refreshTokens.set(p[0], {
              token_hash: p[0],
              uid: p[1],
              device_id: p[2],
              expires_at_ms: p[3],
              created_at: p[4],
            });
            return { success: true };
          }
          if (normalized.startsWith('UPDATE accounts SET bundle_count = ?1, updated_at = ?2 WHERE owner_id = ?3')) {
            const a = accounts.get(p[2]);
            if (a) {
              a.bundle_count = p[0];
              a.updated_at = p[1];
            }
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO analytics_events')) {
            analyticsEvents.push({ event_name: p[1], uid: p[3], path: p[4] });
            return { success: true };
          }
          throw new Error(`Unhandled mock D1 SQL: ${normalized}`);
        },
      };
    },
  };
}

describe('Seamless vault-bound onboarding, quotas & PQC v3 sync isolation', () => {
  const envFor = (db) => ({
    DB: db,
    JWT_SECRET: 'test-jwt-secret-vault-onboarding',
    PUBLIC_ORIGIN: 'https://vigill.dev',
  });

  it('auto-provisions Personal vault, binds PQC keys, enforces Free 1-vault limit, unlocks multi-vault on Pro, and isolates PQC v3 deltas', async () => {
    const db = createMockAuthDb();
    const env = envFor(db);

    // 1. Register user + Device A with ML-KEM-768 + X25519 pubkeys
    const regRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/cli-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'dev@vigill.dev',
          password: 'SuperSecretPassword!1',
          displayName: 'Dev User',
          acceptedTerms: true,
          deviceName: 'Laptop A',
          platform: 'linux-x86_64',
          keyFingerprint: '0123456789abcdef',
          pqcAlgorithm: PQC_ALG,
          pqcPubkeyHex: FAKE_MLKEM_EK_A,
          x25519PubkeyHex: FAKE_X25519_A,
        }),
      }),
      env,
      {}
    );
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.vault.name, 'Personal');
    assert.equal(regBody.maxVaults, 1);
    assert.equal(db.deviceVaults.get(regBody.deviceId).pqc_pubkey_hex, FAKE_MLKEM_EK_A);

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${regBody.idToken}`,
    };

    // 2. Seamless browser -> CLI handoff returns tokens + vault list (no device code!)
    const handoffRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/cli-handoff', {
        method: 'POST',
        headers: authHeaders,
      }),
      env,
      {}
    );
    assert.equal(handoffRes.status, 200);
    const handoff = await handoffRes.json();
    assert.equal(handoff.vaults.length, 1);
    assert.equal(handoff.maxVaults, 1);

    // 3. Free tier strictly blocks creating a 2nd vault (402 vault_quota_exceeded)
    const freeVaultRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/vaults', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Work' }),
      }),
      env,
      {}
    );
    assert.equal(freeVaultRes.status, 402);
    const freeVaultErr = await freeVaultRes.json();
    assert.equal(freeVaultErr.error, 'vault_quota_exceeded');

    // 4. Upgrade account to Pro -> creating a 2nd vault succeeds & Device B attaches to Vault B
    const acct = db.accounts.get(regBody.uid);
    acct.plan = 'pro';
    acct.max_devices = 10;

    const proVaultRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/vaults', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Work' }),
      }),
      env,
      {}
    );
    assert.equal(proVaultRes.status, 201);
    const { vault: workVault } = await proVaultRes.json();
    assert.equal(workVault.name, 'Work');

    const attachRes = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/vaults/${encodeURIComponent(workVault.vaultId)}/attach`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          deviceName: 'Laptop B',
          platform: 'macos-aarch64',
          keyFingerprint: 'fedcba9876543210',
          pqcAlgorithm: PQC_ALG,
          pqcPubkeyHex: FAKE_MLKEM_EK_B,
          x25519PubkeyHex: FAKE_X25519_B,
        }),
      }),
      env,
      {}
    );
    assert.equal(attachRes.status, 200);
    const attachBody = await attachRes.json();
    assert.equal(attachBody.vault.vaultId, workVault.vaultId);
    assert.equal(attachBody.peerKeys.length, 1);

    // 5. Push v3 PQC bundle from Laptop A (Personal vault) -> NOT visible to Laptop B (Work vault)
    const digest = '0'.repeat(32);
    const pushRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/sync/push', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          deviceId: regBody.deviceId,
          vaultId: regBody.vault.vaultId,
          eventCount: 2,
          bundleDigest: digest,
          bundle: {
            version: 3,
            algorithm: PQC_ALG,
            key_fingerprint: '0123456789abcdef',
            vault_id: regBody.vault.vaultId,
            nonce_hex: 'a'.repeat(48),
            ciphertext_hex: 'deadbeef',
            pqc_recipients: [
              {
                device_fingerprint: '0123456789abcdef',
                pqc_fingerprint: '1122334455667788',
                mlkem_ct_hex: 'c'.repeat(2176),
                ephemeral_x25519_pubkey_hex: 'd'.repeat(64),
                nonce_hex: 'e'.repeat(48),
                wrapped_dek_hex: 'f'.repeat(64),
              },
            ],
          },
        }),
      }),
      env,
      {}
    );
    assert.equal(pushRes.status, 200);

    const pullA = await (
      await worker.fetch(
        new Request(`https://vigill.dev/api/v1/sync/pull?since=0&deviceId=${regBody.deviceId}`),
        { ...env },
        {}
      )
    );
    assert.equal(pullA.status, 401);

    const pullPersonal = await (
      await worker.fetch(
        new Request(`https://vigill.dev/api/v1/sync/pull?since=0&deviceId=${regBody.deviceId}`, {
          headers: { Authorization: `Bearer ${regBody.idToken}` },
        }),
        env,
        {}
      )
    ).json();
    assert.equal(pullPersonal.bundles.length, 1);

    const pullWork = await (
      await worker.fetch(
        new Request(`https://vigill.dev/api/v1/sync/pull?since=0&deviceId=${attachBody.deviceId}`, {
          headers: { Authorization: `Bearer ${attachBody.idToken}` },
        }),
        env,
        {}
      )
    ).json();
    assert.equal(pullWork.bundles.length, 0);
  });

  it('returns 410 device_code_removed on legacy device-code endpoints', async () => {
    const db = createMockAuthDb();
    const res = await worker.fetch(
      new Request('https://vigill.dev/api/v1/cli-auth/start', { method: 'POST' }),
      envFor(db),
      {}
    );
    assert.equal(res.status, 410);
    const body = await res.json();
    assert.equal(body.error, 'device_code_removed');
  });
});
