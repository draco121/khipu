import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  GitBranch,
  Laptop,
  LayoutGrid,
  List,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Moon,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  Unlock,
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
import { VigillLogo } from './components/VigillLogo.jsx';
import { SUPPORTED_TOOL_IDS, ToolLogoStrip } from './components/ToolIcons.jsx';
import {
  clearStoredBridge,
  consumeBridgeHashParams,
  fetchBridgeOverview,
  getStoredBridge,
  saveStoredBridge,
  searchBridgeMemories,
  triggerBridgeSync,
} from './lib/bridge.js';
import { Button } from './components/ui/Button.jsx';
import { Badge } from './components/ui/Badge.jsx';
import { Field, Input, PasswordInput, Select } from './components/ui/Input.jsx';
import { Sheet, SheetContent } from './components/ui/Sheet.jsx';
import { friendlyError } from './lib/errors.js';
import { fullTimestamp, timeAgo } from './lib/time.js';
import {
  getStoredConsent,
  initOptionalThirdPartyAnalytics,
  needsThirdPartyConsent,
  setStoredConsent,
  trackEvent,
} from './lib/analytics.js';
import { LEGAL } from './lib/legal.js';

const PublicLanding = lazy(() => import('./components/PublicLanding.jsx'));
const PricingPage = lazy(() => import('./components/PricingPage.jsx'));
const AboutPage = lazy(() => import('./components/PublicPages.jsx').then((m) => ({ default: m.AboutPage })));
const BlogPage = lazy(() => import('./components/PublicPages.jsx').then((m) => ({ default: m.BlogPage })));
const PrivacyPolicyPage = lazy(() => import('./components/PublicPages.jsx').then((m) => ({ default: m.PrivacyPolicyPage })));
const SupportPage = lazy(() => import('./components/PublicPages.jsx').then((m) => ({ default: m.SupportPage })));
const TermsPage = lazy(() => import('./components/PublicPages.jsx').then((m) => ({ default: m.TermsPage })));
const RefundPolicyPage = lazy(() => import('./components/PublicPages.jsx').then((m) => ({ default: m.RefundPolicyPage })));
const SpatialMemoryGraph = lazy(() => import('./components/SpatialMemoryGraph.jsx'));
const OverviewView = lazy(() => import('./components/OverviewView.jsx'));
const MemoriesView = lazy(() => import('./components/MemoriesView.jsx'));
const WorkstreamsView = lazy(() => import('./components/WorkstreamsView.jsx'));
const DevicesView = lazy(() => import('./components/DevicesView.jsx'));
const SecurityView = lazy(() => import('./components/SecurityView.jsx'));
const SettingsView = lazy(() => import('./components/SettingsView.jsx'));
const CommandPalette = lazy(() => import('./components/CommandPalette.jsx'));
const LocalBridgeDrawer = lazy(() => import('./components/LocalBridgeDrawer.jsx'));
const ConnectDeviceDrawer = lazy(() => import('./components/ConnectDeviceDrawer.jsx'));
const CliSetupDrawer = lazy(() => import('./components/CliSetupDrawer.jsx'));
const TeamsView = lazy(() => import('./components/TeamsView.jsx'));
const BillingView = lazy(() => import('./components/BillingView.jsx'));
const DreamView = lazy(() => import('./components/DreamView.jsx'));

const HEX_16_RE = /^[a-f0-9]{16}$/;
const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const APP_ROUTES = new Set([
  'app-home',
  'app-memories',
  'app-workstreams',
  'app-dream',
  'app-devices',
  'app-teams',
  'app-security',
  'app-billing',
  'app-settings',
  'app-pair',
]);

const ROUTE_TITLES = {
  landing: 'Vigill: One memory for all your AI coding tools',
  pricing: 'Pricing | Vigill',
  about: 'About | Vigill',
  blog: 'Blog | Vigill',
  support: 'Support | Vigill',
  privacy: 'Privacy Policy | Vigill',
  terms: 'Terms of Service | Vigill',
  refund: 'Refund & Cancellation Policy | Vigill',
  'app-home': 'Overview | Vigill',
  'app-memories': 'Memories | Vigill',
  'app-workstreams': 'Workstreams | Vigill',
  'app-dream': 'Dream | Vigill',
  'app-devices': 'Devices | Vigill',
  'app-teams': 'Teams | Vigill',
  'app-security': 'Security & DLP | Vigill',
  'app-billing': 'Billing | Vigill',
  'app-settings': 'Settings | Vigill',
  'app-pair': 'Approve Terminal | Vigill',
};

