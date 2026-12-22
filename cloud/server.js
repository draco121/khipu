import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8')
);

const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);
const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const PLAN_LIMITS = {
  free: { maxDevices: 2, maxBundles: 100 },
  pro: { maxDevices: 10, maxBundles: 5000 },
  team: { maxDevices: 50, maxBundles: 25000 },
};

const HEX_16_RE = /^[a-f0-9]{16}$/;
const HEX_48_RE = /^[a-f0-9]{48}$/;
const HEX_DIGEST_RE = /^[a-f0-9]{16,64}$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const app = express();
app.use(express.json({ limit: '2mb' }));

function nowIso() {
  return new Date().toISOString();
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function generatePairingCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'missing_bearer_token' });
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'empty_bearer_token' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || '',
      idToken,
    };
    return next();
  } catch (err) {
    return res.status(401).json({
      error: 'invalid_token',
      message: err instanceof Error ? err.message : 'token verification failed',
    });
  }
}

async function ensureAccount(uid, email) {
  const ref = db.collection('accounts').doc(uid);
  const snap = await ref.get();
  if (snap.exists) {
    return { ref, data: snap.data() };
  }
  const ts = nowIso();
  const data = {
    ownerId: uid,
    email: email || '',
    plan: 'free',
    maxDevices: PLAN_LIMITS.free.maxDevices,
    maxBundles: PLAN_LIMITS.free.maxBundles,
    bundleCount: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  await ref.set(data);
  return { ref, data };
}

function inferPublicOrigin(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .toString()
    .split(',')[0]
    .trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8080')
    .toString()
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'khipu-cloud', version: '0.1.0' });
});

app.get('/api/v1/account', requireAuth, async (req, res) => {
  try {
    const { data: account } = await ensureAccount(req.user.uid, req.user.email);
    const devicesSnap = await db
      .collection('devices')
      .where('ownerId', '==', req.user.uid)
      .get();
    const activeDevices = devicesSnap.docs.filter((d) => d.data().status === 'active').length;
    res.json({
      uid: req.user.uid,
      email: req.user.email || account.email,
      plan: account.plan,
      maxDevices: account.maxDevices,
      activeDevices,
      maxBundles: account.maxBundles,
      bundleCount: account.bundleCount,
    });
  } catch (err) {
    res.status(500).json({ error: 'account_lookup_failed', message: String(err) });
  }
});

// --- Server-Enforced Linked Devices Management ---

app.post('/api/v1/devices', requireAuth, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const platform = String(req.body?.platform || '').trim();
    const keyFingerprint = String(req.body?.keyFingerprint || '').trim().toLowerCase();

    if (!name || name.length > 80) {
      return res.status(400).json({ error: 'invalid_name', message: 'Machine name must be 1-80 characters.' });
    }
    if (!platform || platform.length > 40) {
      return res.status(400).json({ error: 'invalid_platform', message: 'Platform must be 1-40 characters.' });
    }
    if (!HEX_16_RE.test(keyFingerprint)) {
      return res.status(400).json({ error: 'invalid_key_fingerprint', message: 'Key fingerprint must be 16 lowercase hex characters.' });
    }

    const { data: account } = await ensureAccount(req.user.uid, req.user.email);
    const devicesSnap = await db
      .collection('devices')
      .where('ownerId', '==', req.user.uid)
      .get();
    const activeCount = devicesSnap.docs.filter((d) => d.data().status === 'active').length;
    if (activeCount >= account.maxDevices) {
      return res.status(402).json({
        error: 'device_quota_exceeded',
        plan: account.plan,
        maxDevices: account.maxDevices,
        message: `Active machine limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke an unused machine first.`,
      });
    }

    const ts = nowIso();
    const payload = {
      ownerId: req.user.uid,
      name,
      platform,
      keyFingerprint,
      status: 'active',
      createdAt: ts,
      lastSyncAt: ts,
    };
    const created = await db.collection('devices').add(payload);
    res.status(201).json({ id: created.id, ...payload });
  } catch (err) {
    res.status(500).json({ error: 'device_create_failed', message: String(err) });
  }
});

