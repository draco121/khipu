import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase.js';

const HEX_16_RE = /^[a-f0-9]{16}$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function getInitialTab() {
  if (window.location.pathname.startsWith('/cli-auth')) {
    return 'pair';
  }
  return 'overview';
}

function getInitialCode() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('code') || '').trim().toUpperCase();
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState(getInitialTab);
  const [account, setAccount] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deltas, setDeltas] = useState([]);
  const [expandedDelta, setExpandedDelta] = useState(null);

  const [deviceName, setDeviceName] = useState('');
  const [devicePlatform, setDevicePlatform] = useState('linux-x86_64');
  const [deviceFingerprint, setDeviceFingerprint] = useState('');

  const [pairCode, setPairCode] = useState(getInitialCode);
  const [statusMsg, setStatusMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);
  const [busy, setBusy] = useState(false);

  const origin = useMemo(() => window.location.origin, []);
  const standaloneUrl = useMemo(() => {
    const url = new URL(window.location.href);
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost';
    }
    return url.toString();
  }, []);

  useEffect(() => {
    if (window.self !== window.top) {
      setShowBrowserFallback(true);
    }
  }, []);

  useEffect(() => {
    let unsubAccount = null;
    let unsubDevices = null;
    let unsubDeltas = null;

    const cleanupListeners = () => {
      unsubAccount?.();
      unsubDevices?.();
      unsubDeltas?.();
      unsubAccount = null;
      unsubDevices = null;
      unsubDeltas = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (currentUser) => {
      cleanupListeners();
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setAccount(null);
        setDevices([]);
        setDeltas([]);
        return;
      }

      // Initialize free-tier account entitlement record on server if first visit
      try {
        const idToken = await currentUser.getIdToken();
        await fetch('/api/v1/account', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
      } catch (err) {
        console.warn('Account bootstrap note:', err);
      }

      unsubAccount = onSnapshot(
        doc(db, 'accounts', currentUser.uid),
        (snap) => {
          setAccount(snap.exists() ? snap.data() : null);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, `accounts/${currentUser.uid}`);
          } catch (formatted) {
            setErrorMsg(formatted.message);
          }
        }
      );

      unsubDevices = onSnapshot(
        query(collection(db, 'devices'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.lastSyncAt || '').localeCompare(String(a.lastSyncAt || '')));
          setDevices(rows);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'devices');
          } catch (formatted) {
            setErrorMsg(formatted.message);
          }
        }
      );

      unsubDeltas = onSnapshot(
        query(collection(db, 'syncDeltas'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => Number(b.seq || 0) - Number(a.seq || 0));
          setDeltas(rows);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'syncDeltas');
          } catch (formatted) {
            setErrorMsg(formatted.message);
          }
        }
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  async function ensureSignedIn() {
    if (auth.currentUser) {
      return auth.currentUser;
    }
    try {
      const cred = await signInWithGoogle();
      return cred?.user ?? auth.currentUser;
    } catch (err) {
      const code = err?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowBrowserFallback(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in could not be completed.');
      return null;
    }
  }

  async function handleAddDevice(e) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const trimmedName = deviceName.trim();
    const fp = deviceFingerprint.trim().toLowerCase();
    if (!trimmedName || trimmedName.length > 80) {
      setErrorMsg('Enter a device name (1-80 characters).');
      return;
    }
    if (!HEX_16_RE.test(fp)) {
      setErrorMsg('Key fingerprint must be 16 lowercase hex characters (run `khipu whoami`).');
      return;
    }

    setBusy(true);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return;

      const ts = new Date().toISOString();
      await addDoc(collection(db, 'devices'), {
        ownerId: activeUser.uid,
        name: trimmedName,
        platform: devicePlatform,
        keyFingerprint: fp,
        status: 'active',
        createdAt: ts,
        lastSyncAt: ts,
      });
      setDeviceName('');
      setDeviceFingerprint('');
      setStatusMsg(`Registered device "${trimmedName}".`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'devices');
      } catch (formatted) {
        setErrorMsg(formatted.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleDevice(device) {
    setErrorMsg(null);
    setStatusMsg(null);
    const nextStatus = device.status === 'active' ? 'revoked' : 'active';
    try {
      await updateDoc(doc(db, 'devices', device.id), {
        status: nextStatus,
        lastSyncAt: new Date().toISOString(),
      });
      setStatusMsg(
        nextStatus === 'revoked'
          ? `Revoked sync access for "${device.name}".`
          : `Re-enabled sync access for "${device.name}".`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `devices/${device.id}`);
      } catch (formatted) {
        setErrorMsg(formatted.message);
      }
    }
  }

  async function handleDeleteDevice(device) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteDoc(doc(db, 'devices', device.id));
      setStatusMsg(`Removed device "${device.name}".`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `devices/${device.id}`);
      } catch (formatted) {
        setErrorMsg(formatted.message);
      }
    }
  }

  async function handleApproveCli(e) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const normalized = pairCode.trim().toUpperCase();
    if (!CODE_RE.test(normalized)) {
      setErrorMsg('Pairing code must match XXXX-YYYY format.');
      return;
    }

    setBusy(true);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return;

      const idToken = await activeUser.getIdToken(true);
      const res = await fetch('/api/v1/cli-auth/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          code: normalized,
          refreshToken: activeUser.refreshToken,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(payload.message || payload.error || 'Could not approve CLI pairing code.');
        return;
      }
      setStatusMsg(
        `Device "${payload.deviceName}" approved! Return to your terminal — khipu login will complete automatically.`
      );
      setPairCode('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval request failed.');
    } finally {
      setBusy(false);
    }
  }

  const activeDeviceCount = devices.filter((d) => d.status === 'active').length;
  const maxDevices = account?.maxDevices ?? 2;
  const maxBundles = account?.maxBundles ?? 100;
  const totalEvents = deltas.reduce((sum, d) => sum + Number(d.eventCount || 0), 0);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">K</div>
          <div>
            <h1>Khipu Cloud</h1>
            <span>Zero-Knowledge Cross-Harness Memory Sync</span>
          </div>
        </div>

        <nav className="nav">
          <button
            type="button"
            className={`tab-btn ${tab === 'overview' ? 'active' : ''}`}
            onClick={() => setTab('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'devices' ? 'active' : ''}`}
            onClick={() => setTab('devices')}
          >
            Devices ({activeDeviceCount})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'vault' ? 'active' : ''}`}
            onClick={() => setTab('vault')}
          >
            Encrypted Vault ({deltas.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'pair' ? 'active' : ''}`}
            onClick={() => setTab('pair')}
          >
            CLI Pairing
          </button>
        </nav>

        <div className="auth-controls">
          {authReady && user ? (
            <>
              <span className="user-pill">{user.email}</span>
              <button type="button" className="btn btn-sm" onClick={() => signOutUser()}>
                Sign out
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => ensureSignedIn()}>
              Sign in with Google
            </button>
          )}
        </div>
      </header>

      {showBrowserFallback && !user && (
        <div className="alert alert-warn" role="status">
          <span>
            Signing in inside an embedded preview may be blocked by browser popup rules.
          </span>
          <a
            className="btn btn-sm btn-primary"
            href={standaloneUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open in Browser to Sign In
          </a>
        </div>
      )}

      {errorMsg && (
        <div className="alert alert-error" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="btn btn-sm" onClick={() => setErrorMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="alert alert-success" role="status">
          <span>{statusMsg}</span>
          <button type="button" className="btn btn-sm" onClick={() => setStatusMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {tab === 'overview' && (
        <>
          <section className="hero">
            <h2>Carry Verified Coding Memory Across Every Agent Harness</h2>
            <p>
              Pair your machines with Khipu Cloud to sync end-to-end encrypted{' '}
              <strong>XChaCha20-Poly1305</strong> memory ledgers across Claude Code, Antigravity,
              Codex, Cursor, and OpenCode. Plaintext secrets and source code never leave your
              devices.
            </p>
            <div className="code-block">
              <div># 1. Pair this machine with your Khipu Cloud account</div>
              <div>khipu login --server {origin}</div>
              <div>&nbsp;</div>
              <div># 2. Register MCP tools across all installed harnesses &amp; install auto-start watcher</div>
              <div>khipu setup &amp;&amp; khipu daemon install</div>
              <div>&nbsp;</div>
              <div># 3. Two-way end-to-end encrypted CRDT sync across devices</div>
              <div>khipu remote sync {origin}</div>
            </div>
          </section>

          <section className="grid">
            <div className="card">
              <h3>Current Plan</h3>
              <div className="stat-value">
                <span className="badge badge-plan">{(account?.plan || 'free').toUpperCase()}</span>
              </div>
              <p>
                Local-first CLI, AST anchors, and hybrid recall stay free forever. Cloud sync
                includes {maxDevices} active devices and {maxBundles} encrypted deltas.
              </p>
            </div>

            <div className="card">
              <h3>Linked Devices</h3>
              <div className="stat-value">
                {activeDeviceCount} / {maxDevices}
              </div>
              <p>Revoke lost machines instantly to halt remote sync pushes.</p>
              <div className="meter">
                <div
                  className="meter-fill"
                  style={{ width: `${Math.min(100, (activeDeviceCount / maxDevices) * 100)}%` }}
                />
              </div>
            </div>

            <div className="card">
              <h3>Encrypted Deltas</h3>
              <div className="stat-value">
                {deltas.length} / {maxBundles}
              </div>
              <p>
                {totalEvents} sealed CRDT ledger event(s) stored strictly as authenticated
                ciphertext.
              </p>
              <div className="meter">
                <div
                  className="meter-fill"
                  style={{ width: `${Math.min(100, (deltas.length / maxBundles) * 100)}%` }}
                />
              </div>
            </div>
          </section>
        </>
      )}

      {tab === 'devices' && (
        <section className="card">
          <h3>Linked Developer Machines</h3>
          <p>
            Pair automatically with <span className="mono">khipu login --server {origin}</span> or
            register a machine fingerprint below.
          </p>

          <form onSubmit={handleAddDevice}>
            <div className="form-row">
              <label>
                Device Name
                <input
                  type="text"
                  maxLength={80}
                  placeholder="MacBook Pro M4"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                />
              </label>
              <label>
                Platform
                <select
                  value={devicePlatform}
                  onChange={(e) => setDevicePlatform(e.target.value)}
                >
                  <option value="macos-aarch64">macOS (Apple Silicon)</option>
                  <option value="macos-x86_64">macOS (Intel)</option>
                  <option value="linux-x86_64">Linux (x86_64)</option>
                  <option value="linux-aarch64">Linux (ARM64)</option>
                  <option value="windows-x86_64">Windows (x86_64)</option>
                </select>
              </label>
              <label>
                Key Fingerprint (16 hex)
                <input
                  type="text"
                  maxLength={16}
                  placeholder="a1b2c3d4e5f60718"
                  value={deviceFingerprint}
                  onChange={(e) => setDeviceFingerprint(e.target.value)}
                />
              </label>
            </div>
            <div style={{ marginTop: 14 }}>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {user ? 'Register Device' : 'Sign in with Google & Register'}
              </button>
            </div>
          </form>

          {devices.length > 0 ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Platform</th>
                  <th>Key Fingerprint</th>
                  <th>Status</th>
                  <th>Last Sync</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    <td className="mono">{d.platform}</td>
                    <td className="mono">{d.keyFingerprint}</td>
                    <td>
                      <span
                        className={`badge ${
                          d.status === 'active' ? 'badge-active' : 'badge-revoked'
                        }`}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td className="mono">{String(d.lastSyncAt || '').slice(0, 19)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleToggleDevice(d)}
                        >
                          {d.status === 'active' ? 'Revoke' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => handleDeleteDevice(d)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p style={{ marginTop: 18 }}>
              {user
                ? 'No machines paired yet. Run khipu login from your terminal or register one above.'
                : 'Sign in with Google to inspect and manage your linked machines.'}
            </p>
          )}
        </section>
      )}

      {tab === 'vault' && (
        <section className="card">
          <h3>Zero-Knowledge Encrypted Vault</h3>
          <p>
            Every delta stored in Khipu Cloud is sealed client-side with{' '}
            <strong>XChaCha20-Poly1305</strong> using a key derived from your local{' '}
            <span className="mono">~/.khipu/key.ed25519</span>. Only ciphertext envelopes and
            non-secret routing hashes exist on the server.
          </p>

          {deltas.length > 0 ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Digest</th>
                  <th>Key Fingerprint</th>
                  <th>Events</th>
                  <th>Cipher</th>
                  <th>Synced At</th>
                  <th>Envelope</th>
                </tr>
              </thead>
              <tbody>
                {deltas.map((delta) => (
                  <React.Fragment key={delta.id}>
                    <tr>
                      <td className="mono">{delta.bundleDigest}</td>
                      <td className="mono">{delta.keyFingerprint}</td>
                      <td>{delta.eventCount}</td>
                      <td className="mono">{delta.algorithm}</td>
                      <td className="mono">{String(delta.createdAt || '').slice(0, 19)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setExpandedDelta(expandedDelta === delta.id ? null : delta.id)
                          }
                        >
                          {expandedDelta === delta.id ? 'Hide' : 'Inspect'}
                        </button>
                      </td>
                    </tr>
                    {expandedDelta === delta.id && (
                      <tr>
                        <td colSpan={6}>
                          <div className="cipher-preview">
                            <div>
                              <strong>Nonce (24B):</strong> {delta.nonceHex}
                            </div>
                            <div style={{ marginTop: 6 }}>
                              <strong>Ciphertext ({Math.floor((delta.ciphertextHex?.length || 0) / 2)} bytes):</strong>{' '}
                              {(delta.ciphertextHex || '').slice(0, 320)}
                              {(delta.ciphertextHex || '').length > 320 ? '…' : ''}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          ) : (
            <p style={{ marginTop: 18 }}>
              {user
                ? 'Your encrypted vault is empty. Run `khipu remote sync` from any paired machine to push sealed memory deltas.'
                : 'Sign in with Google to inspect your encrypted sync vault.'}
            </p>
          )}
        </section>
      )}

      {tab === 'pair' && (
        <section className="card" style={{ maxWidth: 520 }}>
          <h3>Approve CLI Device Login</h3>
          <p>
            Run <span className="mono">khipu login --server {origin}</span> in your terminal, then
            enter the 8-character pairing code shown there to authorize encrypted cloud sync.
          </p>

          <form onSubmit={handleApproveCli} style={{ marginTop: 16 }}>
            <label>
              Pairing Code
              <input
                type="text"
                maxLength={9}
                placeholder="ABCD-2345"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                style={{ fontFamily: 'var(--mono)', fontSize: 18, letterSpacing: '0.08em' }}
              />
            </label>
            <div style={{ marginTop: 16 }}>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {user ? 'Approve Device Pairing' : 'Sign in with Google & Approve'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
