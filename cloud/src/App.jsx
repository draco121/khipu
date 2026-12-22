import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  HardDrive,
  KeyRound,
  Laptop,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  ShieldOff,
  Terminal,
  TerminalSquare,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase.js';
import {
  CliHandshakeVector,
  EmptyMachinesVector,
  EmptyVaultVector,
  KhipuMark,
  ZeroKnowledgeSchematic,
} from './components/Vectors.jsx';
import TeamsView from './components/TeamsView.jsx';
import LandingView from './components/LandingView.jsx';
import DaemonView from './components/DaemonView.jsx';
import { DocsView, LegalView, SecurityView } from './components/DocsAndSecurityView.jsx';

const HEX_16_RE = /^[a-f0-9]{16}$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const PLATFORM_LABELS = {
  'macos-aarch64': 'macOS (Apple Silicon)',
  'macos-x86_64': 'macOS (Intel)',
  'linux-x86_64': 'Linux (x86_64)',
  'linux-aarch64': 'Linux (ARM64)',
  'windows-x86_64': 'Windows (x86_64)',
};

function routeFromPathname(pathname) {
  if (pathname.startsWith('/console')) return 'trail';
  if (pathname.startsWith('/devices') || pathname.startsWith('/machines')) return 'devices';
  if (pathname.startsWith('/daemon')) return 'daemon';
  if (pathname.startsWith('/teams')) return 'teams';
  if (pathname.startsWith('/cli-auth')) return 'pair';
  if (pathname.startsWith('/security')) return 'security';
  if (pathname.startsWith('/docs')) return 'docs';
  if (pathname.startsWith('/legal')) return 'legal';
  return 'landing';
}

function pathnameFromRoute(route) {
  if (route === 'trail') return '/console';
  if (route === 'devices') return '/devices';
  if (route === 'daemon') return '/daemon';
  if (route === 'teams') return '/teams';
  if (route === 'pair') return '/cli-auth';
  if (route === 'security') return '/security';
  if (route === 'docs') return '/docs';
  if (route === 'legal') return '/legal';
  return '/';
}

function getInitialCode() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('code') || '').trim().toUpperCase();
}

function formatTimestamp(iso) {
  if (!iso) return 'Not yet synced';
  return String(iso).replace('T', ' ').slice(0, 19) + ' UTC';
}