app.patch('/api/v1/devices/:deviceId', requireAuth, async (req, res) => {
  try {
    const deviceId = String(req.params.deviceId || '').trim();
    const nextStatus = String(req.body?.status || '').trim();
    if (!deviceId || deviceId.length > 128) {
      return res.status(400).json({ error: 'invalid_device_id' });
    }
    if (nextStatus !== 'active' && nextStatus !== 'revoked') {
      return res.status(400).json({ error: 'invalid_status', message: 'Status must be active or revoked.' });
    }

    const ref = db.collection('devices').doc(deviceId);
    const snap = await ref.get();
    if (!snap.exists || snap.data().ownerId !== req.user.uid) {
      return res.status(404).json({ error: 'device_not_found' });
    }

    const current = snap.data();
    if (nextStatus === 'active' && current.status !== 'active') {
      const { data: account } = await ensureAccount(req.user.uid, req.user.email);
      const devicesSnap = await db
        .collection('devices')
        .where('ownerId', '==', req.user.uid)
        .get();
      const activeCount = devicesSnap.docs.filter((d) => d.data().status === 'active').length;
      if (activeCount >= account.maxDevices) {
        return res.status(402).json({
          error: 'device_quota_exceeded',
          plan: account.plan,
          maxDevices: account.maxDevices,
          message: `Active machine limit (${account.maxDevices}) reached on ${account.plan} plan.`,
        });
      }
    }

    const ts = nowIso();
    await ref.update({ status: nextStatus, lastSyncAt: ts });
    res.json({ id: deviceId, status: nextStatus, lastSyncAt: ts });
  } catch (err) {
    res.status(500).json({ error: 'device_update_failed', message: String(err) });
  }
});

app.delete('/api/v1/devices/:deviceId', requireAuth, async (req, res) => {
  try {
    const deviceId = String(req.params.deviceId || '').trim();
    if (!deviceId || deviceId.length > 128) {
      return res.status(400).json({ error: 'invalid_device_id' });
    }
    const ref = db.collection('devices').doc(deviceId);
    const snap = await ref.get();
    if (!snap.exists || snap.data().ownerId !== req.user.uid) {
      return res.status(404).json({ error: 'device_not_found' });
    }
    await ref.delete();
    res.json({ ok: true, id: deviceId });
  } catch (err) {
    res.status(500).json({ error: 'device_delete_failed', message: String(err) });
  }
});

// --- CLI Device Authorization Flow (backed by Firebase Auth Google Sign-In) ---

app.post('/api/v1/cli-auth/start', async (req, res) => {
  try {
    const deviceName = String(req.body?.deviceName || 'Developer Machine').trim().slice(0, 80);
    const platform = String(req.body?.platform || 'unknown').trim().slice(0, 40);
    const keyFingerprint = String(req.body?.keyFingerprint || '').trim().toLowerCase();

    if (!HEX_16_RE.test(keyFingerprint)) {
      return res.status(400).json({ error: 'invalid_key_fingerprint' });
    }

    const code = generatePairingCode();
    const pollSecret = crypto.randomBytes(32).toString('hex');
    const expiresAtMs = Date.now() + 10 * 60 * 1000;

    await db.collection('cliAuthRequests').doc(code).set({
      code,
      pollSecretHash: sha256Hex(pollSecret),
      deviceName: deviceName || 'Developer Machine',
      platform: platform || 'unknown',
      keyFingerprint,
      status: 'pending',
      expiresAtMs,
      createdAt: nowIso(),
    });

    const origin = inferPublicOrigin(req);
    res.json({
      code,
      pollSecret,
      verificationUrl: `${origin}/cli-auth?code=${encodeURIComponent(code)}`,
      expiresInSeconds: 600,
    });
  } catch (err) {
    res.status(500).json({ error: 'cli_auth_start_failed', message: String(err) });
  }
});