function parseInitialRoute() {
  const path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const hasCode = Boolean((params.get('code') || '').trim());

  const viewParam = (params.get('view') || '').toLowerCase();
  const overviewMode = viewParam === 'map' ? 'graph' : viewParam === 'log' ? 'log' : 'command';

  if (path === '/app/daemon' || path.startsWith('/daemon')) {
    return { route: 'app-home', openCliSetup: true, openConnect: false, overviewMode };
  }
  if (path === '/app/pair' || path.startsWith('/cli-auth')) {
    if (hasCode) {
      return { route: 'app-pair', openCliSetup: false, openConnect: false, overviewMode };
    }
    return { route: 'app-devices', openCliSetup: false, openConnect: true, overviewMode };
  }
  if (path === '/app' || path.startsWith('/console')) {
    return { route: 'app-home', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/memories' || path.startsWith('/memories')) {
    return { route: 'app-memories', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/workstreams' || path.startsWith('/workstreams')) {
    return { route: 'app-workstreams', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/dream' || path.startsWith('/dream')) {
    return { route: 'app-dream', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/devices' || path.startsWith('/devices') || path.startsWith('/machines')) {
    return { route: 'app-devices', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/teams' || path.startsWith('/teams')) {
    return { route: 'app-teams', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/security' || path.startsWith('/security-policy')) {
    return { route: 'app-security', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/settings' || path.startsWith('/settings')) {
    return { route: 'app-settings', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/billing' || path.startsWith('/billing')) {
    return { route: 'app-billing', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/pricing') return { route: 'pricing', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/about') return { route: 'about', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/blog') return { route: 'blog', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/support' || path.startsWith('/docs')) {
    return { route: 'support', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/privacy' || path.startsWith('/security')) {
    return { route: 'privacy', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/terms' || path.startsWith('/legal')) {
    return { route: 'terms', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/refund' || path === '/refunds' || path.startsWith('/cancellation')) {
    return { route: 'refund', openCliSetup: false, openConnect: false, overviewMode };
  }
  return { route: 'landing', openCliSetup: false, openConnect: false, overviewMode };
}

function pathnameFromRoute(route) {
  switch (route) {
    case 'pricing': return '/pricing';
    case 'about': return '/about';
    case 'blog': return '/blog';
    case 'support': return '/support';
    case 'privacy': return '/privacy';
    case 'terms': return '/terms';
    case 'refund': return '/refund';
    case 'app-home': return '/app';
    case 'app-memories': return '/app/memories';
    case 'app-workstreams': return '/app/workstreams';
    case 'app-dream': return '/app/dream';
    case 'app-devices': return '/app/devices';
    case 'app-teams': return '/app/teams';
    case 'app-security': return '/app/security';
    case 'app-billing': return '/app/billing';
    case 'app-settings': return '/app/settings';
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

function formatBytes(deltaOrHex) {
  const bytes =
    typeof deltaOrHex === 'object' && deltaOrHex !== null
      ? Number.isFinite(Number(deltaOrHex.ciphertextBytes))
        ? Number(deltaOrHex.ciphertextBytes)
        : Math.floor((deltaOrHex.ciphertextHex?.length || 0) / 2)
      : Math.floor((String(deltaOrHex || '').length || 0) / 2);
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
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
  const [telemetrySummary, setTelemetrySummary] = useState(null);
  const [recentDreamRuns, setRecentDreamRuns] = useState([]);

  const [overviewMode, setOverviewMode] = useState(initial.overviewMode || 'command');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [bridgeInfo, setBridgeInfo] = useState(() => consumeBridgeHashParams() || getStoredBridge());
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [bridgeOverview, setBridgeOverview] = useState(null);
  const [bridgeLocalMemories, setBridgeLocalMemories] = useState([]);
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [forceCloudLogin, setForceCloudLogin] = useState(false);

  const isLocalhost = useMemo(
    () =>
      typeof window !== 'undefined' &&
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost'),
    []
  );
  const localOfflineMode = isLocalhost && bridgeConnected && !user && !forceCloudLogin;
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
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [showConsentBanner, setShowConsentBanner] = useState(() => needsThirdPartyConsent());

  useEffect(() => {
    const stored = getStoredConsent();
    initOptionalThirdPartyAnalytics(stored === 'granted');
  }, []);

  useEffect(() => {
    trackEvent('page_view', { route }, pathnameFromRoute(route));
  }, [route]);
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
      setOverviewMode(parsed.overviewMode || 'command');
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

  const loadBridgeData = useCallback(async (creds = null) => {
    const activeCreds = creds || bridgeInfo || getStoredBridge();
    if (!activeCreds?.token) return false;
    try {
      const ov = await fetchBridgeOverview(activeCreds);
      setBridgeOverview(ov);
      setBridgeConnected(true);
      setBridgeInfo(activeCreds);
      try {
        const mems = await searchBridgeMemories({ limit: 60 });
        setBridgeLocalMemories(Array.isArray(mems.items) ? mems.items : []);
      } catch {
        setBridgeLocalMemories([]);
      }
      return true;
    } catch {
      setBridgeConnected(false);
      setBridgeOverview(null);
      setBridgeLocalMemories([]);
      return false;
    }
  }, [bridgeInfo]);

  useEffect(() => {
    if (bridgeInfo?.token) {
      loadBridgeData(bridgeInfo);
    }
    // Run once on mount to auto-reconnect stored or hash-provided local bridge credentials.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleConnectBridge(port, token) {
    const creds = { port, token };
    const ov = await fetchBridgeOverview(creds);
    saveStoredBridge(creds);
    setBridgeInfo(creds);
    setBridgeOverview(ov);
    setBridgeConnected(true);
    try {
      const mems = await searchBridgeMemories({ limit: 60 });
      setBridgeLocalMemories(Array.isArray(mems.items) ? mems.items : []);
    } catch {
      setBridgeLocalMemories([]);
    }
    setBridgeOpen(false);
    showNotice(`Local vault unlocked (${ov.branch}).`, 'ok');
  }

  function handleDisconnectBridge() {
    clearStoredBridge();
    setBridgeInfo(null);
    setBridgeConnected(false);
    setBridgeOverview(null);
    setBridgeLocalMemories([]);
    setBridgeOpen(false);
    showNotice('Local vault locked.', 'ok');
  }

  async function handleTriggerLocalSync() {
    setSyncingLocal(true);
    try {
      const res = await triggerBridgeSync();
      await loadBridgeData();
      showNotice(
        `Local sync done (${res.tapped} tapped, ${res.orphanedArchived} evicted, ${res.autoInvariants} invariants).`,
        'ok'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Local sync failed.');
    } finally {
      setSyncingLocal(false);
    }
  }

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isAppRoute || (!user && !localOfflineMode)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAppRoute, user, localOfflineMode]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  function setOverviewModeAndUrl(nextMode) {
    setOverviewMode(nextMode);
    if (route === 'app-home') {
      const q = nextMode === 'graph' ? '?view=map' : nextMode === 'log' ? '?view=log' : '';
      const target = `/app${q}`;
      if (`${window.location.pathname}${window.location.search}` !== target) {
        window.history.pushState({}, '', target);
      }
    }
  }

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
      setTelemetrySummary(null);
      setRecentDreamRuns([]);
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
      setTelemetrySummary(data.telemetrySummary || null);
      setRecentDreamRuns(Array.isArray(data.recentDreamRuns) ? data.recentDreamRuns : []);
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
    if (authMode === 'signup' && !acceptedTerms) {
      setErrorMsg('Please agree to the Terms of Service and Privacy Policy to create an account.');
      return;
    }
    setAuthSubmitting(true);
    try {
      if (authMode === 'signup') {
        await registerWithEmailPassword(trimmedEmail, authPassword, authName.trim(), {
          acceptedTerms: true,
          consentVersion: LEGAL.policyVersion,
        });
        trackEvent('signup_completed', { consentVersion: LEGAL.policyVersion });
      } else {
        await signInWithEmailPassword(trimmedEmail, authPassword);
      }
      setAuthPassword('');
      setAcceptedTerms(false);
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

  async function handleRenameDevice(device, nextName) {
    setErrorMsg(null);
    try {
      const activeUser = await ensureSignedIn();
      if (!activeUser) return false;
      const idToken = await activeUser.getIdToken();
      const res = await fetch(`/api/v1/devices/${encodeURIComponent(device.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ name: nextName }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(friendlyError(payload, 'Could not rename device.'));
        return false;
      }
      await refreshWorkspace(activeUser);
      showNotice(`Renamed device to "${nextName}".`, 'ok');
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not rename device.');
      return false;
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
    const isLanding = route === 'landing';
    return (
      <div
        className={`min-h-screen flex flex-col text-ink ${
          isLanding ? 'bg-transparent' : 'brutal-paper-grid'
        }`}
      >
        <a className="skip-link" href="#main">
          Skip to content
        </a>

        {/* Modern Neo-Brutalist Top Navigation */}
        <header className="sticky top-0 z-40 border-b-2 border-[#0d0d0d] bg-[#f4f1ea]">
          <div className="mx-auto flex h-[68px] max-w-[1280px] items-center justify-between gap-4 px-5 sm:px-8">
            <a
              href="/"
              onClick={(e) => navigate('landing', e)}
              className="inline-flex items-center gap-2.5 font-display text-[21px] font-extrabold tracking-[-0.03em] leading-none text-[#0d0d0d] shrink-0"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white shadow-[2px_2px_0_#0d0d0d]">
                <VigillLogo size={22} className="text-[#0d0d0d]" />
              </span>
              <span>Vigill</span>
            </a>

            <nav className="hidden md:flex items-center gap-2" aria-label="Website">
              {publicLinks.map((link) => {
                const active = route === link.id;
                return (
                  <a
                    key={link.id}
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => navigate(link.id, e)}
                    className={`px-3.5 py-1.5 rounded-[2px] border-2 text-[14px] font-bold transition-colors ${
                      active
                        ? 'bg-[#0d0d0d] text-[#f4f1ea] border-[#0d0d0d]'
                        : 'border-transparent text-[#0d0d0d] hover:border-[#0d0d0d] hover:bg-white'
                    }`}
                  >
                    {link.label}
                  </a>
                );
              })}
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              {authReady && user ? (
                <Button variant="primary" size="sm" onClick={() => navigate('app-home')}>
                  Open dashboard
                </Button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('app-home')}
                    className="hidden sm:inline-flex h-9 items-center px-3 text-[14px] font-bold text-[#0d0d0d] hover:underline underline-offset-4 cursor-pointer"
                  >
                    Sign in
                  </button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => navigate('app-home')}
                    className="h-9 px-4 text-[13.5px]"
                  >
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
          <SheetContent title="Vigill" side="right" className="max-w-[300px]">
            <nav className="flex flex-col gap-1" aria-label="Mobile website">
              <a
                href="/"
                onClick={(e) => navigate('landing', e)}
                className="rounded-[2px] px-3 py-2.5 text-[15px] text-ink hover:bg-paper-3"
              >
                Home
              </a>
              {publicLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.href}
                  onClick={(e) => navigate(link.id, e)}
                  className="rounded-[2px] px-3 py-2.5 text-[15px] text-ink-2 hover:bg-paper-3 hover:text-ink"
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
              <div className="flex items-center justify-between gap-3 rounded-[2px] border-2 border-[#0d0d0d] bg-bad-soft px-4 py-3 text-[13px] font-bold text-bad-text shadow-[3px_3px_0_#0d0d0d]" role="alert">
                <span>{errorMsg}</span>
                <button type="button" aria-label="Dismiss error" onClick={() => setErrorMsg(null)} className="cursor-pointer">
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <Suspense fallback={<div className="mx-auto max-w-[1160px] px-5 sm:px-8 py-16 text-[14px] text-muted">Loading page...</div>}>
            {route === 'landing' && (
              <PublicLanding user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} origin={origin} />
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
            {route === 'terms' && <TermsPage onNavigate={navigate} />}
            {route === 'refund' && <RefundPolicyPage onNavigate={navigate} />}
          </Suspense>
        </main>

        {/* Modern 4-Column Neo-Brutalist Footer */}
        <footer className="relative z-10 border-t-2 border-[#0d0d0d] bg-[#0d0d0d] text-[#f4f1ea]">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 py-14">
            <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_1fr_1fr] gap-10 pb-12 border-b-2 border-[#2a2a2a]">
              <div className="space-y-4">
                <a
                  href="/"
                  onClick={(e) => navigate('landing', e)}
                  className="inline-flex items-center gap-2.5 font-display text-[22px] font-extrabold tracking-[-0.03em] text-[#f4f1ea]"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border-2 border-[#f4f1ea] bg-[#f4f1ea]">
                    <VigillLogo size={22} className="text-[#0d0d0d]" />
                  </span>
                  <span>Vigill</span>
                </a>
                <p className="max-w-[34ch] text-[14.5px] leading-relaxed text-[#d4d0c5]">
                  Local-first shared memory for AI coding tools. Zero extra API cost. Encrypted before sync.
                </p>
                <div className="inline-block max-w-full rounded-[2px] border-2 border-[#f4f1ea] bg-[#1c1c1c] px-3 py-2 font-mono text-[12px] text-[#f4f1ea] select-all overflow-x-auto no-scrollbar whitespace-nowrap">
                  <span className="text-[#ff5a1f] mr-2">$</span>
                  curl -fsSL {origin}/install.sh | sh
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#ffd600]">
                  Product
                </h3>
                <ul className="space-y-1 text-[14.5px] font-medium">
                  <li>
                    <a href="/" onClick={(e) => navigate('landing', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Home
                    </a>
                  </li>
                  <li>
                    <a href="/pricing" onClick={(e) => navigate('pricing', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Pricing
                    </a>
                  </li>
                  <li>
                    <a href="/app" onClick={(e) => navigate('app-home', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Workspace
                    </a>
                  </li>
                  <li>
                    <a href="/#vaults" onClick={(e) => { e.preventDefault(); navigate('landing'); }} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Team Vaults
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#ffd600]">
                  Resources
                </h3>
                <ul className="space-y-1 text-[14.5px] font-medium">
                  <li>
                    <a href="/about" onClick={(e) => navigate('about', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      About
                    </a>
                  </li>
                  <li>
                    <a href="/blog" onClick={(e) => navigate('blog', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Blog
                    </a>
                  </li>
                  <li>
                    <a href="/support" onClick={(e) => navigate('support', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Support &amp; FAQ
                    </a>
                  </li>
                  <li>
                    <a href={`mailto:${LEGAL.supportEmail}`} className="inline-flex min-h-[28px] items-center gap-1.5 py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      <Mail size={14} strokeWidth={2} aria-hidden="true" />
                      <span>{LEGAL.supportEmail}</span>
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#ffd600]">
                  Trust &amp; Legal
                </h3>
                <ul className="space-y-1 text-[14.5px] font-medium">
                  <li>
                    <a href="/privacy" onClick={(e) => navigate('privacy', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Privacy Policy
                    </a>
                  </li>
                  <li>
                    <a href="/terms" onClick={(e) => navigate('terms', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Terms of Service
                    </a>
                  </li>
                  <li>
                    <a href="/refund" onClick={(e) => navigate('refund', e)} className="inline-flex min-h-[28px] items-center py-1 text-[#d4d0c5] hover:text-white transition-colors">
                      Refund &amp; Cancellation
                    </a>
                  </li>
                  <li className="pt-1 inline-flex items-center gap-1.5 font-mono text-[12px] text-[#34d399]">
                    <Lock size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>XChaCha20-Poly1305 E2EE</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="pt-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[13px] text-[#a6a298]">
              <div className="font-medium text-[#d4d0c5]">
                &copy; 2026 {LEGAL.operator} &middot; {LEGAL.jurisdiction}
              </div>
              <ToolLogoStrip
                tools={SUPPORTED_TOOL_IDS}
                size={15}
                inverted
                className="gap-1.5"
              />
            </div>
          </div>
        </footer>

        {showConsentBanner && (
          <div
            role="dialog"
            aria-label="Cookie preferences"
            className="fixed bottom-4 left-4 right-4 sm:left-auto sm:max-w-[420px] z-50 rounded-[2px] border-2 border-[#0d0d0d] bg-[#ffd600] p-4 shadow-[5px_5px_0_#0d0d0d] space-y-3"
          >
            <p className="text-[13px] font-semibold text-[#0d0d0d] leading-snug">
              We use optional analytics cookies to understand feature usage and improve Vigill.
              See our{' '}
              <a
                href="/privacy"
                onClick={(e) => navigate('privacy', e)}
                className="underline underline-offset-2 font-bold"
              >
                Privacy Policy
              </a>
              .
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="dark"
                onClick={() => {
                  setStoredConsent('granted');
                  setShowConsentBanner(false);
                }}
              >
                Accept
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setStoredConsent('denied');
                  setShowConsentBanner(false);
                }}
              >
                Essential only
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. STRICT AUTH GATE (Zero leaked sidebar, tabs, or workspace data)
  //    On localhost with an unlocked local bridge, allow offline local mode.
  // =========================================================================
  if (!localOfflineMode && (!authReady || !user)) {
    return (
      <div className="min-h-screen flex flex-col bg-paper text-ink">
        <header className="flex h-[68px] items-center justify-between px-5 sm:px-8 border-b-2 border-[#0d0d0d] bg-[#f4f1ea]">
          <a
            href="/"
            onClick={(e) => navigate('landing', e)}
            className="inline-flex items-center gap-2.5 font-display text-[20px] font-extrabold tracking-[-0.03em] leading-none text-ink"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white shadow-[2px_2px_0_#0d0d0d]">
              <VigillLogo size={22} className="text-ink" />
            </span>
            <span>Vigill</span>
          </a>
          <Button variant="secondary" size="sm" onClick={() => navigate('landing')}>
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to website</span>
          </Button>
        </header>

        <main className="flex flex-1 items-center justify-center px-5 py-12">
          {!authReady ? (
            <div className="text-[14px] text-muted">Checking session...</div>
          ) : (
            <section
              className="w-full max-w-[432px] space-y-6 rounded-[2px] border-2 border-[#0d0d0d] bg-white p-7 sm:p-8 shadow-[6px_6px_0_#0d0d0d] animate-swap-in"
              aria-label="Sign in"
            >
              <div className="space-y-2">
                <h1 className="font-display text-[26px] font-bold leading-tight text-ink">
                  {route === 'app-pair' && pairCode
                    ? 'Approve terminal login'
                    : authMode === 'signup'
                      ? 'Create your account'
                      : 'Sign in to Vigill'}
                </h1>
                <p className="text-[14px] text-muted">
                  {route === 'app-pair' && pairCode ? (
                    <>
                      Sign in to authorize code{' '}
                      <code className="font-mono font-bold text-[#b83708]">{pairCode}</code>.
                    </>
                  ) : (
                    'Encrypted memory ledger across your coding tools and devices.'
                  )}
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-bad-soft px-3.5 py-2.5 text-[13px] font-bold text-bad-text" role="alert">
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
                      placeholder="Your name"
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

                {authMode === 'signup' && (
                  <label className="flex items-start gap-2.5 text-[12.5px] leading-snug text-ink-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      required
                      className="mt-0.5 h-4 w-4 shrink-0 rounded-[2px] border-2 border-[#0d0d0d] accent-[#0d0d0d] cursor-pointer"
                    />
                    <span>
                      I agree to the{' '}
                      <a
                        href="/terms"
                        onClick={(e) => navigate('terms', e)}
                        className="font-bold text-ink underline underline-offset-2 hover:text-[#b83708]"
                      >
                        Terms of Service
                      </a>
                      ,{' '}
                      <a
                        href="/privacy"
                        onClick={(e) => navigate('privacy', e)}
                        className="font-bold text-ink underline underline-offset-2 hover:text-[#b83708]"
                      >
                        Privacy Policy
                      </a>
                      , and{' '}
                      <a
                        href="/refund"
                        onClick={(e) => navigate('refund', e)}
                        className="font-bold text-ink underline underline-offset-2 hover:text-[#b83708]"
                      >
                        Refund Policy
                      </a>
                      .
                    </span>
                  </label>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={authSubmitting || (authMode === 'signup' && !acceptedTerms)}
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
                    const nextMode = authMode === 'signin' ? 'signup' : 'signin';
                    setAuthMode(nextMode);
                    setAcceptedTerms(false);
                    setErrorMsg(null);
                    if (nextMode === 'signup') trackEvent('signup_started');
                  }}
                  className="inline-flex min-h-[28px] items-center py-1 text-ink-2 hover:text-accent transition-colors cursor-pointer"
                >
                  {authMode === 'signin'
                    ? 'Create free account'
                    : 'Already have an account? Sign in'}
                </button>
                <a
                  href="/privacy"
                  onClick={(e) => navigate('privacy', e)}
                  className="inline-flex min-h-[28px] items-center py-1 text-muted hover:text-ink transition-colors"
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
        <header className="flex h-[68px] items-center justify-between px-5 sm:px-8 border-b-2 border-[#0d0d0d] bg-[#f4f1ea]">
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2.5 font-display text-[18px] font-bold text-ink"
          >
            <VigillLogo size={24} className="text-ink" />
            <span>Vigill</span>
          </a>
          <Button variant="secondary" size="sm" onClick={() => navigate('app-devices')}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Go to Devices</span>
          </Button>
        </header>

        <main className="flex flex-1 items-center justify-center px-5 py-12">
          <section className="w-full max-w-[432px] space-y-6 rounded-[2px] border-2 border-[#0d0d0d] bg-white p-7 sm:p-8 shadow-[6px_6px_0_#0d0d0d]">
            <div>
              <h1 className="font-display text-[24px] font-bold text-ink">
                Approve terminal login
              </h1>
              <p className="mt-2 text-[14px] text-muted">
                Confirm the 8-character code shown in your terminal.
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-bad-soft px-3.5 py-2.5 text-[13px] font-bold text-bad-text" role="alert">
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
    { id: 'app-home', label: 'Overview', icon: LayoutGrid },
    { id: 'app-memories', label: 'Memories', icon: Search },
    { id: 'app-workstreams', label: 'Workstreams', icon: GitBranch },
    { id: 'app-dream', label: 'Dream', icon: Moon },
    { id: 'app-devices', label: 'Devices', icon: Laptop, count: activeDeviceCount },
    { id: 'app-teams', label: 'Teams', icon: Users },
    { id: 'app-security', label: 'Security', icon: ShieldCheck },
    { id: 'app-billing', label: 'Billing', icon: CreditCard },
    { id: 'app-settings', label: 'Settings', icon: Settings },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2.5 font-display text-[16px] font-semibold text-ink"
          >
            <VigillLogo size={24} className="text-ink" />
            <span>Vigill</span>
          </a>
          <Badge variant="default" className="capitalize">
            {account?.plan || 'free'}
          </Badge>
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setCommandPaletteOpen(true);
          }}
          className="flex h-8 w-full items-center justify-between gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-white px-2.5 text-[12.5px] font-bold text-[#4f4c45] hover:text-[#0d0d0d] hover:bg-[#ffd600] shadow-[2px_2px_0_#0d0d0d] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Search size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Jump to...</span>
          </span>
          <kbd className="rounded-[2px] border border-[#0d0d0d] bg-[#e8e3d8] px-1 font-mono text-[10px] font-bold text-[#0d0d0d]">
            ⌘K
          </kbd>
        </button>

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
                className={`flex h-9 items-center justify-between rounded-[2px] px-2.5 text-[13.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[#0d0d0d] text-[#f4f1ea] border-2 border-[#0d0d0d] shadow-[2px_2px_0_#ff5a1f]'
                    : 'text-[#0d0d0d] hover:bg-white border-2 border-transparent hover:border-[#0d0d0d]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon
                    size={15}
                    strokeWidth={1.75}
                    className={active ? 'text-[#ff5a1f]' : 'text-[#4f4c45]'}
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
            setBridgeOpen(true);
          }}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-[2px] px-2.5 text-[13px] text-ink-2 hover:bg-white hover:text-ink border-2 border-transparent hover:border-[#0d0d0d] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2.5">
            {bridgeConnected ? (
              <Unlock size={14} strokeWidth={1.75} className="text-ok" aria-hidden="true" />
            ) : (
              <Lock size={14} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
            )}
            <span>{bridgeConnected ? 'Local vault live' : 'Unlock local vault'}</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setCliSetupOpen(true);
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-[2px] px-2.5 text-[13px] text-muted hover:bg-white hover:text-ink border-2 border-transparent hover:border-[#0d0d0d] transition-colors cursor-pointer"
        >
          <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>CLI Setup</span>
        </button>

        <a
          href="/"
          onClick={(e) => navigate('landing', e)}
          className="flex h-9 items-center justify-between rounded-[2px] px-2.5 text-[13px] text-muted hover:bg-white hover:text-ink border-2 border-transparent hover:border-[#0d0d0d] transition-colors"
        >
          <span>Website</span>
          <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
        </a>

        <div className="mt-2 pt-3 border-t border-rule flex items-center justify-between gap-2 px-2">
          {localOfflineMode ? (
            <button
              type="button"
              onClick={() => setForceCloudLogin(true)}
              className="flex w-full items-center justify-between text-[12px] font-medium text-ink-2 hover:text-accent cursor-pointer"
            >
              <span>Local mode · Sign in</span>
              <LogIn size={13} aria-hidden="true" />
            </button>
          ) : (
            <>
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium text-ink-2">{user?.email}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] text-muted hover:bg-white hover:text-ink border-2 border-transparent hover:border-[#0d0d0d] transition-colors cursor-pointer"
              >
                <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-paper text-ink">
      {/* Desktop persistent 240px left sidebar */}
      <aside className="hidden lg:block w-[244px] shrink-0 border-r-2 border-[#0d0d0d] bg-[#e8e3d8] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile top bar */}
      <header className="flex lg:hidden h-14 items-center justify-between border-b-2 border-[#0d0d0d] px-4 bg-[#f4f1ea] sticky top-0 z-30">
        <a
          href="/app"
          onClick={(e) => navigate('app-home', e)}
          className="inline-flex items-center gap-2 font-display text-[15px] font-semibold text-ink"
        >
          <VigillLogo size={22} className="text-ink" />
          <span>Vigill</span>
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
          <div className="flex items-center gap-2 border-b-2 border-[#0d0d0d] bg-[#ffd600] px-6 py-2.5 text-[13px] font-bold text-[#0d0d0d]" role="status">
            <WifiOff size={14} strokeWidth={2.3} aria-hidden="true" />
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
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-[2px] border-2 border-[#0d0d0d] bg-[#fee2e2] px-4 py-3 text-[13px] font-bold text-[#0d0d0d] shadow-[4px_4px_0_#0d0d0d] animate-swap-in"
            >
              <span className="inline-flex items-start gap-2.5">
                <AlertTriangle size={15} strokeWidth={2.3} className="mt-0.5 shrink-0 text-[#c81e1e]" aria-hidden="true" />
                <span>{errorMsg}</span>
              </span>
              <button type="button" aria-label="Dismiss" onClick={() => setErrorMsg(null)} className="shrink-0 text-[#0d0d0d] hover:text-[#c81e1e] cursor-pointer">
                <X size={14} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
          )}
          {banner && (
            <div
              role="status"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-[2px] border-2 border-[#0d0d0d] bg-white px-4 py-3 text-[13px] font-bold text-[#0d0d0d] shadow-[4px_4px_0_#0d0d0d] animate-swap-in"
            >
              <span className="inline-flex items-start gap-2.5">
                <CheckCircle2
                  size={15}
                  strokeWidth={2.3}
                  className={`mt-0.5 shrink-0 ${banner.tone === 'warn' ? 'text-[#b83708]' : 'text-[#12804a]'}`}
                  aria-hidden="true"
                />
                <span>{banner.text}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {banner.undoAction && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[#b83708]"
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
                <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)} className="text-[#0d0d0d] hover:text-[#b83708] cursor-pointer">
                  <X size={14} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </span>
            </div>
          )}
        </div>

        <Suspense fallback={<div className="p-8 text-[14px] text-muted">Loading view...</div>}>
          {/* OVERVIEW: Command Center default + 3D Memory Map + Sync Log */}
          {route === 'app-home' && overviewMode === 'command' && (
            <OverviewView
              account={account}
              devices={devices}
              deltas={deltas}
              telemetrySummary={telemetrySummary || (bridgeOverview?.telemetry ? { hasTelemetry: true, ...bridgeOverview.telemetry } : null)}
              recentDreamRuns={recentDreamRuns}
              activeDeviceCount={activeDeviceCount}
              totalEvents={totalEvents}
              fingerprintToName={fingerprintToName}
              onSwitchMode={setOverviewModeAndUrl}
              onNavigate={navigate}
              onConnectDevice={() => setConnectOpen(true)}
              onOpenCliSetup={() => setCliSetupOpen(true)}
              onRefresh={() => {
                if (user) refreshWorkspace(user);
                if (bridgeConnected) loadBridgeData();
              }}
              copiedId={copiedId}
              onCopy={copyText}
              bridgeConnected={bridgeConnected}
              bridgeOverview={bridgeOverview}
              onOpenBridge={() => setBridgeOpen(true)}
              onTriggerLocalSync={handleTriggerLocalSync}
              syncingLocal={syncingLocal}
            />
          )}

          {route === 'app-home' && overviewMode === 'graph' && (
            <SpatialMemoryGraph
              devices={devices}
              deltas={deltas}
              localMemories={bridgeConnected ? bridgeLocalMemories : null}
              activeDeviceCount={activeDeviceCount}
              totalEvents={totalEvents}
              onConnectDevice={() => setConnectOpen(true)}
              onOpenCliSetup={() => setCliSetupOpen(true)}
              onSwitchToOverview={() => setOverviewModeAndUrl('command')}
              onSwitchToLog={() => setOverviewModeAndUrl('log')}
              onRefresh={() => {
                if (user) refreshWorkspace(user);
                if (bridgeConnected) loadBridgeData();
              }}
            />
          )}

          {route === 'app-memories' && (
            <MemoriesView
              bridgeConnected={bridgeConnected}
              onOpenBridge={() => setBridgeOpen(true)}
              onTriggerLocalSync={handleTriggerLocalSync}
              syncing={syncingLocal}
              onNotice={showNotice}
              onError={setErrorMsg}
              copiedId={copiedId}
              onCopy={copyText}
            />
          )}

          {route === 'app-workstreams' && (
            <WorkstreamsView
              bridgeConnected={bridgeConnected}
              onOpenBridge={() => setBridgeOpen(true)}
              onError={setErrorMsg}
              copiedId={copiedId}
              onCopy={copyText}
            />
          )}

          {route === 'app-home' && overviewMode === 'log' && (
            <div className="flex-1 flex flex-col bg-paper">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0d0d0d] px-6 py-3.5 bg-[#f4f1ea]">
                <div className="flex items-center gap-3">
                  <h1 className="font-display text-[20px] font-bold text-[#0d0d0d]">Sync activity</h1>
                </div>

                <div className="flex items-center gap-2">
                  <div
                    className="inline-flex items-center rounded-[2px] border-2 border-[#0d0d0d] bg-[#e8e3d8] p-0.5"
                    role="group"
                    aria-label="Switch overview mode"
                  >
                    <button
                      type="button"
                      aria-pressed="false"
                      onClick={() => setOverviewModeAndUrl('command')}
                      className="inline-flex h-7 items-center gap-1.5 rounded-[2px] px-2.5 text-[12px] font-bold text-[#242424] hover:text-[#0d0d0d] transition-colors cursor-pointer"
                    >
                      <LayoutGrid size={13} strokeWidth={2.2} aria-hidden="true" />
                      <span>Overview</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed="false"
                      onClick={() => setOverviewModeAndUrl('graph')}
                      className="inline-flex h-7 items-center gap-1.5 rounded-[2px] px-2.5 text-[12px] font-bold text-[#242424] hover:text-[#0d0d0d] transition-colors cursor-pointer"
                    >
                    <Network size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>Map</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed="true"
                    className="inline-flex h-7 items-center gap-1.5 rounded-[2px] bg-[#0d0d0d] px-2.5 text-[12px] font-bold text-[#f4f1ea] cursor-pointer"
                  >
                    <List size={13} strokeWidth={2.2} aria-hidden="true" />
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
                                {formatBytes(delta)}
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
                                <td colSpan={6} className="p-2">
                                  <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] text-[#f4f1ea] px-5 py-4 space-y-3 shadow-[4px_4px_0_#0d0d0d]">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                      <span className="font-mono text-[12px] text-cool-bay break-all">
                                        {delta.bundleDigest}
                                      </span>
                                      <Button
                                        variant="bay"
                                        size="sm"
                                        onClick={() => copyText(`dig-${delta.id}`, delta.bundleDigest || '')}
                                      >
                                        {copiedId === `dig-${delta.id}` ? (
                                          <>
                                            <Check size={13} className="text-ok-bay" />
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
                                        <span className="text-bay-muted block">Key fingerprint</span>
                                        <span className="font-mono text-bay-ink">{delta.keyFingerprint}</span>
                                      </div>
                                      <div>
                                        <span className="text-bay-muted block">Nonce</span>
                                        <span className="font-mono text-bay-ink-2 break-all">{delta.nonceHex}</span>
                                      </div>
                                    </div>
                                    <div className="font-mono text-[11px] text-bay-muted break-all leading-relaxed pt-2 border-t border-bay-rule">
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
          <DevicesView
            devices={devices}
            isLoading={isLoading}
            deviceLastSync={deviceLastSync}
            confirmDeleteId={confirmDeleteId}
            setConfirmDeleteId={setConfirmDeleteId}
            onConnectDevice={() => setConnectOpen(true)}
            onSetDeviceStatus={setDeviceStatus}
            onRenameDevice={handleRenameDevice}
            onDeleteDevice={handleDeleteDevice}
            copiedId={copiedId}
            onCopy={copyText}
          />
        )}

        {route === 'app-security' && (
          <SecurityView copiedId={copiedId} onCopy={copyText} />
        )}

        {route === 'app-settings' && (
          <SettingsView
            user={user}
            account={account}
            deltas={deltas}
            onRefreshWorkspace={() => refreshWorkspace(user)}
            onAccountDeleted={handleSignOut}
            onNotice={showNotice}
            onError={setErrorMsg}
          />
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
              onNavigate={navigate}
              onNotice={showNotice}
              onError={setErrorMsg}
            />
          )}
        </Suspense>
      </main>

      <Suspense fallback={null}>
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

        <CommandPalette
          open={commandPaletteOpen}
          onOpenChange={setCommandPaletteOpen}
          origin={origin}
          devices={devices}
          onNavigate={navigate}
          onSwitchOverviewMode={setOverviewModeAndUrl}
          onConnectDevice={() => setConnectOpen(true)}
          onOpenCliSetup={() => setCliSetupOpen(true)}
          onOpenBridge={() => setBridgeOpen(true)}
          onRefresh={() => {
            if (user) refreshWorkspace(user);
            if (bridgeConnected) loadBridgeData();
          }}
          onCopy={copyText}
        />

        <LocalBridgeDrawer
          open={bridgeOpen}
          onOpenChange={setBridgeOpen}
          connected={bridgeConnected}
          bridgeInfo={bridgeInfo}
          bridgeOverview={bridgeOverview}
          onConnect={handleConnectBridge}
          onDisconnect={handleDisconnectBridge}
          onTriggerSync={handleTriggerLocalSync}
          syncing={syncingLocal}
          copiedId={copiedId}
          onCopy={copyText}
        />
      </Suspense>
    </div>
  );
}
