import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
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
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import {
  checkEmailAccount,
  exchangeOAuthCode,
  getCurrentUser,
  onAuthStateChanged,
  registerWithEmailPassword,
  resetPasswordWithOtp,
  sendEmailOtp,
  signInWithEmailPassword,
  signOutUser,
  verifyEmailOtp,
} from './auth.js';
import { VigillLogo } from './components/VigillLogo.jsx';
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
import { DropdownSelect } from './components/ui/DropdownSelect.jsx';
import { Field, Input, PasswordInput, Select } from './components/ui/Input.jsx';
import { Sheet, SheetContent } from './components/ui/Sheet.jsx';
import { ThemeToggle } from './components/gemini/ThemeToggle.jsx';
import { PublicNavbar } from './components/gemini/PublicNavbar.jsx';
import { ShaderCanvas } from './components/shaders/ShaderCanvas.jsx';
import { friendlyError } from './lib/errors.js';
import { getEntitlements } from './lib/entitlements.js';
import { fullTimestamp, timeAgo } from './lib/time.js';
import {
  flushPageEngagement,
  getStoredConsent,
  initOptionalThirdPartyAnalytics,
  initUxMonitoring,
  needsCookieBanner,
  setStoredConsent,
  trackEvent,
} from './lib/analytics.js';
import { LEGAL } from './lib/legal.js';
import { findBlogPost } from './lib/blogPosts.js';

const PublicLanding = lazy(() => import('./components/PublicLanding.jsx'));
const FeaturesPage = lazy(() => import('./components/FeaturesPage.jsx'));
const BenchmarksPage = lazy(() => import('./components/BenchmarksPage.jsx'));
const DocsApp = lazy(() => import('./components/docs/DocsApp.jsx'));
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
const AnalyticsView = lazy(() => import('./components/AnalyticsView.jsx'));
const AdminView = lazy(() => import('./components/AdminView.jsx'));

const HEX_16_RE = /^[a-f0-9]{16}$/;

const APP_ROUTES = new Set([
  'app-home',
  'app-memories',
  'app-workstreams',
  'app-dream',
  'app-devices',
  'app-teams',
  'app-security',
  'app-billing',
  'app-admin',
  'app-analytics',
  'app-settings',
  'app-pair',
]);

const ROUTE_TITLES = {
  landing: 'Vigill: One memory for every AI coding tool',
  features: 'Features | Vigill',
  benchmarks: 'Benchmarks | Vigill',
  docs: 'Docs | Vigill',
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
  'app-admin': 'Admin Portal | Vigill',
  'app-analytics': 'Analytics | Vigill',
  'app-settings': 'Settings | Vigill',
  'app-pair': 'Connect Terminal | Vigill',
};