app.post('/api/v1/cli-auth/approve', requireAuth, async (req, res) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const refreshToken = String(req.body?.refreshToken || '').trim();
    if (!CODE_RE.test(code)) {
      return res.status(400).json({ error: 'invalid_code_format' });
    }
    if (!refreshToken) {
      return res.status(400).json({ error: 'missing_refresh_token' });
    }

    const reqRef = db.collection('cliAuthRequests').doc(code);
    const snap = await reqRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'code_not_found' });
    }
    const authReq = snap.data();
    if (Date.now() > authReq.expiresAtMs) {
      await reqRef.delete();
      return res.status(410).json({ error: 'code_expired' });
    }

    const { data: account } = await ensureAccount(req.user.uid, req.user.email);
    const devicesSnap = await db
      .collection('devices')
      .where('ownerId', '==', req.user.uid)
      .get();

    const existing = devicesSnap.docs.find(
      (d) =>
        d.data().keyFingerprint === authReq.keyFingerprint &&
        d.data().name === authReq.deviceName
    );
    const activeCount = devicesSnap.docs.filter((d) => d.data().status === 'active').length;

    let deviceId;
    const ts = nowIso();
    if (existing) {
      deviceId = existing.id;
      await existing.ref.update({
        status: 'active',
        platform: authReq.platform,
        lastSyncAt: ts,
      });
    } else {
      if (activeCount >= account.maxDevices) {
        return res.status(402).json({
          error: 'device_quota_exceeded',
          plan: account.plan,
          maxDevices: account.maxDevices,
          message: `Active device limit (${account.maxDevices}) reached on ${account.plan} plan. Revoke an unused device or upgrade.`,
        });
      }
      const created = await db.collection('devices').add({
        ownerId: req.user.uid,
        name: authReq.deviceName,
        platform: authReq.platform,
        keyFingerprint: authReq.keyFingerprint,
        status: 'active',
        createdAt: ts,
        lastSyncAt: ts,
      });
      deviceId = created.id;
    }

    await reqRef.update({
      status: 'approved',
      uid: req.user.uid,
      email: req.user.email,
      deviceId,
      idToken: req.user.idToken,
      refreshToken,
      apiKey: firebaseConfig.apiKey,
      approvedAt: ts,
    });

    res.json({ ok: true, deviceId, deviceName: authReq.deviceName });
  } catch (err) {
    res.status(500).json({ error: 'cli_auth_approve_failed', message: String(err) });
  }
});

app.post('/api/v1/cli-auth/poll', async (req, res) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const pollSecret = String(req.body?.pollSecret || '').trim();
    if (!CODE_RE.test(code) || !pollSecret) {
      return res.status(400).json({ error: 'invalid_poll_request' });
    }

    const reqRef = db.collection('cliAuthRequests').doc(code);
    const snap = await reqRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'code_not_found' });
    }
    const authReq = snap.data();
    if (Date.now() > authReq.expiresAtMs) {
      await reqRef.delete();
      return res.status(410).json({ error: 'code_expired' });
    }

    const providedHash = sha256Hex(pollSecret);
    if (!timingSafeHexEqual(providedHash, authReq.pollSecretHash)) {
      return res.status(403).json({ error: 'invalid_poll_secret' });
    }

    if (authReq.status !== 'approved') {
      return res.json({ status: 'pending' });
    }

    // One-time token pickup: delete ephemeral record immediately.
    await reqRef.delete();
    return res.json({
      status: 'approved',
      uid: authReq.uid,
      email: authReq.email,
      deviceId: authReq.deviceId,
      idToken: authReq.idToken,
      refreshToken: authReq.refreshToken,
      apiKey: authReq.apiKey,
    });
  } catch (err) {
    res.status(500).json({ error: 'cli_auth_poll_failed', message: String(err) });
  }
});

// --- Zero-Knowledge Encrypted Delta Sync Relay API ---

