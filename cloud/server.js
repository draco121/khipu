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
const HEX_64_RE = /^[a-f0-9]{64}$/;
const HEX_DIGEST_RE = /^[a-f0-9]{16,64}$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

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
      emailVerified: decoded.email_verified === true,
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

// --- Phase 2: Organizations, RBAC Keyrings, Shared Repo Vaults & GitHub CI Webhook Bot ---

async function findActiveOrgMembership(orgId, user) {
  const snap = await db.collection('orgMembers').where('orgId', '==', orgId).get();
  const userEmail = user.emailVerified ? String(user.email || '').trim().toLowerCase() : '';
  const match = snap.docs.find((d) => {
    const m = d.data();
    if (m.status !== 'active') return false;
    return m.uid === user.uid || (userEmail && String(m.email || '').toLowerCase() === userEmail);
  });
  return match ? { ref: match.ref, id: match.id, data: match.data(), allDocs: snap.docs } : null;
}

app.get('/api/v1/orgs', requireAuth, async (req, res) => {
  try {
    const userEmail = req.user.emailVerified ? String(req.user.email || '').trim().toLowerCase() : '';
    const byUid = await db.collection('orgMembers').where('uid', '==', req.user.uid).get();
    const byEmail = userEmail
      ? await db.collection('orgMembers').where('email', '==', userEmail).get()
      : { docs: [] };

    const membershipMap = new Map();
    for (const docSnap of [...byUid.docs, ...byEmail.docs]) {
      const m = docSnap.data();
      if (m.status === 'active') {
        membershipMap.set(m.orgId, { memberId: docSnap.id, role: m.role });
      }
    }

    const orgs = [];
    for (const [orgId, meta] of membershipMap.entries()) {
      const orgSnap = await db.collection('orgs').doc(orgId).get();
      if (!orgSnap.exists) continue;
      orgs.push({
        id: orgSnap.id,
        ...orgSnap.data(),
        myRole: meta.role,
      });
    }
    orgs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ orgs });
  } catch (err) {
    res.status(500).json({ error: 'org_list_failed', message: String(err) });
  }
});

app.post('/api/v1/orgs', requireAuth, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const ed25519PubkeyHex = String(req.body?.ed25519PubkeyHex || '').trim().toLowerCase();
    const x25519PubkeyHex = String(req.body?.x25519PubkeyHex || '').trim().toLowerCase();
    const keyFingerprint = String(req.body?.keyFingerprint || '').trim().toLowerCase();

    if (!name || name.length > 64) {
      return res.status(400).json({ error: 'invalid_org_name', message: 'Organization name must be 1-64 characters.' });
    }
    if (ed25519PubkeyHex && !HEX_64_RE.test(ed25519PubkeyHex)) {
      return res.status(400).json({ error: 'invalid_ed25519_pubkey', message: 'Ed25519 public key must be 64 lowercase hex characters.' });
    }
    if (x25519PubkeyHex && !HEX_64_RE.test(x25519PubkeyHex)) {
      return res.status(400).json({ error: 'invalid_x25519_pubkey', message: 'X25519 public key must be 64 lowercase hex characters.' });
    }
    if (keyFingerprint && !HEX_16_RE.test(keyFingerprint)) {
      return res.status(400).json({ error: 'invalid_key_fingerprint', message: 'Key fingerprint must be 16 lowercase hex characters.' });
    }

    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32) || 'team';
    const orgId = `${slug}-${crypto.randomBytes(4).toString('hex')}`;
    const ts = nowIso();
    const orgDoc = {
      orgId,
      name,
      slug,
      ownerId: req.user.uid,
      createdAt: ts,
      updatedAt: ts,
    };
    await db.collection('orgs').doc(orgId).set(orgDoc);

    const memberEmail = String(req.user.email || '').trim().toLowerCase();
    const memberDoc = {
      orgId,
      uid: req.user.uid,
      email: memberEmail,
      displayName: memberEmail.split('@')[0] || 'Owner',
      role: 'owner',
      ed25519PubkeyHex: ed25519PubkeyHex || '',
      x25519PubkeyHex: x25519PubkeyHex || '',
      keyFingerprint: keyFingerprint || '',
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
    };
    await db.collection('orgMembers').doc(`${orgId}_${req.user.uid}`).set(memberDoc);

    res.status(201).json({ id: orgId, ...orgDoc, myRole: 'owner' });
  } catch (err) {
    res.status(500).json({ error: 'org_create_failed', message: String(err) });
  }
});

