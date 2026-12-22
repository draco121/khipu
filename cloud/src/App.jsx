import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  CreditCard,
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
  getCurrentUser,
  onAuthStateChanged,
  registerWithEmailPassword,
  signInWithEmailPassword,
  signOutUser,
} from './auth.js';
import {
  CliHandshakeVector,
  EmptyMachinesVector,
  EmptyVaultVector,
  KhipuMark,
  ZeroKnowledgeSchematic,
} from './components/Vectors.jsx';
import PublicLanding from './components/PublicLanding.jsx';
import PricingPage from './components/PricingPage.jsx';
import BillingView from './components/BillingView.jsx';
import {
  AboutPage,
  BlogPage,
  PrivacyPolicyPage,
  SupportPage,
  TermsPage,
} from './components/PublicPages.jsx';
import TeamsView from './components/TeamsView.jsx';
import DaemonView from './components/DaemonView.jsx';

const HEX_16_RE = /^[a-f0-9]{16}$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const PLATFORM_LABELS = {
  'macos-aarch64': 'macOS (Apple Silicon)',
  'macos-x86_64': 'macOS (Intel)',
  'linux-x86_64': 'Linux (x86_64)',
  'linux-aarch64': 'Linux (ARM64)',
  'windows-x86_64': 'Windows (x86_64)',
};

const APP_ROUTES = new Set([
  'app-home',
  'app-devices',
  'app-daemon',
  'app-teams',
  'app-billing',
  'app-pair',
]);

const ROUTE_TITLES = {
  landing: 'Khipu: One Shared Memory for All Your AI Coding Tools',
  pricing: 'Pricing | Khipu',
  about: 'About Us | Khipu',
  blog: 'Blog | Khipu',
  support: 'Support & FAQ | Khipu',
  privacy: 'Privacy Policy | Khipu',
  terms: 'Terms of Service | Khipu',
  'app-home': 'Workspace | Khipu',
  'app-devices': 'Devices | Khipu',
  'app-daemon': 'Background Sync | Khipu',
  'app-teams': 'Teams | Khipu',
  'app-billing': 'Plan & Billing | Khipu',
  'app-pair': 'Connect CLI | Khipu',
};

function routeFromPathname(pathname) {
  const path = (pathname || '/').replace(/\/+$/, '') || '/';
  // Authenticated user workspace routes (+ backward-compatible aliases)
  if (path === '/app' || path.startsWith('/console')) return 'app-home';
  if (path === '/app/devices' || path.startsWith('/devices') || path.startsWith('/machines')) {
    return 'app-devices';
  }
  if (path === '/app/daemon' || path.startsWith('/daemon')) return 'app-daemon';
  if (path === '/app/teams' || path.startsWith('/teams')) return 'app-teams';
  if (path === '/app/billing' || path.startsWith('/billing')) return 'app-billing';
  if (path === '/app/pair' || path.startsWith('/cli-auth')) return 'app-pair';

  // Public sales & informational pages (+ graceful redirects from old routes)
  if (path === '/pricing') return 'pricing';
  if (path === '/about') return 'about';
  if (path === '/blog') return 'blog';
  if (path === '/support' || path.startsWith('/docs')) return 'support';
  if (path === '/privacy' || path.startsWith('/security')) return 'privacy';
  if (path === '/terms' || path.startsWith('/legal')) return 'terms';
  return 'landing';
}