function parseInitialRoute() {
  const path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);

  const viewParam = (params.get('view') || '').toLowerCase();
  const overviewMode = viewParam === 'map' ? 'graph' : viewParam === 'log' ? 'log' : 'command';

  if (path === '/app/daemon' || path.startsWith('/daemon')) {
    return { route: 'app-home', openCliSetup: true, openConnect: false, overviewMode };
  }
  if (path === '/app/pair' || path.startsWith('/cli-auth') || path.startsWith('/cli-connect')) {
    return { route: 'app-pair', openCliSetup: false, openConnect: false, overviewMode };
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
    return { route: 'app-home', openCliSetup: false, openConnect: false, overviewMode };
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
  if (path === '/app/admin' || path === '/admin' || path.startsWith('/app/admin/')) {
    return { route: 'app-admin', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/app/analytics' || path.startsWith('/analytics')) {
    return { route: 'app-analytics', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/features') return { route: 'features', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/benchmarks') return { route: 'benchmarks', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/docs' || path.startsWith('/docs/')) {
    const slug = path.startsWith('/docs/') ? path.slice('/docs/'.length).replace(/\/.*$/, '') : 'quickstart';
    return { route: 'docs', docSlug: slug || 'quickstart', openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/pricing') return { route: 'pricing', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/about') return { route: 'about', openCliSetup: false, openConnect: false, overviewMode };
  if (path === '/blog' || path.startsWith('/blog/')) {
    const slug = path.startsWith('/blog/') ? decodeURIComponent(path.slice('/blog/'.length).replace(/\/.*$/, '')) : '';
    return { route: 'blog', blogSlug: slug || null, openCliSetup: false, openConnect: false, overviewMode };
  }
  if (path === '/support') {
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

function pathnameFromRoute(route, slug = null) {
  switch (route) {
    case 'features': return '/features';
    case 'benchmarks': return '/benchmarks';
    case 'docs': return slug && slug !== 'quickstart' ? `/docs/${slug}` : '/docs';
    case 'pricing': return '/pricing';
    case 'about': return '/about';
    case 'blog': return slug ? `/blog/${slug}` : '/blog';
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
    case 'app-admin': return '/app/admin';
    case 'app-analytics': return '/app/analytics';
    case 'app-settings': return '/app/settings';
    case 'app-pair': return '/cli-connect';
    default: return '/';
  }
}

function getSafeLoopbackCallback(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (
      u.protocol === 'http:' &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost') &&
      u.port
    ) {
      return `${u.origin}${u.pathname}`;
    }
  } catch {
    return '';
  }
  return '';
}

const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;

function getInitialCliAuthParams() {
  const params = new URLSearchParams(window.location.search);
  const rawChallenge = String(params.get('code_challenge') || '').trim();
  return {
    callback: getSafeLoopbackCallback(params.get('callback')),
    state: String(params.get('state') || '').trim().slice(0, 128),
    codeChallenge: PKCE_CHALLENGE_RE.test(rawChallenge) ? rawChallenge : '',
    device: String(params.get('device') || '').trim().slice(0, 80),
    platform: String(params.get('platform') || '').trim().slice(0, 40),
    switchAccount: params.get('switch') === '1',
  };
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
  const [docSlug, setDocSlug] = useState(initial.docSlug || 'quickstart');
  const [blogSlug, setBlogSlug] = useState(initial.blogSlug || null);

  const [account, setAccount] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deltas, setDeltas] = useState([]);
  const [telemetrySummary, setTelemetrySummary] = useState(null);
  const [recentDreamRuns, setRecentDreamRuns] = useState([]);
  const [dreamSummary, setDreamSummary] = useState(null);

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [cliAuthMeta] = useState(getInitialCliAuthParams);
  const [cliHandoffState, setCliHandoffState] = useState('idle'); // idle | sending | done | error
  const [cliHandoffError, setCliHandoffError] = useState(null);
  const cliHandoffSentRef = useRef(false);
  const [cliAutoHandoffPending, setCliAutoHandoffPending] = useState(false);
  const [banner, setBanner] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [authStep, setAuthStep] = useState('options'); // options | email | password | oauth-only | signup | forgot
  const [authConfigLoaded, setAuthConfigLoaded] = useState(false);
  const [emailCheckedPassword, setEmailCheckedPassword] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [resetSent, setResetSent] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [oauthConfig, setOauthConfig] = useState({ github: false, google: false });
  const [authSecurity, setAuthSecurity] = useState({ hasPassword: true, oauthProviders: [] });
  const [oauthExchanging, setOauthExchanging] = useState(false);
  const oauthHandledRef = useRef(false);
  const turnstileRef = useRef(null);
  const [showConsentBanner, setShowConsentBanner] = useState(() => needsCookieBanner());

  useEffect(() => {
    const stored = getStoredConsent();
    initOptionalThirdPartyAnalytics(stored === 'granted');
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/auth/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (!active) return;
        if (cfg?.turnstileSiteKey) {
          setTurnstileSiteKey(String(cfg.turnstileSiteKey));
        }
        const hasGh = Boolean(cfg?.oauthProviders?.github);
        const hasGoogle = Boolean(cfg?.oauthProviders?.google);
        if (cfg?.oauthProviders && typeof cfg.oauthProviders === 'object') {
          setOauthConfig({ github: hasGh, google: hasGoogle });
        }
        if (!hasGh && !hasGoogle) {
          setAuthStep((curr) => (curr === 'options' ? 'email' : curr));
        }
      })
      .catch(() => {
        if (active) setAuthStep((curr) => (curr === 'options' ? 'email' : curr));
      })
      .finally(() => {
        if (active) setAuthConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (oauthHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const oauthCode = params.get('oauth_code');
    const oauthError = params.get('oauth_error');
    const oauthLinked = params.get('oauth_linked');
    if (!oauthCode && !oauthError && !oauthLinked) return;
    oauthHandledRef.current = true;
    params.delete('oauth_code');
    params.delete('oauth_error');
    params.delete('oauth_linked');
    const cleanQs = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    if (oauthError) {
      setErrorMsg(friendlyError({ error: oauthError }, 'Could not complete sign-in.'));
      return;
    }
    if (oauthLinked) {
      const label = oauthLinked === 'github' ? 'GitHub' : oauthLinked === 'google' ? 'Google' : oauthLinked;
      showNotice(`Connected ${label} sign-in.`, 'ok');
      const activeUser = getCurrentUser();
      if (activeUser) refreshWorkspace(activeUser);
      return;
    }
    if (oauthCode) {
      setOauthExchanging(true);
      exchangeOAuthCode(oauthCode)
        .then((signedInUser) => {
          setErrorMsg(null);
          if (
            route === 'app-pair' &&
            cliAuthMeta.callback &&
            cliAuthMeta.codeChallenge &&
            signedInUser?.emailVerified
          ) {
            setCliAutoHandoffPending(true);
          }
        })
        .catch((err) => {
          setErrorMsg(err instanceof Error ? err.message : 'Sign-in session expired. Please try again.');
        })
        .finally(() => {
          setOauthExchanging(false);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const needsCaptcha = authStep === 'password' || authStep === 'signup' || authStep === 'forgot';
    if (!turnstileSiteKey || user || !needsCaptcha || !turnstileRef.current) return undefined;
    let widgetId = null;
    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !turnstileRef.current || !window.turnstile?.render) return;
      try {
        widgetId = window.turnstile.render(turnstileRef.current, {
          sitekey: turnstileSiteKey,
          callback: (tok) => setTurnstileToken(tok || ''),
          'expired-callback': () => setTurnstileToken(''),
          'error-callback': () => setTurnstileToken(''),
        });
      } catch {
        // Ignore widget errors in restricted contexts
      }
    };
    if (window.turnstile?.render) {
      renderWidget();
    } else if (!document.querySelector('script[data-vigill-turnstile="1"]')) {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.defer = true;
      s.dataset.vigillTurnstile = '1';
      s.onload = renderWidget;
      document.head.appendChild(s);
    }
    return () => {
      cancelled = true;
      if (widgetId !== null && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, [turnstileSiteKey, user, authStep]);

  useEffect(() => {
    const activeSlug = route === 'blog' ? blogSlug : route === 'docs' ? docSlug : null;
    const currentPath = pathnameFromRoute(route, activeSlug);
    flushPageEngagement(currentPath);
    trackEvent('page_view', { route }, currentPath);
    if (route === 'benchmarks') trackEvent('benchmarks_viewed', {}, currentPath);
    if (route === 'docs') trackEvent('docs_viewed', { docSlug: docSlug || 'quickstart' }, currentPath);
  }, [route, blogSlug, docSlug]);

  useEffect(() => {
    return initUxMonitoring(() => window.location.pathname || '/');
  }, []);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(null);

  const undoTimerRef = useRef(null);
  const copyTimerRef = useRef(null);

  const isAppRoute = APP_ROUTES.has(route);
  const origin = useMemo(() => window.location.origin, []);

  useEffect(() => {
    const activePost = route === 'blog' && blogSlug ? findBlogPost(blogSlug) : null;
    const title = activePost
      ? `${activePost.title} | Vigill Blog`
      : ROUTE_TITLES[route] || ROUTE_TITLES.landing;
    document.title = title;

    const targetPath = pathnameFromRoute(route, route === 'blog' ? blogSlug : route === 'docs' ? docSlug : null);
    const canonicalUrl = targetPath === '/' ? 'https://vigill.dev' : `https://vigill.dev${targetPath}`;
    const canonEl = document.querySelector('link[rel="canonical"]');
    if (canonEl) canonEl.setAttribute('href', canonicalUrl);

    if (activePost) {
      const descEl = document.querySelector('meta[name="description"]');
      if (descEl) descEl.setAttribute('content', activePost.description);
    }
  }, [route, blogSlug, docSlug]);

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
      if (parsed.docSlug) setDocSlug(parsed.docSlug);
      if (parsed.route === 'blog') setBlogSlug(parsed.blogSlug || null);
      else setBlogSlug(null);
      setOverviewMode(parsed.overviewMode || 'command');
      if (parsed.openCliSetup) setCliSetupOpen(true);
      if (parsed.openConnect) setConnectOpen(true);
      setConfirmDeleteId(null);
      setMobileMenuOpen(false);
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
    showNotice(`Local brain unlocked (${ov.branch || 'brain'}).`, 'ok');
  }

  function handleDisconnectBridge() {
    clearStoredBridge();
    setBridgeInfo(null);
    setBridgeConnected(false);
    setBridgeOverview(null);
    setBridgeLocalMemories([]);
    setBridgeOpen(false);
    showNotice('Local brain locked.', 'ok');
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

  function navigate(nextRoute, event, slug = null) {
    if (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
    }
    const nextSlug =
      nextRoute === 'docs'
        ? slug || 'quickstart'
        : nextRoute === 'blog'
          ? slug || null
          : null;
    const targetPath = pathnameFromRoute(nextRoute, nextSlug);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    if (nextRoute === 'blog') {
      setBlogSlug(nextSlug || null);
    } else {
      setBlogSlug(null);
      if (nextSlug) setDocSlug(nextSlug);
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
      setDreamSummary(null);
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
      setDreamSummary(data.dreamSummary || null);
      if (data.authSecurity) {
        setAuthSecurity({
          hasPassword: Boolean(data.authSecurity.hasPassword),
          oauthProviders: Array.isArray(data.authSecurity.oauthProviders) ? data.authSecurity.oauthProviders : [],
        });
      }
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
    if (authStep === 'email') {
      setAuthSubmitting(true);
      try {
        const check = await checkEmailAccount(trimmedEmail);
        setAuthEmail(trimmedEmail);
        setAuthPassword('');
        setResetSent(false);
        setOtpCode('');
        setAcceptedTerms(false);
        setBanner(null);
        if (check.exists && check.hasPassword) {
          setEmailCheckedPassword(true);
          setAuthStep('password');
        } else if (check.exists && !check.hasPassword) {
          setEmailCheckedPassword(false);
          setAuthStep('oauth-only');
        } else {
          setEmailCheckedPassword(false);
          setAuthStep('signup');
          trackEvent('signup_started');
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not check email address.');
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }
    if (authStep === 'forgot') {
      setAuthSubmitting(true);
      try {
        if (!resetSent) {
          await sendEmailOtp('reset_password', trimmedEmail, turnstileToken);
          setResetSent(true);
          setOtpCooldown(60);
          setErrorMsg(null);
        } else {
          if (!/^\d{6}$/.test(otpCode.trim())) {
            setErrorMsg('Enter the 6-digit code sent to your email.');
            return;
          }
          if (authPassword.length < 8) {
            setErrorMsg('New password must be at least 8 characters.');
            return;
          }
          await resetPasswordWithOtp(trimmedEmail, otpCode.trim(), authPassword, turnstileToken);
          setEmailCheckedPassword(true);
          setAuthStep('password');
          setResetSent(false);
          setOtpCode('');
          setAuthPassword('');
          setBanner({ text: 'Password updated. Sign in with your new password.', tone: 'ok' });
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not complete password reset.');
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }
    if (authPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (authStep === 'signup' && !acceptedTerms) {
      setErrorMsg('Please agree to the Terms of Service and Privacy Policy to create an account.');
      return;
    }
    setAuthSubmitting(true);
    try {
      let signedInUser = null;
      if (authStep === 'signup') {
        signedInUser = await registerWithEmailPassword(trimmedEmail, authPassword, authName.trim(), {
          acceptedTerms: true,
          consentVersion: LEGAL.policyVersion,
          turnstileToken,
        });
        trackEvent('signup_completed', { consentVersion: LEGAL.policyVersion });
      } else {
        signedInUser = await signInWithEmailPassword(trimmedEmail, authPassword, turnstileToken);
      }
      setAuthPassword('');
      setAcceptedTerms(false);
      setTurnstileToken('');
      if (route === 'app-pair' && signedInUser?.emailVerified) {
        await performCliHandoff(signedInUser || getCurrentUser());
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleVerifyEmailCode(e) {
    e?.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setErrorMsg('Enter the 6-digit verification code.');
      return;
    }
    setOtpSubmitting(true);
    try {
      await verifyEmailOtp(otpCode.trim(), 'verify_email');
      setOtpCode('');
      showNotice('Email verified. Device sync and billing are unlocked.', 'ok');
      const verifiedUser = getCurrentUser();
      if (route === 'app-pair' && verifiedUser && cliAuthMeta.callback && cliAuthMeta.codeChallenge) {
        await performCliHandoff(verifiedUser);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setOtpSubmitting(false);
    }
  }

  async function handleResendVerifyOtp() {
    if (otpCooldown > 0) return;
    setErrorMsg(null);
    setOtpSubmitting(true);
    try {
      await sendEmailOtp('verify_email');
      setOtpCooldown(60);
      showNotice('A fresh 6-digit code was sent to your inbox.', 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend verification code.');
    } finally {
      setOtpSubmitting(false);
    }
  }

  async function handleSignOut() {
    await signOutUser();
    setBanner(null);
    setErrorMsg(null);
    setMobileMenuOpen(false);
    if (isAppRoute) navigate('landing');
  }

  const performCliHandoff = useCallback(async (activeUser) => {
    if (!activeUser || cliHandoffSentRef.current) return;
    if (!cliAuthMeta.codeChallenge) {
      setCliHandoffState('error');
      setCliHandoffError('Missing security challenge. Update Vigill CLI and run `vigill login` again.');
      return;
    }
    cliHandoffSentRef.current = true;
    setCliHandoffState('sending');
    setCliHandoffError(null);
    try {
      const requestHandoff = async (force = false) => {
        const idToken = await activeUser.getIdToken(force);
        return fetch('/api/v1/auth/cli-handoff', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ codeChallenge: cliAuthMeta.codeChallenge }),
        });
      };
      let res = await requestHandoff(false);
      if (res.status === 401) res = await requestHandoff(true);
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(friendlyError(payload, 'Could not complete CLI sign-in.'));
      }
      if (cliAuthMeta.callback) {
        let cbRes;
        try {
          cbRes = await fetch(cliAuthMeta.callback, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              state: cliAuthMeta.state,
              code: payload.code,
            }),
          });
        } catch {
          throw new Error(
            'Could not reach your local Vigill terminal (it may have timed out, closed, or been started on another machine). Run `vigill login` again in your terminal.'
          );
        }
        if (!cbRes.ok) {
          throw new Error('Could not reach your local Vigill terminal.');
        }
      }
      setCliHandoffState('done');
      showNotice('Signed in. Your terminal is registering this device and syncing.', 'ok');
    } catch (err) {
      cliHandoffSentRef.current = false;
      setCliHandoffState('error');
      setCliHandoffError(err instanceof Error ? err.message : 'CLI handoff failed.');
    }
  }, [cliAuthMeta.callback, cliAuthMeta.codeChallenge, cliAuthMeta.state]);

  useEffect(() => {
    if (
      cliAutoHandoffPending &&
      route === 'app-pair' &&
      user?.emailVerified &&
      cliAuthMeta.callback &&
      cliHandoffState === 'idle'
    ) {
      setCliAutoHandoffPending(false);
      performCliHandoff(user);
    }
  }, [cliAutoHandoffPending, route, user, cliAuthMeta.callback, cliHandoffState, performCliHandoff]);

  async function handleSwitchCliAccount() {
    cliHandoffSentRef.current = false;
    setCliAutoHandoffPending(false);
    setCliHandoffState('idle');
    setCliHandoffError(null);
    await signOutUser();
    setErrorMsg(null);
    setAuthPassword('');
    setAcceptedTerms(false);
    setAuthStep(oauthConfig.google || oauthConfig.github ? 'options' : 'email');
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
  // 0. STANDALONE CUSTOMER DOCS APP (/docs, /docs/:slug)
  //    Separate shell from both marketing site and user dashboard workspace.
  // =========================================================================
  if (route === 'docs') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-background flex items-center justify-center text-[0.875rem] text-muted-foreground">
            Loading documentation...
          </div>
        }
      >
        <DocsApp
          slug={docSlug}
          origin={origin}
          user={authReady ? user : null}
          onNavigate={navigate}
          copiedId={copiedId}
          onCopy={copyText}
        />
      </Suspense>
    );
  }

  const consentBannerEl = showConsentBanner ? (
    <div
      role="dialog"
      aria-label="Cookie preferences"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:max-w-[26.25rem] z-50 rounded-card border border-border/70 bg-surface-low/95 backdrop-blur-xl shadow-modal p-5 space-y-3"
    >
      <p className="text-[0.8125rem] text-foreground leading-relaxed">
        We use essential cookies to keep your session secure and optional analytics to improve
        Vigill. See our{' '}
        <a
          href="/privacy"
          onClick={(e) => navigate('privacy', e)}
          className="text-primary underline underline-offset-2 font-medium"
        >
          Privacy Policy
        </a>
        .
      </p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setStoredConsent('granted');
            setShowConsentBanner(false);
          }}
        >
          Accept all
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
  ) : null;

  const emailVerifyBarEl =
    user && !user.emailVerified ? (
      <form
        onSubmit={handleVerifyEmailCode}
        className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-border/70 bg-surface-low px-4 py-3 text-[0.8125rem]"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Mail size={15} strokeWidth={1.9} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <span className="font-medium text-foreground">Verify {user.email}</span>
            <span className="text-muted-foreground"> — enter the 6-digit code we emailed to unlock terminal sign-in, billing, and key changes.</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="text"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            placeholder="000000"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="h-8 w-[108px] font-mono text-center tracking-[0.2em]"
            aria-label="6-digit verification code"
          />
          <Button type="submit" size="sm" variant="primary" disabled={otpSubmitting || otpCode.length !== 6}>
            {otpSubmitting ? 'Checking...' : 'Verify'}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={otpSubmitting || otpCooldown > 0} onClick={handleResendVerifyOtp} className="tabular-nums">
            {otpCooldown > 0 ? `Resend (${otpCooldown}s)` : 'Resend'}
          </Button>
        </div>
      </form>
    ) : null;

  // =========================================================================
  // 1. PUBLIC MARKETING WEBSITE SHELL
  // =========================================================================
  if (!isAppRoute) {
    const isLanding = route === 'landing';
    if (isLanding) {
      return (
        <>
          <Suspense
            fallback={
              <div className="min-h-screen bg-background flex items-center justify-center text-[0.875rem] text-muted-foreground">
                Loading Vigill...
              </div>
            }
          >
            <PublicLanding
              user={user}
              origin={origin}
              onOpenConsole={() => navigate('app-home')}
              onNavigate={navigate}
              onOpenCookiePreferences={() => setShowConsentBanner(true)}
              copiedId={copiedId}
              onCopy={copyText}
            />
          </Suspense>
          {consentBannerEl}
        </>
      );
    }
    return (
      <div className="min-h-screen flex flex-col text-foreground bg-background">
        <a className="skip-link" href="#main">
          Skip to content
        </a>

        <PublicNavbar
          route={route}
          user={authReady ? user : null}
          onNavigate={navigate}
          onOpenConsole={() => navigate('app-home')}
        />

        <main id="main" className="flex-1">
          {errorMsg && (
            <div className="mx-auto max-w-[67.5rem] px-5 sm:px-8 pt-6">
              <div className="flex items-center justify-between gap-3 rounded-inner border border-destructive/25 bg-destructive-soft px-4 py-3 text-[0.8125rem] font-medium text-destructive" role="alert">
                <span>{errorMsg}</span>
                <button type="button" aria-label="Dismiss error" onClick={() => setErrorMsg(null)} className="cursor-pointer">
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <Suspense fallback={<div className="mx-auto max-w-[72.5rem] px-5 sm:px-8 py-16 text-[0.875rem] text-muted-foreground">Loading page...</div>}>
            <div key={route} className="animate-route-in motion-reduce:animate-none">
            {route === 'landing' && (
              <PublicLanding user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} origin={origin} />
            )}
            {route === 'features' && (
              <FeaturesPage user={user} onNavigate={navigate} />
            )}
            {route === 'benchmarks' && (
              <BenchmarksPage onNavigate={navigate} copiedId={copiedId} onCopy={copyText} />
            )}
            {route === 'pricing' && (
              <PricingPage user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} />
            )}
            {route === 'about' && (
              <AboutPage user={user} onNavigate={navigate} ensureSignedIn={ensureSignedIn} />
            )}
            {route === 'blog' && <BlogPage slug={blogSlug} onNavigate={navigate} />}
            {route === 'support' && <SupportPage onNavigate={navigate} />}
            {route === 'privacy' && <PrivacyPolicyPage />}
            {route === 'terms' && <TermsPage onNavigate={navigate} />}
            {route === 'refund' && <RefundPolicyPage onNavigate={navigate} />}
            </div>
          </Suspense>
        </main>

        {/* Clean Gemini Tonal Footer */}
        <footer className="relative z-10 border-t border-border/60 bg-surface-low text-foreground">
          <div className="mx-auto max-w-[80rem] px-5 sm:px-8 py-14">
            <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_1fr_1fr] gap-10 pb-12 border-b border-border/60">
              <div className="space-y-4">
                <a
                  href="/"
                  onClick={(e) => navigate('landing', e)}
                  className="inline-flex items-center gap-2.5 text-[1.25rem] font-medium tracking-[-0.025em] text-foreground"
                >
                  <VigillLogo size={24} className="text-foreground" />
                  <span>Vigill</span>
                </a>
                <p className="max-w-[34ch] text-[0.9062rem] leading-relaxed text-muted-foreground">
                  Local-first shared memory for AI coding tools. Zero extra API cost. Encrypted before sync.
                </p>
                <div className="inline-block max-w-full rounded-full bg-surface px-4 py-2 font-mono text-[0.75rem] text-foreground select-all overflow-x-auto no-scrollbar whitespace-nowrap">
                  <span className="text-primary mr-2">$</span>
                  curl -fsSL {origin}/install.sh | sh
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-[0.7812rem] font-medium uppercase tracking-[0.06em] text-primary">
                  Product
                </h3>
                <ul className="space-y-1 text-[0.875rem]">
                  <li>
                    <a href="/" onClick={(e) => navigate('landing', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Home
                    </a>
                  </li>
                  <li>
                    <a href="/features" onClick={(e) => navigate('features', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Features
                    </a>
                  </li>
                  <li>
                    <a href="/benchmarks" onClick={(e) => navigate('benchmarks', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Benchmarks
                    </a>
                  </li>
                  <li>
                    <a href="/pricing" onClick={(e) => navigate('pricing', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Pricing
                    </a>
                  </li>
                  <li>
                    <a href="/app" onClick={(e) => navigate('app-home', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Workspace
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-[0.7812rem] font-medium uppercase tracking-[0.06em] text-primary">
                  Resources
                </h3>
                <ul className="space-y-1 text-[0.875rem]">
                  <li>
                    <a href="/docs" onClick={(e) => navigate('docs', e, 'quickstart')} className="inline-flex min-h-[28px] items-center gap-1.5 py-1 text-muted-foreground hover:text-foreground transition-colors">
                      <span>Docs</span>
                      <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                    </a>
                  </li>
                  <li>
                    <a href="/about" onClick={(e) => navigate('about', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      About
                    </a>
                  </li>
                  <li>
                    <a href="/blog" onClick={(e) => navigate('blog', e, null)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Blog
                    </a>
                  </li>
                  <li>
                    <a href="/rss.xml" className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      RSS Feed
                    </a>
                  </li>
                  <li>
                    <a href="/support" onClick={(e) => navigate('support', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Support
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-[0.7812rem] font-medium uppercase tracking-[0.06em] text-primary">
                  Trust &amp; Legal
                </h3>
                <ul className="space-y-1 text-[0.875rem]">
                  <li>
                    <a href="/privacy" onClick={(e) => navigate('privacy', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Privacy Policy
                    </a>
                  </li>
                  <li>
                    <a href="/terms" onClick={(e) => navigate('terms', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Terms of Service
                    </a>
                  </li>
                  <li>
                    <a href="/refund" onClick={(e) => navigate('refund', e)} className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors">
                      Refund &amp; Cancellation
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setShowConsentBanner(true)}
                      className="inline-flex min-h-[28px] items-center py-1 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Cookie preferences
                    </button>
                  </li>
                  <li className="pt-1 inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-ok">
                    <Lock size={13} strokeWidth={2} aria-hidden="true" />
                    <span>End-to-end encrypted sync</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="pt-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[0.8125rem] text-muted-foreground">
              <div>
                &copy; 2026 {LEGAL.operator} &middot; {LEGAL.jurisdiction}
              </div>
              <div className="font-mono text-[0.75rem] text-muted-foreground">
                Post-quantum ready encryption &middot; Local-first memory
              </div>
            </div>
          </div>
        </footer>

        {consentBannerEl}
      </div>
    );
  }

  // =========================================================================
  // 2. STRICT AUTH GATE (Zero leaked sidebar, tabs, or workspace data)
  //    On localhost with an unlocked local bridge, allow offline local mode.
  // =========================================================================
  if (!localOfflineMode && (!authReady || !user)) {
    const hasOAuth = Boolean(oauthConfig.google || oauthConfig.github);
    const activeStep = authStep === 'options' && !hasOAuth ? 'email' : authStep;
    const oauthReturnTo =
      route === 'app-pair' ? `${window.location.pathname}${window.location.search}` : '/app';

    const startOAuth = (provider) => {
      window.location.assign(
        `/api/v1/auth/oauth/${provider}/start?return_to=${encodeURIComponent(oauthReturnTo)}`
      );
    };

    const googleButton = oauthConfig.google && (
      <button
        type="button"
        onClick={() => startOAuth('google')}
        className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] rounded-full border border-border/80 bg-background hover:bg-surface px-4 text-[0.875rem] font-medium text-foreground transition-colors cursor-pointer"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
          <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
        </svg>
        <span>Continue with Google</span>
      </button>
    );

    const githubButton = oauthConfig.github && (
      <button
        type="button"
        onClick={() => startOAuth('github')}
        className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] rounded-full border border-border/80 bg-background hover:bg-surface px-4 text-[0.875rem] font-medium text-foreground transition-colors cursor-pointer"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 0.297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
        </svg>
        <span>Continue with GitHub</span>
      </button>
    );

    const emailSummaryPill = (
      <div className="flex items-center justify-between gap-2 rounded-control border border-border/60 bg-background/70 px-3.5 py-2 text-[0.8125rem]">
        <span className="truncate font-medium text-foreground">{authEmail}</span>
        <button
          type="button"
          onClick={() => {
            setAuthStep('email');
            setAuthPassword('');
            setResetSent(false);
            setOtpCode('');
            setErrorMsg(null);
            setBanner(null);
          }}
          className="shrink-0 text-[0.75rem] font-medium text-primary hover:underline cursor-pointer"
        >
          Change
        </button>
      </div>
    );

    return (
      <div className="relative min-h-screen flex flex-col bg-background text-foreground overflow-hidden">
        <div aria-hidden="true" className="fixed inset-0 pointer-events-none">
          <ShaderCanvas shaderId="dot-matrix" calmValue={0.22} className="w-full h-full" />
          <div className="absolute inset-0 bg-gradient-to-b from-background/72 via-background/35 to-background/80" />
        </div>

        <header className="relative z-10 flex h-16 items-center justify-between px-5 sm:px-8 border-b border-border/60 bg-background/75 backdrop-blur-xl">
          <a
            href="/"
            onClick={(e) => navigate('landing', e)}
            className="inline-flex items-center gap-2.5 text-[1.125rem] font-medium tracking-[-0.02em] leading-none text-foreground"
          >
            <VigillLogo size={24} className="text-foreground" />
            <span>Vigill</span>
          </a>
          <div className="flex items-center gap-2">
            <ThemeToggle size="sm" />
            <Button variant="secondary" size="sm" onClick={() => navigate('landing')}>
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Back to home</span>
            </Button>
          </div>
        </header>

        <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-12">
          {!authReady || !authConfigLoaded || oauthExchanging ? (
            <div className="text-[0.875rem] text-muted-foreground">
              {oauthExchanging ? 'Completing sign-in...' : 'Checking session...'}
            </div>
          ) : (
            <section
              key={activeStep}
              className="w-full max-w-[26rem] space-y-6 rounded-card border border-border/70 bg-surface-low/90 backdrop-blur-2xl shadow-modal p-7 sm:p-8 animate-swap-in motion-reduce:animate-none"
              aria-label="Sign in"
            >
              {activeStep !== 'options' && (activeStep !== 'email' || hasOAuth) && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setBanner(null);
                    if (activeStep === 'email') {
                      setAuthStep('options');
                    } else if (activeStep === 'forgot') {
                      setResetSent(false);
                      setOtpCode('');
                      setAuthPassword('');
                      setAuthStep(emailCheckedPassword ? 'password' : 'email');
                    } else {
                      setAuthPassword('');
                      setAuthStep('email');
                    }
                  }}
                  className="-mt-1 inline-flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{activeStep === 'email' ? 'All sign-in options' : 'Back'}</span>
                </button>
              )}

              <div className="space-y-1.5">
                <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] leading-tight text-foreground">
                  {activeStep === 'options'
                    ? route === 'app-pair'
                      ? cliAuthMeta.device
                        ? `Connect ${cliAuthMeta.device}`
                        : 'Connect your terminal'
                      : 'Sign in to Vigill'
                    : activeStep === 'email'
                      ? 'Continue with email'
                      : activeStep === 'password'
                        ? 'Enter your password'
                        : activeStep === 'oauth-only'
                          ? 'Sign in with a provider'
                          : activeStep === 'signup'
                            ? 'Create your account'
                            : 'Reset your password'}
                </h1>
                {(activeStep === 'options' || activeStep === 'email' || activeStep === 'forgot' || activeStep === 'oauth-only') && (
                  <p className="text-[0.875rem] text-muted-foreground">
                    {activeStep === 'options'
                      ? 'Encrypted memory across your coding tools and devices.'
                      : activeStep === 'email'
                        ? 'Enter your email to sign in or create an account.'
                        : activeStep === 'oauth-only'
                          ? 'This account signs in with Google or GitHub.'
                          : resetSent
                            ? 'Enter the 6-digit code sent to your email and choose a new password.'
                            : 'Enter your account email and we will send a 6-digit reset code.'}
                  </p>
                )}
              </div>

              {errorMsg && (
                <div className="rounded-control border border-destructive/25 bg-destructive-soft px-3.5 py-2.5 text-[0.8125rem] font-medium text-destructive" role="alert">
                  {errorMsg}
                </div>
              )}

              {banner?.text && (
                <div className="rounded-control border border-border/60 bg-surface px-3.5 py-2.5 text-[0.8125rem] text-foreground" role="status">
                  {banner.text}
                </div>
              )}

              {activeStep === 'options' && (
                <>
                  <div className="space-y-2.5">
                    {googleButton}
                    {githubButton}
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setBanner(null);
                        setAuthStep('email');
                      }}
                      className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] rounded-full border border-border/80 bg-background hover:bg-surface px-4 text-[0.875rem] font-medium text-foreground transition-colors cursor-pointer"
                    >
                      <Mail size={17} strokeWidth={1.8} aria-hidden="true" />
                      <span>Continue with email</span>
                    </button>
                  </div>
                  <p className="pt-1 text-center text-[0.75rem] text-muted-foreground">
                    By continuing, you agree to our{' '}
                    <a href="/terms" onClick={(e) => navigate('terms', e)} className="underline underline-offset-2 hover:text-foreground">
                      Terms
                    </a>{' '}
                    and{' '}
                    <a href="/privacy" onClick={(e) => navigate('privacy', e)} className="underline underline-offset-2 hover:text-foreground">
                      Privacy Policy
                    </a>
                    .
                  </p>
                </>
              )}

              {activeStep === 'oauth-only' && (
                <div className="space-y-4">
                  {emailSummaryPill}
                  <div className="space-y-2.5">
                    {googleButton}
                    {githubButton}
                  </div>
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setBanner(null);
                        setResetSent(false);
                        setOtpCode('');
                        setAuthPassword('');
                        setAuthStep('forgot');
                      }}
                      className="text-[0.8125rem] text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                    >
                      Or set a password with an email code
                    </button>
                  </div>
                </div>
              )}

              {(activeStep === 'email' || activeStep === 'password' || activeStep === 'signup' || activeStep === 'forgot') && (
                <form onSubmit={handleAuthSubmit} className="space-y-4">
                  {(activeStep === 'password' || activeStep === 'signup') && emailSummaryPill}

                  {(activeStep === 'email' || activeStep === 'forgot') && (
                    <Field label="Email">
                      <Input
                        type="email"
                        required
                        autoFocus={activeStep === 'email'}
                        autoComplete="email"
                        placeholder="you@company.com"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                      />
                    </Field>
                  )}

                  {activeStep === 'signup' && (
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

                  {activeStep === 'forgot' && resetSent && (
                    <Field label="6-digit reset code">
                      <Input
                        type="text"
                        required
                        autoFocus
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        placeholder="000000"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="font-mono tracking-[0.22em]"
                      />
                    </Field>
                  )}

                  {(activeStep === 'password' || activeStep === 'signup' || (activeStep === 'forgot' && resetSent)) && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.8125rem] font-medium text-foreground">
                          {activeStep === 'forgot'
                            ? 'New password'
                            : activeStep === 'signup'
                              ? 'Create password'
                              : 'Password'}
                        </span>
                        {activeStep === 'password' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAuthStep('forgot');
                              setResetSent(false);
                              setOtpCode('');
                              setAuthPassword('');
                              setErrorMsg(null);
                              setBanner(null);
                            }}
                            className="text-[0.75rem] text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <PasswordInput
                        required
                        autoFocus={activeStep === 'password' || activeStep === 'signup'}
                        minLength={8}
                        autoComplete={activeStep === 'password' ? 'current-password' : 'new-password'}
                        placeholder="At least 8 characters"
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                      />
                    </div>
                  )}

                  {turnstileSiteKey && (activeStep === 'password' || activeStep === 'signup' || activeStep === 'forgot') && (
                    <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center" />
                  )}

                  {activeStep === 'signup' && (
                    <label className="flex items-start gap-2.5 text-[0.7812rem] leading-snug text-muted-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        required
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border border-border accent-primary cursor-pointer"
                      />
                      <span>
                        I agree to the{' '}
                        <a
                          href="/terms"
                          onClick={(e) => navigate('terms', e)}
                          className="font-medium text-foreground underline underline-offset-2 hover:text-primary"
                        >
                          Terms of Service
                        </a>
                        ,{' '}
                        <a
                          href="/privacy"
                          onClick={(e) => navigate('privacy', e)}
                          className="font-medium text-foreground underline underline-offset-2 hover:text-primary"
                        >
                          Privacy Policy
                        </a>
                        , and{' '}
                        <a
                          href="/refund"
                          onClick={(e) => navigate('refund', e)}
                          className="font-medium text-foreground underline underline-offset-2 hover:text-primary"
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
                    disabled={authSubmitting || (activeStep === 'signup' && !acceptedTerms)}
                    className="w-full"
                  >
                    {activeStep === 'password' && <LogIn size={15} strokeWidth={1.8} aria-hidden="true" />}
                    <span>
                      {authSubmitting
                        ? 'Please wait...'
                        : activeStep === 'email'
                          ? 'Continue'
                          : activeStep === 'forgot'
                            ? resetSent
                              ? 'Update password'
                              : 'Send reset code'
                            : activeStep === 'signup'
                              ? 'Create free account'
                              : 'Sign in'}
                    </span>
                  </Button>
                </form>
              )}
            </section>
          )}
        </main>
        {consentBannerEl}
      </div>
    );
  }

  // =========================================================================
  // 3. SEAMLESS ZERO-CODE CLI HANDOFF (/cli-connect)
  // =========================================================================
  if (route === 'app-pair') {
    return (
      <div className="relative min-h-screen flex flex-col bg-background text-foreground overflow-hidden">
        <div aria-hidden="true" className="fixed inset-0 pointer-events-none">
          <ShaderCanvas shaderId="dot-matrix" calmValue={0.22} className="w-full h-full" />
          <div className="absolute inset-0 bg-gradient-to-b from-background/72 via-background/35 to-background/80" />
        </div>

        <header className="relative z-10 flex h-16 items-center justify-between px-5 sm:px-8 border-b border-border/60 bg-background/75 backdrop-blur-xl">
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2.5 text-[1.125rem] font-medium text-foreground"
          >
            <VigillLogo size={24} className="text-foreground" />
            <span>Vigill</span>
          </a>
          <div className="flex items-center gap-2">
            <ThemeToggle size="sm" />
            <Button variant="secondary" size="sm" onClick={() => navigate('app-devices')}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Go to Devices</span>
            </Button>
          </div>
        </header>

        <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-12">
          <section className="w-full max-w-[27rem] space-y-6 rounded-card border border-border/70 bg-surface-low/90 backdrop-blur-2xl shadow-modal p-7 sm:p-8">
            {cliHandoffState === 'done' ? (
              <div className="space-y-5">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-ok-soft text-ok">
                  <CheckCircle2 size={22} strokeWidth={2.2} aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">
                    Signed in
                  </h1>
                  <p className="mt-2 text-[0.875rem] text-muted-foreground leading-relaxed">
                    Your terminal (<span className="font-semibold text-foreground">{cliAuthMeta.device || 'CLI'}</span>) received your session for{' '}
                    <span className="font-semibold text-foreground">{user.email}</span>. Return to your terminal — this machine is registering automatically.
                  </p>
                </div>
                <Button variant="primary" size="lg" className="w-full" onClick={() => navigate('app-devices')}>
                  <span>Open Devices</span>
                </Button>
              </div>
            ) : (
              <>
                <div>
                  <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">
                    {cliAuthMeta.switchAccount ? 'Switch Vigill account' : 'Authorize terminal'}
                  </h1>
                  <p className="mt-2 text-[0.875rem] text-muted-foreground">
                    Currently signed in as <span className="font-medium text-foreground">{user.email}</span>. Continue with this account or switch to another.
                  </p>
                </div>

                {(cliHandoffError || errorMsg) && (
                  <div className="rounded-control border border-destructive/25 bg-destructive-soft px-3.5 py-2.5 text-[0.8125rem] font-medium text-destructive" role="alert">
                    {cliHandoffError || errorMsg}
                  </div>
                )}

                <div className="rounded-control border border-border/60 bg-background px-4 py-3.5 space-y-1">
                  <div className="flex items-center gap-2 text-[1rem] font-medium tracking-[-0.02em] text-foreground">
                    <Laptop size={16} strokeWidth={2} aria-hidden="true" />
                    <span>{cliAuthMeta.device || 'Developer Machine'}</span>
                  </div>
                  <div className="font-mono text-[0.75rem] text-muted-foreground">
                    {cliAuthMeta.platform ? `${cliAuthMeta.platform} · ` : ''}
                    {user.email}
                  </div>
                </div>

                {cliAuthMeta.callback ? (
                  !user.emailVerified ? (
                    <div className="space-y-3">
                      <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
                        Verify your email with the 6-digit code sent to <strong className="text-foreground">{user.email}</strong> before connecting this terminal.
                      </p>
                      <form onSubmit={handleVerifyEmailCode} className="space-y-3">
                        <Field label="Verification code">
                          <Input
                            type="text"
                            required
                            inputMode="numeric"
                            pattern="\d{6}"
                            maxLength={6}
                            placeholder="000000"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            className="font-mono tracking-[0.22em]"
                          />
                        </Field>
                        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={otpSubmitting || otpCode.length !== 6}>
                          <span>{otpSubmitting ? 'Verifying...' : 'Verify & connect terminal'}</span>
                        </Button>
                      </form>
                      <Button type="button" variant="ghost" size="sm" className="w-full tabular-nums" disabled={otpSubmitting || otpCooldown > 0} onClick={handleResendVerifyOtp}>
                        <span>{otpCooldown > 0 ? `Resend code in ${otpCooldown}s` : 'Resend verification code'}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={handleSwitchCliAccount}
                        className="w-full"
                      >
                        <span>Switch account</span>
                      </Button>
                    </div>
                  ) : (
                  <div className="space-y-3">
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      disabled={cliHandoffState === 'sending'}
                      onClick={() => performCliHandoff(user)}
                      className="w-full"
                    >
                      <ShieldCheck size={16} strokeWidth={1.8} aria-hidden="true" />
                      <span>
                        {cliHandoffState === 'sending' ? 'Connecting...' : `Continue as ${user.email}`}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={handleSwitchCliAccount}
                      className="w-full"
                    >
                      <span>Switch account</span>
                    </Button>
                  </div>
                  )
                ) : (
                  <div className="space-y-3 text-[0.8125rem] text-muted-foreground">
                    <p>
                      To connect a machine with zero codes, run{' '}
                      <code className="font-mono text-foreground">vigill login</code> in your terminal.
                    </p>
                    <Button variant="primary" size="lg" className="w-full" onClick={() => navigate('app-devices')}>
                      <span>Go to Devices</span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </main>
        {consentBannerEl}
      </div>
    );
  }

  // =========================================================================
  // 4. AUTHENTICATED APP SHELL (Persistent 240px left sidebar, zero doc bleed)
  // =========================================================================
  const entitlements = getEntitlements(account);
  const atDeviceLimit = !entitlements.unlimitedDevices && activeDeviceCount >= entitlements.maxDevices;

  const navItems = [
    { id: 'app-home', label: 'Overview', icon: LayoutGrid },
    { id: 'app-memories', label: 'Memories', icon: Search },
    { id: 'app-workstreams', label: 'Workstreams', icon: GitBranch },
    { id: 'app-dream', label: 'Dream', icon: Moon },
    { id: 'app-devices', label: 'Devices', icon: Laptop, count: activeDeviceCount },
    { id: 'app-security', label: 'Security', icon: ShieldCheck },
    { id: 'app-billing', label: 'Billing', icon: CreditCard },
    ...(account?.isAdmin
      ? [
          { id: 'app-admin', label: 'Admin Portal', icon: Activity },
          { id: 'app-analytics', label: 'Analytics', icon: BarChart3 },
        ]
      : []),
    { id: 'app-settings', label: 'Settings', icon: Settings },
  ];

  const sidebarContent = (
    <div className={`flex h-full flex-col justify-between ${sidebarCollapsed ? 'p-2.5 items-center' : 'p-3.5'}`}>
      <div className="space-y-4 w-full">
        <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between px-2'} gap-2 pt-1`}>
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2.5 text-[1rem] font-medium text-foreground"
            title="Vigill"
          >
            <VigillLogo size={24} className="text-foreground shrink-0" />
            {!sidebarCollapsed && <span>Vigill</span>}
          </a>
          {!sidebarCollapsed && (
            <div className="flex items-center gap-1.5">
              <Badge variant="accent">
                {entitlements.label}
              </Badge>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
              >
                <PanelLeftClose size={15} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface text-foreground hover:bg-surface-high transition-colors cursor-pointer"
            >
              <PanelLeftOpen size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setCommandPaletteOpen(true);
          }}
          title="Jump to... (⌘K)"
          className={`flex h-10 items-center ${
            sidebarCollapsed ? 'w-10 mx-auto justify-center' : 'w-full justify-between px-3.5'
          } gap-2 rounded-full bg-surface text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground hover:bg-surface-high transition-colors cursor-pointer`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Search size={15} strokeWidth={1.8} aria-hidden="true" />
            {!sidebarCollapsed && <span>Jump to...</span>}
          </span>
          {!sidebarCollapsed && (
            <kbd className="rounded-full bg-background px-2 py-0.5 font-mono text-[0.625rem] font-medium text-muted-foreground">
              ⌘K
            </kbd>
          )}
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
                title={item.locked ? `${item.label} (${item.lockedPlan} plan)` : item.label}
                onClick={(e) => navigate(item.id, e)}
                className={`flex h-10 items-center ${
                  sidebarCollapsed ? 'w-10 mx-auto justify-center px-0' : 'justify-between px-3.5'
                } rounded-full text-[0.8438rem] font-medium transition-colors ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-muted-foreground hover:bg-surface hover:text-foreground'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon
                    size={16}
                    strokeWidth={active ? 2 : 1.75}
                    aria-hidden="true"
                  />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.locked ? (
                  <Lock size={12} strokeWidth={1.9} className="opacity-70 shrink-0" aria-hidden="true" />
                ) : (
                  !sidebarCollapsed && typeof item.count === 'number' && (
                    <span className="font-mono text-[0.6875rem] opacity-80 tabular-nums">
                      {item.count}
                    </span>
                  )
                )}
              </a>
            );
          })}
        </nav>
      </div>

      <div className="space-y-1 border-t border-border/50 pt-3 w-full">
        <button
          type="button"
          title={bridgeConnected ? 'Local brain live' : 'Unlock local brain'}
          onClick={() => {
            setMobileMenuOpen(false);
            setBridgeOpen(true);
          }}
          className={`flex h-9 items-center ${
            sidebarCollapsed ? 'w-9 mx-auto justify-center' : 'w-full justify-between px-3'
          } gap-2 rounded-full text-[0.8125rem] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer`}
        >
          <span className="inline-flex items-center gap-2.5">
            {bridgeConnected ? (
              <Unlock size={14} strokeWidth={1.8} className="text-ok" aria-hidden="true" />
            ) : (
              <Lock size={14} strokeWidth={1.8} aria-hidden="true" />
            )}
            {!sidebarCollapsed && <span>{bridgeConnected ? 'Local brain live' : 'Unlock local brain'}</span>}
          </span>
        </button>

        <button
          type="button"
          title="CLI Setup"
          onClick={() => {
            setMobileMenuOpen(false);
            setCliSetupOpen(true);
          }}
          className={`flex h-9 items-center ${
            sidebarCollapsed ? 'w-9 mx-auto justify-center' : 'w-full px-3'
          } gap-2.5 rounded-full text-[0.8125rem] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer`}
        >
          <Terminal size={14} strokeWidth={1.8} aria-hidden="true" />
          {!sidebarCollapsed && <span>CLI Setup</span>}
        </button>

        <a
          href="/docs"
          title="Documentation"
          onClick={(e) => navigate('docs', e, 'quickstart')}
          className={`flex h-9 items-center ${
            sidebarCollapsed ? 'w-9 mx-auto justify-center' : 'w-full px-3'
          } gap-2.5 rounded-full text-[0.8125rem] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors`}
        >
          <BookOpen size={14} strokeWidth={1.8} aria-hidden="true" />
          {!sidebarCollapsed && <span>Docs</span>}
          {!sidebarCollapsed && (
            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" className="ml-auto opacity-75" />
          )}
        </a>

        {!sidebarCollapsed && (
          <a
            href="/"
            onClick={(e) => navigate('landing', e)}
            className="flex h-9 items-center justify-between rounded-full px-3 text-[0.8125rem] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors"
          >
            <span>Home</span>
            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
          </a>
        )}

        <div className={`mt-2 pt-3 border-t border-border/50 flex items-center ${sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2 px-2'}`}>
          <ThemeToggle size="sm" />
          {localOfflineMode ? (
            <button
              type="button"
              onClick={() => setForceCloudLogin(true)}
              className="flex items-center gap-1.5 text-[0.75rem] font-medium text-primary hover:opacity-80 cursor-pointer"
              title="Local mode · Sign in"
            >
              {!sidebarCollapsed && <span>Sign in</span>}
              <LogIn size={14} aria-hidden="true" />
            </button>
          ) : (
            <>
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[0.75rem] font-medium text-foreground">{user?.email}</div>
                </div>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
              >
                <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-foreground">
      {/* Desktop persistent collapsible Gemini tonal sidebar */}
      <aside
        className={`hidden lg:block shrink-0 bg-surface-low border-r border-border/60 sticky top-0 h-screen transition-[width] duration-[250ms] ease-m3 motion-reduce:transition-none ${
          sidebarCollapsed ? 'w-[4.25rem]' : 'w-[15.75rem]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile top bar */}
      <header className="flex lg:hidden h-14 items-center justify-between border-b border-border/60 px-4 bg-surface-low sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open workspace navigation"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
          </Button>
          <a
            href="/app"
            onClick={(e) => navigate('app-home', e)}
            className="inline-flex items-center gap-2 text-[0.9375rem] font-medium text-foreground"
          >
            <VigillLogo size={22} className="text-foreground" />
            <span>Vigill</span>
          </a>
        </div>
        <div className="flex items-center gap-1.5">
          <ThemeToggle size="sm" />
        </div>
      </header>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" title="Workspace navigation" bare>
          {sidebarContent}
        </SheetContent>
      </Sheet>

      {/* Fluid workspace canvas */}
      <main id="main" className="flex-1 min-w-0 flex flex-col">
        {!online && (
          <div className="flex items-center gap-2 border-b border-border/60 bg-primary-container px-6 py-2.5 text-[0.8125rem] font-bold text-foreground" role="status">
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
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-inner border border-destructive/25 bg-destructive-soft px-4 py-3 text-[0.8125rem] font-medium text-foreground animate-swap-in motion-reduce:animate-none"
            >
              <span className="inline-flex items-start gap-2.5">
                <AlertTriangle size={15} strokeWidth={2.2} className="mt-0.5 shrink-0 text-destructive" aria-hidden="true" />
                <span>{errorMsg}</span>
              </span>
              <button type="button" aria-label="Dismiss" onClick={() => setErrorMsg(null)} className="shrink-0 text-foreground hover:text-destructive cursor-pointer">
                <X size={14} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          )}
          {banner && (
            <div
              role="status"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-inner border border-border/60 bg-surface-low px-4 py-3 text-[0.8125rem] font-medium text-foreground animate-swap-in motion-reduce:animate-none"
            >
              <span className="inline-flex items-start gap-2.5">
                <CheckCircle2
                  size={15}
                  strokeWidth={2.2}
                  className={`mt-0.5 shrink-0 ${banner.tone === 'warn' ? 'text-warn' : 'text-ok'}`}
                  aria-hidden="true"
                />
                <span>{banner.text}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {banner.undoAction && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-primary"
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
                <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)} className="text-foreground hover:text-primary cursor-pointer">
                  <X size={14} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </span>
            </div>
          )}
        </div>

        {emailVerifyBarEl && (
          <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 pt-5">
            {emailVerifyBarEl}
          </div>
        )}

        <Suspense fallback={<div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-8 text-[0.875rem] text-muted-foreground">Loading view...</div>}>
          {/* OVERVIEW: Command Center default + 3D Memory Map + Sync Log */}
          {route === 'app-home' && overviewMode === 'command' && (
            <OverviewView
              account={account}
              devices={devices}
              deltas={deltas}
              telemetrySummary={telemetrySummary || (bridgeOverview?.telemetry ? { hasTelemetry: true, ...bridgeOverview.telemetry } : null)}
              recentDreamRuns={recentDreamRuns}
              dreamSummary={dreamSummary}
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
            <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-6">
              <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
                <div>
                  <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Sync activity</h1>
                  <p className="mt-1 text-[0.875rem] text-muted-foreground">
                    Encrypted sync checkpoints uploaded by your paired devices.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-surface-low p-1"
                    role="group"
                    aria-label="Switch overview mode"
                  >
                    <button
                      type="button"
                      aria-pressed="false"
                      onClick={() => setOverviewModeAndUrl('command')}
                      className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      <LayoutGrid size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Overview</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed="false"
                      onClick={() => setOverviewModeAndUrl('graph')}
                      className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      <Network size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Map</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed="true"
                      className="inline-flex h-7 items-center gap-1.5 rounded-full bg-primary-container px-3 text-[0.75rem] font-medium text-on-primary-container cursor-pointer"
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

                  {atDeviceLimit && entitlements.nextPlanLabel ? (
                    <Button variant="secondary" size="sm" onClick={() => navigate('app-billing')}>
                      <Lock size={13} strokeWidth={2} aria-hidden="true" />
                      <span>Device limit · Upgrade</span>
                    </Button>
                  ) : (
                    <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
                      <Plus size={14} strokeWidth={2} aria-hidden="true" />
                      <span>Connect device</span>
                    </Button>
                  )}
                </div>
              </header>

              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <Search
                        size={14}
                        strokeWidth={1.75}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        type="search"
                        aria-label="Filter sync bundles"
                        placeholder="Filter digest or device"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="h-9 rounded-full pl-9 w-[250px] text-[0.8125rem]"
                      />
                    </div>
                    <DropdownSelect
                      ariaLabel="Filter by device key"
                      value={filterFingerprint}
                      onChange={setFilterFingerprint}
                      options={[
                        { value: 'all', label: `All devices (${distinctFingerprints.length})` },
                        ...distinctFingerprints.map((fp) => ({
                          value: fp,
                          label: fingerprintToName.get(fp) || fp,
                        })),
                      ]}
                      triggerClassName="min-w-[9.5rem]"
                    />
                  </div>
                  <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                    {filteredDeltas.length} of {deltas.length}
                  </span>
                </div>

                {isLoading ? (
                  <div className="py-10 text-[0.875rem] text-muted-foreground">Loading backups...</div>
                ) : filteredDeltas.length === 0 ? (
                  <div className="rounded-card border border-border/70 bg-surface-low p-8 space-y-3">
                    <h2 className="text-[1.0625rem] font-medium text-foreground">
                      {deltas.length === 0 ? 'No encrypted backups yet' : 'No matching backups'}
                    </h2>
                    <p className="text-[0.875rem] text-muted-foreground max-w-[46ch]">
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
                  <ul className="space-y-2.5" aria-label="Encrypted sync checkpoints">
                    {filteredDeltas.map((delta) => {
                      const isOpen = expandedDelta === delta.id;
                      const originName = fingerprintToName.get(delta.keyFingerprint);
                      return (
                        <li
                          key={delta.id}
                          className="rounded-inner border border-border/70 bg-surface-low overflow-hidden"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                              <Laptop size={15} strokeWidth={1.75} className="text-muted-foreground shrink-0" aria-hidden="true" />
                              <span className="text-[0.875rem] font-medium text-foreground">
                                {originName || String(delta.keyFingerprint || '').slice(0, 12)}
                              </span>
                              <span className="font-mono text-[0.75rem] tabular-nums text-muted-foreground">
                                {delta.eventCount} events · {formatBytes(delta)}
                              </span>
                              <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-[0.7188rem] text-primary">
                                {String(delta.bundleDigest || '').slice(0, 16)}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums">
                                <Clock size={12} aria-hidden="true" />
                                <span title={fullTimestamp(delta.createdAt)}>{formatTimestamp(delta.createdAt)}</span>
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-expanded={isOpen}
                                onClick={() => setExpandedDelta(isOpen ? null : delta.id)}
                              >
                                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                <span>{isOpen ? 'Hide' : 'Inspect'}</span>
                              </Button>
                            </div>
                          </div>

                          {isOpen && (
                            <div className="border-t border-border/60 bg-surface/70 px-4 sm:px-5 py-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <span className="font-mono text-[0.75rem] text-primary break-all">
                                  {delta.bundleDigest}
                                </span>
                                <Button
                                  variant="secondary"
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
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[0.75rem]">
                                <div>
                                  <span className="text-muted-foreground block">Key fingerprint</span>
                                  <span className="font-mono text-foreground">{delta.keyFingerprint}</span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground block">Nonce</span>
                                  <span className="font-mono text-muted-foreground break-all">{delta.nonceHex}</span>
                                </div>
                              </div>
                              <div className="font-mono text-[0.6875rem] text-muted-foreground break-all leading-relaxed pt-2 border-t border-border/60">
                                {(delta.ciphertextHex || '').slice(0, 280)}
                                {(delta.ciphertextHex || '').length > 280 ? '...' : ''}
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

        {/* DEVICES */}
        {route === 'app-devices' && (
          <DevicesView
            devices={devices}
            account={account}
            isLoading={isLoading}
            deviceLastSync={deviceLastSync}
            confirmDeleteId={confirmDeleteId}
            setConfirmDeleteId={setConfirmDeleteId}
            onConnectDevice={() => setConnectOpen(true)}
            onUpgrade={() => navigate('app-billing')}
            onSetDeviceStatus={setDeviceStatus}
            onRenameDevice={handleRenameDevice}
            onDeleteDevice={handleDeleteDevice}
          />
        )}

        {route === 'app-security' && (
          <SecurityView copiedId={copiedId} onCopy={copyText} />
        )}

        {route === 'app-admin' && (
          <AdminView
            showNotice={showNotice}
            setErrorMsg={setErrorMsg}
            onOpenAnalytics={() => navigate('app-analytics')}
          />
        )}

        {route === 'app-analytics' && (
          <AnalyticsView
            showNotice={showNotice}
            setErrorMsg={setErrorMsg}
            onOpenAdmin={() => navigate('app-admin')}
          />
        )}

        {route === 'app-settings' && (
          <SettingsView
            user={user}
            account={account}
            deltas={deltas}
            authSecurity={authSecurity}
            oauthConfig={oauthConfig}
            onRefreshWorkspace={() => refreshWorkspace(user)}
            onAccountDeleted={handleSignOut}
            onOpenCookiePreferences={() => setShowConsentBanner(true)}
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
          account={account}
          activeDeviceCount={activeDeviceCount}
          onUpgrade={() => {
            setConnectOpen(false);
            navigate('app-billing');
          }}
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
          isAdmin={Boolean(account?.isAdmin)}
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
      {consentBannerEl}
    </div>
  );
}