app.get('/api/v1/orgs/:orgId/details', requireAuth, async (req, res) => {
  try {
    const orgId = String(req.params.orgId || '').trim();
    const membership = await findActiveOrgMembership(orgId, req.user);
    if (!membership) {
      return res.status(403).json({ error: 'org_access_denied' });
    }

    const orgSnap = await db.collection('orgs').doc(orgId).get();
    if (!orgSnap.exists) {
      return res.status(404).json({ error: 'org_not_found' });
    }

    const members = membership.allDocs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

    const vaultsSnap = await db.collection('repoVaults').where('orgId', '==', orgId).get();
    const vaults = vaultsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: d.id,
          orgId: v.orgId,
          repoSlug: v.repoSlug,
          bundleCount: v.bundleCount || 0,
          createdAt: v.createdAt,
          webhookUrl: `${inferPublicOrigin(req)}/api/v1/webhooks/github/${d.id}`,
        };
      })
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const ciSnap = await db.collection('ciEvents').where('orgId', '==', orgId).get();
    const ciEvents = ciSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 25);

    res.json({
      org: { id: orgSnap.id, ...orgSnap.data() },
      myRole: membership.data.role,
      members,
      vaults,
      ciEvents,
    });
  } catch (err) {
    res.status(500).json({ error: 'org_details_failed', message: String(err) });
  }
});

