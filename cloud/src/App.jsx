import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  Laptop,
  List,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Network,
  Plus,
  RefreshCw,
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
import { KhipuLogo } from './components/KhipuLogo.jsx';
import PublicLanding from './components/PublicLanding.jsx';
import PricingPage from './components/PricingPage.jsx';
import {
  AboutPage,
  BlogPage,
  PrivacyPolicyPage,
  SupportPage,
  TermsPage,
} from './components/PublicPages.jsx';
import SpatialMemoryGraph from './components/SpatialMemoryGraph.jsx';
import ConnectDeviceDrawer from './components/ConnectDeviceDrawer.jsx';
import CliSetupDrawer from './components/CliSetupDrawer.jsx';
import TeamsView from './components/TeamsView.jsx';
import BillingView from './components/BillingView.jsx';
import DreamView from './components/DreamView.jsx';
import { Button } from './components/ui/Button.jsx';
import { Badge } from './components/ui/Badge.jsx';
import { Field, Input, PasswordInput, Select } from './components/ui/Input.jsx';
import { Sheet, SheetContent } from './components/ui/Sheet.jsx';
import { friendlyError } from './lib/errors.js';
import { fullTimestamp, timeAgo } from './lib/time.js';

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
  'app-dream',
  'app-devices',
  'app-teams',
  'app-billing',
  'app-pair',
]);

const ROUTE_TITLES = {
  landing: 'Khipu: One memory for all your AI coding tools',
  pricing: 'Pricing | Khipu',
  about: 'About | Khipu',
  blog: 'Blog | Khipu',
  support: 'Support | Khipu',
  privacy: 'Privacy Policy | Khipu',
  terms: 'Terms of Service | Khipu',
  'app-home': 'Memory Space | Khipu',
  'app-dream': 'Dream | Khipu',
  'app-devices': 'Devices | Khipu',
  'app-teams': 'Teams | Khipu',
  'app-billing': 'Billing | Khipu',
  'app-pair': 'Approve Terminal | Khipu',
};

function parseInitialRoute() {
  const path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const hasCode = Boolean((params.get('code') || '').trim());

  if (path === '/app/daemon' || path.startsWith('/daemon')) {
    return { route: 'app-home', openCliSetup: true, openConnect: false };
  }
  if (path === '/app/pair' || path.startsWith('/cli-auth')) {
    if (hasCode) {
      return { route: 'app-pair', openCliSetup: false, openConnect: false };
    }
    return { route: 'app-devices', openCliSetup: false, openConnect: true };
  }
  if (path === '/app' || path.startsWith('/console')) {
    return { route: 'app-home', openCliSetup: false, openConnect: false };
  }
  if (path === '/app/dream' || path.startsWith('/dream')) {
    return { route: 'app-dream', openCliSetup: false, openConnect: false };
  }
  if (path === '/app/devices' || path.startsWith('/devices') || path.startsWith('/machines')) {
    return { route: 'app-devices', openCliSetup: false, openConnect: false };
  }
  if (path === '/app/teams' || path.startsWith('/teams')) {
    return { route: 'app-teams', openCliSetup: false, openConnect: false };
  }
  if (path === '/app/billing' || path.startsWith('/billing')) {
    return { route: 'app-billing', openCliSetup: false, openConnect: false };
  }
  if (path === '/pricing') return { route: 'pricing', openCliSetup: false, openConnect: false };
  if (path === '/about') return { route: 'about', openCliSetup: false, openConnect: false };
  if (path === '/blog') return { route: 'blog', openCliSetup: false, openConnect: false };
  if (path === '/support' || path.startsWith('/docs')) {
    return { route: 'support', openCliSetup: false, openConnect: false };
  }
  if (path === '/privacy' || path.startsWith('/security')) {
    return { route: 'privacy', openCliSetup: false, openConnect: false };
  }
  if (path === '/terms' || path.startsWith('/legal')) {
    return { route: 'terms', openCliSetup: false, openConnect: false };
  }
  return { route: 'landing', openCliSetup: false, openConnect: false };
}

function pathnameFromRoute(route) {
  switch (route) {
    case 'pricing': return '/pricing';
    case 'about': return '/about';
    case 'blog': return '/blog';
    case 'support': return '/support';
    case 'privacy': return '/privacy';
    case 'terms': return '/terms';
    case 'app-home': return '/app';
    case 'app-dream': return '/app/dream';
    case 'app-devices': return '/app/devices';
    case 'app-teams': return '/app/teams';
    case 'app-billing': return '/app/billing';
    case 'app-pair': return '/cli-auth';
    default: return '/';
  }
}

function getInitialCode() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('code') || '').trim().toUpperCase();
}

function formatTimestamp(iso) {
  if (!iso) return 'Never';
  return timeAgo(iso);
}