app.post('/api/v1/sync/push', requireAuth, async (req, res) => {
  try {
    const bundle = req.body?.bundle;
    const deviceId = String(req.body?.deviceId || 'cli').trim().slice(0, 128);
    const eventCount = Number(req.body?.eventCount ?? 0);
    const bundleDigest = String(req.body?.bundleDigest || '').trim().toLowerCase();

    if (
      !bundle ||
      bundle.version !== 1 ||
      bundle.algorithm !== 'xchacha20poly1305' ||
      !HEX_16_RE.test(String(bundle.key_fingerprint || '')) ||
      !HEX_48_RE.test(String(bundle.nonce_hex || '')) ||
      typeof bundle.ciphertext_hex !== 'string' ||
      bundle.ciphertext_hex.length === 0 ||
      bundle.ciphertext_hex.length > 900000 ||
      !HEX_DIGEST_RE.test(bundleDigest)
    ) {
      return res.status(400).json({ error: 'invalid_encrypted_bundle' });
    }

    // If a registered deviceId is supplied, reject revoked devices.
    if (deviceId && deviceId !== 'cli') {
      const devSnap = await db.collection('devices').doc(deviceId).get();
      if (devSnap.exists) {
        const dev = devSnap.data();
        if (dev.ownerId !== req.user.uid || dev.status !== 'active') {
          return res.status(403).json({ error: 'device_revoked' });
        }
        await devSnap.ref.update({ lastSyncAt: nowIso() });
      }
    }

    const { ref: accountRef, data: account } = await ensureAccount(req.user.uid, req.user.email);
    const docId = `${req.user.uid}_${bundleDigest}`;
    const deltaRef = db.collection('syncDeltas').doc(docId);
    const existing = await deltaRef.get();

    if (existing.exists) {
      return res.json({
        ok: true,
        duplicated: true,
        bundleDigest,
        seq: existing.data().seq,
      });
    }

    const currentSnap = await db
      .collection('syncDeltas')
      .where('ownerId', '==', req.user.uid)
      .get();
    if (currentSnap.size >= account.maxBundles) {
      return res.status(402).json({
        error: 'bundle_quota_exceeded',
        plan: account.plan,
        maxBundles: account.maxBundles,
        message: `Encrypted bundle limit (${account.maxBundles}) reached on ${account.plan} plan. Run sync compaction or upgrade.`,
      });
    }

    const seq = Date.now();
    const ts = nowIso();
    await deltaRef.set({
      ownerId: req.user.uid,
      deviceId,
      keyFingerprint: bundle.key_fingerprint,
      version: 1,
      algorithm: 'xchacha20poly1305',
      nonceHex: bundle.nonce_hex,
      ciphertextHex: bundle.ciphertext_hex,
      eventCount: Number.isFinite(eventCount) && eventCount >= 0 ? Math.floor(eventCount) : 0,
      bundleDigest,
      seq,
      createdAt: ts,
    });

    await accountRef.update({
      bundleCount: currentSnap.size + 1,
      updatedAt: ts,
    });

    res.json({ ok: true, duplicated: false, bundleDigest, seq });
  } catch (err) {
    res.status(500).json({ error: 'sync_push_failed', message: String(err) });
  }
});

app.get('/api/v1/sync/pull', requireAuth, async (req, res) => {
  try {
    const since = Number(req.query.since ?? 0);
    const sinceSeq = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;

    const { data: account } = await ensureAccount(req.user.uid, req.user.email);
    const snap = await db
      .collection('syncDeltas')
      .where('ownerId', '==', req.user.uid)
      .get();

    const rows = snap.docs
      .map((d) => d.data())
      .filter((row) => row.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq);

    const latestSeq = rows.reduce((max, row) => Math.max(max, row.seq), sinceSeq);
    const bundles = rows.map((row) => ({
      bundleDigest: row.bundleDigest,
      seq: row.seq,
      deviceId: row.deviceId,
      eventCount: row.eventCount,
      bundle: {
        version: row.version,
        algorithm: row.algorithm,
        key_fingerprint: row.keyFingerprint,
        nonce_hex: row.nonceHex,
        ciphertext_hex: row.ciphertextHex,
      },
    }));

    res.json({ bundles, latestSeq, plan: account.plan });
  } catch (err) {
    res.status(500).json({ error: 'sync_pull_failed', message: String(err) });
  }
});

app.post('/api/v1/sync/compact', requireAuth, async (req, res) => {
  try {
    const keepDigest = String(req.body?.keepDigest || '').trim().toLowerCase();
    if (!HEX_DIGEST_RE.test(keepDigest)) {
      return res.status(400).json({ error: 'invalid_keep_digest' });
    }

    const snap = await db
      .collection('syncDeltas')
      .where('ownerId', '==', req.user.uid)
      .get();

    const batch = db.batch();
    let deleted = 0;
    let remaining = 0;
    for (const doc of snap.docs) {
      if (doc.data().bundleDigest === keepDigest) {
        remaining += 1;
      } else {
        batch.delete(doc.ref);
        deleted += 1;
      }
    }
    if (deleted > 0) {
      await batch.commit();
    }

    const { ref: accountRef } = await ensureAccount(req.user.uid, req.user.email);
    await accountRef.update({ bundleCount: remaining, updatedAt: nowIso() });

    res.json({ ok: true, deleted, remaining });
  } catch (err) {
    res.status(500).json({ error: 'sync_compact_failed', message: String(err) });
  }
});

// Serve built web portal from dist/
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'not_found' });
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Khipu Cloud listening on http://localhost:${port}`);
});