app.post('/api/v1/orgs/:orgId/members', requireAuth, async (req, res) => {
  try {
    const orgId = String(req.params.orgId || '').trim();
    const membership = await findActiveOrgMembership(orgId, req.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return res.status(403).json({ error: 'rbac_denied', message: 'Only organization owners and admins can invite members.' });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const displayName = String(req.body?.displayName || '').trim().slice(0, 80);
    const role = String(req.body?.role || 'member').trim().toLowerCase();
    const ed25519PubkeyHex = String(req.body?.ed25519PubkeyHex || '').trim().toLowerCase();
    const x25519PubkeyHex = String(req.body?.x25519PubkeyHex || '').trim().toLowerCase();
    const keyFingerprint = String(req.body?.keyFingerprint || '').trim().toLowerCase();

    if (!email || !email.includes('@') || email.length > 254) {
      return res.status(400).json({ error: 'invalid_email', message: 'Enter a valid teammate email address.' });
    }
    if (role !== 'admin' && role !== 'member') {
      return res.status(400).json({ error: 'invalid_role', message: 'Role must be admin or member.' });
    }
    if (!HEX_64_RE.test(ed25519PubkeyHex)) {
      return res.status(400).json({ error: 'invalid_ed25519_pubkey', message: 'Ed25519 public key must be 64 lowercase hex characters (run khipu team identity).' });
    }
    if (!HEX_64_RE.test(x25519PubkeyHex)) {
      return res.status(400).json({ error: 'invalid_x25519_pubkey', message: 'X25519 public key must be 64 lowercase hex characters (run khipu team identity).' });
    }
    if (!HEX_16_RE.test(keyFingerprint)) {
      return res.status(400).json({ error: 'invalid_key_fingerprint', message: 'Key fingerprint must be 16 lowercase hex characters.' });
    }

    const memberId = `${orgId}_${sha256Hex(email).slice(0, 16)}`;
    const ts = nowIso();
    const payload = {
      orgId,
      uid: '',
      email,
      displayName: displayName || email.split('@')[0],
      role,
      ed25519PubkeyHex,
      x25519PubkeyHex,
      keyFingerprint,
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
    };
    await db.collection('orgMembers').doc(memberId).set(payload);
    res.status(201).json({ id: memberId, ...payload });
  } catch (err) {
    res.status(500).json({ error: 'member_add_failed', message: String(err) });
  }
});

app.patch('/api/v1/orgs/:orgId/members/:memberId', requireAuth, async (req, res) => {
  try {
    const orgId = String(req.params.orgId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    const membership = await findActiveOrgMembership(orgId, req.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return res.status(403).json({ error: 'rbac_denied', message: 'Only organization owners and admins can manage members.' });
    }

    const targetRef = db.collection('orgMembers').doc(memberId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists || targetSnap.data().orgId !== orgId) {
      return res.status(404).json({ error: 'member_not_found' });
    }
    const target = targetSnap.data();
    if (target.role === 'owner') {
      return res.status(403).json({ error: 'cannot_modify_owner', message: 'Organization owner cannot be revoked.' });
    }
    if (target.role === 'admin' && membership.data.role !== 'owner') {
      return res.status(403).json({ error: 'owner_required', message: 'Only an organization owner can modify admins.' });
    }

    const nextStatus = req.body?.status ? String(req.body.status).trim() : target.status;
    const nextRole = req.body?.role ? String(req.body.role).trim() : target.role;
    if (nextStatus !== 'active' && nextStatus !== 'revoked') {
      return res.status(400).json({ error: 'invalid_status' });
    }
    if (nextRole !== 'admin' && nextRole !== 'member') {
      return res.status(400).json({ error: 'invalid_role' });
    }

    const ts = nowIso();
    await targetRef.update({ status: nextStatus, role: nextRole, updatedAt: ts });
    res.json({ id: memberId, status: nextStatus, role: nextRole, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ error: 'member_update_failed', message: String(err) });
  }
});

app.post('/api/v1/orgs/:orgId/vaults', requireAuth, async (req, res) => {
  try {
    const orgId = String(req.params.orgId || '').trim();
    const membership = await findActiveOrgMembership(orgId, req.user);
    if (!membership || (membership.data.role !== 'owner' && membership.data.role !== 'admin')) {
      return res.status(403).json({ error: 'rbac_denied', message: 'Only owners and admins can create repository vaults.' });
    }

    const repoSlug = String(req.body?.repoSlug || '').trim();
    if (!REPO_SLUG_RE.test(repoSlug)) {
      return res.status(400).json({ error: 'invalid_repo_slug', message: 'Repository must use owner/repo format (e.g. acme/payments).' });
    }

    const vaultId = `v_${crypto.randomBytes(6).toString('hex')}`;
    const webhookSecret = `khipu_whsec_${crypto.randomBytes(20).toString('hex')}`;
    const ts = nowIso();
    await db.collection('repoVaults').doc(vaultId).set({
      vaultId,
      orgId,
      repoSlug,
      webhookSecret,
      bundleCount: 0,
      createdBy: req.user.uid,
      createdAt: ts,
    });

    res.status(201).json({
      id: vaultId,
      orgId,
      repoSlug,
      bundleCount: 0,
      createdAt: ts,
      webhookUrl: `${inferPublicOrigin(req)}/api/v1/webhooks/github/${vaultId}`,
      webhookSecret,
    });
  } catch (err) {
    res.status(500).json({ error: 'vault_create_failed', message: String(err) });
  }
});

app.post('/api/v1/orgs/:orgId/vaults/:vaultId/sync', requireAuth, async (req, res) => {
  try {
    const orgId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const membership = await findActiveOrgMembership(orgId, req.user);
    if (!membership) {
      return res.status(403).json({ error: 'org_access_denied' });
    }

    const vaultRef = db.collection('repoVaults').doc(vaultId);
    const vaultSnap = await vaultRef.get();
    if (!vaultSnap.exists || vaultSnap.data().orgId !== orgId) {
      return res.status(404).json({ error: 'vault_not_found' });
    }

    const bundle = req.body?.bundle;
    const bundleDigest = String(req.body?.bundleDigest || '').trim().toLowerCase();
    const eventCount = Number(req.body?.eventCount ?? 0);
    const validRecipients =
      Array.isArray(bundle?.recipients) &&
      bundle.recipients.length > 0 &&
      bundle.recipients.length <= 100 &&
      bundle.recipients.every(
        (r) =>
          r &&
          HEX_16_RE.test(String(r.recipient_fingerprint || '')) &&
          HEX_64_RE.test(String(r.ephemeral_x25519_pubkey_hex || '')) &&
          HEX_48_RE.test(String(r.nonce_hex || '')) &&
          typeof r.wrapped_dek_hex === 'string' &&
          r.wrapped_dek_hex.length >= 64 &&
          r.wrapped_dek_hex.length <= 256
      );
    if (
      !bundle ||
      bundle.version !== 2 ||
      bundle.algorithm !== 'x25519-xchacha20poly1305' ||
      !HEX_16_RE.test(String(bundle.sender_fingerprint || '')) ||
      !HEX_48_RE.test(String(bundle.nonce_hex || '')) ||
      typeof bundle.ciphertext_hex !== 'string' ||
      bundle.ciphertext_hex.length === 0 ||
      bundle.ciphertext_hex.length > 900000 ||
      !validRecipients ||
      !HEX_DIGEST_RE.test(bundleDigest)
    ) {
      return res.status(400).json({ error: 'invalid_team_bundle' });
    }

    const docId = `${vaultId}_${bundleDigest}`;
    const docRef = db.collection('teamSyncDeltas').doc(docId);
    const existing = await docRef.get();
    if (existing.exists) {
      return res.json({ ok: true, duplicate: true, seq: existing.data().seq });
    }

    const seq = Date.now();
    await docRef.set({
      orgId,
      vaultId,
      bundleDigest,
      senderUid: req.user.uid,
      senderFingerprint: bundle.sender_fingerprint,
      version: 2,
      algorithm: bundle.algorithm,
      nonceHex: bundle.nonce_hex,
      ciphertextHex: bundle.ciphertext_hex,
      recipients: bundle.recipients,
      eventCount: Math.max(0, Math.floor(eventCount)),
      seq,
      createdAt: nowIso(),
    });
    await vaultRef.update({ bundleCount: (vaultSnap.data().bundleCount || 0) + 1 });

    res.status(201).json({ ok: true, seq, bundleDigest });
  } catch (err) {
    res.status(500).json({ error: 'team_sync_push_failed', message: String(err) });
  }
});

app.get('/api/v1/orgs/:orgId/vaults/:vaultId/sync', requireAuth, async (req, res) => {
  try {
    const orgId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const membership = await findActiveOrgMembership(orgId, req.user);
    if (!membership) {
      return res.status(403).json({ error: 'org_access_denied' });
    }

    const since = Number(req.query.since ?? 0);
    const sinceSeq = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;

    const snap = await db.collection('teamSyncDeltas').where('vaultId', '==', vaultId).get();
    const rows = snap.docs
      .map((d) => d.data())
      .filter((r) => r.orgId === orgId && r.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq);
    const latestSeq = rows.reduce((max, r) => Math.max(max, r.seq), sinceSeq);

    res.json({
      latestSeq,
      bundles: rows.map((r) => ({
        bundleDigest: r.bundleDigest,
        seq: r.seq,
        eventCount: r.eventCount,
        bundle: {
          version: r.version,
          algorithm: r.algorithm,
          vault_id: r.vaultId,
          sender_fingerprint: r.senderFingerprint,
          nonce_hex: r.nonceHex,
          ciphertext_hex: r.ciphertextHex,
          recipients: r.recipients,
        },
      })),
    });
  } catch (err) {
    res.status(500).json({ error: 'team_sync_pull_failed', message: String(err) });
  }
});

// GitHub CI Webhook Bot: extracts merged PR architectural context & CI failure dead-ends
app.post('/api/v1/webhooks/github/:vaultId', async (req, res) => {
  try {
    const vaultId = String(req.params.vaultId || '').trim();
    const vaultSnap = await db.collection('repoVaults').doc(vaultId).get();
    if (!vaultSnap.exists) {
      return res.status(404).json({ error: 'vault_not_found' });
    }
    const vault = vaultSnap.data();

    const sigHeader = String(req.headers['x-hub-signature-256'] || '');
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const expectedSig =
      'sha256=' + crypto.createHmac('sha256', vault.webhookSecret).update(rawBody).digest('hex');

    if (!timingSafeHexEqual(sigHeader, expectedSig)) {
      return res.status(401).json({ error: 'invalid_webhook_signature' });
    }

    const eventType = String(req.headers['x-github-event'] || 'unknown');
    if (eventType === 'ping') {
      return res.json({ ok: true, pong: true, repoSlug: vault.repoSlug });
    }

    const ts = nowIso();
    if (eventType === 'pull_request' && req.body?.action === 'closed' && req.body?.pull_request?.merged) {
      const pr = req.body.pull_request;
      const record = {
        orgId: vault.orgId,
        vaultId,
        repoSlug: vault.repoSlug,
        kind: 'pr_merged',
        branch: String(pr.base?.ref || 'main').slice(0, 80),
        headSha: String(pr.merge_commit_sha || pr.head?.sha || '').slice(0, 40),
        title: `PR #${pr.number}: ${String(pr.title || '').slice(0, 140)}`,
        summary: String(pr.body || 'Merged pull request without body summary.').slice(0, 600),
        author: String(pr.user?.login || 'github-bot').slice(0, 64),
        url: String(pr.html_url || '').slice(0, 256),
        createdAt: ts,
      };
      const saved = await db.collection('ciEvents').add(record);
      return res.status(201).json({ ok: true, eventId: saved.id, kind: record.kind });
    }

    if (
      (eventType === 'workflow_run' && req.body?.workflow_run?.conclusion === 'failure') ||
      (eventType === 'check_run' && req.body?.check_run?.conclusion === 'failure')
    ) {
      const run = req.body.workflow_run || req.body.check_run;
      const record = {
        orgId: vault.orgId,
        vaultId,
        repoSlug: vault.repoSlug,
        kind: 'ci_dead_end',
        branch: String(run.head_branch || run.check_suite?.head_branch || 'main').slice(0, 80),
        headSha: String(run.head_sha || '').slice(0, 40),
        title: `CI failure: ${String(run.name || 'workflow').slice(0, 120)}`,
        summary: String(
          run.output?.summary || run.conclusion || 'Workflow failed on commit.'
        ).slice(0, 600),
        author: String(run.actor?.login || 'github-actions').slice(0, 64),
        url: String(run.html_url || '').slice(0, 256),
        createdAt: ts,
      };
      const saved = await db.collection('ciEvents').add(record);
      return res.status(201).json({ ok: true, eventId: saved.id, kind: record.kind });
    }

    res.json({ ok: true, ignored: true, eventType });
  } catch (err) {
    res.status(500).json({ error: 'webhook_processing_failed', message: String(err) });
  }
});

// --- Phase 4: Freemium Plan Catalog, Stripe-Ready Billing & Upgrade Requests ---

const PLAN_CATALOG = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Free forever on your computer, plus private sync across two laptops.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    maxDevices: PLAN_LIMITS.free.maxDevices,
    maxBundles: PLAN_LIMITS.free.maxBundles,
    highlights: [
      'Unlimited local memory on your computer',
      'Works with Claude, Cursor, Antigravity, Codex & Windsurf',
      'Private cloud sync across up to 2 devices',
      'Automatic password and API key hiding',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For power builders working across laptops, cloud desktops, and large projects.',
    monthlyUsd: 12,
    yearlyUsd: 10,
    maxDevices: PLAN_LIMITS.pro.maxDevices,
    maxBundles: PLAN_LIMITS.pro.maxBundles,
    popular: true,
    highlights: [
      'Everything in Free',
      'Up to 10 synced computers & cloud workspaces',
      '5,000 encrypted sync history checkpoints',
      'Priority email support from engineers',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    tagline: 'Shared encrypted memory vaults so your whole engineering team never repeats a mistake.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    perSeat: true,
    maxDevices: PLAN_LIMITS.team.maxDevices,
    maxBundles: PLAN_LIMITS.team.maxBundles,
    highlights: [
      'Everything in Pro, per team member',
      'Shared repository vaults with personal drafts kept private',
      'GitHub PR & CI failure memory automation',
      'Role-based access & instant offboarding revocation',
    ],
  },
];

function getStripePriceId(plan, interval) {
  const key = `STRIPE_PRICE_${String(plan).toUpperCase()}_${String(interval).toUpperCase()}`;
  return (process.env[key] || '').trim();
}

function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!sigHeader || !secret) return false;
  const parts = String(sigHeader)
    .split(',')
    .map((p) => p.trim());
  const tsPart = parts.find((p) => p.startsWith('t='));
  const v1Parts = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!tsPart || v1Parts.length === 0) return false;

  const ts = Number(tsPart.slice(2));
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }

  const signedPayload = `${ts}.${rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  return v1Parts.some((sig) => timingSafeHexEqual(sig, expected));
}

app.get('/api/v1/billing/plans', (_req, res) => {
  res.json({
    plans: PLAN_CATALOG,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
  });
});

app.get('/api/v1/billing/status', requireAuth, async (req, res) => {
  try {
    const { data: account } = await ensureAccount(req.user.uid, req.user.email);
    const [devicesSnap, reqSnap, eventsSnap] = await Promise.all([
      db.collection('devices').where('ownerId', '==', req.user.uid).get(),
      db.collection('upgradeRequests').where('ownerId', '==', req.user.uid).get(),
      db.collection('billingEvents').where('ownerId', '==', req.user.uid).get(),
    ]);

    const activeDevices = devicesSnap.docs.filter((d) => d.data().status === 'active').length;
    const requests = reqSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 5);
    const events = eventsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 10);

    res.json({
      plan: account.plan || 'free',
      maxDevices: account.maxDevices ?? PLAN_LIMITS.free.maxDevices,
      activeDevices,
      maxBundles: account.maxBundles ?? PLAN_LIMITS.free.maxBundles,
      bundleCount: account.bundleCount ?? 0,
      subscriptionStatus: account.subscriptionStatus || (account.plan === 'free' ? 'free' : 'active'),
      hasStripeCustomer: Boolean(account.stripeCustomerId),
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      plans: PLAN_CATALOG,
      upgradeRequests: requests,
      billingEvents: events,
    });
  } catch (err) {
    res.status(500).json({ error: 'billing_status_failed', message: String(err) });
  }
});

app.post('/api/v1/billing/checkout', requireAuth, async (req, res) => {
  try {
    const plan = String(req.body?.plan || '').trim().toLowerCase();
    const interval = String(req.body?.interval || 'monthly').trim().toLowerCase();
    if (plan !== 'pro' && plan !== 'team') {
      return res.status(400).json({ error: 'invalid_plan', message: 'Choose Pro or Team plan.' });
    }
    if (interval !== 'monthly' && interval !== 'yearly') {
      return res.status(400).json({ error: 'invalid_interval', message: 'Choose monthly or yearly billing.' });
    }

    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    const priceId = getStripePriceId(plan, interval);

    if (stripeKey && priceId) {
      const origin = inferPublicOrigin(req);
      const form = new URLSearchParams({
        mode: 'subscription',
        'line_items[0][price]': priceId,
        'line_items[0][quantity]': '1',
        client_reference_id: req.user.uid,
        customer_email: req.user.email || '',
        success_url: `${origin}/app/billing?checkout=success`,
        cancel_url: `${origin}/app/billing?checkout=cancelled`,
        'metadata[uid]': req.user.uid,
        'metadata[plan]': plan,
        'metadata[interval]': interval,
      });

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const session = await stripeRes.json();
      if (!stripeRes.ok || !session.url) {
        return res.status(502).json({
          error: 'stripe_checkout_failed',
          message: session?.error?.message || 'Could not initialize payment session.',
        });
      }
      return res.json({ mode: 'stripe', url: session.url, sessionId: session.id });
    }

    // Early-access self-serve upgrade request when Stripe keys are not yet attached
    const ts = nowIso();
    const record = {
      ownerId: req.user.uid,
      email: req.user.email || '',
      requestedPlan: plan,
      interval,
      status: 'requested',
      createdAt: ts,
    };
    const saved = await db.collection('upgradeRequests').add(record);
    return res.status(201).json({
      mode: 'early_access',
      ok: true,
      requestId: saved.id,
      request: { id: saved.id, ...record },
      message: `Your ${plan.toUpperCase()} (${interval}) upgrade request is recorded. We will activate your workspace and email you directly.`,
    });
  } catch (err) {
    res.status(500).json({ error: 'checkout_failed', message: String(err) });
  }
});

app.post('/api/v1/billing/portal', requireAuth, async (req, res) => {
  try {
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    const { data: account } = await ensureAccount(req.user.uid, req.user.email);
    if (!stripeKey || !account.stripeCustomerId) {
      return res.status(400).json({
        error: 'portal_unavailable',
        message: 'Billing portal is available after your first paid subscription invoice.',
      });
    }
    const origin = inferPublicOrigin(req);
    const form = new URLSearchParams({
      customer: account.stripeCustomerId,
      return_url: `${origin}/app/billing`,
    });
    const stripeRes = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const session = await stripeRes.json();
    if (!stripeRes.ok || !session.url) {
      return res.status(502).json({
        error: 'stripe_portal_failed',
        message: session?.error?.message || 'Could not open billing portal.',
      });
    }
    return res.json({ url: session.url });
  } catch (err) {
    res.status(500).json({ error: 'portal_failed', message: String(err) });
  }
});

app.post('/api/v1/webhooks/stripe', async (req, res) => {
  try {
    const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const sigHeader = String(req.headers['stripe-signature'] || '');
    if (!secret || !verifyStripeSignature(rawBody, sigHeader, secret)) {
      return res.status(401).json({ error: 'invalid_stripe_signature' });
    }

    const event = req.body;
    const type = String(event?.type || '');
    const obj = event?.data?.object || {};
    const ts = nowIso();

    if (type === 'checkout.session.completed') {
      const uid = String(obj.client_reference_id || obj.metadata?.uid || '').trim();
      const plan = String(obj.metadata?.plan || 'pro').trim().toLowerCase();
      if (uid && PLAN_LIMITS[plan]) {
        const limits = PLAN_LIMITS[plan];
        await db.collection('accounts').doc(uid).set(
          {
            ownerId: uid,
            plan,
            maxDevices: limits.maxDevices,
            maxBundles: limits.maxBundles,
            stripeCustomerId: String(obj.customer || ''),
            subscriptionStatus: 'active',
            updatedAt: ts,
          },
          { merge: true }
        );
        await db.collection('billingEvents').add({
          ownerId: uid,
          eventType: type,
          plan,
          amountCents: Number(obj.amount_total || 0),
          currency: String(obj.currency || 'usd'),
          createdAt: ts,
        });
      }
    } else if (type === 'customer.subscription.deleted') {
      const customerId = String(obj.customer || '').trim();
      if (customerId) {
        const snap = await db.collection('accounts').where('stripeCustomerId', '==', customerId).get();
        for (const docSnap of snap.docs) {
          await docSnap.ref.update({
            plan: 'free',
            maxDevices: PLAN_LIMITS.free.maxDevices,
            maxBundles: PLAN_LIMITS.free.maxBundles,
            subscriptionStatus: 'canceled',
            updatedAt: ts,
          });
          await db.collection('billingEvents').add({
            ownerId: docSnap.id,
            eventType: type,
            plan: 'free',
            amountCents: 0,
            currency: 'usd',
            createdAt: ts,
          });
        }
      }
    }

    res.json({ received: true });
  } catch (err) {
    res.status(500).json({ error: 'stripe_webhook_failed', message: String(err) });
  }
});

// --- Phase 5: Public Enterprise & Support Inquiry Endpoint (Rate-Limited) ---

const CONTACT_WINDOW_MS = 10 * 60 * 1000;
const CONTACT_MAX_PER_IP = 5;
const contactRateMap = new Map();

function isContactRateLimited(ip) {
  const now = Date.now();
  const hits = (contactRateMap.get(ip) || []).filter((ts) => now - ts < CONTACT_WINDOW_MS);
  if (hits.length >= CONTACT_MAX_PER_IP) {
    contactRateMap.set(ip, hits);
    return true;
  }
  hits.push(now);
  contactRateMap.set(ip, hits);
  return false;
}

const VALID_TEAM_SIZES = new Set(['1-5', '6-20', '21-100', '100+']);
const VALID_TOPICS = new Set(['enterprise', 'team-onboarding', 'support', 'security']);

app.post('/api/v1/contact', async (req, res) => {
  try {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();
    if (isContactRateLimited(ip)) {
      return res.status(429).json({
        error: 'rate_limited',
        message: 'Too many requests. Please wait a few minutes before sending another message.',
      });
    }

    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const teamSize = String(req.body?.teamSize || '6-20').trim();
    const topic = String(req.body?.topic || 'enterprise').trim();
    const message = String(req.body?.message || '').trim();

    if (!name || name.length > 100) {
      return res.status(400).json({ error: 'invalid_name', message: 'Please enter your name.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'invalid_email', message: 'Please enter a valid work email.' });
    }
    if (!VALID_TEAM_SIZES.has(teamSize)) {
      return res.status(400).json({ error: 'invalid_team_size', message: 'Select a valid team size.' });
    }
    if (!VALID_TOPICS.has(topic)) {
      return res.status(400).json({ error: 'invalid_topic', message: 'Select a valid inquiry topic.' });
    }
    if (message.length < 10 || message.length > 2000) {
      return res.status(400).json({
        error: 'invalid_message',
        message: 'Please tell us a little about your team or question (at least 10 characters).',
      });
    }

    const ts = nowIso();
    const saved = await db.collection('salesInquiries').add({
      name,
      email,
      teamSize,
      topic,
      message,
      status: 'new',
      createdAt: ts,
    });
    res.status(201).json({
      ok: true,
      inquiryId: saved.id,
      message: 'Thanks for reaching out. Our team will reply to your email within one business day.',
    });
  } catch (err) {
    res.status(500).json({ error: 'contact_submit_failed', message: String(err) });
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