function formatBytes(hex) {
  const bytes = Math.floor((hex?.length || 0) / 2);
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function PlatformIcon({ platform }) {
  if (String(platform || '').startsWith('linux')) {
    return <TerminalSquare size={15} strokeWidth={1.7} className="text-muted shrink-0" aria-hidden="true" />;
  }
  if (String(platform || '').startsWith('windows')) {
    return <Monitor size={15} strokeWidth={1.7} className="text-muted shrink-0" aria-hidden="true" />;
  }
  return <Laptop size={15} strokeWidth={1.7} className="text-muted shrink-0" aria-hidden="true" />;
}

export default function App() {
  const initial = useMemo(() => parseInitialRoute(), []);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [route, setRoute] = useState(initial.route);

  const [account, setAccount] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deltas, setDeltas] = useState([]);

  const [overviewMode, setOverviewMode] = useState('graph');
  const [expandedDelta, setExpandedDelta] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFingerprint, setFilterFingerprint] = useState('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const [connectOpen, setConnectOpen] = useState(initial.openConnect);
  const [cliSetupOpen, setCliSetupOpen] = useState(initial.openCliSetup);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
      const parsed = parseInitialRoute();
      setRoute(parsed.route);
      if (parsed.openCliSetup) setCliSetupOpen(true);
      if (parsed.openConnect) setConnectOpen(true);
      setConfirmDeleteId(null);
      setMobileMenuOpen(false);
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
    setMobileMenuOpen(false);
    setErrorMsg(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function showNotice(text, tone = 'ok', undoAction = null) {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setBanner({ text, tone, undoAction });
    undoTimerRef.current = setTimeout(() => {
      setBanner((curr) => (curr?.text === text ? null : curr));
    }, undoAction ? 8000 : 4500);
  }

  useEffect(() => {
    if (!errorMsg || connectOpen) return undefined;
    const t = setTimeout(() => setErrorMsg((curr) => (curr === errorMsg ? null : curr)), 8000);
    return () => clearTimeout(t);
  }, [errorMsg, connectOpen]);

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
      if (!res.ok) throw new Error('Could not load workspace data.');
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
    const unsub = onAuthStateChanged(async (currentUser) => {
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
    return () => unsub();
  }, [refreshWorkspace]);

  useEffect(() => {
    if (!user || !isAppRoute) return undefined;
    const timer = setInterval(() => {
      refreshWorkspace(user);
    }, 25000);
    return () => clearInterval(timer);
  }, [user, isAppRoute, refreshWorkspace]);

  async function ensureSignedIn() {
    const active = getCurrentUser();
    if (active) return active;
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
    setMobileMenuOpen(false);
    if (isAppRoute) navigate('landing');
  }

  async function handleAddManualDevice({ name, platform, fingerprint }) {
    setErrorMsg(null);
    const trimmedName = String(name || '').trim();
    const fp = String(fingerprint || '').trim().toLowerCase();
    if (!trimmedName || trimmedName.length > 80) {
      setErrorMsg('Enter a device name between 1 and 80 characters.');
      return false;
    }
    if (!HEX_16_RE.test(fp)) {
      setErrorMsg('Key fingerprint must be 16 lowercase hex characters.');
      return false;
    }
    setBusy(true);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return false;
      const idToken = await activeUser.getIdToken();
      const res = await fetch('/api/v1/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ name: trimmedName, platform, keyFingerprint: fp }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(friendlyError(payload, 'Could not add device.'));
        return false;
      }
      await refreshWorkspace(activeUser);
      showNotice(`Added device "${trimmedName}".`, 'ok');
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add device.');
      return false;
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
        setErrorMsg(friendlyError(payload, 'Could not update device.'));
        return;
      }
      await refreshWorkspace(activeUser);
      if (nextStatus === 'revoked') {
        showNotice(
          `Revoked "${device.name}".`,
          'warn',
          allowUndo ? () => setDeviceStatus(device, 'active', false) : null
        );
      } else {
        showNotice(`Restored "${device.name}".`, 'ok');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update device.');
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
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(friendlyError(payload, 'Could not delete device.'));
        return;
      }
      setConfirmDeleteId(null);
      await refreshWorkspace(activeUser);
      showNotice(`Deleted "${device.name}".`, 'ok');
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
        setErrorMsg(friendlyError(payload, 'Could not approve that code.'));
        return;
      }
      await refreshWorkspace(activeUser);
      setPairCode('');
      setErrorMsg(null);
      setConnectOpen(false);
      showNotice(`Approved "${payload.deviceName}". Return to your terminal.`, 'ok');
      if (route === 'app-pair') navigate('app-devices');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval request failed.');
    } finally {
      setBusy(false);
    }
  }

  const activeDeviceCount = devices.filter((d) => d.status === 'active').length;
  const totalEvents = deltas.reduce((sum, d) => sum + Number(d.eventCount || 0), 0);

  const lastSyncByFp = useMemo(() => {
    const map = new Map();
    for (const delta of deltas) {
      const prev = map.get(delta.keyFingerprint);
      if (!prev || Date.parse(delta.createdAt) > Date.parse(prev)) {
        map.set(delta.keyFingerprint, delta.createdAt);
      }
    }
    return map;
  }, [deltas]);

  const deviceLastSync = (d) => {
    const fromBundles = lastSyncByFp.get(d.keyFingerprint);
    if (fromBundles) return fromBundles;
    return d.lastSyncAt && d.lastSyncAt !== d.createdAt ? d.lastSyncAt : null;
  };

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
    for (const d of devices) if (d.keyFingerprint) set.add(d.keyFingerprint);
    for (const delta of deltas) if (delta.keyFingerprint) set.add(delta.keyFingerprint);
    return Array.from(set);
  }, [devices, deltas]);

  const filteredDeltas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deltas.filter((delta) => {
      if (filterFingerprint !== 'all' && delta.keyFingerprint !== filterFingerprint) return false;
      if (!q) return true;
      const digest = String(delta.bundleDigest || '').toLowerCase();
      const fp = String(delta.keyFingerprint || '').toLowerCase();
      const name = String(fingerprintToName.get(delta.keyFingerprint) || '').toLowerCase();
      return digest.includes(q) || fp.includes(q) || name.includes(q);
    });
  }, [deltas, filterFingerprint, searchQuery, fingerprintToName]);

  const isLoading = !authReady || (Boolean(user) && !dataLoaded);

  const publicLinks = [
    { id: 'pricing', label: 'Pricing', href: '/pricing' },
    { id: 'about', label: 'About', href: '/about' },
    { id: 'blog', label: 'Blog', href: '/blog' },
    { id: 'support', label: 'Support', href: '/support' },
  ];

  // =========================================================================
  // 1. PUBLIC MARKETING WEBSITE SHELL
  // =========================================================================
  if (!isAppRoute) {
    return (
      <div className="min-h-screen flex flex-col bg-paper text-ink">
        <a className="skip-link" href="#main">
          Skip to content
        </a>

        <header className="sticky top-0 z-40 border-b border-rule obsidian-bar">
          <div className="mx-auto flex h-16 max-w-[1080px] items-center justify-between gap-4 px-5 sm:px-8">
            <a
              href="/"
              onClick={(e) => navigate('landing', e)}
              className="inline-flex items-center gap-2.5 font-display text-[16px] font-semibold tracking-tight text-ink hover:opacity-90 transition-opacity"
            >
              <KhipuLogo size={24} className="text-ink" />
              <span>Khipu</span>
            </a>

            <nav className="hidden md:flex items-center gap-7" aria-label="Website">
              {publicLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.href}
                  aria-current={route === link.id ? 'page' : undefined}
                  onClick={(e) => navigate(link.id, e)}
                  className={`text-[14px] transition-colors ${
                    route === link.id
                      ? 'text-ink font-medium'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="flex items-center gap-2">
              {authReady && user ? (
                <Button variant="primary" size="sm" onClick={() => navigate('app-home')}>
                  Open dashboard
                </Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate('app-home')}
                    className="hidden sm:inline-flex"
                  >
                    Sign in
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => navigate('app-home')}>
                    Get started
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                aria-label="Open menu"
                onClick={() => setMobileMenuOpen(true)}
              >
                <Menu size={18} strokeWidth={1.75} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </header>

        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetContent title="Khipu" side="right" className="max-w-[300px]">
            <nav className="flex flex-col gap-1" aria-label="Mobile website">
              <a
                href="/"
                onClick={(e) => navigate('landing', e)}
                className="rounded-[6px] px-3 py-2.5 text-[15px] text-ink hover:bg-paper-3"
              >
                Home
              </a>
              {publicLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.href}
                  onClick={(e) => navigate(link.id, e)}
                  className="rounded-[6px] px-3 py-2.5 text-[15px] text-ink-2 hover:bg-paper-3 hover:text-ink"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-4 pt-4 border-t border-rule">
                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  onClick={() => navigate('app-home')}
                >
                  {user ? 'Open dashboard' : 'Sign in'}
                </Button>
              </div>
            </nav>
          </SheetContent>
        </Sheet>

        <main id="main" className="flex-1">
          {errorMsg && (
            <div className="mx-auto max-w-[1080px] px-5 sm:px-8 pt-6">
              <div className="flex items-center justify-between gap-3 rounded-[6px] border border-bad/40 bg-bad-soft px-4 py-3 text-[13px] text-bad" role="alert">
                <span>{errorMsg}</span>
                <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {route === 'landing' && (
            <PublicLanding user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} />
          )}
          {route === 'pricing' && (
            <PricingPage user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} />
          )}
          {route === 'about' && (
            <AboutPage user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} />
          )}
          {route === 'blog' && <BlogPage />}
          {route === 'support' && <SupportPage />}
          {route === 'privacy' && <PrivacyPolicyPage />}
          {route === 'terms' && <TermsPage />}
        </main>

        <footer className="border-t border-rule py-10">
          <div className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-6 px-5 sm:px-8 text-[13px] text-muted">
            <div className="inline-flex items-center gap-2.5 text-ink">
              <KhipuLogo size={20} className="text-ink" />
              <span className="font-display font-semibold">Khipu</span>
              <span className="text-muted font-normal ml-2">&copy; 2026</span>
            </div>
            <nav className="flex flex-wrap items-center gap-6" aria-label="Footer">
              <a href="/pricing" onClick={(e) => navigate('pricing', e)} className="hover:text-ink transition-colors">
                Pricing
              </a>
              <a href="/about" onClick={(e) => navigate('about', e)} className="hover:text-ink transition-colors">
                About
              </a>
              <a href="/blog" onClick={(e) => navigate('blog', e)} className="hover:text-ink transition-colors">
                Blog
              </a>
              <a href="/support" onClick={(e) => navigate('support', e)} className="hover:text-ink transition-colors">
                Support
              </a>
              <a href="/privacy" onClick={(e) => navigate('privacy', e)} className="hover:text-ink transition-colors">
                Privacy
              </a>
              <a href="/terms" onClick={(e) => navigate('terms', e)} className="hover:text-ink transition-colors">
                Terms
              </a>
            </nav>
          </div>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // 2. STRICT AUTH GATE (Zero leaked sidebar, tabs, or workspace data)
  // =========================================================================
  if (!authReady || !user) {
    return (
      <div className="relative min-h-screen flex flex-col bg-paper text-ink overflow-hidden">
        <div className="pointer-events-none absolute inset-0 dot-grid-bg opacity-60" aria-hidden="true" />
        <header className="relative z-10 flex h-16 items-center justify-between px-6 border-b border-rule">
          <a
            href="/"
            onClick={(e) => navigate('landing', e)}
            className="inline-flex items-center gap-2.5 font-display text-[16px] font-semibold text-ink"
          >
            <KhipuLogo size={24} className="text-ink" />
            <span>Khipu</span>
          </a>
          <Button variant="ghost" size="sm" onClick={() => navigate('landing')}>
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to website</span>
          </Button>
        </header>

        <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-12">
          {!authReady ? (
            <div className="text-[14px] text-muted">Checking session...</div>
          ) : (
            <section className="w-full max-w-[400px] space-y-6 animate-fade-up" aria-label="Sign in">
              <div className="space-y-2">
                <h1 className="font-display text-[28px] font-semibold leading-tight text-ink">
                  {route === 'app-pair' && pairCode
                    ? 'Approve terminal login'
                    : authMode === 'signup'
                      ? 'Create your account'
                      : 'Sign in to Khipu'}
                </h1>
                <p className="text-[14px] text-muted">
                  {route === 'app-pair' && pairCode ? (
                    <>
                      Sign in to authorize code{' '}
                      <code className="font-mono text-accent">{pairCode}</code>.
                    </>
                  ) : (
                    'Your private workspace across all your devices.'
                  )}
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-[6px] border border-bad/40 bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad" role="alert">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleAuthSubmit} className="space-y-4">
                {authMode === 'signup' && (
                  <Field label="Name (optional)">
                    <Input
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      placeholder="Alex Rivera"
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                    />
                  </Field>
                )}

                <Field label="Email">
                  <Input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                  />
                </Field>

                <Field label="Password">
                  <PasswordInput
                    required
                    minLength={8}
                    autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder="At least 8 characters"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                  />
                </Field>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={authSubmitting}
                  className="w-full"
                >
                  <LogIn size={15} strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    {authSubmitting
                      ? 'Please wait...'
                      : authMode === 'signup'
                        ? 'Create free account'
                        : 'Sign in'}
                  </span>
                </Button>
              </form>

              <div className="flex items-center justify-between pt-3 border-t border-rule text-[13px]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                    setErrorMsg(null);
                  }}
                  className="text-ink-2 hover:text-accent transition-colors cursor-pointer"
                >
                  {authMode === 'signin'
                    ? 'Create free account'
                    : 'Already have an account? Sign in'}
                </button>
                <a
                  href="/privacy"
                  onClick={(e) => navigate('privacy', e)}
                  className="text-muted hover:text-ink transition-colors"
                >
                  Privacy
                </a>
              </div>
            </section>
          )}
        </main>
      </div>
    );
  }

  // =========================================================================
  // 3. STANDALONE FOCUSED CLI APPROVAL (/cli-auth?code=XXXX-YYYY)
  // =========================================================================
  if (route === 'app-pair') {
    return (
      <div className="min-h-screen flex flex-col bg-paper text-ink">
        <header className="flex h-16 items-center justify-between px-6 border-b border-rule">
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2.5 font-display text-[16px] font-semibold text-ink"
          >
            <KhipuLogo size={24} className="text-ink" />
            <span>Khipu</span>
          </a>
          <Button variant="ghost" size="sm" onClick={() => navigate('app-devices')}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Go to Devices</span>
          </Button>
        </header>

        <main className="flex flex-1 items-center justify-center px-5 py-12">
          <section className="w-full max-w-[420px] space-y-6">
            <div>
              <h1 className="font-display text-[26px] font-semibold text-ink">
                Approve terminal login
              </h1>
              <p className="mt-2 text-[14px] text-muted">
                Confirm the 8-character code shown in your terminal.
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-[6px] border border-bad/40 bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad" role="alert">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleApproveCli} className="space-y-4">
              <Field label="Pairing code">
                <Input
                  type="text"
                  maxLength={9}
                  placeholder="ABCD-2345"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                  className="h-12 font-mono text-[18px] tracking-[0.14em] uppercase"
                />
              </Field>
              <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
                <ShieldCheck size={16} strokeWidth={1.8} aria-hidden="true" />
                <span>{busy ? 'Approving...' : 'Approve device'}</span>
              </Button>
            </form>

            <p className="text-[12px] text-muted border-t border-rule pt-4">
              Signed in as <span className="text-ink-2">{user.email}</span>. Your private key stays
              on your device.
            </p>
          </section>
        </main>
      </div>
    );
  }

  // =========================================================================
  // 4. AUTHENTICATED APP SHELL (Persistent 240px left sidebar, zero doc bleed)
  // =========================================================================
  const navItems = [
    { id: 'app-home', label: 'Overview', icon: Network },
    { id: 'app-dream', label: 'Dream', icon: Moon },
    { id: 'app-devices', label: 'Devices', icon: Laptop, count: activeDeviceCount },
    { id: 'app-teams', label: 'Teams', icon: Users },
    { id: 'app-billing', label: 'Billing', icon: CreditCard },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2.5 font-display text-[16px] font-semibold text-ink"
          >
            <KhipuLogo size={24} className="text-ink" />
            <span>Khipu</span>
          </a>
          <Badge variant="default" className="capitalize">
            {account?.plan || 'free'}
          </Badge>
        </div>

        <nav className="flex flex-col gap-1" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <a
                key={item.id}
                href={pathnameFromRoute(item.id)}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => navigate(item.id, e)}
                className={`flex h-9 items-center justify-between rounded-[6px] px-2.5 text-[13.5px] font-medium transition-colors ${
                  active
                    ? 'bg-paper-3 text-ink border border-rule'
                    : 'text-muted hover:text-ink hover:bg-paper-3/60 border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon
                    size={15}
                    strokeWidth={1.75}
                    className={active ? 'text-accent' : 'text-muted'}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span className="font-mono text-[11px] text-muted tabular-nums">
                    {item.count}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
      </div>

      <div className="space-y-1 border-t border-rule pt-4">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setCliSetupOpen(true);
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] text-muted hover:bg-paper-3/60 hover:text-ink transition-colors cursor-pointer"
        >
          <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>CLI Setup</span>
        </button>

        <a
          href="/"
          onClick={(e) => navigate('landing', e)}
          className="flex h-9 items-center justify-between rounded-[6px] px-2.5 text-[13px] text-muted hover:bg-paper-3/60 hover:text-ink transition-colors"
        >
          <span>Website</span>
          <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
        </a>

        <div className="mt-2 pt-3 border-t border-rule flex items-center justify-between gap-2 px-2">
          <div className="min-w-0">
            <div className="truncate text-[12px] font-medium text-ink-2">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-muted hover:bg-paper-3 hover:text-ink transition-colors cursor-pointer"
          >
            <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-paper text-ink">
      {/* Desktop persistent 240px left sidebar */}
      <aside className="hidden lg:block w-[240px] shrink-0 border-r border-rule obsidian-glass sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile top bar */}
      <header className="flex lg:hidden h-14 items-center justify-between border-b border-rule px-4 obsidian-bar sticky top-0 z-30">
        <a
          href="/app"
          onClick={(e) => navigate('app-home', e)}
          className="inline-flex items-center gap-2 font-display text-[15px] font-semibold text-ink"
        >
          <KhipuLogo size={22} className="text-ink" />
          <span>Khipu</span>
        </a>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open workspace navigation"
          onClick={() => setMobileMenuOpen(true)}
        >
          <Menu size={18} strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </header>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" title="Workspace navigation" bare>
          {sidebarContent}
        </SheetContent>
      </Sheet>

      {/* Fluid workspace canvas */}
      <main id="main" className="flex-1 min-w-0 flex flex-col">
        {!online && (
          <div className="flex items-center gap-2 border-b border-accent/40 bg-accent-soft px-6 py-2.5 text-[13px] text-accent" role="status">
            <WifiOff size={14} aria-hidden="true" />
            <span>Offline. Cloud sync paused. Local memory keeps working.</span>
          </div>
        )}

        <div
          className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[min(380px,calc(100vw-40px))] flex-col gap-2"
          aria-live="polite"
        >
          {errorMsg && !connectOpen && (
            <div
              role="alert"
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-[8px] border border-bad/40 bg-paper-2 px-4 py-3 text-[13px] text-ink shadow-2xl animate-swap-in"
            >
              <span className="inline-flex items-start gap-2.5">
                <AlertTriangle size={15} strokeWidth={1.8} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
                <span>{errorMsg}</span>
              </span>
              <button type="button" aria-label="Dismiss" onClick={() => setErrorMsg(null)} className="shrink-0 text-muted hover:text-ink cursor-pointer">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          {banner && (
            <div
              role="status"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-[8px] border border-rule-2 bg-paper-2 px-4 py-3 text-[13px] text-ink shadow-2xl animate-swap-in"
            >
              <span className="inline-flex items-start gap-2.5">
                <CheckCircle2
                  size={15}
                  strokeWidth={1.8}
                  className={`mt-0.5 shrink-0 ${banner.tone === 'warn' ? 'text-accent' : 'text-ok'}`}
                  aria-hidden="true"
                />
                <span>{banner.text}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {banner.undoAction && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-accent"
                    onClick={() => {
                      const fn = banner.undoAction;
                      setBanner(null);
                      fn();
                    }}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Undo</span>
                  </Button>
                )}
                <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)} className="text-muted hover:text-ink cursor-pointer">
                  <X size={14} aria-hidden="true" />
                </button>
              </span>
            </div>
          )}
        </div>

        {/* OVERVIEW: 3D Spatial Memory Graph default + Log view toggle */}
        {route === 'app-home' && overviewMode === 'graph' && (
          <SpatialMemoryGraph
            devices={devices}
            deltas={deltas}
            activeDeviceCount={activeDeviceCount}
            totalEvents={totalEvents}
            onConnectDevice={() => setConnectOpen(true)}
            onOpenCliSetup={() => setCliSetupOpen(true)}
            onSwitchToLog={() => setOverviewMode('log')}
            onRefresh={() => refreshWorkspace(user)}
          />
        )}

        {route === 'app-home' && overviewMode === 'log' && (
          <div className="flex-1 flex flex-col">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-6 py-3.5 obsidian-bar">
              <div className="flex items-center gap-3">
                <h1 className="font-display text-[18px] font-semibold text-ink">Sync activity</h1>
              </div>

              <div className="flex items-center gap-2">
                <div
                  className="inline-flex items-center rounded-[6px] border border-rule bg-paper-3 p-0.5"
                  role="group"
                  aria-label="Switch overview mode"
                >
                  <button
                    type="button"
                    aria-pressed="false"
                    onClick={() => setOverviewMode('graph')}
                    className="inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-[12px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    <Network size={13} strokeWidth={1.8} aria-hidden="true" />
                    <span>Graph</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed="true"
                    className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-paper-2 px-2.5 text-[12px] font-medium text-ink cursor-pointer"
                  >
                    <List size={13} strokeWidth={1.8} aria-hidden="true" />
                    <span>Log</span>
                  </button>
                </div>

                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => refreshWorkspace(user)}
                  aria-label="Refresh"
                >
                  <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
                </Button>

                <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
                  <Plus size={14} strokeWidth={2} aria-hidden="true" />
                  <span>Connect device</span>
                </Button>
              </div>
            </header>

            <div className="px-6 py-5 space-y-5 max-w-[1200px]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search
                      size={14}
                      strokeWidth={1.75}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      aria-label="Filter sync bundles"
                      placeholder="Filter digest or device"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-9 pl-9 w-[250px] text-[13px]"
                    />
                  </div>
                  <Select
                    aria-label="Filter by device key"
                    value={filterFingerprint}
                    onChange={(e) => setFilterFingerprint(e.target.value)}
                    className="h-9 w-auto text-[13px]"
                  >
                    <option value="all">All devices ({distinctFingerprints.length})</option>
                    {distinctFingerprints.map((fp) => (
                      <option key={fp} value={fp}>
                        {fingerprintToName.get(fp) || fp}
                      </option>
                    ))}
                  </Select>
                </div>
                <span className="font-mono text-[12px] text-muted tabular-nums">
                  {filteredDeltas.length} of {deltas.length}
                </span>
              </div>

              {isLoading ? (
                <div className="py-10 text-[14px] text-muted">Loading backups...</div>
              ) : filteredDeltas.length === 0 ? (
                <div className="py-14 space-y-3 border-t border-rule">
                  <h2 className="font-display text-[17px] font-semibold text-ink">
                    {deltas.length === 0 ? 'No encrypted backups yet' : 'No matching backups'}
                  </h2>
                  <p className="text-[14px] text-muted max-w-[46ch]">
                    {deltas.length === 0
                      ? 'Connect a device and run sync to see encrypted backup activity here.'
                      : 'Try clearing the search box or selecting all devices.'}
                  </p>
                  {deltas.length === 0 ? (
                    <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
                      Connect device
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearchQuery('');
                        setFilterFingerprint('all');
                      }}
                    >
                      Reset filters
                    </Button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto border-t border-rule">
                  <table className="w-full text-left border-collapse text-[13.5px]">
                    <thead>
                      <tr className="border-b border-rule text-[12px] font-medium text-muted">
                        <th className="py-3 pr-4">Digest</th>
                        <th className="py-3 px-4">Device</th>
                        <th className="py-3 px-4">Events</th>
                        <th className="py-3 px-4">Size</th>
                        <th className="py-3 px-4">Synced</th>
                        <th className="py-3 pl-4 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {filteredDeltas.map((delta) => {
                        const isOpen = expandedDelta === delta.id;
                        const originName = fingerprintToName.get(delta.keyFingerprint);
                        return (
                          <React.Fragment key={delta.id}>
                            <tr className={isOpen ? 'bg-paper-3' : 'hover:bg-paper-2/40'}>
                              <td className="py-3 pr-4 font-mono text-[12px] text-cool">
                                {String(delta.bundleDigest || '').slice(0, 16)}
                              </td>
                              <td className="py-3 px-4 font-mono text-[12px] text-ink-2">
                                {originName || String(delta.keyFingerprint || '').slice(0, 12)}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-ink">
                                {delta.eventCount}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-muted">
                                {formatBytes(delta.ciphertextHex)}
                              </td>
                              <td className="py-3 px-4 font-mono text-[12px] text-muted whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
                                  <Clock size={12} aria-hidden="true" />
                                  <span title={fullTimestamp(delta.createdAt)}>{formatTimestamp(delta.createdAt)}</span>
                                </span>
                              </td>
                              <td className="py-3 pl-4 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-expanded={isOpen}
                                  onClick={() => setExpandedDelta(isOpen ? null : delta.id)}
                                >
                                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                  <span>{isOpen ? 'Hide' : 'Inspect'}</span>
                                </Button>
                              </td>
                            </tr>
                            {isOpen && (
                              <tr>
                                <td colSpan={6} className="p-0">
                                  <div className="bg-paper-3 border-l-2 border-cool px-5 py-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                      <span className="font-mono text-[12px] text-cool break-all">
                                        {delta.bundleDigest}
                                      </span>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => copyText(`dig-${delta.id}`, delta.bundleDigest || '')}
                                      >
                                        {copiedId === `dig-${delta.id}` ? (
                                          <>
                                            <Check size={13} className="text-ok" />
                                            <span>Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={13} />
                                            <span>Copy digest</span>
                                          </>
                                        )}
                                      </Button>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                                      <div>
                                        <span className="text-muted block">Key fingerprint</span>
                                        <span className="font-mono text-accent">{delta.keyFingerprint}</span>
                                      </div>
                                      <div>
                                        <span className="text-muted block">Nonce</span>
                                        <span className="font-mono text-ink-2 break-all">{delta.nonceHex}</span>
                                      </div>
                                    </div>
                                    <div className="font-mono text-[11px] text-muted break-all leading-relaxed pt-2 border-t border-rule">
                                      {(delta.ciphertextHex || '').slice(0, 280)}
                                      {(delta.ciphertextHex || '').length > 280 ? '...' : ''}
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
            </div>
          </div>
        )}

        {/* DEVICES */}
        {route === 'app-devices' && (
          <div className="px-6 py-7 max-w-[1160px] space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
              <div>
                <h1 className="font-display text-[24px] font-semibold text-ink">Devices</h1>
                <p className="mt-1 text-[14px] text-muted">
                  Computers allowed to sync. Revoke a lost laptop anytime.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                <span>Connect device</span>
              </Button>
            </div>

            {isLoading ? (
              <div className="py-10 text-[14px] text-muted">Loading devices...</div>
            ) : devices.length === 0 ? (
              <div className="py-14 space-y-4 max-w-[420px]">
                <h2 className="font-display text-[18px] font-semibold text-ink">
                  No devices connected
                </h2>
                <p className="text-[14px] text-muted leading-relaxed">
                  Connect your first laptop using a terminal pairing code or key fingerprint.
                </p>
                <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
                  <Plus size={14} strokeWidth={2} aria-hidden="true" />
                  <span>Connect device</span>
                </Button>
              </div>
            ) : (
              <div role="table" aria-label="Devices" className="text-[14px]">
                <div
                  role="row"
                  className="hidden md:grid grid-cols-[1.5fr_1.2fr_1.1fr_0.8fr_0.8fr_auto] gap-4 border-b border-rule py-3 text-[12px] font-medium text-muted"
                >
                  <span role="columnheader">Device</span>
                  <span role="columnheader">Platform</span>
                  <span role="columnheader">Fingerprint</span>
                  <span role="columnheader">Status</span>
                  <span role="columnheader">Last sync</span>
                  <span role="columnheader" className="w-[148px] text-right">Actions</span>
                </div>
                <div className="divide-y divide-rule border-b border-rule md:border-b-0">
                  {devices.map((d) => {
                    const isActive = d.status === 'active';
                    const confirming = confirmDeleteId === d.id;
                    const synced = deviceLastSync(d);
                    return (
                      <div
                        key={d.id}
                        role="row"
                        className="grid grid-cols-[1fr_auto] md:grid-cols-[1.5fr_1.2fr_1.1fr_0.8fr_0.8fr_auto] items-center gap-x-4 gap-y-1.5 py-3.5"
                      >
                        <span role="cell" className="inline-flex min-w-0 items-center gap-2 font-medium text-ink">
                          <PlatformIcon platform={d.platform} />
                          <span className="truncate">{d.name}</span>
                        </span>
                        <span role="cell" className="md:order-none order-2 justify-self-end md:justify-self-start">
                          <Badge variant={isActive ? 'ok' : 'bad'} className="md:hidden">
                            {isActive ? 'Active' : 'Revoked'}
                          </Badge>
                          <span className="hidden md:inline text-[13px] text-muted">
                            {PLATFORM_LABELS[d.platform] || d.platform}
                          </span>
                        </span>
                        <span role="cell" className="col-span-2 md:col-span-1 order-3 md:order-none font-mono text-[12px] text-cool">
                          <span className="inline-flex items-center gap-1.5">
                            <KeyRound size={12} aria-hidden="true" />
                            <span>{d.keyFingerprint}</span>
                          </span>
                          <span className="md:hidden text-muted font-body">
                            {' '}
                            on {PLATFORM_LABELS[d.platform] || d.platform}
                          </span>
                        </span>
                        <span role="cell" className="hidden md:block">
                          <Badge variant={isActive ? 'ok' : 'bad'}>{isActive ? 'Active' : 'Revoked'}</Badge>
                        </span>
                        <span
                          role="cell"
                          title={synced ? fullTimestamp(synced) : 'This device has not uploaded a backup yet.'}
                          className="order-4 md:order-none text-[12px] text-muted whitespace-nowrap"
                        >
                          <span className="md:hidden">Last sync </span>
                          {synced ? timeAgo(synced) : 'Never'}
                        </span>
                        <span role="cell" className="order-5 md:order-none justify-self-end md:w-[148px] flex items-center justify-end gap-1">
                          {!confirming ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeviceStatus(d, isActive ? 'revoked' : 'active', isActive)}
                              >
                                {isActive ? (
                                  <>
                                    <ShieldOff size={13} aria-hidden="true" />
                                    <span>Revoke</span>
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck size={13} aria-hidden="true" />
                                    <span>Restore</span>
                                  </>
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${d.name}`}
                                onClick={() => setConfirmDeleteId(d.id)}
                                className="text-bad hover:text-bad hover:bg-bad-soft"
                              >
                                <Trash2 size={13} aria-hidden="true" />
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button variant="danger" size="sm" onClick={() => handleDeleteDevice(d)}>
                                Delete
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                                Cancel
                              </Button>
                            </>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {route === 'app-dream' && (
          <DreamView
            showNotice={showNotice}
            setErrorMsg={setErrorMsg}
            onUpgrade={() => navigate('app-billing')}
          />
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
            onRefreshWorkspace={() => refreshWorkspace(user)}
            onNotice={showNotice}
            onError={setErrorMsg}
          />
        )}
      </main>

      {/* Slide-over drawers (Connect Device + CLI Setup Guide) */}
      <ConnectDeviceDrawer
        open={connectOpen}
        onOpenChange={setConnectOpen}
        origin={origin}
        pairCode={pairCode}
        setPairCode={setPairCode}
        onApproveCli={handleApproveCli}
        onAddManual={handleAddManualDevice}
        busy={busy}
        error={connectOpen ? errorMsg : null}
        onClearError={() => setErrorMsg(null)}
        copiedId={copiedId}
        onCopy={copyText}
      />

      <CliSetupDrawer
        open={cliSetupOpen}
        onOpenChange={setCliSetupOpen}
        origin={origin}
        copiedId={copiedId}
        onCopy={copyText}
      />
    </div>
  );
}