function formatBytes(hex) {
  const bytes = Math.floor((hex?.length || 0) / 2);
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

function PlatformIcon({ platform }) {
  if (String(platform || '').startsWith('linux')) {
    return <TerminalSquare size={15} strokeWidth={1.6} aria-hidden="true" />;
  }
  if (String(platform || '').startsWith('windows')) {
    return <Monitor size={15} strokeWidth={1.6} aria-hidden="true" />;
  }
  return <Laptop size={15} strokeWidth={1.6} aria-hidden="true" />;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [route, setRoute] = useState(() => routeFromPathname(window.location.pathname));

  const [account, setAccount] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deltas, setDeltas] = useState([]);

  const [expandedDelta, setExpandedDelta] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFingerprint, setFilterFingerprint] = useState('all');

  const [showAddForm, setShowAddForm] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [devicePlatform, setDevicePlatform] = useState('macos-aarch64');
  const [deviceFingerprint, setDeviceFingerprint] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const [pairCode, setPairCode] = useState(getInitialCode);
  const [banner, setBanner] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showQuickstart, setShowQuickstart] = useState(true);

  const undoTimerRef = useRef(null);
  const copyTimerRef = useRef(null);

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
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(routeFromPathname(window.location.pathname));
      setConfirmDeleteId(null);
      setMobileNavOpen(false);
      const code = getInitialCode();
      if (code) setPairCode(code);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  function navigate(nextRoute, event) {
    if (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
    }
    const targetPath = pathnameFromRoute(nextRoute);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(nextRoute);
    setConfirmDeleteId(null);
    setMobileNavOpen(false);
  }

  function showNotice(text, tone = 'ok', undoAction = null) {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setBanner({ text, tone, undoAction });
    if (undoAction) {
      undoTimerRef.current = setTimeout(() => {
        setBanner((curr) => (curr?.undoAction === undoAction ? null : curr));
      }, 8000);
    }
  }

  async function copyText(id, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setErrorMsg('Clipboard access was blocked by the browser.');
    }
  }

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
        setDataLoaded(true);
        return;
      }

      setDataLoaded(false);
      let loadedDevices = false;
      let loadedDeltas = false;
      const markReady = () => {
        if (loadedDevices && loadedDeltas) {
          setDataLoaded(true);
        }
      };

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
          loadedDevices = true;
          markReady();
        },
        (err) => {
          loadedDevices = true;
          markReady();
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
          loadedDeltas = true;
          markReady();
        },
        (err) => {
          loadedDeltas = true;
          markReady();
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

    const trimmedName = deviceName.trim();
    const fp = deviceFingerprint.trim().toLowerCase();
    if (!trimmedName || trimmedName.length > 80) {
      setErrorMsg('Enter a machine name between 1 and 80 characters.');
      return;
    }
    if (!HEX_16_RE.test(fp)) {
      setErrorMsg('Key fingerprint must be 16 lowercase hex characters (run khipu whoami).');
      return;
    }

    setBusy(true);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return;

      const idToken = await activeUser.getIdToken();
      const res = await fetch('/api/v1/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: trimmedName,
          platform: devicePlatform,
          keyFingerprint: fp,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(payload.message || payload.error || 'Could not register machine.');
        return;
      }
      setDeviceName('');
      setDeviceFingerprint('');
      setShowAddForm(false);
      showNotice(`Registered machine "${trimmedName}".`, 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not register machine.');
    } finally {
      setBusy(false);
    }
  }

  async function setDeviceStatus(device, nextStatus, allowUndo) {
    setErrorMsg(null);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return;

      const idToken = await activeUser.getIdToken();
      const res = await fetch(`/api/v1/devices/${encodeURIComponent(device.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(payload.message || payload.error || 'Could not update machine status.');
        return;
      }
      if (nextStatus === 'revoked') {
        showNotice(
          `Revoked sync access for "${device.name}".`,
          'warn',
          allowUndo ? () => setDeviceStatus(device, 'active', false) : null
        );
      } else {
        showNotice(`Restored sync access for "${device.name}".`, 'ok');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update machine status.');
    }
  }

  async function handleDeleteDevice(device) {
    setErrorMsg(null);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return;

      const idToken = await activeUser.getIdToken();
      const res = await fetch(`/api/v1/devices/${encodeURIComponent(device.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(payload.message || payload.error || 'Could not delete machine.');
        return;
      }
      setConfirmDeleteId(null);
      showNotice(`Deleted machine "${device.name}".`, 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete machine.');
    }
  }

  async function handleApproveCli(e) {
    e.preventDefault();
    setErrorMsg(null);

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
      showNotice(
        `Approved "${payload.deviceName}". Return to your terminal to finish khipu login.`,
        'ok'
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

  const fingerprintToName = useMemo(() => {
    const map = new Map();
    for (const d of devices) {
      if (d.keyFingerprint && !map.has(d.keyFingerprint)) {
        map.set(d.keyFingerprint, d.name);
      }
    }
    return map;
  }, [devices]);

  const distinctFingerprints = useMemo(() => {
    const set = new Set();
    for (const d of devices) {
      if (d.keyFingerprint) set.add(d.keyFingerprint);
    }
    for (const delta of deltas) {
      if (delta.keyFingerprint) set.add(delta.keyFingerprint);
    }
    return Array.from(set);
  }, [devices, deltas]);

  const filteredDeltas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deltas.filter((delta) => {
      if (filterFingerprint !== 'all' && delta.keyFingerprint !== filterFingerprint) {
        return false;
      }
      if (!q) return true;
      const digest = String(delta.bundleDigest || '').toLowerCase();
      const fp = String(delta.keyFingerprint || '').toLowerCase();
      const machineName = String(fingerprintToName.get(delta.keyFingerprint) || '').toLowerCase();
      return digest.includes(q) || fp.includes(q) || machineName.includes(q);
    });
  }, [deltas, filterFingerprint, searchQuery, fingerprintToName]);

  const isLoading = !authReady || (Boolean(user) && !dataLoaded);
  const setupCommands = [
    {
      id: 'cmd-login',
      label: '1. Pair this machine with your Khipu Cloud account',
      cmd: `khipu login --server ${origin}`,
    },
    {
      id: 'cmd-setup',
      label: '2. Register MCP tools across harnesses and enable auto-start watcher',
      cmd: 'khipu setup && khipu daemon install',
    },
    {
      id: 'cmd-sync',
      label: '3. Run two-way end-to-end encrypted CRDT sync',
      cmd: `khipu remote sync ${origin}`,
    },
  ];

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <div className="shell">
        <header className="topbar">
          <a className="wordmark" href="/" onClick={(e) => navigate('landing', e)}>
            <KhipuMark size={28} />
            <span>Khipu</span>
          </a>

          <nav
            id="primary-nav"
            className={`nav ${mobileNavOpen ? 'nav--open' : ''}`}
            aria-label="Primary"
          >
            <a
              className="nav-link"
              href="/"
              aria-current={route === 'landing' ? 'page' : undefined}
              onClick={(e) => navigate('landing', e)}
            >
              <Layers size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Overview</span>
            </a>
            <a
              className="nav-link"
              href="/console"
              aria-current={route === 'trail' ? 'page' : undefined}
              onClick={(e) => navigate('trail', e)}
            >
              <Activity size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Sync trail</span>
              <span className="nav-count">{deltas.length}</span>
            </a>
            <a
              className="nav-link"
              href="/devices"
              aria-current={route === 'devices' ? 'page' : undefined}
              onClick={(e) => navigate('devices', e)}
            >
              <Laptop size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Machines</span>
              <span className="nav-count">{activeDeviceCount}</span>
            </a>
            <a
              className="nav-link"
              href="/daemon"
              aria-current={route === 'daemon' ? 'page' : undefined}
              onClick={(e) => navigate('daemon', e)}
            >
              <Cpu size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Daemon</span>
            </a>
            <a
              className="nav-link"
              href="/teams"
              aria-current={route === 'teams' ? 'page' : undefined}
              onClick={(e) => navigate('teams', e)}
            >
              <Users size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Teams</span>
            </a>
            <a
              className="nav-link"
              href="/cli-auth"
              aria-current={route === 'pair' ? 'page' : undefined}
              onClick={(e) => navigate('pair', e)}
            >
              <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Pair CLI</span>
            </a>
          </nav>

          <div className="operator-bar">
            {authReady && user ? (
              <>
                <span className="operator-email">
                  <ShieldCheck size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>{user.email}</span>
                </span>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => signOutUser()}
                >
                  <LogOut size={14} strokeWidth={1.7} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => ensureSignedIn()}
              >
                <LogIn size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>Sign in with Google</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn--sm mobile-menu-btn"
              aria-expanded={mobileNavOpen}
              aria-controls="primary-nav"
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? (
                <X size={16} strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Menu size={16} strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main id="main">
          {!online && (
            <div className="banner banner--warn" role="status">
              <span className="banner-copy">
                <WifiOff size={16} strokeWidth={1.7} aria-hidden="true" />
                <span>
                  Offline. Cloud sync is paused; your local Khipu CLI and MCP ledger keep working
                  normally.
                </span>
              </span>
            </div>
          )}

          {showBrowserFallback && !user && (
            <div className="banner banner--warn" role="status">
              <span className="banner-copy">
                <AlertTriangle size={16} strokeWidth={1.7} aria-hidden="true" />
                <span>
                  Embedded previews can block sign-in popups. Open Khipu Cloud in a standalone tab
                  to sign in.
                </span>
              </span>
              <a
                className="btn btn--sm btn--primary"
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>Open in browser</span>
                <ExternalLink size={13} strokeWidth={1.7} aria-hidden="true" />
              </a>
            </div>
          )}

          {errorMsg && (
            <div className="banner banner--bad" role="alert">
              <span className="banner-copy">
                <AlertTriangle size={16} strokeWidth={1.7} aria-hidden="true" />
                <span>{errorMsg}</span>
              </span>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => setErrorMsg(null)}
              >
                <X size={13} strokeWidth={1.7} aria-hidden="true" />
                <span>Dismiss</span>
              </button>
            </div>
          )}

          {banner && (
            <div className={`banner banner--${banner.tone}`} role="status">
              <span className="banner-copy">
                <CheckCircle2 size={16} strokeWidth={1.7} aria-hidden="true" />
                <span>{banner.text}</span>
              </span>
              <div className="banner-actions">
                {banner.undoAction && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => {
                      const fn = banner.undoAction;
                      setBanner(null);
                      fn();
                    }}
                  >
                    <RotateCcw size={13} strokeWidth={1.7} aria-hidden="true" />
                    <span>Undo</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setBanner(null)}
                >
                  <X size={13} strokeWidth={1.7} aria-hidden="true" />
                  <span>Dismiss</span>
                </button>
              </div>
            </div>
          )}

          {route === 'trail' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Sync audit trail</h1>
                  <p>
                    End-to-end encrypted CRDT memory deltas sealed locally with XChaCha20-Poly1305
                    across Claude Code, Antigravity, Codex, Cursor, and OpenCode.
                  </p>
                </div>
                <a
                  className="btn btn--primary"
                  href="/cli-auth"
                  onClick={(e) => navigate('pair', e)}
                >
                  <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>Pair a machine</span>
                </a>
              </div>

              <section className="panels panels--telemetry" aria-label="Vault telemetry">
                <div className="panel-cell">
                  <div className="metric-head">
                    <span className="metric-label">Plan</span>
                    <ShieldCheck size={15} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <div className="metric-value amber">
                    {(account?.plan || 'free').charAt(0).toUpperCase() +
                      (account?.plan || 'free').slice(1)}
                  </div>
                  <div className="metric-unit">Local CLI stays free forever</div>
                </div>

                <div className="panel-cell">
                  <div className="metric-head">
                    <span className="metric-label">Active machines</span>
                    <Cpu size={15} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <div className="metric-value">
                    {activeDeviceCount} / {maxDevices}
                  </div>
                  <div className="meter" aria-hidden="true">
                    <div
                      className="meter-fill meter-fill--amber"
                      style={{
                        transform: `scaleX(${Math.min(1, activeDeviceCount / Math.max(1, maxDevices))})`,
                      }}
                    />
                  </div>
                </div>

                <div className="panel-cell">
                  <div className="metric-head">
                    <span className="metric-label">Encrypted deltas</span>
                    <HardDrive size={15} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <div className="metric-value">
                    {deltas.length} / {maxBundles}
                  </div>
                  <div className="meter" aria-hidden="true">
                    <div
                      className="meter-fill"
                      style={{
                        transform: `scaleX(${Math.min(1, deltas.length / Math.max(1, maxBundles))})`,
                      }}
                    />
                  </div>
                </div>

                <div className="panel-cell">
                  <div className="metric-head">
                    <span className="metric-label">Sealed events</span>
                    <Layers size={15} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <div className="metric-value cool">{totalEvents}</div>
                  <div className="metric-unit">Authenticated ciphertext only</div>
                </div>
              </section>

              <section className="surface" aria-label="Encrypted sync deltas">
                <div className="disclosure-panel">
                  <button
                    type="button"
                    className="disclosure-btn"
                    aria-expanded={showQuickstart}
                    aria-controls="quickstart-panel"
                    onClick={() => setShowQuickstart((prev) => !prev)}
                  >
                    <span className="disclosure-summary-left">
                      {showQuickstart ? (
                        <ChevronDown size={15} strokeWidth={1.7} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={15} strokeWidth={1.7} aria-hidden="true" />
                      )}
                      <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>CLI quickstart</span>
                    </span>
                    <span className="chip chip--cool">
                      <Lock size={12} strokeWidth={1.8} aria-hidden="true" />
                      <span>XChaCha20-Poly1305</span>
                    </span>
                  </button>
                  {showQuickstart && (
                    <div id="quickstart-panel" className="disclosure-body">
                      <ZeroKnowledgeSchematic />
                      <div className="cmd-list">
                        {setupCommands.map((item) => (
                          <div className="cmd-line" key={item.id}>
                            <div className="cmd-text">
                              <span className="cmd-comment">{item.label}</span>
                              <code className="cmd-code">{item.cmd}</code>
                            </div>
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => copyText(item.id, item.cmd)}
                            >
                              {copiedId === item.id ? (
                                <>
                                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="toolbar">
                  <div className="toolbar-group">
                    <div className="search-box">
                      <Search size={14} strokeWidth={1.7} className="search-icon" aria-hidden="true" />
                      <input
                        type="search"
                        className="search-input"
                        aria-label="Filter sync deltas by digest or key fingerprint"
                        placeholder="Filter digest or fingerprint"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </div>
                    <select
                      aria-label="Filter by key fingerprint"
                      value={filterFingerprint}
                      onChange={(e) => setFilterFingerprint(e.target.value)}
                    >
                      <option value="all">All keys ({distinctFingerprints.length})</option>
                      {distinctFingerprints.map((fp) => (
                        <option key={fp} value={fp}>
                          {fingerprintToName.get(fp)
                            ? `${fingerprintToName.get(fp)} (${fp.slice(0, 8)})`
                            : fp}
                        </option>
                      ))}
                    </select>
                  </div>
                  <span className="measured-sm muted">
                    {filteredDeltas.length} of {deltas.length} envelopes
                  </span>
                </div>

                {isLoading ? (
                  <div aria-busy="true" aria-label="Loading encrypted deltas">
                    {[0, 1, 2].map((idx) => (
                      <div className="skeleton-row" key={idx}>
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                      </div>
                    ))}
                  </div>
                ) : !user ? (
                  <div className="empty-state">
                    <EmptyVaultVector />
                    <h2>Sign in to inspect your encrypted sync trail</h2>
                    <p>
                      Plaintext capsules stay on your machines. Sign in to view ciphertext delta
                      digests, verify machine sync timestamps, and manage linked devices.
                    </p>
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => ensureSignedIn()}
                    >
                      <LogIn size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Sign in with Google</span>
                    </button>
                  </div>
                ) : filteredDeltas.length === 0 ? (
                  <div className="empty-state">
                    <EmptyVaultVector />
                    <h2>
                      {deltas.length === 0
                        ? 'No encrypted deltas uploaded yet'
                        : 'No envelopes match that filter'}
                    </h2>
                    <p>
                      {deltas.length === 0
                        ? 'Run khipu login and khipu remote sync from any paired machine to upload your first sealed CRDT memory bundle.'
                        : 'Clear the digest filter or select all keys to view every sealed envelope.'}
                    </p>
                    {deltas.length > 0 && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          setSearchQuery('');
                          setFilterFingerprint('all');
                        }}
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Bundle digest</th>
                          <th>Origin key</th>
                          <th>Events</th>
                          <th>Size</th>
                          <th>Synced at</th>
                          <th>Envelope</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredDeltas.map((delta) => {
                          const isOpen = expandedDelta === delta.id;
                          const originName = fingerprintToName.get(delta.keyFingerprint);
                          const envelopeJson = JSON.stringify(
                            {
                              bundleDigest: delta.bundleDigest,
                              keyFingerprint: delta.keyFingerprint,
                              algorithm: delta.algorithm,
                              eventCount: delta.eventCount,
                              nonceHex: delta.nonceHex,
                              ciphertextHex: delta.ciphertextHex,
                              createdAt: delta.createdAt,
                            },
                            null,
                            2
                          );

                          return (
                            <React.Fragment key={delta.id}>
                              <tr className={isOpen ? 'is-expanded' : undefined}>
                                <td className="measured cool">{delta.bundleDigest}</td>
                                <td>
                                  <div className="cell-inline">
                                    <KeyRound size={14} strokeWidth={1.6} className="muted" aria-hidden="true" />
                                    <span className="measured-sm">
                                      {originName ? `${originName} · ${delta.keyFingerprint}` : delta.keyFingerprint}
                                    </span>
                                  </div>
                                </td>
                                <td className="measured">{delta.eventCount}</td>
                                <td className="measured-sm muted">{formatBytes(delta.ciphertextHex)}</td>
                                <td className="measured-sm muted">
                                  <span className="cell-inline">
                                    <Clock size={13} strokeWidth={1.6} aria-hidden="true" />
                                    <span>{formatTimestamp(delta.createdAt)}</span>
                                  </span>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    aria-expanded={isOpen}
                                    onClick={() => setExpandedDelta(isOpen ? null : delta.id)}
                                  >
                                    {isOpen ? (
                                      <ChevronDown size={14} strokeWidth={1.7} aria-hidden="true" />
                                    ) : (
                                      <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
                                    )}
                                    <span>{isOpen ? 'Hide' : 'Inspect'}</span>
                                  </button>
                                </td>
                              </tr>
                              {isOpen && (
                                <tr>
                                  <td colSpan={6} style={{ padding: 0 }}>
                                    <div className="drawer">
                                      <div className="drawer-head">
                                        <span className="chip chip--cool">
                                          <Lock size={12} strokeWidth={1.8} aria-hidden="true" />
                                          <span>{delta.algorithm || 'XChaCha20-Poly1305'}</span>
                                        </span>
                                        <div className="row-actions">
                                          <button
                                            type="button"
                                            className="btn btn--sm"
                                            onClick={() => copyText(`dig-${delta.id}`, delta.bundleDigest || '')}
                                          >
                                            {copiedId === `dig-${delta.id}` ? (
                                              <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                                            ) : (
                                              <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                                            )}
                                            <span>
                                              {copiedId === `dig-${delta.id}` ? 'Digest copied' : 'Copy digest'}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            className="btn btn--sm"
                                            onClick={() => copyText(`env-${delta.id}`, envelopeJson)}
                                          >
                                            {copiedId === `env-${delta.id}` ? (
                                              <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                                            ) : (
                                              <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                                            )}
                                            <span>
                                              {copiedId === `env-${delta.id}`
                                                ? 'Envelope copied'
                                                : 'Copy envelope JSON'}
                                            </span>
                                          </button>
                                        </div>
                                      </div>

                                      <div className="drawer-grid">
                                        <div>
                                          <div className="metric-label">Nonce (24 bytes)</div>
                                          <div className="measured-sm" style={{ wordBreak: 'break-all' }}>
                                            {delta.nonceHex}
                                          </div>
                                        </div>
                                        <div>
                                          <div className="metric-label">Key fingerprint</div>
                                          <div className="measured-sm amber">{delta.keyFingerprint}</div>
                                        </div>
                                        <div>
                                          <div className="metric-label">Ciphertext payload</div>
                                          <div className="measured-sm">
                                            {formatBytes(delta.ciphertextHex)} ({delta.eventCount} events)
                                          </div>
                                        </div>
                                      </div>

                                      <div className="cipher-box">
                                        {(delta.ciphertextHex || '').slice(0, 384)}
                                        {(delta.ciphertextHex || '').length > 384 ? ' ...' : ''}
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {route === 'devices' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Linked machines</h1>
                  <p>
                    Authorize developer workstations via CLI pairing or register a machine key
                    fingerprint manually. Revoking a lost machine halts remote pushes immediately.
                  </p>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowAddForm((prev) => !prev)}
                  >
                    <Plus size={15} strokeWidth={1.7} aria-hidden="true" />
                    <span>{showAddForm ? 'Close manual form' : 'Register manually'}</span>
                  </button>
                  <a
                    className="btn btn--primary"
                    href="/cli-auth"
                    onClick={(e) => navigate('pair', e)}
                  >
                    <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                    <span>Pair via CLI</span>
                  </a>
                </div>
              </div>

              <section className="surface" aria-label="Linked machines list">
                {showAddForm && (
                  <form className="form-panel" onSubmit={handleAddDevice}>
                    <div className="form-grid">
                      <label className="field-label">
                        <span>Machine name</span>
                        <input
                          type="text"
                          maxLength={80}
                          placeholder="MacBook Pro M4"
                          value={deviceName}
                          onChange={(e) => setDeviceName(e.target.value)}
                        />
                      </label>

                      <label className="field-label">
                        <span>Platform</span>
                        <select
                          value={devicePlatform}
                          onChange={(e) => setDevicePlatform(e.target.value)}
                        >
                          {Object.entries(PLATFORM_LABELS).map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="field-label">
                        <span>Key fingerprint (16 hex)</span>
                        <input
                          type="text"
                          maxLength={16}
                          placeholder="a1b2c3d4e5f60718"
                          value={deviceFingerprint}
                          onChange={(e) => setDeviceFingerprint(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="row-actions">
                      <button type="submit" className="btn btn--primary" disabled={busy}>
                        {user ? 'Save machine' : 'Sign in with Google & save'}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setShowAddForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {isLoading ? (
                  <div aria-busy="true" aria-label="Loading linked machines">
                    {[0, 1].map((idx) => (
                      <div className="skeleton-row" key={idx}>
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                        <div className="skeleton-bar" />
                      </div>
                    ))}
                  </div>
                ) : !user ? (
                  <div className="empty-state">
                    <EmptyMachinesVector />
                    <h2>Sign in to manage linked machines</h2>
                    <p>
                      View every paired workstation, inspect Ed25519 key fingerprints, and revoke
                      lost devices in one click.
                    </p>
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => ensureSignedIn()}
                    >
                      <LogIn size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Sign in with Google</span>
                    </button>
                  </div>
                ) : devices.length === 0 ? (
                  <div className="empty-state">
                    <EmptyMachinesVector />
                    <h2>No machines linked yet</h2>
                    <p>
                      Run <code>khipu login --server {origin}</code> in your terminal or click
                      Register manually above to add your first workstation.
                    </p>
                    <a
                      className="btn btn--primary"
                      href="/cli-auth"
                      onClick={(e) => navigate('pair', e)}
                    >
                      <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Pair CLI device</span>
                    </a>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Machine</th>
                          <th>Platform</th>
                          <th>Key fingerprint</th>
                          <th>Status</th>
                          <th>Last sync</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {devices.map((d) => {
                          const isActive = d.status === 'active';
                          const confirming = confirmDeleteId === d.id;

                          return (
                            <tr key={d.id}>
                              <td>
                                <span className="cell-inline">
                                  <PlatformIcon platform={d.platform} />
                                  <strong>{d.name}</strong>
                                </span>
                              </td>
                              <td className="measured-sm muted">
                                {PLATFORM_LABELS[d.platform] || d.platform}
                              </td>
                              <td className="measured-sm cool">{d.keyFingerprint}</td>
                              <td>
                                <span className={`chip ${isActive ? 'chip--ok' : 'chip--bad'}`}>
                                  {isActive ? 'Active' : 'Revoked'}
                                </span>
                              </td>
                              <td className="measured-sm muted">
                                {formatTimestamp(d.lastSyncAt)}
                              </td>
                              <td>
                                <div className="row-actions">
                                  {!confirming ? (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn--sm"
                                        onClick={() =>
                                          setDeviceStatus(
                                            d,
                                            isActive ? 'revoked' : 'active',
                                            isActive
                                          )
                                        }
                                      >
                                        {isActive ? (
                                          <>
                                            <ShieldOff size={13} strokeWidth={1.7} aria-hidden="true" />
                                            <span>Revoke</span>
                                          </>
                                        ) : (
                                          <>
                                            <ShieldCheck size={13} strokeWidth={1.7} aria-hidden="true" />
                                            <span>Restore</span>
                                          </>
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn--sm btn--danger"
                                        onClick={() => setConfirmDeleteId(d.id)}
                                      >
                                        <Trash2 size={13} strokeWidth={1.7} aria-hidden="true" />
                                        <span>Delete</span>
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn--sm btn--danger"
                                        onClick={() => handleDeleteDevice(d)}
                                      >
                                        Confirm delete
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn--sm"
                                        onClick={() => setConfirmDeleteId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {route === 'teams' && (
            <TeamsView
              user={user}
              ensureSignedIn={ensureSignedIn}
              onNotice={showNotice}
              onError={setErrorMsg}
              copiedId={copiedId}
              onCopy={copyText}
            />
          )}

          {route === 'pair' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Approve CLI device login</h1>
                  <p>
                    Authorize a terminal session to push and pull end-to-end encrypted memory
                    deltas using your local Ed25519 key.
                  </p>
                </div>
              </div>

              <div className="pair-layout">
                <section className="surface pair-panel" aria-label="CLI pairing form">
                  <CliHandshakeVector />

                  <div className="pair-meta">
                    <div>
                      <span className="metric-label">Encryption cipher</span>
                      <span className="measured-sm cool">XChaCha20-Poly1305 AEAD</span>
                    </div>
                    <div>
                      <span className="metric-label">Zero-knowledge boundary</span>
                      <span className="measured-sm">Private key stays on device</span>
                    </div>
                  </div>

                  <div className="cmd-line">
                    <div className="cmd-text">
                      <span className="cmd-comment">Run in your terminal to get a pairing code</span>
                      <code className="cmd-code">khipu login --server {origin}</code>
                    </div>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => copyText('pair-cmd', `khipu login --server ${origin}`)}
                    >
                      {copiedId === 'pair-cmd' ? (
                        <>
                          <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <form className="pair-form" onSubmit={handleApproveCli}>
                    <label className="field-label">
                      <span>8-character pairing code</span>
                      <input
                        type="text"
                        className="input--code"
                        maxLength={9}
                        placeholder="ABCD-2345"
                        value={pairCode}
                        onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                      />
                    </label>

                    <div className="row-actions">
                      <button type="submit" className="btn btn--primary" disabled={busy}>
                        <ShieldCheck size={15} strokeWidth={1.7} aria-hidden="true" />
                        <span>
                          {user ? 'Approve device pairing' : 'Sign in with Google & approve'}
                        </span>
                      </button>
                    </div>
                  </form>
                </section>

                <aside className="surface pair-guide" aria-label="Pairing verification steps">
                  <div className="cell-inline">
                    <KeyRound size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
                    <strong>How device authorization works</strong>
                  </div>
                  <ol className="pair-steps">
                    <li>
                      Your terminal generates a high-entropy poll secret and displays a 10-minute
                      pairing code (<code>XXXX-YYYY</code>).
                    </li>
                    <li>
                      Approving here issues a scoped refresh credential stored with <code>0600</code>{' '}
                      permissions in <code>~/.khipu/cloud_auth.json</code>.
                    </li>
                    <li>
                      Your local Ed25519 private key never leaves the workstation; only encrypted
                      CRDT deltas are uploaded.
                    </li>
                    <li>
                      Revoke any lost workstation immediately from the Machines page to block future
                      pushes.
                    </li>
                  </ol>
                </aside>
              </div>
            </>
          )}

          {route === 'landing' && (
            <LandingView
              origin={origin}
              user={user}
              onNavigate={navigate}
              ensureSignedIn={ensureSignedIn}
              copiedId={copiedId}
              onCopy={copyText}
            />
          )}

          {route === 'daemon' && (
            <DaemonView copiedId={copiedId} onCopy={copyText} />
          )}

          {route === 'security' && <SecurityView />}

          {route === 'docs' && (
            <DocsView origin={origin} copiedId={copiedId} onCopy={copyText} />
          )}

          {route === 'legal' && <LegalView />}
        </main>

        <footer className="site-footer" aria-label="Footer">
          <div className="footer-brand">
            <KhipuMark size={20} />
            <span>Khipu Cloud, zero-knowledge cross-harness memory plane</span>
          </div>
          <nav className="footer-links" aria-label="Footer navigation">
            <a className="footer-link" href="/" onClick={(e) => navigate('landing', e)}>
              Overview
            </a>
            <a className="footer-link" href="/console" onClick={(e) => navigate('trail', e)}>
              Sync trail
            </a>
            <a className="footer-link" href="/daemon" onClick={(e) => navigate('daemon', e)}>
              Daemon
            </a>
            <a className="footer-link" href="/teams" onClick={(e) => navigate('teams', e)}>
              Teams
            </a>
            <a className="footer-link" href="/security" onClick={(e) => navigate('security', e)}>
              Security
            </a>
            <a className="footer-link" href="/docs" onClick={(e) => navigate('docs', e)}>
              Docs
            </a>
            <a className="footer-link" href="/legal" onClick={(e) => navigate('legal', e)}>
              Privacy &amp; Terms
            </a>
          </nav>
        </footer>
      </div>
    </>
  );
}