function pathnameFromRoute(route) {
  switch (route) {
    case 'pricing':
      return '/pricing';
    case 'about':
      return '/about';
    case 'blog':
      return '/blog';
    case 'support':
      return '/support';
    case 'privacy':
      return '/privacy';
    case 'terms':
      return '/terms';
    case 'app-home':
      return '/app';
    case 'app-devices':
      return '/app/devices';
    case 'app-daemon':
      return '/app/daemon';
    case 'app-teams':
      return '/app/teams';
    case 'app-billing':
      return '/app/billing';
    case 'app-pair':
      return '/app/pair';
    default:
      return '/';
  }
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
  const [authMode, setAuthMode] = useState('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showQuickstart, setShowQuickstart] = useState(true);

  const undoTimerRef = useRef(null);
  const copyTimerRef = useRef(null);

  const isAppRoute = APP_ROUTES.has(route);

  const origin = useMemo(() => window.location.origin, []);

  useEffect(() => {
    document.title = ROUTE_TITLES[route] || ROUTE_TITLES.landing;
  }, [route]);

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
    setErrorMsg(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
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

  const refreshWorkspace = useCallback(async (activeUser = null) => {
    const u = activeUser || getCurrentUser();
    if (!u) {
      setAccount(null);
      setDevices([]);
      setDeltas([]);
      setDataLoaded(true);
      return;
    }
    try {
      const idToken = await u.getIdToken();
      const res = await fetch('/api/v1/workspace', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.status === 401) {
        await signOutUser();
        return;
      }
      if (!res.ok) {
        throw new Error('Could not load workspace data.');
      }
      const data = await res.json();
      setAccount(data.account || null);
      setDevices(Array.isArray(data.devices) ? data.devices : []);
      setDeltas(Array.isArray(data.deltas) ? data.deltas : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load workspace data.');
    } finally {
      setDataLoaded(true);
    }
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(async (currentUser) => {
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
      await refreshWorkspace(currentUser);
    });

    return () => {
      unsubAuth();
    };
  }, [refreshWorkspace]);

  useEffect(() => {
    if (!user || !isAppRoute) return undefined;
    const timer = setInterval(() => {
      refreshWorkspace(user);
    }, 20000);
    return () => clearInterval(timer);
  }, [user, isAppRoute, refreshWorkspace]);

  async function ensureSignedIn() {
    const active = getCurrentUser();
    if (active) {
      return active;
    }
    navigate('app-home');
    return null;
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedEmail = authEmail.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (authPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    setAuthSubmitting(true);
    try {
      if (authMode === 'signup') {
        await registerWithEmailPassword(trimmedEmail, authPassword, authName.trim());
      } else {
        await signInWithEmailPassword(trimmedEmail, authPassword);
      }
      setAuthPassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleSignOut() {
    await signOutUser();
    setBanner(null);
    setErrorMsg(null);
    if (isAppRoute) {
      navigate('landing');
    }
  }

  async function handleGetStarted() {
    navigate('app-home');
  }

  async function handleAddDevice(e) {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = deviceName.trim();
    const fp = deviceFingerprint.trim().toLowerCase();
    if (!trimmedName || trimmedName.length > 80) {
      setErrorMsg('Enter a device name between 1 and 80 characters.');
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
        setErrorMsg(payload.message || payload.error || 'Could not register device.');
        return;
      }
      setDeviceName('');
      setDeviceFingerprint('');
      setShowAddForm(false);
      await refreshWorkspace(activeUser);
      showNotice(`Registered device "${trimmedName}".`, 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not register device.');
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
        setErrorMsg(payload.message || payload.error || 'Could not update device status.');
        return;
      }
      await refreshWorkspace(activeUser);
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
      setErrorMsg(err instanceof Error ? err.message : 'Could not update device status.');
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
        setErrorMsg(payload.message || payload.error || 'Could not delete device.');
        return;
      }
      setConfirmDeleteId(null);
      await refreshWorkspace(activeUser);
      showNotice(`Deleted device "${device.name}".`, 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete device.');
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
      await refreshWorkspace(activeUser);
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
      label: '1. Pair this machine with your Khipu account',
      cmd: `khipu login --server ${origin}`,
    },
    {
      id: 'cmd-setup',
      label: '2. Connect your AI assistants and enable background sync',
      cmd: 'khipu setup && khipu daemon install',
    },
    {
      id: 'cmd-sync',
      label: '3. Run private two-way sync across your devices',
      cmd: `khipu remote sync ${origin}`,
    },
  ];

  // =========================================================================
  // 1. PUBLIC SALES & MARKETING SITE SHELL (zero workspace/daemon clutter)
  // =========================================================================
  if (!isAppRoute) {
    return (
      <>
        <a className="skip-link" href="#main">
          Skip to content
        </a>

        <div className="shell shell--public">
          <header className="topbar topbar--public">
            <a className="wordmark" href="/" onClick={(e) => navigate('landing', e)}>
              <KhipuMark size={28} />
              <span>Khipu</span>
            </a>

            <nav
              id="public-nav"
              className={`nav ${mobileNavOpen ? 'nav--open' : ''}`}
              aria-label="Website"
            >
              <a
                className="nav-link"
                href="/"
                aria-current={route === 'landing' ? 'page' : undefined}
                onClick={(e) => navigate('landing', e)}
              >
                Product
              </a>
              <a
                className="nav-link"
                href="/pricing"
                aria-current={route === 'pricing' ? 'page' : undefined}
                onClick={(e) => navigate('pricing', e)}
              >
                Pricing
              </a>
              <a
                className="nav-link"
                href="/about"
                aria-current={route === 'about' ? 'page' : undefined}
                onClick={(e) => navigate('about', e)}
              >
                About
              </a>
              <a
                className="nav-link"
                href="/blog"
                aria-current={route === 'blog' ? 'page' : undefined}
                onClick={(e) => navigate('blog', e)}
              >
                Blog
              </a>
              <a
                className="nav-link"
                href="/support"
                aria-current={route === 'support' ? 'page' : undefined}
                onClick={(e) => navigate('support', e)}
              >
                Support
              </a>
              {!user && (
                <a
                  className="nav-link mobile-only-link"
                  href="/app"
                  onClick={(e) => navigate('app-home', e)}
                >
                  Sign in
                </a>
              )}
            </nav>

            <div className="operator-bar">
              {authReady && user ? (
                <>
                  <a
                    className="btn btn--primary btn--sm"
                    href="/app"
                    onClick={(e) => navigate('app-home', e)}
                  >
                    <span>Open Dashboard</span>
                  </a>
                  <button
                    type="button"
                    className="btn btn--sm header-secondary-btn"
                    onClick={handleSignOut}
                  >
                    <span>Sign out</span>
                  </button>
                </>
              ) : (
                <>
                  <a
                    className="btn btn--sm header-secondary-btn"
                    href="/app"
                    onClick={(e) => navigate('app-home', e)}
                  >
                    <span>Sign in</span>
                  </a>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={handleGetStarted}
                  >
                    <span>Get started free</span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn--sm mobile-menu-btn"
                aria-expanded={mobileNavOpen}
                aria-controls="public-nav"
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

            {route === 'landing' && (
              <PublicLanding
                user={user}
                onNavigate={navigate}
                ensureSignedIn={ensureSignedIn}
              />
            )}
            {route === 'pricing' && (
              <PricingPage
                user={user}
                onNavigate={navigate}
                ensureSignedIn={ensureSignedIn}
              />
            )}
            {route === 'about' && (
              <AboutPage
                user={user}
                onNavigate={navigate}
                ensureSignedIn={ensureSignedIn}
              />
            )}
            {route === 'blog' && <BlogPage />}
            {route === 'support' && (
              <SupportPage
                user={user}
                onNavigate={navigate}
                ensureSignedIn={ensureSignedIn}
              />
            )}
            {route === 'privacy' && <PrivacyPolicyPage />}
            {route === 'terms' && <TermsPage />}
          </main>

          <footer className="public-footer" aria-label="Footer">
            <div className="footer-grid">
              <div className="footer-col-brand">
                <a className="wordmark" href="/" onClick={(e) => navigate('landing', e)}>
                  <KhipuMark size={24} />
                  <span>Khipu</span>
                </a>
                <p className="muted">
                  One shared, private memory for every AI coding assistant you use.
                </p>
                <span className="footer-copy muted">© 2026 Khipu</span>
              </div>

              <div className="footer-col">
                <h2 className="footer-heading">Product</h2>
                <a className="footer-link" href="/" onClick={(e) => navigate('landing', e)}>
                  Overview
                </a>
                <a className="footer-link" href="/pricing" onClick={(e) => navigate('pricing', e)}>
                  Pricing
                </a>
                <a className="footer-link" href="/about" onClick={(e) => navigate('about', e)}>
                  About us
                </a>
                <a className="footer-link" href="/blog" onClick={(e) => navigate('blog', e)}>
                  Blog
                </a>
              </div>

              <div className="footer-col">
                <h2 className="footer-heading">Support</h2>
                <a className="footer-link" href="/support" onClick={(e) => navigate('support', e)}>
                  Help &amp; FAQ
                </a>
                <a className="footer-link" href="/app" onClick={(e) => navigate('app-home', e)}>
                  {user ? 'Open Dashboard' : 'Sign in'}
                </a>
                <a className="footer-link" href="mailto:support@khipu.dev">
                  Contact support
                </a>
              </div>

              <div className="footer-col">
                <h2 className="footer-heading">Legal</h2>
                <a className="footer-link" href="/privacy" onClick={(e) => navigate('privacy', e)}>
                  Privacy Policy
                </a>
                <a className="footer-link" href="/terms" onClick={(e) => navigate('terms', e)}>
                  Terms of Service
                </a>
              </div>
            </div>
          </footer>
        </div>
      </>
    );
  }

  // =========================================================================
  // 2. STRICT AUTH GATE FOR LOGGED-OUT VISITORS ON /app/* OR /cli-auth
  // =========================================================================
  if (!authReady || !user) {
    return (
      <>
        <a className="skip-link" href="#main">
          Skip to content
        </a>

        <div className="shell shell--gate">
          <header className="topbar topbar--gate">
            <a className="wordmark" href="/" onClick={(e) => navigate('landing', e)}>
              <KhipuMark size={28} />
              <span>Khipu</span>
            </a>
            <a className="btn btn--sm" href="/" onClick={(e) => navigate('landing', e)}>
              <ArrowLeft size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>Back to website</span>
            </a>
          </header>

          <main id="main" className="auth-gate-wrap">
            {!authReady ? (
              <section className="surface auth-gate" aria-busy="true" aria-label="Checking session">
                <KhipuMark size={36} />
                <h1>Opening your workspace...</h1>
                <p className="muted">Checking your Khipu session.</p>
              </section>
            ) : (
              <section className="surface auth-gate" aria-label="Sign in to Khipu">
                <KhipuMark size={38} />
                <h1>
                  {route === 'app-pair' && pairCode
                    ? 'Sign in to approve your terminal'
                    : authMode === 'signup'
                      ? 'Create your free Khipu account'
                      : 'Sign in to your Khipu workspace'}
                </h1>
                <p className="muted">
                  {route === 'app-pair' && pairCode ? (
                    <>
                      Sign in to authorize pairing code{' '}
                      <code className="measured amber code-nowrap">{pairCode}</code> on your
                      computer.
                    </>
                  ) : (
                    'Access your connected devices, background sync setup, encrypted backup trail, and team spaces.'
                  )}
                </p>

                {errorMsg && (
                  <div className="banner banner--bad" role="alert" style={{ width: '100%' }}>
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

                <form
                  onSubmit={handleAuthSubmit}
                  style={{ width: '100%', display: 'grid', gap: 'var(--space-3)', textAlign: 'left' }}
                >
                  {authMode === 'signup' && (
                    <label className="field-label">
                      <span>Name (optional)</span>
                      <input
                        type="text"
                        autoComplete="name"
                        maxLength={80}
                        placeholder="Alex Rivera"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                      />
                    </label>
                  )}

                  <label className="field-label">
                    <span>Email address</span>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@company.com"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                    />
                  </label>

                  <label className="field-label">
                    <span>Password</span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      placeholder="At least 8 characters"
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                    />
                  </label>

                  <div className="auth-gate-actions" style={{ marginTop: 'var(--space-2)' }}>
                    <button
                      type="submit"
                      className="btn btn--primary btn--lg"
                      style={{ width: '100%', justifyContent: 'center' }}
                      disabled={authSubmitting}
                    >
                      <LogIn size={16} strokeWidth={1.8} aria-hidden="true" />
                      <span>
                        {authSubmitting
                          ? 'Please wait...'
                          : authMode === 'signup'
                            ? 'Create free account'
                            : 'Sign in'}
                      </span>
                    </button>
                  </div>
                </form>

                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => {
                    setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                    setErrorMsg(null);
                  }}
                >
                  {authMode === 'signin'
                    ? 'New to Khipu? Create a free account'
                    : 'Already have an account? Sign in'}
                </button>

                <p className="sales-subnote">
                  Your private encryption key never leaves your computer.{' '}
                  <a
                    className="footer-link"
                    href="/privacy"
                    onClick={(e) => navigate('privacy', e)}
                  >
                    Privacy Policy
                  </a>
                </p>
              </section>
            )}
          </main>
        </div>
      </>
    );
  }

  // =========================================================================
  // 3. AUTHENTICATED USER WORKSPACE APP SHELL (/app/*)
  // =========================================================================
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <div className="shell shell--app">
        <header className="topbar topbar--app">
          <a className="wordmark" href="/app" onClick={(e) => navigate('app-home', e)}>
            <KhipuMark size={28} />
            <span>Khipu</span>
          </a>

          <nav
            id="app-nav"
            className={`nav ${mobileNavOpen ? 'nav--open' : ''}`}
            aria-label="Workspace"
          >
            <a
              className="nav-link"
              href="/app"
              aria-current={route === 'app-home' ? 'page' : undefined}
              onClick={(e) => navigate('app-home', e)}
            >
              <Activity size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Workspace</span>
              <span className="nav-count">{deltas.length}</span>
            </a>
            <a
              className="nav-link"
              href="/app/devices"
              aria-current={route === 'app-devices' ? 'page' : undefined}
              onClick={(e) => navigate('app-devices', e)}
            >
              <Laptop size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Devices</span>
              <span className="nav-count">{activeDeviceCount}</span>
            </a>
            <a
              className="nav-link"
              href="/app/daemon"
              aria-current={route === 'app-daemon' ? 'page' : undefined}
              onClick={(e) => navigate('app-daemon', e)}
            >
              <Cpu size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Background Sync</span>
            </a>
            <a
              className="nav-link"
              href="/app/teams"
              aria-current={route === 'app-teams' ? 'page' : undefined}
              onClick={(e) => navigate('app-teams', e)}
            >
              <Users size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Teams</span>
            </a>
            <a
              className="nav-link"
              href="/app/billing"
              aria-current={route === 'app-billing' ? 'page' : undefined}
              onClick={(e) => navigate('app-billing', e)}
            >
              <CreditCard size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Billing</span>
            </a>
            <a
              className="nav-link"
              href="/app/pair"
              aria-current={route === 'app-pair' ? 'page' : undefined}
              onClick={(e) => navigate('app-pair', e)}
            >
              <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Connect CLI</span>
            </a>
          </nav>

          <div className="operator-bar">
            <a
              className="nav-link app-website-link"
              href="/"
              onClick={(e) => navigate('landing', e)}
            >
              <span>Website</span>
            </a>
            <span className="operator-email">
              <ShieldCheck size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>{user.email}</span>
            </span>
            <button
              type="button"
              className="btn btn--sm"
              onClick={handleSignOut}
            >
              <LogOut size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>Sign out</span>
            </button>
            <button
              type="button"
              className="btn btn--sm mobile-menu-btn"
              aria-expanded={mobileNavOpen}
              aria-controls="app-nav"
              aria-label={mobileNavOpen ? 'Close workspace menu' : 'Open workspace menu'}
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
                  Offline. Cloud sync is paused; your local Khipu memory keeps working normally.
                </span>
              </span>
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

          {route === 'app-home' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Sync audit trail</h1>
                  <p>
                    Encrypted memory backups sealed on your computers across Claude Code, Cursor,
                    Antigravity, Codex, Windsurf, and OpenCode.
                  </p>
                </div>
                <a
                  className="btn btn--primary"
                  href="/app/pair"
                  onClick={(e) => navigate('app-pair', e)}
                >
                  <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>Connect a device</span>
                </a>
              </div>

              {dataLoaded && (devices.length === 0 || deltas.length === 0) && (
                <section className="surface onboarding-card" aria-label="Workspace setup checklist">
                  <div className="toolbar">
                    <strong>Get started in 3 quick steps</strong>
                    <span className="measured-sm muted">
                      {(devices.length > 0 ? 1 : 0) + (deltas.length > 0 ? 1 : 0) + 1} / 3 steps
                    </span>
                  </div>
                  <div className="onboarding-steps">
                    <div className="onboarding-step is-done">
                      <CheckCircle2 size={16} strokeWidth={1.8} className="compare-icon-ok" aria-hidden="true" />
                      <div>
                        <strong>1. Install Khipu CLI</strong>
                        <p className="muted">
                          Run <code>curl -fsSL {origin}/install.sh | sh</code> on macOS or Linux.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => copyText('onboard-install', `curl -fsSL ${origin}/install.sh | sh`)}
                      >
                        {copiedId === 'onboard-install' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className={`onboarding-step ${devices.length > 0 ? 'is-done' : ''}`}>
                      <CheckCircle2
                        size={16}
                        strokeWidth={1.8}
                        className={devices.length > 0 ? 'compare-icon-ok' : 'muted'}
                        aria-hidden="true"
                      />
                      <div>
                        <strong>2. Connect this computer</strong>
                        <p className="muted">
                          Run <code>khipu login --server {origin}</code> and approve the code.
                        </p>
                      </div>
                      <a
                        className="btn btn--sm"
                        href="/app/pair"
                        onClick={(e) => navigate('app-pair', e)}
                      >
                        {devices.length > 0 ? 'Connected' : 'Pair now'}
                      </a>
                    </div>
                    <div className={`onboarding-step ${deltas.length > 0 ? 'is-done' : ''}`}>
                      <CheckCircle2
                        size={16}
                        strokeWidth={1.8}
                        className={deltas.length > 0 ? 'compare-icon-ok' : 'muted'}
                        aria-hidden="true"
                      />
                      <div>
                        <strong>3. Sync your first AI memory</strong>
                        <p className="muted">
                          Run <code>khipu setup &amp;&amp; khipu remote sync {origin}</code> once.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() =>
                          copyText('onboard-sync', `khipu setup && khipu remote sync ${origin}`)
                        }
                      >
                        {copiedId === 'onboard-sync' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              <section className="panels panels--telemetry" aria-label="Workspace overview">
                <div className="panel-cell">
                  <div className="metric-head">
                    <span className="metric-label">Plan</span>
                    <ShieldCheck size={15} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <div className="metric-value amber">
                    {(account?.plan || 'free').charAt(0).toUpperCase() +
                      (account?.plan || 'free').slice(1)}
                  </div>
                  <div className="metric-unit">Local memory stays free forever</div>
                </div>

                <div className="panel-cell">
                  <div className="metric-head">
                    <span className="metric-label">Active devices</span>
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
                  <div className="metric-unit">Locked on your devices only</div>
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
                      <span>Terminal quickstart</span>
                    </span>
                    <span className="chip chip--cool">
                      <Lock size={12} strokeWidth={1.8} aria-hidden="true" />
                      <span>End-to-end encrypted</span>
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
                        placeholder="Filter digest or device key"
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
                ) : filteredDeltas.length === 0 ? (
                  <div className="empty-state">
                    <EmptyVaultVector />
                    <h2>
                      {deltas.length === 0
                        ? 'No encrypted backups uploaded yet'
                        : 'No envelopes match that filter'}
                    </h2>
                    <p>
                      {deltas.length === 0
                        ? 'Run khipu login and khipu remote sync from any paired machine to upload your first encrypted memory bundle.'
                        : 'Clear the search filter or select all keys to view every sealed envelope.'}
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
                          <th>Origin device</th>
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

          {route === 'app-devices' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Connected devices</h1>
                  <p>
                    Authorize computers via CLI pairing or register a device key manually. Revoking
                    a lost laptop blocks cloud sync immediately.
                  </p>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowAddForm((prev) => !prev)}
                  >
                    <Plus size={15} strokeWidth={1.7} aria-hidden="true" />
                    <span>{showAddForm ? 'Close manual form' : 'Add manually'}</span>
                  </button>
                  <a
                    className="btn btn--primary"
                    href="/app/pair"
                    onClick={(e) => navigate('app-pair', e)}
                  >
                    <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                    <span>Connect via CLI</span>
                  </a>
                </div>
              </div>

              <section className="surface" aria-label="Connected devices list">
                {showAddForm && (
                  <form className="form-panel" onSubmit={handleAddDevice}>
                    <div className="form-grid">
                      <label className="field-label">
                        <span>Device name</span>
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
                        Save device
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
                  <div aria-busy="true" aria-label="Loading connected devices">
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
                ) : devices.length === 0 ? (
                  <div className="empty-state">
                    <EmptyMachinesVector />
                    <h2>No devices connected yet</h2>
                    <p>
                      Run <code>khipu login --server {origin}</code> in your terminal or click Add
                      manually above to connect your first computer.
                    </p>
                    <a
                      className="btn btn--primary"
                      href="/app/pair"
                      onClick={(e) => navigate('app-pair', e)}
                    >
                      <Terminal size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Connect CLI device</span>
                    </a>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Device</th>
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

          {route === 'app-daemon' && (
            <DaemonView copiedId={copiedId} onCopy={copyText} />
          )}

          {route === 'app-teams' && (
            <TeamsView
              user={user}
              ensureSignedIn={ensureSignedIn}
              onNotice={showNotice}
              onError={setErrorMsg}
              copiedId={copiedId}
              onCopy={copyText}
            />
          )}

          {route === 'app-billing' && (
            <BillingView
              user={user}
              account={account}
              activeDeviceCount={activeDeviceCount}
              deltaCount={deltas.length}
              onNotice={showNotice}
              onError={setErrorMsg}
            />
          )}

          {route === 'app-pair' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Approve CLI device login</h1>
                  <p>
                    Authorize a terminal session to sync encrypted memory deltas using your local
                    device key.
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
                      <span className="metric-label">Private key boundary</span>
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
                        <span>Approve device pairing</span>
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
                      Your terminal generates a one-time poll secret and displays a 10-minute
                      pairing code (<code>XXXX-YYYY</code>).
                    </li>
                    <li>
                      Approving here issues a scoped refresh credential stored with <code>0600</code>{' '}
                      permissions in <code>~/.khipu/cloud_auth.json</code>.
                    </li>
                    <li>
                      Your local private key never leaves your computer; only encrypted memory
                      deltas are uploaded.
                    </li>
                    <li>
                      Revoke any lost laptop immediately from the Devices page to block future
                      syncs.
                    </li>
                  </ol>
                </aside>
              </div>
            </>
          )}
        </main>

        <footer className="site-footer" aria-label="Workspace footer">
          <div className="footer-brand">
            <KhipuMark size={20} />
            <span>Khipu Workspace</span>
          </div>
          <nav className="footer-links" aria-label="Footer navigation">
            <a className="footer-link" href="/" onClick={(e) => navigate('landing', e)}>
              Website
            </a>
            <a className="footer-link" href="/support" onClick={(e) => navigate('support', e)}>
              Support
            </a>
            <a className="footer-link" href="/privacy" onClick={(e) => navigate('privacy', e)}>
              Privacy Policy
            </a>
            <a className="footer-link" href="/terms" onClick={(e) => navigate('terms', e)}>
              Terms of Service
            </a>
          </nav>
        </footer>
      </div>
    </>
  );
}
